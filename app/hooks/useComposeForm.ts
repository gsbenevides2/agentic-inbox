// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { useKumoToastManager } from "@cloudflare/kumo";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveTrackingSettings } from "shared/settings";
import { type BodyFormat, isComplexHtml } from "~/lib/html";
import {
	buildQuotedReplyBlock,
	escapeHtml,
	formatBytes,
	formatComposeDate,
	getSignatureBlock,
	htmlToPlainText,
	splitEmailList,
	stripHtml,
	toEmailListValue,
} from "~/lib/utils";
import { useDeleteEmail, useForwardEmail, useReplyToEmail, useSaveDraft, useSendEmail } from "~/queries/emails";
import { useMailbox } from "~/queries/mailboxes";
import { useUIStore } from "~/hooks/useUIStore";

function appendUniqueAddress(
	addresses: string[],
	seen: Set<string>,
	address: string,
	exclude?: string,
) {
	const trimmed = address.trim();
	if (!trimmed) return;

	const normalized = trimmed.toLowerCase();
	if (normalized === exclude || seen.has(normalized)) return;

	seen.add(normalized);
	addresses.push(trimmed);
}

interface ComposeFormFields {
	to: string;
	cc: string;
	bcc: string;
	showCcBcc: boolean;
	subject: string;
	body: string;
}

const EMPTY_FIELDS: ComposeFormFields = {
	to: "",
	cc: "",
	bcc: "",
	showCcBcc: false,
	subject: "",
	body: "",
};

function getPrefixedSubject(subject: string, prefix: "Re" | "Enc") {
	const already = prefix === "Re" ? /^(re|res):\s/i : /^(enc|fwd?|fw):\s/i;
	return already.test(subject) ? subject : `${prefix}: ${subject}`;
}

/** Limite total de anexos (o Email Service aceita até 25 MiB já codificado em base64). */
export const MAX_ATTACHMENTS_BYTES = 18 * 1024 * 1024;

export interface ComposeAttachment {
	id: string;
	filename: string;
	type: string;
	size: number;
	/** Conteúdo em base64 (sem o prefixo data:) */
	content: string;
}

function readFileAsBase64(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const result = String(reader.result || "");
			resolve(result.slice(result.indexOf(",") + 1));
		};
		reader.onerror = () => reject(reader.error ?? new Error("Falha ao ler o arquivo."));
		reader.readAsDataURL(file);
	});
}

/** Envolve o HTML do editor visual com uma tipografia agradável para o destinatário. */
function wrapRichHtml(html: string): string {
	return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#1f2937;">${html}</div>`;
}

function buildForwardBody(
	original: NonNullable<ReturnType<typeof useUIStore.getState>["composeOptions"]["originalEmail"]>,
	sigBlock: string,
) {
	const safeSender = escapeHtml(original.sender);
	const safeSubject = escapeHtml(original.subject);
	const safeBody = escapeHtml(stripHtml(original.body || "")).replace(/\n/g, "<br>");

	return `<p><br></p>${sigBlock ? `${sigBlock}<br>` : ""}<blockquote style="border-left: 2px solid #ccc; margin: 0; padding-left: 1em; color: #555;"><strong>---------- Mensagem encaminhada ----------</strong><br><strong>De:</strong> ${safeSender}<br><strong>Data:</strong> ${formatComposeDate(original.date)}<br><strong>Assunto:</strong> ${safeSubject}<br><br>${safeBody}</blockquote>`;
}

