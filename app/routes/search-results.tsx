// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Loader, Pagination, Tooltip, useKumoToastManager } from "@cloudflare/kumo";
import { ArrowLeftIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { EASE_OUT, springSnappy } from "~/lib/motion";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { getFolderDisplayName } from "shared/folders";
import MailboxSplitView from "~/components/MailboxSplitView";
import Avatar from "~/components/ui/Avatar";
import { BulkActionBar, SelectCheckbox } from "~/components/ui/BulkActionBar";
import { useEmailSelection } from "~/hooks/useEmailSelection";
import { stripSearchOperators } from "~/lib/search-parser";
import { formatListDate, getSnippetText } from "~/lib/utils";
import { useBulkEmailAction, useUpdateEmail } from "~/queries/emails";
import { SEARCH_PAGE_SIZE, useSearchEmails } from "~/queries/search";
import { useUIStore } from "~/hooks/useUIStore";
import type { Email } from "~/types";

export function meta() {
	return [{ title: "Busca · CF Email" }];
}

function highlightTerms(text: string, query: string): React.ReactNode {
	const freeText = stripSearchOperators(query);
	if (!freeText || !text) return text;
	const escaped = freeText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const parts = text.split(new RegExp(`(${escaped})`, "gi"));
	if (parts.length === 1) return text;
	const lower = freeText.toLowerCase();
	return parts.map((part, i) =>
		part.toLowerCase() === lower ? (
			<mark key={i} className="rounded-sm bg-kumo-warning/25 px-0.5 text-kumo-default">
				{part}
			</mark>
		) : (
			part
		),
	);
}

const TIPS = ["de:nome", "é:naolido", "tem:anexo", "em:enviados", "depois:2026-01-01"];

export default function SearchResultsRoute() {
	const { mailboxId } = useParams<{ mailboxId: string }>();
	const [searchParams] = useSearchParams();
	const navigate = useNavigate();
	const { selectedEmailId, isComposing, selectEmail, closePanel } = useUIStore();
	const updateEmail = useUpdateEmail();
	const toast = useKumoToastManager();
	const urlQuery = searchParams.get("q") || "";
	const [page, setPage] = useState(1);
	const searchKey = useMemo(() => `${mailboxId ?? ""}::${urlQuery}`, [mailboxId, urlQuery]);
	const prevSearchKeyRef = useRef(searchKey);
	const searchChanged = prevSearchKeyRef.current !== searchKey;
	const currentPage = searchChanged ? 1 : page;

	useEffect(() => {
		if (!searchChanged) return;
		prevSearchKeyRef.current = searchKey;
		setPage(1);
		closePanel();
	}, [closePanel, searchChanged, searchKey]);

	const { data: searchData, isLoading } = useSearchEmails(mailboxId, urlQuery, currentPage);
	const results = searchData?.results ?? [];
	const totalCount = searchData?.totalCount ?? 0;

	const resultIds = useMemo(() => results.map((e) => e.id), [results]);
	const selection = useEmailSelection(resultIds);
	const { clear: clearSelection } = selection;
	const bulkAction = useBulkEmailAction();

	// Seleção não sobrevive a nova busca nem a outra página.
	useEffect(() => {
		clearSelection();
	}, [clearSelection, searchKey, currentPage]);

	const handleRowClick = (email: Email) => {
		selectEmail(email.id);
		if (!email.read && mailboxId) updateEmail.mutate({ mailboxId, id: email.id, data: { read: true } });
	};

	/** Resultados não são agrupados por conversa: a ação vale só para os e-mails marcados. */
	const runBulk = (action: "read" | "unread" | "trash", message: string) => {
		const rows = results.filter((e) => selection.isSelected(e.id));
		if (!mailboxId || rows.length === 0) return;
		const emailIds = rows.map((e) => e.id);
		if (action === "trash" && selectedEmailId && emailIds.includes(selectedEmailId)) closePanel();
		bulkAction.mutate(
			{ mailboxId, emailIds, action },
			{
				onSuccess: () => toast.add({ title: message }),
				onError: () => toast.add({ title: "Não foi possível concluir a ação", variant: "error" }),
			},
		);
		clearSelection();
	};
	const selectedCount = selection.count;

	return (
		<MailboxSplitView selectedEmailId={selectedEmailId} isComposing={isComposing}>
			{selectedCount > 0 && (
				<BulkActionBar
					count={selectedCount}
					allSelected={selection.allSelected}
					onToggleAll={selection.toggleAll}
					onMarkRead={() => runBulk("read", `${selectedCount} ${selectedCount === 1 ? "e-mail marcado" : "e-mails marcados"} como lido${selectedCount === 1 ? "" : "s"}`)}
					onMarkUnread={() => runBulk("unread", `${selectedCount} ${selectedCount === 1 ? "e-mail marcado" : "e-mails marcados"} como não lido${selectedCount === 1 ? "" : "s"}`)}
					onDelete={() => runBulk("trash", `${selectedCount} ${selectedCount === 1 ? "e-mail movido" : "e-mails movidos"} para a lixeira`)}
					deleteLabel="Mover para a lixeira"
					onClear={clearSelection}
					busy={bulkAction.isPending}
				/>
			)}
			<div className={`flex h-14 shrink-0 items-center gap-2 border-b border-kumo-line px-3 md:px-4 ${selectedCount > 0 ? "hidden" : ""}`}>
				<Tooltip content="Voltar à caixa de entrada" side="bottom" asChild>
					<Button
						variant="ghost"
						shape="square"
						size="sm"
						icon={<ArrowLeftIcon size={18} />}
						onClick={() => navigate(`/mailbox/${mailboxId}/emails/inbox`)}
						aria-label="Voltar à caixa de entrada"
					/>
				</Tooltip>
				<div className="min-w-0 flex-1">
					<h1 className="truncate text-[15px] font-semibold text-kumo-default">Resultados da busca</h1>
					{!isLoading && (
						<div className="truncate text-xs text-kumo-subtle">
							{totalCount} resultado{totalCount !== 1 ? "s" : ""}
							{urlQuery ? ` para “${urlQuery}”` : ""}
						</div>
					)}
				</div>
			</div>

			<div className="flex-1 overflow-y-auto">
				{isLoading ? (
					<div className="flex justify-center py-16">
						<Loader size="lg" />
					</div>
				) : results.length === 0 ? (
					<div className="flex flex-col items-center justify-center px-6 py-24 text-center">
						<div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-kumo-fill text-kumo-subtle">
							<MagnifyingGlassIcon size={30} weight="duotone" />
						</div>
						<h3 className="mb-1.5 text-[15px] font-semibold text-kumo-default">Nada encontrado</h3>
						<p className="max-w-xs text-sm text-kumo-subtle">
							{urlQuery
								? `Nenhum e-mail corresponde a “${urlQuery}”. Tente outras palavras.`
								: "Digite um termo para buscar por assunto, remetente ou conteúdo."}
						</p>
						<div className="mt-4 flex max-w-sm flex-wrap justify-center gap-1.5">
							{TIPS.map((t) => (
								<code key={t} className="rounded-md bg-kumo-fill px-2 py-0.5 text-xs text-kumo-strong">
									{t}
								</code>
							))}
						</div>
					</div>
				) : (
					<ul key={`${urlQuery}-${currentPage}`} className="m-0 list-none p-0">
						{results.map((email, index) => {
							const isSelected = selectedEmailId === email.id;
							const snippet = getSnippetText(email.snippet, 140);
							return (
								<motion.li
									key={email.id}
									initial={{ opacity: 0, y: 8 }}
									animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease: EASE_OUT, delay: Math.min(index, 12) * 0.025 } }}
									role="button"
									tabIndex={0}
									onClick={() => handleRowClick(email)}
									onKeyDown={(e) => {
										if (e.key === "Enter" || e.key === " ") {
											e.preventDefault();
											handleRowClick(email);
										}
									}}
									className={`group relative flex cursor-pointer items-start gap-3 border-b border-kumo-line px-4 py-3 transition-colors md:px-5 ${
										isSelected ? "bg-kumo-brand/10" : "hover:bg-kumo-tint"
									}`}
								>
									{isSelected && (
										<motion.span layoutId="search-row-selected" transition={springSnappy} className="absolute inset-y-0 left-0 w-[3px] bg-kumo-brand" />
									)}
									<div
										className={`mt-3 transition-opacity duration-150 ${
											selection.isSelected(email.id) || selectedCount > 0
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
											label="Selecionar e-mail"
										/>
									</div>
									<div className="relative mt-0.5">
										<Avatar name={email.sender} size="md" />
										{!email.read && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-kumo-brand ring-2 ring-kumo-base" />}
									</div>
									<div className="min-w-0 flex-1">
										<div className="flex items-center gap-2">
											<span className={`truncate text-[13.5px] ${!email.read ? "font-semibold text-kumo-default" : "text-kumo-strong"}`}>
												{highlightTerms(email.sender.split("@")[0], urlQuery)}
											</span>
											{email.folder_name && (
												<span className="shrink-0 rounded bg-kumo-fill px-1.5 text-[11px] text-kumo-subtle">
													{getFolderDisplayName(email.folder_id || email.folder_name)}
												</span>
											)}
											<span className="ml-auto shrink-0 text-xs tabular-nums text-kumo-subtle">{formatListDate(email.date)}</span>
										</div>
										<div className={`mt-0.5 truncate text-[13px] ${!email.read ? "font-medium text-kumo-default" : "text-kumo-strong"}`}>
											{highlightTerms(email.subject || "(sem assunto)", urlQuery)}
										</div>
										{snippet && <div className="mt-0.5 truncate text-[12.5px] text-kumo-subtle">{highlightTerms(snippet, urlQuery)}</div>}
									</div>
								</motion.li>
							);
						})}
					</ul>
				)}
			</div>

			{totalCount > SEARCH_PAGE_SIZE && (
				<div className="flex shrink-0 justify-center border-t border-kumo-line py-2.5">
					<Pagination text={({ pageShowingRange, totalCount }) => `Mostrando ${pageShowingRange} de ${totalCount}`} page={currentPage} setPage={setPage} perPage={SEARCH_PAGE_SIZE} totalCount={totalCount} />
				</div>
			)}
		</MailboxSplitView>
	);
}
