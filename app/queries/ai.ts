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

export function useAiUsage(mailboxId: string | undefined, days: number) {
	return useQuery({
		queryKey: mailboxId ? queryKeys.ai.usage(mailboxId, days) : ["ai", "usage", "none"],
		queryFn: () => api.getAiUsage(mailboxId!, days),
		enabled: !!mailboxId,
	});
}
