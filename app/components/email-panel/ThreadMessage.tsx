// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Tooltip } from "@cloudflare/kumo";
import { CaretDownIcon, CodeIcon, PaperclipIcon, PaperPlaneTiltIcon, PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import EmailAttachmentList from "~/components/EmailAttachmentList";
import Avatar from "~/components/ui/Avatar";
import { collapseVariants, EASE_OUT } from "~/lib/motion";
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
	const avatarName = isSelf ? (mailboxEmail ?? email.sender) : senderName || email.sender;

	return (
		<div
			className={`overflow-hidden rounded-xl ring-1 transition-[box-shadow,background-color] duration-200 ${
				isDraft ? "bg-kumo-warning/[0.04] ring-kumo-warning/30" : "bg-kumo-base ring-kumo-line"
			} ${isExpanded ? "shadow-lg shadow-black/20" : "hover:ring-kumo-interact"}`}
		>
			{/* Cabeçalho: clicar recolhe/expande */}
			<div className="flex items-start gap-3 px-4 py-3">
				<button type="button" onClick={onToggleExpand} className="flex min-w-0 flex-1 items-start gap-3 text-left">
					<Avatar name={avatarName} email={email.sender} size={isExpanded ? "md" : "sm"} muted={isDraft} className="transition-all duration-200" />
					<div className="min-w-0 flex-1">
						<div className="flex items-baseline gap-2">
							<span className={`truncate text-[13.5px] font-semibold ${isDraft ? "text-kumo-warning" : "text-kumo-default"}`}>{label}</span>
							{isExpanded && !isDraft && !isSelf && senderName && (
								<span className="truncate text-xs text-kumo-subtle">&lt;{email.sender}&gt;</span>
							)}
							{!isExpanded && hasFiles && <PaperclipIcon size={13} className="shrink-0 self-center text-kumo-subtle" />}
						</div>
						{/* Linha secundária troca entre trecho (fechado) e destinatários (aberto) */}
						<AnimatePresence mode="wait" initial={false}>
							<motion.div
								key={isExpanded ? "recipients" : "snippet"}
								initial={{ opacity: 0, y: 3 }}
								animate={{ opacity: 1, y: 0 }}
								exit={{ opacity: 0, y: -3 }}
								transition={{ duration: 0.12, ease: EASE_OUT }}
							>
								{isExpanded ? (
									<RecipientsLine email={email} />
								) : (
									<p className="mt-0.5 truncate text-xs text-kumo-subtle">{getSnippetText(email.body, 120)}</p>
								)}
							</motion.div>
						</AnimatePresence>
					</div>
				</button>
				<div className="flex shrink-0 items-center gap-1">
					<MessageDate date={email.date} />
					{isExpanded && onViewSource && (
						<Tooltip content="Ver cabeçalhos" side="bottom" asChild>
							<Button variant="ghost" shape="square" size="sm" icon={<CodeIcon size={14} />} onClick={onViewSource} aria-label="Ver cabeçalhos" />
						</Tooltip>
					)}
					<button
						type="button"
						onClick={onToggleExpand}
						aria-label={isExpanded ? "Recolher mensagem" : "Expandir mensagem"}
						className="rounded p-1 text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
					>
						<motion.span animate={{ rotate: isExpanded ? 180 : 0 }} transition={{ duration: 0.22, ease: EASE_OUT }} className="inline-flex">
							<CaretDownIcon size={13} />
						</motion.span>
					</button>
				</div>
			</div>

			<AnimatePresence initial={false}>
				{isExpanded && (
					<motion.div key="body" variants={collapseVariants} initial="initial" animate="animate" exit="exit" className="overflow-hidden">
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
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
