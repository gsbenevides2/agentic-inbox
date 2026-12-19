// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { DurableObject } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/durable-sqlite";
import { eq, and, or, asc, desc, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import * as schema from "../db/schema";
import { Folders } from "../../shared/folders";
import type { Env } from "../types";
import { applyMigrations, mailboxMigrations } from "./migrations";
import type { EmailTracking } from "../../shared/settings";

/**
 * SQL expression to normalize email subjects by stripping common
 * reply/forward prefixes (Re:, Fwd:, FW:, AW:, WG:, Réf:, SV:, Enc:, Res:).
 * Used for conversation grouping. Hardcoded to the `subject` column.
 */
const NORMALIZED_SUBJECT_SQL = `LOWER(TRIM(
	REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
		LOWER(subject),
		'aw: ', ''), 'wg: ', ''), 'réf: ', ''), 'sv: ', ''),
		're: ', ''), 'fwd: ', ''), 'fw: ', ''), 'enc: ', ''), 'res: ', '')
))`;

const ALLOWED_SORT_COLUMNS = [
	"id",
	"subject",
	"sender",
	"recipient",
	"date",
	"read",
	"starred",
] as const;

type SortColumn = (typeof ALLOWED_SORT_COLUMNS)[number];

/**
 * Map SortColumn string names to Drizzle column references for safe
 * ORDER BY construction (no string interpolation into SQL).
 */
const SORT_COLUMN_MAP = {
	id: schema.emails.id,
	subject: schema.emails.subject,
	sender: schema.emails.sender,
	recipient: schema.emails.recipient,
	date: schema.emails.date,
	read: schema.emails.read,
	starred: schema.emails.starred,
} satisfies Record<SortColumn, typeof schema.emails[keyof typeof schema.emails]>;

interface SearchFilterOptions {
	query: string;
	folder?: string;
	from?: string;
	to?: string;
	subject?: string;
	date_start?: string;
	date_end?: string;
	is_read?: boolean;
	is_starred?: boolean;
	has_attachment?: boolean;
}

interface GetEmailsOptions {
	folder?: string;
	thread_id?: string;
	page?: number;
	limit?: number;
	sortColumn?: SortColumn;
	sortDirection?: "ASC" | "DESC";
}

interface EmailData {
	id: string;
	subject: string;
	sender: string;
	recipient: string;
	cc?: string | null;
	bcc?: string | null;
	date: string;
	body: string;
	read?: boolean;
	starred?: boolean;
	in_reply_to?: string | null;
	email_references?: string | null;
	thread_id?: string | null;
	message_id?: string | null;
	raw_headers?: string | null;
}

interface AttachmentData {
	id: string;
	email_id: string;
	filename: string;
	mimetype: string;
	size: number;
	content_id?: string | null;
	disposition?: string | null;
}

export class MailboxDO extends DurableObject<Env> {
	declare __DURABLE_OBJECT_BRAND: never;
	db: ReturnType<typeof drizzle>;

	constructor(state: DurableObjectState, env: Env) {
		super(state, env);
		this.db = drizzle(this.ctx.storage, { schema });
		applyMigrations(this.ctx.storage.sql, mailboxMigrations, this.ctx.storage);
	}

	// ── Email CRUD (Drizzle) ───────────────────────────────────────

	async getEmails(options: GetEmailsOptions = {}) {
		const {
			folder,
			thread_id,
			page = 1,
			limit: rawLimit = 25,
			sortColumn: rawSortColumn = "date",
			sortDirection = "DESC",
		} = options;

		// Cap pagination limit to prevent unbounded queries
		const limit = Math.min(Math.max(rawLimit, 1), 100);

		const sortColumn: SortColumn = ALLOWED_SORT_COLUMNS.includes(
			rawSortColumn as SortColumn,
		)
			? rawSortColumn
			: "date";

		const offset = (page - 1) * limit;

		const conditions: SQL[] = [];
		if (folder) {
			conditions.push(
				sql`${schema.emails.folder_id} = (SELECT id FROM folders WHERE name = ${folder} OR id = ${folder} LIMIT 1)`,
			);
		}
		if (thread_id) {
			conditions.push(eq(schema.emails.thread_id, thread_id));
		}

		const orderCol = SORT_COLUMN_MAP[sortColumn];
		const orderDir = sortDirection === "ASC" ? asc(orderCol) : desc(orderCol);

		const result = this.db
			.select({
				id: schema.emails.id,
				subject: schema.emails.subject,
				sender: schema.emails.sender,
				recipient: schema.emails.recipient,
				cc: schema.emails.cc,
				bcc: schema.emails.bcc,
				date: schema.emails.date,
				read: schema.emails.read,
				starred: schema.emails.starred,
				in_reply_to: schema.emails.in_reply_to,
				email_references: schema.emails.email_references,
				thread_id: schema.emails.thread_id,
				folder_id: schema.emails.folder_id,
				snippet: sql<string>`SUBSTR(${schema.emails.body}, 1, 300)`,
			})
			.from(schema.emails)
			.where(conditions.length > 0 ? and(...conditions) : undefined)
			.orderBy(orderDir)
			.limit(limit)
			.offset(offset)
			.all();

		return result.map((email) => ({
			...email,
			read: !!email.read,
			starred: !!email.starred,
		}));
	}

	/**
	 * Count total emails matching the given filters (for pagination).
	 */
	async countEmails(options: { folder?: string; thread_id?: string } = {}) {
		const { folder, thread_id } = options;
		const conditions: string[] = [];
		const params: (string | number)[] = [];

		if (folder) {
			conditions.push(
				"folder_id = (SELECT id FROM folders WHERE name = ?1 OR id = ?1 LIMIT 1)",
			);
			params.push(folder);
		}

		if (thread_id) {
			conditions.push(`thread_id = ?${params.length + 1}`);
			params.push(thread_id);
		}

		const where =
			conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
		const row = [
			...this.ctx.storage.sql.exec(
				`SELECT COUNT(*) as total FROM emails ${where}`,
				...params,
			),
		][0] as { total: number } | undefined;

		return row?.total ?? 0;
	}

	// ── Threaded queries (raw SQL — too complex for Drizzle's builder) ──

	async getThreadedEmails(options: GetEmailsOptions = {}) {
		const {
			folder,
			page = 1,
			limit: rawLimit = 25,
		} = options;
		const limit = Math.min(Math.max(rawLimit, 1), 100);

		if (!folder) {
			// Fallback to regular getEmails if no folder specified
			return this.getEmails(options);
		}

		const offset = (page - 1) * limit;

		// Thread grouping strategy:
		// For DRAFT folder: group by in_reply_to (the email being replied to).
		//   This ensures reply-drafts to different emails stay separate, even if
		//   they share a thread_id or subject. New drafts (no in_reply_to) each
		//   get their own group via their unique id.
		// For other folders:
		//   1. Primary: group by thread_id (from email threading headers)
		//   2. Fallback: group by normalized subject (strips Re:/Fwd:/FW: prefixes)
		//      for legacy emails that lack threading headers (thread_id IS NULL).
		const isDraftFolder = folder === Folders.DRAFT;

		if (isDraftFolder) {
			const result = this.ctx.storage.sql.exec(
				`WITH
				folder_emails AS (
					SELECT id, thread_id, subject, sender, recipient, date, read, starred, folder_id, in_reply_to, email_references,
						COALESCE(in_reply_to, id) as draft_group_key
					FROM emails
					WHERE folder_id = (SELECT id FROM folders WHERE name = ?1 OR id = ?1 LIMIT 1)
				),
				draft_stats AS (
					SELECT
						draft_group_key,
						COUNT(*) as thread_count,
						SUM(CASE WHEN read = 0 THEN 1 ELSE 0 END) as thread_unread_count,
						GROUP_CONCAT(DISTINCT sender) as participants
					FROM folder_emails
					GROUP BY draft_group_key
				),
				latest_per_group AS (
					SELECT
						fe.*,
						ROW_NUMBER() OVER (
							PARTITION BY fe.draft_group_key
							ORDER BY fe.date DESC
						) as rn
					FROM folder_emails fe
				)
				SELECT
					lp.id, lp.subject, lp.sender, lp.recipient, lp.date,
					lp.read, lp.starred, lp.thread_id, lp.folder_id,
					lp.in_reply_to, lp.email_references,
					SUBSTR(b.body, 1, 300) as snippet,
					ds.thread_count, ds.thread_unread_count, ds.participants
				FROM latest_per_group lp
				JOIN draft_stats ds ON lp.draft_group_key = ds.draft_group_key
				JOIN emails b ON b.id = lp.id
				WHERE lp.rn = 1
				ORDER BY lp.date DESC
				LIMIT ?2 OFFSET ?3`,
				folder, limit, offset
			);

			const rows = [...result];
			return rows.map((row: any) => ({
				...row,
				read: !!row.read,
				starred: !!row.starred,
				thread_count: row.thread_count || 1,
				thread_unread_count: row.thread_unread_count || 0,
				participants: row.participants || row.sender,
			}));
		}

		// Non-draft folders: full threading logic
		const result = this.ctx.storage.sql.exec(
			`WITH
			folder_emails AS (
				SELECT id, thread_id, subject, sender, recipient, date, read, starred, folder_id, in_reply_to, email_references,
					COALESCE(thread_id, id) as raw_thread_id,
					${NORMALIZED_SUBJECT_SQL} as normalized_subject
				FROM emails
				WHERE folder_id = (SELECT id FROM folders WHERE name = ?1 OR id = ?1 LIMIT 1)
			),
			thread_to_conversation AS (
				SELECT
					raw_thread_id,
					normalized_subject,
					CASE
						WHEN thread_id IS NOT NULL THEN raw_thread_id
						ELSE MIN(raw_thread_id) OVER (PARTITION BY normalized_subject)
					END as conversation_id
				FROM folder_emails
				GROUP BY raw_thread_id, normalized_subject, thread_id
			),
			all_emails_with_conversation AS (
				SELECT
					e.id, e.thread_id, e.sender, e.read, e.folder_id, e.date,
					COALESCE(tc.conversation_id, COALESCE(e.thread_id, e.id)) as conversation_id
				FROM emails e
				LEFT JOIN thread_to_conversation tc
					ON COALESCE(e.thread_id, e.id) = tc.raw_thread_id
			),
			conversation_stats AS (
				SELECT
					conversation_id,
					COUNT(*) as thread_count,
					SUM(CASE WHEN read = 0 THEN 1 ELSE 0 END) as thread_unread_count,
					SUM(CASE WHEN read = 1 THEN 1 ELSE 0 END) as thread_read_count,
					GROUP_CONCAT(DISTINCT sender) as participants,
					SUM(CASE WHEN folder_id = (SELECT id FROM folders WHERE name = 'draft' LIMIT 1) THEN 1 ELSE 0 END) as has_draft
				FROM all_emails_with_conversation
				WHERE conversation_id IN (
					SELECT DISTINCT conversation_id FROM all_emails_with_conversation
					WHERE folder_id = (SELECT id FROM folders WHERE name = ?1 OR id = ?1 LIMIT 1)
				)
				GROUP BY conversation_id
			),
			latest_message_per_conversation AS (
				SELECT
					conversation_id,
					folder_id,
					ROW_NUMBER() OVER (PARTITION BY conversation_id ORDER BY date DESC) as rn
				FROM all_emails_with_conversation
			),
			latest_in_folder AS (
				SELECT
					fe.*,
					COALESCE(tc.conversation_id, fe.raw_thread_id) as conversation_id,
					ROW_NUMBER() OVER (
						PARTITION BY COALESCE(tc.conversation_id, fe.raw_thread_id)
						ORDER BY fe.date DESC
					) as rn
				FROM folder_emails fe
				LEFT JOIN thread_to_conversation tc
					ON fe.raw_thread_id = tc.raw_thread_id
			)
			SELECT
				lif.id, lif.subject, lif.sender, lif.recipient, lif.date,
				lif.read, lif.starred, lif.thread_id, lif.folder_id,
				lif.in_reply_to, lif.email_references,
				SUBSTR(b.body, 1, 300) as snippet,
				cs.thread_count, cs.thread_unread_count, cs.participants,
				tr.delivery_status, tr.track_opens, tr.open_count,
				CASE WHEN lmc.folder_id != (SELECT id FROM folders WHERE name = 'sent' LIMIT 1)
					AND lmc.folder_id != (SELECT id FROM folders WHERE name = 'draft' LIMIT 1)
					AND cs.thread_read_count > 0
					THEN 1 ELSE 0 END as needs_reply,
				CASE WHEN cs.has_draft > 0 THEN 1 ELSE 0 END as has_draft
			FROM latest_in_folder lif
			JOIN emails b ON b.id = lif.id
			JOIN conversation_stats cs ON lif.conversation_id = cs.conversation_id
			LEFT JOIN latest_message_per_conversation lmc
				ON lmc.conversation_id = lif.conversation_id AND lmc.rn = 1
			LEFT JOIN email_tracking tr ON tr.email_id = lif.id
			WHERE lif.rn = 1
			ORDER BY lif.date DESC
			LIMIT ?2 OFFSET ?3`,
			folder, limit, offset
		);

		const rows = [...result];
		return rows.map((row: any) => ({
			...row,
			read: !!row.read,
			starred: !!row.starred,
			thread_count: row.thread_count || 1,
			thread_unread_count: row.thread_unread_count || 0,
			participants: row.participants || row.sender,
			needs_reply: !!row.needs_reply,
			has_draft: !!row.has_draft,
			track_opens: !!row.track_opens,
			open_count: row.open_count ?? 0,
			delivery_status: row.delivery_status ?? null,
		}));
	}

	/**
	 * Count threaded conversations in a folder (for pagination).
	 * Returns the number of conversation groups, not individual emails.
	 */
	async countThreadedEmails(folder: string) {
		const isDraftFolder = folder === Folders.DRAFT;

		if (isDraftFolder) {
			const row = [
				...this.ctx.storage.sql.exec(
					`SELECT COUNT(DISTINCT COALESCE(in_reply_to, id)) as total
					 FROM emails
					 WHERE folder_id = (SELECT id FROM folders WHERE name = ?1 OR id = ?1 LIMIT 1)`,
					folder,
				),
			][0] as { total: number } | undefined;
			return row?.total ?? 0;
		}

		const row = [
			...this.ctx.storage.sql.exec(
				`WITH
				folder_emails AS (
					SELECT
						COALESCE(thread_id, id) as raw_thread_id,
						thread_id,
					${NORMALIZED_SUBJECT_SQL} as normalized_subject
					FROM emails
					WHERE folder_id = (SELECT id FROM folders WHERE name = ?1 OR id = ?1 LIMIT 1)
				),
				thread_to_conversation AS (
					SELECT
						raw_thread_id,
						CASE
							WHEN thread_id IS NOT NULL THEN raw_thread_id
							WHEN normalized_subject != '' THEN MIN(raw_thread_id) OVER (PARTITION BY normalized_subject)
							ELSE raw_thread_id
						END as conversation_id
					FROM folder_emails
					GROUP BY raw_thread_id, normalized_subject, thread_id
				)
				SELECT COUNT(DISTINCT conversation_id) as total
				FROM thread_to_conversation`,
				folder,
			),
		][0] as { total: number } | undefined;
		return row?.total ?? 0;
	}

	// ── Single email operations (Drizzle) ──────────────────────────

	async getEmail(id: string) {
		const email = this.db
			.select()
			.from(schema.emails)
			.where(eq(schema.emails.id, id))
			.get();

		if (!email) return null;

		const emailAttachments = this.db
			.select()
			.from(schema.attachments)
			.where(eq(schema.attachments.email_id, id))
			.all();

		return {
			...email,
			read: !!email.read,
			starred: !!email.starred,
			attachments: emailAttachments,
		};
	}

	/**
	 * Fetch all emails in a thread with full bodies and attachments in
	 * two queries (one for emails, one for attachments) instead of
	 * N+1 individual getEmail calls.
	 */
	async getThreadEmails(threadId: string) {
		const emailRows = [
			...this.ctx.storage.sql.exec(
				`SELECT * FROM emails WHERE thread_id = ?1 ORDER BY date ASC`,
				threadId,
			),
		] as any[];

		if (emailRows.length === 0) return [];

		const emailIds = emailRows.map((e) => e.id as string);

		// Batch-fetch all attachments for the thread in a single query
		const placeholders = emailIds.map((_, i) => `?${i + 1}`).join(",");
		const attachmentRows = [
			...this.ctx.storage.sql.exec(
				`SELECT * FROM attachments WHERE email_id IN (${placeholders})`,
				...emailIds,
			),
		] as any[];

		// Group attachments by email_id
		const attachmentsByEmail = new Map<string, any[]>();
		for (const att of attachmentRows) {
			const list = attachmentsByEmail.get(att.email_id) || [];
			list.push(att);
			attachmentsByEmail.set(att.email_id, list);
		}

		return emailRows.map((email) => ({
			...email,
			read: !!email.read,
			starred: !!email.starred,
			attachments: attachmentsByEmail.get(email.id) || [],
		}));
	}

	async updateEmail(
		id: string,
		{ read, starred }: { read?: boolean; starred?: boolean },
	) {
		const data: { read?: number; starred?: number } = {};
		if (read !== undefined) {
			data.read = read ? 1 : 0;
		}
		if (starred !== undefined) {
			data.starred = starred ? 1 : 0;
		}

		if (Object.keys(data).length === 0) {
			return this.getEmail(id);
		}

		this.db
			.update(schema.emails)
			.set(data)
			.where(eq(schema.emails.id, id))
			.run();
		this.queueGmail([id], { read, starred });

		return this.getEmail(id);
	}

	async markThreadRead(threadId: string) {
		this.queueGmail(
			this.ctx.storage.sql
				.exec<{ id: string }>(`SELECT id FROM emails WHERE thread_id = ? AND read = 0 AND id LIKE 'gm-%'`, threadId)
				.toArray()
				.map((r) => r.id),
			{ read: true },
		);
		this.ctx.storage.sql.exec(
			`UPDATE emails SET read = 1 WHERE thread_id = ? AND read = 0`,
			threadId,
		);
		return { threadId, markedRead: true };
	}

	async deleteEmail(id: string) {
		const email = this.db
			.select({ id: schema.emails.id })
			.from(schema.emails)
			.where(eq(schema.emails.id, id))
			.get();

		if (!email) return null;
		this.queueGmail([id], { deleted: true });

		const emailAttachments = this.db
			.select({
				id: schema.attachments.id,
				filename: schema.attachments.filename,
			})
			.from(schema.attachments)
			.where(eq(schema.attachments.email_id, id))
			.all();

		this.ctx.storage.sql.exec(`DELETE FROM email_open_events WHERE email_id = ?`, id);
		this.ctx.storage.sql.exec(`DELETE FROM email_tracking WHERE email_id = ?`, id);
		this.db
			.delete(schema.emails)
			.where(eq(schema.emails.id, id))
			.run();

		return emailAttachments;
	}

	// -- Gmail ------------------------------------------------------------

	/**
	 * Quais ids do Gmail já existem aqui: importados (`gm-<id>`) ou enviados pelo
	 * próprio app via Gmail (o id do Gmail fica em `provider_message_id`).
	 */
	async findKnownGmailIds(ids: string[]): Promise<string[]> {
		if (ids.length === 0) return [];
		const sql = this.ctx.storage.sql;
		const marks = ids.map(() => "?").join(",");
		const imported = sql
			.exec<{ id: string }>(`SELECT id FROM emails WHERE id IN (${marks})`, ...ids.map((i) => `gm-${i}`))
			.toArray()
			.map((r) => r.id.slice(3));
		const sentHere = sql
			.exec<{ p: string }>(
				`SELECT provider_message_id AS p FROM email_tracking WHERE provider_message_id IN (${marks})`,
				...ids,
			)
			.toArray()
			.map((r) => r.p);
		// Apagados aqui e ainda não enviados ao Gmail: não podem ser reimportados.
		const pending = sql
			.exec<{ g: string }>(`SELECT gmail_id AS g FROM gmail_pending WHERE gmail_id IN (${marks})`, ...ids)
			.toArray()
			.map((r) => r.g);
		return [...new Set([...imported, ...sentHere, ...pending])];
	}

	/** Registra (ou mescla) uma alteração local de e-mail do Gmail para envio posterior. */
	private queueGmail(
		ids: string[],
		patch: { read?: boolean; starred?: boolean; folder?: string; deleted?: boolean },
	) {
		const sql = this.ctx.storage.sql;
		const bit = (v: boolean | undefined) => (v === undefined ? null : v ? 1 : 0);
		for (const id of ids) {
			if (!id.startsWith("gm-")) continue;
			sql.exec(
				`INSERT INTO gmail_pending (email_id, gmail_id, read, starred, folder, deleted, version)
				 VALUES (?, ?, ?, ?, ?, ?, 1)
				 ON CONFLICT(email_id) DO UPDATE SET
				   read = COALESCE(excluded.read, read),
				   starred = COALESCE(excluded.starred, starred),
				   folder = COALESCE(excluded.folder, folder),
				   deleted = MAX(deleted, excluded.deleted),
				   version = version + 1`,
				id,
				id.slice(3),
				bit(patch.read),
				bit(patch.starred),
				patch.folder ?? null,
				patch.deleted ? 1 : 0,
			);
		}
	}

	async getGmailPending(limit: number) {
		return this.ctx.storage.sql
			.exec<{ email_id: string; gmail_id: string; read: number | null; starred: number | null; folder: string | null; deleted: number; version: number }>(
				`SELECT * FROM gmail_pending ORDER BY rowid LIMIT ?`,
				limit,
			)
			.toArray();
	}

	async countGmailPending(): Promise<number> {
		return Number(this.ctx.storage.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM gmail_pending`).one().n);
	}

	/** Remove a pendência só se não mudou desde que foi lida (`version`). */
	async clearGmailPending(emailId: string, version: number) {
		this.ctx.storage.sql.exec(`DELETE FROM gmail_pending WHERE email_id = ? AND version = ?`, emailId, version);
	}

	async clearAllGmailPending() {
		this.ctx.storage.sql.exec(`DELETE FROM gmail_pending`);
	}

	/**
	 * Aplica mudanças vindas do Gmail em e-mails já importados. Não registra
	 * pendências (evita eco) e ignora e-mails com alteração local pendente: a
	 * versão local vence e será enviada ao Gmail.
	 */
	async applyGmailChanges(
		changes: { gmailId: string; deleted: boolean; read?: boolean; starred?: boolean; folder?: string | null }[],
	): Promise<{ applied: number; attachments: { id: string; email_id: string; filename: string }[] }> {
		const sql = this.ctx.storage.sql;
		let applied = 0;
		const attachments: { id: string; email_id: string; filename: string }[] = [];
		const folderExists = (f: string) => sql.exec(`SELECT 1 FROM folders WHERE id = ?`, f).toArray().length > 0;

		for (const ch of changes) {
			const id = `gm-${ch.gmailId}`;
			if (sql.exec(`SELECT 1 FROM gmail_pending WHERE email_id = ?`, id).toArray().length > 0) continue;
			const row = sql.exec<{ folder_id: string; read: number; starred: number }>(`SELECT folder_id, read, starred FROM emails WHERE id = ?`, id).toArray()[0];
			if (!row) continue;

			if (ch.deleted) {
				attachments.push(
					...sql.exec<{ id: string; email_id: string; filename: string }>(`SELECT id, email_id, filename FROM attachments WHERE email_id = ?`, id).toArray(),
				);
				sql.exec(`DELETE FROM email_open_events WHERE email_id = ?`, id);
				sql.exec(`DELETE FROM email_tracking WHERE email_id = ?`, id);
				sql.exec(`DELETE FROM emails WHERE id = ?`, id);
				applied++;
				continue;
			}

			const sets: string[] = [];
			const vals: (string | number)[] = [];
			if (ch.read !== undefined && (ch.read ? 1 : 0) !== row.read) { sets.push("read = ?"); vals.push(ch.read ? 1 : 0); }
			if (ch.starred !== undefined && (ch.starred ? 1 : 0) !== row.starred) { sets.push("starred = ?"); vals.push(ch.starred ? 1 : 0); }
			if (ch.folder && ch.folder !== row.folder_id && folderExists(ch.folder)) {
				// "Arquivado" no Gmail só tira da Entrada/Lixeira/Spam; pastas próprias e Enviados ficam.
				const moves = ch.folder !== Folders.ARCHIVE || [Folders.INBOX, Folders.TRASH, Folders.SPAM].includes(row.folder_id as never);
				if (moves) { sets.push("folder_id = ?"); vals.push(ch.folder); }
			}
			if (sets.length > 0) {
				sql.exec(`UPDATE emails SET ${sets.join(", ")} WHERE id = ?`, ...vals, id);
				applied++;
			}
		}
		return { applied, attachments };
	}

	// -- Consumo do assistente de IA --------------------------------------

	async recordAiUsage(row: { model: string; promptTokens: number; completionTokens: number; costUsd: number }) {
		this.ctx.storage.sql.exec(
			`INSERT INTO ai_usage (created_at, model, prompt_tokens, completion_tokens, cost_usd) VALUES (?, ?, ?, ?, ?)`,
			new Date().toISOString(),
			row.model,
			Math.max(0, Math.round(row.promptTokens)),
			Math.max(0, Math.round(row.completionTokens)),
			Math.max(0, row.costUsd),
		);
	}

	/** Totais, quebra por modelo e por dia e as últimas requisições desde `since` (ISO). */
	async getAiUsage(since: string) {
		const sql = this.ctx.storage.sql;
		const agg = `COUNT(*) AS requests, COALESCE(SUM(prompt_tokens),0) AS promptTokens,
			COALESCE(SUM(completion_tokens),0) AS completionTokens, COALESCE(SUM(cost_usd),0) AS costUsd`;
		type Agg = { requests: number; promptTokens: number; completionTokens: number; costUsd: number };
		const withTotal = <T extends Agg>(r: T) => ({ ...r, totalTokens: r.promptTokens + r.completionTokens });

		const totals = withTotal(sql.exec<Agg>(`SELECT ${agg} FROM ai_usage WHERE created_at >= ?`, since).one());
		const byModel = sql
			.exec<Agg & { model: string }>(
				`SELECT model, ${agg} FROM ai_usage WHERE created_at >= ? GROUP BY model ORDER BY costUsd DESC, requests DESC`,
				since,
			)
			.toArray()
			.map(withTotal);
		const byDay = sql
			.exec<Agg & { day: string }>(
				`SELECT substr(created_at, 1, 10) AS day, ${agg} FROM ai_usage WHERE created_at >= ? GROUP BY day ORDER BY day`,
				since,
			)
			.toArray()
			.map(withTotal);
		const recent = sql
			.exec<{ id: number; createdAt: string; model: string; promptTokens: number; completionTokens: number; costUsd: number }>(
				`SELECT id, created_at AS createdAt, model, prompt_tokens AS promptTokens,
					completion_tokens AS completionTokens, cost_usd AS costUsd
				 FROM ai_usage ORDER BY id DESC LIMIT 25`,
			)
			.toArray();
		return { totals, byModel, byDay, recent };
	}

	/**
	 * Ação em lote sobre conversas selecionadas. Cada item selecionado é um
	 * e-mail (`emailIds`) ou uma conversa inteira (`threadIds`), e a ação vale
	 * para todas as mensagens afetadas.
	 *
	 * Retorna `false` se a pasta de destino não existir (trash).
	 */
	async bulkUpdateEmails(
		emailIds: string[],
		threadIds: string[],
		action: "read" | "unread" | "trash" | "delete",
	): Promise<false | { affected: number; attachments: { id: string; email_id: string; filename: string }[] }> {
		const sqlStore = this.ctx.storage.sql;
		const scopeParts: string[] = [];
		const params: string[] = [];
		if (emailIds.length > 0) {
			scopeParts.push(`id IN (${emailIds.map(() => "?").join(",")})`);
			params.push(...emailIds);
		}
		if (threadIds.length > 0) {
			scopeParts.push(`thread_id IN (${threadIds.map(() => "?").join(",")})`);
			params.push(...threadIds);
		}
		if (scopeParts.length === 0) return { affected: 0, attachments: [] };
		const scope = scopeParts.join(" OR ");

		// E-mails do Gmail afetados: a mudança também precisa chegar lá.
		const gmailIds = sqlStore
			.exec<{ id: string }>(`SELECT id FROM emails WHERE (${scope}) AND id LIKE 'gm-%'`, ...params)
			.toArray()
			.map((r) => r.id);
		if (gmailIds.length > 0) {
			this.queueGmail(
				gmailIds,
				action === "read" ? { read: true } : action === "unread" ? { read: false } : action === "trash" ? { folder: Folders.TRASH } : { deleted: true },
			);
		}

		const affected = Number(
			sqlStore.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM emails WHERE ${scope}`, ...params).one().n,
		);

		if (action === "read" || action === "unread") {
			sqlStore.exec(`UPDATE emails SET read = ? WHERE ${scope}`, action === "read" ? 1 : 0, ...params);
			return { affected, attachments: [] };
		}

		if (action === "trash") {
			const trash = sqlStore.exec(`SELECT id FROM folders WHERE id = ?`, Folders.TRASH).toArray();
			if (trash.length === 0) return false;
			sqlStore.exec(`UPDATE emails SET folder_id = ? WHERE ${scope}`, Folders.TRASH, ...params);
			return { affected, attachments: [] };
		}

		// action === "delete": exclusão definitiva (anexos caem por cascade).
		const attachments = sqlStore
			.exec<{ id: string; email_id: string; filename: string }>(
				`SELECT a.id, a.email_id, a.filename FROM attachments a
				 WHERE a.email_id IN (SELECT id FROM emails WHERE ${scope})`,
				...params,
			)
			.toArray();
		sqlStore.exec(`DELETE FROM email_open_events WHERE email_id IN (SELECT id FROM emails WHERE ${scope})`, ...params);
		sqlStore.exec(`DELETE FROM email_tracking WHERE email_id IN (SELECT id FROM emails WHERE ${scope})`, ...params);
		sqlStore.exec(`DELETE FROM emails WHERE ${scope}`, ...params);
		return { affected, attachments };
	}

	async getAttachment(id: string) {
		return (
			this.db
				.select()
				.from(schema.attachments)
				.where(eq(schema.attachments.id, id))
				.get() ?? null
		);
	}

	// ── Folders (Drizzle) ──────────────────────────────────────────

	async getFolders() {
		const result = this.db
			.select({
				id: schema.folders.id,
				name: schema.folders.name,
				unreadCount: sql<number>`COALESCE(SUM(CASE WHEN ${schema.emails.read} = 0 THEN 1 ELSE 0 END), 0)`.mapWith(Number),
			})
			.from(schema.folders)
			.leftJoin(schema.emails, eq(schema.emails.folder_id, schema.folders.id))
			.groupBy(schema.folders.id, schema.folders.name)
			.all();
		return result;
	}

	async createFolder(id: string, name: string, is_deletable: number = 1) {
		try {
			const result = this.db
				.insert(schema.folders)
				.values({ id, name, is_deletable })
				.returning({ id: schema.folders.id, name: schema.folders.name })
				.get();
			return { ...result, unreadCount: 0 };
		} catch (e: unknown) {
			if (e instanceof Error && e.message.includes("UNIQUE constraint failed")) {
				return null;
			}
			throw e;
		}
	}

	async updateFolder(id: string, name: string) {
		const result = this.db
			.update(schema.folders)
			.set({ name })
			.where(eq(schema.folders.id, id))
			.returning({ id: schema.folders.id, name: schema.folders.name })
			.get();
		return result;
	}

	async deleteFolder(id: string) {
		const folder = this.db
			.select({ is_deletable: schema.folders.is_deletable })
			.from(schema.folders)
			.where(eq(schema.folders.id, id))
			.get();

		if (!folder || folder.is_deletable === 0) {
			return false;
		}

		this.db
			.delete(schema.folders)
			.where(eq(schema.folders.id, id))
			.run();

		return true;
	}

	async moveEmail(id: string, folderId: string) {
		const folder = this.db
			.select({ id: schema.folders.id })
			.from(schema.folders)
			.where(eq(schema.folders.id, folderId))
			.get();

		if (!folder) return false;

		this.db
			.update(schema.emails)
			.set({ folder_id: folderId })
			.where(eq(schema.emails.id, id))
			.run();
		this.queueGmail([id], { folder: folderId });

		return true;
	}

	// ── Search (raw SQL — dynamic condition builder) ───────────────

	/**
	 * Build WHERE conditions and params for search queries.
	 * Shared between searchEmails and countSearchResults.
	 */
	#buildSearchConditions(
		options: SearchFilterOptions,
		tableAlias = "",
	): { conditions: string[]; params: (string | number)[] } {
		const { query, folder, from, to, subject, date_start, date_end, is_read, is_starred, has_attachment } = options;
		const prefix = tableAlias ? `${tableAlias}.` : "";
		const conditions: string[] = [];
		const params: (string | number)[] = [];
		let paramIdx = 0;

		const addParam = (value: string | number) => {
			paramIdx++;
			params.push(value);
			return `?${paramIdx}`;
		};

		if (query) {
			const p1 = addParam(`%${query}%`);
			const p2 = addParam(`%${query}%`);
			const p3 = addParam(`%${query}%`);
			const p4 = addParam(`%${query}%`);
			conditions.push(`(${prefix}subject LIKE ${p1} OR ${prefix}body LIKE ${p2} OR ${prefix}sender LIKE ${p3} OR ${prefix}recipient LIKE ${p4} OR ${prefix}cc LIKE ${p4} OR ${prefix}bcc LIKE ${p4})`);
		}
		if (folder) {
			const p = addParam(folder);
			conditions.push(`${prefix}folder_id = (SELECT id FROM folders WHERE name = ${p} OR id = ${p} LIMIT 1)`);
		}
		if (from) { const p = addParam(`%${from}%`); conditions.push(`${prefix}sender LIKE ${p}`); }
		if (to) { const p = addParam(`%${to}%`); conditions.push(`(${prefix}recipient LIKE ${p} OR ${prefix}cc LIKE ${p} OR ${prefix}bcc LIKE ${p})`); }
		if (subject) { const p = addParam(`%${subject}%`); conditions.push(`${prefix}subject LIKE ${p}`); }
		if (date_start) { const p = addParam(date_start); conditions.push(`${prefix}date >= ${p}`); }
		if (date_end) { const p = addParam(date_end); conditions.push(`${prefix}date <= ${p}`); }
		if (is_read !== undefined) { const p = addParam(is_read ? 1 : 0); conditions.push(`${prefix}read = ${p}`); }
		if (is_starred !== undefined) { const p = addParam(is_starred ? 1 : 0); conditions.push(`${prefix}starred = ${p}`); }
		if (has_attachment) { conditions.push(`${prefix}id IN (SELECT DISTINCT email_id FROM attachments)`); }

		return { conditions, params };
	}

	async searchEmails(options: SearchFilterOptions & { page?: number; limit?: number }) {
		const { page = 1, limit: rawLimit = 25 } = options;
		const limit = Math.min(Math.max(rawLimit, 1), 100);
		const { conditions, params } = this.#buildSearchConditions(options, "e");

		const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
		const offset = (page - 1) * limit;

		const query = `
			SELECT e.id, e.subject, e.sender, e.recipient, e.cc, e.bcc, e.date,
				e.read, e.starred, e.in_reply_to, e.email_references,
				e.thread_id, e.folder_id,
				SUBSTR(e.body, 1, 300) as snippet,
				f.name as folder_name
			FROM emails e
			LEFT JOIN folders f ON e.folder_id = f.id
			${where}
			ORDER BY e.date DESC LIMIT ?${params.length + 1} OFFSET ?${params.length + 2}`;
		params.push(limit, offset);

		const result = this.ctx.storage.sql.exec(query, ...params);
		return [...result].map((row: any) => ({
			...row,
			read: !!row.read,
			starred: !!row.starred,
		}));
	}

	/**
	 * Contatos para autocompletar: todos os endereços de remetente/destinatário/cc/cco da caixa,
	 * ordenados por frequência e recência. Calculado das mensagens existentes (sempre em dia, sem tabela extra).
	 */
	async suggestContacts(query: string, limit = 8): Promise<{ email: string; count: number }[]> {
		const q = query.trim().toLowerCase();
		// A varredura de 5000 linhas é cara; reaproveita o resultado por 60 s (digitar não reescaneia).
		if (!this.#contacts || Date.now() - this.#contacts.at > 60_000) {
			this.#contacts = { at: Date.now(), found: this.#scanContacts() };
		}
		const found = this.#contacts.found;
		return [...found]
			.filter(([email]) => !q || email.includes(q))
			.sort((a, b) => (a[0].startsWith(q) ? 0 : 1) - (b[0].startsWith(q) ? 0 : 1) || b[1].count - a[1].count || a[1].order - b[1].order)
			.slice(0, limit)
			.map(([email, v]) => ({ email, count: v.count }));
	}

	#contacts?: { at: number; found: Map<string, { count: number; order: number }> };

	#scanContacts() {
		const rows = this.ctx.storage.sql
			.exec<{ sender: string | null; recipient: string | null; cc: string | null; bcc: string | null }>(
				"SELECT sender, recipient, cc, bcc FROM emails ORDER BY date DESC LIMIT 5000",
			)
			.toArray();
		const found = new Map<string, { count: number; order: number }>();
		for (const r of rows) {
			for (const field of [r.sender, r.recipient, r.cc, r.bcc]) {
				for (const m of (field ?? "").toLowerCase().matchAll(/[^\s,;<>"']+@[^\s,;<>"']+\.[^\s,;<>"']+/g)) {
					const e = found.get(m[0]);
					if (e) e.count++;
					else found.set(m[0], { count: 1, order: found.size });
				}
			}
		}
		return found;
	}

	/**
	 * Count total search results matching the given filters (for pagination).
	 */
	async countSearchResults(options: SearchFilterOptions) {
		const { conditions, params } = this.#buildSearchConditions(options);

		const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
		const query = `SELECT COUNT(*) as total FROM emails ${where}`;

		const row = [...this.ctx.storage.sql.exec(query, ...params)][0] as
			| { total: number }
			| undefined;
		return row?.total ?? 0;
	}

	// ── Threading helpers (raw SQL) ────────────────────────────────

	async findThreadBySubject(subject: string, senderAddress?: string): Promise<string | null> {
		const normalized = subject
			.replace(/^(?:(?:re|res|enc|fwd?|fw|aw|wg|r[eé]f|sv)\s*:\s*)+/i, "")
			.trim()
			.toLowerCase();

		if (!normalized) return null;

		const result = this.ctx.storage.sql.exec(
			`SELECT thread_id, subject,
			        GROUP_CONCAT(DISTINCT LOWER(sender)) as senders,
			        GROUP_CONCAT(DISTINCT LOWER(recipient)) as recipients
			 FROM emails
			 WHERE thread_id IS NOT NULL
			   AND thread_id != id
			   AND date >= datetime('now', '-7 days')
			 GROUP BY thread_id
			 ORDER BY MAX(date) DESC
			 LIMIT 50`,
		);

		const normalizedSender = senderAddress?.toLowerCase().trim();

		for (const row of result) {
			const rowSubject = String((row as any).subject || "")
				.replace(/^(?:(?:re|res|enc|fwd?|fw|aw|wg|r[eé]f|sv)\s*:\s*)+/i, "")
				.trim()
				.toLowerCase();
			if (rowSubject !== normalized) continue;

			if (normalizedSender) {
				const threadSenders = String((row as any).senders || "");
				const threadRecipients = String((row as any).recipients || "");
				const allParticipants = `${threadSenders},${threadRecipients}`;
				if (!allParticipants.includes(normalizedSender)) {
					continue;
				}
			}

			return String((row as any).thread_id);
		}
		return null;
	}

	// ── Rate limiting (raw SQL) ────────────────────────────────────

	/**
	 * Check if the mailbox has exceeded the send rate limit.
	 * Limits: 20 emails per hour, 100 per day per mailbox.
	 * Returns null if under limit, or an error message string if exceeded.
	 */
	async checkSendRateLimit(): Promise<string | null> {
		const hourRow = [...this.ctx.storage.sql.exec(
			`SELECT COUNT(*) as cnt FROM emails
			 WHERE folder_id = ?1
			   AND date >= datetime('now', '-1 hour')`,
			Folders.SENT,
		)][0] as { cnt: number } | undefined;

		if ((hourRow?.cnt ?? 0) >= 20) {
			return "Limite de envio atingido: no máximo 20 e-mails por hora por caixa.";
		}

		const dayRow = [...this.ctx.storage.sql.exec(
			`SELECT COUNT(*) as cnt FROM emails
			 WHERE folder_id = ?1
			   AND date >= datetime('now', '-1 day')`,
			Folders.SENT,
		)][0] as { cnt: number } | undefined;

		if ((dayRow?.cnt ?? 0) >= 100) {
			return "Limite de envio atingido: no máximo 100 e-mails por dia por caixa.";
		}

		return null;
	}

	// ── Delivery status & open tracking (raw SQL) ─────────────────

	/** Cria o registro de rastreamento de um e-mail enviado (antes do envio). */
	async createTracking(
		emailId: string,
		data: { token: string | null; recipient: string; messageId: string | null; trackOpens: boolean },
	) {
		this.ctx.storage.sql.exec(
			`INSERT OR REPLACE INTO email_tracking
				(email_id, token, recipient, message_id, track_opens, delivery_status, created_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6)`,
			emailId,
			data.token,
			data.recipient,
			data.messageId,
			data.trackOpens ? 1 : 0,
			new Date().toISOString(),
		);
	}

	/** Registra o resultado da chamada de envio ao Cloudflare Email Service. */
	async setDeliveryResult(
		emailId: string,
		result:
			| { status: "sent"; providerMessageId: string | null }
			| { status: "failed"; errorCode: string | null; errorMessage: string },
	) {
		if (result.status === "sent") {
			this.ctx.storage.sql.exec(
				`UPDATE email_tracking
				 SET delivery_status = 'sent', provider_message_id = ?2, sent_at = ?3,
				     error_code = NULL, error_message = NULL
				 WHERE email_id = ?1`,
				emailId,
				result.providerMessageId,
				new Date().toISOString(),
			);
		} else {
			this.ctx.storage.sql.exec(
				`UPDATE email_tracking
				 SET delivery_status = 'failed', error_code = ?2, error_message = ?3
				 WHERE email_id = ?1`,
				emailId,
				result.errorCode,
				result.errorMessage,
			);
		}
	}

	/**
	 * Registra uma abertura (requisição ao pixel). Aberturas logo após o envio
	 * ou vindas de robôs/scanners são guardadas como "suspeitas" e não contam.
	 */
	async recordOpen(
		token: string,
		data: { userAgent: string | null; country: string | null; isBot: boolean },
	): Promise<
		| null
		| { emailId: string; counted: boolean; isFirst: boolean; openCount: number; recipient: string; subject: string }
	> {
		const row = [
			...this.ctx.storage.sql.exec(
				`SELECT t.email_id, t.recipient, t.sent_at, t.created_at, t.open_count, t.track_opens, e.subject
				 FROM email_tracking t JOIN emails e ON e.id = t.email_id
				 WHERE t.token = ?1`,
				token,
			),
		][0] as
			| { email_id: string; recipient: string | null; sent_at: string | null; created_at: string; open_count: number; track_opens: number; subject: string | null }
			| undefined;
		if (!row || !row.track_opens) return null;

		const now = new Date();
		const sentAt = new Date(row.sent_at || row.created_at).getTime();
		// Scanners de segurança e pré-carregamento costumam buscar o pixel
		// segundos depois do envio — não contamos isso como abertura real.
		const tooSoon = Number.isFinite(sentAt) && now.getTime() - sentAt < 10_000;
		const suspicious = tooSoon || data.isBot;

		this.ctx.storage.sql.exec(
			`INSERT INTO email_open_events (email_id, opened_at, user_agent, country, suspicious)
			 VALUES (?1, ?2, ?3, ?4, ?5)`,
			row.email_id,
			now.toISOString(),
			data.userAgent?.slice(0, 500) ?? null,
			data.country,
			suspicious ? 1 : 0,
		);

		// Mantém no máximo os 200 eventos mais recentes por e-mail.
		this.ctx.storage.sql.exec(
			`DELETE FROM email_open_events WHERE email_id = ?1 AND id NOT IN (
				SELECT id FROM email_open_events WHERE email_id = ?1 ORDER BY id DESC LIMIT 200
			)`,
			row.email_id,
		);

		if (suspicious) {
			return {
				emailId: row.email_id,
				counted: false,
				isFirst: false,
				openCount: row.open_count,
				recipient: row.recipient || "",
				subject: row.subject || "",
			};
		}

		const isFirst = row.open_count === 0;
		this.ctx.storage.sql.exec(
			`UPDATE email_tracking
			 SET open_count = open_count + 1,
			     first_opened_at = COALESCE(first_opened_at, ?2),
			     last_opened_at = ?2
			 WHERE email_id = ?1`,
			row.email_id,
			now.toISOString(),
		);

		return {
			emailId: row.email_id,
			counted: true,
			isFirst,
			openCount: row.open_count + 1,
			recipient: row.recipient || "",
			subject: row.subject || "",
		};
	}

	/** Retorna o status de entrega/abertura de um e-mail enviado, com os eventos. */
	async getTracking(emailId: string): Promise<EmailTracking | null> {
		const row = [
			...this.ctx.storage.sql.exec(
				`SELECT email_id, recipient, track_opens, delivery_status, provider_message_id,
				        error_code, error_message, created_at, sent_at, open_count,
				        first_opened_at, last_opened_at
				 FROM email_tracking WHERE email_id = ?1`,
				emailId,
			),
		][0] as Record<string, any> | undefined;
		if (!row) return null;

		const events = [
			...this.ctx.storage.sql.exec(
				`SELECT id, opened_at, user_agent, country, suspicious
				 FROM email_open_events WHERE email_id = ?1 ORDER BY id DESC LIMIT 100`,
				emailId,
			),
		].map((e: any) => ({ ...e, suspicious: !!e.suspicious })) as EmailTracking["events"];

		return { ...row, track_opens: !!row.track_opens, events } as EmailTracking;
	}

	// ── Email creation (Drizzle) ───────────────────────────────────

	async createEmail(
		folder: string,
		email: EmailData,
		attachments: AttachmentData[],
	) {
		// Resolve folder name or ID to the actual folder ID.
		const folderRow = this.db
			.select({ id: schema.folders.id })
			.from(schema.folders)
			.where(or(eq(schema.folders.id, folder), eq(schema.folders.name, folder)))
			.limit(1)
			.get();

		if (!folderRow) {
			throw new Error(
				`createEmail: folder "${folder}" not found. ` +
					"Ensure the folder exists before inserting an email.",
			);
		}

		const folderId = folderRow.id;
		const isSent = folderId === Folders.SENT;

		// Sent emails are always read — the sender obviously knows what they wrote.
		// This prevents sent replies from inflating thread_unread_count.
		this.db
			.insert(schema.emails)
			.values({
				id: email.id,
				folder_id: folderId,
				subject: email.subject,
				sender: email.sender,
				recipient: email.recipient,
				cc: email.cc ?? null,
				bcc: email.bcc ?? null,
				date: email.date,
				read: isSent ? 1 : (email.read ? 1 : 0),
				starred: email.starred ? 1 : 0,
				body: email.body,
				in_reply_to: email.in_reply_to ?? null,
				email_references: email.email_references ?? null,
				thread_id: email.thread_id ?? null,
				message_id: email.message_id ?? null,
				raw_headers: email.raw_headers ?? null,
			})
			.run();

		if (attachments.length > 0) {
			this.db.insert(schema.attachments).values(attachments).run();
		}
	}
}
