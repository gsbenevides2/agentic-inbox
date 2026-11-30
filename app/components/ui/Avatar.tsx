/** Avatar com iniciais e cor estável derivada do texto (nome ou e-mail). */

function hashHue(text: string): number {
	let h = 0;
	for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
	return h % 360;
}

export function getInitials(text: string): string {
	const clean = (text || "?").replace(/<.*?>/g, "").trim();
	const local = clean.includes("@") ? clean.split("@")[0] : clean;
	const parts = local.split(/[\s._-]+/).filter(Boolean);
	if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
	return (local.slice(0, 2) || "?").toUpperCase();
}

const SIZES = {
	xs: "h-6 w-6 text-[10px]",
	sm: "h-8 w-8 text-[11px]",
	md: "h-9 w-9 text-xs",
	lg: "h-11 w-11 text-sm",
} as const;

export default function Avatar({
	name,
	size = "md",
	className = "",
	muted = false,
}: {
	name: string;
	size?: keyof typeof SIZES;
	className?: string;
	muted?: boolean;
}) {
	const hue = hashHue((name || "").toLowerCase());
	const style = muted
		? undefined
		: {
				background: `oklch(38% 0.09 ${hue})`,
				color: `oklch(92% 0.05 ${hue})`,
				boxShadow: `inset 0 0 0 1px oklch(55% 0.1 ${hue} / 0.35)`,
			};
	return (
		<div
			className={`flex shrink-0 select-none items-center justify-center rounded-full font-semibold tracking-wide ${SIZES[size]} ${
				muted ? "bg-kumo-fill text-kumo-subtle" : ""
			} ${className}`}
			style={style}
			aria-hidden
		>
			{getInitials(name)}
		</div>
	);
}
