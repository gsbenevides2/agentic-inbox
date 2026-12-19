// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { type Context, Hono } from "hono";
import { cors } from "hono/cors";
import PostalMime from "postal-mime";
import { z } from "zod";
import type { StoredAttachment } from "./lib/attachments";
import { describeAiError, runAssistantTurn } from "./lib/assistant";
import { getAiSettings, saveAiSettings, toView } from "./lib/ai-settings";
import { AI_MODEL_ID_RE, type AiModelInfo, type AiUsageSummary } from "../shared/ai";
import {
	GmailError,
	consumeOAuthState,
	credentialsFor,
	deleteGmailConfig,
	exchangeCode,
	getGmailClient,
	saveGmailClient,
	toGmailClientView,
	fetchGmailProfileFull,
	flushGmailOps,
	getGmailConfig,
	grantsModify,
	gmailRedirectUri,
	isGmailConnected,
	revokeToken,
	saveGmailConfig,
	startGmailOAuth,
	syncGmail,
	toGmailView,
} from "./lib/gmail";
import { getMailboxStub, listMailboxes, stripHtmlToText } from "./lib/email-helpers";
import { notifyMailbox, sendGotify } from "./lib/gotify";
import { getAppSettings, saveAppSettings } from "./lib/settings";
import { handleSendEmail, handleReplyEmail, handleForwardEmail } from "./routes/send";
import { Folders } from "../shared/folders";
import {
	DEFAULT_NOTIFICATION_SETTINGS,
	DEFAULT_TRACKING_SETTINGS,
	normalizeAppSettings,
	validateEdgeHeader,
} from "../shared/settings";
import type { Env } from "./types";
import { requireMailbox, type MailboxContext } from "./lib/mailbox";
import {
	checkPassword,
	getVault,
	grantAccess,
	hasAccess,
	isProtected,
	listLockedIds,
	markProtected,
	MIN_PASSWORD_LENGTH,
	revokeAccess,
	setVaultPassword,
	unmarkProtected,
} from "./lib/lock";

type AppContext = Context<MailboxContext>;

// -- Request body schemas (kept for validation) ---------------------

const CreateMailboxBody = z.object({
	email: z.string().email(),
	name: z.string().min(1),
	settings: z.record(z.any()).optional(),
});

const DraftBody = z.object({
	to: z.string().optional(),
	cc: z.string().optional(),
	bcc: z.string().optional(),
	subject: z.string().optional(),
	body: z.string(),
	in_reply_to: z.string().optional(),
	thread_id: z.string().optional(),
	draft_id: z.string().optional(),
});

// -- Helpers --------------------------------------------------------

function slugify(text: string) { // can return "" for non-alphanumeric input
	return text.toString().toLowerCase()
		.replace(/\s+/g, "-").replace(/[^\w-]+/g, "")
		.replace(/--+/g, "-").replace(/^-+/, "").replace(/-+$/, "");
}

function intQuery(c: AppContext, key: string): number | undefined {
	const v = c.req.query(key);
	if (!v) return undefined;
	const n = Number(v);
	return Number.isNaN(n) ? undefined : n;
}

function boolQuery(c: AppContext, key: string): boolean | undefined {
	const v = c.req.query(key);
	if (v === undefined || v === "") return undefined;
	return v === "true" || v === "1";
}

// -- App & middleware -----------------------------------------------

const app = new Hono<MailboxContext>();
app.use("/api/*", cors({
	origin: (origin) => {
		// Same-origin requests have no Origin header — allow them.
		if (!origin) return origin;
		// In development, allow localhost for Vite dev server.
		try {
			const url = new URL(origin);
			if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return origin;
		} catch { /* invalid origin */ }
		// Block all other cross-origin requests. The app is served from the
		// same origin as the API, so legitimate browser requests never send
		// an Origin header. Returning undefined omits Access-Control-Allow-Origin.
		return undefined;
	},
}));
app.use("/api/v1/mailboxes/:mailboxId/*", requireMailbox);

// Caixas protegidas: tudo sob /mailboxes/:id/* exige o cofre aberto (cookie). Ficam livres o
// resumo da caixa (sem configurações) e a exclusão, para quem esqueceu a senha.
app.use("/api/v1/mailboxes/:mailboxId/*", async (c, next) => {
	const mailboxId = decodeURIComponent(c.req.param("mailboxId") ?? "");
	const isRoot = /^\/api\/v1\/mailboxes\/[^/]+\/?$/.test(c.req.path);
	if (isRoot && (c.req.method === "GET" || c.req.method === "DELETE")) return next();
	if (!(await isProtected(c.env, mailboxId))) return next();
	const vault = await getVault(c.env);
	// Marcador sem senha (resto de uma senha removida): não há como trancar, segue livre.
	if (vault && !(await hasAccess(c, vault))) return c.json({ error: "Caixa protegida por senha.", locked: true }, 401);
	await next();
});

// Caixas com Gmail: depois de qualquer alteração local (lido, estrela, pasta,
// exclusão, lote), envia o que ficou pendente sem atrasar a resposta.
app.use("/api/v1/mailboxes/:mailboxId/*", async (c, next) => {
	await next();
	if (c.req.method === "GET" || c.res.status >= 400) return;
	if (/\/(gmail|assistant|ai)(\/|$)/.test(c.req.path)) return;
	const mailboxId = decodeURIComponent(c.req.param("mailboxId") ?? "").toLowerCase();
	c.executionCtx.waitUntil(
		flushGmailOps(c.env, mailboxId).catch((err) => console.error("Gmail: falha ao enviar alterações:", err)),
	);
});

