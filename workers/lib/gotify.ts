/**
 * Integração com o Gotify (https://gotify.net) para notificações push no celular.
 */
import {
	resolveNotificationSettings,
	type GotifySettings,
} from "../../shared/settings";
import type { Env } from "../types";
import { getAppSettings, getMailboxSettings } from "./settings";

export interface GotifyMessage {
	title: string;
	/** Corpo em Markdown */
	message: string;
	priority?: number;
	/** URL aberta ao tocar na notificação */
	clickUrl?: string | null;
}

/** Escapa caracteres com significado em Markdown. */
export function md(text: string | null | undefined): string {
	return (text ?? "").replace(/([\\`*_{}[\]()#+\-.!|>~])/g, "\\$1");
}

export async function sendGotify(cfg: GotifySettings, msg: GotifyMessage): Promise<void> {
	if (!cfg.url || !cfg.token) {
		throw new Error("Gotify não configurado: informe a URL do servidor e o token do aplicativo.");
	}
	let endpoint: URL;
	try {
		endpoint = new URL("message", `${cfg.url}/`);
	} catch {
		throw new Error("URL do servidor Gotify inválida.");
	}

	const extras: Record<string, unknown> = {
		"client::display": { contentType: "text/markdown" },
	};
	if (msg.clickUrl) {
		extras["client::notification"] = { click: { url: msg.clickUrl } };
	}

	let res: Response;
	try {
		res = await fetch(endpoint.toString(), {
			method: "POST",
			// "manual": um redirecionamento (ex.: login do Cloudflare Access) não deve
			// ser seguido nem confundido com sucesso.
			redirect: "manual",
			headers: {
				"Content-Type": "application/json",
				"X-Gotify-Key": cfg.token,
				// Prova de borda exigida pelo proxy do Gotify (opcional).
				...(cfg.edgeHeaderName && cfg.edgeHeaderValue ? { [cfg.edgeHeaderName]: cfg.edgeHeaderValue } : {}),
			},
			body: JSON.stringify({
				title: msg.title,
				message: msg.message,
				priority: msg.priority ?? cfg.priority,
				extras,
			}),
		});
	} catch (e) {
		throw new Error(`Não foi possível conectar ao servidor Gotify: ${(e as Error).message}`);
	}

	if (!res.ok) throw new Error(await describeGotifyError(res));
}

/** Códigos de erro do Cloudflare mais comuns em bloqueios de segurança. */
const CLOUDFLARE_ERRORS: Record<string, string> = {
	"1006": "IP bloqueado pelo dono do site",
	"1007": "IP bloqueado pelo dono do site",
	"1008": "IP bloqueado pelo dono do site",
	"1009": "país bloqueado pelo dono do site",
	"1010": "assinatura do navegador bloqueada (Browser Integrity Check)",
	"1012": "acesso negado",
	"1020": "bloqueado por uma regra de firewall/WAF",
};

/** Extrai um trecho legível da resposta (remove HTML e espaços extras). */
function responseSnippet(body: string, max = 220): string {
	const text = body
		.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/\s+/g, " ")
		.trim();
	return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Monta uma mensagem que diz QUEM recusou a requisição: o Cloudflare (antes de
 * chegar ao Gotify) ou o próprio Gotify, com um trecho da resposta.
 */
async function describeGotifyError(res: Response): Promise<string> {
	const status = res.status;
	const body = await res.text().catch(() => "");
	const contentType = res.headers.get("content-type") ?? "";
	const ray = res.headers.get("cf-ray");
	const raySuffix = ray ? ` Ray ID: ${ray}.` : "";

	// Redirecionamento: normalmente o login do Cloudflare Access.
	if (status >= 300 && status < 400) {
		const location = res.headers.get("location") ?? "";
		if (/cloudflareaccess\.com|\/cdn-cgi\/access\//i.test(location)) {
			return `O Cloudflare Access está protegendo o Gotify (redirecionou para o login). Crie uma aplicação com política "Bypass" para o caminho /message.${raySuffix}`;
		}
		return `O servidor Gotify redirecionou a requisição (${status}${location ? ` para ${location}` : ""}). Confira a URL configurada.`;
	}

	// Resposta JSON do próprio Gotify: {"error","errorCode","errorDescription"}
	if (contentType.includes("application/json")) {
		let description = "";
		try {
			const json = JSON.parse(body) as { errorDescription?: string; error?: string };
			description = json.errorDescription || json.error || "";
		} catch {
			description = responseSnippet(body);
		}
		const detail = description ? ` Resposta: "${description}".` : "";
		if (status === 401) {
			return `O Gotify recusou o token (401): token inválido ou inexistente.${detail}`;
		}
		if (status === 403) {
			return `O Gotify recusou o acesso (403): use um token de aplicativo (aba "Apps"), não um token de cliente.${detail}`;
		}
		return `O Gotify respondeu com erro ${status}.${detail}`;
	}

	// Página HTML/texto do Cloudflare: bloqueio antes de chegar ao Gotify.
	const cfCode = body.match(/error code:?\s*(\d{4})/i)?.[1] ?? body.match(/Error\s+(\d{4})/)?.[1] ?? null;
	const isCloudflare =
		res.headers.has("cf-mitigated") ||
		cfCode !== null ||
		/cloudflare/i.test(body) && /(attention required|just a moment|access denied|ray id|sorry, you have been blocked)/i.test(body);

	const snippet = responseSnippet(body);
	const snippetSuffix = snippet ? ` Resposta: "${snippet}"` : "";

	// 403 em texto simples, sem JSON do Gotify: quase sempre o proxy na frente do Gotify.
	if (status === 403 && !isCloudflare) {
		return `Um proxy na frente do Gotify recusou a requisição (403). Se ele exige um cabeçalho de autenticação de borda (ex.: Edge-Auth-Token), preencha-o nas configurações do Gotify.${raySuffix}${snippetSuffix}`;
	}

	if (isCloudflare) {
		const reason = cfCode
			? ` (erro ${cfCode}${CLOUDFLARE_ERRORS[cfCode] ? `: ${CLOUDFLARE_ERRORS[cfCode]}` : ""})`
			: res.headers.get("cf-mitigated") === "challenge"
				? " (desafio de segurança/bot)"
				: "";
		return `O Cloudflare bloqueou a requisição antes de chegar ao Gotify — ${status}${reason}. Veja Segurança → Eventos da zona do Gotify.${raySuffix}${snippetSuffix}`;
	}

	return `O servidor Gotify respondeu com erro ${status}.${raySuffix}${snippetSuffix}`;
}

export type NotificationEvent =
	| { type: "newEmail"; emailId: string; sender: string; subject: string; snippet: string }
	| { type: "open"; emailId: string; recipient: string; subject: string; openCount: number; isFirst: boolean }
	| { type: "failure"; emailId?: string; recipient: string; subject: string; error: string };

/**
 * Envia uma notificação para a caixa, respeitando as preferências do usuário.
 * Nunca lança: falhas são apenas registradas no log.
 */
export async function notifyMailbox(env: Env, mailboxId: string, event: NotificationEvent): Promise<void> {
	try {
		const app = await getAppSettings(env);
		if (!app.gotify.enabled || !app.gotify.url || !app.gotify.token) return;

		const mailboxSettings = await getMailboxSettings(env, mailboxId);
		if (!mailboxSettings) return;
		const prefs = resolveNotificationSettings(mailboxSettings.notifications);

		const base = app.publicUrl || null;
		// Link direto: a rota /email/<id> descobre a pasta e abre a mensagem.
		const link = (folder: string, emailId?: string) =>
			base
				? emailId
					? `${base}/mailbox/${encodeURIComponent(mailboxId)}/email/${encodeURIComponent(emailId)}`
					: `${base}/mailbox/${encodeURIComponent(mailboxId)}/emails/${folder}`
				: null;

		let msg: GotifyMessage | null = null;

		switch (event.type) {
			case "newEmail": {
				if (!prefs.newEmail) return;
				msg = {
					title: `Novo e-mail de ${event.sender || "remetente desconhecido"}`,
					message: [
						`**${md(event.subject || "(sem assunto)")}**`,
						event.snippet ? md(event.snippet) : "",
						`_Para: ${md(mailboxId)}_`,
					].filter(Boolean).join("\n\n"),
					clickUrl: link("inbox", event.emailId),
				};
				break;
			}
			case "open": {
				if (prefs.opens === "off") return;
				if (prefs.opens === "first" && !event.isFirst) return;
				msg = {
					title: event.isFirst
						? `E-mail aberto por ${event.recipient}`
						: `E-mail aberto novamente (${event.openCount}×)`,
					message: [
						`**${md(event.subject || "(sem assunto)")}**`,
						`Destinatário: ${md(event.recipient)}`,
						event.isFirst ? "Primeira abertura registrada." : `Total de aberturas: ${event.openCount}`,
					].join("\n\n"),
					clickUrl: link("sent", event.emailId),
				};
				break;
			}
			case "failure": {
				if (!prefs.failures) return;
				msg = {
					title: "Falha ao enviar e-mail",
					message: [
						`**${md(event.subject || "(sem assunto)")}**`,
						`Destinatário: ${md(event.recipient)}`,
						`Erro: ${md(event.error)}`,
						`_Remetente: ${md(mailboxId)}_`,
					].join("\n\n"),
					priority: Math.max(app.gotify.priority, 8),
					clickUrl: link("sent"),
				};
				break;
			}
		}

		if (msg) await sendGotify(app.gotify, msg);
	} catch (e) {
		console.error("Falha ao enviar notificação ao Gotify:", (e as Error).message);
	}
}
