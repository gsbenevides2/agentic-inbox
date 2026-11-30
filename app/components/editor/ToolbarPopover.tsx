import { Tooltip } from "@cloudflare/kumo";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { EASE_OUT } from "~/lib/motion";

/** Botão quadrado da barra de ferramentas do editor. */
export function ToolButton({
	label,
	icon,
	active,
	disabled,
	onClick,
	shortcut,
}: {
	label: string;
	icon: ReactNode;
	active?: boolean;
	disabled?: boolean;
	onClick: () => void;
	shortcut?: string;
}) {
	return (
		<Tooltip content={shortcut ? `${label} (${shortcut})` : label} side="bottom" asChild>
			<button
				type="button"
				aria-label={label}
				aria-pressed={active}
				disabled={disabled}
				onMouseDown={(e) => e.preventDefault()}
				onClick={onClick}
				className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-35 ${
					active
						? "bg-kumo-brand/20 text-kumo-brand"
						: "text-kumo-strong hover:bg-kumo-tint hover:text-kumo-default"
				}`}
			>
				{icon}
			</button>
		</Tooltip>
	);
}

export function ToolDivider() {
	return <div className="mx-1 h-5 w-px shrink-0 bg-kumo-line" />;
}

/**
 * Popover simples ancorado em um gatilho, fecha ao clicar fora ou com Esc.
 * `children` recebe uma função `close` para fechar após uma ação.
 */
export function ToolbarPopover({
	trigger,
	children,
	align = "left",
	width = 240,
}: {
	trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
	children: (close: () => void) => ReactNode;
	align?: "left" | "right";
	width?: number;
}) {
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) return;
		const onDown = (e: MouseEvent) => {
			if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") setOpen(false);
		};
		document.addEventListener("mousedown", onDown);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onDown);
			document.removeEventListener("keydown", onKey);
		};
	}, [open]);

	return (
		<div ref={ref} className="relative">
			{trigger({ open, toggle: () => setOpen((o) => !o) })}
			<AnimatePresence>
				{open && (
					<motion.div
						initial={{ opacity: 0, scale: 0.95, y: -4 }}
						animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
						exit={{ opacity: 0, scale: 0.97, y: -2, transition: { duration: 0.1 } }}
						className={`absolute top-full z-50 mt-1.5 rounded-xl bg-kumo-elevated p-2 shadow-2xl shadow-black/50 ring-1 ring-kumo-line ${
							align === "right" ? "right-0 origin-top-right" : "left-0 origin-top-left"
						}`}
						style={{ width }}
					>
						{children(() => setOpen(false))}
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
