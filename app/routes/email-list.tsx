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
	PaperPlaneTiltIcon,
	PencilSimpleLineIcon,
	TrashIcon,
	TrayIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { formatListDate } from "shared/dates";
import { Folders, getFolderDisplayName } from "shared/folders";
import MailboxSplitView from "~/components/MailboxSplitView";
import { TrackingBadge } from "~/components/tracking/Tracking";
import Avatar from "~/components/ui/Avatar";
import { BulkActionBar, SelectCheckbox } from "~/components/ui/BulkActionBar";
import { AnimatedCount, StarButton } from "~/components/ui/Micro";
import Modal from "~/components/ui/Modal";
import { useEmailSelection } from "~/hooks/useEmailSelection";
import { EASE_OUT, springSnappy } from "~/lib/motion";
import { getSnippetText } from "~/lib/utils";
import {
	type BulkEmailAction,
	useBulkEmailAction,
	useDeleteEmail,
	useEmails,
	useMarkThreadRead,
	useMoveEmail,
	useUpdateEmail,
} from "~/queries/emails";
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

/** Linhas entram em cascata; cada linha removida colapsa e desliza para fora. */
const rowVariants = {
	initial: { opacity: 0, y: 10 },
	animate: (i: number) => ({
		opacity: 1,
		y: 0,
		transition: { duration: 0.3, ease: EASE_OUT, delay: Math.min(i, 12) * 0.025 },
	}),
	exit: {
		opacity: 0,
		x: -32,
		height: 0,
		transition: { opacity: { duration: 0.15 }, x: { duration: 0.2, ease: EASE_OUT }, height: { duration: 0.24, ease: EASE_OUT, delay: 0.08 } },
	},
};

