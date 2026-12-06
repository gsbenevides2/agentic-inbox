/**
 * Integração com o Gmail pela API do Gmail (OAuth 2.0 do Google).
 *
 * - As credenciais (Client ID/Secret) e o refresh token ficam só no servidor,
 *   em R2 (`gmail/<caixa>.json`). As rotas devolvem `GmailSettingsView`.
 * - Receber: `syncGmail` importa Entrada e Enviados para a caixa.
 * - Enviar: `sendViaGmail` monta o MIME e envia por `users.messages.send`.
 */
import PostalMime from "postal-mime";
import { b64urlToBytes, buildMime, bytesToB64url, type GmailOutgoing } from "./mime";
import { Folders } from "../../shared/folders";
import { GMAIL_SCOPES, type GmailClientView, type GmailSettingsView, type GmailSyncResult } from "../../shared/gmail";
import type { Env } from "../types";
import { getMailboxStub, stripHtmlToText } from "./email-helpers";
import { notifyMailbox } from "./gotify";

/** Endereços do Google. `GOOGLE_BASE_URL` (opcional) aponta tudo para um servidor de teste. */
const baseOf = (env: Env) => (env.GOOGLE_BASE_URL || "").replace(/\/+$/, "");
const apiUrl = (env: Env) => (baseOf(env) ? `${baseOf(env)}/gmail/v1/users/me` : "https://gmail.googleapis.com/gmail/v1/users/me");
const tokenUrl = (env: Env) => (baseOf(env) ? `${baseOf(env)}/token` : "https://oauth2.googleapis.com/token");
const authUrl = (env: Env) => (baseOf(env) ? `${baseOf(env)}/auth` : "https://accounts.google.com/o/oauth2/v2/auth");
const revokeUrl = (env: Env) => (baseOf(env) ? `${baseOf(env)}/revoke` : "https://oauth2.googleapis.com/revoke");

/** Quantos dias buscar na primeira sincronização. */
const FIRST_SYNC_DAYS = 30;
/** Mensagens baixadas por rodada (limita as subrequisições do Worker). */
const FETCH_PER_RUN = 20;
const MAX_LISTED_PER_LABEL = 300;
const MAX_NOTIFICATIONS = 5;

// -- Configuração guardada ------------------------------------------------

export type StoredGmail = {
	clientId: string;
	clientSecret: string;
	refreshToken: string;
	accountEmail: string;
	lastSyncAt: string | null;
	lastError: string | null;
	/** Marcador do histórico do Gmail: de onde ler as mudanças feitas lá. */
	historyId: string;
	/** O acesso concedido permite alterar a caixa (gmail.modify). */
	canModify: boolean;
};

const configKey = (mailboxId: string) => `gmail/${mailboxId.toLowerCase()}.json`;

function normalize(raw: unknown): StoredGmail {
	const r = (raw && typeof raw === "object" ? raw : {}) as Partial<StoredGmail>;
	const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
	return {
		clientId: s(r.clientId),
		clientSecret: s(r.clientSecret),
		refreshToken: s(r.refreshToken),
		accountEmail: s(r.accountEmail),
		lastSyncAt: typeof r.lastSyncAt === "string" ? r.lastSyncAt : null,
		lastError: typeof r.lastError === "string" ? r.lastError : null,
		historyId: s(r.historyId),
		canModify: r.canModify === true,
	};
}

export async function getGmailConfig(env: Env, mailboxId: string): Promise<StoredGmail> {
	const obj = await env.BUCKET.get(configKey(mailboxId));
	if (!obj) return normalize(null);
	try {
		return normalize(await obj.json());
	} catch {
		return normalize(null);
	}
}

export async function saveGmailConfig(env: Env, mailboxId: string, cfg: StoredGmail): Promise<StoredGmail> {
	const n = normalize(cfg);
	await env.BUCKET.put(configKey(mailboxId), JSON.stringify(n));
	return n;
}

