import { Tooltip } from "@cloudflare/kumo";
import {
	CaretDownIcon,
	CheckCircleIcon,
	CheckIcon,
	ClockIcon,
	EyeIcon,
	EyeSlashIcon,
	RobotIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useChanged } from "~/components/ui/Micro";
import { collapseVariants, EASE_OUT } from "~/lib/motion";
import { formatFullDate, formatRelative } from "shared/dates";
import { useEmailTracking } from "~/queries/emails";
import type { DeliveryStatus, TrackingOpenEvent } from "~/types";

/** Identifica o cliente de e-mail a partir do User-Agent do pixel. */
export function describeClient(ua: string | null): string {
	if (!ua) return "Cliente desconhecido";
	if (/GoogleImageProxy|ggpht\.com/i.test(ua)) return "Gmail";
	if (/YahooMailProxy/i.test(ua)) return "Yahoo Mail";
	if (/Outlook|Microsoft Office|MSOffice|ms-office/i.test(ua)) return "Outlook";
	if (/Thunderbird/i.test(ua)) return "Thunderbird";
	if (/iPhone|iPad/i.test(ua) && !/Safari/i.test(ua)) return "Apple Mail (iOS)";
	if (/Macintosh/i.test(ua) && /AppleWebKit/i.test(ua) && !/Safari|Chrome/i.test(ua)) return "Apple Mail (macOS)";
	if (/Android/i.test(ua)) return "Android";
	if (/Edg\//i.test(ua)) return "Navegador Edge";
	if (/Firefox/i.test(ua)) return "Navegador Firefox";
	if (/Chrome/i.test(ua)) return "Navegador Chrome";
	if (/Safari/i.test(ua)) return "Navegador Safari";
	return "Outro cliente";
}

/** Selo compacto para a lista de enviados. */
export function TrackingBadge({
	status,
	trackOpens,
	openCount,
}: {
	status?: DeliveryStatus | null;
	trackOpens?: boolean;
	openCount?: number;
}) {
	const changed = useChanged(`${status}-${trackOpens}-${openCount}`);
	if (!status) return null;

	let icon: React.ReactNode;
	let label: string;
	let className: string;

	if (status === "pending") {
		icon = <ClockIcon size={13} />;
		label = "Enviando";
		className = "text-kumo-subtle";
	} else if (status === "failed") {
		icon = <WarningCircleIcon size={13} weight="fill" />;
		label = "Falhou";
		className = "text-kumo-danger";
	} else if (trackOpens && (openCount ?? 0) > 0) {
		icon = <EyeIcon size={13} weight="fill" />;
		label = openCount === 1 ? "Aberto" : `Aberto ${openCount}×`;
		className = "text-kumo-success";
	} else if (trackOpens) {
		icon = <EyeSlashIcon size={13} />;
		label = "Não aberto";
		className = "text-kumo-subtle";
	} else {
		icon = <CheckIcon size={13} weight="bold" />;
		label = "Enviado";
		className = "text-kumo-subtle";
	}

	const tooltip =
		status === "sent"
			? trackOpens
				? (openCount ?? 0) > 0
					? `Aceito para entrega e aberto ${openCount} vez(es)`
					: "Aceito para entrega. Aguardando abertura."
				: "Aceito para entrega pelo Cloudflare Email Service (sem rastreamento de abertura)"
			: label;

	return (
		<Tooltip content={tooltip} asChild>
			{/* A chave muda com o status/contagem: o selo "pula" a cada nova abertura */}
			<span
				key={`${status}-${trackOpens}-${openCount}`}
				className={`inline-flex shrink-0 ${changed ? "animate-bump" : ""} items-center gap-1 text-[11px] font-medium transition-colors ${className}`}
			>
				{icon}
				{label}
			</span>
		</Tooltip>
	);
}

function TimelineItem({
	icon,
	tone,
	title,
	detail,
	last,
}: {
	icon: React.ReactNode;
	tone: "success" | "brand" | "muted" | "danger";
	title: React.ReactNode;
	detail?: React.ReactNode;
	last?: boolean;
}) {
	const toneClass = {
		success: "bg-kumo-success/15 text-kumo-success ring-kumo-success/30",
		brand: "bg-kumo-brand/15 text-kumo-brand ring-kumo-brand/30",
		muted: "bg-kumo-fill text-kumo-subtle ring-kumo-line",
		danger: "bg-kumo-danger/15 text-kumo-danger ring-kumo-danger/30",
	}[tone];
	return (
		<motion.div
			initial={{ opacity: 0, x: -6 }}
			animate={{ opacity: 1, x: 0 }}
			transition={{ duration: 0.25, ease: EASE_OUT }}
			className="relative flex gap-3 pb-4 last:pb-0"
		>
			{!last && (
				<motion.div
					initial={{ scaleY: 0 }}
					animate={{ scaleY: 1 }}
					transition={{ duration: 0.4, ease: EASE_OUT, delay: 0.1 }}
					className="absolute left-[13px] top-7 bottom-0 w-px origin-top bg-kumo-line"
				/>
			)}
			<motion.div
				initial={{ scale: 0.6 }}
				animate={{ scale: 1 }}
				transition={{ type: "spring", stiffness: 500, damping: 22 }}
				className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-1 ${toneClass}`}
			>
				{icon}
			</motion.div>
			<div className="min-w-0 pt-0.5">
				<div className="text-[13px] font-medium text-kumo-default">{title}</div>
				{detail && <div className="mt-0.5 text-xs text-kumo-subtle">{detail}</div>}
			</div>
		</motion.div>
	);
}

function EventRow({ event }: { event: TrackingOpenEvent }) {
	return (
		<div className="flex items-center gap-3 px-3 py-2 text-xs">
			{event.suspicious ? (
				<Tooltip content="Provável pré-carregamento, robô ou scanner de segurança — não conta como abertura" asChild>
					<RobotIcon size={14} className="shrink-0 text-kumo-inactive" />
				</Tooltip>
			) : (
				<EyeIcon size={14} className="shrink-0 text-kumo-success" />
			)}
			<span className={`flex-1 truncate ${event.suspicious ? "text-kumo-inactive line-through decoration-kumo-inactive/50" : "text-kumo-strong"}`}>
				{describeClient(event.user_agent)}
				{event.country ? ` · ${event.country}` : ""}
			</span>
			<span className="shrink-0 tabular-nums text-kumo-subtle">{formatFullDate(event.opened_at)}</span>
		</div>
	);
}

/** Cartão de status de entrega e abertura, exibido nas mensagens enviadas. */
export function TrackingPanel({ mailboxId, emailId }: { mailboxId?: string; emailId: string }) {
	const { data: tracking, isLoading, isError } = useEmailTracking(mailboxId, emailId);
	const [showEvents, setShowEvents] = useState(false);

	if (isLoading) {
		return <div className="h-14 shimmer rounded-xl" />;
	}
	if (isError || !tracking) return null;

	const opened = tracking.open_count > 0;
	const suspiciousCount = tracking.events.filter((e) => e.suspicious).length;

	return (
		<div className="overflow-hidden rounded-xl bg-kumo-recessed ring-1 ring-kumo-line">
			<div className="flex items-center justify-between gap-3 border-b border-kumo-line px-4 py-2.5">
				<span className="text-xs font-semibold uppercase tracking-wider text-kumo-subtle">Status do envio</span>
				<TrackingBadge status={tracking.delivery_status} trackOpens={tracking.track_opens} openCount={tracking.open_count} />
			</div>
			<div className="px-4 py-3.5">
				{tracking.delivery_status === "failed" ? (
					<TimelineItem
						icon={<WarningCircleIcon size={14} weight="bold" />}
						tone="danger"
						title="Falha no envio"
						detail={tracking.error_message}
						last
					/>
				) : (
					<>
						<TimelineItem
							icon={tracking.delivery_status === "sent" ? <CheckCircleIcon size={14} weight="bold" /> : <ClockIcon size={14} />}
							tone={tracking.delivery_status === "sent" ? "success" : "muted"}
							title={tracking.delivery_status === "sent" ? "Aceito para entrega" : "Enviando…"}
							detail={
								tracking.sent_at ? (
									<>
										{formatFullDate(tracking.sent_at)} · Cloudflare Email Service
										{tracking.provider_message_id && (
											<span className="ml-1 font-mono text-[10px] text-kumo-inactive">#{tracking.provider_message_id.slice(0, 12)}</span>
										)}
									</>
								) : undefined
							}
							last={!tracking.track_opens}
						/>
						{tracking.track_opens && (
							<TimelineItem
								icon={opened ? <EyeIcon size={14} weight="bold" /> : <EyeSlashIcon size={14} />}
								tone={opened ? "brand" : "muted"}
								title={
									opened
										? `Aberto ${tracking.open_count === 1 ? "1 vez" : `${tracking.open_count} vezes`}`
										: "Ainda não aberto"
								}
								detail={
									opened ? (
										<>
											Primeira abertura {formatRelative(tracking.first_opened_at)} ({formatFullDate(tracking.first_opened_at)})
											{tracking.last_opened_at && tracking.open_count > 1 && <> · última {formatRelative(tracking.last_opened_at)}</>}
										</>
									) : (
										"Você será avisado quando o destinatário abrir a mensagem."
									)
								}
								last
							/>
						)}
					</>
				)}
			</div>

			{tracking.events.length > 0 && (
				<div className="border-t border-kumo-line">
					<button
						type="button"
						onClick={() => setShowEvents((v) => !v)}
						className="flex w-full items-center justify-between px-4 py-2 text-xs text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
					>
						<span>
							{tracking.events.length} registro{tracking.events.length > 1 ? "s" : ""} de acesso
							{suspiciousCount > 0 && ` · ${suspiciousCount} ignorado${suspiciousCount > 1 ? "s" : ""}`}
						</span>
						<CaretDownIcon size={12} className={`transition-transform duration-200 ${showEvents ? "rotate-180" : ""}`} />
					</button>
					<AnimatePresence initial={false}>
						{showEvents && (
							<motion.div variants={collapseVariants} initial="initial" animate="animate" exit="exit" className="overflow-hidden">
								<div className="max-h-56 divide-y divide-kumo-line overflow-y-auto border-t border-kumo-line">
									{tracking.events.map((ev) => (
										<EventRow key={ev.id} event={ev} />
									))}
								</div>
							</motion.div>
						)}
					</AnimatePresence>
				</div>
			)}

			{tracking.track_opens && (
				<p className="border-t border-kumo-line px-4 py-2 text-[11px] leading-relaxed text-kumo-inactive">
					A abertura é detectada por um pixel invisível. Clientes que bloqueiam imagens não são contados, e alguns
					(como o Apple Mail) podem pré-carregar a imagem.
				</p>
			)}
		</div>
	);
}
