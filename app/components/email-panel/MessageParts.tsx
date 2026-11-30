import { Folders } from "shared/folders";
import { formatDetailDate } from "~/lib/utils";
import EmailIframe from "~/components/EmailIframe";
import { TrackingPanel } from "~/components/tracking/Tracking";
import { useEmailTheme } from "~/hooks/useEmailTheme";
import { rewriteInlineImages } from "~/lib/utils";
import type { Email } from "~/types";

/** Lê o nome de exibição do remetente a partir dos cabeçalhos brutos. */
export function getSenderName(email: Email): string | null {
	if (!email.raw_headers) return null;
	try {
		const parsed = JSON.parse(email.raw_headers);
		let from: string | undefined;
		if (Array.isArray(parsed)) {
			from = parsed.find((h) => String(h.key || h.name || "").toLowerCase() === "from")?.value;
		} else if (parsed && typeof parsed === "object") {
			from = parsed.from ?? parsed.From;
		}
		if (!from) return null;
		const m = String(from).match(/^\s*"?([^"<]+?)"?\s*<[^>]+>/);
		return m ? m[1].trim() : null;
	} catch {
		return null;
	}
}

export function isSentMessage(email: Email, mailboxEmail?: string) {
	return email.folder_id === Folders.SENT || (!!mailboxEmail && email.sender === mailboxEmail.toLowerCase());
}

export function RecipientsLine({ email }: { email: Email }) {
	return (
		<div className="truncate text-xs text-kumo-subtle">
			para {email.recipient || "—"}
			{email.cc ? <> · cc {email.cc}</> : null}
			{email.bcc ? <> · cco {email.bcc}</> : null}
		</div>
	);
}

export function MessageDate({ date }: { date: string }) {
	return <span className="shrink-0 text-xs tabular-nums text-kumo-subtle">{formatDetailDate(date)}</span>;
}

/** Corpo da mensagem em um cartão, respeitando a preferência de tema. */
export function MessageBody({ email, mailboxId }: { email: Email; mailboxId?: string }) {
	const { theme } = useEmailTheme();
	return (
		<div className="overflow-hidden rounded-xl ring-1 ring-kumo-line">
			<div className="px-4 py-4 md:px-5" style={{ background: theme === "dark" ? "#121212" : "#ffffff" }}>
				<EmailIframe
					body={rewriteInlineImages(email.body || "", mailboxId || "", email.id, email.attachments)}
					autoSize
					theme={theme}
				/>
			</div>
		</div>
	);
}

/** Status de entrega/abertura, apenas para mensagens enviadas por este app. */
export function MessageTracking({ email, mailboxId }: { email: Email; mailboxId?: string }) {
	if (email.folder_id !== Folders.SENT) return null;
	return <TrackingPanel mailboxId={mailboxId} emailId={email.id} />;
}