export const isGmailConnected = (cfg: StoredGmail) => !!(cfg.clientId && cfg.clientSecret && cfg.refreshToken);

export function gmailRedirectUri(origin: string): string {
	return `${origin.replace(/\/+$/, "")}/api/v1/gmail/oauth/callback`;
}

// -- Cliente OAuth global ---------------------------------------------------

const CLIENT_KEY = "config/gmail-client.json";
export type StoredGmailClient = { clientId: string; clientSecret: string };

export async function getGmailClient(env: Env): Promise<StoredGmailClient> {
	const obj = await env.BUCKET.get(CLIENT_KEY);
	const empty = { clientId: "", clientSecret: "" };
	if (!obj) return empty;
	try {
		const r = (await obj.json()) as Partial<StoredGmailClient>;
		return {
			clientId: typeof r.clientId === "string" ? r.clientId.trim() : "",
			clientSecret: typeof r.clientSecret === "string" ? r.clientSecret.trim() : "",
		};
	} catch {
		return empty;
	}
}

export async function saveGmailClient(env: Env, c: StoredGmailClient): Promise<StoredGmailClient> {
	const n = { clientId: c.clientId.trim(), clientSecret: c.clientSecret.trim() };
	await env.BUCKET.put(CLIENT_KEY, JSON.stringify(n));
	return n;
}

export const toGmailClientView = (c: StoredGmailClient, redirectUri: string): GmailClientView => ({
	clientId: c.clientId,
	hasClientSecret: !!c.clientSecret,
	redirectUri,
});

/** Credenciais de uma caixa: as dela (contas antigas) ou as globais. */
export async function credentialsFor(env: Env, cfg: StoredGmail): Promise<StoredGmailClient> {
	if (cfg.clientId && cfg.clientSecret) return { clientId: cfg.clientId, clientSecret: cfg.clientSecret };
	return getGmailClient(env);
}

export async function deleteGmailConfig(env: Env, mailboxId: string): Promise<void> {
	await env.BUCKET.delete(configKey(mailboxId));
}

export function toGmailView(cfg: StoredGmail, pendingChanges = 0): GmailSettingsView {
	return {
		isGmailAccount: !!(cfg.clientId || cfg.refreshToken),
		connected: isGmailConnected(cfg),
		accountEmail: cfg.accountEmail,
		lastSyncAt: cfg.lastSyncAt,
		lastError: cfg.lastError,
		needsReconnect: isGmailConnected(cfg) && !cfg.canModify,
		pendingChanges,
	};
}

// -- OAuth ---------------------------------------------------------------

const STATE_TTL_MS = 10 * 60 * 1000;
const stateKey = (state: string) => `gmail-oauth/${state}.json`;

/** Cria o `state` (uso único) e devolve a URL de consentimento do Google. */
export async function startGmailOAuth(
	env: Env,
	/** Caixa que está reconectando; null = conta nova (a caixa é criada no retorno). */
	mailboxId: string | null,
	creds: { clientId: string },
	redirectUri: string,
): Promise<string> {
	const state = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
	await env.BUCKET.put(
		stateKey(state),
		JSON.stringify({ mailboxId: mailboxId ? mailboxId.toLowerCase() : null, redirectUri, exp: Date.now() + STATE_TTL_MS }),
	);
	const params = new URLSearchParams({
		client_id: creds.clientId,
		redirect_uri: redirectUri,
		response_type: "code",
		scope: GMAIL_SCOPES.join(" "),
		access_type: "offline",
		// Força a devolução do refresh token mesmo em reconexões.
		prompt: "consent",
		// Conta nova: deixa o usuário escolher a conta do Google na tela de consentimento.
		...(mailboxId ? { login_hint: mailboxId } : { include_granted_scopes: "false" }),
		state,
	});
	return `${authUrl(env)}?${params}`;
}

