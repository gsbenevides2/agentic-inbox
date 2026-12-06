// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Loader, useKumoToastManager } from "@cloudflare/kumo";
import { CheckCircleIcon, CopyIcon, EnvelopeSimpleIcon, KeyIcon, LinkIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import SettingsTabs from "~/components/SettingsTabs";
import { Field, inputClass } from "~/components/ui/Field";
import { Callout, Section } from "~/components/ui/SettingsParts";
import { staggerContainer } from "~/lib/motion";
import { useDisconnectGmail, useGmail, useSyncGmail, useUpdateGmail } from "~/queries/gmail";
import api from "~/services/api";

export function meta() {
	return [{ title: "Gmail · CF Email" }];
}

const errMessage = (err: unknown) => (err instanceof Error ? err.message : undefined);

function formatWhen(iso: string | null) {
	if (!iso) return "ainda não sincronizou";
	return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export default function GmailSettingsRoute() {
	const { mailboxId = "" } = useParams<{ mailboxId: string }>();
	const toast = useKumoToastManager();
	const navigate = useNavigate();
	const [search] = useSearchParams();
	const gmail = useGmail(mailboxId);
	const update = useUpdateGmail(mailboxId);
	const disconnect = useDisconnectGmail(mailboxId);
	const sync = useSyncGmail(mailboxId);

	const [clientId, setClientId] = useState<string | null>(null);
	const [clientSecret, setClientSecret] = useState("");
	const [connecting, setConnecting] = useState(false);
	const data = gmail.data;
	const idValue = clientId ?? data?.clientId ?? "";

	// Retorno do consentimento do Google (/settings/gmail?gmail=connected|error&msg=…).
	useEffect(() => {
		const status = search.get("gmail");
		if (!status) return;
		if (status === "connected") {
			toast.add({ title: "Gmail conectado", description: "Sincronizando os e-mails dos últimos 30 dias…" });
			sync.mutate();
		} else {
			toast.add({ title: "Não foi possível conectar o Gmail", description: search.get("msg") ?? undefined, variant: "error" });
		}
		navigate(`/mailbox/${encodeURIComponent(mailboxId)}/settings/gmail`, { replace: true });
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const credentialsChanged = idValue.trim() !== (data?.clientId ?? "") || clientSecret.trim() !== "";
	const canSave = idValue.trim() !== "" && (clientSecret.trim() !== "" || !!data?.hasClientSecret) && credentialsChanged;

	const saveCredentials = async () => {
		try {
			await update.mutateAsync({
				clientId: idValue.trim(),
				...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
			});
			setClientId(null);
			setClientSecret("");
			toast.add({ title: "Credenciais salvas" });
		} catch (err) {
			toast.add({ title: "Não foi possível salvar", description: errMessage(err), variant: "error" });
		}
	};

	const connect = async () => {
		setConnecting(true);
		try {
			const { url } = await api.connectGmail(mailboxId);
			window.location.href = url;
		} catch (err) {
			setConnecting(false);
			toast.add({ title: "Não foi possível iniciar a conexão", description: errMessage(err), variant: "error" });
		}
	};

	const runSync = async () => {
		try {
			const r = await sync.mutateAsync();
			const parts = [
				r.imported > 0 && `${r.imported} novo(s)`,
				r.pulled > 0 && `${r.pulled} atualizado(s) pelo Gmail`,
				r.pushed > 0 && `${r.pushed} alteração(ões) enviada(s) ao Gmail`,
			].filter(Boolean);
			toast.add({
				title: parts.length > 0 ? parts.join(" · ") : "Tudo em dia",
				description: r.remaining > 0 ? "Ainda há itens a sincronizar; continua em segundo plano." : undefined,
			});
		} catch (err) {
			toast.add({ title: "Falha ao sincronizar", description: errMessage(err), variant: "error" });
		}
	};

	const doDisconnect = async () => {
		try {
			await disconnect.mutateAsync();
			toast.add({ title: "Gmail desconectado", description: "Os e-mails já importados continuam aqui." });
		} catch (err) {
			toast.add({ title: "Não foi possível desconectar", description: errMessage(err), variant: "error" });
		}
	};

	const copyRedirect = async () => {
		if (!data) return;
		await navigator.clipboard.writeText(data.redirectUri).catch(() => {});
		toast.add({ title: "URI copiada" });
	};

	return (
		<div className="h-full overflow-y-auto">
			<div className="mx-auto max-w-3xl px-4 pb-28 pt-6 md:px-8 md:pt-8">
				<div className="mb-6">
					<h1 className="text-xl font-semibold tracking-tight text-kumo-default">Configurações</h1>
					<p className="mt-1 text-sm text-kumo-subtle">
						Conecte a conta Gmail de <span className="text-kumo-strong">{mailboxId}</span> pela API do Gmail.
					</p>
				</div>

				<SettingsTabs />

				{gmail.isLoading || !data ? (
					<div className="flex justify-center py-16">
						<Loader size="lg" />
					</div>
				) : (
					<motion.div variants={staggerContainer(0.06, 0.04)} initial="initial" animate="animate" className="space-y-5">
						<Section
							icon={<KeyIcon size={20} weight="duotone" />}
							title="Credenciais do Google"
							description="O app usa o seu próprio cliente OAuth do Google Cloud. O segredo fica só no servidor e nunca volta para o navegador."
						>
							<ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-kumo-strong">
								<li>
									No{" "}
									<a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noreferrer" className="text-kumo-brand underline-offset-2 hover:underline">
										Google Cloud
									</a>
									, crie um projeto e ative a <strong>Gmail API</strong>.
								</li>
								<li>
									Em <strong>Tela de consentimento OAuth</strong>, configure o app e, se ele estiver em teste, adicione{" "}
									<span className="font-medium">{mailboxId}</span> como usuário de teste.
								</li>
								<li>
									Em <strong>Credenciais</strong>, crie um <strong>ID do cliente OAuth</strong> do tipo <em>Aplicativo da Web</em> e cadastre a URI de redirecionamento abaixo.
								</li>
								<li>Cole aqui o ID e o segredo do cliente.</li>
							</ol>

							<Field label="URI de redirecionamento autorizada" htmlFor="gmail-redirect" hint="Precisa ser idêntica à cadastrada no Google, incluindo http/https.">
								<div className="flex gap-2">
									<input id="gmail-redirect" readOnly className={`${inputClass} font-mono text-xs`} value={data.redirectUri} onFocus={(e) => e.currentTarget.select()} />
									<Button variant="secondary" icon={<CopyIcon size={15} />} onClick={copyRedirect} aria-label="Copiar URI" />
								</div>
							</Field>

							<div className="grid gap-4 sm:grid-cols-2">
								<Field label="Client ID" htmlFor="gmail-client-id">
									<input id="gmail-client-id" className={inputClass} value={idValue} onChange={(e) => setClientId(e.target.value)} placeholder="123456-abc.apps.googleusercontent.com" autoComplete="off" spellCheck={false} />
								</Field>
								<Field label="Client Secret" htmlFor="gmail-client-secret" hint={data.hasClientSecret ? "Segredo salvo. Cole outro para substituir." : undefined}>
									<input id="gmail-client-secret" type="password" className={inputClass} value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} placeholder={data.hasClientSecret ? "••••••••••••" : "GOCSPX-…"} autoComplete="off" spellCheck={false} />
								</Field>
							</div>

							{data.connected && credentialsChanged && (
								<Callout tone="warning">Trocar as credenciais desconecta a conta atual; será preciso conectar de novo.</Callout>
							)}
							<div>
								<Button variant="primary" disabled={!canSave} loading={update.isPending} onClick={saveCredentials}>
									Salvar credenciais
								</Button>
							</div>
						</Section>

						<Section
							icon={<EnvelopeSimpleIcon size={20} weight="duotone" />}
							title="Conta"
							description="A Entrada e os Enviados do Gmail (últimos 30 dias) aparecem nesta caixa, e os envios saem pelo Gmail. Ler, marcar com estrela, arquivar e apagar valem nos dois lados."
							badge={
								data.connected ? (
									<span className="inline-flex items-center gap-1 rounded-full bg-kumo-success/10 px-2 py-0.5 text-[11px] font-medium text-kumo-success">
										<CheckCircleIcon size={12} weight="fill" /> Conectado
									</span>
								) : undefined
							}
						>
							{data.connected ? (
								<>
									<div className="rounded-xl bg-kumo-recessed px-4 py-3 ring-1 ring-kumo-line">
										<div className="text-xs text-kumo-subtle">Conta conectada</div>
										<div className="mt-0.5 text-[15px] font-semibold text-kumo-default">{data.accountEmail}</div>
										<div className="mt-1 text-xs text-kumo-subtle">Última sincronização: {formatWhen(data.lastSyncAt)}</div>
									</div>
									{data.lastError && <Callout tone="danger">{data.lastError}</Callout>}
									{data.needsReconnect && (
										<Callout tone="warning">
											Esta conexão foi feita com acesso somente de leitura. Clique em <strong>Reconectar</strong> para que as alterações feitas aqui (lido, estrela, arquivar, apagar) também cheguem ao Gmail. Enquanto isso, só as mudanças do Gmail chegam aqui.
										</Callout>
									)}
									{data.pendingChanges > 0 && !data.needsReconnect && (
										<div className="text-xs text-kumo-subtle">{data.pendingChanges} alteração(ões) aguardando envio ao Gmail.</div>
									)}
									<div className="flex flex-wrap gap-2">
										<Button variant="primary" loading={sync.isPending} onClick={runSync}>
											Sincronizar agora
										</Button>
										<Button variant="secondary" loading={connecting} onClick={connect}>
											Reconectar
										</Button>
										<Button variant="secondary" loading={disconnect.isPending} onClick={doDisconnect}>
											Desconectar
										</Button>
									</div>
									<Callout tone="info">
										A sincronização é nos dois sentidos. Apagar aqui manda a mensagem para a <strong>Lixeira do Gmail</strong> (nunca exclui de vez), e mensagens movidas para uma pasta própria ficam arquivadas no Gmail. Se você mudar o mesmo e-mail nos dois lados antes de sincronizar, vale a versão feita aqui. Roda a cada 5 minutos e ao abrir o app.
									</Callout>
								</>
							) : (
								<>
									{data.lastError && <Callout tone="danger">{data.lastError}</Callout>}
									<div>
										<Button
											variant="primary"
											icon={<LinkIcon size={15} />}
											disabled={!data.clientId || !data.hasClientSecret || credentialsChanged}
											loading={connecting}
											onClick={connect}
										>
											Conectar com Google
										</Button>
									</div>
									<p className="text-xs text-kumo-subtle">
										Salve as credenciais primeiro. Você autoriza apenas leitura e envio de e-mails, e a conta precisa ser <strong>{mailboxId}</strong>.
									</p>
								</>
							)}
						</Section>
					</motion.div>
				)}
			</div>
		</div>
	);
}
