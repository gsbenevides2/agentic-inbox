/**
 * Cliente OpenRouter (SDK oficial) e utilitários: catálogo de modelos,
 * informações da chave e cotação USD→BRL.
 */
import { OpenRouter } from "@openrouter/sdk";
import {
	FALLBACK_USD_BRL,
	type AiFxRate,
	type AiKeyInfo,
	type AiModelInfo,
} from "../../shared/ai";
import type { Env } from "../types";

export function createOpenRouter(env: Env, apiKey?: string): OpenRouter {
	return new OpenRouter({
		apiKey: apiKey || undefined,
		// Identificam o app nos painéis do OpenRouter.
		appTitle: "CF Email",
		httpReferer: "https://github.com/cloudflare/agentic-inbox",
		// Opcional: aponta para outro servidor compatível (testes locais).
		serverURL: env.OPENROUTER_BASE_URL || undefined,
		timeoutMs: 120_000,
	});
}

/** Mensagem legível a partir de um erro do SDK. */
export function describeOpenRouterError(err: unknown): { status: number; message: string } {
	const e = err as { statusCode?: number; message?: string; body?: string };
	const status = typeof e?.statusCode === "number" ? e.statusCode : 502;
	if (status === 401) return { status: 401, message: "Chave do OpenRouter inválida ou revogada. Confira em Configurações › IA." };
	if (status === 402) return { status: 402, message: "Créditos insuficientes no OpenRouter. Adicione saldo ou escolha um modelo mais barato." };
	if (status === 429) return { status: 429, message: "Limite de requisições do OpenRouter atingido. Tente novamente em instantes." };
	let detail = "";
	try {
		const parsed = e?.body ? JSON.parse(e.body) : null;
		detail = parsed?.error?.message ?? "";
	} catch {
		/* corpo não é JSON */
	}
	return { status, message: detail || e?.message || "Falha ao consultar o OpenRouter." };
}

const perMillion = (v: string | undefined) => {
	const n = Number(v);
	return Number.isFinite(n) && n > 0 ? n * 1_000_000 : 0;
};

/** Catálogo completo (somente texto), já reduzido ao que a tela usa. */
export async function listModels(env: Env, apiKey?: string): Promise<AiModelInfo[]> {
	const client = createOpenRouter(env, apiKey);
	const out: AiModelInfo[] = [];
	const pages = await client.models.list({});
	for await (const page of pages) {
		for (const m of page.result.data) {
			out.push({
				id: m.id,
				name: m.name,
				contextLength: m.contextLength ?? null,
				promptPerM: perMillion(m.pricing?.prompt),
				completionPerM: perMillion(m.pricing?.completion),
				supportsTools: (m.supportedParameters as string[]).includes("tools"),
				created: m.created,
			});
		}
	}
	return out;
}

export async function getKeyInfo(env: Env, apiKey: string): Promise<AiKeyInfo> {
	const client = createOpenRouter(env, apiKey);
	const { data } = await client.apiKeys.getCurrentKeyMetadata();
	return {
		label: data.label,
		usage: data.usage,
		usageDaily: data.usageDaily,
		usageWeekly: data.usageWeekly,
		usageMonthly: data.usageMonthly,
		limit: data.limit,
		limitRemaining: data.limitRemaining,
		isFreeTier: data.isFreeTier,
	};
}

// -- Cotação -----------------------------------------------------------

let fxCache: { rate: number; at: number } | null = null;
const FX_TTL_MS = 60 * 60 * 1000;

async function fetchAutoRate(): Promise<number | null> {
	if (fxCache && Date.now() - fxCache.at < FX_TTL_MS) return fxCache.rate;
	try {
		const res = await fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL", {
			signal: AbortSignal.timeout(4000),
		});
		if (!res.ok) return fxCache?.rate ?? null;
		const json = (await res.json()) as { USDBRL?: { bid?: string } };
		const rate = Number(json.USDBRL?.bid);
		if (!Number.isFinite(rate) || rate <= 0) return fxCache?.rate ?? null;
		fxCache = { rate, at: Date.now() };
		return rate;
	} catch {
		return fxCache?.rate ?? null;
	}
}

/** Cotação em uso: manual, se definida; senão automática; senão um valor fixo. */
export async function resolveFx(manual: number): Promise<AiFxRate> {
	const auto = await fetchAutoRate();
	const updatedAt = fxCache ? new Date(fxCache.at).toISOString() : null;
	if (manual > 0) return { rate: manual, source: "manual", auto, updatedAt };
	if (auto) return { rate: auto, source: "auto", auto, updatedAt };
	return { rate: FALLBACK_USD_BRL, source: "fallback", auto: null, updatedAt: null };
}
