/**
 * Tipos compartilhados entre o frontend e o worker para o assistente de IA
 * (OpenRouter): configurações, catálogo de modelos e painel de consumo.
 */

export const DEFAULT_AI_MODEL = "anthropic/claude-sonnet-5.5";

/** Cotação usada se a consulta automática falhar e não houver valor manual. */
export const FALLBACK_USD_BRL = 5.5;

/** O que o frontend enxerga: a chave nunca volta inteira. */
export type AiSettingsView = {
	hasKey: boolean;
	/** Últimos 4 caracteres da chave salva, só para identificação. */
	keyHint: string;
	model: string;
	/** Cotação manual USD→BRL; 0 = usar a cotação automática. */
	usdBrlManual: number;
};

export type AiSettingsUpdate = {
	/** Nova chave. Omitida = mantém a atual. String vazia = remove. */
	apiKey?: string;
	model?: string;
	usdBrlManual?: number;
};

export type AiModelInfo = {
	id: string;
	name: string;
	contextLength: number | null;
	/** USD por 1 milhão de tokens. */
	promptPerM: number;
	completionPerM: number;
	supportsTools: boolean;
	created: number;
};

export type AiKeyInfo = {
	label: string;
	/** Gasto total acumulado da chave, em USD. */
	usage: number;
	usageDaily: number;
	usageWeekly: number;
	usageMonthly: number;
	/** Limite de crédito da chave, em USD (null = sem limite). */
	limit: number | null;
	limitRemaining: number | null;
	isFreeTier: boolean;
};

export type AiFxRate = {
	/** Cotação em uso (BRL por 1 USD). */
	rate: number;
	source: "manual" | "auto" | "fallback";
	/** Cotação automática mais recente, se obtida. */
	auto: number | null;
	updatedAt: string | null;
};

export type AiUsageTotals = {
	requests: number;
	promptTokens: number;
	completionTokens: number;
	totalTokens: number;
	costUsd: number;
};

export type AiUsageByModel = AiUsageTotals & { model: string };
export type AiUsageByDay = AiUsageTotals & { day: string };

export type AiUsageRecent = {
	id: number;
	createdAt: string;
	model: string;
	promptTokens: number;
	completionTokens: number;
	costUsd: number;
};

export type AiUsageSummary = {
	days: number;
	since: string;
	totals: AiUsageTotals;
	byModel: AiUsageByModel[];
	byDay: AiUsageByDay[];
	recent: AiUsageRecent[];
	fx: AiFxRate;
};
