// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

/**
 * Parse a Gmail-style search query into structured filters.
 *
 * Também aceita operadores em português: de:, para:, assunto:, em:/pasta:,
 * é:naolido, é:favorito, tem:anexo, antes:, depois:.
 *
 * Supported operators:
 *   from:user@example.com    — filter by sender
 *   to:user@example.com      — filter by recipient
 *   subject:hello             — filter by subject
 *   in:inbox / in:sent        — filter by folder
 *   is:unread / is:read       — filter by read status
 *   is:starred                — filter by starred status
 *   has:attachment             — filter by attachment presence
 *   before:2025-01-01         — emails before date
 *   after:2025-01-01          — emails after date
 *
 * Quoted values are supported: from:"John Doe" subject:"Re: Hello"
 * Everything that isn't an operator becomes the free-text query.
 */

export interface ParsedSearch {
	query: string;
	from?: string;
	to?: string;
	subject?: string;
	folder?: string;
	is_read?: boolean;
	is_starred?: boolean;
	has_attachment?: boolean;
	date_start?: string;
	date_end?: string;
}

// Operadores aceitos (inglês e português) → operador canônico
const OPERATOR_ALIASES: Record<string, string> = {
	from: "from", de: "from",
	to: "to", para: "to",
	subject: "subject", assunto: "subject",
	in: "in", em: "in", pasta: "in",
	is: "is", "é": "is", e: "is", esta: "is", "está": "is",
	has: "has", tem: "has",
	before: "before", antes: "before", ate: "before", "até": "before",
	after: "after", depois: "after", desde: "after",
};

const FOLDER_ALIASES: Record<string, string> = {
	entrada: "inbox", "caixa-de-entrada": "inbox",
	enviados: "sent", enviado: "sent",
	rascunhos: "draft", rascunho: "draft", drafts: "draft",
	arquivados: "archive", arquivo: "archive", arquivado: "archive",
	lixeira: "trash",
};

const OP_NAMES = Object.keys(OPERATOR_ALIASES)
	.sort((a, b) => b.length - a.length)
	.map((op) => op.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
	.join("|");

// Matches operator:value or operator:"quoted value" (precedido de início ou espaço)
const OPERATOR_RE = new RegExp(`(^|\\s)(${OP_NAMES}):(?:"([^"]*?)"|(\\S+))`, "gi");

/** Remove os operadores, deixando apenas o texto livre (usado para realce). */
export function stripSearchOperators(input: string): string {
	return input.replace(new RegExp(OPERATOR_RE.source, "gi"), " ").replace(/\s+/g, " ").trim();
}

function normalizeFlag(value: string): string {
	return value
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z]/g, "");
}

