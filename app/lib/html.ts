/** Utilitários para o modo HTML do editor. */

export type BodyFormat = "rich" | "html";

const BLOCK_CLOSE = /(<\/(?:p|div|h[1-6]|ul|ol|li|blockquote|table|thead|tbody|tfoot|tr|td|th|pre|section|header|footer|article|style|head|body|html)>)/gi;
const BLOCK_OPEN = /(<(?:ul|ol|table|thead|tbody|tfoot|tr|blockquote|section|header|footer|article|head|body|html)(?:\s[^>]*)?>)/gi;

/**
 * Quebra linhas entre blocos para deixar o HTML gerado pelo editor visual
 * legível no editor de código. Não altera o conteúdo de <pre>.
 */
export function formatHtml(html: string): string {
	if (!html) return "";
	if (/<pre[\s>]/i.test(html) || html.includes("\n")) return html;
	return html
		.replace(BLOCK_CLOSE, "$1\n")
		.replace(BLOCK_OPEN, "$1\n")
		.replace(/(<(?:br|hr)\s*\/?>)/gi, "$1\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/**
 * Indica se o HTML usa recursos que o editor visual não preserva
 * (tabelas, estilos, layouts com <div style>…).
 */
export function isComplexHtml(html: string): boolean {
	if (!html) return false;
	// Blocos data-raw-html (assinatura) o editor visual preserva; só o resto conta.
	if (html.includes("data-raw-html") && typeof DOMParser !== "undefined") {
		const doc = new DOMParser().parseFromString(html, "text/html");
		doc.querySelectorAll("[data-raw-html]").forEach((e) => e.remove());
		html = doc.body.innerHTML;
	}
	return /<(?:table|style|center|font|head|body|html|section|header|footer|button|form|svg)\b/i.test(html);
}

/** Modelo inicial para quem quer começar no modo HTML. */
export const HTML_STARTER_TEMPLATE = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { margin: 0; background: #f4f4f7; font-family: Arial, Helvetica, sans-serif; color: #1f2937; }
    .container { max-width: 600px; margin: 0 auto; padding: 32px 16px; }
    .card { background: #ffffff; border-radius: 12px; padding: 32px; }
    h1 { margin: 0 0 16px; font-size: 22px; }
    p { margin: 0 0 12px; line-height: 1.6; }
    .button { display: inline-block; background: #f48120; color: #1a1006 !important; text-decoration: none; padding: 12px 20px; border-radius: 8px; font-weight: bold; }
    .footer { text-align: center; font-size: 12px; color: #6b7280; margin-top: 16px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <h1>Olá!</h1>
      <p>Escreva aqui o conteúdo da sua mensagem.</p>
      <p><a class="button" href="https://exemplo.com">Chamada para ação</a></p>
    </div>
    <p class="footer">Você recebeu este e-mail porque…</p>
  </div>
</body>
</html>`;
