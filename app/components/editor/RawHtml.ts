import { mergeAttributes, Node } from "@tiptap/react";
import DOMPurify from "dompurify";

/**
 * Bloco de HTML "intocável" (ex.: assinatura com tabelas e estilos). O editor
 * visual o trata como um único item: não edita por dentro, mas preserva o
 * HTML exatamente como veio. Reconhece `<div data-raw-html>`.
 */
export const RawHtml = Node.create({
	name: "rawHtml",
	group: "block",
	atom: true,
	selectable: true,
	draggable: false,

	addAttributes() {
		return { html: { default: "" } };
	},

	parseHTML() {
		return [
			{
				tag: "div[data-raw-html]",
				// Guarda só o conteúdo interno e o rótulo do bloco; o filtro garante que nada executável fique salvo.
				getAttrs: (el) => ({ html: DOMPurify.sanitize((el as HTMLElement).innerHTML) }),
			},
		];
	},

	renderHTML({ node, HTMLAttributes }) {
		// O HTML guardado já foi sanitizado ao entrar; o DOM é devolvido pronto, sem passar pelos atributos.
		const el = document.createElement("div");
		for (const [k, v] of Object.entries(mergeAttributes(HTMLAttributes, { "data-raw-html": "signature" }))) {
			if (k !== "html" && v != null) el.setAttribute(k, String(v));
		}
		el.setAttribute("style", "border-top: 1px solid #ccc; margin-top: 16px; padding-top: 12px; max-width: 100%; overflow-x: auto;");
		el.innerHTML = node.attrs.html;
		return el as unknown as never;
	},
});
