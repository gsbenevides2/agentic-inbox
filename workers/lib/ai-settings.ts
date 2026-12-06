/**
 * Configurações do assistente de IA (OpenRouter), guardadas em R2.
 *
 * A chave fica só no servidor: as rotas devolvem `AiSettingsView`, que traz
 * apenas se há chave e os últimos 4 caracteres.
 */
import { DEFAULT_AI_MODEL, type AiSettingsView } from "../../shared/ai";
import type { Env } from "../types";

const AI_SETTINGS_KEY = "config/ai.json";

export type StoredAiSettings = {
	apiKey: string;
	model: string;
	usdBrlManual: number;
};

function normalize(raw: unknown): StoredAiSettings {
	const r = (raw && typeof raw === "object" ? raw : {}) as Partial<StoredAiSettings>;
	const manual = Number(r.usdBrlManual);
	return {
		apiKey: typeof r.apiKey === "string" ? r.apiKey.trim() : "",
		model: typeof r.model === "string" && r.model.trim() ? r.model.trim() : DEFAULT_AI_MODEL,
		usdBrlManual: Number.isFinite(manual) && manual > 0 && manual < 1000 ? manual : 0,
	};
}

export async function getAiSettings(env: Env): Promise<StoredAiSettings> {
	const obj = await env.BUCKET.get(AI_SETTINGS_KEY);
	if (!obj) return normalize(null);
	try {
		return normalize(await obj.json());
	} catch {
		return normalize(null);
	}
}

export async function saveAiSettings(env: Env, settings: StoredAiSettings): Promise<StoredAiSettings> {
	const normalized = normalize(settings);
	await env.BUCKET.put(AI_SETTINGS_KEY, JSON.stringify(normalized));
	return normalized;
}

export function toView(s: StoredAiSettings): AiSettingsView {
	return {
		hasKey: !!s.apiKey,
		keyHint: s.apiKey ? s.apiKey.slice(-4) : "",
		model: s.model,
		usdBrlManual: s.usdBrlManual,
	};
}