/** Consome o `state`. Devolve a caixa e a URI usadas, ou null se inválido/expirado. */
export async function consumeOAuthState(env: Env, state: string): Promise<{ mailboxId: string | null; redirectUri: string } | null> {
	if (!/^[0-9a-f]{48}$/.test(state)) return null;
	const obj = await env.BUCKET.get(stateKey(state));
	if (!obj) return null;
	await env.BUCKET.delete(stateKey(state));
	try {
		const v = (await obj.json()) as { mailboxId?: string | null; redirectUri?: string; exp?: number };
		if (!v.redirectUri || !v.exp || v.exp < Date.now()) return null;
		return { mailboxId: typeof v.mailboxId === "string" ? v.mailboxId : null, redirectUri: v.redirectUri };
	} catch {
		return null;
	}
}

export class GmailError extends Error {
	constructor(
		message: string,
		readonly status = 502,
		/** O acesso foi revogado/expirou: o usuário precisa reconectar. */
		readonly reconnect = false,
	) {
		super(message);
	}
}

async function tokenRequest(
	env: Env,
	body: Record<string, string>,
): Promise<{ access_token: string; expires_in: number; refresh_token?: string; scope: string }> {
	const res = await fetch(tokenUrl(env), {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams(body),
	});
	const json = (await res.json().catch(() => ({}))) as {
		access_token?: string;
		expires_in?: number;
		refresh_token?: string;
		scope?: string;
		error?: string;
		error_description?: string;
	};
	if (!res.ok || !json.access_token) {
		const revoked = json.error === "invalid_grant";
		throw new GmailError(
			revoked
				? "O acesso ao Gmail foi revogado ou expirou. Reconecte a conta."
				: `Google recusou a autenticação: ${json.error_description || json.error || res.status}`,
			revoked ? 401 : 502,
			revoked,
		);
	}
	return {
		access_token: json.access_token,
		expires_in: json.expires_in ?? 3600,
		refresh_token: json.refresh_token,
		scope: json.scope ?? "",
	};
}

export async function exchangeCode(env: Env, creds: StoredGmailClient, code: string, redirectUri: string) {
	return tokenRequest(env, {
		code,
		client_id: creds.clientId,
		client_secret: creds.clientSecret,
		redirect_uri: redirectUri,
		grant_type: "authorization_code",
	});
}

const accessCache = new Map<string, { token: string; exp: number }>();

async function accessToken(env: Env, mailboxId: string, cfg: StoredGmail): Promise<string> {
	const cacheId = `${mailboxId}:${cfg.refreshToken.slice(-8)}`;
	const hit = accessCache.get(cacheId);
	if (hit && hit.exp > Date.now() + 60_000) return hit.token;
	const t = await tokenRequest(env, {
		client_id: cfg.clientId,
		client_secret: cfg.clientSecret,
		refresh_token: cfg.refreshToken,
		grant_type: "refresh_token",
	});
	accessCache.set(cacheId, { token: t.access_token, exp: Date.now() + t.expires_in * 1000 });
	return t.access_token;
}

export async function revokeToken(env: Env, token: string): Promise<void> {
	await fetch(`${revokeUrl(env)}?token=${encodeURIComponent(token)}`, { method: "POST" }).catch(() => {});
}

// -- API do Gmail --------------------------------------------------------

async function gmail<T>(env: Env, token: string, path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`${apiUrl(env)}${path}`, {
		...init,
		headers: { authorization: `Bearer ${token}`, ...(init?.body ? { "content-type": "application/json" } : {}) },
	});
	if (!res.ok) {
		const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
		const detail = body.error?.message || `HTTP ${res.status}`;
		if (res.status === 401) throw new GmailError("O Gmail recusou o acesso. Reconecte a conta.", 401, true);
		if (res.status === 403 && /has not been used|disabled/i.test(detail)) {
			throw new GmailError("A API do Gmail não está ativada no projeto do Google Cloud. Ative-a e tente de novo.", 403);
		}
		if (res.status === 403 && /insufficient|scope/i.test(detail)) {
			throw new GmailError("O acesso concedido ao Gmail não permite alterar a caixa. Reconecte a conta.", 403, true);
		}
		if (res.status === 404) throw new GmailError(`Não encontrado no Gmail: ${detail}`, 404);
		if (res.status === 429) throw new GmailError("Limite de uso da API do Gmail atingido. Tente em instantes.", 429);
		throw new GmailError(`Erro do Gmail: ${detail}`, 502);
	}
	return (await res.json()) as T;
}

