// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Tooltip } from "@cloudflare/kumo";
import { ListIcon, MagnifyingGlassIcon, QuestionIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { EASE_OUT } from "~/lib/motion";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useUIStore } from "~/hooks/useUIStore";

const SEARCH_TIPS = [
	["de:ana", "remetente"],
	["para:joao@x.com", "destinatário"],
	["assunto:fatura", "assunto"],
	["é:naolido", "não lidos"],
	["é:favorito", "com estrela"],
	["tem:anexo", "com anexo"],
	["em:enviados", "pasta"],
	["depois:2026-01-01", "a partir da data"],
	["antes:2026-02-01", "até a data"],
] as const;

export default function Header() {
	const [searchQuery, setSearchQuery] = useState("");
	const [showTips, setShowTips] = useState(false);
	const { mailboxId } = useParams<{ mailboxId: string }>();
	const navigate = useNavigate();
	const location = useLocation();
	const [searchParams] = useSearchParams();
	const { toggleSidebar } = useUIStore();
	const inputRef = useRef<HTMLInputElement>(null);

	const isSearchPage = location.pathname.includes("/search");
	const urlQuery = searchParams.get("q") || "";
	useEffect(() => {
		if (isSearchPage) setSearchQuery(urlQuery);
	}, [urlQuery, isSearchPage]);

	// Atalho "/" para focar a busca
	useEffect(() => {
		const onKey = (e: globalThis.KeyboardEvent) => {
			if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
			const target = e.target as HTMLElement | null;
			if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
			e.preventDefault();
			inputRef.current?.focus();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	const performSearch = () => {
		const q = searchQuery.trim();
		if (mailboxId && q) {
			navigate(`/mailbox/${mailboxId}/search?q=${encodeURIComponent(q)}`);
			setShowTips(false);
			inputRef.current?.blur();
		}
	};

	const clearSearch = () => {
		setSearchQuery("");
		if (isSearchPage && mailboxId) navigate(`/mailbox/${mailboxId}/emails/inbox`);
	};

	const handleKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Enter") performSearch();
		if (e.key === "Escape") {
			if (searchQuery) clearSearch();
			else inputRef.current?.blur();
		}
	};

	return (
		<header className="relative z-10 flex h-14 shrink-0 items-center gap-2 border-b border-kumo-line px-3 md:px-4">
			<Button
				variant="ghost"
				shape="square"
				size="sm"
				icon={<ListIcon size={20} />}
				onClick={toggleSidebar}
				aria-label="Abrir menu"
				className="shrink-0 md:hidden"
			/>

			<div className="group/search relative max-w-xl flex-1">
				<MagnifyingGlassIcon
					size={16}
					className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-kumo-subtle transition-colors duration-200 group-focus-within/search:text-kumo-brand"
				/>
				<input
					ref={inputRef}
					type="search"
					aria-label="Buscar e-mails"
					placeholder="Buscar e-mails"
					value={searchQuery}
					onChange={(e) => setSearchQuery(e.target.value)}
					onKeyDown={handleKeyDown}
					onFocus={() => setShowTips(true)}
					onBlur={() => setTimeout(() => setShowTips(false), 150)}
					className="h-9 w-full rounded-lg bg-kumo-recessed pl-9 pr-16 text-sm text-kumo-default ring-1 ring-kumo-line placeholder:text-kumo-inactive transition focus:bg-kumo-control focus:outline-none focus:ring-2 focus:ring-kumo-brand/50 [&::-webkit-search-cancel-button]:hidden"
				/>
				<div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
					{searchQuery ? (
						<button
							type="button"
							onClick={clearSearch}
							className="rounded p-1 text-kumo-subtle transition-colors hover:bg-kumo-tint hover:text-kumo-default"
							aria-label="Limpar busca"
						>
							<XIcon size={14} />
						</button>
					) : (
						<kbd className="hidden rounded border border-kumo-line bg-kumo-base px-1.5 text-[11px] font-medium text-kumo-subtle sm:inline">
							/
						</kbd>
					)}
				</div>

				<AnimatePresence>
				{showTips && !searchQuery && (
					<motion.div
						initial={{ opacity: 0, y: -6, scale: 0.98 }}
						animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.18, ease: EASE_OUT } }}
						exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
						className="absolute left-0 right-0 top-full mt-2 origin-top rounded-xl bg-kumo-elevated p-3 shadow-2xl shadow-black/40 ring-1 ring-kumo-line"
					>
						<div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-kumo-subtle">
							<QuestionIcon size={14} /> Filtros de busca
						</div>
						<div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
							{SEARCH_TIPS.map(([op, desc]) => (
								<button
									key={op}
									type="button"
									onMouseDown={(e) => {
										e.preventDefault();
										setSearchQuery(`${op.split(":")[0]}:`);
										inputRef.current?.focus();
									}}
									className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left hover:bg-kumo-tint"
								>
									<code className="text-xs text-kumo-brand">{op}</code>
									<span className="text-xs text-kumo-subtle">{desc}</span>
								</button>
							))}
						</div>
					</motion.div>
				)}
				</AnimatePresence>
			</div>

			<div className="ml-auto flex items-center gap-1">
				<Tooltip content="Buscar" side="bottom" asChild>
					<Button
						variant="ghost"
						shape="square"
						size="sm"
						icon={<MagnifyingGlassIcon size={18} />}
						onClick={performSearch}
						aria-label="Buscar"
						className="hidden sm:inline-flex"
					/>
				</Tooltip>
			</div>
		</header>
	);
}
