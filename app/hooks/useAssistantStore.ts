// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { AssistantTurnResponse } from "~/services/api";

export type AssistantSide = "left" | "right";
export type AssistantPlacement = "float" | "dock";

export interface AssistantItem {
	id: string;
	role: "user" | "assistant" | "error";
	text: string;
	trace?: string[];
	drafts?: string[];
}

interface Conversation {
	/** Histórico no formato da API, devolvido ao servidor a cada turno. */
	history: unknown[];
	/** O que aparece na tela. */
	items: AssistantItem[];
}

interface AssistantState {
	open: boolean;
	side: AssistantSide;
	placement: AssistantPlacement;
	/** Conversas por caixa. Ficam só em memória: somem ao recarregar a página. */
	conversations: Record<string, Conversation>;

	setOpen: (open: boolean) => void;
	toggleOpen: () => void;
	setSide: (side: AssistantSide) => void;
	setPlacement: (placement: AssistantPlacement) => void;

	addUser: (mailboxId: string, text: string) => void;
	finishTurn: (mailboxId: string, turn: AssistantTurnResponse) => void;
	addError: (mailboxId: string, message: string) => void;
	clear: (mailboxId: string) => void;
}

const emptyConversation = (): Conversation => ({ history: [], items: [] });
const newId = () => crypto.randomUUID();

function withConversation(
	state: AssistantState,
	mailboxId: string,
	update: (conv: Conversation) => Conversation,
): Partial<AssistantState> {
	const current = state.conversations[mailboxId] ?? emptyConversation();
	return { conversations: { ...state.conversations, [mailboxId]: update(current) } };
}

export const useAssistantStore = create<AssistantState>()(
	persist(
		(set) => ({
			open: false,
			side: "right",
			placement: "float",
			conversations: {},

			setOpen: (open) => set({ open }),
			toggleOpen: () => set((s) => ({ open: !s.open })),
			setSide: (side) => set({ side }),
			setPlacement: (placement) => set({ placement }),

			addUser: (mailboxId, text) =>
				set((s) =>
					withConversation(s, mailboxId, (c) => ({
						...c,
						items: [...c.items, { id: newId(), role: "user", text }],
					})),
				),

			finishTurn: (mailboxId, turn) =>
				set((s) =>
					withConversation(s, mailboxId, (c) => ({
						history: turn.messages,
						items: [
							...c.items,
							{
								id: newId(),
								role: "assistant",
								text: turn.reply,
								trace: turn.trace.map((t) => t.label),
								drafts: turn.drafts,
							},
						],
					})),
				),

			addError: (mailboxId, message) =>
				set((s) =>
					withConversation(s, mailboxId, (c) => ({
						...c,
						items: [...c.items, { id: newId(), role: "error", text: message }],
					})),
				),

			clear: (mailboxId) =>
				set((s) => ({ conversations: { ...s.conversations, [mailboxId]: emptyConversation() } })),
		}),
		{
			name: "assistant-prefs",
			storage: createJSONStorage(() => localStorage),
			// Só as preferências de layout são persistidas.
			partialize: (s) => ({ open: s.open, side: s.side, placement: s.placement }),
		},
	),
);