function EmailListSkeleton() {
	return (
		<div>
			{Array.from({ length: 9 }).map((_, i) => (
				<div
					key={i}
					className="flex items-center gap-3 border-b border-kumo-line px-4 py-3.5 md:px-5"
					style={{ opacity: 1 - i * 0.09 }}
				>
					<div className="h-9 w-9 rounded-full shimmer" />
					<div className="flex-1 space-y-2">
						<div className="flex items-center gap-2">
							<div className="h-3 w-28 rounded shimmer" />
							<div className="ml-auto h-3 w-10 rounded shimmer" />
						</div>
						<div className="h-2.5 w-3/4 rounded shimmer" />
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
		<motion.div
			initial={{ opacity: 0, scale: 0.97 }}
			animate={{ opacity: 1, scale: 1 }}
			transition={{ duration: 0.3, ease: EASE_OUT }}
			className="flex flex-col items-center justify-center px-6 py-24 text-center"
		>
			<div className="mb-4 flex h-16 w-16 animate-float items-center justify-center rounded-2xl bg-kumo-fill text-kumo-subtle">
				{config.icon}
			</div>
			<h3 className="mb-1.5 text-[15px] font-semibold text-kumo-default">{config.title}</h3>
			<p className="mb-5 max-w-xs text-sm text-kumo-subtle">{config.description}</p>
			{config.showCompose && (
				<Button variant="primary" size="sm" icon={<PencilSimpleLineIcon size={15} />} onClick={onCompose}>
					Escrever e-mail
				</Button>
			)}
		</motion.div>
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
	/** Itens escondidos de forma otimista (arquivados/excluídos) até o servidor confirmar. */
	const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
	/** E-mails que chegaram depois do carregamento inicial (recebem um destaque). */
	const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());
	const seenIdsRef = useRef<Set<string> | null>(null);
	const toastManager = useKumoToastManager();

	const queryClient = useQueryClient();
	const updateEmail = useUpdateEmail();
	const markThreadRead = useMarkThreadRead();
	const deleteEmail = useDeleteEmail();
	const moveEmail = useMoveEmail();

	const params = useMemo(() => ({ folder: folder || "", page: String(page), limit: String(PAGE_SIZE) }), [folder, page]);
	const { data: emailData, isFetching: isRefreshing, isLoading } = useEmails(mailboxId, params, { refetchInterval: 30_000 });
	const emails = emailData?.emails ?? [];
	const visibleEmails = useMemo(() => emails.filter((e) => !removedIds.has(e.id)), [emails, removedIds]);
	const totalCount = Math.max(0, (emailData?.totalCount ?? 0) - (emails.length - visibleEmails.length));
	const { data: folders = [] } = useFolders(mailboxId);

	const visibleIds = useMemo(() => visibleEmails.map((e) => e.id), [visibleEmails]);
	const selection = useEmailSelection(visibleIds);
	const { clear: clearSelection } = selection;
	const bulkAction = useBulkEmailAction();
	const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

	const isSent = folder === Folders.SENT;
	const isDraft = folder === Folders.DRAFT;
	const isTrash = folder === Folders.TRASH;
	const listKey = `${mailboxId}/${folder}/${page}`;

	const folderName = useMemo(() => {
		if (!folder) return "Caixa de entrada";
		const custom = folders.find((f) => f.id === folder);
		const system = getFolderDisplayName(folder);
		return Object.values(Folders).includes(folder as never) ? system : custom?.name || system;
	}, [folders, folder]);
	const unread = folders.find((f) => f.id === folder)?.unreadCount ?? 0;

	// Troca de pasta fecha o painel, volta à primeira página e zera os estados visuais.
	const prevFolderRef = useRef<string | undefined>(undefined);
	useEffect(() => {
		const key = `${mailboxId}/${folder}`;
		const changed = prevFolderRef.current !== key;
		prevFolderRef.current = key;
		if (changed) {
			closePanel();
			setPage(1);
			setRemovedIds(new Set());
			setFreshIds(new Set());
			seenIdsRef.current = null;
		}
	}, [mailboxId, folder, closePanel]);

	// Seleção não sobrevive a troca de pasta ou de página.
	useEffect(() => {
		clearSelection();
	}, [mailboxId, folder, page, clearSelection]);

	// Detecta e-mails novos que chegaram pela atualização automática.
	useEffect(() => {
		if (!emailData) return;
		const ids = emailData.emails.map((e) => e.id);
		if (!seenIdsRef.current || page !== 1) {
			seenIdsRef.current = new Set(ids);
			return;
		}
		const incoming = ids.filter((id) => !seenIdsRef.current!.has(id));
		for (const id of ids) seenIdsRef.current.add(id);
		if (incoming.length === 0) return;
		setFreshIds((prev) => new Set([...prev, ...incoming]));
		const timer = setTimeout(() => {
			setFreshIds((prev) => {
				const next = new Set(prev);
				for (const id of incoming) next.delete(id);
				return next;
			});
		}, 2600);
		return () => clearTimeout(timer);
	}, [emailData, page]);

	// Link direto (?email=ID), usado pelas notificações do Gotify.
	const deepLinkId = searchParams.get("email");
	useEffect(() => {
		if (!deepLinkId) return;
		selectEmail(deepLinkId);
		if (mailboxId) updateEmail.mutate({ mailboxId, id: deepLinkId, data: { read: true } });
		const next = new URLSearchParams(searchParams);
		next.delete("email");
		setSearchParams(next, { replace: true });
	// eslint-disable-next-line react-hooks/exhaustive-deps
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

	const hide = useCallback((id: string) => setRemovedIds((prev) => new Set(prev).add(id)), []);
	const unhide = useCallback(
		(id: string) =>
			setRemovedIds((prev) => {
				const next = new Set(prev);
				next.delete(id);
				return next;
			}),
		[],
	);

	const moveTo = (email: Email, target: string, message: string) => {
		if (!mailboxId) return;
		hide(email.id);
		if (selectedEmailId === email.id) closePanel();
		moveEmail.mutate(
			{ mailboxId, id: email.id, folderId: target },
			{
				onError: () => {
					unhide(email.id);
					toastManager.add({ title: "Não foi possível mover o e-mail", variant: "error" });
				},
			},
		);
		toastManager.add({ title: message });
	};

	const requestDelete = (email: Email) => {
		if (isTrash || isDraft) setToDelete(email);
		else moveTo(email, Folders.TRASH, "Movido para a lixeira");
	};

	const confirmDelete = () => {
		if (!mailboxId || !toDelete) return;
		const target = toDelete;
		hide(target.id);
		if (selectedEmailId === target.id) closePanel();
		deleteEmail.mutate(
			{ mailboxId, id: target.id },
			{
				onError: () => {
					unhide(target.id);
					toastManager.add({ title: "Não foi possível excluir", variant: "error" });
				},
			},
		);
		toastManager.add({ title: isDraft ? "Rascunho descartado" : "E-mail excluído definitivamente" });
		setToDelete(null);
	};

	/**
	 * Aplica uma ação às linhas selecionadas. Cada linha é uma conversa, então a
	 * ação vale para todas as mensagens da thread.
	 */
	const runBulk = (action: BulkEmailAction, rows: Email[], message: string) => {
		if (!mailboxId || rows.length === 0) return;
		const emailIds = rows.map((e) => e.id);
		const threadIds = [...new Set(rows.map((e) => e.thread_id).filter((t): t is string => !!t))];
		const removes = action === "trash" || action === "delete";
		if (removes) setRemovedIds((prev) => new Set([...prev, ...emailIds]));
		if (selectedEmailId && emailIds.includes(selectedEmailId)) closePanel();
		bulkAction.mutate(
			{ mailboxId, emailIds, threadIds, action },
			{
				onSuccess: () => toastManager.add({ title: message }),
				onError: () => {
					if (removes) {
						setRemovedIds((prev) => {
							const next = new Set(prev);
							for (const id of emailIds) next.delete(id);
							return next;
						});
					}
					toastManager.add({ title: "Não foi possível concluir a ação", variant: "error" });
				},
			},
		);
		clearSelection();
	};

	const selectedRows = visibleEmails.filter((e) => selection.isSelected(e.id));
	const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
	const selectedCount = selectedRows.length;

	const handleBulkDelete = () => {
		// Na lixeira e em rascunhos a exclusão é definitiva e pede confirmação.
		if (isTrash || isDraft) setBulkDeleteOpen(true);
		else runBulk("trash", selectedRows, `${selectedCount} ${plural(selectedCount, "conversa movida", "conversas movidas")} para a lixeira`);
	};

	const confirmBulkDelete = () => {
		runBulk("delete", selectedRows, `${selectedCount} ${plural(selectedCount, "conversa excluída", "conversas excluídas")} definitivamente`);
		setBulkDeleteOpen(false);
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
			{selectedCount > 0 && (
				<BulkActionBar
					count={selectedCount}
					allSelected={selection.allSelected}
					onToggleAll={selection.toggleAll}
					onMarkRead={() => runBulk("read", selectedRows, `${selectedCount} ${plural(selectedCount, "conversa marcada", "conversas marcadas")} como lida${selectedCount > 1 ? "s" : ""}`)}
					onMarkUnread={() => runBulk("unread", selectedRows, `${selectedCount} ${plural(selectedCount, "conversa marcada", "conversas marcadas")} como não lida${selectedCount > 1 ? "s" : ""}`)}
					onDelete={handleBulkDelete}
					deleteLabel={isTrash || isDraft ? "Excluir definitivamente" : "Mover para a lixeira"}
					onClear={clearSelection}
					busy={bulkAction.isPending}
				/>
			)}
			<div
				className={`flex h-14 shrink-0 items-center justify-between gap-3 border-b border-kumo-line px-4 md:px-5 ${selectedCount > 0 ? "hidden" : ""}`}
			>
				<div className="min-w-0">
					<AnimatePresence mode="wait" initial={false}>
						<motion.h1
							key={folderName}
							initial={{ opacity: 0, y: 4 }}
							animate={{ opacity: 1, y: 0 }}
							exit={{ opacity: 0, y: -4 }}
							transition={{ duration: 0.15, ease: EASE_OUT }}
							className="truncate text-[15px] font-semibold text-kumo-default"
						>
							{folderName}
						</motion.h1>
					</AnimatePresence>
				</div>
				<div className="flex items-center gap-2">
					{totalCount > 0 && (
						<span className="hidden text-xs tabular-nums text-kumo-subtle sm:inline">
							{unread > 0 && !isSent && (
								<>
									<AnimatedCount value={unread} /> não lido{unread > 1 ? "s" : ""} ·{" "}
								</>
							)}
							<AnimatedCount value={totalCount} /> conversa{totalCount !== 1 ? "s" : ""}
						</span>
					)}
					<Tooltip content={isRefreshing ? "Atualizando…" : "Atualizar"} side="bottom" asChild>
						<Button
							variant="ghost"
							shape="square"
							size="sm"
							icon={
								<ArrowsClockwiseIcon
									size={17}
									className={`transition-transform duration-500 ${isRefreshing ? "animate-spin" : "hover:rotate-180"}`}
								/>
							}
							onClick={handleRefresh}
							disabled={isRefreshing}
							aria-label="Atualizar"
						/>
					</Tooltip>
				</div>
			</div>

			<div className="flex-1 overflow-y-auto overflow-x-hidden">
				{isLoading ? (
					<EmailListSkeleton />
				) : visibleEmails.length > 0 ? (
					<ul key={listKey} className="m-0 list-none p-0">
						<AnimatePresence initial>
							{visibleEmails.map((email, index) => {
								const isSelected = selectedEmailId === email.id;
								const unreadRow = hasUnread(email);
								const isFresh = freshIds.has(email.id);
								const snippet = getSnippetText(email.snippet, 140);
								const avatarName = isSent || isDraft ? (email.recipient || "?").split(",")[0] : email.sender;
								return (
									<motion.li
										key={email.id}
										layout="position"
										custom={index}
										variants={rowVariants}
										initial="initial"
										animate="animate"
										exit="exit"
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
										className="group relative cursor-pointer overflow-hidden border-b border-kumo-line outline-none"
									>
										{/* Fundo de seleção/hover */}
										<div
											className={`absolute inset-0 transition-colors duration-150 ${
												isSelected ? "bg-kumo-brand/10" : "group-hover:bg-kumo-tint group-focus-visible:bg-kumo-tint"
											}`}
										/>
										{/* Destaque de e-mail recém-chegado */}
										<AnimatePresence>
											{isFresh && (
												<motion.div
													initial={{ opacity: 0 }}
													animate={{ opacity: 1 }}
													exit={{ opacity: 0, transition: { duration: 1.2 } }}
													className="pointer-events-none absolute inset-0 bg-gradient-to-r from-kumo-brand/20 to-transparent"
												/>
											)}
										</AnimatePresence>
										{isSelected && (
											<motion.span
												layoutId="email-row-selected"
												transition={springSnappy}
												className="absolute inset-y-0 left-0 w-[3px] bg-kumo-brand"
											/>
										)}

										<div className="relative flex items-start gap-3 px-4 py-3 md:px-5">
											<div
												className={`mt-3.5 transition-opacity duration-150 ${
													selection.isSelected(email.id) || selection.count > 0
														? "opacity-100"
														: "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
												}`}
												onClick={(e) => e.stopPropagation()}
												onKeyDown={(e) => e.stopPropagation()}
											>
												<SelectCheckbox
													checked={selection.isSelected(email.id)}
													onToggle={(e) => {
														e.stopPropagation();
														selection.toggle(index, e.shiftKey);
													}}
													label="Selecionar conversa"
												/>
											</div>
											<div className="relative mt-0.5">
												<Avatar name={avatarName} email={avatarName} size="md" muted={isDraft} />
												<AnimatePresence>
													{unreadRow && (
														<motion.span
															initial={{ scale: 0 }}
															animate={{ scale: 1 }}
															exit={{ scale: 0 }}
															transition={springSnappy}
															className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-kumo-brand ring-2 ring-kumo-base"
														/>
													)}
												</AnimatePresence>
											</div>

											<div className="min-w-0 flex-1">
												<div className="flex items-center gap-2">
													<span
														className={`truncate text-[13.5px] transition-colors ${unreadRow ? "font-semibold text-kumo-default" : "text-kumo-strong"}`}
													>
														{formatParticipants(email)}
													</span>
													{(email.thread_count ?? 1) > 1 && (
														<span className="shrink-0 rounded-full bg-kumo-fill px-1.5 text-[11px] font-medium tabular-nums text-kumo-subtle">
															<AnimatedCount value={email.thread_count ?? 1} />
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
														className={`ml-auto shrink-0 text-xs tabular-nums transition-opacity duration-150 group-hover:opacity-0 ${
															unreadRow ? "font-medium text-kumo-default" : "text-kumo-subtle"
														}`}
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
													<StarButton
														starred={email.starred}
														onToggle={() => {
															if (mailboxId) updateEmail.mutate({ mailboxId, id: email.id, data: { starred: !email.starred } });
														}}
														className={`shrink-0 transition-opacity ${email.starred ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
													/>
												</div>
											</div>
										</div>

										{/* Ações ao passar o mouse */}
										<div className="pointer-events-none absolute right-3 top-2.5 flex translate-x-2 items-center gap-0.5 rounded-lg bg-kumo-elevated p-0.5 opacity-0 shadow-lg shadow-black/30 ring-1 ring-kumo-line transition-[opacity,transform] duration-150 ease-out group-hover:pointer-events-auto group-hover:translate-x-0 group-hover:opacity-100 md:right-4">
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
													className="hover:!text-kumo-danger"
												/>
											</Tooltip>
										</div>
									</motion.li>
								);
							})}
						</AnimatePresence>
					</ul>
				) : (
					<FolderEmptyState folder={folder} onCompose={() => startCompose()} />
				)}
			</div>

			{totalCount > PAGE_SIZE && (
				<div className="flex shrink-0 justify-center border-t border-kumo-line py-2.5">
					<Pagination text={({ pageShowingRange, totalCount }) => `Mostrando ${pageShowingRange} de ${totalCount}`} page={page} setPage={setPage} perPage={PAGE_SIZE} totalCount={totalCount} />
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

			<Modal
				open={bulkDeleteOpen}
				onOpenChange={(open) => !open && setBulkDeleteOpen(false)}
				tone="danger"
				icon={<TrashIcon size={20} weight="duotone" />}
				title={`Excluir ${selectedCount} ${plural(selectedCount, "conversa", "conversas")} definitivamente?`}
				description="As mensagens e seus anexos serão apagados para sempre. Essa ação não pode ser desfeita."
				footer={
					<>
						<Button variant="secondary" onClick={() => setBulkDeleteOpen(false)}>
							Cancelar
						</Button>
						<Button variant="destructive" onClick={confirmBulkDelete}>
							Excluir
						</Button>
					</>
				}
			/>
		</MailboxSplitView>
	);
}
