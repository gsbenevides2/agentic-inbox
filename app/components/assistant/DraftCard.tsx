// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { CheckCircleIcon, PencilSimpleLineIcon, PaperPlaneTiltIcon } from "@phosphor-icons/react";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { springSnappy, springSoft } from "~/lib/motion";
import { htmlToPlainText, splitEmailList, toEmailListValue } from "~/lib/utils";
import { useUIStore } from "~/hooks/useUIStore";
import { useEmail } from "~/queries/emails";
import { queryKeys } from "~/queries/keys";
import { useMailbox } from "~/queries/mailboxes";
import api from "~/services/api";

/**
 * Rascunho criado pelo assistente. Enviar exige um segundo clique: a aprovação
 * é explícita. "Editar" abre a tela de composição já preenchida.
 */
export default function DraftCard({ mailboxId, draftId }: { mailboxId: string; draftId: string }) {
	const { data: draft, isError, isLoading } = useEmail(mailboxId, draftId);
	const { data: mailbox } = useMailbox(mailboxId);
	const startCompose = useUIStore((s) => s.startCompose);
	const queryClient = useQueryClient();
	const [confirming, setConfirming] = useState(false);
	const [sent, setSent] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const send = useMutation({
		mutationFn: async () => {
			if (!draft || !mailbox) throw new Error("Não foi possível carregar o rascunho.");
			const fromName = mailbox.settings?.fromName;
			const from = fromName && fromName !== mailbox.email ? { email: mailbox.email, name: fromName } : mailbox.email;
			const html = draft.body ?? "";
			const emailData = {
				to: toEmailListValue(splitEmailList(draft.recipient || "")),
				from,
				subject: draft.subject?.trim() || "(sem assunto)",
				html: html || undefined,
				text: htmlToPlainText(html) || " ",
				tracking: { opens: false },
			};
			if (draft.in_reply_to) await api.replyToEmail(mailboxId, draft.in_reply_to, emailData);
			else await api.sendEmail(mailboxId, emailData);
			await api.deleteEmail(mailboxId, draftId);
		},
		onSuccess: () => {
			setSent(true);
			setConfirming(false);
			queryClient.invalidateQueries({ queryKey: ["emails", mailboxId] });
			queryClient.invalidateQueries({ queryKey: ["search", mailboxId] });
			queryClient.invalidateQueries({ queryKey: queryKeys.folders.list(mailboxId) });
		},
		onError: (err) => {
			setError(err instanceof Error ? err.message : "Não foi possível enviar.");
			setConfirming(false);
		},
	});

	const shell = "rounded-xl bg-kumo-base p-3 ring-1 ring-kumo-line";

	if (sent) {
		return (
			<motion.div
				key="sent"
				initial={{ opacity: 0, y: 8, scale: 0.97 }}
				animate={{ opacity: 1, y: 0, scale: 1 }}
				transition={springSoft}
				className={`${shell} relative flex items-center gap-2 overflow-hidden text-[13px] text-kumo-strong`}
			>
				<motion.span initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...springSnappy, delay: 0.12 }} className="flex">
					<CheckCircleIcon size={16} weight="fill" className="text-kumo-success" />
				</motion.span>
				Enviado para {draft?.recipient || "o destinatário"}.
				{/* Avião que cruza o cartão ao concluir */}
				<motion.span
					aria-hidden
					className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-kumo-brand"
					initial={{ x: -20, opacity: 1 }}
					animate={{ x: 420, opacity: 0 }}
					transition={{ duration: 0.7, ease: "easeIn" }}
				>
					<PaperPlaneTiltIcon size={16} weight="fill" />
				</motion.span>
			</motion.div>
		);
	}

	if (isError || (!isLoading && !draft)) {
		return (
			<div className={`${shell} text-[12.5px] text-kumo-subtle`}>
				Este rascunho não está mais disponível (pode ter sido enviado ou descartado).
			</div>
		);
	}

	if (isLoading || !draft) {
		return <div className={`${shell} h-20 animate-pulse`} />;
	}

	const preview = htmlToPlainText(draft.body ?? "").trim();

	return (
		<motion.div
			className={`${shell} relative overflow-hidden`}
			initial={false}
			animate={send.isPending ? { opacity: 0.75, scale: 0.985 } : { opacity: 1, scale: 1 }}
			transition={springSoft}
		>
			{/* Barra indeterminada enquanto envia */}
			<AnimatePresence>
				{send.isPending && (
					<motion.span
						className="absolute inset-x-0 top-0 h-0.5 origin-left bg-kumo-brand"
						initial={{ scaleX: 0, opacity: 0 }}
						animate={{ scaleX: [0.1, 0.9, 0.3], x: ["0%", "5%", "60%"], opacity: 1 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
					/>
				)}
			</AnimatePresence>
			<div className="mb-1.5 flex items-center gap-2">
				<span className="rounded bg-kumo-warning/15 px-1.5 text-[11px] font-medium text-kumo-warning">Rascunho</span>
				<span className="min-w-0 truncate text-[12px] text-kumo-subtle">Para: {draft.recipient || "(sem destinatário)"}</span>
			</div>
			<div className="truncate text-[13.5px] font-semibold text-kumo-default">{draft.subject || "(sem assunto)"}</div>
			{preview && (
				<div className="mt-1.5 max-h-40 overflow-hidden whitespace-pre-wrap text-[12.5px] leading-relaxed text-kumo-strong">
					{preview.length > 600 ? `${preview.slice(0, 600)}…` : preview}
				</div>
			)}

			{error && <p className="mt-2 text-[12px] text-kumo-danger">{error}</p>}

			{confirming ? (
				<div className="mt-3 flex flex-wrap items-center gap-2 border-t border-kumo-line pt-3">
					<span className="text-[12.5px] text-kumo-strong">Enviar este e-mail agora?</span>
					<div className="ml-auto flex gap-1.5">
						<button
							type="button"
							onClick={() => setConfirming(false)}
							className="rounded-md px-2.5 py-1 text-xs text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
						>
							Cancelar
						</button>
						<button
							type="button"
							onClick={() => send.mutate()}
							disabled={send.isPending}
							className="rounded-md bg-kumo-brand px-3 py-1 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
						>
							{send.isPending ? (
								<span className="inline-flex items-center gap-1">
									<motion.span animate={{ x: [0, 4, 0], y: [0, -3, 0] }} transition={{ duration: 0.8, repeat: Infinity }} className="flex">
										<PaperPlaneTiltIcon size={12} weight="fill" />
									</motion.span>
									Enviando…
								</span>
							) : (
								"Confirmar envio"
							)}
						</button>
					</div>
				</div>
			) : (
				<div className="mt-3 flex items-center gap-2 border-t border-kumo-line pt-3">
					<button
						type="button"
						onClick={() => setConfirming(true)}
						className="inline-flex items-center gap-1.5 rounded-md bg-kumo-brand px-3 py-1 text-xs font-medium text-white transition-opacity hover:opacity-90"
					>
						<PaperPlaneTiltIcon size={13} weight="bold" />
						Aprovar e enviar
					</button>
					<button
						type="button"
						onClick={() => startCompose({ mode: draft.in_reply_to ? "reply" : "new", draftEmail: draft })}
						className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs text-kumo-strong ring-1 ring-kumo-line transition-colors hover:bg-kumo-tint"
					>
						<PencilSimpleLineIcon size={13} />
						Editar
					</button>
				</div>
			)}
		</motion.div>
	);
}
