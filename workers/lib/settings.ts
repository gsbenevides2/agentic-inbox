/**
 * Leitura e escrita das configurações globais e por caixa de e-mail (R2).
 */
import { normalizeAppSettings, type AppSettings } from "../../shared/settings";
import type { Env } from "../types";

const APP_SETTINGS_KEY = "config/settings.json";

export async function getAppSettings(env: Env): Promise<AppSettings> {
	const obj = await env.BUCKET.get(APP_SETTINGS_KEY);
	if (!obj) return normalizeAppSettings(null);
	try {
		return normalizeAppSettings(await obj.json());
	} catch {
		return normalizeAppSettings(null);
	}
}

export async function saveAppSettings(env: Env, settings: unknown): Promise<AppSettings> {
	const normalized = normalizeAppSettings(settings);
	await env.BUCKET.put(APP_SETTINGS_KEY, JSON.stringify(normalized));
	return normalized;
}

export async function getMailboxSettings(
	env: Env,
	mailboxId: string,
): Promise<Record<string, unknown> | null> {
	const obj = await env.BUCKET.get(`mailboxes/${mailboxId}.json`);
	if (!obj) return null;
	try {
		return (await obj.json()) as Record<string, unknown>;
	} catch {
		return {};
	}
}

/**
 * URL pública usada no pixel de rastreamento e nos links das notificações.
 * Prefere a configuração salva; cai para a origem da requisição atual.
 */
export function resolvePublicUrl(settings: AppSettings, requestOrigin?: string | null): string | null {
	if (settings.publicUrl) return settings.publicUrl;
	if (requestOrigin) return requestOrigin.replace(/\/+$/, "");
	return null;
}
