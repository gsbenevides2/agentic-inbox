// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Tooltip } from "@cloudflare/kumo";
import { CheckIcon, EnvelopeOpenIcon, EnvelopeSimpleIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import type { MouseEvent } from "react";

/** Caixa de seleção quadrada usada nas linhas e na barra de ações. */
export function SelectCheckbox({
	checked,
	onToggle,
	label,
	className = "",
}: {
	checked: boolean;
	onToggle: (e: MouseEvent<HTMLButtonElement>) => void;
	label: string;
	className?: string;
}) {
	return (
		<button
			type="button"
			role="checkbox"
			aria-checked={checked}
			aria-label={label}
			onClick={onToggle}
			className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumo-brand/60 ${
				checked
					? "border-kumo-brand bg-kumo-brand text-white"
					: "border-kumo-line bg-kumo-base hover:border-kumo-brand"
			} ${className}`}
		>
			{checked && <CheckIcon size={11} weight="bold" />}
		</button>
	);
}

/**
 * Barra que substitui o cabeçalho da lista enquanto há itens selecionados.
 * A ação de excluir é controlada por quem usa: `deleteLabel` descreve o efeito.
 */
export function BulkActionBar({
	count,
	allSelected,
	onToggleAll,
	onMarkRead,
	onMarkUnread,
	onDelete,
	deleteLabel,
	onClear,
	busy = false,
}: {
	count: number;
	allSelected: boolean;
	onToggleAll: () => void;
	onMarkRead: () => void;
	onMarkUnread: () => void;
	onDelete: () => void;
	deleteLabel: string;
	onClear: () => void;
	busy?: boolean;
}) {
	return (
		<div
			role="toolbar"
			aria-label="Ações em lote"
			className="flex h-14 shrink-0 items-center gap-3 border-b border-kumo-line bg-kumo-brand/5 px-4 md:px-5"
		>
			<SelectCheckbox
				checked={allSelected}
				onToggle={onToggleAll}
				label={allSelected ? "Desmarcar todos" : "Selecionar todos"}
			/>
			<span className="truncate text-[13.5px] font-medium tabular-nums text-kumo-default">
				{count} selecionado{count !== 1 ? "s" : ""}
			</span>
			<div className="ml-auto flex items-center gap-0.5">
				<BulkIconButton label="Marcar como lido" icon={<EnvelopeOpenIcon size={17} />} onClick={onMarkRead} disabled={busy} />
				<BulkIconButton label="Marcar como não lido" icon={<EnvelopeSimpleIcon size={17} />} onClick={onMarkUnread} disabled={busy} />
				<BulkIconButton label={deleteLabel} icon={<TrashIcon size={17} />} onClick={onDelete} disabled={busy} danger />
				<BulkIconButton label="Cancelar seleção" icon={<XIcon size={17} />} onClick={onClear} disabled={busy} />
			</div>
		</div>
	);
}

function BulkIconButton({
	label,
	icon,
	onClick,
	disabled,
	danger,
}: {
	label: string;
	icon: React.ReactNode;
	onClick: () => void;
	disabled?: boolean;
	danger?: boolean;
}) {
	return (
		<Tooltip content={label} side="bottom" asChild>
			<Button
				variant="ghost"
				shape="square"
				size="sm"
				icon={icon}
				onClick={onClick}
				disabled={disabled}
				aria-label={label}
				className={danger ? "hover:!text-kumo-danger" : undefined}
			/>
		</Tooltip>
	);
}
