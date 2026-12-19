// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import {
	ArrowsInSimpleIcon,
	ArrowsLeftRightIcon,
	ArrowsOutSimpleIcon,
	CheckIcon,
	CornersInIcon,
	CornersOutIcon,
	ClockCounterClockwiseIcon,
	PlusIcon,
	TrashIcon,
	PaperPlaneRightIcon,
	SparkleIcon,
	XIcon,
} from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import MarkdownIt from "markdown-it";
import { AnimatePresence, motion } from "motion/react";
import { springSnappy, springSoft } from "~/lib/motion";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useParams } from "react-router";
import DraftCard from "~/components/assistant/DraftCard";
import {
	type AssistantItem,
	type AssistantPlacement,
	type AssistantSide,
	type Conversation,
	useAssistantStore,
} from "~/hooks/useAssistantStore";
import api from "~/services/api";

const SUGGESTIONS = [
	"Faça um resumo da minha caixa: o que está pendente?",
	"Quais e-mails não lidos chegaram nos últimos 7 dias?",
	"Procure os e-mails com anexo e me diga do que se tratam.",
];

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			onClick={onClick}
			className="rounded-md p-1.5 text-kumo-subtle transition-colors hover:bg-kumo-tint hover:text-kumo-default"
		>
			{children}
		</button>
	);
}

