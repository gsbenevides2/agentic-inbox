// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Hono } from "hono";
import { isbot } from "isbot";
import { jwtVerify, createRemoteJWKSet } from "jose";
import { createRequestHandler } from "react-router";
import { app as apiApp, receiveEmail } from "./index";
import { decodeMailboxFromUrl } from "./lib/delivery";
import { getMailboxStub } from "./lib/email-helpers";
import { syncAllGmail } from "./lib/gmail";
import { notifyMailbox } from "./lib/gotify";
import { EmailMCP } from "./mcp";
import type { Env } from "./types";

export { MailboxDO } from "./durableObject";
export { EmailMCP } from "./mcp";

declare module "react-router" {
	export interface AppLoadContext {
		cloudflare: {
			env: Env;
			ctx: ExecutionContext;
		};
	}
}

const requestHandler = createRequestHandler(
	() => import("virtual:react-router/server-build"),
	import.meta.env.MODE,
);

function getAccessUrls(teamDomain: string) {
	const certsPath = "/cdn-cgi/access/certs";
	const teamUrl = new URL(teamDomain);
	const issuer = teamUrl.origin;
	const certsUrl = teamUrl.pathname.endsWith(certsPath)
		? teamUrl
		: new URL(certsPath, issuer);

	return { issuer, certsUrl };
}

// Main app that wraps the API and adds React Router fallback
const app = new Hono<{ Bindings: Env }>();

// ── Rastreamento público (/t/*) ───────────────────────────────────
// Estas rotas ficam ANTES da validação do Cloudflare Access porque são
// acessadas pelo cliente de e-mail do destinatário. No painel do Cloudflare
// é preciso criar uma política "Bypass" para o caminho /t/* (veja o README).

// GIF transparente 1×1.
const PIXEL_GIF = Uint8Array.from(
	atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"),
	(ch) => ch.charCodeAt(0),
);

/** Proxies de imagem de webmails representam aberturas reais. */
const MAIL_PROXY_RE = /GoogleImageProxy|YahooMailProxy|ggpht\.com/i;

app.get("/t/ping", (c) => {
	return c.text("ok", 200, {
		"Access-Control-Allow-Origin": "*",
		"Cache-Control": "no-store",
	});
});

app.get("/t/:mailbox/:file", (c) => {
	const encoded = c.req.param("mailbox");
	const token = c.req.param("file").replace(/\.gif$/i, "");
	const userAgent = c.req.header("user-agent") ?? null;
	const country = (c.req.raw as { cf?: { country?: string } }).cf?.country ?? null;

	c.executionCtx.waitUntil(
		(async () => {
			const mailboxId = decodeMailboxFromUrl(encoded);
			if (!mailboxId || !token || !/^[\w-]{10,64}$/.test(token)) return;
			if (!(await c.env.BUCKET.head(`mailboxes/${mailboxId}.json`))) return;

			const isBot = userAgent ? !MAIL_PROXY_RE.test(userAgent) && isbot(userAgent) : false;
			const result = await getMailboxStub(c.env, mailboxId).recordOpen(token, {
				userAgent,
				country,
				isBot,
			});
			if (result?.counted) {
				await notifyMailbox(c.env, mailboxId, {
					type: "open",
					emailId: result.emailId,
					recipient: result.recipient,
					subject: result.subject,
					openCount: result.openCount,
					isFirst: result.isFirst,
				});
			}
		})().catch((e) => console.error("Falha ao registrar abertura:", (e as Error).message)),
	);

	return new Response(PIXEL_GIF, {
		headers: {
			"Content-Type": "image/gif",
			"Content-Length": String(PIXEL_GIF.byteLength),
			"Cache-Control": "no-store, no-cache, must-revalidate, private, max-age=0",
			Pragma: "no-cache",
			Expires: "0",
		},
	});
});

// Cloudflare Access JWT validation middleware (production only)
app.use("*", async (c, next) => {
	// Skip validation in development
	if (import.meta.env.DEV) {
		return next();
	}

	const { POLICY_AUD, TEAM_DOMAIN } = c.env;

	// Fail closed in production if Access is not configured.
	if (!POLICY_AUD || !TEAM_DOMAIN) {
		return c.text(
			"O Cloudflare Access precisa estar configurado em produção. Defina POLICY_AUD e TEAM_DOMAIN.",
			500,
		);
	}

	const token = c.req.header("cf-access-jwt-assertion");
	if (!token) {
		return c.text("Token JWT do Cloudflare Access ausente.", 403);
	}

	try {
		const { issuer, certsUrl } = getAccessUrls(TEAM_DOMAIN);
		const JWKS = createRemoteJWKSet(certsUrl);
		await jwtVerify(token, JWKS, {
			issuer,
			audience: POLICY_AUD,
		});
	} catch {
		return c.text("Token do Cloudflare Access inválido ou expirado.", 403);
	}

	// Authorization model note: once a teammate passes the shared Cloudflare
	// Access policy, they can access all mailboxes in this app by design.
	return next();
});

// MCP server endpoint — usado por ferramentas de IA (Claude Code, Cursor, etc.)
// Must be before API routes and React Router catch-all
const mcpHandler = EmailMCP.serve("/mcp", { binding: "EMAIL_MCP" });
app.all("/mcp", async (c) => {
	return mcpHandler.fetch(c.req.raw, c.env, c.executionCtx as ExecutionContext);
});
app.all("/mcp/*", async (c) => {
	return mcpHandler.fetch(c.req.raw, c.env, c.executionCtx as ExecutionContext);
});

// Mount the API routes
app.route("/", apiApp);

// React Router catch-all: serves the SPA for all non-API routes
app.all("*", (c) => {
	return requestHandler(c.req.raw, {
		cloudflare: { env: c.env, ctx: c.executionCtx as ExecutionContext },
	});
});

// Export the Hono app as the default export with an email handler
export default {
	fetch: app.fetch,
	// Cron (wrangler.jsonc › triggers): sincroniza as caixas com Gmail conectado.
	async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
		ctx.waitUntil(syncAllGmail(env, ctx));
	},
	async email(
		event: { raw: ReadableStream; rawSize: number },
		env: Env,
		ctx: ExecutionContext,
	) {
		try {
			await receiveEmail(event, env, ctx);
		} catch (e) {
			console.error("Failed to process incoming email:", (e as Error).message, (e as Error).stack);
			// Re-throw so Cloudflare's email routing can retry delivery or bounce the message.
			// Swallowing the error would silently drop the email.
			throw e;
		}
	},
};