/** Caixas protegidas que o navegador ainda não desbloqueou: ficam fora das listas. */
async function hiddenMailboxIds(c: Context<MailboxContext>): Promise<Set<string>> {
	const vault = await getVault(c.env);
	if (!vault || (await hasAccess(c, vault))) return new Set();
	return listLockedIds(c.env);
}

// -- Config ---------------------------------------------------------

app.get("/api/v1/config", async (c) => {
	const domainsRaw = c.env.DOMAINS || "";
	const domains = domainsRaw.split(",").map((d) => d.trim()).filter(Boolean);
	const hidden = await hiddenMailboxIds(c);
	const emailAddresses = ((c.env.EMAIL_ADDRESSES ?? []) as string[]).filter((a) => !hidden.has(a));
	return c.json({ domains, emailAddresses });
});

// -- Global settings (Gotify, URL pública) --------------------------

app.get("/api/v1/settings", async (c) => {
	return c.json(await getAppSettings(c.env));
});

app.put("/api/v1/settings", async (c) => {
	const body = await c.req.json().catch(() => null);
	if (!body || typeof body !== "object") return c.json({ error: "Configurações inválidas." }, 400);
	const normalized = normalizeAppSettings(body);
	if (normalized.publicUrl && !/^https?:\/\//i.test(normalized.publicUrl)) {
		return c.json({ error: "A URL pública deve começar com http:// ou https://." }, 400);
	}
	if (normalized.gotify.url && !/^https?:\/\//i.test(normalized.gotify.url)) {
		return c.json({ error: "A URL do Gotify deve começar com http:// ou https://." }, 400);
	}
	const edgeError = validateEdgeHeader(normalized.gotify);
	if (edgeError) return c.json({ error: edgeError }, 400);
	return c.json(await saveAppSettings(c.env, normalized));
});

/** Envia uma notificação de teste com as configurações informadas (ou salvas). */
app.post("/api/v1/settings/gotify/test", async (c) => {
	const body = await c.req.json().catch(() => ({}));
	const cfg = body && typeof body === "object" && "gotify" in body
		? normalizeAppSettings(body).gotify
		: (await getAppSettings(c.env)).gotify;
	const edgeError = validateEdgeHeader(cfg);
	if (edgeError) return c.json({ error: edgeError }, 400);
	try {
		await sendGotify(cfg, {
			title: "Notificação de teste",
			message: "Tudo certo! O **CF Email** consegue enviar notificações para o seu celular. 📬",
		});
		return c.json({ ok: true });
	} catch (e) {
		return c.json({ error: (e as Error).message }, 400);
	}
});

// -- Mailboxes ------------------------------------------------------

app.get("/api/v1/mailboxes", async (c) => {
	const [allMailboxes, locked, hidden] = await Promise.all([listMailboxes(c.env.BUCKET), listLockedIds(c.env), hiddenMailboxIds(c)]);
	return c.json(allMailboxes.filter((m) => !hidden.has(m.id)).map((m) => ({ ...m, name: m.id, locked: locked.has(m.id) })));
});

/** Grava a caixa (configurações no R2 e pastas no Durable Object). Null se já existe. */
async function createMailboxRecord(
	env: Env,
	email: string,
	name: string,
	settings?: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
	const key = `mailboxes/${email}.json`;
	if (await env.BUCKET.head(key)) return null;
	const finalSettings = {
		fromName: name,
		forwarding: { enabled: false, email: "" },
		signature: { enabled: false, text: "" },
		autoReply: { enabled: false, subject: "", message: "" },
		notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
		tracking: { ...DEFAULT_TRACKING_SETTINGS },
		...settings,
	};
	await env.BUCKET.put(key, JSON.stringify(finalSettings));
	await env.MAILBOX.get(env.MAILBOX.idFromName(email)).getFolders();
	return finalSettings;
}

app.post("/api/v1/mailboxes", async (c) => {
	const { name, settings, email: rawEmail } = CreateMailboxBody.parse(await c.req.json());
	const email = rawEmail.toLowerCase();
	const allowedAddresses = (c.env.EMAIL_ADDRESSES ?? []) as string[];
	if (allowedAddresses.length > 0 && !allowedAddresses.map((a) => a.toLowerCase()).includes(email)) {
		return c.json({ error: "A criação de caixas está restrita aos endereços configurados em EMAIL_ADDRESSES." }, 403);
	}
	const created = await createMailboxRecord(c.env, email, name, settings);
	if (!created) return c.json({ error: "Essa caixa de e-mail já existe." }, 409);
	return c.json({ id: email, email, name, settings: created }, 201);
});

app.get("/api/v1/mailboxes/:mailboxId", async (c) => {
	const mailboxId = c.req.param("mailboxId")!;
	const obj = await c.env.BUCKET.get(`mailboxes/${mailboxId}.json`);
	if (!obj) return c.json({ error: "Caixa não encontrada." }, 404);
	const protectedBox = await isProtected(c.env, mailboxId);
	const vault = protectedBox ? await getVault(c.env) : null;
	// Protegida e ainda trancada: só o resumo, sem configurações (assinatura, encaminhamento…).
	if (vault && !(await hasAccess(c, vault))) {
		return c.json({ id: mailboxId, name: mailboxId, email: mailboxId, locked: true, unlocked: false });
	}
	return c.json({ id: mailboxId, name: mailboxId, email: mailboxId, locked: protectedBox, unlocked: true, settings: await obj.json() });
});

