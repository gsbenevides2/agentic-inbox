/*
 * Service worker do Agentic Inbox.
 *
 * Objetivos: permitir instalar o app e mostrar uma página offline amigável.
 * Por privacidade e segurança, NUNCA guarda e-mails, respostas da API, páginas
 * HTML ou qualquer coisa protegida pelo Cloudflare Access. Só guarda arquivos
 * estáticos públicos (JS/CSS com hash, ícones) e a página offline.
 */
const VERSION = "v1";
const STATIC_CACHE = `inbox-static-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon.svg"];

// Caminhos que nunca passam pelo cache.
const BYPASS = [/^\/api\//, /^\/mcp/, /^\/t\//, /^\/cdn-cgi\//, /^\/sw\.js$/, /^\/manifest\.webmanifest$/];

self.addEventListener("install", (event) => {
	event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k.startsWith("inbox-static-") && k !== STATIC_CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim()),
	);
});

self.addEventListener("fetch", (event) => {
	const { request } = event;
	if (request.method !== "GET") return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	if (BYPASS.some((re) => re.test(url.pathname))) return;

	// Navegação: sempre da rede; se estiver offline, mostra a página offline.
	if (request.mode === "navigate") {
		event.respondWith(
			fetch(request).catch(async () => (await caches.match(OFFLINE_URL)) || new Response("Sem conexão", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })),
		);
		return;
	}

	// Arquivos estáticos com hash e ícones: cache primeiro.
	if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/") || /^\/favicon\./.test(url.pathname)) {
		event.respondWith(
			caches.match(request).then(
				(hit) =>
					hit ||
					fetch(request).then((response) => {
						// Só guarda respostas diretas e bem-sucedidas (nunca redirecionamentos do Access).
						if (response.ok && response.type === "basic" && !response.redirected) {
							const copy = response.clone();
							caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
						}
						return response;
					}),
			),
		);
	}
});
