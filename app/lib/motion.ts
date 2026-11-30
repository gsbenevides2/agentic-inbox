/**
 * Transições compartilhadas para manter o movimento consistente no app.
 * Todas respeitam "reduzir movimento" via <MotionConfig reducedMotion="user">.
 */
import type { Transition, Variants } from "motion/react";

/** Curva de saída suave (expo-out). */
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** Mola rápida para elementos pequenos (indicadores, badges). */
export const springSnappy: Transition = { type: "spring", stiffness: 520, damping: 38, mass: 0.7 };

/** Mola suave para painéis e cartões. */
export const springSoft: Transition = { type: "spring", stiffness: 320, damping: 32, mass: 0.9 };

export const fadeTransition: Transition = { duration: 0.18, ease: EASE_OUT };

/** Entrada de página/painel: leve subida + fade. */
export const pageVariants: Variants = {
	initial: { opacity: 0, y: 6 },
	animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE_OUT } },
};

/** Container que escalona a entrada dos filhos. */
export function staggerContainer(stagger = 0.03, delay = 0): Variants {
	return {
		initial: {},
		animate: { transition: { staggerChildren: stagger, delayChildren: delay } },
	};
}

/** Item de lista que entra subindo levemente. */
export const staggerItem: Variants = {
	initial: { opacity: 0, y: 8 },
	animate: { opacity: 1, y: 0, transition: { duration: 0.28, ease: EASE_OUT } },
};

/** Colapsa/expande altura (use com AnimatePresence). */
export const collapseVariants: Variants = {
	initial: { height: 0, opacity: 0 },
	animate: {
		height: "auto",
		opacity: 1,
		transition: { height: { duration: 0.26, ease: EASE_OUT }, opacity: { duration: 0.2, delay: 0.05 } },
	},
	exit: {
		height: 0,
		opacity: 0,
		transition: { height: { duration: 0.2, ease: EASE_OUT }, opacity: { duration: 0.12 } },
	},
};

/** Troca de ícone: gira e aparece. */
export const iconSwap: Variants = {
	initial: { opacity: 0, scale: 0.6, rotate: -45 },
	animate: { opacity: 1, scale: 1, rotate: 0, transition: springSnappy },
	exit: { opacity: 0, scale: 0.6, rotate: 45, transition: { duration: 0.1 } },
};
