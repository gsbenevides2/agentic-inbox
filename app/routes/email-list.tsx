// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Pagination, Tooltip, useKumoToastManager } from "@cloudflare/kumo";
import {
	ArchiveIcon,
	ArrowBendUpLeftIcon,
	ArrowsClockwiseIcon,
	EnvelopeOpenIcon,
	EnvelopeSimpleIcon,
	FileDashedIcon,
	PaperclipIcon,
	PaperPlaneTiltIcon,
	PencilSimpleLineIcon,
	StarIcon,
	TrashIcon,
	TrayIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { formatListDate } from "shared/dates";
import { Folders, getFolderDisplayName } from "shared/folders";
import MailboxSplitView from "~/components/MailboxSplitView";
import { TrackingBadge } from "~/components/tracking/Tracking";
import Avatar from "~/components/ui/Avatar";
import Modal from "~/components/ui/Modal";
import { getSnippetText } from "~/lib/utils";
import { useDeleteEmail, useEmails, useMarkThreadRead, useMoveEmail, useUpdateEmail } from "~/queries/emails";
import { useFolders } from "~/queries/folders";
import { queryKeys } from "~/queries/keys";
import { useUIStore } from "~/hooks/useUIStore";
import type { Email } from "~/types";

const PAGE_SIZE = 25;

const FOLDER_EMPTY_STATES: Record<string, { icon: React.ReactNode; title: string; description: string; showCompose?: boolean }> = {
	[Folders.INBOX]: {
		icon: <TrayIcon size={30} weight="duotone" />,
		title: "Caixa de entrada vazia",
		description: "Novos e-mails aparecerão aqui assim que chegarem.",
		showCompose: true,
	},
	[Folders.SENT]: {
		icon: <PaperPlaneTiltIcon size={30} weight="duotone" />,
		title: "Nenhum e-mail enviado",
		description: "Os e-mails que você enviar aparecerão aqui, com status de entrega e abertura.",
		showCompose: true,
	},
	[Folders.DRAFT]: {
		icon: <FileDashedIcon size={30} weight="duotone" />,
		title: "Nenhum rascunho",
		description: "Mensagens que você salvar para terminar depois ficam aqui.",
		showCompose: true,
	},
	[Folders.ARCHIVE]: {
		icon: <ArchiveIcon size={30} weight="duotone" />,
		title: "Nada arquivado",
		description: "Arquive e-mails para limpar a caixa de entrada sem excluí-los.",
	},
	[Folders.TRASH]: {
		icon: <TrashIcon size={30} weight="duotone" />,
		title: "Lixeira vazia",
		description: "E-mails excluídos ficam aqui até você apagá-los definitivamente.",
	},
};

function EmailListSkeleton() {
	return (
		<div className="animate-pulse">
			{Array.from({ length: 9 }).map((_, i) => (
				<div key={i} className="flex items-center gap-3 border-b border-kumo-line px-4 py-3.5 md:px-5">
					<div className="h-9 w-9 rounded-full bg-kumo-fill" />
					<div className="flex-1 space-y-2">
						<div className="flex items-center gap-2">
							<div className="h-3 w-28 rounded bg-kumo-fill" />
							<div className="ml-auto h-3 w-10 rounded bg-kumo-fill" />
						</div>
						<div className="h-2.5 w-3/4 rounded bg-kumo-fill" />
					</div>
				</div>
			))}
		</div>
	);
}

function FolderEmptyState({ folder, onCompose }: { folder?: string; onCompose: () => void }) {
	const config = (folder && FOLDER_EMPTY_STATES[folder]) || {
		icon: <EnvelopeSimpleIcon size={30} weight="duotone" />,
		title: "Pasta vazia",
		description: "Ainda não há e-mails nesta pasta.",
		showCompose: false,
	};
	return (
		<div className="flex flex-col items-center justify-center px-6 py-24 text-center animate-fade-in">
			<div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-kumo-fill text-kumo-subtle">{config.icon}</div>
			<h3 className="mb-1.5 text-[15px] font-semibold text-kumo-default">{config.title}</h3>
			<p className="mb-5 max-w-xs text-sm text-kumo-subtle">{config.description}</p>
			{config.showCompose && (
				<Button variant="primary" size="sm" icon={<PencilSimpleLineIcon size={15} />} onClick={onCompose}>
					Escrever e-mail
				</Button>
			)}
		</div>
	);
}

function displayName(address: string) {
	return address.split("@")[0];
}

export default function EmailListRoute() {
	const { mailboxId, folder } = useParams<{ mailboxId: string; folder: string }>();
	const [searchParams, setSearchParams] = useSearchParams();
	const { selectedEmailId, isComposing, selectEmail, closePanel, startCompose } = useUIStore();
	const [page, setPage] = useState(1);
	const [toDelete, setToDelete] = useState<Email | null>(null);
	const toastManager = useKumoToastManager();

	const queryClient = useQueryClient();
	const updateEmail = useUpdateEmail();
	const markThreadRead = useMarkThreadRead();
	const deleteEmail = useDeleteEmail();
	const moveEmail = useMoveEmail();

	const params = useMemo(() => ({ folder: folder || "", page: String(page), limit: String(PAGE_SIZE) }), [folder, page]);
	const { data: emailData, isFetching: isRefreshing, isLoading } = useEmails(mailboxId, params, { refetchInterval: 30_000 });
	const emails = emailData?.emails ?? [];
	const totalCount = emailData?.totalCount ?? 0;
	const { data: folders = [] } = useFolders(mailboxId);

	const isSent = folder === Folders.SENT;
	const isDraft = folder === Folders.DRAFT;
	const isTrash = folder === Folders.TRASH;

	const folderName = useMemo(() => {
		if (!folder) return "Caixa de entrada";
		const custom = folders.find((f) => f.id === folder);
		const system = getFolderDisplayName(folder);
		return Object.values(Folders).includes(folder as never) ? system : custom?.name || system;
	}, [folders, folder]);
	const unread = folders.find((f) => f.id === folder)?.unreadCount ?? 0;

	const isPanelOpen = selectedEmailId !== null || isComposing;

	// Troca de pasta fecha o painel e volta à primeira página.
	const prevFolderRef = useRef<string | undefined>(undefined);
	useEffect(() => {
		const key = `${mailboxId}/${folder}`;
		const changed = prevFolderRef.current !== key;
		prevFolderRef.current = key;
		if (changed) {
			closePanel();
			setPage(1);
		}
	}, [mailboxId, folder, closePanel]);

	// Link direto (?email=ID), usado pelas notificações do Gotify.
	const deepLinkId = searchParams.get("email");
	useEffect(() => {
		if (!deepLinkId) return;
		selectEmail(deepLinkId);
		const next = new URLSearchParams(searchParams);
		next.delete("email");
		setSearchParams(next, { replace: true });
	}, [deepLinkId, searchParams, selectEmail, setSearchParams]);

	const hasUnread = (email: Email) =>
		email.thread_unread_count !== undefined ? email.thread_unread_count > 0 : !email.read;

	const handleRowClick = (email: Email) => {
		selectEmail(email.id);
		if (mailboxId && hasUnread(email)) {
			if (email.thread_id && (email.thread_count ?? 1) > 1) markThreadRead.mutate({ mailboxId, threadId: email.thread_id });
			else updateEmail.mutate({ mailboxId, id: email.id, data: { read: true } });
		}
	};

	const handleRefresh = () => {
		if (!mailboxId) return;
		queryClient.invalidateQueries({ queryKey: ["emails", mailboxId] });
		queryClient.invalidateQueries({ queryKey: queryKeys.folders.list(mailboxId) });
	};

	const moveTo = (email: Email, target: string, message: string) => {
		if (!mailboxId) return;
		moveEmail.mutate({ mailboxId, id: email.id, folderId: target });
		if (selectedEmailId === email.id) closePanel();
		toastManager.add({ title: message });
	};

	const requestDelete = (email: Email) => {
		if (isTrash || isDraft) setToDelete(email);
		else moveTo(email, Folders.TRASH, "Movido para a lixeira");
	};

	const confirmDelete = () => {
		if (!mailboxId || !toDelete) return;
		deleteEmail.mutate({ mailboxId, id: toDelete.id });
		if (selectedEmailId === toDelete.id) closePanel();
		toastManager.add({ title: isDraft ? "Rascunho descartado" : "E-mail excluído definitivamente" });
		setToDelete(null);
	};

	const formatParticipants = (email: Email): string => {
		if (isSent || isDraft) {
			const recipients = (email.recipient || "").split(",").map((r) => displayName(r.trim())).filter(Boolean);
			if (recipients.length === 0) return "(sem destinatário)";
			return `Para: ${recipients.length > 2 ? `${recipients.slice(0, 2).join(", ")} +${recipients.length - 2}` : recipients.join(", ")}`;
		}
		if (email.participants) {
			const names = email.participants
				.split(",")
				.map((p) => displayName(p.trim()))
				.filter((n, i, arr) => n && arr.indexOf(n) === i);
			if (names.length <= 3) return names.join(", ");
			return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
		}
		return displayName(email.sender);
	};

	return (
		<MailboxSplitView selectedEmailId={selectedEmailId} isComposing={isComposing}>
			<div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-kumo-line px-4 md:px-5">
				<div className="min-w-0">
					<h1 className="truncate text-[15px] font-semibold text-kumo-default">{folderName}</h1>
				</div>
				<div className="flex items-center gap-2">
					{totalCount > 0 && (
						<span className="hidden text-xs text-kumo-subtle sm:inline">
							{unread > 0 && !isSent ? `${unread} não lido${unread > 1 ? "s" : ""} · ` : ""}
							{totalCount} conversa{totalCount !== 1 ? "s" : ""}
						</span>
					)}
					<Tooltip content={isRefreshing ? "Atualizando…" : "Atualizar"} side="bottom" asChild>
						<Button
							variant="ghost"
							shape="square"
							size="sm"
							icon={<ArrowsClockwiseIcon size={17} className={isRefreshing ? "animate-spin" : ""} />}
							onClick={handleRefresh}
							disabled={isRefreshing}
							aria-label="Atualizar"
						/>
					</Tooltip>
				</div>
			</div>

			<div className="flex-1 overflow-y-auto">
				{isLoading ? (
					<EmailListSkeleton />
				) : emails.length > 0 ? (
					<ul className="m-0 list-none p-0">
						{emails.map((email) => {
							const isSelected = selectedEmailId === email.id;
							const unreadRow = hasUnread(email);
							const snippet = getSnippetText(email.snippet, 140);
							const avatarName = isSent || isDraft ? (email.recipient || "?").split(",")[0] : email.sender;
							return (
								<li
									key={email.id}
									role="button"
									tabIndex={0}
									aria-current={isSelected}
									onClick={() => handleRowClick(email)}
									onKeyDown={(e) => {
										if (e.key === "Enter" || e.key === " ") {
											e.preventDefault();
											handleRowClick(email);
										}
									}}
									className={`group relative flex cursor-pointer items-start gap-3 border-b border-kumo-line px-4 py-3 outline-none transition-colors focus-visible:bg-kumo-tint md:px-5 ${
										isSelected ? "bg-kumo-brand/10" : "hover:bg-kumo-tint"
									}`}
								>
									{isSelected && <span className="absolute inset-y-0 left-0 w-[3px] bg-kumo-brand" />}
									<div className="relative mt-0.5">
										<Avatar name={avatarName} size="md" muted={isDraft} />
										{unreadRow && (
											<span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-kumo-brand ring-2 ring-kumo-base" />
										)}
									</div>

									<div className="min-w-0 flex-1">
										<div className="flex items-center gap-2">
											<span className={`truncate text-[13.5px] ${unreadRow ? "font-semibold text-kumo-default" : "text-kumo-strong"}`}>
												{formatParticipants(email)}
											</span>
											{(email.thread_count ?? 1) > 1 && (
												<span className="shrink-0 rounded-full bg-kumo-fill px-1.5 text-[11px] font-medium tabular-nums text-kumo-subtle">
													{email.thread_count}
												</span>
											)}
											{email.has_draft && !isDraft && (
												<span className="shrink-0 rounded bg-kumo-warning/15 px-1.5 text-[11px] font-medium text-kumo-warning">
													Rascunho
												</span>
											)}
											{email.needs_reply && !email.has_draft && !isSent && (
												<Tooltip content="Aguardando sua resposta" asChild>
													<span className="shrink-0 text-kumo-warning">
														<ArrowBendUpLeftIcon size={13} weight="bold" />
													</span>
												</Tooltip>
											)}
											<span
												className={`ml-auto shrink-0 text-xs tabular-nums ${unreadRow ? "font-medium text-kumo-default" : "text-kumo-subtle"} group-hover:hidden`}
											>
												{formatListDate(email.date)}
											</span>
										</div>
										<div className={`mt-0.5 truncate text-[13px] ${unreadRow ? "font-medium text-kumo-default" : "text-kumo-strong"}`}>
											{email.subject || "(sem assunto)"}
										</div>
										<div className="mt-0.5 flex items-center gap-2">
											<span className="min-w-0 flex-1 truncate text-[12.5px] text-kumo-subtle">{snippet || " "}</span>
											{isSent && (
												<TrackingBadge status={email.delivery_status} trackOpens={email.track_opens} openCount={email.open_count} />
											)}
											<button
												type="button"
												aria-label={email.starred ? "Remover estrela" : "Marcar com estrela"}
												onClick={(e) => {
													e.stopPropagation();
													if (mailboxId) updateEmail.mutate({ mailboxId, id: email.id, data: { starred: !email.starred } });
												}}
												className={`shrink-0 rounded p-0.5 transition ${
													email.starred ? "text-kumo-warning" : "text-kumo-inactive opacity-0 hover:text-kumo-warning group-hover:opacity-100"
												}`}
											>
												<StarIcon size={15} weight={email.starred ? "fill" : "regular"} />
											</button>
										</div>
									</div>

									{/* Ações ao passar o mouse */}
									<div className="absolute right-3 top-2.5 hidden items-center gap-0.5 rounded-lg bg-kumo-elevated p-0.5 shadow-lg shadow-black/30 ring-1 ring-kumo-line group-hover:flex md:right-4">
										{!isDraft && !isSent && folder !== Folders.ARCHIVE && (
											<Tooltip content="Arquivar" asChild>
												<Button
													variant="ghost"
													shape="square"
													size="sm"
													icon={<ArchiveIcon size={15} />}
													onClick={(e) => {
														e.stopPropagation();
														moveTo(email, Folders.ARCHIVE, "Arquivado");
													}}
													aria-label="Arquivar"
												/>
											</Tooltip>
										)}
										{!isDraft && (
											<Tooltip content={email.read ? "Marcar como não lido" : "Marcar como lido"} asChild>
												<Button
													variant="ghost"
													shape="square"
													size="sm"
													icon={email.read ? <EnvelopeSimpleIcon size={15} /> : <EnvelopeOpenIcon size={15} />}
													onClick={(e) => {
														e.stopPropagation();
														if (mailboxId) updateEmail.mutate({ mailboxId, id: email.id, data: { read: !email.read } });
													}}
													aria-label={email.read ? "Marcar como não lido" : "Marcar como lido"}
												/>
											</Tooltip>
										)}
										<Tooltip content={isTrash ? "Excluir definitivamente" : isDraft ? "Descartar" : "Mover para a lixeira"} asChild>
											<Button
												variant="ghost"
												shape="square"
												size="sm"
												icon={<TrashIcon size={15} />}
												onClick={(e) => {
													e.stopPropagation();
													requestDelete(email);
												}}
												aria-label="Excluir"
											/>
										</Tooltip>
									</div>
								</li>
							);
						})}
					</ul>
				) : (
					<FolderEmptyState folder={folder} onCompose={() => startCompose()} />
				)}
			</div>

			{totalCount > PAGE_SIZE && (
				<div className="flex shrink-0 justify-center border-t border-kumo-line py-2.5">
					<Pagination page={page} setPage={setPage} perPage={PAGE_SIZE} totalCount={totalCount} />
				</div>
			)}

			<Modal
				open={toDelete !== null}
				onOpenChange={(open) => !open && setToDelete(null)}
				tone="danger"
				icon={<TrashIcon size={20} weight="duotone" />}
				title={isDraft ? "Descartar rascunho?" : "Excluir definitivamente?"}
				description={
					isDraft
						? "O rascunho será apagado e não poderá ser recuperado."
						: "Este e-mail e seus anexos serão apagados para sempre."
				}
				footer={
					<>
						<Button variant="secondary" onClick={() => setToDelete(null)}>
							Cancelar
						</Button>
						<Button variant="destructive" onClick={confirmDelete}>
							{isDraft ? "Descartar" : "Excluir"}
						</Button>
					</>
				}
			/>
		</MailboxSplitView>
	);
}