function buildReplyAllFields(
	original: NonNullable<ReturnType<typeof useUIStore.getState>["composeOptions"]["originalEmail"]>,
	selfAddress?: string,
) {
	const toRecipients: string[] = [];
	const toSeen = new Set<string>();
	appendUniqueAddress(toRecipients, toSeen, original.sender, selfAddress);

	for (const recipient of splitEmailList(original.recipient)) {
		appendUniqueAddress(toRecipients, toSeen, recipient, selfAddress);
	}

	const ccRecipients: string[] = [];
	const ccSeen = new Set<string>();
	for (const recipient of splitEmailList(original.cc)) {
		const normalized = recipient.toLowerCase();
		if (
			normalized === selfAddress ||
			toSeen.has(normalized) ||
			ccSeen.has(normalized)
		) {
			continue;
		}
		ccSeen.add(normalized);
		ccRecipients.push(recipient);
	}

	return {
		to: toRecipients.join(", "),
		cc: ccRecipients.join(", "),
		showCcBcc: ccRecipients.length > 0,
	};
}

function buildInitialComposeFields(
	composeOptions: ReturnType<typeof useUIStore.getState>["composeOptions"],
	mailboxEmail: string | undefined,
	sigBlock: string,
): ComposeFormFields {
	const { draftEmail: draft, originalEmail: original, mode } = composeOptions;

	if (draft) {
		return {
			to: draft.recipient || "",
			cc: draft.cc || "",
			bcc: draft.bcc || "",
			showCcBcc: Boolean(draft.cc || draft.bcc),
			subject: draft.subject || "",
			body: draft.body || "",
		};
	}

	if (!original) {
		return {
			...EMPTY_FIELDS,
			body: sigBlock ? `<p><br></p>${sigBlock}` : "",
		};
	}

	if (mode === "reply") {
		return {
			...EMPTY_FIELDS,
			to: original.sender,
			subject: getPrefixedSubject(original.subject, "Re"),
			body: `<p><br></p>${sigBlock ? `${sigBlock}<br>` : ""}${buildQuotedReplyBlock(original.date, original.sender, original.body || "")}`,
		};
	}

	if (mode === "reply-all") {
		const recipients = buildReplyAllFields(original, mailboxEmail?.toLowerCase());
		return {
			...EMPTY_FIELDS,
			...recipients,
			subject: getPrefixedSubject(original.subject, "Re"),
			body: `<p><br></p>${sigBlock ? `${sigBlock}<br>` : ""}${buildQuotedReplyBlock(original.date, original.sender, original.body || "")}`,
		};
	}

	if (mode === "forward") {
		return {
			...EMPTY_FIELDS,
			subject: getPrefixedSubject(original.subject, "Enc"),
			body: buildForwardBody(original, sigBlock),
		};
	}

	return {
		...EMPTY_FIELDS,
		body: sigBlock ? `<p><br></p>${sigBlock}` : "",
	};
}

