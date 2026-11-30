// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

/**
 * Rotas de envio: novo e-mail, resposta e encaminhamento.
 * Os três fluxos compartilham validação, gravação em "Enviados", rastreamento
 * e entrega pelo pipeline único de `lib/delivery.ts`.
 */
import type { Context } from "hono";
import { ZodError } from "zod";
import { storeAttachments } from "../lib/attachments";
import { deliverStoredEmail } from "../lib/delivery";
import type { EmailFull } from "../lib/schemas";
import { SendEmailRequestSchema } from "../lib/schemas";
import {
	validateSender,
	SenderValidationError,
	generateMessageId,
	buildReferencesChain,
	buildThreadingHeaders,
	resolveOriginalEmail,
} from "../lib/email-helpers";
import { getAppSettings, resolvePublicUrl } from "../lib/settings";
import { Folders } from "../../shared/folders";
import type { MailboxContext } from "../lib/mailbox";

type AppContext = Context<MailboxContext>;
type SendMode = "new" | "reply" | "forward";

const joinList = (v: string | string[] | undefined) => (v ? (Array.isArray(v) ? v.join(", ") : v) : "");

async function handleSend(c: AppContext, mode: SendMode) {
	const mailboxId = decodeURIComponent(c.req.param("mailboxId") ?? "");
	let body;
	try {
		body = SendEmailRequestSchema.parse(await c.req.json());
	} catch (e) {
		if (e instanceof ZodError) {
			return c.json({ error: e.issues[0]?.message || "Dados inválidos." }, 400);
		}
		throw e;
	}
	const { to, cc, bcc, from, subject, html, text, attachments } = body;
	const stub = c.var.mailboxStub;

	// Resolve threading conforme o modo.
	let inReplyTo: string | null = null;
	let references: string[] = [];
	let threadId: string | null = null;

	if (mode === "reply" || mode === "forward") {
		const rawOriginal = (await stub.getEmail(c.req.param("id") ?? "")) as EmailFull | null;
		if (!rawOriginal) return c.json({ error: "E-mail original não encontrado." }, 404);
		const original = await resolveOriginalEmail(stub, rawOriginal);
		if (mode === "reply") {
			const chain = buildReferencesChain(original);
			inReplyTo = chain.originalMsgId;
			references = chain.references;
			threadId = chain.threadId;
		}
	} else {
		inReplyTo = body.in_reply_to || null;
		references = body.references || [];
		threadId = body.thread_id || body.in_reply_to || null;
	}

	let toStr: string, fromEmail: string, fromDomain: string;
	try {
		({ toStr, fromEmail, fromDomain } = validateSender(to, from, mailboxId));
	} catch (e) {
		if (e instanceof SenderValidationError) return c.json({ error: e.message }, 400);
		throw e;
	}

	const rateLimitError = await stub.checkSendRateLimit();
	if (rateLimitError) return c.json({ error: rateLimitError }, 429);

	const { messageId, outgoingMessageId } = generateMessageId(fromDomain);
	const attachmentData = await storeAttachments(c.env.BUCKET, messageId, attachments);
	const now = new Date().toISOString();

	await stub.createEmail(
		Folders.SENT,
		{
			id: messageId,
			subject,
			sender: fromEmail,
			recipient: toStr,
			cc: cc ? joinList(cc).toLowerCase() : null,
			bcc: bcc ? joinList(bcc).toLowerCase() : null,
			date: now,
			body: html || text || "",
			in_reply_to: inReplyTo,
			email_references: references.length > 0 ? JSON.stringify(references) : null,
			thread_id: threadId || messageId,
			message_id: outgoingMessageId,
			raw_headers: JSON.stringify([
				{ key: "from", value: typeof from === "string" ? from : `${from.name} <${from.email}>` },
				{ key: "to", value: joinList(to) },
				...(cc ? [{ key: "cc", value: joinList(cc) }] : []),
				...(bcc ? [{ key: "bcc", value: joinList(bcc) }] : []),
				{ key: "subject", value: subject },
				{ key: "date", value: now },
				{ key: "message-id", value: `<${outgoingMessageId}>` },
				...(inReplyTo ? [{ key: "in-reply-to", value: `<${inReplyTo}>` }] : []),
				...(references.length > 0
					? [{ key: "references", value: references.map((r) => `<${r}>`).join(" ") }]
					: []),
			]),
		},
		attachmentData,
	);

	const appSettings = await getAppSettings(c.env);
	const result = await deliverStoredEmail(c.env, {
		mailboxId,
		emailId: messageId,
		outgoingMessageId,
		trackOpens: body.tracking?.opens ?? false,
		publicUrl: resolvePublicUrl(appSettings, new URL(c.req.url).origin),
		notifyOnFailure: false,
		email: {
			to,
			cc,
			bcc,
			from,
			subject,
			html,
			text,
			attachments: attachments?.map((att) => ({
				content: att.content,
				filename: att.filename,
				type: att.type,
				disposition: att.disposition || "attachment",
				contentId: att.contentId,
			})),
			...(inReplyTo ? { headers: buildThreadingHeaders(inReplyTo, references) } : {}),
		},
	});

	if (!result.ok) {
		return c.json({ error: result.error, code: result.code }, 502);
	}

	if (mode === "reply" && threadId) await stub.markThreadRead(threadId);

	return c.json({ id: messageId, status: "sent", tracking: result.trackingActive }, 201);
}

export const handleSendEmail = (c: AppContext) => handleSend(c, "new");
export const handleReplyEmail = (c: AppContext) => handleSend(c, "reply");
export const handleForwardEmail = (c: AppContext) => handleSend(c, "forward");
