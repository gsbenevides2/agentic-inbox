/**
 * Tipos compartilhados entre o frontend e o worker para o assistente de IA
 * (Workers AI): configurações, catálogo de modelos e painel de consumo.
 */

export const DEFAULT_AI_MODEL = "@cf/openai/gpt-oss-120b";

/** Qualquer modelo do catálogo do Workers AI pode ser usado digitando o id. */
export const AI_MODEL_ID_RE = /^@(cf|hf)\/[\w.\-:/]{1,150}$/;

/** Modelos do Workers AI com suporte a chamada de ferramentas (o assistente depende disso). */
export const AI_MODELS: AiModelInfo[] = [
	{ id: "@cf/openai/gpt-oss-120b", name: "GPT-OSS 120B", contextLength: 128_000 },
	{ id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", name: "Llama 3.3 70B (rápido)", contextLength: 24_000 },
	{ id: "@cf/meta/llama-4-scout-17b-16e-instruct", name: "Llama 4 Scout 17B", contextLength: 131_000 },
	{ id: "@cf/mistralai/mistral-small-3.1-24b-instruct", name: "Mistral Small 3.1 24B", contextLength: 128_000 },
	{ id: "@cf/openai/gpt-oss-20b", name: "GPT-OSS 20B", contextLength: 128_000 },
	{ id: "@cf/qwen/qwen3-30b-a3b-fp8", name: "Qwen3 30B", contextLength: 32_768 },
];

/** O que o frontend enxerga. */
export type AiSettingsView = {
	model: string;
};

export type AiSettingsUpdate = {
	model?: string;
};

export type AiModelInfo = {
	id: string;
	name: string;
	contextLength: number | null;
	/** Só preenchido na busca do catálogo. */
	supportsTools?: boolean;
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
};