export async function fetchGmailProfileFull(env: Env, token: string): Promise<{ email: string; historyId: string }> {
	const p = await gmail<{ emailAddress: string; historyId: string }>(env, token, "/profile");
	return { email: p.emailAddress.toLowerCase(), historyId: String(p.historyId ?? "") };
}

export async function fetchGmailProfile(env: Env, token: string): Promise<string> {
	return (await fetchGmailProfileFull(env, token)).email;
}

/** O Google devolve os escopos realmente concedidos (o usuário pode desmarcar). */
export const grantsModify = (scope: string) => scope.split(/\s+/).some((x) => x.endsWith("/gmail.modify") || x === "https://mail.google.com/");

// -- Sincronização -------------------------------------------------------

type GmailListed = { id: string; threadId: string };
type GmailRaw = { id: string; labelIds?: string[]; internalDate?: string; raw: string };

type PendingRow = {
	email_id: string;
	gmail_id: string;
	read: number | null;
	starred: number | null;
	folder: string | null;
	deleted: number;
	version: number;
};

type SyncStub = {
	findKnownGmailIds: (ids: string[]) => Promise<string[]>;
	getGmailPending: (limit: number) => Promise<PendingRow[]>;
	countGmailPending: () => Promise<number>;
	clearGmailPending: (emailId: string, version: number) => Promise<void>;
	applyGmailChanges: (
		changes: { gmailId: string; deleted: boolean; read?: boolean; starred?: boolean; folder?: string | null }[],
	) => Promise<{ applied: number; attachments: { id: string; email_id: string; filename: string }[] }>;
	createEmail: (folder: string, email: Record<string, unknown>, attachments: unknown[]) => Promise<unknown>;
	findThreadBySubject: (subject: string, sender?: string) => Promise<string | null>;
};

async function listIds(env: Env, token: string, label: "INBOX" | "SENT", q: string): Promise<string[]> {
	const ids: string[] = [];
	let pageToken = "";
	while (ids.length < MAX_LISTED_PER_LABEL) {
		const params = new URLSearchParams({ labelIds: label, maxResults: "100", q });
		if (pageToken) params.set("pageToken", pageToken);
		const page = await gmail<{ messages?: GmailListed[]; nextPageToken?: string }>(env, token, `/messages?${params}`);
		for (const m of page.messages ?? []) ids.push(m.id);
		if (!page.nextPageToken) break;
		pageToken = page.nextPageToken;
	}
	return ids;
}

const extractMsgId = (s: string) => {
	const m = s.match(/<([^>]+)>/);
	return m ? m[1] : s.trim().split(/\s+/)[0];
};

