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
	images?: string[];
	trace?: string[];
	drafts?: string[];
}

export interface Conversation {
	id: string;
	title: string;
	updatedAt: number;
	/** Histórico no formato da API, devolvido ao servidor a cada turno. */
	history: unknown[];
	/** O que aparece na tela. */
	items: AssistantItem[];
}

/** Conversas de uma caixa; a mais recente primeiro. */
interface MailboxChats {
	activeId: string | null;
	list: Conversation[];
}

// ponytail: histórico só no localStorage deste navegador (não sincroniza entre aparelhos); guardar no R2 se isso fizer falta.
const MAX_CONVERSATIONS = 30;

interface AssistantState {
	open: boolean;
	side: AssistantSide;
	placement: AssistantPlacement;
	chats: Record<string, MailboxChats>;

	setOpen: (open: boolean) => void;
	toggleOpen: () => void;
	setSide: (side: AssistantSide) => void;
	setPlacement: (placement: AssistantPlacement) => void;

	/** Adiciona a mensagem à conversa ativa (criando uma se preciso) e devolve o id dela. */
	addUser: (mailboxId: string, text: string, images?: string[]) => string;
	finishTurn: (mailboxId: string, convId: string, turn: AssistantTurnResponse) => void;
	addError: (mailboxId: string, convId: string, message: string) => void;
	/** Começa uma conversa nova; a anterior continua no histórico. */
	newChat: (mailboxId: string) => void;
	select: (mailboxId: string, convId: string) => void;
	remove: (mailboxId: string, convId: string) => void;
}

const newId = () => crypto.randomUUID();
const emptyChats = (): MailboxChats => ({ activeId: null, list: [] });

/** Aplica `update` à conversa `convId`, a move para o topo e limita o tamanho da lista. */
function updateConv(chats: MailboxChats, convId: string, update: (c: Conversation) => Conversation): MailboxChats {
	const cur = chats.list.find((c) => c.id === convId);
	if (!cur) return chats;
	const next = { ...update(cur), updatedAt: Date.now() };
	return { ...chats, list: [next, ...chats.list.filter((c) => c.id !== convId)].slice(0, MAX_CONVERSATIONS) };
}

export const useAssistantStore = create<AssistantState>()(
	persist(
		(set, get) => ({
			open: false,
			side: "right",
			placement: "float",
			chats: {},

			setOpen: (open) => set({ open }),
			toggleOpen: () => set((s) => ({ open: !s.open })),
			setSide: (side) => set({ side }),
			setPlacement: (placement) => set({ placement }),

			addUser: (mailboxId, text, images) => {
				let chats = get().chats[mailboxId] ?? emptyChats();
				let id = chats.activeId;
				if (!id || !chats.list.some((c) => c.id === id)) {
					id = newId();
					const fresh: Conversation = { id, title: text.slice(0, 60), updatedAt: Date.now(), history: [], items: [] };
					chats = { activeId: id, list: [fresh, ...chats.list] };
				}
				chats = updateConv(chats, id, (c) => ({
					...c,
					title: c.items.length === 0 ? text.slice(0, 60) : c.title,
					items: [...c.items, { id: newId(), role: "user", text, ...(images?.length ? { images } : {}) }],
				}));
				set((s) => ({ chats: { ...s.chats, [mailboxId]: chats } }));
				return id;
			},

			finishTurn: (mailboxId, convId, turn) =>
				set((s) => ({
					chats: {
						...s.chats,
						[mailboxId]: updateConv(s.chats[mailboxId] ?? emptyChats(), convId, (c) => ({
							...c,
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
					},
				})),

			addError: (mailboxId, convId, message) =>
				set((s) => ({
					chats: {
						...s.chats,
						[mailboxId]: updateConv(s.chats[mailboxId] ?? emptyChats(), convId, (c) => ({
							...c,
							items: [...c.items, { id: newId(), role: "error", text: message }],
						})),
					},
				})),

			newChat: (mailboxId) =>
				set((s) => {
					const cur = s.chats[mailboxId] ?? emptyChats();
					// Descarta conversas que nunca receberam mensagem.
					return { chats: { ...s.chats, [mailboxId]: { activeId: null, list: cur.list.filter((c) => c.items.length > 0) } } };
				}),

			select: (mailboxId, convId) =>
				set((s) => ({ chats: { ...s.chats, [mailboxId]: { ...(s.chats[mailboxId] ?? emptyChats()), activeId: convId } } })),

			remove: (mailboxId, convId) =>
				set((s) => {
					const cur = s.chats[mailboxId] ?? emptyChats();
					return {
						chats: {
							...s.chats,
							[mailboxId]: { activeId: cur.activeId === convId ? null : cur.activeId, list: cur.list.filter((c) => c.id !== convId) },
						},
					};
				}),
		}),
		{
			name: "assistant-prefs",
			storage: createJSONStorage(() => localStorage),
			// Imagens (base64) estouram a cota do localStorage (~5 MB): ficam só na sessão, não no armazenamento.
			partialize: (s) => ({
				open: s.open,
				side: s.side,
				placement: s.placement,
				chats: Object.fromEntries(
					Object.entries(s.chats).map(([k, v]) => [
						k,
						{ ...v, list: v.list.map((c) => ({ ...c, items: c.items.map(({ images: _i, ...it }) => it) })) },
					]),
				),
			}),
		},
	),
);