app.put("/api/v1/mailboxes/:mailboxId", async (c) => {
	const mailboxId = c.req.param("mailboxId")!;
	const { settings } = (await c.req.json()) as { settings: Record<string, unknown> };
	const key = `mailboxes/${mailboxId}.json`;
	if (!(await c.env.BUCKET.head(key))) return c.json({ error: "Caixa não encontrada." }, 404);
	await c.env.BUCKET.put(key, JSON.stringify(settings));
	return c.json({ id: mailboxId, name: mailboxId, email: mailboxId, settings });
});

app.delete("/api/v1/mailboxes/:mailboxId", async (c) => {
	const mailboxId = c.req.param("mailboxId")!;
	const key = `mailboxes/${mailboxId}.json`;
	if (!(await c.env.BUCKET.head(key))) return c.json({ error: "Caixa não encontrada." }, 404);
	// Caixa com Gmail: revoga o acesso e apaga a conexão, senão o cron continuaria sincronizando.
	const gmailCfg = await getGmailConfig(c.env, mailboxId.toLowerCase());
	if (gmailCfg.refreshToken) await revokeToken(c.env, gmailCfg.refreshToken);
	await deleteGmailConfig(c.env, mailboxId.toLowerCase());
	await c.env.BUCKET.delete(key); // TODO: also delete DO data and R2 attachment blobs
	// Imagens do chat do assistente desta caixa.
	const imgs = await c.env.BUCKET.list({ prefix: `assistant-images/${mailboxId}/` });
	if (imgs.objects.length > 0) await c.env.BUCKET.delete(imgs.objects.map((o) => o.key));
	await unmarkProtected(c.env, mailboxId); // senão uma caixa recriada com o mesmo endereço nasceria protegida
	return c.body(null, 204);
});

// -- Senha das caixas protegidas ------------------------------------

const validPassword = (v: unknown): v is string => typeof v === "string" && v.length >= MIN_PASSWORD_LENGTH && v.length <= 200;
const PASSWORD_ERROR = `A senha precisa ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.`;

app.get("/api/v1/vault", async (c) => {
	const vault = await getVault(c.env);
	return c.json({ hasPassword: !!vault, unlocked: !!vault && (await hasAccess(c, vault)) });
});

app.post("/api/v1/vault/unlock", async (c) => {
	const body = (await c.req.json().catch(() => null)) as { password?: unknown } | null;
	const vault = await getVault(c.env);
	if (!vault || typeof body?.password !== "string" || !(await checkPassword(vault, body.password))) {
		return c.json({ error: "Senha incorreta." }, 401);
	}
	await grantAccess(c, vault);
	return c.json({ ok: true });
});

/** Fecha o cofre agora, sem esperar o cookie expirar. */
app.post("/api/v1/vault/lock", (c) => {
	revokeAccess(c);
	return c.json({ ok: true });
});

/** Troca a senha de todas as caixas protegidas (exige a atual). */
app.put("/api/v1/vault/password", async (c) => {
	const body = (await c.req.json().catch(() => null)) as { current?: unknown; password?: unknown } | null;
	const vault = await getVault(c.env);
	if (!vault) return c.json({ error: "Nenhuma caixa protegida ainda." }, 400);
	if (typeof body?.current !== "string" || !(await checkPassword(vault, body.current))) return c.json({ error: "Senha atual incorreta." }, 401);
	if (!validPassword(body.password)) return c.json({ error: PASSWORD_ERROR }, 400);
	await grantAccess(c, await setVaultPassword(c.env, body.password));
	return c.json({ ok: true });
});

/** Quem esqueceu a senha precisa ver quais caixas existem para poder excluí-las. */
app.get("/api/v1/vault/protected", async (c) => c.json([...(await listLockedIds(c.env))]));

/** Protege a caixa. Sem senha definida, esta cria a senha comum; com senha, é preciso informá-la (ou já ter aberto o cofre). */
app.put("/api/v1/mailboxes/:mailboxId/lock", async (c: AppContext) => {
	const mailboxId = decodeURIComponent(c.req.param("mailboxId") ?? "");
	const body = (await c.req.json().catch(() => null)) as { password?: unknown } | null;
	let vault = await getVault(c.env);
	if (!vault) {
		if (!validPassword(body?.password)) return c.json({ error: PASSWORD_ERROR }, 400);
		vault = await setVaultPassword(c.env, body.password);
	} else if (!(await hasAccess(c, vault)) && !(typeof body?.password === "string" && (await checkPassword(vault, body.password)))) {
		return c.json({ error: "Senha incorreta." }, 401);
	}
	await markProtected(c.env, mailboxId);
	await grantAccess(c, vault);
	return c.json({ ok: true });
});

/** Tira a proteção desta caixa (a rota já exige o cofre aberto). */
app.delete("/api/v1/mailboxes/:mailboxId/lock", async (c: AppContext) => {
	await unmarkProtected(c.env, decodeURIComponent(c.req.param("mailboxId") ?? ""));
	return c.body(null, 204);
});

// -- Emails ---------------------------------------------------------

app.get("/api/v1/mailboxes/:mailboxId/emails", async (c: AppContext) => {
	const folder = c.req.query("folder");
	const thread_id = c.req.query("thread_id");
	const threaded = boolQuery(c, "threaded");
	const page = intQuery(c, "page");
	const limit = intQuery(c, "limit");
	const sortColumn = c.req.query("sortColumn") as any;
	const sortDirection = c.req.query("sortDirection") as "ASC" | "DESC" | undefined;
	const stub = c.var.mailboxStub;

	if (threaded && folder) {
		const emails = await (stub as any).getThreadedEmails({ folder, page, limit });
		const totalCount = await (stub as any).countThreadedEmails(folder);
		return c.json({ emails, totalCount });
	}
	const emails = await stub.getEmails({ folder, thread_id, page, limit, sortColumn, sortDirection });
	if (folder) {
		const totalCount = await stub.countEmails({ folder, thread_id });
		return c.json({ emails, totalCount });
	}
	return c.json(emails);
});

