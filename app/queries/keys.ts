// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

/** Centralised query key factories for cache invalidation. */
export const queryKeys = {
	mailboxes: {
		all: ["mailboxes"] as const,
		detail: (id: string) => ["mailboxes", id] as const,
	},
	emails: {
		list: (mailboxId: string, params: Record<string, string>) =>
			["emails", mailboxId, params] as const,
		detail: (mailboxId: string, emailId: string) =>
			["emails", mailboxId, emailId] as const,
		thread: (mailboxId: string, threadId: string) =>
			["emails", mailboxId, "thread", threadId] as const,
		tracking: (mailboxId: string, emailId: string) =>
			["emails", mailboxId, "tracking", emailId] as const,
	},
	folders: {
		list: (mailboxId: string) => ["folders", mailboxId] as const,
	},
	search: {
		results: (mailboxId: string, query: string, page: number) =>
			["search", mailboxId, query, page] as const,
	},
	config: ["config"] as const,
	vault: ["vault"] as const,
	appSettings: ["app-settings"] as const,
	gmail: (mailboxId: string) => ["gmail", mailboxId] as const,
	gmailClient: ["gmail-client"] as const,
	ai: {
		settings: ["ai", "settings"] as const,
		models: (q: string) => ["ai", "models", q] as const,
		usage: (mailboxId: string, days: number) => ["ai", "usage", mailboxId, days] as const,
	},
};
