// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Tooltip } from "@cloudflare/kumo";
import {
	ArchiveIcon,
	ArrowBendDoubleUpLeftIcon,
	ArrowBendUpLeftIcon,
	ArrowBendUpRightIcon,
	ArrowLeftIcon,
	CodeIcon,
	EnvelopeOpenIcon,
	EnvelopeSimpleIcon,
	FolderSimpleIcon,
	MoonIcon,
	PaperPlaneTiltIcon,
	PencilSimpleIcon,
	SunIcon,
	TrashIcon,
	XIcon,
} from "@phosphor-icons/react";
import { Folders, getFolderDisplayName } from "shared/folders";
import { ToolbarPopover } from "~/components/editor/ToolbarPopover";
import { useEmailTheme } from "~/hooks/useEmailTheme";
import { StarButton, SwapIcon } from "~/components/ui/Micro";
import type { Email, Folder } from "~/types";

interface EmailPanelToolbarProps {
	email: Email;
	isDraftFolder: boolean;
	isTrash: boolean;
	isSending: boolean;
	moveToFolders: Folder[];
	onBack: () => void;
	onSendDraft: () => void;
	onEditDraft: () => void;
	onReply: () => void;
	onReplyAll: () => void;
	onForward: () => void;
	onToggleStar: () => void;
	onToggleRead: () => void;
	onMove: (folderId: string) => void;
	onViewSource: () => void;
	onDelete: () => void;
}

function IconAction({
	label,
	icon,
	onClick,
	className = "",
}: {
	label: string;
	icon: React.ReactNode;
	onClick: () => void;
	className?: string;
}) {
	return (
		<Tooltip content={label} side="bottom" asChild>
			<Button variant="ghost" shape="square" size="sm" icon={icon} onClick={onClick} aria-label={label} className={className} />
		</Tooltip>
	);
}

export default function EmailPanelToolbar({
	email,
	isDraftFolder,
	isTrash,
	isSending,
	moveToFolders,
	onBack,
	onSendDraft,
	onEditDraft,
	onReply,
	onReplyAll,
	onForward,
	onToggleStar,
	onToggleRead,
	onMove,
	onViewSource,
	onDelete,
}: EmailPanelToolbarProps) {
	const { theme, toggle } = useEmailTheme();

	return (
		<div className="flex h-14 shrink-0 items-center gap-1 border-b border-kumo-line px-2 md:px-3">
			<IconAction label="Voltar" icon={<ArrowLeftIcon size={18} />} onClick={onBack} className="shrink-0 md:hidden" />

			{isDraftFolder ? (
				<div className="flex items-center gap-1.5">
					<Button variant="primary" size="sm" icon={<PaperPlaneTiltIcon size={15} weight="fill" />} onClick={onSendDraft} loading={isSending}>
						{isSending ? "Enviando…" : "Enviar"}
					</Button>
					<Button variant="secondary" size="sm" icon={<PencilSimpleIcon size={15} />} onClick={onEditDraft}>
						Editar
					</Button>
				</div>
			) : (
				<>
					<IconAction label="Responder" icon={<ArrowBendUpLeftIcon size={18} />} onClick={onReply} />
					<IconAction label="Responder a todos" icon={<ArrowBendDoubleUpLeftIcon size={18} />} onClick={onReplyAll} />
					<IconAction label="Encaminhar" icon={<ArrowBendUpRightIcon size={18} />} onClick={onForward} />
				</>
			)}

			<div className="mx-1 h-5 w-px bg-kumo-line" />

			{!isDraftFolder && email.folder_id !== Folders.ARCHIVE && (
				<IconAction label="Arquivar" icon={<ArchiveIcon size={18} />} onClick={() => onMove(Folders.ARCHIVE)} />
			)}
			<Tooltip content={email.starred ? "Remover estrela" : "Marcar com estrela"} side="bottom" asChild>
				<span className="inline-flex h-[26px] w-[26px] items-center justify-center">
					<StarButton starred={email.starred} onToggle={onToggleStar} size={18} className={email.starred ? "" : "!text-kumo-default hover:!text-kumo-warning"} />
				</span>
			</Tooltip>
			<IconAction
				label={email.read ? "Marcar como não lido" : "Marcar como lido"}
				icon={
					<SwapIcon id={email.read ? "read" : "unread"}>
						{email.read ? <EnvelopeSimpleIcon size={18} /> : <EnvelopeOpenIcon size={18} />}
					</SwapIcon>
				}
				onClick={onToggleRead}
			/>

			<ToolbarPopover
				width={200}
				trigger={({ toggle: open }) => (
					<IconAction label="Mover para…" icon={<FolderSimpleIcon size={18} />} onClick={open} />
				)}
			>
				{(close) => (
					<div>
						<div className="px-2 pb-1.5 pt-0.5 text-[11px] font-semibold uppercase tracking-wider text-kumo-inactive">Mover para</div>
						{moveToFolders.map((f) => (
							<button
								key={f.id}
								type="button"
								className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-kumo-default hover:bg-kumo-tint"
								onClick={() => {
									onMove(f.id);
									close();
								}}
							>
								<FolderSimpleIcon size={14} className="text-kumo-subtle" />
								{Object.values(Folders).includes(f.id as never) ? getFolderDisplayName(f.id) : f.name}
							</button>
						))}
					</div>
				)}
			</ToolbarPopover>

			<div className="ml-auto flex items-center gap-0.5">
				<IconAction
					label={theme === "dark" ? "Ver mensagem original (clara)" : "Adaptar mensagem ao tema escuro"}
					icon={<SwapIcon id={theme}>{theme === "dark" ? <SunIcon size={18} /> : <MoonIcon size={18} />}</SwapIcon>}
					onClick={toggle}
				/>
				<IconAction label="Ver cabeçalhos" icon={<CodeIcon size={18} />} onClick={onViewSource} />
				<IconAction
					label={isTrash ? "Excluir definitivamente" : isDraftFolder ? "Descartar rascunho" : "Mover para a lixeira"}
					icon={<TrashIcon size={18} />}
					onClick={onDelete}
				/>
				<IconAction label="Fechar" icon={<XIcon size={18} />} onClick={onBack} className="hidden md:inline-flex" />
			</div>
		</div>
	);
}
