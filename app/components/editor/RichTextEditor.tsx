// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { imagesFrom, imageToDataUrl } from "~/lib/image";
import {
	ArrowClockwiseIcon,
	ArrowCounterClockwiseIcon,
	CaretDownIcon,
	CodeIcon,
	CodeBlockIcon,
	EraserIcon,
	HighlighterIcon,
	ImageSquareIcon,
	LinkBreakIcon,
	LinkSimpleIcon,
	ListBulletsIcon,
	ListNumbersIcon,
	MinusIcon,
	QuotesIcon,
	TextAlignCenterIcon,
	TextAlignJustifyIcon,
	TextAlignLeftIcon,
	TextAlignRightIcon,
	TextAUnderlineIcon,
	TextBIcon,
	TextItalicIcon,
	TextStrikethroughIcon,
	TextUnderlineIcon,
} from "@phosphor-icons/react";
import { Color } from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import TiptapImage from "@tiptap/extension-image";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import { Placeholder } from "@tiptap/extensions";
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { isComplexHtml } from "~/lib/html";
import { RawHtml } from "./RawHtml";
import { inputClass } from "~/components/ui/Field";
import { ToolButton, ToolDivider, ToolbarPopover } from "./ToolbarPopover";

interface RichTextEditorProps {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	/** Barra de ferramentas reduzida (ex.: assinatura) */
	compact?: boolean;
	minHeight?: number;
	/** Foca o início do documento ao carregar conteúdo externo */
	autoFocusStart?: boolean;
	/**
	 * Chamado quando o usuário cola HTML com tabelas/estilos, que este editor
	 * descartaria. O pai deve abrir o conteúdo no modo HTML.
	 */
	onComplexPaste?: (html: string) => void;
}

const TEXT_COLORS = [
	{ label: "Padrão", value: null },
	{ label: "Cinza", value: "#6b7280" },
	{ label: "Vermelho", value: "#dc2626" },
	{ label: "Laranja", value: "#ea580c" },
	{ label: "Amarelo", value: "#ca8a04" },
	{ label: "Verde", value: "#16a34a" },
	{ label: "Azul", value: "#2563eb" },
	{ label: "Roxo", value: "#7c3aed" },
	{ label: "Rosa", value: "#db2777" },
];

const HIGHLIGHT_COLORS = [
	{ label: "Nenhum", value: null },
	{ label: "Amarelo", value: "#fef08a" },
	{ label: "Verde", value: "#bbf7d0" },
	{ label: "Azul", value: "#bfdbfe" },
	{ label: "Rosa", value: "#fbcfe8" },
	{ label: "Laranja", value: "#fed7aa" },
	{ label: "Roxo", value: "#ddd6fe" },
];

const BLOCK_TYPES = [
	{ id: "paragraph", label: "Texto normal", className: "text-sm" },
	{ id: "h1", label: "Título 1", className: "text-lg font-bold" },
	{ id: "h2", label: "Título 2", className: "text-base font-semibold" },
	{ id: "h3", label: "Título 3", className: "text-sm font-semibold" },
	{ id: "blockquote", label: "Citação", className: "text-sm italic text-kumo-subtle" },
	{ id: "codeBlock", label: "Bloco de código", className: "font-mono text-xs" },
] as const;

type BlockId = (typeof BLOCK_TYPES)[number]["id"];

function applyBlock(editor: Editor, id: BlockId) {
	const chain = editor.chain().focus();
	switch (id) {
		case "paragraph":
			chain.setParagraph().run();
			break;
		case "h1":
			chain.toggleHeading({ level: 1 }).run();
			break;
		case "h2":
			chain.toggleHeading({ level: 2 }).run();
			break;
		case "h3":
			chain.toggleHeading({ level: 3 }).run();
			break;
		case "blockquote":
			chain.toggleBlockquote().run();
			break;
		case "codeBlock":
			chain.toggleCodeBlock().run();
			break;
	}
}