function HistoryList({
	list,
	activeId,
	onSelect,
	onRemove,
}: {
	list: Conversation[];
	activeId: string | null;
	onSelect: (id: string) => void;
	onRemove: (id: string) => void;
}) {
	if (list.length === 0) return <p className="text-[13px] text-kumo-subtle">Nenhuma conversa ainda.</p>;
	return (
		<ul className="divide-y divide-kumo-line overflow-hidden rounded-xl ring-1 ring-kumo-line">
			<AnimatePresence initial={false}>
			{list.map((c, i) => (
				<motion.li
					key={c.id}
					layout="position"
					initial={{ opacity: 0, x: -12 }}
					animate={{ opacity: 1, x: 0, transition: { ...springSoft, delay: Math.min(i * 0.03, 0.25) } }}
					exit={{ opacity: 0, x: 40, height: 0, transition: { duration: 0.2 } }}
					className={`flex items-center overflow-hidden transition-colors ${c.id === activeId ? "bg-kumo-brand/10" : "hover:bg-kumo-tint"}`}
				>
					<button type="button" onClick={() => onSelect(c.id)} className="min-w-0 flex-1 px-3 py-2.5 text-left">
						<span className="block truncate text-[13px] font-medium text-kumo-default">{c.title || "Conversa"}</span>
						<span className="block text-[11px] text-kumo-subtle">
							{new Date(c.updatedAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
							{" · "}
							{c.items.filter((i) => i.role === "user").length} mensagens
						</span>
					</button>
					<button
						type="button"
						aria-label="Apagar conversa"
						title="Apagar conversa"
						onClick={() => onRemove(c.id)}
						className="mr-2 rounded-md p-1.5 text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-danger"
					>
						<TrashIcon size={14} />
					</button>
				</motion.li>
			))}
			</AnimatePresence>
		</ul>
	);
}

function MessageItem({ item, mailboxId }: { item: AssistantItem; mailboxId: string }) {
	if (item.role === "user") {
		return (
			<div className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-kumo-brand px-3 py-2 text-[13.5px] text-white">
				{item.text}
			</div>
		);
	}
	if (item.role === "error") {
		return (
			<div className="rounded-xl bg-kumo-danger/10 px-3 py-2 text-[12.5px] text-kumo-danger ring-1 ring-kumo-danger/30">
				{item.text}
			</div>
		);
	}
	return (
		<div className="space-y-2">
			{item.trace && item.trace.length > 0 && (
				<div className="flex flex-wrap gap-1">
					{item.trace.map((label, i) => (
						<motion.span
							key={i}
							initial={{ opacity: 0, scale: 0.85 }}
							animate={{ opacity: 1, scale: 1 }}
							transition={{ ...springSnappy, delay: Math.min(i * 0.07, 0.4) }}
							className="inline-flex items-center gap-1 rounded-full bg-kumo-tint px-2 py-0.5 text-[11px] text-kumo-subtle"
						>
							<CheckIcon size={10} weight="bold" />
							{label}
						</motion.span>
					))}
				</div>
			)}
			{item.text && (
				<div
					className="max-w-[92%] rounded-2xl rounded-bl-md bg-kumo-fill px-3 py-2 text-[13.5px] leading-relaxed text-kumo-default [&_a]:underline [&_code]:rounded [&_code]:bg-kumo-recessed [&_code]:px-1 [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p:not(:last-child)]:mb-2 [&_pre]:overflow-x-auto [&_table]:my-1 [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_table]:text-xs [&_td]:border [&_td]:border-kumo-line [&_td]:px-2 [&_td]:py-1 [&_td]:align-top [&_th]:border [&_th]:border-kumo-line [&_th]:bg-kumo-recessed [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5"
					dangerouslySetInnerHTML={{ __html: md.render(item.text) }}
				/>
			)}
			{item.drafts?.map((id) => (
				<DraftCard key={id} mailboxId={mailboxId} draftId={id} />
			))}
		</div>
	);
}

/**
 * Chat com o assistente de IA. Pode ficar flutuando no canto ou acoplado à
 * esquerda ou à direita da tela. `placement` e `side` vêm do store.
 */
// html:false descarta HTML cru do modelo (e de e-mails citados); o markdown-it também barra links javascript:.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });

export default function AssistantPanel({ placement, side }: { placement: AssistantPlacement; side: AssistantSide }) {
	const { mailboxId } = useParams<{ mailboxId: string }>();
	const chats = useAssistantStore((s) => (mailboxId ? s.chats[mailboxId] : undefined));
	const conversation = chats?.list.find((c) => c.id === chats.activeId);
	const items = conversation?.items ?? [];
	const { setOpen, setSide, setPlacement, addUser, finishTurn, addError, newChat, select, remove } = useAssistantStore();
	const [showHistory, setShowHistory] = useState(false);
	const [input, setInput] = useState("");
	const [full, setFull] = useState(false);
	const scrollRef = useRef<HTMLDivElement>(null);

	const chat = useMutation({
		mutationFn: ({ text, convId }: { text: string; convId: string }) =>
			api.assistantChat(mailboxId!, {
				messages: useAssistantStore.getState().chats[mailboxId!]?.list.find((c) => c.id === convId)?.history ?? [],
				userMessage: text,
			}),
		// A resposta volta para a conversa que a originou, mesmo que o usuário troque de conversa enquanto espera.
		onSuccess: (turn, { convId }) => finishTurn(mailboxId!, convId, turn),
		onError: (err, { convId }) =>
			addError(mailboxId!, convId, err instanceof Error ? err.message : "Não foi possível obter a resposta."),
	});

	useEffect(() => {
		const el = scrollRef.current;
		if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
	}, [items.length, chat.isPending]);

	useEffect(() => {
		if (!full) return;
		const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setFull(false);
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [full]);

	if (!mailboxId) return null;

	const send = (text: string) => {
		const t = text.trim();
		if (!t || chat.isPending) return;
		setInput("");
		setShowHistory(false);
		chat.mutate({ text: t, convId: addUser(mailboxId, t) });
	};

	const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		if (e.key === "Enter" && !e.shiftKey) {
			e.preventDefault();
			send(input);
		}
	};

	// Chave da "tela" mostrada: trocar de histórico, vazio ou conversa dispara a transição.
	const view = showHistory ? "history" : items.length === 0 ? "empty" : `chat-${chats?.activeId}`;

	// Mobile: sempre tela cheia. No desktop: flutuante no canto ou acoplado à lateral.
	const frame = full
		? "fixed inset-0 z-50"
		: placement === "float"
			? `fixed inset-0 z-50 md:inset-auto md:bottom-4 md:h-[min(680px,calc(100dvh-2rem))] md:w-[400px] md:rounded-2xl md:shadow-2xl md:shadow-black/50 md:ring-1 md:ring-kumo-line ${
					side === "left" ? "md:left-4" : "md:right-4"
				}`
			: `fixed inset-0 z-50 md:static md:z-auto md:h-dvh md:w-[380px] md:shrink-0 ${
					side === "left" ? "md:border-r" : "md:order-last md:border-l"
				} md:border-kumo-line`;

	// Em tela cheia, o conteúdo fica numa coluna central para a leitura não esticar.
	const col = full ? "mx-auto w-full max-w-3xl" : "";

	return (
		<motion.aside
			layout
			transition={springSoft}
			initial={{ opacity: 0, y: 16, scale: 0.97 }}
			animate={{ opacity: 1, y: 0, scale: 1 }}
			exit={{ opacity: 0, y: 16, scale: 0.97 }}
			aria-label="Assistente de IA"
			className={`${frame} flex flex-col overflow-hidden bg-kumo-elevated text-kumo-default`}
		>
			<header className="shrink-0 border-b border-kumo-line">
			<div className={`${col} flex h-14 items-center gap-2 px-3`}>
				<SparkleIcon size={18} weight="fill" className="shrink-0 text-kumo-brand" />
				<div className="min-w-0 flex-1">
					<div className="truncate text-[14px] font-semibold">Assistente</div>
					<div className="truncate text-[11px] text-kumo-subtle">{mailboxId}</div>
				</div>
				<IconButton
					label={side === "left" ? "Mover para a direita" : "Mover para a esquerda"}
					onClick={() => setSide(side === "left" ? "right" : "left")}
				>
					<ArrowsLeftRightIcon size={16} />
				</IconButton>
				<IconButton
					label={placement === "float" ? "Acoplar à lateral" : "Deixar flutuando"}
					onClick={() => setPlacement(placement === "float" ? "dock" : "float")}
				>
					{placement === "float" ? <ArrowsInSimpleIcon size={16} /> : <ArrowsOutSimpleIcon size={16} />}
				</IconButton>
				<IconButton label="Histórico de conversas" onClick={() => setShowHistory((v) => !v)}>
					<ClockCounterClockwiseIcon size={16} />
				</IconButton>
				<IconButton
					label="Nova conversa"
					onClick={() => {
						newChat(mailboxId);
						setShowHistory(false);
					}}
				>
					<PlusIcon size={16} />
				</IconButton>
				<IconButton label={full ? "Sair da tela cheia (Esc)" : "Tela cheia"} onClick={() => setFull((v) => !v)}>
					{full ? <CornersInIcon size={16} /> : <CornersOutIcon size={16} />}
				</IconButton>
				<IconButton label="Fechar assistente" onClick={() => setOpen(false)}>
					<XIcon size={16} />
				</IconButton>
			</div>
			</header>

			<div ref={scrollRef} className="flex-1 overflow-y-auto">
			<div className={`${col} space-y-4 px-3 py-4`}>
				<AnimatePresence mode="wait" initial={false}>
				<motion.div
					key={view}
					className="space-y-4"
					initial={{ opacity: 0, y: 8 }}
					animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0, y: -8 }}
					transition={{ duration: 0.16 }}
				>
				{showHistory ? (
					<HistoryList
						list={chats?.list ?? []}
						activeId={chats?.activeId ?? null}
						onSelect={(id) => {
							select(mailboxId, id);
							setShowHistory(false);
						}}
						onRemove={(id) => remove(mailboxId, id)}
					/>
				) : items.length === 0 ? (
					<div className="space-y-3">
						<p className="text-[13px] leading-relaxed text-kumo-subtle">
							Pergunte sobre a caixa, peça para buscar e-mails, ler algum deles ou escrever um rascunho. Você sempre revisa antes de enviar.
						</p>
						<div className="flex flex-col gap-1.5">
							{SUGGESTIONS.map((s) => (
								<button
									key={s}
									type="button"
									onClick={() => send(s)}
									className="rounded-lg px-3 py-2 text-left text-[12.5px] text-kumo-strong ring-1 ring-kumo-line transition-colors hover:bg-kumo-tint"
								>
									{s}
								</button>
							))}
						</div>
					</div>
				) : (
					items.map((item) => (
						<motion.div
							key={item.id}
							initial={{ opacity: 0, y: 12, scale: 0.97 }}
							animate={{ opacity: 1, y: 0, scale: 1 }}
							transition={springSoft}
							// A mensagem do usuário "nasce" à direita; a do assistente, à esquerda.
							style={{ transformOrigin: item.role === "user" ? "100% 100%" : "0% 100%" }}
						>
							<MessageItem item={item} mailboxId={mailboxId} />
						</motion.div>
					))
				)}
				</motion.div>
				</AnimatePresence>
				<AnimatePresence>
				{chat.isPending && (
					<motion.div
						key="typing"
						initial={{ opacity: 0, y: 8 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0, y: -4 }}
						transition={{ duration: 0.18 }}
						className="flex items-center gap-1.5 text-[12.5px] text-kumo-subtle" role="status">
						<span className="inline-flex gap-0.5">
							<span className="h-1.5 w-1.5 animate-bounce rounded-full bg-kumo-subtle [animation-delay:-0.3s]" />
							<span className="h-1.5 w-1.5 animate-bounce rounded-full bg-kumo-subtle [animation-delay:-0.15s]" />
							<span className="h-1.5 w-1.5 animate-bounce rounded-full bg-kumo-subtle" />
						</span>
						Pensando e consultando a caixa…
					</motion.div>
				)}
				</AnimatePresence>
			</div>
			</div>

			<form
				className="shrink-0 border-t border-kumo-line"
				onSubmit={(e) => {
					e.preventDefault();
					send(input);
				}}
			>
				<div className={`${col} flex items-end gap-2 p-3`}>
				<textarea
					value={input}
					onChange={(e) => setInput(e.target.value)}
					onKeyDown={onKeyDown}
					rows={2}
					maxLength={4000}
					placeholder="Peça algo sobre seus e-mails…"
					aria-label="Mensagem para o assistente"
					className="min-h-[40px] flex-1 resize-none rounded-xl bg-kumo-control px-3 py-2 text-[13.5px] text-kumo-default ring-1 ring-kumo-line placeholder:text-kumo-inactive focus:outline-none focus:ring-2 focus:ring-kumo-brand/60"
				/>
				<motion.button
					whileTap={{ scale: 0.88 }}
					type="submit"
					disabled={!input.trim() || chat.isPending}
					aria-label="Enviar mensagem"
					className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-kumo-brand text-white transition-opacity hover:opacity-90 disabled:opacity-40"
				>
					<PaperPlaneRightIcon size={16} weight="bold" />
				</motion.button>
				</div>
			</form>
		</motion.aside>
	);
}
