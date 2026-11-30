// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { motion } from "motion/react";
import EmailAttachmentList from "~/components/EmailAttachmentList";
import { staggerContainer, staggerItem } from "~/lib/motion";
import Avatar from "~/components/ui/Avatar";
import type { Email } from "~/types";
import { getSenderName, MessageBody, MessageDate, MessageTracking, RecipientsLine } from "./MessageParts";

interface SingleMessageViewProps {
	email: Email;
	mailboxId?: string;
	mailboxEmail?: string;
	onPreviewImage: (url: string, filename: string) => void;
}

export default function SingleMessageView({ email, mailboxId, mailboxEmail, onPreviewImage }: SingleMessageViewProps) {
	const isSelf = !!mailboxEmail && email.sender === mailboxEmail.toLowerCase();
	const name = isSelf ? "Você" : getSenderName(email);

	return (
		<motion.div
			variants={staggerContainer(0.06, 0.02)}
			initial="initial"
			animate="animate"
			className="space-y-4 px-4 pb-8 pt-3 md:px-6"
		>
			<motion.div variants={staggerItem} className="flex items-start gap-3">
				<Avatar name={name && !isSelf ? name : email.sender} email={email.sender} size="lg" />
				<div className="min-w-0 flex-1">
					<div className="flex items-baseline justify-between gap-3">
						<div className="min-w-0 truncate text-sm">
							<span className="font-semibold text-kumo-default">{name || email.sender}</span>
							{name && <span className="ml-1.5 text-kumo-subtle">&lt;{email.sender}&gt;</span>}
						</div>
						<MessageDate date={email.date} />
					</div>
					<RecipientsLine email={email} />
				</div>
			</motion.div>

			<motion.div variants={staggerItem} className="empty:hidden">
				<MessageTracking email={email} mailboxId={mailboxId} />
			</motion.div>
			<motion.div variants={staggerItem}>
				<MessageBody email={email} mailboxId={mailboxId} />
			</motion.div>

			<motion.div variants={staggerItem} className="empty:hidden">
				<EmailAttachmentList
					mailboxId={mailboxId}
					emailId={email.id}
					attachments={email.attachments}
					onPreviewImage={onPreviewImage}
					showHeading
				/>
			</motion.div>
		</motion.div>
	);
}
