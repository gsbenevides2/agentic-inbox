import { Button, Tooltip } from "@cloudflare/kumo";
import {
	CodeIcon,
	ColumnsIcon,
	DesktopIcon,
	ArrowsInSimpleIcon,
	ArrowsOutSimpleIcon,
	DeviceMobileIcon,
	EyeIcon,
	FileHtmlIcon,
	MoonIcon,
	SunIcon,
	TextAaIcon,
	WarningIcon,
} from "@phosphor-icons/react";
import { motion } from "motion/react";
import { lazy, Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { EASE_OUT } from "~/lib/motion";
import EmailIframe, { type EmailRenderTheme } from "~/components/EmailIframe";
import { SegmentedControl } from "~/components/ui/Field";
import Modal from "~/components/ui/Modal";
import { type BodyFormat, formatHtml, HTML_STARTER_TEMPLATE, isComplexHtml } from "~/lib/html";
import RichTextEditor from "./RichTextEditor";

const HtmlCodeEditor = lazy(() => import("./HtmlCodeEditor"));

type HtmlView = "code" | "split" | "preview";

interface EmailEditorProps {
	value: string;
	onChange: (value: string) => void;
	format: BodyFormat;
	onFormatChange: (format: BodyFormat) => void;
	placeholder?: string;
}

function IconToggle({
	label,
	active,
	onClick,
	children,
}: {
	label: string;
	active: boolean;
	onClick: () => void;
	children: React.ReactNode;
}) {
	return (
		<Tooltip content={label} side="bottom" asChild>
			<button
				type="button"
				aria-label={label}
				aria-pressed={active}
				onClick={onClick}
				className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
					active ? "bg-kumo-fill text-kumo-default ring-1 ring-kumo-line" : "text-kumo-subtle hover:text-kumo-default"
				}`}
			>
				{children}
			</button>
		</Tooltip>
	);
}

export default function EmailEditor({ value, onChange, format, onFormatChange, placeholder }: EmailEditorProps) {
	const [view, setView] = useState<HtmlView>("split");
	const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
	const [previewTheme, setPreviewTheme] = useState<EmailRenderTheme>("light");
	const [confirmVisual, setConfirmVisual] = useState(false);
	const [confirmTemplate, setConfirmTemplate] = useState(false);
	const [full, setFull] = useState(false);

	useEffect(() => {
		if (!full) return;
		const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [full]);

	const switchFormat = (next: BodyFormat) => {
		if (next === format) return;
		if (next === "html") {
			onChange(formatHtml(value));
			onFormatChange("html");
			return;
		}
		if (isComplexHtml(value)) {
			setConfirmVisual(true);
			return;
		}
		onFormatChange("rich");
	};

	const insertTemplate = () => {
		onChange(HTML_STARTER_TEMPLATE);
		setConfirmTemplate(false);
	};

	const preview = (
		<div className="flex h-full min-h-0 flex-col bg-kumo-recessed">
			<div className={`min-h-0 flex-1 overflow-auto ${device === "mobile" ? "flex justify-center p-4" : ""}`}>
				<div
					className={
						device === "mobile"
							? "h-full w-[375px] max-w-full overflow-hidden rounded-[22px] ring-8 ring-kumo-fill"
							: "h-full"
					}
				>
					{value.trim() ? (
						<EmailIframe body={value} theme={previewTheme} padding={16} allowStyles title="Pré-visualização" />
					) : (
						<div className="flex h-full items-center justify-center p-6 text-center text-sm text-kumo-subtle">
							A pré-visualização aparece aqui conforme você escreve o HTML.
						</div>
					)}
				</div>
			</div>
		</div>
	);

	const editor = (
		<div
			className={`flex flex-col overflow-hidden bg-kumo-base ${
				full ? "fixed inset-0 z-[60]" : "rounded-xl ring-1 ring-kumo-line focus-within:ring-kumo-interact"
			}`}
		>
			{/* Barra de modo */}
			<div className="flex flex-wrap items-center gap-2 border-b border-kumo-line px-2 py-1.5">
				<SegmentedControl
					size="xs"
					value={format}
					onChange={switchFormat}
					options={[
						{ value: "rich", label: "Visual", icon: <TextAaIcon size={14} /> },
						{ value: "html", label: "HTML", icon: <FileHtmlIcon size={14} /> },
					]}
				/>

				{format === "html" && (
					<>
						<div className="mx-1 h-5 w-px bg-kumo-line" />
						<SegmentedControl
							size="xs"
							value={view}
							onChange={setView}
							options={[
								{ value: "code", label: "Código", icon: <CodeIcon size={14} />, title: "Somente código" },
								{ value: "split", label: "Dividido", icon: <ColumnsIcon size={14} />, title: "Código e pré-visualização" },
								{ value: "preview", label: "Visualizar", icon: <EyeIcon size={14} />, title: "Somente pré-visualização" },
							]}
						/>
						{view !== "code" && (
							<div className="flex items-center gap-0.5">
								<IconToggle label="Largura de desktop" active={device === "desktop"} onClick={() => setDevice("desktop")}>
									<DesktopIcon size={15} />
								</IconToggle>
								<IconToggle label="Largura de celular" active={device === "mobile"} onClick={() => setDevice("mobile")}>
									<DeviceMobileIcon size={15} />
								</IconToggle>
								<IconToggle
									label={previewTheme === "light" ? "Simular leitor em modo escuro" : "Ver como foi criado (claro)"}
									active={previewTheme === "dark"}
									onClick={() => setPreviewTheme((t) => (t === "light" ? "dark" : "light"))}
								>
									{previewTheme === "light" ? <SunIcon size={15} /> : <MoonIcon size={15} />}
								</IconToggle>
							</div>
						)}
						<Button
							type="button"
							variant="ghost"
							size="xs"
							className="ml-auto"
							onClick={() => (value.trim() ? setConfirmTemplate(true) : insertTemplate())}
						>
							Usar modelo
						</Button>
					</>
				)}
				<div className={format === "html" ? "" : "ml-auto"}>
					<IconToggle label={full ? "Sair da tela cheia (Esc)" : "Editar em tela cheia"} active={full} onClick={() => setFull((v) => !v)}>
						{full ? <ArrowsInSimpleIcon size={15} /> : <ArrowsOutSimpleIcon size={15} />}
					</IconToggle>
				</div>
			</div>

			<motion.div
				className={full ? "min-h-0 flex-1 overflow-y-auto" : ""}
				key={format}
				initial={{ opacity: 0, y: 4 }}
				animate={{ opacity: 1, y: 0 }}
				transition={{ duration: 0.2, ease: EASE_OUT }}
			>
			{format === "rich" ? (
				<RichTextEditor
					value={value}
					onChange={onChange}
					placeholder={placeholder}
					onComplexPaste={(html) => {
						onChange(formatHtml(html));
						onFormatChange("html");
					}}
				/>
			) : (
				<div className={full ? "h-full" : "h-[min(68vh,620px)] min-h-[360px]"}>
					<div className={`grid h-full ${view === "split" ? "grid-cols-1 grid-rows-2 lg:grid-cols-2 lg:grid-rows-1" : "grid-cols-1"}`}>
						{view !== "preview" && (
							<div className={`min-h-0 ${view === "split" ? "border-b border-kumo-line lg:border-b-0 lg:border-r" : ""}`}>
								<Suspense fallback={<div className="h-full shimmer" />}>
									<HtmlCodeEditor value={value} onChange={onChange} />
								</Suspense>
							</div>
						)}
						{view !== "code" && <div className="min-h-0">{preview}</div>}
					</div>
				</div>
			)}
			</motion.div>

			<Modal
				open={confirmVisual}
				onOpenChange={setConfirmVisual}
				tone="danger"
				icon={<WarningIcon size={20} weight="duotone" />}
				title="Voltar para o editor visual?"
				description="Este HTML usa recursos que o editor visual não suporta (tabelas, estilos ou estrutura de documento). Ao editar no modo visual, essas formatações serão perdidas."
				footer={
					<>
						<Button variant="secondary" onClick={() => setConfirmVisual(false)}>
							Continuar no HTML
						</Button>
						<Button
							variant="destructive"
							onClick={() => {
								setConfirmVisual(false);
								onFormatChange("rich");
							}}
						>
							Usar editor visual
						</Button>
					</>
				}
			/>

			<Modal
				open={confirmTemplate}
				onOpenChange={setConfirmTemplate}
				icon={<FileHtmlIcon size={20} weight="duotone" />}
				title="Substituir pelo modelo?"
				description="O conteúdo atual será substituído por um modelo HTML responsivo pronto para editar."
				footer={
					<>
						<Button variant="secondary" onClick={() => setConfirmTemplate(false)}>
							Cancelar
						</Button>
						<Button variant="primary" onClick={insertTemplate}>
							Substituir
						</Button>
					</>
				}
			/>
		</div>
	);

	// Em tela cheia o editor sai do fluxo (portal), para nenhum ancestral com transform prender o `fixed`.
	return full ? createPortal(editor, document.body) : editor;
}
