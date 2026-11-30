import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "~/services/api";
import type { AppSettings } from "~/types";
import { queryKeys } from "./keys";

export function useAppSettings() {
	return useQuery({
		queryKey: queryKeys.appSettings,
		queryFn: () => api.getAppSettings(),
	});
}

export function useUpdateAppSettings() {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (settings: AppSettings) => api.updateAppSettings(settings),
		onSuccess: (data) => qc.setQueryData(queryKeys.appSettings, data),
	});
}

export function useTestGotify() {
	return useMutation({
		mutationFn: (settings?: AppSettings) => api.testGotify(settings),
	});
}