app.post("/api/v1/mailboxes/:mailboxId/emails", handleSendEmail);

app.post("/api/v1/mailboxes/:mailboxId/drafts", async (c: AppContext) => {
	const mailboxId = c.req.param("mailboxId")!;
	const { to, cc, bcc, subject, body, in_reply_to, thread_id, draft_id } = DraftBody.parse(await c.req.json());
	const stub = c.var.mailboxStub;
	if (draft_id) await stub.deleteEmail(draft_id); // not atomic — create-then-delete would be safer
	const messageId = crypto.randomUUID();
	const now = new Date().toISOString();
	await stub.createEmail(Folders.DRAFT, {
		id: messageId, subject: subject || "", sender: mailboxId.toLowerCase(),
		recipient: (to || "").toLowerCase(), cc: cc?.toLowerCase() || null, bcc: bcc?.toLowerCase() || null,
		date: now, body, in_reply_to: in_reply_to || null, email_references: null,
		thread_id: thread_id || in_reply_to || messageId,
	}, []);
	return c.json({ id: messageId, status: "draft", subject: subject || "", recipient: to || "", date: now }, 201);
});

app.get("/api/v1/mailboxes/:mailboxId/emails/:id", async (c: AppContext) => {
	const email = await c.var.mailboxStub.getEmail(c.req.param("id")!);
	if (!email) return c.json({ error: "E-mail não encontrado." }, 404);
	return new Response(JSON.stringify(email), {
		headers: { "Content-Type": "application/json" },
	});
});

app.put("/api/v1/mailboxes/:mailboxId/emails/:id", async (c: AppContext) => {
	const { read, starred } = (await c.req.json()) as { read?: boolean; starred?: boolean };
	const email = await c.var.mailboxStub.updateEmail(c.req.param("id")!, { read, starred });
	return email ? c.json(email) : c.json({ error: "E-mail não encontrado." }, 404);
});

app.delete("/api/v1/mailboxes/:mailboxId/emails/:id", async (c: AppContext) => {
	const id = c.req.param("id")!;
	const attachments = await c.var.mailboxStub.deleteEmail(id);
	if (attachments === null) return c.json({ error: "E-mail não encontrado." }, 404);
	if (attachments.length > 0) await c.env.BUCKET.delete(attachments.map((att: any) => `attachments/${id}/${att.id}/${att.filename}`));
	return c.body(null, 204);
});

// -- Assistente de IA ------------------------------------------------

const AssistantBody = z.object({
	messages: z.array(z.any()).max(200),
	userMessage: z.string().trim().min(1).max(4000),
	imageIds: z.array(z.string().regex(/^[\w-]{8,64}$/)).max(3).optional(),
});

// Imagens do chat ficam no R2 (não no localStorage do navegador).
const chatImageKey = (mailboxId: string, id: string) => `assistant-images/${mailboxId}/${id}`;

app.post("/api/v1/mailboxes/:mailboxId/assistant/images", async (c: AppContext) => {
	const body = (await c.req.json().catch(() => null)) as { image?: unknown } | null;
	const m = typeof body?.image === "string" && body.image.length <= 2_000_000 ? body.image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/) : null;
	if (!m) return c.json({ error: "Imagem inválida ou grande demais." }, 400);
	const id = crypto.randomUUID();
	const bytes = Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0));
	await c.env.BUCKET.put(chatImageKey(decodeURIComponent(c.req.param("mailboxId") ?? ""), id), bytes, { httpMetadata: { contentType: m[1] } });
	return c.json({ id });
});

app.get("/api/v1/mailboxes/:mailboxId/assistant/images/:id", async (c: AppContext) => {
	const obj = await c.env.BUCKET.get(chatImageKey(decodeURIComponent(c.req.param("mailboxId") ?? ""), c.req.param("id") ?? ""));
	if (!obj) return c.json({ error: "Imagem não encontrada." }, 404);
	return new Response(obj.body, { headers: { "Content-Type": obj.httpMetadata?.contentType ?? "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" } });
});

app.post("/api/v1/mailboxes/:mailboxId/assistant", async (c: AppContext) => {
	const parsed = AssistantBody.safeParse(await c.req.json().catch(() => null));
	if (!parsed.success) return c.json({ error: "Mensagem inválida." }, 400);
	const mailboxId = decodeURIComponent(c.req.param("mailboxId") ?? "");
	try {
		const images: string[] = [];
		for (const id of parsed.data.imageIds ?? []) {
			const obj = await c.env.BUCKET.get(chatImageKey(mailboxId, id));
			if (!obj) return c.json({ error: "Imagem não encontrada. Anexe-a de novo." }, 400);
			const bytes = new Uint8Array(await obj.arrayBuffer());
			let bin = "";
			for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
			images.push(`data:${obj.httpMetadata?.contentType ?? "image/jpeg"};base64,${btoa(bin)}`);
		}
		const turn = await runAssistantTurn(c.env, mailboxId, parsed.data.messages, parsed.data.userMessage, images);
		return c.json(turn);
	} catch (err) {
		console.error("Falha no assistente (Workers AI):", err);
		return c.json({ error: describeAiError(err) }, 502);
	}
});

// -- IA: configurações e consumo (Workers AI) ----------------------------

app.get("/api/v1/ai/settings", async (c) => c.json(toView(await getAiSettings(c.env))));

