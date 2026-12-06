import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { GmailClientUpdate, GmailSyncResult } from "shared/gmail";
import api from "~/services/api";
import { invalidateMailboxEmailData } from "./emails";
import { queryKeys } from "./keys";

const AUTO_SYNC_MS = 3 * 60_000;
/** Teto de rodadas seguidas por sincronização (cada rodada traz até 20 mensagens). */
const MAX_ROUNDS = 10;

export function useGmail(mailboxId: string | undefined) {
	return useQuery({
		queryKey: mailboxId ? queryKeys.gmail(mailboxId) : ["gmail", "none"],
		queryFn: () => api.getGmail(mailboxId!),
		enabled: !!mailboxId,
	});
}

/** Credenciais do cliente OAuth do Google (únicas para todas as contas). */
export function useGmailClient(enabled = true) {
	return useQuery({ queryKey: queryKeys.gmailClient, queryFn: () => api.getGmailClient(), enabled });
}

export function useUpdateGmailClient() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (update: GmailClientUpdate) => api.updateGmailClient(update),
		onSuccess: (data) => qc.setQueryData(queryKeys.gmailClient, data),
	});
}

export function useDisconnectGmail(mailboxId: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: () => api.disconnectGmail(mailboxId),
		onSuccess: (data) => qc.setQueryData(queryKeys.gmail(mailboxId), data),
	});
}

/** Sincroniza até esgotar as mensagens novas (ou o teto de rodadas). */
export async function runGmailSync(qc: QueryClient, mailboxId: string): Promise<GmailSyncResult> {
	const total = { imported: 0, pushed: 0, pulled: 0 };
	let remaining = 0;
	try {
		for (let round = 0; round < MAX_ROUNDS; round++) {
			const r = await api.syncGmail(mailboxId);
			total.imported += r.imported;
			total.pushed += r.pushed;
			total.pulled += r.pulled;
			remaining = r.remaining;
			// Sem progresso (nada importado nem enviado) não adianta repetir.
			if (r.remaining === 0 || r.imported + r.pushed === 0) break;
		}
	} finally {
		// Mesmo com erro no meio, o que já mudou precisa aparecer; e o status mostra o último erro.
		if (total.imported + total.pulled > 0) invalidateMailboxEmailData(qc, mailboxId);
		qc.invalidateQueries({ queryKey: queryKeys.gmail(mailboxId) });
	}
	return { ...total, remaining };
}

export function useSyncGmail(mailboxId: string) {
	const qc = useQueryClient();
	return useMutation({ mutationFn: () => runGmailSync(qc, mailboxId) });
}

/** Mantém a caixa em dia enquanto o app está aberto (o cron cobre o resto). */
export function useGmailAutoSync(mailboxId: string | undefined) {
	const qc = useQueryClient();
	const { data } = useGmail(mailboxId);
	const connected = !!data?.connected;
	const running = useRef(false);

	useEffect(() => {
		if (!mailboxId || !connected) return;
		const tick = async () => {
			if (running.current || document.hidden) return;
			running.current = true;
			try {
				await runGmailSync(qc, mailboxId);
			} catch {
				// O erro fica registrado no servidor e aparece em Configurações › Gmail.
			} finally {
				running.current = false;
			}
		};
		tick();
		const timer = setInterval(tick, AUTO_SYNC_MS);
		return () => clearInterval(timer);
	}, [mailboxId, connected, qc]);
}
