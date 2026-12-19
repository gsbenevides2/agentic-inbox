// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import type {
	DeliveryStatus,
	MailboxNotificationSettings,
	MailboxTrackingSettings,
} from "shared/settings";

export type {
	AppSettings,
	DeliveryStatus,
	EmailTracking,
	TrackingOpenEvent,
} from "shared/settings";

export interface SignatureSettings {
	enabled: boolean;
	text: string;
	html?: string;
}

export interface MailboxSettings {
	fromName?: string;
	forwarding?: { enabled: boolean; email: string };
	signature?: SignatureSettings;
	autoReply?: { enabled: boolean; subject: string; message: string };
	notifications?: Partial<MailboxNotificationSettings>;
	tracking?: Partial<MailboxTrackingSettings>;
}

export interface Mailbox {
	id: string;
	email: string;
	name: string;
	/** Caixa protegida por senha. */
	locked?: boolean;
	/** Só no detalhe da caixa: false se ainda falta digitar a senha (sem `settings`). */
	unlocked?: boolean;
	settings?: MailboxSettings;
}

export interface Email {
	id: string;
	thread_id?: string | null;
	folder_id?: string | null;
	subject: string;
	sender: string;
	recipient: string;
	cc?: string;
	bcc?: string;
	date: string;
	read: boolean;
	starred: boolean;
	body?: string | null;
	in_reply_to?: string | null;
	email_references?: string | null;
	message_id?: string | null;
	raw_headers?: string | null;
	attachments?: Attachment[];
	snippet?: string | null;
	// Thread aggregate fields (only present in threaded list view)
	thread_count?: number;
	thread_unread_count?: number;
	participants?: string;
	needs_reply?: boolean;
	has_draft?: boolean;
	// Rastreamento (somente na lista de "Enviados")
	delivery_status?: DeliveryStatus | null;
	track_opens?: boolean;
	open_count?: number;
	folder_name?: string;
}

export interface Attachment {
	id: string;
	filename: string;
	mimetype: string;
	size: number;
	content_id?: string;
	disposition?: string;
}

export interface Folder {
	id: string;
	name: string;
	unreadCount: number;
}