function UrlForm({
	label,
	initial,
	placeholder,
	submitLabel,
	onSubmit,
	onRemove,
	extra,
}: {
	label: string;
	initial: string;
	placeholder: string;
	submitLabel: string;
	onSubmit: (url: string, extra?: string) => void;
	onRemove?: () => void;
	extra?: { label: string; placeholder: string };
}) {
	const [url, setUrl] = useState(initial);
	const [extraValue, setExtraValue] = useState("");
	const submit = (e: FormEvent) => {
		e.preventDefault();
		e.stopPropagation();
		onSubmit(url.trim(), extraValue.trim());
	};
	return (
		<form onSubmit={submit} className="space-y-2 p-1">
			<label className="block text-xs font-medium text-kumo-subtle">{label}</label>
			<input
				autoFocus
				className={inputClass}
				value={url}
				placeholder={placeholder}
				onChange={(e) => setUrl(e.target.value)}
			/>
			{extra && (
				<input
					className={inputClass}
					value={extraValue}
					placeholder={extra.placeholder}
					aria-label={extra.label}
					onChange={(e) => setExtraValue(e.target.value)}
				/>
			)}
			<div className="flex items-center justify-end gap-2 pt-1">
				{onRemove && (
					<button
						type="button"
						onClick={onRemove}
						className="mr-auto rounded-md px-2 py-1 text-xs text-kumo-danger hover:bg-kumo-danger/10"
					>
						Remover
					</button>
				)}
				<button
					type="submit"
					disabled={!url.trim()}
					className="rounded-md bg-kumo-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-kumo-brand-hover disabled:opacity-50"
				>
					{submitLabel}
				</button>
			</div>
		</form>
	);
}

function normalizeUrl(url: string): string {
	if (!url) return url;
	if (/^(https?:|mailto:|tel:|#|\/)/i.test(url)) return url;
	if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url)) return `mailto:${url}`;
	return `https://${url}`;
}

function ColorGrid({
	colors,
	current,
	onPick,
	swatch,
}: {
	colors: { label: string; value: string | null }[];
	current: string | null;
	onPick: (value: string | null) => void;
	swatch: "text" | "bg";
}) {
	return (
		<div className="grid grid-cols-5 gap-1.5 p-1">
			{colors.map((c) => (
				<button
					key={c.label}
					type="button"
					title={c.label}
					aria-label={c.label}
					onMouseDown={(e) => e.preventDefault()}
					onClick={() => onPick(c.value)}
					className={`flex h-8 w-8 items-center justify-center rounded-md ring-1 transition hover:scale-105 ${
						(current ?? null) === c.value ? "ring-2 ring-kumo-brand" : "ring-kumo-line"
					}`}
					style={swatch === "bg" && c.value ? { background: c.value } : { background: "var(--color-kumo-base)" }}
				>
					{swatch === "text" ? (
						<span className="text-sm font-bold" style={{ color: c.value ?? "var(--text-color-kumo-default)" }}>
							A
						</span>
					) : !c.value ? (
						<span className="text-xs text-kumo-subtle">∅</span>
					) : null}
				</button>
			))}
		</div>
	);
}

