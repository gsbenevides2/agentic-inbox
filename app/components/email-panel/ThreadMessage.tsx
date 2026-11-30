// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Tooltip } from "@cloudflare/kumo";
import { CodeIcon, PaperclipIcon, PaperPlaneTiltIcon, PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import EmailAttachmentList from "~/components/EmailAttachmentList";
import Avatar from "~/components/ui/Avatar";
import { getNonInlineAttachments, getSnippetText } from "~/lib/utils";
import type { Email } from "~/types";
import { getSenderName, MessageBody, MessageDate, MessageTracking, RecipientsLine } from "./MessageParts";

interface ThreadMessageProps {
	email: Email;
	mailboxId?: string;
	mailboxEmail?: string;
	isLast: boolean;
	isDraft?: boolean;
	isSending?: boolean;
	isExpanded: boolean;
	onToggleExpand: () => void;
	onSendDraft?: () => void;
	onEditDraft?: () => void;
	onDeleteDraft?: () => void;
	onViewSource?: () => void;
	onPreviewImage?: (url: string, filename: string) => void;
}

export default function ThreadMessage({
	email,
	mailboxId,
	mailboxEmail,
	isDraft,
	isSending,
	isExpanded,
	onToggleExpand,
	onSendDraft,
	onEditDraft,
	onDeleteDraft,
	onViewSource,
	onPreviewImage,
}: ThreadMessageProps) {
	const isSelf = !!mailboxEmail && email.sender === mailboxEmail.toLowerCase();
	const senderName = getSenderName(email);
	const label = isDraft ? "Rascunho" : isSelf ? "Você" : senderName || email.sender;
	const hasFiles = getNonInlineAttachments(email.attachments).length > 0;

	const cardClass = `overflow-hidden rounded-xl ring-1 transition-colors ${
		isDraft ? "bg-kumo-warning/[0.04] ring-kumo-warning/30" : "bg-kumo-base ring-kumo-line"
	}`;

	if (!isExpanded) {
		return (
			<div className={cardClass}>
				<button type="button" onClick={onToggleExpand} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-kumo-tint">
					<Avatar name={isSelf ? (mailboxEmail ?? email.sender) : senderName || email.sender} size="sm" muted={isDraft} />
					<div className="min-w-0 flex-1">
						<div className="flex items-center gap-2">
							<span className={`truncate text-[13px] font-medium ${isDraft ? "text-kumo-warning" : "text-kumo-default"}`}>{label}</span>
							{hasFiles && <PaperclipIcon size={13} className="shrink-0 text-kumo-subtle" />}
							<span className="ml-auto">
								<MessageDate date={email.date} />
							</span>
						</div>
						<p className="mt-0.5 truncate text-xs text-kumo-subtle">{getSnippetText(email.body, 120)}</p>
					</div>
				</button>
			</div>
		);
	}

	return (
		<div className={cardClass}>
			<div className="flex items-start gap-3 px-4 pb-3 pt-3.5">
				<button type="button" onClick={onToggleExpand} aria-label="Recolher mensagem" className="shrink-0 rounded-full">
					<Avatar name={isSelf ? (mailboxEmail ?? email.sender) : senderName || email.sender} size="md" muted={isDraft} />
				</button>
				<button type="button" onClick={onToggleExpand} className="min-w-0 flex-1 text-left">
					<div className="flex items-baseline gap-2">
						<span className={`truncate text-sm font-semibold ${isDraft ? "text-kumo-warning" : "text-kumo-default"}`}>{label}</span>
						{!isDraft && !isSelf && senderName && <span className="truncate text-xs text-kumo-subtle">&lt;{email.sender}&gt;</span>}
					</div>
					<RecipientsLine email={email} />
				</button>
				<div className="flex shrink-0 items-center gap-1.5">
					<MessageDate date={email.date} />
					{onViewSource && (
						<Tooltip content="Ver cabeçalhos" side="bottom" asChild>
							<Button variant="ghost" shape="square" size="sm" icon={<CodeIcon size={14} />} onClick={onViewSource} aria-label="Ver cabeçalhos" />
						</Tooltip>
					)}
				</div>
			</div>

			<div className="space-y-3 px-4 pb-4">
				{!isDraft && <MessageTracking email={email} mailboxId={mailboxId} />}
				<MessageBody email={email} mailboxId={mailboxId} />

				{isDraft && (onSendDraft || onEditDraft || onDeleteDraft) && (
					<div className="flex flex-wrap gap-2">
						{onSendDraft && (
							<Button variant="primary" size="sm" icon={<PaperPlaneTiltIcon size={14} weight="fill" />} onClick={onSendDraft} loading={isSending} disabled={isSending}>
								{isSending ? "Enviando…" : "Enviar"}
							</Button>
						)}
						{onEditDraft && (
							<Button variant="secondary" size="sm" icon={<PencilSimpleIcon size={14} />} onClick={onEditDraft} disabled={isSending}>
								Editar
							</Button>
						)}
						{onDeleteDraft && (
							<Button variant="ghost" size="sm" icon={<TrashIcon size={14} />} onClick={onDeleteDraft} disabled={isSending}>
								Descartar
							</Button>
						)}
					</div>
				)}

				<EmailAttachmentList mailboxId={mailboxId} emailId={email.id} attachments={email.attachments} onPreviewImage={onPreviewImage} />
			</div>
		</div>
	);
}
