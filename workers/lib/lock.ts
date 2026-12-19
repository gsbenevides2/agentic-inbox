/**
 * Caixas protegidas: uma única senha ("cofre") vale para todas. O hash (PBKDF2)
 * fica no R2, fora das configurações das caixas; cada caixa protegida é só um
 * marcador em config/lock/. Quem acerta a senha recebe um cookie HttpOnly
 * assinado com o hash: trocar a senha invalida todos os cookies antigos.
 */
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Env } from "../types";

const LOCK_PREFIX = "config/lock/";
const VAULT_KEY = "config/vault.json";
const PBKDF2_ITERATIONS = 100_000; // máximo aceito pelo Workers
const SESSION_SECONDS = 12 * 60 * 60;
const COOKIE = "mbx_vault";
export const MIN_PASSWORD_LENGTH = 4;

export type Vault = { salt: string; hash: string };

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
	const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
	return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS }, key, 256);
}

// -- Senha (cofre) ------------------------------------------------------

export async function getVault(env: Env): Promise<Vault | null> {
	const obj = await env.BUCKET.get(VAULT_KEY);
	const v = obj ? ((await obj.json()) as Partial<Vault>) : null;
	return v?.salt && v.hash ? (v as Vault) : null;
}

export async function setVaultPassword(env: Env, password: string): Promise<Vault> {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const vault = { salt: b64(salt), hash: b64(await derive(password, salt)) };
	await env.BUCKET.put(VAULT_KEY, JSON.stringify(vault));
	return vault;
}

export const removeVault = (env: Env) => env.BUCKET.delete(VAULT_KEY);

export async function checkPassword(vault: Vault, password: string): Promise<boolean> {
	const got = new Uint8Array(await derive(password, unb64(vault.salt)));
	const want = unb64(vault.hash);
	let diff = got.length ^ want.length;
	for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
	return diff === 0;
}

// -- Caixas protegidas (marcadores) -------------------------------------

/** Ids das caixas protegidas. */
export async function listLockedIds(env: Env): Promise<Set<string>> {
	const list = await env.BUCKET.list({ prefix: LOCK_PREFIX });
	return new Set(list.objects.map((o) => o.key.slice(LOCK_PREFIX.length).replace(/\.json$/, "")));
}

// Toda requisição de caixa passa por aqui; evita uma ida ao R2 a cada uma (5 s de cache por isolate,
// invalidado de imediato nas mudanças feitas por este mesmo isolate).
const protectedCache = new Map<string, { at: number; v: boolean }>();
export async function isProtected(env: Env, mailboxId: string): Promise<boolean> {
	const hit = protectedCache.get(mailboxId);
	if (hit && Date.now() - hit.at < 5000) return hit.v;
	const v = !!(await env.BUCKET.head(`${LOCK_PREFIX}${mailboxId}.json`));
	if (protectedCache.size > 500) protectedCache.clear();
	protectedCache.set(mailboxId, { at: Date.now(), v });
	return v;
}

export const markProtected = (env: Env, mailboxId: string) => {
	protectedCache.delete(mailboxId);
	return env.BUCKET.put(`${LOCK_PREFIX}${mailboxId}.json`, "{}");
};

/** Desmarca a caixa; sem nenhuma caixa protegida sobrando, a senha também é apagada. */
export async function unmarkProtected(env: Env, mailboxId: string) {
	protectedCache.delete(mailboxId);
	await env.BUCKET.delete(`${LOCK_PREFIX}${mailboxId}.json`);
	if ((await listLockedIds(env)).size === 0) await removeVault(env);
}

// -- Acesso (cookie) ----------------------------------------------------

async function hmacKey(vault: Vault) {
	return crypto.subtle.importKey("raw", unb64(vault.hash), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function grantAccess(c: Context, vault: Vault) {
	const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
	const sig = await crypto.subtle.sign("HMAC", await hmacKey(vault), enc.encode(`vault.${exp}`));
	setCookie(c, COOKIE, `${exp}.${b64(sig)}`, {
		httpOnly: true,
		sameSite: "Strict",
		secure: new URL(c.req.url).protocol === "https:",
		path: "/api",
		maxAge: SESSION_SECONDS,
	});
}

export const revokeAccess = (c: Context) => deleteCookie(c, COOKIE, { path: "/api" });

/** O cofre está aberto neste navegador? Sem senha definida não há o que abrir: false. */
export async function hasAccess(c: Context, vault: Vault | null): Promise<boolean> {
	if (!vault) return false;
	const [expRaw, sig] = (getCookie(c, COOKIE) ?? "").split(".");
	const exp = Number(expRaw);
	if (!sig || !Number.isFinite(exp) || exp < Date.now() / 1000) return false;
	try {
		return await crypto.subtle.verify("HMAC", await hmacKey(vault), unb64(sig), enc.encode(`vault.${exp}`));
	} catch {
		return false;
	}
}