app.put("/api/v1/ai/settings", async (c) => {
	const body = (await c.req.json().catch(() => null)) as { model?: unknown } | null;
	if (!body || typeof body !== "object") return c.json({ error: "Configurações inválidas." }, 400);
	const model = typeof body.model === "string" ? body.model.trim() : "";
	if (!AI_MODEL_ID_RE.test(model)) return c.json({ error: "Modelo inválido." }, 400);
	return c.json(toView(await saveAiSettings(c.env, { model })));
});

/** Busca no catálogo do Workers AI (modelos de texto), para o autocompletar. */
app.get("/api/v1/ai/models", async (c) => {
	const search = (c.req.query("q") ?? "").trim().slice(0, 60);
	try {
		const found = await c.env.AI.models({ task: "Text Generation", search, per_page: 15, hide_experimental: true });
		const models: AiModelInfo[] = found.map((m) => ({
			id: m.name,
			name: m.name.split("/").pop() ?? m.name,
			contextLength: Number(m.properties.find((p) => p.property_id === "context_window")?.value) || null,
			supportsTools: m.properties.some((p) => p.property_id === "function_calling" && p.value === "true"),
		}));
		return c.json(models);
	} catch (err) {
		return c.json({ error: describeAiError(err) }, 502);
	}
});

/** Consumo registrado desta caixa nos últimos `days` dias. */
app.get("/api/v1/mailboxes/:mailboxId/ai/usage", async (c: AppContext) => {
	const days = Math.min(Math.max(Math.round(Number(c.req.query("days"))) || 30, 1), 365);
	// Janela em dias corridos, incluindo hoje (UTC, como o agrupamento por dia).
	const since = new Date();
	since.setUTCHours(0, 0, 0, 0);
	since.setUTCDate(since.getUTCDate() - (days - 1));
	const usage = await c.var.mailboxStub.getAiUsage(since.toISOString());
	const summary: AiUsageSummary = { days, since: since.toISOString(), ...usage };
	return c.json(summary);
});

// -- Gmail (API do Gmail via OAuth) --------------------------------------
//
// Um cliente OAuth do Google (global) serve para todas as contas. Adicionar uma
// conta cria uma caixa nova com o endereço da conta autorizada.

const originOf = (c: Context) => new URL(c.req.url).origin;
const mailboxOf = (c: Context) => decodeURIComponent(c.req.param("mailboxId") ?? "").toLowerCase();

type GmailPendingStub = { countGmailPending: () => Promise<number>; clearAllGmailPending: () => Promise<void> };
const gmailStub = (c: Context, mailboxId: string) => getMailboxStub(c.env, mailboxId) as unknown as GmailPendingStub;

async function gmailView(c: Context, mailboxId: string, cfg: Awaited<ReturnType<typeof getGmailConfig>>) {
	const pending = isGmailConnected(cfg) ? await gmailStub(c, mailboxId).countGmailPending() : 0;
	return toGmailView(cfg, pending);
}

function gmailErrorResponse(c: Context, err: unknown) {
	if (err instanceof GmailError) {
		return c.json({ error: err.message, reconnect: err.reconnect }, err.status as 400 | 401 | 403 | 404 | 429 | 502);
	}
	console.error("Falha na integração com o Gmail:", err);
	return c.json({ error: "Falha ao falar com o Gmail." }, 502);
}

/** Credenciais do cliente OAuth (globais). */
app.get("/api/v1/gmail/client", async (c) => {
	return c.json(toGmailClientView(await getGmailClient(c.env), gmailRedirectUri(originOf(c))));
});

app.put("/api/v1/gmail/client", async (c) => {
	const body = (await c.req.json().catch(() => null)) as { clientId?: unknown; clientSecret?: unknown } | null;
	if (!body || typeof body !== "object") return c.json({ error: "Credenciais inválidas." }, 400);
	const current = await getGmailClient(c.env);
	const next = { ...current };
	if (body.clientId !== undefined) {
		if (typeof body.clientId !== "string" || body.clientId.trim().length > 300) return c.json({ error: "Client ID inválido." }, 400);
		next.clientId = body.clientId.trim();
	}
	if (body.clientSecret !== undefined) {
		if (typeof body.clientSecret !== "string" || body.clientSecret.trim().length > 300) return c.json({ error: "Client Secret inválido." }, 400);
		if (body.clientSecret.trim()) next.clientSecret = body.clientSecret.trim();
	}
	// Contas já adicionadas guardam a própria cópia das credenciais: continuam funcionando.
	return c.json(toGmailClientView(await saveGmailClient(c.env, next), gmailRedirectUri(originOf(c))));
});

/** Adicionar conta nova: devolve a URL de consentimento; a caixa é criada no retorno. */
app.post("/api/v1/gmail/connect", async (c) => {
	const client = await getGmailClient(c.env);
	if (!client.clientId || !client.clientSecret) return c.json({ error: "Salve o Client ID e o Client Secret antes de conectar." }, 400);
	return c.json({ url: await startGmailOAuth(c.env, null, client, gmailRedirectUri(originOf(c))) });
});

app.get("/api/v1/mailboxes/:mailboxId/gmail", async (c: AppContext) => {
	const mailboxId = mailboxOf(c);
	return c.json(await gmailView(c, mailboxId, await getGmailConfig(c.env, mailboxId)));
});