export function parseSearchQuery(input: string): ParsedSearch {
	const result: ParsedSearch = { query: "" };
	const matches: { op: string; value: string }[] = [];
	const re = new RegExp(OPERATOR_RE.source, "gi");
	let match: RegExpExecArray | null;
	while ((match = re.exec(input)) !== null) {
		const op = OPERATOR_ALIASES[match[2].toLowerCase()];
		const value = match[3] ?? match[4] ?? "";
		if (op) matches.push({ op, value });
	}

	result.query = stripSearchOperators(input);

	for (const { op, value } of matches) {
		switch (op) {
			case "from":
				result.from = value;
				break;
			case "to":
				result.to = value;
				break;
			case "subject":
				result.subject = value;
				break;
			case "in": {
				const v = value.toLowerCase();
				result.folder = FOLDER_ALIASES[v] ?? v;
				break;
			}
			case "is":
				switch (normalizeFlag(value)) {
					case "unread":
					case "naolido":
					case "naolida":
						result.is_read = false;
						break;
					case "read":
					case "lido":
					case "lida":
						result.is_read = true;
						break;
					case "starred":
					case "favorito":
					case "estrela":
					case "comestrela":
						result.is_starred = true;
						break;
					case "unstarred":
					case "semestrela":
						result.is_starred = false;
						break;
				}
				break;
			case "has":
				if (["attachment", "anexo", "anexos"].includes(normalizeFlag(value))) {
					result.has_attachment = true;
				}
				break;
			case "before":
				result.date_end = normalizeDate(value, true);
				break;
			case "after":
				result.date_start = normalizeDate(value, false);
				break;
		}
	}

	return result;
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Normalize a date string to ISO format. YYYY-MM-DD is read as a local day:
 * start of the day for `after:`, end of the day for `before:` (inclusive).
 */
function normalizeDate(value: string, endOfDay: boolean): string | undefined {
	try {
		const m = DATE_ONLY_RE.exec(value.trim());
		const d = m
			? new Date(+m[1], +m[2] - 1, +m[3], endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0)
			: new Date(value);
		if (isNaN(d.getTime())) return undefined;
		return d.toISOString();
	} catch {
		return undefined;
	}
}

/* ------------------------------------------------------------------ *
 * Filtros estruturados (usados pela barra de filtros)
 * ------------------------------------------------------------------ */

/** Data local no formato YYYY-MM-DD. */
export function toDateKey(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Converte um ISO (vindo de normalizeDate) de volta para YYYY-MM-DD local. */
export function dateKeyFromIso(iso: string | undefined): string {
	if (!iso) return "";
	const d = new Date(iso);
	return isNaN(d.getTime()) ? "" : toDateKey(d);
}

export interface SearchFilters {
	/** Texto livre */
	text: string;
	from: string;
	to: string;
	subject: string;
	/** Id canônico da pasta (inbox, sent, …) ou vazio para qualquer pasta */
	folder: string;
	/** Apenas não lidos */
	unread: boolean;
	/** Apenas com estrela */
	starred: boolean;
	/** Apenas com anexo */
	attachment: boolean;
	/** YYYY-MM-DD (inclusive) ou vazio */
	start: string;
	/** YYYY-MM-DD (inclusive) ou vazio */
	end: string;
}

export const EMPTY_FILTERS: SearchFilters = {
	text: "",
	from: "",
	to: "",
	subject: "",
	folder: "",
	unread: false,
	starred: false,
	attachment: false,
	start: "",
	end: "",
};

/** Lê a query da URL e devolve os filtros que a barra consegue representar. */
export function filtersFromQuery(input: string): SearchFilters {
	const p = parseSearchQuery(input);
	return {
		text: p.query,
		from: p.from ?? "",
		to: p.to ?? "",
		subject: p.subject ?? "",
		folder: p.folder ?? "",
		unread: p.is_read === false,
		starred: p.is_starred === true,
		attachment: p.has_attachment === true,
		start: dateKeyFromIso(p.date_start),
		end: dateKeyFromIso(p.date_end),
	};
}

/** Valor de operador: aspas quando há espaço. */
function operatorValue(value: string): string {
	const clean = value.replace(/"/g, "").trim();
	return /\s/.test(clean) ? `"${clean}"` : clean;
}

/** Monta a query de busca (com operadores em português) a partir dos filtros. */
export function buildSearchQuery(f: SearchFilters): string {
	const parts: string[] = [];
	const text = f.text.trim();
	if (text) parts.push(text);
	if (f.from.trim()) parts.push(`de:${operatorValue(f.from)}`);
	if (f.to.trim()) parts.push(`para:${operatorValue(f.to)}`);
	if (f.subject.trim()) parts.push(`assunto:${operatorValue(f.subject)}`);
	if (f.folder) parts.push(`em:${f.folder}`);
	if (f.unread) parts.push("é:naolido");
	if (f.starred) parts.push("é:favorito");
	if (f.attachment) parts.push("tem:anexo");
	if (f.start) parts.push(`depois:${f.start}`);
	if (f.end) parts.push(`antes:${f.end}`);
	return parts.join(" ");
}

/** Quantos filtros estruturados estão ativos (sem contar o texto livre). */
export function countActiveFilters(f: SearchFilters): number {
	return [f.from, f.to, f.subject, f.folder, f.start || f.end]
		.filter(Boolean).length + (f.unread ? 1 : 0) + (f.starred ? 1 : 0) + (f.attachment ? 1 : 0);
}
