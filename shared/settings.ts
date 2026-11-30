/**
 * Tipos e valores padrão de configuração compartilhados entre o frontend e o worker.
 *
 * - Configurações globais (AppSettings) ficam em R2 em `config/settings.json`.
 * - Configurações por caixa (MailboxSettings) ficam em `mailboxes/<email>.json`.
 */

export type GotifySettings = {
	enabled: boolean;
	/** URL base do servidor Gotify, ex.: https://gotify.exemplo.com */
	url: string;
	/** Token de aplicativo do Gotify */
	token: string;
	/** Prioridade padrão das mensagens (0–10) */
	priority: number;
};

export type AppSettings = {
	/**
	 * URL pública do app (sem barra no final). Usada no pixel de rastreamento
	 * e nos links das notificações. O caminho /t/* precisa ser público.
	 */
	publicUrl: string;
	gotify: GotifySettings;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
	publicUrl: "",
	gotify: { enabled: false, url: "", token: "", priority: 5 },
};

export type OpenNotificationMode = "off" | "first" | "all";

export type MailboxNotificationSettings = {
	/** Notificar quando um novo e-mail chegar */
	newEmail: boolean;
	/** Notificar quando um e-mail rastreado for aberto */
	opens: OpenNotificationMode;
	/** Notificar quando um envio falhar */
	failures: boolean;
};

export type MailboxTrackingSettings = {
	/** Valor padrão do botão "Rastrear abertura" no editor */
	opens: boolean;
};

export const DEFAULT_NOTIFICATION_SETTINGS: MailboxNotificationSettings = {
	newEmail: true,
	opens: "first",
	failures: true,
};

export const DEFAULT_TRACKING_SETTINGS: MailboxTrackingSettings = {
	opens: false,
};

export function normalizeAppSettings(raw: unknown): AppSettings {
	const r = (raw && typeof raw === "object" ? raw : {}) as Partial<AppSettings>;
	const g = (r.gotify && typeof r.gotify === "object" ? r.gotify : {}) as Partial<GotifySettings>;
	const priority = Number(g.priority);
	return {
		publicUrl: typeof r.publicUrl === "string" ? r.publicUrl.trim().replace(/\/+$/, "") : "",
		gotify: {
			enabled: Boolean(g.enabled),
			url: typeof g.url === "string" ? g.url.trim().replace(/\/+$/, "") : "",
			token: typeof g.token === "string" ? g.token.trim() : "",
			priority: Number.isFinite(priority) ? Math.min(10, Math.max(0, Math.round(priority))) : 5,
		},
	};
}

export function resolveNotificationSettings(raw: unknown): MailboxNotificationSettings {
	const r = (raw && typeof raw === "object" ? raw : {}) as Partial<MailboxNotificationSettings>;
	return {
		newEmail: r.newEmail ?? DEFAULT_NOTIFICATION_SETTINGS.newEmail,
		opens: r.opens === "off" || r.opens === "all" || r.opens === "first" ? r.opens : DEFAULT_NOTIFICATION_SETTINGS.opens,
		failures: r.failures ?? DEFAULT_NOTIFICATION_SETTINGS.failures,
	};
}

export function resolveTrackingSettings(raw: unknown): MailboxTrackingSettings {
	const r = (raw && typeof raw === "object" ? raw : {}) as Partial<MailboxTrackingSettings>;
	return { opens: r.opens ?? DEFAULT_TRACKING_SETTINGS.opens };
}

/** Status de entrega de um e-mail enviado. */
export type DeliveryStatus = "pending" | "sent" | "failed";

export interface TrackingOpenEvent {
	id: number;
	opened_at: string;
	user_agent: string | null;
	country: string | null;
	suspicious: boolean;
}

export interface EmailTracking {
	email_id: string;
	recipient: string | null;
	track_opens: boolean;
	delivery_status: DeliveryStatus;
	provider_message_id: string | null;
	error_code: string | null;
	error_message: string | null;
	created_at: string;
	sent_at: string | null;
	open_count: number;
	first_opened_at: string | null;
	last_opened_at: string | null;
	events: TrackingOpenEvent[];
}
