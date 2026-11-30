import { useEffect } from "react";
import { create } from "zustand";

interface BeforeInstallPromptEvent extends Event {
	prompt: () => Promise<void>;
	userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PwaState {
	deferred: BeforeInstallPromptEvent | null;
	installed: boolean;
	setDeferred: (e: BeforeInstallPromptEvent | null) => void;
	setInstalled: (v: boolean) => void;
}

const usePwaStore = create<PwaState>((set) => ({
	deferred: null,
	installed: false,
	setDeferred: (deferred) => set({ deferred }),
	setInstalled: (installed) => set({ installed }),
}));

function isStandalone() {
	return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Registra o service worker e captura o convite de instalação. Chamar uma vez, na raiz. */
export function usePwaSetup() {
	useEffect(() => {
		const { setDeferred, setInstalled } = usePwaStore.getState();
		setInstalled(isStandalone());

		const onBeforeInstall = (e: Event) => {
			e.preventDefault();
			setDeferred(e as BeforeInstallPromptEvent);
		};
		const onInstalled = () => {
			setDeferred(null);
			setInstalled(true);
		};
		window.addEventListener("beforeinstallprompt", onBeforeInstall);
		window.addEventListener("appinstalled", onInstalled);

		if ("serviceWorker" in navigator && import.meta.env.PROD) {
			navigator.serviceWorker.register("/sw.js").catch((err) => console.warn("Service worker não registrado:", err));
		}
		return () => {
			window.removeEventListener("beforeinstallprompt", onBeforeInstall);
			window.removeEventListener("appinstalled", onInstalled);
		};
	}, []);
}

/** Estado e ação de instalação do app. */
export function usePwa() {
	const { deferred, installed, setDeferred } = usePwaStore();
	const isIos = typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
	return {
		installed,
		canInstall: deferred !== null,
		isIos,
		install: async () => {
			if (!deferred) return null;
			await deferred.prompt();
			const { outcome } = await deferred.userChoice;
			setDeferred(null);
			return outcome;
		},
	};
}
