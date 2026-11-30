/**
 * Avatar com iniciais e cor estável em tons de laranja.
 *
 * A cor depende SOMENTE do endereço de e-mail normalizado (minúsculo, sem nome
 * nem "< >"), então a mesma pessoa tem sempre a mesma cor em qualquer tela,
 * mesmo quando uma tela mostra o nome e outra mostra o endereço.
 */

/** Extrai o endereço de "Nome <a@b.com>", "a@b.com" etc. e normaliza. */
export function normalizeAddress(text: string): string {
	const raw = (text || "").trim();
	const angle = raw.match(/<([^<>]+)>/);
	const candidate = angle ? angle[1] : (raw.split(/[\s,;]+/).find((t) => t.includes("@")) ?? raw);
	return candidate.replace(/^["']+|["']+$/g, "").trim().toLowerCase();
}

/** FNV-1a de 32 bits com mistura final: espalha bem até textos parecidos. */
function hash(text: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	h ^= h >>> 16;
	h = Math.imul(h, 0x85ebca6b);
	h ^= h >>> 13;
	h = Math.imul(h, 0xc2b2ae35);
	h ^= h >>> 16;
	return h >>> 0;
}

/**
 * Tom estável por endereço, sempre na família do laranja: matiz de vermelho-alaranjado
 * (30°) a âmbar (85°), com pequenas variações de luminosidade e saturação.
 */
export function orangeTone(address: string) {
	const h = hash(normalizeAddress(address));
	const hue = 30 + (h % 56);
	const light = 32 + ((h >>> 8) % 9);
	const chroma = 0.085 + ((h >>> 16) % 4) * 0.01;
	return { hue, light, chroma };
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
	email,
	size = "md",
	className = "",
	muted = false,
}: {
	/** Texto das iniciais (nome ou e-mail). */
	name: string;
	/** Endereço usado para a cor. Se omitido, usa `name`. */
	email?: string;
	size?: keyof typeof SIZES;
	className?: string;
	muted?: boolean;
}) {
	const { hue, light, chroma } = orangeTone(email || name);
	const style = muted
		? undefined
		: {
				background: `oklch(${light}% ${chroma} ${hue})`,
				color: `oklch(94% 0.05 ${hue})`,
				boxShadow: `inset 0 0 0 1px oklch(58% 0.12 ${hue} / 0.4)`,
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
