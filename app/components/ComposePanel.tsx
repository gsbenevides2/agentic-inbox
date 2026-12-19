import RecipientInput from "~/components/RecipientInput";
// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Tooltip } from "@cloudflare/kumo";
import {
	EyeIcon,
	EyeSlashIcon,
	FileIcon,
	FloppyDiskIcon,
	ImageIcon,
	PaperclipIcon,
	PaperPlaneTiltIcon,
	TrashIcon,
	UploadSimpleIcon,
	WarningCircleIcon,
	XIcon,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState } from "react";
import { useParams } from "react-router";
import EmailEditor from "~/components/editor/EmailEditor";
import { MAX_ATTACHMENTS_BYTES, useComposeForm } from "~/hooks/useComposeForm";
import { SwapIcon } from "~/components/ui/Micro";
import { collapseVariants, EASE_OUT, springSnappy } from "~/lib/motion";
import { formatBytes } from "~/lib/utils";

function FieldRow({
	label,
	htmlFor,
	children,
}: {
	label: string;
	htmlFor: string;
	children: React.ReactNode;
}) {
	return (
		<div className="group/field relative flex min-h-11 items-center gap-3 border-b border-kumo-line px-4 md:px-6">
			{/* Linha de destaque do campo em foco */}
			<span className="pointer-events-none absolute inset-x-0 -bottom-px h-px origin-left scale-x-0 bg-kumo-brand transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-focus-within/field:scale-x-100" />
			<label htmlFor={htmlFor} className="w-14 shrink-0 text-[13px] text-kumo-subtle transition-colors group-focus-within/field:text-kumo-brand">
				{label}
			</label>
			<div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
		</div>
	);
}

const fieldInput =
	"h-10 w-full min-w-0 bg-transparent text-sm text-kumo-default placeholder:text-kumo-inactive focus:outline-none";

