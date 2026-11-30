// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, useKumoToastManager } from "@cloudflare/kumo";
import { TrashIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { staggerContainer, staggerItem } from "~/lib/motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router";
import { Folders } from "shared/folders";
import { resolveTrackingSettings } from "shared/settings";
import EmailPanelDialogs from "~/components/email-panel/EmailPanelDialogs";
import EmailPanelHeader from "~/components/email-panel/EmailPanelHeader";
import EmailPanelToolbar from "~/components/email-panel/EmailPanelToolbar";
import SingleMessageView from "~/components/email-panel/SingleMessageView";
import ThreadMessage from "~/components/email-panel/ThreadMessage";
import Modal from "~/components/ui/Modal";
import { splitEmailList, toEmailListValue } from "~/lib/utils";
import api from "~/services/api";
import { useDeleteEmail, useEmail, useMoveEmail, useReplyToEmail, useSendEmail, useThreadReplies, useUpdateEmail } from "~/queries/emails";
import { useFolders } from "~/queries/folders";
import { useMailbox } from "~/queries/mailboxes";
import { useUIStore } from "~/hooks/useUIStore";
import type { Email, Folder, Mailbox } from "~/types";

function EmailPanelSkeleton() {
	return (
		<div className="space-y-5 p-6">
			<div className="h-6 w-2/3 rounded shimmer" />
			<div className="flex items-center gap-3">
				<div className="h-11 w-11 rounded-full shimmer" />
				<div className="flex-1 space-y-2">
					<div className="h-3 w-48 rounded shimmer" />
					<div className="h-2.5 w-28 rounded shimmer" />
				</div>
			</div>
			<div className="space-y-2.5 rounded-xl bg-kumo-recessed/60 p-5">
				<div className="h-2.5 w-full rounded shimmer" />
				<div className="h-2.5 w-5/6 rounded shimmer" />
				<div className="h-2.5 w-4/6 rounded shimmer" />
				<div className="h-2.5 w-3/4 rounded shimmer" />
			</div>
		</div>
	);
}

type PendingConfirm =
	| { kind: "delete-forever" }
	| { kind: "discard-draft"; draft: Email };

export default function EmailPanel({ emailId }: { emailId: string }) {
	const { mailboxId, folder } = useParams<{ mailboxId: string; folder: string }>();
	const { data: email } = useEmail(mailboxId, emailId) as { data?: Email };
	const { data: threadRepliesRaw } = useThreadReplies(mailboxId, email?.thread_id) as {
		data?: Email[];
	};
	const updateEmail = useUpdateEmail();
	const deleteEmailMut = useDeleteEmail();
	const moveEmailMut = useMoveEmail();
	const sendEmailMut = useSendEmail();
	const replyMut = useReplyToEmail();
	const { data: folders = [] } = useFolders(mailboxId) as { data?: Folder[] };
	const { data: currentMailbox } = useMailbox(mailboxId) as {
		data?: Mailbox;
	};
	const { closePanel, startCompose } = useUIStore();
	const toastManager = useKumoToastManager();
	const [isSending, setIsSending] = useState(false);
	const [sourceViewEmail, setSourceViewEmail] = useState<Email | null>(null);
	const [expandedMessages, setExpandedMessages] = useState<Set<string>>(new Set());
	const [previewImage, setPreviewImage] = useState<{ url: string; filename: string } | null>(null);
	const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
	const isDraftFolder = folder === Folders.DRAFT;
	const isTrash = folder === Folders.TRASH;

	const threadReplies = useMemo(() => {
		if (!threadRepliesRaw || !email) return [];
		return threadRepliesRaw.filter((e) => e.id !== email.id);
	}, [threadRepliesRaw, email]);

	const allMessages = useMemo(() => {
		if (!email) return [];
		return [email, ...threadReplies].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
	}, [email, threadReplies]);

	// Reset expanded state only when the selected email changes, not on every refetch.
	// Using allMessages as a dependency would reset user expand/collapse state on background refetches.
	const currentEmailId = email?.id;
	// A conversa costuma chegar depois do e-mail; inicializa uma vez por e-mail,
	// assim que houver mais de uma mensagem, expandindo a mais recente.
	const expandedInitFor = useRef<string | null>(null);
	useEffect(() => {
		if (!currentEmailId || allMessages.length < 2 || expandedInitFor.current === currentEmailId) return;
		expandedInitFor.current = currentEmailId;
		setExpandedMessages(new Set([allMessages[0].id]));
	}, [currentEmailId, allMessages]);

	const toggleExpand = (msgId: string) => { setExpandedMessages((prev) => { const next = new Set(prev); if (next.has(msgId)) next.delete(msgId); else next.add(msgId); return next; }); };

	const draftMessageIds = useMemo(() => {
		const ids = new Set<string>();
		for (const msg of allMessages) { if (msg.folder_id === Folders.DRAFT) ids.add(msg.id); else if (isDraftFolder && msg.id === emailId) ids.add(msg.id); }
		return ids;
	}, [allMessages, isDraftFolder, emailId]);

	const lastReceivedMessage = useMemo(() => {
		const ce = currentMailbox?.email;
		const received = allMessages.filter((msg) => !draftMessageIds.has(msg.id) && msg.sender !== ce);
		if (received.length > 0) return received[0];
		const nonDrafts = allMessages.filter((msg) => !draftMessageIds.has(msg.id));
		return nonDrafts.length > 0 ? nonDrafts[0] : email;
	}, [allMessages, draftMessageIds, currentMailbox?.email, email]);

	const moveToFolders = useMemo(() => { const cur = folder || email?.folder_id; return folders.filter((f) => f.id !== cur); }, [folders, folder, email?.folder_id]);

	if (!email) return <EmailPanelSkeleton />;

	const toggleStar = () => { if (mailboxId) updateEmail.mutate({ mailboxId, id: email.id, data: { starred: !email.starred } }); };
	const handleMove = (folderId: string) => {
		if (!mailboxId) return;
		moveEmailMut.mutate({ mailboxId, id: email.id, folderId });
		closePanel();
		toastManager.add({ title: folderId === Folders.TRASH ? "Movido para a lixeira" : folderId === Folders.ARCHIVE ? "Arquivado" : "E-mail movido" });
	};
	const handleDelete = () => {
		if (!mailboxId) return;
		if (isDraftFolder) setConfirm({ kind: "discard-draft", draft: email });
		else if (isTrash) setConfirm({ kind: "delete-forever" });
		else handleMove(Folders.TRASH);
	};
	const runConfirm = () => {
		if (!mailboxId || !confirm) return;
		if (confirm.kind === "delete-forever") {
			deleteEmailMut.mutate({ mailboxId, id: email.id });
			toastManager.add({ title: "E-mail excluído definitivamente" });
			closePanel();
		} else {
			deleteEmailMut.mutate({ mailboxId, id: confirm.draft.id });
			toastManager.add({ title: "Rascunho descartado" });
			if (confirm.draft.id === emailId) closePanel();
		}
		setConfirm(null);
	};

	const handleEditDraft = (draftMsg?: Email) => {
		const target = draftMsg || email;
		if (target.in_reply_to) { startCompose({ mode: "reply", originalEmail: allMessages.find((msg) => msg.id === target.in_reply_to), draftEmail: target }); }
		else { startCompose({ mode: "new", originalEmail: undefined, draftEmail: target }); }
	};

	const handleDeleteDraft = (draftMsg?: Email) => {
		setConfirm({ kind: "discard-draft", draft: draftMsg || email });
	};

	const handleSendDraft = async (draftMsg?: Email) => {
		let target = draftMsg || email;
		if (!mailboxId || !currentMailbox) return;
		setIsSending(true);
		try {
			if (!target.recipient || !target.subject) { try { const fresh = await api.getEmail(mailboxId, target.id) as Email; if (fresh) target = fresh; } catch {} }
			if (!target.recipient) { toastManager.add({ title: "Não é possível enviar: o rascunho não tem destinatário.", variant: "error" }); return; }
			const toRecipients = splitEmailList(target.recipient);
			if (toRecipients.length === 0) { toastManager.add({ title: "Não é possível enviar: o rascunho não tem um destinatário válido.", variant: "error" }); return; }
			const fromName = currentMailbox.settings?.fromName || currentMailbox.name;
			const from = fromName && fromName !== currentMailbox.email ? { email: currentMailbox.email, name: fromName } : currentMailbox.email;
			const originalEmail = target.in_reply_to ? allMessages.find((msg) => msg.id === target.in_reply_to) : undefined;
			const emailData = {
				to: toEmailListValue(toRecipients),
				cc: toEmailListValue(splitEmailList(target.cc)),
				bcc: toEmailListValue(splitEmailList(target.bcc)),
				from,
				subject: target.subject || "(sem assunto)",
				html: target.body || "",
				text: (target.body ? target.body.replace(/<[^>]*>/g, "").trim() : "") || " ",
				tracking: { opens: resolveTrackingSettings(currentMailbox.settings?.tracking).opens },
			};
			if (originalEmail) await replyMut.mutateAsync({ mailboxId, emailId: originalEmail.id, email: emailData }); else await sendEmailMut.mutateAsync({ mailboxId, email: emailData });
			await deleteEmailMut.mutateAsync({ mailboxId, id: target.id });
			toastManager.add({ title: "E-mail enviado" });
			if (isDraftFolder) closePanel();
		} catch (err) {
			const message = (err instanceof Error ? err.message : null) || "Não foi possível enviar o e-mail.";
			toastManager.add({ title: "Falha no envio", description: message, variant: "error" });
		} finally { setIsSending(false); }
	};

	const hasThread = allMessages.length > 1;

	return (
		<div className="flex h-full flex-col">
			<EmailPanelToolbar
				email={email}
				isDraftFolder={isDraftFolder}
				isTrash={isTrash}
				isSending={isSending}
				moveToFolders={moveToFolders}
				onBack={closePanel}
				onSendDraft={() => handleSendDraft()}
				onEditDraft={() => handleEditDraft()}
				onReply={() => startCompose({ mode: "reply", originalEmail: lastReceivedMessage })}
				onReplyAll={() => startCompose({ mode: "reply-all", originalEmail: lastReceivedMessage })}
				onForward={() => startCompose({ mode: "forward", originalEmail: email })}
				onToggleStar={toggleStar}
				onToggleRead={() => {
					if (mailboxId) updateEmail.mutate({ mailboxId, id: email.id, data: { read: !email.read } });
				}}
				onMove={handleMove}
				onViewSource={() => setSourceViewEmail(email)}
				onDelete={handleDelete}
			/>

			<div className="flex-1 overflow-y-auto">
				<EmailPanelHeader subject={email.subject} messageCount={allMessages.length} showThreadCount={hasThread} />
				{hasThread ? (
					<motion.div
						variants={staggerContainer(0.04, 0.05)}
						initial="initial"
						animate="animate"
						className="space-y-2.5 px-4 pb-8 pt-3 md:px-6"
					>
						{allMessages.map((msg, idx) => {
							const isDraft = draftMessageIds.has(msg.id);
							return (
								<motion.div key={msg.id} variants={staggerItem}>
								<ThreadMessage
									email={msg}
									mailboxId={mailboxId}
									mailboxEmail={currentMailbox?.email}
									isLast={idx === allMessages.length - 1}
									isDraft={isDraft}
									isSending={isDraft ? isSending : false}
									isExpanded={expandedMessages.has(msg.id)}
									onToggleExpand={() => toggleExpand(msg.id)}
									onSendDraft={isDraft ? () => handleSendDraft(msg) : undefined}
									onEditDraft={isDraft ? () => handleEditDraft(msg) : undefined}
									onDeleteDraft={isDraft ? () => handleDeleteDraft(msg) : undefined}
									onViewSource={() => setSourceViewEmail(msg)}
									onPreviewImage={(url, filename) => setPreviewImage({ url, filename })}
								/>
								</motion.div>
							);
						})}
					</motion.div>
				) : (
					<SingleMessageView
						email={email}
						mailboxId={mailboxId}
						mailboxEmail={currentMailbox?.email}
						onPreviewImage={(url, filename) => setPreviewImage({ url, filename })}
					/>
				)}
			</div>

			<EmailPanelDialogs
				sourceViewEmail={sourceViewEmail}
				previewImage={previewImage}
				onCloseSource={() => setSourceViewEmail(null)}
				onClosePreview={() => setPreviewImage(null)}
			/>

			<Modal
				open={confirm !== null}
				onOpenChange={(open) => !open && setConfirm(null)}
				tone="danger"
				icon={<TrashIcon size={20} weight="duotone" />}
				title={confirm?.kind === "discard-draft" ? "Descartar rascunho?" : "Excluir definitivamente?"}
				description={
					confirm?.kind === "discard-draft"
						? "O rascunho será apagado e não poderá ser recuperado."
						: "Este e-mail e seus anexos serão apagados para sempre."
				}
				footer={
					<>
						<Button variant="secondary" onClick={() => setConfirm(null)}>
							Cancelar
						</Button>
						<Button variant="destructive" onClick={runConfirm}>
							{confirm?.kind === "discard-draft" ? "Descartar" : "Excluir"}
						</Button>
					</>
				}
			/>
		</div>
	);
}
