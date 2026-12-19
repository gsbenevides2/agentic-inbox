/**
 * Configurações do assistente de IA (Workers AI), guardadas em R2.
 * Não há chave de API: o acesso ao modelo é pelo binding `AI` do Worker.
 */
import { AI_MODEL_ID_RE, DEFAULT_AI_MODEL, type AiSettingsView } from "../../shared/ai";
import type { Env } from "../types";

const AI_SETTINGS_KEY = "config/ai.json";

export type StoredAiSettings = { model: string };

function normalize(raw: unknown): StoredAiSettings {
	const model = (raw as Partial<StoredAiSettings> | null)?.model;
	// Id fora do padrão do Workers AI (ex.: id antigo do OpenRouter) volta ao padrão.
	return { model: model && AI_MODEL_ID_RE.test(model) ? model : DEFAULT_AI_MODEL };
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
	return { model: s.model };
}
