/** Microinterações reutilizáveis. */
import { StarIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { iconSwap } from "~/lib/motion";

/** Troca o ícone filho com um giro suave quando `id` muda. */
export function SwapIcon({ id, children, className = "" }: { id: string; children: ReactNode; className?: string }) {
	return (
		<span className={`relative inline-flex items-center justify-center ${className}`}>
			<AnimatePresence mode="popLayout" initial={false}>
				<motion.span key={id} variants={iconSwap} initial="initial" animate="animate" exit="exit" className="inline-flex">
					{children}
				</motion.span>
			</AnimatePresence>
		</span>
	);
}

/** Retorna true apenas nas renderizações em que `value` mudou (não na montagem). */
export function useChanged(value: unknown): boolean {
	const prev = useRef(value);
	const changed = prev.current !== value;
	useEffect(() => {
		prev.current = value;
	}, [value]);
	return changed;
}

/** Decide a animação uma única vez, na montagem (re-renders não a reiniciam). */
function BumpOnMount({ animate, className, children }: { animate: boolean; className: string; children: ReactNode }) {
	const [run] = useState(animate);
	return <span className={`inline-block ${run ? "animate-bump" : ""} ${className}`}>{children}</span>;
}

/** Número que dá um pequeno salto quando o valor muda (não na primeira exibição). */
export function AnimatedCount({ value, className = "" }: { value: number | string; className?: string }) {
	const changed = useChanged(value);
	return (
		<BumpOnMount key={String(value)} animate={changed} className={className}>
			{value}
		</BumpOnMount>
	);
}

const BURST_ANGLES = [0, 60, 120, 180, 240, 300];

/** Estrela que "estoura" com partículas ao ser marcada. */
export function StarButton({
	starred,
	onToggle,
	size = 15,
	className = "",
	label,
}: {
	starred: boolean;
	onToggle: () => void;
	size?: number;
	className?: string;
	label?: string;
}) {
	const [burst, setBurst] = useState(0);
	return (
		<motion.button
			type="button"
			aria-label={label ?? (starred ? "Remover estrela" : "Marcar com estrela")}
			aria-pressed={starred}
			whileTap={{ scale: 0.8 }}
			onClick={(e) => {
				e.stopPropagation();
				if (!starred) setBurst((b) => b + 1);
				onToggle();
			}}
			className={`relative inline-flex items-center justify-center rounded p-0.5 transition-colors ${
				starred ? "text-kumo-warning" : "text-kumo-inactive hover:text-kumo-warning"
			} ${className}`}
		>
			<span key={starred ? `on-${burst}` : "off"} className={`inline-flex ${starred && burst > 0 ? "animate-pop" : ""}`}>
				<StarIcon size={size} weight={starred ? "fill" : "regular"} />
			</span>
			<AnimatePresence>
				{starred && burst > 0 && (
					<motion.span key={burst} className="pointer-events-none absolute inset-0" initial="initial" animate="animate" exit={{ opacity: 0 }}>
						{BURST_ANGLES.map((angle) => {
							const rad = (angle * Math.PI) / 180;
							return (
								<motion.span
									key={angle}
									className="absolute left-1/2 top-1/2 h-1 w-1 rounded-full bg-kumo-warning"
									variants={{
										initial: { x: "-50%", y: "-50%", opacity: 1, scale: 1 },
										animate: {
											x: `calc(-50% + ${Math.cos(rad) * 13}px)`,
											y: `calc(-50% + ${Math.sin(rad) * 13}px)`,
											opacity: 0,
											scale: 0.4,
											transition: { duration: 0.5, ease: [0.16, 1, 0.3, 1] },
										},
									}}
								/>
							);
						})}
					</motion.span>
				)}
			</AnimatePresence>
		</motion.button>
	);
}