async function importMessage(
	env: Env,
	stub: SyncStub,
	mailboxId: string,
	token: string,
	gmailId: string,
	label: "INBOX" | "SENT",
): Promise<{ id: string; unread: boolean; sender: string; subject: string; snippet: string } | null> {
	const msg = await gmail<GmailRaw>(env, token, `/messages/${gmailId}?format=raw`);
	const parsed = await new PostalMime().parse(b64urlToBytes(msg.raw));

	const id = `gm-${gmailId}`;
	const toList = (parsed.to ?? []).map((a) => a.address?.toLowerCase()).filter(Boolean) as string[];
	const ccList = (parsed.cc ?? []).map((a) => a.address?.toLowerCase()).filter(Boolean) as string[];
	const bccList = (parsed.bcc ?? []).map((a) => a.address?.toLowerCase()).filter(Boolean) as string[];

	const attachments: unknown[] = [];
	for (const att of parsed.attachments ?? []) {
		const attId = crypto.randomUUID();
		const filename = (att.filename || "untitled").replace(/[\/\\:*?"<>|\x00-\x1f]/g, "_");
		await env.BUCKET.put(`attachments/${id}/${attId}/${filename}`, att.content);
		attachments.push({
			id: attId,
			email_id: id,
			filename,
			mimetype: att.mimeType,
			size: typeof att.content === "string" ? att.content.length : att.content.byteLength,
			content_id: att.contentId || null,
			disposition: att.disposition || "attachment",
		});
	}

	const inReplyTo = parsed.inReplyTo ? extractMsgId(parsed.inReplyTo) : null;
	const references = parsed.references ? parsed.references.split(/\s+/).filter(Boolean).map(extractMsgId) : [];
	let threadId = references[0] || inReplyTo || id;
	if (!inReplyTo && references.length === 0) {
		const found = await stub.findThreadBySubject(parsed.subject || "", parsed.from?.address || undefined);
		if (found) threadId = found;
	}

	const headerDate = parsed.date ? new Date(parsed.date) : null;
	const date =
		headerDate && !isNaN(headerDate.getTime())
			? headerDate
			: new Date(Number(msg.internalDate) || Date.now());
	const sender = (parsed.from?.address || "").toLowerCase();
	const unread = label === "INBOX" && (msg.labelIds ?? []).includes("UNREAD");

	await stub.createEmail(
		label === "SENT" ? Folders.SENT : Folders.INBOX,
		{
			id,
			subject: parsed.subject || "",
			sender,
			recipient: toList.join(", ") || mailboxId,
			cc: ccList.join(", ") || null,
			bcc: bccList.join(", ") || null,
			date: date.toISOString(),
			read: !unread,
			body: parsed.html || parsed.text || "",
			in_reply_to: inReplyTo,
			email_references: references.length > 0 ? JSON.stringify(references) : null,
			thread_id: threadId,
			message_id: parsed.messageId ? extractMsgId(parsed.messageId) : null,
			raw_headers: JSON.stringify(parsed.headers),
		},
		attachments,
	);

	const label_ = parsed.from?.name ? `${parsed.from.name} <${sender}>` : sender;
	return {
		id,
		unread,
		sender: label_,
		subject: parsed.subject || "",
		snippet: stripHtmlToText(parsed.text || parsed.html || "").slice(0, 280),
	};
}

// -- Duas mãos: enviar alterações locais e ler as do Gmail ------------------

/** Alterações locais enviadas por rodada (cada uma custa 1–3 chamadas à API). */
const PUSH_PER_RUN = 25;
const HISTORY_PAGES = 5;
const HISTORY_FETCH_LIMIT = 500;

/** Pasta local → rótulos do Gmail a adicionar/remover. Pastas próprias contam como arquivadas. */
function labelsForFolder(folder: string): { add: string[]; remove: string[] } {
	switch (folder) {
		case Folders.INBOX:
			return { add: ["INBOX"], remove: ["SPAM"] };
		case Folders.SPAM:
			return { add: ["SPAM"], remove: ["INBOX"] };
		case Folders.SENT:
		case Folders.DRAFT:
			return { add: [], remove: [] };
		default: // archive e pastas criadas pelo usuário
			return { add: [], remove: ["INBOX", "SPAM"] };
	}
}

async function pushOne(env: Env, token: string, row: PendingRow): Promise<void> {
	const id = encodeURIComponent(row.gmail_id);
	// Excluir (aqui) ou mandar para a Lixeira = lixeira do Gmail. Exclusão definitiva exigiria acesso total.
	if (row.deleted || row.folder === Folders.TRASH) {
		await gmail(env, token, `/messages/${id}/trash`, { method: "POST", body: "{}" });
		return;
	}
	const add = new Set<string>();
	const remove = new Set<string>();
	if (row.folder) {
		// Sair da Lixeira (restaurar) antes de ajustar os rótulos.
		await gmail(env, token, `/messages/${id}/untrash`, { method: "POST", body: "{}" });
		const l = labelsForFolder(row.folder);
		l.add.forEach((x) => add.add(x));
		l.remove.forEach((x) => remove.add(x));
	}
	if (row.read !== null) (row.read ? remove : add).add("UNREAD");
	if (row.starred !== null) (row.starred ? add : remove).add("STARRED");
	for (const x of add) remove.delete(x);
	if (add.size === 0 && remove.size === 0) return;
	await gmail(env, token, `/messages/${id}/modify`, {
		method: "POST",
		body: JSON.stringify({ addLabelIds: [...add], removeLabelIds: [...remove] }),
	});
}

/**
 * Envia ao Gmail as alterações feitas aqui (lido, estrela, pasta, exclusão).
 * Sem o acesso `gmail.modify` não faz nada: as pendências esperam a reconexão.
 */
export async function flushGmailOps(env: Env, mailboxId: string): Promise<{ pushed: number; left: number }> {
	const cfg = await getGmailConfig(env, mailboxId);
	const stub = getMailboxStub(env, mailboxId) as unknown as SyncStub;
	if (!isGmailConnected(cfg) || !cfg.canModify) return { pushed: 0, left: await stub.countGmailPending() };

	const rows = await stub.getGmailPending(PUSH_PER_RUN);
	if (rows.length === 0) return { pushed: 0, left: 0 };

	const token = await accessToken(env, mailboxId, cfg);
	let pushed = 0;
	for (const row of rows) {
		try {
			await pushOne(env, token, row);
			await stub.clearGmailPending(row.email_id, row.version);
			pushed++;
		} catch (err) {
			if (err instanceof GmailError && err.status === 404) {
				// A mensagem não existe mais no Gmail: nada a enviar.
				await stub.clearGmailPending(row.email_id, row.version);
				continue;
			}
			if (err instanceof GmailError && (err.reconnect || err.status === 429)) throw err;
			// Falha pontual: a pendência fica para a próxima rodada.
			console.error(`Gmail: falha ao enviar alteração de ${row.gmail_id}:`, err);
		}
	}
	return { pushed, left: await stub.countGmailPending() };
}

type LabelState = { labels?: string[]; deleted: boolean };

/** Rótulos do Gmail → pasta local (null = não mexer). */
function folderFromLabels(labels: string[]): string | null {
	if (labels.includes("TRASH")) return Folders.TRASH;
	if (labels.includes("SPAM")) return Folders.SPAM;
	if (labels.includes("INBOX")) return Folders.INBOX;
	if (labels.includes("SENT") || labels.includes("DRAFT")) return null;
	return Folders.ARCHIVE;
}

/**
 * Lê o histórico do Gmail desde o último marcador e aplica o que mudou lá
 * (lido, estrela, arquivado, lixeira, exclusão) nos e-mails já importados.
 * Devolve o novo marcador e quantos e-mails mudaram.
 */
async function pullHistory(
	env: Env,
	token: string,
	stub: SyncStub,
	startHistoryId: string,
): Promise<{ historyId: string; pulled: number }> {
	const states = new Map<string, LabelState>();
	let pageToken = "";
	let latest = startHistoryId;

	for (let page = 0; page < HISTORY_PAGES; page++) {
		const params = new URLSearchParams({ startHistoryId, maxResults: String(HISTORY_FETCH_LIMIT) });
		for (const t of ["labelAdded", "labelRemoved", "messageDeleted"]) params.append("historyTypes", t);
		if (pageToken) params.set("pageToken", pageToken);
		const res = await gmail<{
			history?: {
				labelsAdded?: { message: { id: string; labelIds?: string[] } }[];
				labelsRemoved?: { message: { id: string; labelIds?: string[] } }[];
				messagesDeleted?: { message: { id: string } }[];
			}[];
			nextPageToken?: string;
			historyId?: string;
		}>(env, token, `/history?${params}`);

		// Em ordem: o último registro de cada mensagem traz o estado mais recente.
		for (const h of res.history ?? []) {
			for (const e of [...(h.labelsAdded ?? []), ...(h.labelsRemoved ?? [])]) {
				if (e.message.labelIds) states.set(e.message.id, { labels: e.message.labelIds, deleted: false });
			}
			for (const e of h.messagesDeleted ?? []) states.set(e.message.id, { deleted: true });
		}
		if (res.historyId) latest = String(res.historyId);
		if (!res.nextPageToken) break;
		pageToken = res.nextPageToken;
	}

	const changes = [...states].map(([gmailId, st]) =>
		st.deleted
			? { gmailId, deleted: true }
			: {
					gmailId,
					deleted: false,
					read: !st.labels!.includes("UNREAD"),
					starred: st.labels!.includes("STARRED"),
					folder: folderFromLabels(st.labels!),
				},
	);
	let pulled = 0;
	for (let i = 0; i < changes.length; i += 100) {
		const r = await stub.applyGmailChanges(changes.slice(i, i + 100));
		pulled += r.applied;
		if (r.attachments.length > 0) {
			await env.BUCKET.delete(r.attachments.map((a) => `attachments/${a.email_id}/${a.id}/${a.filename}`)).catch(() => {});
		}
	}
	return { historyId: latest, pulled };
}

/** Importa e-mails novos do Gmail (Entrada e Enviados) para a caixa. */
export async function syncGmail(env: Env, mailboxId: string, ctx?: ExecutionContext): Promise<GmailSyncResult> {
	const cfg = await getGmailConfig(env, mailboxId);
	if (!isGmailConnected(cfg)) throw new GmailError("Gmail não conectado nesta caixa.", 400);

	const startedAt = new Date();
	const firstSync = !cfg.lastSyncAt;
	const q = firstSync
		? `newer_than:${FIRST_SYNC_DAYS}d`
		: `after:${Math.floor((new Date(cfg.lastSyncAt!).getTime() - 10 * 60 * 1000) / 1000)}`;

	try {
		const token = await accessToken(env, mailboxId, cfg);
		const stub = getMailboxStub(env, mailboxId) as unknown as SyncStub;

		// 1) Alterações feitas aqui vão primeiro: assim o histórico não as desfaz
		//    e e-mails apagados aqui não são reimportados.
		//    Falha ao enviar não impede de receber: o erro aparece na tela e as pendências ficam.
		let pushed = 0;
		let left = 0;
		let pushError: string | null = null;
		try {
			({ pushed, left } = await flushGmailOps(env, mailboxId));
		} catch (err) {
			pushError = err instanceof Error ? err.message : "Falha ao enviar alterações ao Gmail.";
			left = await stub.countGmailPending();
		}

		// 2) Mudanças feitas no Gmail. O marcador inicial é lido ANTES de listar,
		//    para não perder o que mudar durante a importação.
		let historyId = cfg.historyId;
		let pulled = 0;
		if (!historyId) {
			historyId = (await fetchGmailProfileFull(env, token)).historyId;
		} else {
			try {
				const h = await pullHistory(env, token, stub, historyId);
				historyId = h.historyId;
				pulled = h.pulled;
			} catch (err) {
				if (err instanceof GmailError && err.status === 404) {
					// Histórico expirado (muito tempo sem sincronizar): recomeça daqui.
					console.error(`Gmail: histórico de ${mailboxId} expirou; recomeçando.`);
					historyId = (await fetchGmailProfileFull(env, token)).historyId;
				} else {
					throw err;
				}
			}
		}

		const inbox = await listIds(env, token, "INBOX", q);
		const sent = await listIds(env, token, "SENT", q);
		const labelOf = new Map<string, "INBOX" | "SENT">();
		for (const id of sent) labelOf.set(id, "SENT");
		for (const id of inbox) labelOf.set(id, "INBOX"); // Entrada vence se estiver nas duas

		const all = [...labelOf.keys()];
		const known = new Set<string>();
		for (let i = 0; i < all.length; i += 90) {
			for (const id of await stub.findKnownGmailIds(all.slice(i, i + 90))) known.add(id);
		}
		const unseen = all.filter((id) => !known.has(id));
		const batch = unseen.slice(0, FETCH_PER_RUN);

		let imported = 0;
		let notified = 0;
		for (const gmailId of batch) {
			try {
				const r = await importMessage(env, stub, mailboxId, token, gmailId, labelOf.get(gmailId)!);
				if (!r) continue;
				imported++;
				if (!firstSync && r.unread && notified < MAX_NOTIFICATIONS && ctx) {
					notified++;
					ctx.waitUntil(
						notifyMailbox(env, mailboxId, {
							type: "newEmail",
							emailId: r.id,
							sender: r.sender,
							subject: r.subject,
							snippet: r.snippet,
						}),
					);
				}
			} catch (err) {
				// Uma mensagem problemática (ou corrida com outra sincronização) não trava o resto.
				console.error(`Gmail: falha ao importar ${gmailId}:`, err);
			}
		}

		const remaining = Math.max(unseen.length - batch.length, 0);
		await saveGmailConfig(env, mailboxId, {
			...cfg,
			historyId,
			// Só avança o cursor quando não sobrou nada; senão a próxima rodada continua do mesmo ponto.
			lastSyncAt: remaining === 0 ? startedAt.toISOString() : cfg.lastSyncAt,
			lastError: pushError,
		});
		return { imported, pushed, pulled, remaining: remaining + left };
	} catch (err) {
		const message = err instanceof Error ? err.message : "Falha ao sincronizar com o Gmail.";
		await saveGmailConfig(env, mailboxId, { ...cfg, lastError: message }).catch(() => {});
		throw err;
	}
}

/** Chamado pelo cron: sincroniza todas as caixas com Gmail conectado. */
export async function syncAllGmail(env: Env, ctx?: ExecutionContext): Promise<void> {
	const listed = await env.BUCKET.list({ prefix: "gmail/" });
	for (const obj of listed.objects) {
		const mailboxId = obj.key.slice("gmail/".length).replace(/\.json$/, "");
		try {
			const cfg = await getGmailConfig(env, mailboxId);
			if (!isGmailConnected(cfg)) continue;
			// Caixa excluída: não sincroniza (e limpa a conexão que sobrou).
			if (!(await env.BUCKET.head(`mailboxes/${mailboxId}.json`))) {
				await revokeToken(env, cfg.refreshToken);
				await deleteGmailConfig(env, mailboxId);
				continue;
			}
			await syncGmail(env, mailboxId, ctx);
		} catch (err) {
			console.error(`Gmail: falha na sincronização de ${mailboxId}:`, err);
		}
	}
}

// -- Envio ---------------------------------------------------------------

/** Envia pelo Gmail como a conta conectada. Devolve o id da mensagem no Gmail. */
export async function sendViaGmail(env: Env, mailboxId: string, msg: GmailOutgoing): Promise<{ messageId: string }> {
	const cfg = await getGmailConfig(env, mailboxId);
	if (!isGmailConnected(cfg)) throw new GmailError("Gmail não conectado nesta caixa.", 400);
	const token = await accessToken(env, mailboxId, cfg);
	const raw = bytesToB64url(new TextEncoder().encode(buildMime(msg)));
	const res = await gmail<{ id: string }>(env, token, "/messages/send", { method: "POST", body: JSON.stringify({ raw }) });
	return { messageId: res.id };
}
