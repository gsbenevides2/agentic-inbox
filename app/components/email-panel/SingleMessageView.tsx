// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import EmailAttachmentList from "~/components/EmailAttachmentList";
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
		<div className="space-y-4 px-4 pb-8 pt-3 md:px-6">
			<div className="flex items-start gap-3">
				<Avatar name={name && !isSelf ? name : email.sender} size="lg" />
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
			</div>

			<MessageTracking email={email} mailboxId={mailboxId} />
			<MessageBody email={email} mailboxId={mailboxId} />

			<EmailAttachmentList
				mailboxId={mailboxId}
				emailId={email.id}
				attachments={email.attachments}
				onPreviewImage={onPreviewImage}
				showHeading
			/>
		</div>
	);
}