function Toolbar({ editor, compact }: { editor: Editor; compact?: boolean }) {
	// Re-renderiza a barra quando o estado de seleção/formatação muda.
	const state = useEditorState({
		editor,
		selector: ({ editor: e }) => ({
			bold: e.isActive("bold"),
			italic: e.isActive("italic"),
			underline: e.isActive("underline"),
			strike: e.isActive("strike"),
			code: e.isActive("code"),
			link: e.isActive("link"),
			linkHref: (e.getAttributes("link").href as string | undefined) ?? "",
			bulletList: e.isActive("bulletList"),
			orderedList: e.isActive("orderedList"),
			color: (e.getAttributes("textStyle").color as string | undefined) ?? null,
			highlight: (e.getAttributes("highlight").color as string | undefined) ?? null,
			align: (["center", "right", "justify"] as const).find((a) => e.isActive({ textAlign: a })) ?? "left",
			block: (e.isActive("heading", { level: 1 })
				? "h1"
				: e.isActive("heading", { level: 2 })
					? "h2"
					: e.isActive("heading", { level: 3 })
						? "h3"
						: e.isActive("blockquote")
							? "blockquote"
							: e.isActive("codeBlock")
								? "codeBlock"
								: "paragraph") as BlockId,
			canUndo: e.can().undo(),
			canRedo: e.can().redo(),
		}),
	});

	const currentBlock = BLOCK_TYPES.find((b) => b.id === state.block) ?? BLOCK_TYPES[0];
	const AlignIcon = {
		left: TextAlignLeftIcon,
		center: TextAlignCenterIcon,
		right: TextAlignRightIcon,
		justify: TextAlignJustifyIcon,
	}[state.align] ?? TextAlignLeftIcon;

	return (
		<div className="flex flex-wrap items-center gap-0.5 border-b border-kumo-line bg-kumo-recessed/70 px-1.5 py-1">
			{!compact && (
				<>
					<ToolbarPopover
						width={200}
						trigger={({ toggle, open }) => (
							<button
								type="button"
								onMouseDown={(e) => e.preventDefault()}
								onClick={toggle}
								className={`inline-flex h-8 w-[132px] items-center justify-between gap-1 rounded-md px-2 text-[13px] text-kumo-strong transition-colors hover:bg-kumo-tint ${open ? "bg-kumo-tint" : ""}`}
							>
								<span className="truncate">{currentBlock.label}</span>
								<CaretDownIcon size={12} />
							</button>
						)}
					>
						{(close) => (
							<div className="space-y-0.5">
								{BLOCK_TYPES.map((b) => (
									<button
										key={b.id}
										type="button"
										onMouseDown={(e) => e.preventDefault()}
										onClick={() => {
											applyBlock(editor, b.id);
											close();
										}}
										className={`flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-kumo-default hover:bg-kumo-tint ${b.className} ${
											b.id === state.block ? "bg-kumo-tint" : ""
										}`}
									>
										{b.label}
									</button>
								))}
							</div>
						)}
					</ToolbarPopover>
					<ToolDivider />
				</>
			)}

			<ToolButton label="Negrito" shortcut="Ctrl+B" icon={<TextBIcon size={16} weight="bold" />} active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()} />
			<ToolButton label="Itálico" shortcut="Ctrl+I" icon={<TextItalicIcon size={16} />} active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()} />
			<ToolButton label="Sublinhado" shortcut="Ctrl+U" icon={<TextUnderlineIcon size={16} />} active={state.underline} onClick={() => editor.chain().focus().toggleUnderline().run()} />
			{!compact && (
				<>
					<ToolButton label="Tachado" icon={<TextStrikethroughIcon size={16} />} active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()} />
					<ToolButton label="Código" icon={<CodeIcon size={16} />} active={state.code} onClick={() => editor.chain().focus().toggleCode().run()} />
				</>
			)}

			<ToolDivider />

			<ToolbarPopover
				width={210}
				trigger={({ toggle, open }) => (
					<ToolButton
						label="Cor do texto"
						icon={
							<span className="relative">
								<TextAUnderlineIcon size={16} />
								<span
									className="absolute -bottom-0.5 left-0 right-0 h-[3px] rounded-full"
									style={{ background: state.color ?? "currentColor" }}
								/>
							</span>
						}
						active={open}
						onClick={toggle}
					/>
				)}
			>
				{(close) => (
					<ColorGrid
						colors={TEXT_COLORS}
						current={state.color}
						swatch="text"
						onPick={(v) => {
							if (v) editor.chain().focus().setColor(v).run();
							else editor.chain().focus().unsetColor().run();
							close();
						}}
					/>
				)}
			</ToolbarPopover>
			<ToolbarPopover
				width={210}
				trigger={({ toggle, open }) => (
					<ToolButton label="Realce" icon={<HighlighterIcon size={16} />} active={open || !!state.highlight} onClick={toggle} />
				)}
			>
				{(close) => (
					<ColorGrid
						colors={HIGHLIGHT_COLORS}
						current={state.highlight}
						swatch="bg"
						onPick={(v) => {
							if (v) editor.chain().focus().setHighlight({ color: v }).run();
							else editor.chain().focus().unsetHighlight().run();
							close();
						}}
					/>
				)}
			</ToolbarPopover>

			<ToolbarPopover
				width={176}
				trigger={({ toggle, open }) => (
					<ToolButton label="Alinhamento" icon={<AlignIcon size={16} />} active={open} onClick={toggle} />
				)}
			>
				{(close) => (
					<div className="flex gap-1">
						{(
							[
								["left", "À esquerda", TextAlignLeftIcon],
								["center", "Centralizado", TextAlignCenterIcon],
								["right", "À direita", TextAlignRightIcon],
								["justify", "Justificado", TextAlignJustifyIcon],
							] as const
						).map(([value, label, Icon]) => (
							<ToolButton
								key={value}
								label={label}
								icon={<Icon size={16} />}
								active={state.align === value}
								onClick={() => {
									editor.chain().focus().setTextAlign(value).run();
									close();
								}}
							/>
						))}
					</div>
				)}
			</ToolbarPopover>

			<ToolDivider />

			<ToolButton label="Lista com marcadores" icon={<ListBulletsIcon size={16} />} active={state.bulletList} onClick={() => editor.chain().focus().toggleBulletList().run()} />
			<ToolButton label="Lista numerada" icon={<ListNumbersIcon size={16} />} active={state.orderedList} onClick={() => editor.chain().focus().toggleOrderedList().run()} />
			{!compact && (
				<>
					<ToolButton label="Citação" icon={<QuotesIcon size={16} />} active={state.block === "blockquote"} onClick={() => editor.chain().focus().toggleBlockquote().run()} />
					<ToolButton label="Bloco de código" icon={<CodeBlockIcon size={16} />} active={state.block === "codeBlock"} onClick={() => editor.chain().focus().toggleCodeBlock().run()} />
				</>
			)}

			<ToolDivider />

			<ToolbarPopover
				width={280}
				trigger={({ toggle, open }) => (
					<ToolButton label="Link" icon={<LinkSimpleIcon size={16} />} active={open || state.link} onClick={toggle} />
				)}
			>
				{(close) => (
					<UrlForm
						label={state.link ? "Editar link" : "Inserir link"}
						initial={state.linkHref}
						placeholder="https://exemplo.com ou e-mail"
						submitLabel={state.link ? "Atualizar" : "Inserir"}
						onSubmit={(url) => {
							const href = normalizeUrl(url);
							const { empty } = editor.state.selection;
							if (empty && !state.link) {
								editor.chain().focus().insertContent(`<a href="${href.replace(/"/g, "&quot;")}">${href.replace(/</g, "&lt;")}</a> `).run();
							} else {
								editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
							}
							close();
						}}
						onRemove={
							state.link
								? () => {
										editor.chain().focus().extendMarkRange("link").unsetLink().run();
										close();
									}
								: undefined
						}
					/>
				)}
			</ToolbarPopover>
			{state.link && (
				<ToolButton label="Remover link" icon={<LinkBreakIcon size={16} />} onClick={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()} />
			)}
			<ToolbarPopover
				width={280}
				trigger={({ toggle, open }) => (
					<ToolButton label="Imagem por URL" icon={<ImageSquareIcon size={16} />} active={open} onClick={toggle} />
				)}
			>
				{(close) => (
					<UrlForm
						label="Inserir imagem (URL pública)"
						initial=""
						placeholder="https://exemplo.com/imagem.png"
						submitLabel="Inserir"
						extra={{ label: "Texto alternativo", placeholder: "Texto alternativo (opcional)" }}
						onSubmit={(url, alt) => {
							editor.chain().focus().setImage({ src: normalizeUrl(url), alt: alt || undefined }).run();
							close();
						}}
					/>
				)}
			</ToolbarPopover>
			{!compact && (
				<ToolButton label="Linha horizontal" icon={<MinusIcon size={16} />} onClick={() => editor.chain().focus().setHorizontalRule().run()} />
			)}
			<ToolButton
				label="Limpar formatação"
				icon={<EraserIcon size={16} />}
				onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
			/>

			<div className="ml-auto flex items-center">
				<ToolButton label="Desfazer" shortcut="Ctrl+Z" icon={<ArrowCounterClockwiseIcon size={16} />} disabled={!state.canUndo} onClick={() => editor.chain().focus().undo().run()} />
				<ToolButton label="Refazer" shortcut="Ctrl+Shift+Z" icon={<ArrowClockwiseIcon size={16} />} disabled={!state.canRedo} onClick={() => editor.chain().focus().redo().run()} />
			</div>
		</div>
	);
}

