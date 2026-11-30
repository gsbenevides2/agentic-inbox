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
import { useRef, useState } from "react";
import { useParams } from "react-router";
import EmailEditor from "~/components/editor/EmailEditor";
import { MAX_ATTACHMENTS_BYTES, useComposeForm } from "~/hooks/useComposeForm";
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
		<div className="flex min-h-11 items-center gap-3 border-b border-kumo-line px-4 md:px-6">
			<label htmlFor={htmlFor} className="w-14 shrink-0 text-[13px] text-kumo-subtle">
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
	const dragDepth = useRef(0);

	const {
		to, setTo, cc, setCc, bcc, setBcc, showCcBcc, setShowCcBcc, subject, setSubject,
		body, setBody, format, setFormat, attachments, addFiles, removeAttachment, totalAttachmentBytes,
		trackOpens, setTrackOpens, error, setError, isSavingDraft, isSending, formTitle,
		handleSaveDraft, handleSend, closeCompose, closePanel,
	} = useComposeForm(mailboxId, folder);

	const onKeyDown = (e: React.KeyboardEvent) => {
		if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
			e.preventDefault();
			handleSend(null, closePanel);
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
				onSubmit={(e) => handleSend(e, closePanel)}
				className="flex min-h-0 flex-1 flex-col"
				noValidate
			>
				<div className="min-h-0 flex-1 overflow-y-auto">
					<FieldRow label="Para" htmlFor="compose-to">
						<input
							id="compose-to"
							className={fieldInput}
							placeholder="nome@exemplo.com, outro@exemplo.com"
							value={to}
							onChange={(e) => setTo(e.target.value)}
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
					{showCcBcc && (
						<>
							<FieldRow label="Cc" htmlFor="compose-cc">
								<input
									id="compose-cc"
									className={fieldInput}
									placeholder="Separe vários endereços por vírgula"
									value={cc}
									onChange={(e) => setCc(e.target.value)}
								/>
							</FieldRow>
							<FieldRow label="Cco" htmlFor="compose-bcc">
								<input
									id="compose-bcc"
									className={fieldInput}
									placeholder="Cópia oculta"
									value={bcc}
									onChange={(e) => setBcc(e.target.value)}
								/>
							</FieldRow>
						</>
					)}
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
						{error && (
							<div className="flex items-start gap-2.5 rounded-lg bg-kumo-danger/10 px-3 py-2.5 text-sm text-kumo-danger ring-1 ring-kumo-danger/25">
								<WarningCircleIcon size={18} className="mt-px shrink-0" />
								<span className="flex-1">{error}</span>
								<button type="button" onClick={() => setError(null)} aria-label="Dispensar" className="opacity-70 hover:opacity-100">
									<XIcon size={14} />
								</button>
							</div>
						)}

						<EmailEditor value={body} onChange={setBody} format={format} onFormatChange={setFormat} />

						{attachments.length > 0 && (
							<div className="space-y-2">
								<div className="flex items-center justify-between text-xs text-kumo-subtle">
									<span>
										{attachments.length} anexo{attachments.length > 1 ? "s" : ""} · {formatBytes(totalAttachmentBytes)} de{" "}
										{formatBytes(MAX_ATTACHMENTS_BYTES)}
									</span>
								</div>
								<div className="flex flex-wrap gap-2">
									{attachments.map((a) => (
										<div
											key={a.id}
											className="group flex max-w-[260px] items-center gap-2 rounded-lg bg-kumo-recessed py-1.5 pl-2.5 pr-1.5 ring-1 ring-kumo-line"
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
										</div>
									))}
								</div>
							</div>
						)}
					</div>
				</div>

				{/* Rodapé */}
				<div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-kumo-line bg-kumo-recessed/50 px-4 py-3 md:px-6">
					<Button
						type="submit"
						variant="primary"
						loading={isSending}
						disabled={isSavingDraft || isSending}
						icon={<PaperPlaneTiltIcon size={15} weight="fill" />}
						className="px-4"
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
							icon={<PaperclipIcon size={18} />}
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
							className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors ${
								trackOpens
									? "bg-kumo-brand/15 text-kumo-brand ring-1 ring-kumo-brand/30"
									: "text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
							}`}
						>
							{trackOpens ? <EyeIcon size={16} weight="bold" /> : <EyeSlashIcon size={16} />}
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

			{isDragging && (
				<div className="pointer-events-none absolute inset-2 z-20 flex animate-fade-in flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-kumo-brand bg-kumo-base/90 text-kumo-brand">
					<UploadSimpleIcon size={32} />
					<span className="text-sm font-medium">Solte os arquivos para anexar</span>
				</div>
			)}
		</div>
	);
}
