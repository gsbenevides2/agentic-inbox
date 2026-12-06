/**
 * Montagem de mensagens MIME (RFC 5322/2045) para envio pela API do Gmail,
 * mais utilitários de base64. Módulo puro: não depende do runtime do Worker.
 */

export function b64urlToBytes(s: string): Uint8Array {
	const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
	const bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="));
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

export function bytesToB64(bytes: Uint8Array): string {
	let bin = "";
	for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(bin);
}

export const bytesToB64url = (bytes: Uint8Array) => bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export type GmailOutgoing = {
	to: string | string[];
	from: string | { email: string; name: string };
	subject: string;
	html?: string;
	text?: string;
	cc?: string | string[];
	bcc?: string | string[];
	attachments?: { content: string; filename: string; type: string; disposition: "attachment" | "inline"; contentId?: string }[];
	headers?: Record<string, string>;
	messageId?: string | null;
};

/** Remove quebras de linha: impede injeção de cabeçalhos. */
const clean = (v: string) => v.replace(/[\r\n]+/g, " ").trim();

function encodeWord(v: string) {
	const c = clean(v);
	return /^[\x20-\x7e]*$/.test(c) ? c : `=?UTF-8?B?${bytesToB64(new TextEncoder().encode(c))}?=`;
}

function formatAddress(a: string | { email: string; name: string }): string {
	if (typeof a === "string") return clean(a);
	const name = clean(a.name || "");
	if (!name) return clean(a.email);
	const display = /^[\x20-\x7e]*$/.test(name) ? `"${name.replace(/(["\\])/g, "\\$1")}"` : encodeWord(name);
	return `${display} <${clean(a.email)}>`;
}

const joinAddrs = (v: string | string[]) => (Array.isArray(v) ? v : [v]).map(clean).filter(Boolean).join(", ");

const wrap76 = (b64: string) => b64.replace(/\s+/g, "").replace(/.{1,76}/g, "$&\r\n").trimEnd();

const textPart = (type: string, content: string) =>
	`Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(bytesToB64(new TextEncoder().encode(content)))}`;

const boundary = () => `=_cfemail_${crypto.randomUUID().replace(/-/g, "")}`;

export function buildMime(msg: GmailOutgoing): string {
	const headers: string[] = [
		`From: ${formatAddress(msg.from)}`,
		`To: ${joinAddrs(msg.to)}`,
	];
	if (msg.cc && joinAddrs(msg.cc)) headers.push(`Cc: ${joinAddrs(msg.cc)}`);
	if (msg.bcc && joinAddrs(msg.bcc)) headers.push(`Bcc: ${joinAddrs(msg.bcc)}`);
	headers.push(`Subject: ${encodeWord(msg.subject)}`);
	headers.push(`Date: ${new Date().toUTCString()}`);
	if (msg.messageId) headers.push(`Message-ID: <${clean(msg.messageId).replace(/[<>]/g, "")}>`);
	for (const [k, v] of Object.entries(msg.headers ?? {})) {
		if (/^[A-Za-z0-9-]+$/.test(k) && !/^(from|to|cc|bcc|subject|date|content-.*|mime-version)$/i.test(k)) {
			headers.push(`${k}: ${clean(v)}`);
		}
	}
	headers.push("MIME-Version: 1.0");

	const text = msg.text ?? "";
	let body: string;
	let bodyType: string;
	if (msg.html && text) {
		const b = boundary();
		bodyType = `multipart/alternative; boundary="${b}"`;
		body = `--${b}\r\n${textPart("text/plain", text)}\r\n--${b}\r\n${textPart("text/html", msg.html)}\r\n--${b}--`;
	} else if (msg.html) {
		bodyType = "text/html; charset=UTF-8";
		body = wrap76(bytesToB64(new TextEncoder().encode(msg.html)));
	} else {
		bodyType = "text/plain; charset=UTF-8";
		body = wrap76(bytesToB64(new TextEncoder().encode(text)));
	}

	const atts = msg.attachments ?? [];
	if (atts.length === 0) {
		const encoding = bodyType.startsWith("multipart/") ? "" : "Content-Transfer-Encoding: base64\r\n";
		return `${headers.join("\r\n")}\r\nContent-Type: ${bodyType}\r\n${encoding}\r\n${body}`;
	}

	const mixed = boundary();
	const parts = [
		`--${mixed}\r\nContent-Type: ${bodyType}\r\n${bodyType.startsWith("multipart/") ? "" : "Content-Transfer-Encoding: base64\r\n"}\r\n${body}`,
		...atts.map((a) => {
			const name = encodeWord(a.filename || "anexo");
			const cid = a.contentId ? `Content-ID: <${clean(a.contentId).replace(/[<>]/g, "")}>\r\n` : "";
			return (
				`--${mixed}\r\nContent-Type: ${clean(a.type || "application/octet-stream")}; name="${name}"\r\n` +
				`Content-Disposition: ${a.disposition === "inline" ? "inline" : "attachment"}; filename="${name}"\r\n` +
				`${cid}Content-Transfer-Encoding: base64\r\n\r\n${wrap76(a.content)}`
			);
		}),
	];
	return `${headers.join("\r\n")}\r\nContent-Type: multipart/mixed; boundary="${mixed}"\r\n\r\n${parts.join("\r\n")}\r\n--${mixed}--`;
}