export default function RichTextEditor({
	value,
	onChange,
	placeholder = "Escreva sua mensagem…",
	compact = false,
	minHeight = 220,
	autoFocusStart = true,
	onComplexPaste,
}: RichTextEditorProps) {
	const complexPasteRef = useRef(onComplexPaste);
	complexPasteRef.current = onComplexPaste;
	const editor = useEditor({
		immediatelyRender: false,
		extensions: [
			StarterKit.configure({
				heading: { levels: [1, 2, 3] },
				link: {
					openOnClick: false,
					autolink: true,
					defaultProtocol: "https",
					HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" },
				},
			}),
			TextAlign.configure({ types: ["heading", "paragraph"] }),
			TiptapImage.configure({ inline: false }),
			TextStyle,
			Color,
			Highlight.configure({ multicolor: true }),
			Placeholder.configure({ placeholder }),
			RawHtml,
		],
		content: value,
		editorProps: {
			handlePaste: (view, event) => {
				// Imagem na área de transferência (print, cópia de imagem): entra no corpo e vira anexo embutido ao enviar.
				const imgs = imagesFrom(event.clipboardData?.files);
				if (imgs.length) {
					event.preventDefault();
					for (const f of imgs) {
						imageToDataUrl(f, 1600).then((src) => {
							const node = view.state.schema.nodes.image?.create({ src });
							if (node) view.dispatch(view.state.tr.replaceSelectionWith(node));
						});
					}
					return true;
				}
				if (!complexPasteRef.current) return false;
				const text = event.clipboardData?.getData("text/plain") ?? "";
				const html = event.clipboardData?.getData("text/html") ?? "";
				// Código HTML colado como texto, ou conteúdo copiado já renderizado com tabelas/estilos.
				const source = /^\s*<(?:!doctype|html|body|table|div|style|center)\b/i.test(text) && isComplexHtml(text)
					? text
					: /<(?:table|style|center|font)\b/i.test(html)
						? html
						: "";
				if (!source) return false;
				event.preventDefault();
				complexPasteRef.current(source);
				return true;
			},
			attributes: {
				class: "px-4 py-3 focus:outline-none",
				style: `min-height:${minHeight}px`,
			},
		},
		onUpdate: ({ editor: e }) => {
			onChange(e.isEmpty ? "" : e.getHTML());
		},
	});

	// Sincroniza conteúdo externo (ex.: abrir rascunho, trocar de modo).
	useEffect(() => {
		if (!editor || editor.isDestroyed) return;
		const current = editor.isEmpty ? "" : editor.getHTML();
		if (value === current) return;
		// emitUpdate: devolve ao pai o HTML normalizado pelo editor (o que será enviado).
		editor.commands.setContent(value || "", { emitUpdate: true });
		if (!autoFocusStart) return;
		const rafId = requestAnimationFrame(() => {
			if (!editor.isDestroyed) editor.commands.focus("start");
		});
		return () => cancelAnimationFrame(rafId);
	}, [value, editor, autoFocusStart]);

	if (!editor) {
		return <div className="shimmer rounded-xl" style={{ minHeight: minHeight + 42 }} />;
	}

	return (
		<div className="flex h-full flex-col overflow-hidden">
			<Toolbar editor={editor} compact={compact} />
			<div className="min-h-0 flex-1 cursor-text overflow-y-auto" onClick={() => editor.chain().focus().run()}>
				<EditorContent editor={editor} />
			</div>
		</div>
	);
}
