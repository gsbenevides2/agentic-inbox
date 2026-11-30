// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

/**
 * Consolidated date formatting utilities.
 *
 * Previously spread across `app/lib/utils.ts` (4 functions) and
 * `workers/lib/html.ts` (`formatEmailDate`). Now one canonical set
 * imported by both the frontend and backend.
 */

const LOCALE = "pt-BR";

/** Parse safely — returns null on invalid dates instead of NaN-date. */
function safeParse(dateStr: string | undefined | null): Date | null {
	if (!dateStr) return null;
	try {
		const d = new Date(dateStr);
		return isNaN(d.getTime()) ? null : d;
	} catch {
		return null;
	}
}

/**
 * Email list rows.
 * - Hoje: "15:42"
 * - Este ano: "15 de abr."
 * - Mais antigo: "15 de abr. de 2024"
 */
export function formatListDate(dateStr: string): string {
	const date = safeParse(dateStr);
	if (!date) return dateStr;

	const now = new Date();
	if (date.toDateString() === now.toDateString()) {
		return date.toLocaleTimeString(LOCALE, {
			hour: "2-digit",
			minute: "2-digit",
		});
	}
	if (date.getFullYear() === now.getFullYear()) {
		return date.toLocaleDateString(LOCALE, {
			month: "short",
			day: "numeric",
		});
	}
	return date.toLocaleDateString(LOCALE, {
		month: "short",
		day: "numeric",
		year: "numeric",
	});
}

/**
 * Email detail header.
 * "Tue, Apr 15, 3:42 PM"
 */
export function formatDetailDate(dateStr: string): string {
	const date = safeParse(dateStr);
	if (!date) return dateStr;

	return date.toLocaleDateString(LOCALE, {
		weekday: "short",
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	});
}

/**
 * Thread message headers — time only.
 * "3:42 PM"
 */
export function formatShortDate(dateStr: string): string {
	const date = safeParse(dateStr);
	if (!date) return dateStr;

	return date.toLocaleTimeString(LOCALE, {
		hour: "2-digit",
		minute: "2-digit",
	});
}

/**
 * Data e hora completas, ex.: "29/11/2026, 14:05".
 */
export function formatFullDate(dateStr: string | null | undefined): string {
	const date = safeParse(dateStr);
	if (!date) return dateStr ?? "";
	return date.toLocaleString(LOCALE, {
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

/**
 * Tempo relativo curto, ex.: "agora", "há 5 min", "há 2 h", "há 3 dias".
 */
export function formatRelative(dateStr: string | null | undefined): string {
	const date = safeParse(dateStr);
	if (!date) return "";
	const diff = Math.round((Date.now() - date.getTime()) / 1000);
	if (diff < 45) return "agora";
	if (diff < 3600) return `há ${Math.round(diff / 60)} min`;
	if (diff < 86400) return `há ${Math.round(diff / 3600)} h`;
	const days = Math.round(diff / 86400);
	if (days < 30) return `há ${days} dia${days > 1 ? "s" : ""}`;
	return formatListDate(date.toISOString());
}

/**
 * Compose quoted replies & backend quoted blocks.
 * "Tue, Apr 15, 2026, 3:42 PM"
 *
 * Uses explicit "pt-BR" locale for deterministic output on both browser
 * and Cloudflare Workers (which support `toLocaleString`).
 */
export function formatQuotedDate(dateStr: string | undefined): string {
	if (!dateStr) return "";
	const date = safeParse(dateStr);
	if (!date) return dateStr;

	return date.toLocaleString(LOCALE, {
		weekday: "short",
		day: "numeric",
		month: "short",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: "America/Sao_Paulo",
	});
}
