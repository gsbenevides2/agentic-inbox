// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Loader, useKumoToastManager } from "@cloudflare/kumo";
import { CheckCircleIcon, EnvelopeSimpleIcon } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import SettingsTabs from "~/components/SettingsTabs";
import { Callout, Section } from "~/components/ui/SettingsParts";
import { staggerContainer } from "~/lib/motion";
import { useDisconnectGmail, useGmail, useSyncGmail } from "~/queries/gmail";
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
	const disconnect = useDisconnectGmail(mailboxId);
	const sync = useSyncGmail(mailboxId);

	const [connecting, setConnecting] = useState(false);
	const data = gmail.data;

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

	return (
		<div className="h-full overflow-y-auto">
			<div className="mx-auto max-w-3xl px-4 pb-28 pt-6 md:px-8 md:pt-8">
				<div className="mb-6">
					<h1 className="text-xl font-semibold tracking-tight text-kumo-default">Configurações</h1>
					<p className="mt-1 text-sm text-kumo-subtle">
						Sincronização de <span className="text-kumo-strong">{mailboxId}</span> com o Gmail.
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
							) : data.isGmailAccount ? (
									<>
										{data.lastError && <Callout tone="danger">{data.lastError}</Callout>}
										<Callout tone="warning">A conexão com o Google foi desfeita. Reconecte para voltar a sincronizar.</Callout>
										<div>
											<Button variant="primary" loading={connecting} onClick={connect}>
												Reconectar com Google
											</Button>
										</div>
									</>
								) : (
									<Callout tone="info">
										Esta caixa não é de uma conta Gmail. Para usar o Gmail, volte à tela inicial e clique em <strong>Adicionar conta Gmail</strong>: uma caixa nova é criada com o endereço da conta que você autorizar.
									</Callout>
								)}
						</Section>
					</motion.div>
				)}
			</div>
		</div>
	);
}
