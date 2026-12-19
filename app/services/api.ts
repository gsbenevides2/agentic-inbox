// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import type {
	AiModelInfo,
	AiSettingsUpdate,
	AiSettingsView,
	AiUsageSummary,
} from "shared/ai";
import type { GmailClientUpdate, GmailClientView, GmailSettingsView, GmailSyncResult } from "shared/gmail";
import type { AppSettings, Email, EmailTracking, Folder, Mailbox } from "~/types";

const REQUEST_TIMEOUT_MS = 30_000;

export class ApiError extends Error {
	status: number;
	body: Record<string, unknown>;

	constructor(status: number, body: Record<string, unknown>) {
		super((body.error as string) || `A requisição falhou (${status}).`);
		this.name = "ApiError";
		this.status = status;
		this.body = body;
	}
}

async function request<T>(
	url: string,
	options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
	const { timeoutMs = REQUEST_TIMEOUT_MS, ...init } = options;
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), timeoutMs);

	// Combine caller signal (e.g. TanStack Query abort) with our timeout signal
	const signal = init.signal
		? AbortSignal.any([init.signal, controller.signal])
		: controller.signal;

	try {
		const res = await fetch(url, {
			...init,
			signal,
			headers: {
				"Content-Type": "application/json",
				...(init.headers as Record<string, string>),
			},
		});

		if (!res.ok) {
			const body = await res.json().catch(() => ({}));
			throw new ApiError(res.status, body as Record<string, unknown>);
		}

		if (res.status === 204) return undefined as T;

		const contentType = res.headers.get("content-type") ?? "";
		if (contentType.includes("application/json")) {
			return res.json() as Promise<T>;
		}
		return res.blob() as unknown as T;
	} catch (e) {
		if (e instanceof DOMException && e.name === "AbortError" && controller.signal.aborted && !init.signal?.aborted) {
			throw new ApiError(408, { error: "O servidor demorou demais para responder." });
		}
		if (e instanceof TypeError) {
			throw new ApiError(0, { error: "Não foi possível conectar ao servidor." });
		}
		throw e;
	} finally {
		clearTimeout(timeout);
	}
}

function get<T>(url: string, opts?: { params?: Record<string, string>; responseType?: string; signal?: AbortSignal }) {
	const query = opts?.params ? `?${new URLSearchParams(opts.params)}` : "";
	return request<T>(`${url}${query}`, {
		method: "GET",
		signal: opts?.signal,
		...(opts?.responseType === "blob" ? { headers: { Accept: "*/*" } } : {}),
	});
}

/** Resposta de um turno do assistente de IA. `messages` é o histórico a ser devolvido no próximo turno. */
export interface AssistantTurnResponse {
	messages: unknown[];
	reply: string;
	trace: { label: string }[];
	drafts: string[];
}

function post<T>(url: string, body?: unknown, opts?: { signal?: AbortSignal; timeoutMs?: number }) {
	return request<T>(url, {
		method: "POST",
		signal: opts?.signal,
		timeoutMs: opts?.timeoutMs,
		body: body != null ? JSON.stringify(body) : undefined,
	});
}

const SEND_TIMEOUT_MS = 120_000;

export interface SendResult {
	id: string;
	status: "sent";
	/** true se o pixel de abertura foi incluído no envio */
	tracking: boolean;
}

function put<T>(url: string, body?: unknown) {
	return request<T>(url, {
		method: "PUT",
		body: body != null ? JSON.stringify(body) : undefined,
	});
}

function del<T>(url: string) {
	return request<T>(url, { method: "DELETE" });
}

// ---------- Typed response shapes ----------

interface EmailListResponse {
	emails: Email[];
	totalCount: number;
}

// ---------- API client ----------

