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
				result.date_end = normalizeDate(value);
				break;
			case "after":
				result.date_start = normalizeDate(value);
				break;
		}
	}

	return result;
}

/**
 * Normalize a date string to ISO format. Accepts YYYY-MM-DD or various
 * Date-parseable strings.
 */
function normalizeDate(value: string): string | undefined {
	try {
		const d = new Date(value);
		if (isNaN(d.getTime())) return undefined;
		return d.toISOString();
	} catch {
		return undefined;
	}
}
