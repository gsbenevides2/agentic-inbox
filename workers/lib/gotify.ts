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

	const res = await fetch(endpoint.toString(), {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Gotify-Key": cfg.token,
		},
		body: JSON.stringify({
			title: msg.title,
			message: msg.message,
			priority: msg.priority ?? cfg.priority,
			extras,
		}),
	});

	if (!res.ok) {
		const detail = (await res.text().catch(() => "")).slice(0, 300);
		if (res.status === 401 || res.status === 403) {
			throw new Error("O Gotify recusou o token. Confira se é um token de aplicativo válido.");
		}
		throw new Error(`O Gotify respondeu com erro ${res.status}${detail ? `: ${detail}` : ""}`);
	}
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
		const link = (folder: string, emailId?: string) =>
			base
				? `${base}/mailbox/${encodeURIComponent(mailboxId)}/emails/${folder}${emailId ? `?email=${encodeURIComponent(emailId)}` : ""}`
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
