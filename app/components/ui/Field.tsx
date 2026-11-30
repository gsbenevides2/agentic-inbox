import { motion } from "motion/react";
import { type ReactNode, useId } from "react";
import { springSnappy } from "~/lib/motion";

/** Rótulo + controle + texto de ajuda, com espaçamento padrão. */
export function Field({
	label,
	hint,
	htmlFor,
	children,
	optional,
	className = "",
}: {
	label: ReactNode;
	hint?: ReactNode;
	htmlFor?: string;
	children: ReactNode;
	optional?: boolean;
	className?: string;
}) {
	return (
		<div className={className}>
			<label htmlFor={htmlFor} className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-kumo-strong">
				{label}
				{optional && <span className="font-normal text-kumo-inactive">(opcional)</span>}
			</label>
			{children}
			{hint && <p className="mt-1.5 text-xs leading-relaxed text-kumo-subtle">{hint}</p>}
		</div>
	);
}

/** Classes de um campo de texto nativo, combinando com o tema. */
export const inputClass =
	"h-9 w-full rounded-lg bg-kumo-control px-3 text-sm text-kumo-default ring-1 ring-kumo-line placeholder:text-kumo-inactive transition focus:outline-none focus:ring-2 focus:ring-kumo-brand/60 disabled:opacity-60";

/** Controle segmentado (abas compactas) com indicador deslizante. */
export function SegmentedControl<T extends string>({
	value,
	onChange,
	options,
	size = "sm",
	className = "",
}: {
	value: T;
	onChange: (value: T) => void;
	options: { value: T; label: ReactNode; icon?: ReactNode; title?: string }[];
	size?: "xs" | "sm";
	className?: string;
}) {
	const layoutId = useId();
	return (
		<div
			role="tablist"
			className={`inline-flex items-center gap-0.5 rounded-lg bg-kumo-recessed p-0.5 ring-1 ring-kumo-line ${className}`}
		>
			{options.map((opt) => {
				const active = opt.value === value;
				return (
					<button
						key={opt.value}
						type="button"
						role="tab"
						aria-selected={active}
						title={opt.title}
						onClick={() => onChange(opt.value)}
						className={`relative inline-flex items-center gap-1.5 rounded-md font-medium transition-colors duration-150 ${
							size === "xs" ? "h-6 px-2 text-xs" : "h-7 px-2.5 text-[13px]"
						} ${active ? "text-kumo-default" : "text-kumo-subtle hover:text-kumo-default"}`}
					>
						{active && (
							<motion.span
								layoutId={layoutId}
								transition={springSnappy}
								className="absolute inset-0 rounded-md bg-kumo-fill shadow-sm ring-1 ring-kumo-line"
							/>
						)}
						<span className="relative z-10 inline-flex items-center gap-1.5">
							{opt.icon}
							{opt.label}
						</span>
					</button>
				);
			})}
		</div>
	);
}
