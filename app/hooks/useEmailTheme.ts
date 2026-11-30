import { useEffect } from "react";
import { create } from "zustand";
import type { EmailRenderTheme } from "~/components/EmailIframe";

const STORAGE_KEY = "agentic-inbox:email-theme";

interface EmailThemeState {
	theme: EmailRenderTheme;
	hydrated: boolean;
	setTheme: (theme: EmailRenderTheme) => void;
	toggle: () => void;
}

const useEmailThemeStore = create<EmailThemeState>((set, get) => ({
	theme: "dark",
	hydrated: false,
	setTheme: (theme) => {
		set({ theme });
		try {
			localStorage.setItem(STORAGE_KEY, theme);
		} catch {
			/* armazenamento indisponível */
		}
	},
	toggle: () => get().setTheme(get().theme === "dark" ? "light" : "dark"),
}));

/** Preferência de exibição das mensagens: adaptadas ao tema escuro ou originais. */
export function useEmailTheme() {
	const state = useEmailThemeStore();
	useEffect(() => {
		if (state.hydrated) return;
		let stored: string | null = null;
		try {
			stored = localStorage.getItem(STORAGE_KEY);
		} catch {
			/* armazenamento indisponível */
		}
		useEmailThemeStore.setState({
			hydrated: true,
			...(stored === "light" || stored === "dark" ? { theme: stored } : {}),
		});
	}, [state.hydrated]);
	return state;
}
