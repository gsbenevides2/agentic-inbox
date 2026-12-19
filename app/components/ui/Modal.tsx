import { Button, Dialog } from "@cloudflare/kumo";
import { XIcon } from "@phosphor-icons/react";
import type { FormEvent, ReactNode } from "react";

type Tone = "brand" | "danger" | "neutral";

const TONE_CLASSES: Record<Tone, string> = {
	brand: "bg-kumo-brand/15 text-kumo-brand ring-kumo-brand/30",
	danger: "bg-kumo-danger/15 text-kumo-danger ring-kumo-danger/30",
	neutral: "bg-kumo-fill text-kumo-strong ring-kumo-line",
};

const WIDTHS = {
	sm: "sm:w-[420px]",
	md: "sm:w-[520px]",
	lg: "sm:w-[720px]",
	xl: "sm:w-[960px]",
} as const;

interface ModalProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
	description?: ReactNode;
	icon?: ReactNode;
	tone?: Tone;
	width?: keyof typeof WIDTHS;
	children?: ReactNode;
	footer?: ReactNode;
	/** Quando informado, corpo e rodapé ficam dentro de um <form>. */
	onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
	bodyClassName?: string;
}

/**
 * Diálogo padrão do app: cabeçalho com ícone, título e descrição,
 * corpo com espaçamento consistente e rodapé destacado para as ações.
 */
export default function Modal({
	open,
	onOpenChange,
	title,
	description,
	icon,
	tone = "brand",
	width = "sm",
	children,
	footer,
	onSubmit,
	bodyClassName = "",
}: ModalProps) {
	const content = (
		<>
			{children && <div className={`px-6 pb-5 ${bodyClassName}`}>{children}</div>}
			{footer && (
				<div className="flex flex-col-reverse gap-2 border-t border-kumo-line bg-kumo-recessed/60 px-6 py-4 sm:flex-row sm:justify-end">
					{footer}
				</div>
			)}
		</>
	);

	return (
		<Dialog.Root open={open} onOpenChange={onOpenChange}>
			<Dialog
				size="base"
				className={`z-[80] w-full ${WIDTHS[width]} !min-w-0 p-0 ring-1 ring-kumo-line shadow-2xl shadow-black/50`}
			>
				<div className="flex items-start gap-4 px-6 pt-6 pb-5">
					{icon && (
						<div
							className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${TONE_CLASSES[tone]}`}
						>
							{icon}
						</div>
					)}
					<div className="min-w-0 flex-1 pt-0.5">
						<Dialog.Title className="text-[15px] font-semibold leading-6 text-kumo-default">
							{title}
						</Dialog.Title>
						{description && (
							<Dialog.Description className="mt-1 text-sm leading-relaxed text-kumo-subtle">
								{description}
							</Dialog.Description>
						)}
					</div>
					<Dialog.Close
						render={(props) => (
							<Button
								{...props}
								variant="ghost"
								shape="square"
								size="sm"
								icon={<XIcon size={16} />}
								aria-label="Fechar"
								className="-mr-2 -mt-1 shrink-0"
							/>
						)}
					/>
				</div>
				{onSubmit ? <form onSubmit={onSubmit}>{content}</form> : content}
			</Dialog>
		</Dialog.Root>
	);
}
