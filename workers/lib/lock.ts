/**
 * Senha opcional por caixa. O hash (PBKDF2) fica no R2, separado das
 * configurações da caixa, para que o frontend nunca o receba nem o sobrescreva.
 * Quem acerta a senha recebe um cookie HttpOnly assinado com o próprio hash:
 * trocar ou remover a senha invalida todos os cookies antigos.
 */
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Env } from "../types";

const LOCK_PREFIX = "config/lock/";
const PBKDF2_ITERATIONS = 100_000; // máximo aceito pelo Workers
const SESSION_SECONDS = 12 * 60 * 60;
export const MIN_PASSWORD_LENGTH = 4;

type StoredLock = { salt: string; hash: string };

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
const b64url = (s: string) => btoa(String.fromCharCode(...enc.encode(s))).replace(/[+/=]/g, "");

async function derive(password: string, salt: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
	const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
	return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS }, key, 256);
}

export async function getLock(env: Env, mailboxId: string): Promise<StoredLock | null> {
	const obj = await env.BUCKET.get(`${LOCK_PREFIX}${mailboxId}.json`);
	return obj ? ((await obj.json()) as StoredLock) : null;
}

/** Ids das caixas protegidas (uma listagem só, para a tela inicial). */
export async function listLockedIds(env: Env): Promise<Set<string>> {
	const list = await env.BUCKET.list({ prefix: LOCK_PREFIX });
	return new Set(list.objects.map((o) => o.key.slice(LOCK_PREFIX.length).replace(/\.json$/, "")));
}

export async function setPassword(env: Env, mailboxId: string, password: string): Promise<StoredLock> {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const lock = { salt: b64(salt), hash: b64(await derive(password, salt)) };
	await env.BUCKET.put(`${LOCK_PREFIX}${mailboxId}.json`, JSON.stringify(lock));
	return lock;
}

export const removeLock = (env: Env, mailboxId: string) => env.BUCKET.delete(`${LOCK_PREFIX}${mailboxId}.json`);

export async function checkPassword(lock: StoredLock, password: string): Promise<boolean> {
	const got = new Uint8Array(await derive(password, unb64(lock.salt)));
	const want = unb64(lock.hash);
	let diff = got.length ^ want.length;
	for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
	return diff === 0;
}

async function hmacKey(lock: StoredLock) {
	return crypto.subtle.importKey("raw", unb64(lock.hash), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const cookieName = (mailboxId: string) => `mbx_${b64url(mailboxId)}`;

export async function grantAccess(c: Context, lock: StoredLock, mailboxId: string) {
	const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
	const sig = await crypto.subtle.sign("HMAC", await hmacKey(lock), enc.encode(`${mailboxId}.${exp}`));
	setCookie(c, cookieName(mailboxId), `${exp}.${b64(sig)}`, {
		httpOnly: true,
		sameSite: "Strict",
		secure: new URL(c.req.url).protocol === "https:",
		path: "/api",
		maxAge: SESSION_SECONDS,
	});
}

export const revokeAccess = (c: Context, mailboxId: string) => deleteCookie(c, cookieName(mailboxId), { path: "/api" });

/** Sem senha configurada, o acesso é livre; com senha, exige o cookie válido. */
export async function hasAccess(c: Context, mailboxId: string, lock: StoredLock | null): Promise<boolean> {
	if (!lock) return true;
	const [expRaw, sig] = (getCookie(c, cookieName(mailboxId)) ?? "").split(".");
	const exp = Number(expRaw);
	if (!sig || !Number.isFinite(exp) || exp < Date.now() / 1000) return false;
	try {
		return await crypto.subtle.verify("HMAC", await hmacKey(lock), unb64(sig), enc.encode(`${mailboxId}.${exp}`));
	} catch {
		return false;
	}
}
