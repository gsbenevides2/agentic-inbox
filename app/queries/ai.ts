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
		},
	});
}

/** Busca no catálogo do Workers AI; só consulta com 2+ caracteres. */
export function useAiModelSearch(q: string) {
	return useQuery({
		queryKey: queryKeys.ai.models(q),
		queryFn: () => api.searchAiModels(q),
		enabled: q.length >= 2,
		staleTime: 10 * 60_000,
	});
}

export function useAiUsage(mailboxId: string | undefined, days: number) {
	return useQuery({
		queryKey: mailboxId ? queryKeys.ai.usage(mailboxId, days) : ["ai", "usage", "none"],
		queryFn: () => api.getAiUsage(mailboxId!, days),
		enabled: !!mailboxId,
	});
}
