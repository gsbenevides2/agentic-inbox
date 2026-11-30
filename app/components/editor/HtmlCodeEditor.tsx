import { useEffect, useRef, useState } from "react";

interface HtmlCodeEditorProps {
	value: string;
	onChange: (value: string) => void;
	className?: string;
}

/**
 * Editor de HTML com destaque de sintaxe, autocompletar e fechamento de tags
 * (CodeMirror 6). Os módulos são carregados sob demanda, só no navegador.
 */
export default function HtmlCodeEditor({ value, onChange, className = "" }: HtmlCodeEditorProps) {
	const hostRef = useRef<HTMLDivElement>(null);
	const viewRef = useRef<import("@codemirror/view").EditorView | null>(null);
	const onChangeRef = useRef(onChange);
	onChangeRef.current = onChange;
	const [loadError, setLoadError] = useState(false);

	useEffect(() => {
		let destroyed = false;
		(async () => {
			try {
				const [{ basicSetup }, { EditorView, keymap }, { EditorState }, { html }, { oneDark }, { indentWithTab }] =
					await Promise.all([
						import("codemirror"),
						import("@codemirror/view"),
						import("@codemirror/state"),
						import("@codemirror/lang-html"),
						import("@codemirror/theme-one-dark"),
						import("@codemirror/commands"),
					]);
				if (destroyed || !hostRef.current) return;

				const theme = EditorView.theme(
					{
						"&": { backgroundColor: "var(--color-kumo-recessed)", height: "100%" },
						".cm-gutters": {
							backgroundColor: "var(--color-kumo-recessed)",
							borderRight: "1px solid var(--color-kumo-line)",
							color: "var(--text-color-kumo-inactive)",
						},
						".cm-activeLine": { backgroundColor: "oklch(100% 0 0 / 0.03)" },
						".cm-activeLineGutter": { backgroundColor: "oklch(100% 0 0 / 0.04)" },
						".cm-content": { padding: "10px 0" },
					},
					{ dark: true },
				);

				const view = new EditorView({
					parent: hostRef.current,
					state: EditorState.create({
						doc: value,
						extensions: [
							basicSetup,
							keymap.of([indentWithTab]),
							html({ autoCloseTags: true, selfClosingTags: true }),
							oneDark,
							theme,
							EditorView.lineWrapping,
							EditorView.updateListener.of((update) => {
								if (update.docChanged) onChangeRef.current(update.state.doc.toString());
							}),
						],
					}),
				});
				viewRef.current = view;
			} catch (e) {
				console.error("Falha ao carregar o editor de código:", e);
				if (!destroyed) setLoadError(true);
			}
		})();
		return () => {
			destroyed = true;
			viewRef.current?.destroy();
			viewRef.current = null;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// Sincroniza mudanças externas (ex.: trocar de modo, abrir rascunho).
	useEffect(() => {
		const view = viewRef.current;
		if (!view) return;
		const current = view.state.doc.toString();
		if (current !== value) {
			view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
		}
	}, [value]);

	if (loadError) {
		// Alternativa simples caso o CodeMirror não carregue
		return (
			<textarea
				value={value}
				onChange={(e) => onChange(e.target.value)}
				spellCheck={false}
				className={`h-full w-full resize-none bg-kumo-recessed p-3 font-mono text-[13px] text-kumo-default focus:outline-none ${className}`}
			/>
		);
	}

	return <div ref={hostRef} className={`h-full min-h-0 overflow-hidden ${className}`} />;
}
