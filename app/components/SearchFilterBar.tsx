// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import {
	CalendarBlankIcon,
	CheckIcon,
	EnvelopeSimpleIcon,
	FolderSimpleIcon,
	PaperclipIcon,
	PaperPlaneRightIcon,
	StarIcon,
	TextAaIcon,
	UserIcon,
	UsersIcon,
	XIcon,
	type Icon,
} from "@phosphor-icons/react";
import { type FormEvent, type ReactNode, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { ToolbarPopover } from "~/components/editor/ToolbarPopover";
import DateRangeCalendar from "~/components/ui/DateRangeCalendar";
import { Field, inputClass } from "~/components/ui/Field";
import { useFolders } from "~/queries/folders";
import {
	buildSearchQuery,
	countActiveFilters,
	EMPTY_FILTERS,
	filtersFromQuery,
	type SearchFilters,
	toDateKey,
} from "~/lib/search-parser";
import { FOLDER_DISPLAY_NAMES } from "shared/folders";

/** "2026-12-06" → "06/12" */
function shortDate(key: string): string {
	const [, m, d] = key.split("-");
	return `${d}/${m}`;
}

function periodLabel(start: string, end: string): string {
	if (start && end) return `${shortDate(start)} – ${shortDate(end)}`;
	if (start) return `desde ${shortDate(start)}`;
	if (end) return `até ${shortDate(end)}`;
	return "Período";
}

function daysAgoKey(days: number): string {
	const d = new Date();
	d.setDate(d.getDate() - days);
	return toDateKey(d);
}

function FilterChip({
	icon,
	label,
	active,
	onClick,
	pressed,
	ariaHasPopup,
}: {
	icon: ReactNode;
	label: string;
	active: boolean;
	onClick: () => void;
	/** Chips de alternância (aria-pressed); os que abrem painel usam popup. */
	pressed?: boolean;
	ariaHasPopup?: boolean;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			aria-pressed={pressed}
			aria-haspopup={ariaHasPopup ? "dialog" : undefined}
			className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset transition-colors ${
				active
					? "bg-kumo-brand/15 text-kumo-brand ring-kumo-brand/40"
					: "text-kumo-strong ring-kumo-line hover:bg-kumo-tint hover:text-kumo-default"
			}`}
		>
			{icon}
			<span className="whitespace-nowrap">{label}</span>
		</button>
	);
}

/** Painel do período: calendário de intervalo + atalhos. */
function PeriodPanel({
	filters,
	onApply,
}: {
	filters: SearchFilters;
	onApply: (start: string, end: string) => void;
}) {
	const [range, setRange] = useState({ start: filters.start, end: filters.end });
	const presets: { label: string; range: () => { start: string; end: string } }[] = [
		{ label: "Últimos 7 dias", range: () => ({ start: daysAgoKey(6), end: toDateKey(new Date()) }) },
		{ label: "Últimos 30 dias", range: () => ({ start: daysAgoKey(29), end: toDateKey(new Date()) }) },
		{
			label: "Este mês",
			range: () => {
				const now = new Date();
				return { start: toDateKey(new Date(now.getFullYear(), now.getMonth(), 1)), end: toDateKey(now) };
			},
		},
	];

	return (
		<div>
			<DateRangeCalendar
				start={range.start}
				end={range.end}
				onChange={(start, end) => setRange({ start, end })}
			/>
			<div className="mt-2 flex flex-wrap gap-1 border-t border-kumo-line pt-2">
				{presets.map((p) => (
					<button
						key={p.label}
						type="button"
						onClick={() => setRange(p.range())}
						className="rounded-md px-2 py-1 text-xs text-kumo-strong ring-1 ring-kumo-line transition-colors hover:bg-kumo-tint"
					>
						{p.label}
					</button>
				))}
			</div>
			<div className="mt-2 flex items-center justify-between gap-2">
				<button
					type="button"
					onClick={() => setRange({ start: "", end: "" })}
					className="rounded-md px-2 py-1 text-xs text-kumo-subtle transition-colors hover:bg-kumo-tint hover:text-kumo-default"
				>
					Limpar
				</button>
				<button
					type="button"
					onClick={() => onApply(range.start, range.end)}
					className="rounded-md bg-kumo-brand px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
				>
					Aplicar
				</button>
			</div>
		</div>
	);
}

/** Painel de remetente, destinatário e assunto. */
function PeopleSubjectPanel({
	filters,
	onApply,
}: {
	filters: SearchFilters;
	onApply: (values: Pick<SearchFilters, "from" | "to" | "subject">) => void;
}) {
	const [draft, setDraft] = useState({ from: filters.from, to: filters.to, subject: filters.subject });
	const submit = (e: FormEvent) => {
		e.preventDefault();
		onApply(draft);
	};
	const fields: { key: keyof typeof draft; label: string; placeholder: string; icon: Icon }[] = [
		{ key: "from", label: "Remetente", placeholder: "ana@exemplo.com", icon: UserIcon },
		{ key: "to", label: "Destinatário", placeholder: "joao@exemplo.com", icon: PaperPlaneRightIcon },
		{ key: "subject", label: "Assunto", placeholder: "fatura, reunião…", icon: TextAaIcon },
	];
	return (
		<form onSubmit={submit} className="flex flex-col gap-2.5">
			{fields.map(({ key, label, placeholder, icon: Ico }) => (
				<Field key={key} label={label} htmlFor={`filter-${key}`}>
					<div className="relative">
						<Ico size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-kumo-subtle" />
						<input
							id={`filter-${key}`}
							value={draft[key]}
							placeholder={placeholder}
							onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
							className={`${inputClass} pl-8`}
							autoFocus={key === "from"}
						/>
					</div>
				</Field>
			))}
			<div className="flex items-center justify-between gap-2 pt-0.5">
				<button
					type="button"
					onClick={() => setDraft({ from: "", to: "", subject: "" })}
					className="rounded-md px-2 py-1 text-xs text-kumo-subtle transition-colors hover:bg-kumo-tint hover:text-kumo-default"
				>
					Limpar
				</button>
				<button
					type="submit"
					className="rounded-md bg-kumo-brand px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
				>
					Aplicar
				</button>
			</div>
		</form>
	);
}

/**
 * Barra de filtros abaixo do cabeçalho. Cada controle escreve operadores na
 * busca (é:naolido, depois:…, em:…), então a URL continua sendo a única fonte
 * da verdade e os filtros digitados à mão também aparecem marcados aqui.
 */
export default function SearchFilterBar() {
	const { mailboxId } = useParams<{ mailboxId: string }>();
	const location = useLocation();
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const { data: folders = [] } = useFolders(mailboxId);

	const isSearchPage = location.pathname.includes("/search");
	const urlQuery = isSearchPage ? searchParams.get("q") || "" : "";
	const filters = useMemo(() => filtersFromQuery(urlQuery), [urlQuery]);
	const activeCount = countActiveFilters(filters);

	if (!mailboxId || location.pathname.includes("/settings")) return null;

	const commit = (next: SearchFilters) => {
		const q = buildSearchQuery(next);
		if (!q) {
			if (isSearchPage) navigate(`/mailbox/${mailboxId}/emails/inbox`);
			return;
		}
		navigate(`/mailbox/${mailboxId}/search?q=${encodeURIComponent(q)}`, { replace: isSearchPage });
	};

	/** Limpa só os filtros estruturados; o texto livre continua. */
	const clearStructured = () => commit({ ...EMPTY_FILTERS, text: filters.text });

	const periodActive = !!(filters.start || filters.end);
	const peopleActive = !!(filters.from || filters.to || filters.subject);

	return (
		<div
			role="toolbar"
			aria-label="Filtros de busca"
			className="relative z-10 flex shrink-0 flex-wrap items-center gap-1.5 border-b border-kumo-line px-3 py-2 md:px-4"
		>
			<ToolbarPopover
				width={284}
				trigger={({ toggle }) => (
					<FilterChip
						icon={<CalendarBlankIcon size={14} />}
						label={periodLabel(filters.start, filters.end)}
						active={periodActive}
						onClick={toggle}
						ariaHasPopup
					/>
				)}
			>
				{(close) => (
					<PeriodPanel
						filters={filters}
						onApply={(start, end) => {
							close();
							commit({ ...filters, start, end });
						}}
					/>
				)}
			</ToolbarPopover>

			<FilterChip
				icon={<EnvelopeSimpleIcon size={14} weight={filters.unread ? "fill" : "regular"} />}
				label="Não lidos"
				active={filters.unread}
				pressed={filters.unread}
				onClick={() => commit({ ...filters, unread: !filters.unread })}
			/>
			<FilterChip
				icon={<StarIcon size={14} weight={filters.starred ? "fill" : "regular"} />}
				label="Com estrela"
				active={filters.starred}
				pressed={filters.starred}
				onClick={() => commit({ ...filters, starred: !filters.starred })}
			/>
			<FilterChip
				icon={<PaperclipIcon size={14} />}
				label="Com anexo"
				active={filters.attachment}
				pressed={filters.attachment}
				onClick={() => commit({ ...filters, attachment: !filters.attachment })}
			/>

			<ToolbarPopover
				width={200}
				trigger={({ toggle }) => (
					<FilterChip
						icon={<FolderSimpleIcon size={14} />}
						label={filters.folder ? (FOLDER_DISPLAY_NAMES[filters.folder] ?? filters.folder) : "Pasta"}
						active={!!filters.folder}
						onClick={toggle}
						ariaHasPopup
					/>
				)}
			>
				{(close) => {
					const options = [
						{ id: "", name: "Qualquer pasta" },
						...folders.map((f) => ({ id: f.id, name: FOLDER_DISPLAY_NAMES[f.id] ?? f.name })),
					];
					return (
						<div>
							<div className="px-2 pb-1.5 pt-0.5 text-[11px] font-semibold uppercase tracking-wider text-kumo-inactive">Pasta</div>
							{options.map((o) => {
								const selected = filters.folder === o.id;
								return (
									<button
										key={o.id || "any"}
										type="button"
										onClick={() => {
											close();
											commit({ ...filters, folder: o.id });
										}}
										className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors ${
											selected ? "bg-kumo-brand/10 text-kumo-brand" : "text-kumo-strong hover:bg-kumo-tint"
										}`}
									>
										{o.name}
										{selected && <CheckIcon size={14} />}
									</button>
								);
							})}
						</div>
					);
				}}
			</ToolbarPopover>

			<ToolbarPopover
				width={260}
				trigger={({ toggle }) => (
					<FilterChip
						icon={<UsersIcon size={14} />}
						label={peopleActive ? `Pessoas e assunto · ${[filters.from, filters.to, filters.subject].filter(Boolean).length}` : "Pessoas e assunto"}
						active={peopleActive}
						onClick={toggle}
						ariaHasPopup
					/>
				)}
			>
				{(close) => (
					<PeopleSubjectPanel
						filters={filters}
						onApply={(values) => {
							close();
							commit({ ...filters, ...values });
						}}
					/>
				)}
			</ToolbarPopover>

			{activeCount > 0 && (
				<button
					type="button"
					onClick={clearStructured}
					className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-xs text-kumo-subtle transition-colors hover:bg-kumo-tint hover:text-kumo-default"
				>
					<XIcon size={12} />
					Limpar filtros
				</button>
			)}
		</div>
	);
}
