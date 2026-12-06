/**
 * Pipeline único de envio usado pela API e pelo servidor MCP.
 *
 * 1. Cria o registro de rastreamento (status "pending").
 * 2. Injeta o pixel de abertura no HTML enviado (a cópia salva em "Enviados"
 *    não recebe o pixel, para que abrir o próprio e-mail não conte como abertura).
 * 3. Chama o Cloudflare Email Service (ou a API do Gmail, se a caixa tiver Gmail
 *    conectado) e grava o resultado ("sent" ou "failed").
 *
 * Observação: o Email Service não aceita o header `Disposition-Notification-To`
 * (lista de headers permitidos), então recibos de leitura MDN não são possíveis.
 * A confirmação de abertura é feita apenas pelo pixel.
 */
import { sendEmail, type SendEmailParams } from "../email-sender";
import type { Env } from "../types";
import { getMailboxStub } from "./email-helpers";
import { getGmailConfig, isGmailConnected, sendViaGmail } from "./gmail";
import { notifyMailbox } from "./gotify";

const SEND_ERROR_MESSAGES: Record<string, string> = {
	E_VALIDATION_ERROR: "Os dados do e-mail são inválidos.",
	E_TOO_MANY_RECIPIENTS: "Destinatários demais (máximo de 50 somando Para, Cc e Cco).",
	E_TOO_MANY_ATTACHMENTS: "Anexos demais (máximo de 32).",
	E_CONTENT_TOO_LARGE: "A mensagem é grande demais (máximo de 25 MiB com anexos).",
	E_SENDER_NOT_VERIFIED: "O remetente não está verificado no Cloudflare Email Service.",
	E_SENDER_DOMAIN_NOT_AVAILABLE: "O domínio do remetente não está disponível para envio.",
	E_SENDER_DOMAIN_NOT_CONFIGURED: "O domínio do remetente não está configurado no Cloudflare Email Service.",
	E_EMAIL_SENDING_NOT_READY: "O envio de e-mails ainda não está pronto. Tente novamente em instantes.",
	E_RECIPIENT_NOT_ALLOWED: "Destinatário não permitido pelo seu plano/configuração do Cloudflare.",
	E_RECIPIENT_PLAN_RESTRICTED: "Seu plano do Cloudflare não permite enviar para este destinatário.",
	E_RECIPIENT_SUPPRESSED: "O destinatário está na lista de supressão (devoluções ou reclamações anteriores).",
	E_ACCOUNT_SUSPENDED: "A conta de envio está suspensa.",
	E_RATE_LIMIT_EXCEEDED: "Limite de envio do Cloudflare atingido. Tente novamente mais tarde.",
	E_DAILY_LIMIT_EXCEEDED: "Limite diário de envio do Cloudflare atingido.",
	E_INTERNAL_SERVER_ERROR: "Erro interno do Cloudflare Email Service. Tente novamente.",
	E_DELIVERY_FAILED: "Falha na entrega: o servidor do destinatário rejeitou a mensagem.",
	E_HEADER_NOT_ALLOWED: "Um header personalizado não é permitido pelo Email Service.",
};

export function translateSendError(code: string | null, fallback: string): string {
	if (code && SEND_ERROR_MESSAGES[code]) return `${SEND_ERROR_MESSAGES[code]} (${code})`;
	return fallback || "Falha desconhecida ao enviar o e-mail.";
}

function base64Url(bytes: Uint8Array): string {
	let bin = "";
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function encodeMailboxForUrl(mailboxId: string): string {
	return base64Url(new TextEncoder().encode(mailboxId));
}

export function decodeMailboxFromUrl(encoded: string): string | null {
	try {
		const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
		const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
		return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
	} catch {
		return null;
	}
}

function randomToken(): string {
	return base64Url(crypto.getRandomValues(new Uint8Array(18)));
}

export function buildPixelUrl(publicUrl: string, mailboxId: string, token: string): string {
	return `${publicUrl}/t/${encodeMailboxForUrl(mailboxId)}/${token}.gif`;
}

export function injectTrackingPixel(html: string, pixelUrl: string): string {
	const pixel = `<img src="${pixelUrl}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;margin:0;padding:0;opacity:0;" />`;
	const idx = html.toLowerCase().lastIndexOf("</body>");
	if (idx === -1) return `${html}${pixel}`;
	return `${html.slice(0, idx)}${pixel}${html.slice(idx)}`;
}

function joinAddresses(value: string | string[] | undefined): string {
	if (!value) return "";
	return Array.isArray(value) ? value.join(", ") : value;
}

export type DeliveryResult =
	| { ok: true; providerMessageId: string | null; trackingActive: boolean }
	| { ok: false; error: string; code: string | null };

/**
 * Envia um e-mail que já foi gravado na pasta "Enviados".
 * Em caso de falha, a cópia gravada (e seus anexos no R2) é descartada para
 * que o usuário possa tentar de novo sem duplicar a mensagem.
 */
export async function deliverStoredEmail(
	env: Env,
	opts: {
		mailboxId: string;
		emailId: string;
		outgoingMessageId: string | null;
		email: SendEmailParams;
		trackOpens: boolean;
		publicUrl: string | null;
		/** Avisar pelo Gotify em caso de falha (útil para envios via MCP). */
		notifyOnFailure?: boolean;
	},
): Promise<DeliveryResult> {
	const stub = getMailboxStub(env, opts.mailboxId);
	const trackingActive = Boolean(opts.trackOpens && opts.publicUrl && opts.email.html);
	const token = trackingActive ? randomToken() : null;
	const recipient = joinAddresses(opts.email.to);

	await stub.createTracking(opts.emailId, {
		token,
		recipient,
		messageId: opts.outgoingMessageId,
		trackOpens: trackingActive,
	});

	const html =
		trackingActive && token && opts.email.html
			? injectTrackingPixel(opts.email.html, buildPixelUrl(opts.publicUrl!, opts.mailboxId, token))
			: opts.email.html;

	try {
		const gmailCfg = await getGmailConfig(env, opts.mailboxId);
		// Caixa com Gmail conectado: o envio sai pela API do Gmail, não pelo Cloudflare Email.
		const result = isGmailConnected(gmailCfg)
			? await sendViaGmail(env, opts.mailboxId, { ...opts.email, html, messageId: opts.outgoingMessageId })
			: await sendEmail(env.EMAIL, { ...opts.email, html });
		await stub.setDeliveryResult(opts.emailId, {
			status: "sent",
			providerMessageId: result.messageId || null,
		});
		return { ok: true, providerMessageId: result.messageId || null, trackingActive };
	} catch (e) {
		const code = typeof (e as { code?: unknown }).code === "string" ? ((e as { code: string }).code) : null;
		const error = translateSendError(code, (e as Error).message);
		console.error("Falha no envio:", code, (e as Error).message);

		// deleteEmail também remove o registro de rastreamento.
		const attachments = await stub.deleteEmail(opts.emailId);
		if (attachments && attachments.length > 0) {
			await env.BUCKET.delete(
				attachments.map((att) => `attachments/${opts.emailId}/${att.id}/${att.filename}`),
			).catch(() => {});
		}

		if (opts.notifyOnFailure) {
			await notifyMailbox(env, opts.mailboxId, {
				type: "failure",
				recipient,
				subject: opts.email.subject,
				error,
			});
		}
		return { ok: false, error, code };
	}
}