export function useComposeForm(mailboxId?: string, _folder?: string) {
	const toastManager = useKumoToastManager();
	const { composeOptions, closePanel, closeCompose } = useUIStore();
	const { data: currentMailbox } = useMailbox(mailboxId);
	const sendEmailMutation = useSendEmail();
	const saveDraftMutation = useSaveDraft();
	const replyMutation = useReplyToEmail();
	const forwardMutation = useForwardEmail();
	const deleteEmailMutation = useDeleteEmail();

	const [to, setTo] = useState("");
	const [cc, setCc] = useState("");
	const [bcc, setBcc] = useState("");
	const [showCcBcc, setShowCcBcc] = useState(false);
	const [subject, setSubject] = useState("");
	const [body, setBody] = useState("");
	const [format, setFormat] = useState<BodyFormat>("rich");
	const [attachments, setAttachments] = useState<ComposeAttachment[]>([]);
	const [trackOpens, setTrackOpens] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [isSavingDraft, setIsSavingDraft] = useState(false);
	const [isSending, setIsSending] = useState(false);
	const lastInitializedOptionsRef = useRef<typeof composeOptions | null>(null);
	const isDraftEdit = !!composeOptions.draftEmail;

	const formTitle = useMemo(() => {
		if (isDraftEdit) return "Editar rascunho";
		switch (composeOptions.mode) {
			case "reply": return "Responder";
			case "reply-all": return "Responder a todos";
			case "forward": return "Encaminhar";
			default: return "Nova mensagem";
		}
	}, [composeOptions.mode, isDraftEdit]);

	const sigBlock = useMemo(() => getSignatureBlock(currentMailbox?.settings), [currentMailbox]);
	const trackingDefault = resolveTrackingSettings(currentMailbox?.settings?.tracking).opens;

	useEffect(() => {
		if (lastInitializedOptionsRef.current === composeOptions) return;
		lastInitializedOptionsRef.current = composeOptions;

		const initialFields = buildInitialComposeFields(
			composeOptions,
			currentMailbox?.email,
			sigBlock,
		);
		setError(null);
		setTo(initialFields.to);
		setCc(initialFields.cc);
		setBcc(initialFields.bcc);
		setShowCcBcc(initialFields.showCcBcc);
		setSubject(initialFields.subject);
		setBody(initialFields.body);
		setFormat(composeOptions.draftEmail && isComplexHtml(initialFields.body) ? "html" : "rich");
		setAttachments([]);
		setTrackOpens(trackingDefault);
	}, [composeOptions, currentMailbox?.email, sigBlock, trackingDefault]);

	const totalAttachmentBytes = attachments.reduce((sum, a) => sum + a.size, 0);

	const addFiles = useCallback(async (files: FileList | File[]) => {
		const list = Array.from(files);
		if (list.length === 0) return;
		let total = attachments.reduce((sum, a) => sum + a.size, 0);
		const accepted: ComposeAttachment[] = [];
		for (const file of list) {
			if (total + file.size > MAX_ATTACHMENTS_BYTES) {
				toastManager.add({
					title: `"${file.name}" não foi anexado`,
					description: `O limite total de anexos é ${formatBytes(MAX_ATTACHMENTS_BYTES)}.`,
					variant: "error",
				});
				continue;
			}
			try {
				const content = await readFileAsBase64(file);
				accepted.push({
					id: crypto.randomUUID(),
					filename: file.name,
					type: file.type || "application/octet-stream",
					size: file.size,
					content,
				});
				total += file.size;
			} catch {
				toastManager.add({ title: `Não foi possível ler "${file.name}"`, variant: "error" });
			}
		}
		if (accepted.length) setAttachments((prev) => [...prev, ...accepted]);
	}, [attachments, toastManager]);

	const removeAttachment = (id: string) => setAttachments((prev) => prev.filter((a) => a.id !== id));

	const handleSaveDraft = async () => {
		if (!mailboxId || isSending) return;
		setIsSavingDraft(true);
		setError(null);
		try {
			await saveDraftMutation.mutateAsync({ mailboxId, draft: {
				to,
				cc: cc || undefined,
				bcc: bcc || undefined,
				subject,
				body,
				in_reply_to: composeOptions.originalEmail?.id || composeOptions.draftEmail?.in_reply_to || undefined,
				thread_id: composeOptions.originalEmail?.thread_id || composeOptions.draftEmail?.thread_id || undefined,
				draft_id: composeOptions.draftEmail?.id || undefined,
			} });
			toastManager.add({
				title: "Rascunho salvo",
				description: attachments.length ? "Atenção: anexos não são salvos em rascunhos." : undefined,
			});
		} catch (err: unknown) {
			const message = (err instanceof Error ? err.message : null) || "Não foi possível salvar o rascunho.";
			setError(message);
			toastManager.add({ title: message, variant: "error" });
		} finally {
			setIsSavingDraft(false);
		}
	};

	const handleSend = async (e: FormEvent | null, onClose: () => void) => {
		e?.preventDefault();
		if (isSending) return;
		setError(null);
		if (!currentMailbox || !mailboxId) { setError("Nenhuma caixa selecionada."); return; }
		const toRecipients = splitEmailList(to);
		if (toRecipients.length === 0) { setError("Adicione pelo menos um destinatário."); return; }
		const invalid = [...toRecipients, ...splitEmailList(cc), ...splitEmailList(bcc)].find(
			(addr) => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(addr),
		);
		if (invalid) { setError(`Endereço inválido: ${invalid}`); return; }
		if (!body.trim() && attachments.length === 0) { setError("Escreva a mensagem ou adicione um anexo."); return; }

		const ccRecipients = splitEmailList(cc);
		const bccRecipients = splitEmailList(bcc);
		const fromName = currentMailbox.settings?.fromName || currentMailbox.name;
		const from = fromName && fromName !== currentMailbox.email ? { email: currentMailbox.email, name: fromName } : currentMailbox.email;
		let html = body.trim() ? (format === "rich" ? wrapRichHtml(body) : body) : "";
		// Imagens coladas (data:) viram anexos embutidos referenciados por cid:, que os clientes de e-mail exibem.
		const inline: { content: string; filename: string; type: string; disposition: "inline"; contentId: string }[] = [];
		html = html.replace(/(<img\b[^>]*?\ssrc=")data:(image\/[\w+.-]+);base64,([^"]+)"/gi, (_m, pre, type, content) => {
			const n = inline.length + 1;
			const contentId = `img${n}-${Date.now().toString(36)}@inbox`;
			inline.push({ content, filename: `imagem-${n}.${type.split("/")[1].replace("jpeg", "jpg")}`, type, disposition: "inline", contentId });
			return `${pre}cid:${contentId}"`;
		});
		const emailData = {
			to: toEmailListValue(toRecipients),
			cc: toEmailListValue(ccRecipients),
			bcc: toEmailListValue(bccRecipients),
			from,
			subject: subject.trim() || "(sem assunto)",
			html: html || undefined,
			text: (body.trim() ? htmlToPlainText(body) : "") || " ",
			attachments: attachments.length || inline.length
				? [...attachments.map((a) => ({ content: a.content, filename: a.filename, type: a.type, disposition: "attachment" as const })), ...inline]
				: undefined,
			tracking: { opens: trackOpens },
		};
		const draftId = composeOptions.draftEmail?.id;
		const mode = composeOptions.mode;
		const originalId = composeOptions.originalEmail?.id || composeOptions.draftEmail?.in_reply_to;
		setIsSending(true);
		try {
			let result;
			if ((mode === "reply" || mode === "reply-all") && originalId) result = await replyMutation.mutateAsync({ mailboxId, emailId: originalId, email: emailData });
			else if (mode === "forward" && originalId) result = await forwardMutation.mutateAsync({ mailboxId, emailId: originalId, email: emailData });
			else result = await sendEmailMutation.mutateAsync({ mailboxId, email: emailData });
			if (draftId) deleteEmailMutation.mutate({ mailboxId, id: draftId });
			toastManager.add({
				title: "E-mail enviado",
				description: trackOpens
					? result?.tracking
						? "Você será avisado quando ele for aberto."
						: "O rastreamento de abertura não pôde ser ativado (configure a URL pública)."
					: `Aceito para entrega a ${toRecipients.join(", ")}.`,
			});
			onClose();
		} catch (err: unknown) {
			const message = (err instanceof Error ? err.message : null) || "Não foi possível enviar o e-mail.";
			setError(message);
			toastManager.add({ title: "Falha no envio", description: message, variant: "error" });
		} finally {
			setIsSending(false);
		}
	};

	return {
		to, setTo, cc, setCc, bcc, setBcc, showCcBcc, setShowCcBcc, subject, setSubject,
		body, setBody, format, setFormat, attachments, addFiles, removeAttachment, totalAttachmentBytes,
		trackOpens, setTrackOpens, error, setError, isSavingDraft, isSending, formTitle,
		handleSaveDraft, handleSend, closeCompose, closePanel, isDraftEdit,
	};
}
