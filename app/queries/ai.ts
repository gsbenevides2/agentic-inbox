import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AiSettingsUpdate } from "shared/ai";
import api from "~/services/api";
import { queryKeys } from "./keys";

export function useAiSettings() {
	return useQuery({ queryKey: queryKeys.ai.settings, queryFn: () => api.getAiSettings() });
}

export function useUpdateAiSettings() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (update: AiSettingsUpdate) => api.updateAiSettings(update),
		onSuccess: (data) => {
			qc.setQueryData(queryKeys.ai.settings, data);
			// Trocar a chave muda saldo e consumo exibidos.
			qc.invalidateQueries({ queryKey: queryKeys.ai.key });
			qc.invalidateQueries({ queryKey: ["ai", "usage"] });
		},
	});
}

/** Catálogo do OpenRouter; muda pouco, então fica em cache por 10 minutos. */
export function useAiModels() {
	return useQuery({ queryKey: queryKeys.ai.models, queryFn: () => api.getAiModels(), staleTime: 10 * 60_000 });
}

export function useAiKeyInfo(enabled: boolean) {
	return useQuery({ queryKey: queryKeys.ai.key, queryFn: () => api.getAiKeyInfo(), enabled, retry: false });
}

export function useAiUsage(mailboxId: string | undefined, days: number) {
	return useQuery({
		queryKey: mailboxId ? queryKeys.ai.usage(mailboxId, days) : ["ai", "usage", "none"],
		queryFn: () => api.getAiUsage(mailboxId!, days),
		enabled: !!mailboxId,
	});
}