/** Reconectar uma caixa que já é de uma conta Gmail. */
app.post("/api/v1/mailboxes/:mailboxId/gmail/connect", async (c: AppContext) => {
	const mailboxId = mailboxOf(c);
	const cfg = await getGmailConfig(c.env, mailboxId);
	if (!cfg.clientId && !cfg.refreshToken) return c.json({ error: "Esta caixa não é de uma conta Gmail." }, 400);
	const creds = await credentialsFor(c.env, cfg);
	if (!creds.clientId || !creds.clientSecret) return c.json({ error: "Salve o Client ID e o Client Secret antes de conectar." }, 400);
	return c.json({ url: await startGmailOAuth(c.env, mailboxId, creds, gmailRedirectUri(originOf(c))) });
});

app.post("/api/v1/mailboxes/:mailboxId/gmail/disconnect", async (c: AppContext) => {
	const mailboxId = mailboxOf(c);
	const cfg = await getGmailConfig(c.env, mailboxId);
	if (cfg.refreshToken) await revokeToken(c.env, cfg.refreshToken);
	const saved = await saveGmailConfig(c.env, mailboxId, {
		...cfg,
		refreshToken: "",
		accountEmail: "",
		lastSyncAt: null,
		lastError: null,
		historyId: "",
		canModify: false,
	});
	await gmailStub(c, mailboxId).clearAllGmailPending();
	return c.json(await gmailView(c, mailboxId, saved));
});

app.post("/api/v1/mailboxes/:mailboxId/gmail/sync", async (c: AppContext) => {
	try {
		return c.json(await syncGmail(c.env, mailboxOf(c), c.executionCtx as ExecutionContext));
	} catch (err) {
		return gmailErrorResponse(c, err);
	}
});

const GMAIL_ADDRESS_RE = /^[a-z0-9._%+'-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/;

/** Retorno do Google: troca o código pelo token; conta nova ganha uma caixa. */
app.get("/api/v1/gmail/oauth/callback", async (c) => {
	const fail = (reconnectOf: string | null, msg: string) => {
		const q = new URLSearchParams({ gmail: "error", msg });
		const path = reconnectOf ? `/mailbox/${encodeURIComponent(reconnectOf)}/settings/gmail` : "/";
		return c.redirect(`${path}?${q}`, 302);
	};

	const saved = await consumeOAuthState(c.env, c.req.query("state") ?? "");
	if (!saved) return fail(null, "Pedido de conexão inválido ou expirado. Tente conectar de novo.");
	const { mailboxId: expected, redirectUri } = saved;

	const googleError = c.req.query("error");
	if (googleError) return fail(expected, googleError === "access_denied" ? "Você negou o acesso no Google." : `Google: ${googleError}`);
	const code = c.req.query("code");
	if (!code) return fail(expected, "O Google não enviou o código de autorização.");

	try {
		const existing = expected ? await getGmailConfig(c.env, expected) : null;
		const creds = existing ? await credentialsFor(c.env, existing) : await getGmailClient(c.env);
		const tokens = await exchangeCode(c.env, creds, code, redirectUri);
		if (!tokens.refresh_token) {
			return fail(expected, "O Google não devolveu um token de longa duração. Remova o acesso do app em myaccount.google.com/permissions e conecte de novo.");
		}
		const profile = await fetchGmailProfileFull(c.env, tokens.access_token);
		const account = profile.email;

		if (expected && account !== expected) {
			await revokeToken(c.env, tokens.refresh_token);
			return fail(expected, `A conta autorizada (${account}) não é a desta caixa (${expected}).`);
		}
		if (!GMAIL_ADDRESS_RE.test(account)) {
			await revokeToken(c.env, tokens.refresh_token);
			return fail(expected, "O Google devolveu um endereço de e-mail inesperado.");
		}

		// Conta nova: cria a caixa. Se já existir uma com esse endereço, só pode ser de uma conta Gmail (reconexão).
		const prior = await getGmailConfig(c.env, account);
		const exists = !!(await c.env.BUCKET.head(`mailboxes/${account}.json`));
		if (!expected && exists && !prior.clientId && !prior.refreshToken) {
			await revokeToken(c.env, tokens.refresh_token);
			return fail(null, `Já existe uma caixa com o endereço ${account} que não é de uma conta Gmail.`);
		}
		if (!exists) await createMailboxRecord(c.env, account, account.split("@")[0]);

		await saveGmailConfig(c.env, account, {
			...prior,
			// Cada conta guarda a cópia das credenciais com que foi autorizada.
			clientId: creds.clientId,
			clientSecret: creds.clientSecret,
			refreshToken: tokens.refresh_token,
			accountEmail: account,
			lastSyncAt: null,
			lastError: null,
			// Alterações do Gmail são lidas a partir daqui; o que estava pendente de antes não vale mais.
			historyId: profile.historyId,
			canModify: grantsModify(tokens.scope),
		});
		await gmailStub(c, account).clearAllGmailPending();
		// Reconexão volta para as configurações; conta nova abre a caixa (a sincronização começa sozinha).
		return c.redirect(
			expected
				? `/mailbox/${encodeURIComponent(account)}/settings/gmail?gmail=connected`
				: `/mailbox/${encodeURIComponent(account)}/emails/inbox?gmail=connected`,
			302,
		);
	} catch (err) {
		return fail(expected, err instanceof GmailError ? err.message : "Não foi possível concluir a conexão com o Google.");
	}
});

const BULK_ACTIONS = ["read", "unread", "trash", "delete"] as const;
const BULK_MAX_ITEMS = 200;

app.post("/api/v1/mailboxes/:mailboxId/emails/bulk", async (c: AppContext) => {
	const body = (await c.req.json().catch(() => null)) as {
		emailIds?: unknown;
		threadIds?: unknown;
		action?: unknown;
	} | null;
	const action = body?.action;
	if (typeof action !== "string" || !(BULK_ACTIONS as readonly string[]).includes(action)) {
		return c.json({ error: "Ação inválida." }, 400);
	}
	const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : []);
	const emailIds = [...new Set(strings(body?.emailIds))];
	const threadIds = [...new Set(strings(body?.threadIds))];
	if (emailIds.length + threadIds.length === 0) return c.json({ error: "Nenhum e-mail selecionado." }, 400);
	if (emailIds.length + threadIds.length > BULK_MAX_ITEMS) {
		return c.json({ error: `Selecione no máximo ${BULK_MAX_ITEMS} conversas por vez.` }, 400);
	}

	const result = await c.var.mailboxStub.bulkUpdateEmails(emailIds, threadIds, action as (typeof BULK_ACTIONS)[number]);
	if (result === false) return c.json({ error: "Pasta não encontrada." }, 400);
	if (result.attachments.length > 0) {
		await c.env.BUCKET.delete(result.attachments.map((att) => `attachments/${att.email_id}/${att.id}/${att.filename}`));
	}
	return c.json({ affected: result.affected });
});