export default function ComposePanel() {
	const { mailboxId, folder } = useParams<{ mailboxId: string; folder: string }>();
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [isDragging, setIsDragging] = useState(false);
	const [sent, setSent] = useState(false);
	const dragDepth = useRef(0);

	const {
		to, setTo, cc, setCc, bcc, setBcc, showCcBcc, setShowCcBcc, subject, setSubject,
		body, setBody, format, setFormat, attachments, addFiles, removeAttachment, totalAttachmentBytes,
		trackOpens, setTrackOpens, error, setError, isSavingDraft, isSending, formTitle,
		handleSaveDraft, handleSend, closeCompose, closePanel,
	} = useComposeForm(mailboxId, folder);

	// Após o envio, mostra a animação de "enviado" antes de fechar o painel.
	const finishSend = () => {
		setSent(true);
		setTimeout(closePanel, 1100);
	};

	const onKeyDown = (e: React.KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
			e.preventDefault();
			handleSend(null, finishSend);
		}
	};

	return (
		<div
			className="relative flex h-full flex-col bg-kumo-base"
			onKeyDown={onKeyDown}
			onDragEnter={(e) => {
				if (!e.dataTransfer.types.includes("Files")) return;
				dragDepth.current += 1;
				setIsDragging(true);
			}}
			onDragOver={(e) => {
				if (e.dataTransfer.types.includes("Files")) e.preventDefault();
			}}
			onDragLeave={() => {
				dragDepth.current = Math.max(0, dragDepth.current - 1);
				if (dragDepth.current === 0) setIsDragging(false);
			}}
			onDrop={(e) => {
				if (!e.dataTransfer.files.length) return;
				e.preventDefault();
				dragDepth.current = 0;
				setIsDragging(false);
				addFiles(e.dataTransfer.files);
			}}
		>
			{/* Cabeçalho */}
			<div className="flex h-14 shrink-0 items-center justify-between border-b border-kumo-line px-4 md:px-6">
				<h2 className="text-[15px] font-semibold text-kumo-default">{formTitle}</h2>
				<Tooltip content="Fechar (o conteúdo não salvo será perdido)" side="bottom" asChild>
					<Button
						variant="ghost"
						shape="square"
						size="sm"
						icon={<XIcon size={18} />}
						onClick={closeCompose}
						disabled={isSending}
						aria-label="Fechar"
					/>
				</Tooltip>
			</div>

			<form
				onSubmit={(e) => handleSend(e, finishSend)}
				className="flex min-h-0 flex-1 flex-col"
				noValidate
			>
				<div className="min-h-0 flex-1 overflow-y-auto">
					<FieldRow label="Para" htmlFor="compose-to">
						<RecipientInput mailboxId={mailboxId!} value={to} onChange={setTo}
							id="compose-to"
							className={fieldInput}
							placeholder="nome@exemplo.com, outro@exemplo.com"
							
							
							autoComplete="email"
							autoFocus={!to}
						/>
						{!showCcBcc && (
							<button
								type="button"
								onClick={() => setShowCcBcc(true)}
								className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
							>
								Cc / Cco
							</button>
						)}
					</FieldRow>
					<AnimatePresence initial={false}>
					{showCcBcc && (
						<motion.div key="ccbcc" variants={collapseVariants} initial="initial" animate="animate" exit="exit" className="overflow-hidden">
							<FieldRow label="Cc" htmlFor="compose-cc">
								<RecipientInput mailboxId={mailboxId!} value={cc} onChange={setCc}
									id="compose-cc"
									className={fieldInput}
									placeholder="Separe vários endereços por vírgula"
									
									
								/>
							</FieldRow>
							<FieldRow label="Cco" htmlFor="compose-bcc">
								<RecipientInput mailboxId={mailboxId!} value={bcc} onChange={setBcc}
									id="compose-bcc"
									className={fieldInput}
									placeholder="Cópia oculta"
									
									
								/>
							</FieldRow>
						</motion.div>
					)}
					</AnimatePresence>
					<FieldRow label="Assunto" htmlFor="compose-subject">
						<input
							id="compose-subject"
							className={`${fieldInput} font-medium`}
							placeholder="Sobre o que é este e-mail?"
							value={subject}
							onChange={(e) => setSubject(e.target.value)}
						/>
					</FieldRow>

					<div className="space-y-3 p-4 md:px-6">
						<AnimatePresence initial={false}>
							{error && (
								<motion.div key="error" variants={collapseVariants} initial="initial" animate="animate" exit="exit" className="overflow-hidden">
									{/* A chave com a mensagem faz o alerta "tremer" a cada novo erro */}
									<div
										key={error}
										role="alert"
										className="flex animate-shake items-start gap-2.5 rounded-lg bg-kumo-danger/10 px-3 py-2.5 text-sm text-kumo-danger ring-1 ring-kumo-danger/25"
									>
										<WarningCircleIcon size={18} className="mt-px shrink-0" />
										<span className="flex-1">{error}</span>
										<button type="button" onClick={() => setError(null)} aria-label="Dispensar" className="opacity-70 hover:opacity-100">
											<XIcon size={14} />
										</button>
									</div>
								</motion.div>
							)}
						</AnimatePresence>

						<EmailEditor value={body} onChange={setBody} format={format} onFormatChange={setFormat} />

						<AnimatePresence initial={false}>
						{attachments.length > 0 && (
							<motion.div key="attachments" variants={collapseVariants} initial="initial" animate="animate" exit="exit" className="space-y-2 overflow-hidden">
								<div className="flex items-center justify-between text-xs text-kumo-subtle">
									<span>
										{attachments.length} anexo{attachments.length > 1 ? "s" : ""} · {formatBytes(totalAttachmentBytes)} de{" "}
										{formatBytes(MAX_ATTACHMENTS_BYTES)}
									</span>
								</div>
								<div className="flex flex-wrap gap-2">
									<AnimatePresence initial={false} mode="popLayout">
									{attachments.map((a) => (
										<motion.div
											key={a.id}
											layout
											initial={{ opacity: 0, scale: 0.8, y: 6 }}
											animate={{ opacity: 1, scale: 1, y: 0 }}
											exit={{ opacity: 0, scale: 0.8 }}
											transition={springSnappy}
											className="group flex max-w-[260px] items-center gap-2 rounded-lg bg-kumo-recessed py-1.5 pl-2.5 pr-1.5 ring-1 ring-kumo-line transition-colors hover:ring-kumo-interact"
										>
											{a.type.startsWith("image/") ? (
												<ImageIcon size={16} className="shrink-0 text-kumo-brand" />
											) : (
												<FileIcon size={16} className="shrink-0 text-kumo-subtle" />
											)}
											<span className="truncate text-[13px] text-kumo-default">{a.filename}</span>
											<span className="shrink-0 text-xs text-kumo-subtle">{formatBytes(a.size)}</span>
											<button
												type="button"
												onClick={() => removeAttachment(a.id)}
												className="rounded p-0.5 text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
												aria-label={`Remover ${a.filename}`}
											>
												<XIcon size={13} />
											</button>
										</motion.div>
									))}
									</AnimatePresence>
								</div>
							</motion.div>
						)}
						</AnimatePresence>
					</div>
				</div>

				{/* Rodapé */}
				<div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-kumo-line bg-kumo-recessed/50 px-4 py-3 md:px-6">
					<Button
						type="submit"
						variant="primary"
						loading={isSending}
						disabled={isSavingDraft || isSending}
						icon={
							<PaperPlaneTiltIcon
								size={15}
								weight="fill"
								className="transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover/send:-translate-y-0.5 group-hover/send:translate-x-0.5"
							/>
						}
						className="group/send px-4"
					>
						{isSending ? "Enviando…" : "Enviar"}
					</Button>
					<span className="hidden text-[11px] text-kumo-inactive lg:inline">Ctrl + Enter</span>

					<div className="mx-1 h-6 w-px bg-kumo-line" />

					<input
						ref={fileInputRef}
						type="file"
						multiple
						hidden
						onChange={(e) => {
							if (e.target.files) addFiles(e.target.files);
							e.target.value = "";
						}}
					/>
					<Tooltip content="Anexar arquivos" side="top" asChild>
						<Button
							type="button"
							variant="ghost"
							shape="square"
							icon={<PaperclipIcon size={18} className="transition-transform duration-300 group-hover/clip:-rotate-[20deg]" />}
							className="group/clip"
							onClick={() => fileInputRef.current?.click()}
							aria-label="Anexar arquivos"
						/>
					</Tooltip>

					<Tooltip
						content={
							trackOpens
								? "Rastreamento ativo: você será avisado quando o e-mail for aberto"
								: "Ativar rastreamento de abertura (pixel invisível)"
						}
						side="top"
						asChild
					>
						<button
							type="button"
							onClick={() => setTrackOpens(!trackOpens)}
							aria-pressed={trackOpens}
							className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-all duration-200 ${
								trackOpens
									? "bg-kumo-brand/15 text-kumo-brand ring-1 ring-kumo-brand/30"
									: "text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
							}`}
						>
							<SwapIcon id={trackOpens ? "on" : "off"}>
								{trackOpens ? <EyeIcon size={16} weight="bold" /> : <EyeSlashIcon size={16} />}
							</SwapIcon>
							<span className="hidden sm:inline">{trackOpens ? "Rastreando abertura" : "Rastrear abertura"}</span>
						</button>
					</Tooltip>

					<div className="ml-auto flex items-center gap-1">
						<Tooltip content="Salvar rascunho" side="top" asChild>
							<Button
								type="button"
								variant="ghost"
								shape="square"
								loading={isSavingDraft}
								disabled={isSending}
								icon={<FloppyDiskIcon size={18} />}
								onClick={handleSaveDraft}
								aria-label="Salvar rascunho"
							/>
						</Tooltip>
						<Tooltip content="Descartar" side="top" asChild>
							<Button
								type="button"
								variant="ghost"
								shape="square"
								icon={<TrashIcon size={18} />}
								onClick={closeCompose}
								disabled={isSending}
								aria-label="Descartar"
							/>
						</Tooltip>
					</div>
				</div>
			</form>

			<AnimatePresence>
				{isDragging && (
					<motion.div
						key="drop"
						initial={{ opacity: 0, scale: 0.98 }}
						animate={{ opacity: 1, scale: 1 }}
						exit={{ opacity: 0, scale: 0.98 }}
						transition={{ duration: 0.15, ease: EASE_OUT }}
						className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-kumo-brand bg-kumo-base/90 text-kumo-brand backdrop-blur-sm"
					>
						<span className="animate-float">
							<UploadSimpleIcon size={34} />
						</span>
						<span className="text-sm font-medium">Solte os arquivos para anexar</span>
					</motion.div>
				)}
			</AnimatePresence>

			{/* Animação de "enviado": o avião decola e aparece a confirmação */}
			<AnimatePresence>
				{sent && (
					<motion.div
						key="sent"
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						transition={{ duration: 0.2 }}
						className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-kumo-base/95 backdrop-blur-sm"
					>
						<div className="relative h-20 w-20">
							<motion.span
								className="absolute inset-0 flex items-center justify-center text-kumo-brand"
								initial={{ x: -40, y: 30, rotate: 0, opacity: 0, scale: 0.8 }}
								animate={{
									x: [-40, 0, 140],
									y: [30, 0, -120],
									rotate: [0, -8, -20],
									opacity: [0, 1, 0],
									scale: [0.8, 1.1, 0.7],
								}}
								transition={{ duration: 0.9, times: [0, 0.35, 1], ease: EASE_OUT }}
							>
								<PaperPlaneTiltIcon size={44} weight="fill" />
							</motion.span>
							<motion.span
								className="absolute inset-0 flex items-center justify-center rounded-full bg-kumo-success/15 text-kumo-success ring-1 ring-kumo-success/30"
								initial={{ scale: 0, opacity: 0 }}
								animate={{ scale: 1, opacity: 1 }}
								transition={{ delay: 0.45, type: "spring", stiffness: 420, damping: 18 }}
							>
								<svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden>
									<motion.path
										d="M5 12.5l4.5 4.5L19 7.5"
										stroke="currentColor"
										strokeWidth="2.4"
										strokeLinecap="round"
										strokeLinejoin="round"
										initial={{ pathLength: 0 }}
										animate={{ pathLength: 1 }}
										transition={{ delay: 0.6, duration: 0.35, ease: EASE_OUT }}
									/>
								</svg>
							</motion.span>
						</div>
						<motion.span
							initial={{ opacity: 0, y: 6 }}
							animate={{ opacity: 1, y: 0 }}
							transition={{ delay: 0.6, duration: 0.25 }}
							className="text-sm font-semibold text-kumo-default"
						>
							E-mail enviado
						</motion.span>
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