const api = {
	// Config
	getConfig: () =>
		get<{ domains: string[]; emailAddresses: string[] }>("/api/v1/config"),

	// Configurações globais (Gotify, URL pública)
	getAppSettings: () => get<AppSettings>("/api/v1/settings"),
	updateAppSettings: (settings: AppSettings) => put<AppSettings>("/api/v1/settings", settings),
	testGotify: (settings?: AppSettings) =>
		post<{ ok: true }>("/api/v1/settings/gotify/test", settings ?? {}),

	// Mailboxes
	listMailboxes: () => get<Mailbox[]>("/api/v1/mailboxes"),
	createMailbox: (email: string, name: string, settings?: unknown) =>
		post<Mailbox>("/api/v1/mailboxes", { email, name, settings }),
	getMailbox: (mailboxId: string) =>
		get<Mailbox>(`/api/v1/mailboxes/${mailboxId}`),
	updateMailbox: (mailboxId: string, settings: unknown) =>
		put<Mailbox>(`/api/v1/mailboxes/${mailboxId}`, { settings }),
	deleteMailbox: (mailboxId: string) =>
		del<void>(`/api/v1/mailboxes/${mailboxId}`),
	// Caixas protegidas (uma senha para todas)
	getVault: () => get<{ hasPassword: boolean; unlocked: boolean }>("/api/v1/vault"),
	unlockVault: (password: string) => post<{ ok: true }>("/api/v1/vault/unlock", { password }),
	lockVault: () => post<{ ok: true }>("/api/v1/vault/lock", {}),
	changeVaultPassword: (current: string, password: string) =>
		put<{ ok: true }>("/api/v1/vault/password", { current, password }),
	getProtectedIds: () => get<string[]>("/api/v1/vault/protected"),
	protectMailbox: (mailboxId: string, password?: string) =>
		put<{ ok: true }>(`/api/v1/mailboxes/${mailboxId}/lock`, { password }),
	unprotectMailbox: (mailboxId: string) => del<void>(`/api/v1/mailboxes/${mailboxId}/lock`),

	// Emails
	listEmails: (mailboxId: string, params: Record<string, string>, opts?: { signal?: AbortSignal }) =>
		get<EmailListResponse | Email[]>(`/api/v1/mailboxes/${mailboxId}/emails`, { params, signal: opts?.signal }),
	sendEmail: (mailboxId: string, email: unknown) =>
		post<SendResult>(`/api/v1/mailboxes/${mailboxId}/emails`, email, { timeoutMs: SEND_TIMEOUT_MS }),
	getTracking: (mailboxId: string, emailId: string, opts?: { signal?: AbortSignal }) =>
		get<EmailTracking>(`/api/v1/mailboxes/${mailboxId}/emails/${emailId}/tracking`, { signal: opts?.signal }),
	getEmail: (mailboxId: string, id: string, opts?: { signal?: AbortSignal }) =>
		get<Email>(`/api/v1/mailboxes/${mailboxId}/emails/${id}`, { signal: opts?.signal }),
	updateEmail: (mailboxId: string, id: string, data: unknown) =>
		put<Email>(`/api/v1/mailboxes/${mailboxId}/emails/${id}`, data),
	deleteEmail: (mailboxId: string, id: string) =>
		del<void>(`/api/v1/mailboxes/${mailboxId}/emails/${id}`),
	// IA (Workers AI)
	getAiSettings: () => get<AiSettingsView>("/api/v1/ai/settings"),
	updateAiSettings: (update: AiSettingsUpdate) => put<AiSettingsView>("/api/v1/ai/settings", update),
	searchAiModels: (q: string) => get<AiModelInfo[]>(`/api/v1/ai/models?q=${encodeURIComponent(q)}`),
	getAiUsage: (mailboxId: string, days: number) =>
		get<AiUsageSummary>(`/api/v1/mailboxes/${mailboxId}/ai/usage?days=${days}`),
	// Gmail (API do Gmail via OAuth)
	getGmail: (mailboxId: string) => get<GmailSettingsView>(`/api/v1/mailboxes/${mailboxId}/gmail`),
	getGmailClient: () => get<GmailClientView>("/api/v1/gmail/client"),
	updateGmailClient: (update: GmailClientUpdate) => put<GmailClientView>("/api/v1/gmail/client", update),
	/** Conta nova: a caixa é criada quando o Google devolve o usuário. */
	connectGmailAccount: () => post<{ url: string }>("/api/v1/gmail/connect", {}),
	/** Reconectar uma caixa que já é de uma conta Gmail. */
	connectGmail: (mailboxId: string) => post<{ url: string }>(`/api/v1/mailboxes/${mailboxId}/gmail/connect`, {}),
	disconnectGmail: (mailboxId: string) =>
		post<GmailSettingsView>(`/api/v1/mailboxes/${mailboxId}/gmail/disconnect`, {}),
	syncGmail: (mailboxId: string) => post<GmailSyncResult>(`/api/v1/mailboxes/${mailboxId}/gmail/sync`, {}),
	getContacts: (mailboxId: string, q: string) =>
		get<{ email: string; count: number }[]>(`/api/v1/mailboxes/${mailboxId}/contacts?q=${encodeURIComponent(q)}`),
	uploadChatImage: (mailboxId: string, image: string) =>
		post<{ id: string }>(`/api/v1/mailboxes/${mailboxId}/assistant/images`, { image }),
	assistantChat: (mailboxId: string, body: { messages: unknown[]; userMessage: string; imageIds?: string[] }) =>
		post<AssistantTurnResponse>(`/api/v1/mailboxes/${mailboxId}/assistant`, body, { timeoutMs: 180_000 }),
	bulkEmailAction: (
		mailboxId: string,
		body: { emailIds: string[]; threadIds: string[]; action: "read" | "unread" | "trash" | "delete" },
	) => post<{ affected: number }>(`/api/v1/mailboxes/${mailboxId}/emails/bulk`, body),
	moveEmail: (mailboxId: string, id: string, folderId: string) =>
		post<void>(`/api/v1/mailboxes/${mailboxId}/emails/${id}/move`, { folderId }),
	getThread: (mailboxId: string, threadId: string, opts?: { signal?: AbortSignal }) =>
		get<Email[]>(`/api/v1/mailboxes/${mailboxId}/threads/${threadId}`, { signal: opts?.signal }),
	markThreadRead: (mailboxId: string, threadId: string) =>
		post<void>(`/api/v1/mailboxes/${mailboxId}/threads/${threadId}/read`),
	getAttachment: (mailboxId: string, emailId: string, attachmentId: string) =>
		get<Blob>(`/api/v1/mailboxes/${mailboxId}/emails/${emailId}/attachments/${attachmentId}`, { responseType: "blob" }),
	saveDraft: (
		mailboxId: string,
		draft: {
			to?: string;
			cc?: string;
			bcc?: string;
			subject?: string;
			body: string;
			in_reply_to?: string;
			thread_id?: string;
			draft_id?: string;
		},
	) => post<{ draft_id: string }>(`/api/v1/mailboxes/${mailboxId}/drafts`, draft),
	replyToEmail: (mailboxId: string, emailId: string, email: unknown) =>
		post<SendResult>(`/api/v1/mailboxes/${mailboxId}/emails/${emailId}/reply`, email, { timeoutMs: SEND_TIMEOUT_MS }),
	forwardEmail: (mailboxId: string, emailId: string, email: unknown) =>
		post<SendResult>(`/api/v1/mailboxes/${mailboxId}/emails/${emailId}/forward`, email, { timeoutMs: SEND_TIMEOUT_MS }),

	// Folders
	listFolders: (mailboxId: string) =>
		get<Folder[]>(`/api/v1/mailboxes/${mailboxId}/folders`),
	createFolder: (mailboxId: string, name: string) =>
		post<Folder>(`/api/v1/mailboxes/${mailboxId}/folders`, { name }),
	updateFolder: (mailboxId: string, id: string, name: string) =>
		put<Folder>(`/api/v1/mailboxes/${mailboxId}/folders/${id}`, { name }),
	deleteFolder: (mailboxId: string, id: string) =>
		del<void>(`/api/v1/mailboxes/${mailboxId}/folders/${id}`),

	// Search
	searchEmails: (mailboxId: string, params: Record<string, string>) =>
		get<EmailListResponse | Email[]>(`/api/v1/mailboxes/${mailboxId}/search`, { params }),
};

export default api;