app.post("/api/v1/mailboxes/:mailboxId/emails/:id/move", async (c: AppContext) => {
	const { folderId } = (await c.req.json()) as { folderId: string };
	const success = await c.var.mailboxStub.moveEmail(c.req.param("id")!, folderId);
	return success ? c.json({ status: "moved" }) : c.json({ error: "Pasta não encontrada." }, 400);
});

app.get("/api/v1/mailboxes/:mailboxId/emails/:id/tracking", async (c: AppContext) => {
	const tracking = await c.var.mailboxStub.getTracking(c.req.param("id")!);
	return tracking ? c.json(tracking) : c.json({ error: "Sem dados de rastreamento para este e-mail." }, 404);
});

// -- Threads --------------------------------------------------------

app.get("/api/v1/mailboxes/:mailboxId/threads/:threadId", async (c: AppContext) => {
	return c.json(await (c.var.mailboxStub as any).getThreadEmails(c.req.param("threadId")!));
});

app.post("/api/v1/mailboxes/:mailboxId/threads/:threadId/read", async (c: AppContext) => {
	await c.var.mailboxStub.markThreadRead(c.req.param("threadId")!);
	return c.json({ status: "marked_read" });
});

// -- Reply / Forward ------------------------------------------------

app.post("/api/v1/mailboxes/:mailboxId/emails/:id/reply", handleReplyEmail);
app.post("/api/v1/mailboxes/:mailboxId/emails/:id/forward", handleForwardEmail);

// -- Folders --------------------------------------------------------

app.get("/api/v1/mailboxes/:mailboxId/folders", async (c: AppContext) => c.json(await c.var.mailboxStub.getFolders()));

app.post("/api/v1/mailboxes/:mailboxId/folders", async (c: AppContext) => {
	const { name } = (await c.req.json()) as { name: string };
	const slug = slugify(name);
	if (!slug) return c.json({ error: "O nome da pasta precisa ter letras ou números." }, 400);
	const f = await c.var.mailboxStub.createFolder(slug, name);
	return f ? c.json(f, 201) : c.json({ error: "Já existe uma pasta com esse nome." }, 409);
});

app.put("/api/v1/mailboxes/:mailboxId/folders/:id", async (c: AppContext) => {
	const { name } = (await c.req.json()) as { name: string };
	const f = await c.var.mailboxStub.updateFolder(c.req.param("id")!, name);
	return f ? c.json(f) : c.json({ error: "Pasta não encontrada." }, 404);
});

app.delete("/api/v1/mailboxes/:mailboxId/folders/:id", async (c: AppContext) => {
	const ok = await c.var.mailboxStub.deleteFolder(c.req.param("id")!);
	return ok ? c.body(null, 204) : c.json({ error: "Pasta não encontrada ou não pode ser excluída." }, 400);
});

// -- Search ---------------------------------------------------------

app.get("/api/v1/mailboxes/:mailboxId/search", async (c: AppContext) => {
	const searchOpts: Record<string, unknown> = {
		query: c.req.query("query") || "", folder: c.req.query("folder"), from: c.req.query("from"),
		to: c.req.query("to"), subject: c.req.query("subject"), date_start: c.req.query("date_start"),
		date_end: c.req.query("date_end"), is_read: boolQuery(c, "is_read"),
		is_starred: boolQuery(c, "is_starred"), has_attachment: boolQuery(c, "has_attachment"),
	};
	const stub = c.var.mailboxStub as any;
	const emails = await stub.searchEmails({ ...searchOpts, page: intQuery(c, "page"), limit: intQuery(c, "limit") });
	const totalCount = await stub.countSearchResults(searchOpts);
	return c.json({ emails, totalCount });
});

app.get("/api/v1/mailboxes/:mailboxId/contacts", async (c: AppContext) => {
	const q = (c.req.query("q") ?? "").slice(0, 100);
	return c.json(await c.var.mailboxStub.suggestContacts(q));
});

// -- Attachments ----------------------------------------------------

