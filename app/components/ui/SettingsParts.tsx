import { CheckCircleIcon, InfoIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { staggerItem } from "~/lib/motion";

export function Section({
	icon,
	title,
	description,
	children,
	badge,
}: {
	icon: ReactNode;
	title: string;
	description?: ReactNode;
	children: ReactNode;
	badge?: ReactNode;
}) {
	return (
		<motion.section variants={staggerItem} className="overflow-hidden rounded-2xl bg-kumo-base ring-1 ring-kumo-line">
			<div className="flex items-start gap-3.5 border-b border-kumo-line px-5 py-4">
				<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-kumo-brand/15 text-kumo-brand ring-1 ring-kumo-brand/25">
					{icon}
				</div>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2">
						<h2 className="text-[15px] font-semibold text-kumo-default">{title}</h2>
						{badge}
					</div>
					{description && <p className="mt-0.5 text-[13px] leading-relaxed text-kumo-subtle">{description}</p>}
				</div>
			</div>
			<div className="space-y-5 px-5 py-5">{children}</div>
		</motion.section>
	);
}

export function Callout({ tone = "info", children }: { tone?: "info" | "warning" | "success" | "danger"; children: ReactNode }) {
	const styles = {
		info: "bg-kumo-info/10 text-kumo-strong ring-kumo-info/25",
		warning: "bg-kumo-warning/10 text-kumo-strong ring-kumo-warning/25",
		success: "bg-kumo-success/10 text-kumo-success ring-kumo-success/25",
		danger: "bg-kumo-danger/10 text-kumo-danger ring-kumo-danger/25",
	}[tone];
	const Icon = tone === "success" ? CheckCircleIcon : tone === "info" ? InfoIcon : WarningCircleIcon;
	const iconColor = { info: "text-kumo-info", warning: "text-kumo-warning", success: "", danger: "" }[tone];
	return (
		<div className={`flex gap-2.5 rounded-xl px-3.5 py-3 text-xs leading-relaxed ring-1 ${styles}`}>
			<Icon size={16} className={`mt-px shrink-0 ${iconColor}`} />
			<div className="min-w-0 flex-1">{children}</div>
		</div>
	);
}