app.get("/api/v1/mailboxes/:mailboxId/emails/:emailId/attachments/:attachmentId", async (c: AppContext) => {
	const emailId = c.req.param("emailId")!;
	const attachmentId = c.req.param("attachmentId")!;
	const attachment = await c.var.mailboxStub.getAttachment(attachmentId);
	if (!attachment) return c.json({ error: "Anexo não encontrado." }, 404);
	const obj = await c.env.BUCKET.get(`attachments/${emailId}/${attachmentId}/${attachment.filename}`);
	if (!obj) return c.json({ error: "Arquivo do anexo não encontrado." }, 404);
	const headers = new Headers();
	headers.set("Content-Type", attachment.mimetype);
	const sanitized = attachment.filename.replace(/[\x00-\x1f"\\]/g, "_");
	headers.set("Content-Disposition", `attachment; filename="${sanitized}"; filename*=UTF-8''${encodeURIComponent(attachment.filename)}`);
	return new Response(obj.body, { headers });
});

// -- Receive inbound email ------------------------------------------

const MAX_EMAIL_SIZE = 25 * 1024 * 1024;

async function streamToArrayBuffer(stream: ReadableStream, streamSize: number) {
	if (streamSize > MAX_EMAIL_SIZE) throw new Error(`Email too large: ${streamSize} bytes exceeds ${MAX_EMAIL_SIZE} byte limit`);
	if (streamSize <= 0) throw new Error(`Invalid stream size: ${streamSize}`);
	const result = new Uint8Array(streamSize);
	let bytesRead = 0;
	const reader = stream.getReader();
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		if (bytesRead + value.length > streamSize) { reader.cancel(); throw new Error(`Stream exceeds declared size`); }
		result.set(value, bytesRead);
		bytesRead += value.length;
	}
	return result;
}

async function receiveEmail(event: { raw: ReadableStream; rawSize: number }, env: Env, ctx: ExecutionContext) {
	const rawEmail = await streamToArrayBuffer(event.raw, event.rawSize);
	const parsedEmail = await new PostalMime().parse(rawEmail);

	if (!parsedEmail.to?.length || !parsedEmail.to[0].address) throw new Error("received email with empty to");

	const allowedAddresses = ((env.EMAIL_ADDRESSES ?? []) as string[]).map((a) => a.toLowerCase());
	const allRecipients = parsedEmail.to.map((t) => t.address?.toLowerCase()).filter(Boolean) as string[];
	const ccRecipients = (parsedEmail.cc || []).map((e) => e.address?.toLowerCase()).filter(Boolean) as string[];
	const bccRecipients = (parsedEmail.bcc || []).map((e) => e.address?.toLowerCase()).filter(Boolean) as string[];

	let mailboxId: string | undefined;
	if (allowedAddresses.length > 0) {
		mailboxId = allRecipients.find((addr) => allowedAddresses.includes(addr));
		if (!mailboxId) { console.log(`Ignoring email: no recipient matches EMAIL_ADDRESSES.`); return; }
	} else { mailboxId = allRecipients[0]; }
	if (!mailboxId) throw new Error("received email with no valid recipient address");

	const messageId = crypto.randomUUID();
	if (!(await env.BUCKET.head(`mailboxes/${mailboxId}.json`))) { console.log(`Ignoring email for ${mailboxId}: mailbox does not exist`); return; }

	const stub = env.MAILBOX.get(env.MAILBOX.idFromName(mailboxId));

	const attachmentData: StoredAttachment[] = [];
	if (parsedEmail.attachments) {
		for (const att of parsedEmail.attachments) {
			const attId = crypto.randomUUID();
			const filename = (att.filename || "untitled").replace(/[\/\\:*?"<>|\x00-\x1f]/g, "_");
			await env.BUCKET.put(`attachments/${messageId}/${attId}/${filename}`, att.content);
			attachmentData.push({ id: attId, email_id: messageId, filename, mimetype: att.mimeType,
				size: typeof att.content === "string" ? att.content.length : att.content.byteLength,
				content_id: att.contentId || null, disposition: att.disposition || "attachment" });
		}
	}

	const extractMsgId = (s: string) => { const m = s.match(/<([^>]+)>/); return m ? m[1] : s.trim().split(/\s+/)[0]; };
	const inReplyTo = parsedEmail.inReplyTo ? extractMsgId(parsedEmail.inReplyTo) : null;
	const emailReferences = parsedEmail.references ? parsedEmail.references.split(/\s+/).filter(Boolean).map(extractMsgId) : [];
	let threadId = emailReferences[0] || inReplyTo || messageId;

	if (!inReplyTo && emailReferences.length === 0) {
		const subjectThread = await (stub as any).findThreadBySubject(parsedEmail.subject || "", parsedEmail.from?.address || undefined);
		if (subjectThread) threadId = subjectThread;
	}

	const originalMessageId = parsedEmail.messageId ? extractMsgId(parsedEmail.messageId) : null;

	await stub.createEmail(Folders.INBOX, {
		id: messageId, subject: parsedEmail.subject || "",
		sender: (parsedEmail.from?.address || "").toLowerCase(), recipient: allRecipients.join(", "),
		cc: ccRecipients.join(", ") || null, bcc: bccRecipients.join(", ") || null,
		date: new Date().toISOString(), // uses receive time, not the email's Date header
		body: parsedEmail.html || parsedEmail.text || "",
		in_reply_to: inReplyTo, email_references: emailReferences.length > 0 ? JSON.stringify(emailReferences) : null,
		thread_id: threadId, message_id: originalMessageId, raw_headers: JSON.stringify(parsedEmail.headers),
	}, attachmentData);

	const sender = (parsedEmail.from?.address || "").toLowerCase();
	const senderLabel = parsedEmail.from?.name ? `${parsedEmail.from.name} <${sender}>` : sender;
	const snippet = stripHtmlToText(parsedEmail.text || parsedEmail.html || "").slice(0, 280);
	ctx.waitUntil(notifyMailbox(env, mailboxId, {
		type: "newEmail",
		emailId: messageId,
		sender: senderLabel,
		subject: parsedEmail.subject || "",
		snippet,
	}));
}

export { app, receiveEmail };
