import { Button, Loader, useKumoToastManager } from "@cloudflare/kumo";
import { CopyIcon, EnvelopeSimpleIcon, LinkIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Field, inputClass } from "~/components/ui/Field";
import Modal from "~/components/ui/Modal";
import { useGmailClient, useUpdateGmailClient } from "~/queries/gmail";
import api from "~/services/api";

const errMessage = (err: unknown) => (err instanceof Error ? err.message : undefined);

/**
 * Adicionar uma conta Gmail: cria uma caixa nova com o endereço da conta que o
 * usuário autorizar no Google. As credenciais do cliente OAuth valem para todas as contas.
 */
export default function AddGmailModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
	const toast = useKumoToastManager();
	const client = useGmailClient(open);
	const update = useUpdateGmailClient();
	const [clientId, setClientId] = useState<string | null>(null);
	const [clientSecret, setClientSecret] = useState("");
	const [editing, setEditing] = useState(false);
	const [connecting, setConnecting] = useState(false);

	const data = client.data;
	const hasCredentials = !!data?.clientId && !!data.hasClientSecret;
	const showForm = !!data && (!hasCredentials || editing);
	const idValue = clientId ?? data?.clientId ?? "";
	const canSave = idValue.trim() !== "" && (clientSecret.trim() !== "" || !!data?.hasClientSecret);

	const goToGoogle = async () => {
		setConnecting(true);
		try {
			const { url } = await api.connectGmailAccount();
			window.location.href = url;
		} catch (err) {
			setConnecting(false);
			toast.add({ title: "Não foi possível iniciar a conexão", description: errMessage(err), variant: "error" });
		}
	};

	const saveAndConnect = async () => {
		try {
			await update.mutateAsync({
				clientId: idValue.trim(),
				...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
			});
			setClientSecret("");
			setClientId(null);
			setEditing(false);
		} catch (err) {
			toast.add({ title: "Não foi possível salvar as credenciais", description: errMessage(err), variant: "error" });
			return;
		}
		await goToGoogle();
	};

	const copyRedirect = async () => {
		if (!data) return;
		await navigator.clipboard.writeText(data.redirectUri).catch(() => {});
		toast.add({ title: "URI copiada" });
	};

	return (
		<Modal
			open={open}
			onOpenChange={onOpenChange}
			width="md"
			icon={<EnvelopeSimpleIcon size={20} weight="duotone" />}
			title="Adicionar conta Gmail"
			description="Você escolhe a conta no Google e uma nova caixa é criada com esse endereço. Ela sincroniza com o Gmail nos dois sentidos."
			footer={
				<>
					<Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
						Cancelar
					</Button>
					{data &&
						(showForm ? (
							<Button variant="primary" icon={<LinkIcon size={15} />} disabled={!canSave} loading={update.isPending || connecting} onClick={saveAndConnect}>
								Salvar e conectar com Google
							</Button>
						) : (
							<Button variant="primary" icon={<LinkIcon size={15} />} loading={connecting} onClick={goToGoogle}>
								Conectar com Google
							</Button>
						))}
				</>
			}
		>
			{client.isLoading || !data ? (
				<div className="flex justify-center py-8">
					<Loader />
				</div>
			) : showForm ? (
				<div className="space-y-4">
					<ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-kumo-strong">
						<li>
							No{" "}
							<a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noreferrer" className="text-kumo-brand underline-offset-2 hover:underline">
								Google Cloud
							</a>
							, crie um projeto e ative a <strong>Gmail API</strong>.
						</li>
						<li>
							Em <strong>Tela de consentimento OAuth</strong>, configure o app e, se estiver em teste, adicione como usuário de teste cada conta que for usar.
						</li>
						<li>
							Em <strong>Credenciais</strong>, crie um <strong>ID do cliente OAuth</strong> do tipo <em>Aplicativo da Web</em> e cadastre a URI de redirecionamento abaixo.
						</li>
						<li>Cole aqui o ID e o segredo do cliente. Valem para todas as contas.</li>
					</ol>
					<Field label="URI de redirecionamento autorizada" htmlFor="gmail-redirect" hint="Precisa ser idêntica à cadastrada no Google, incluindo http/https.">
						<div className="flex gap-2">
							<input id="gmail-redirect" readOnly className={`${inputClass} font-mono text-xs`} value={data.redirectUri} onFocus={(e) => e.currentTarget.select()} />
							<Button type="button" variant="secondary" icon={<CopyIcon size={15} />} onClick={copyRedirect} aria-label="Copiar URI" />
						</div>
					</Field>
					<Field label="Client ID" htmlFor="gmail-client-id">
						<input id="gmail-client-id" className={inputClass} value={idValue} onChange={(e) => setClientId(e.target.value)} placeholder="123456-abc.apps.googleusercontent.com" autoComplete="off" spellCheck={false} />
					</Field>
					<Field label="Client Secret" htmlFor="gmail-client-secret" hint={data.hasClientSecret ? "Segredo salvo. Cole outro para substituir." : "Fica só no servidor e nunca volta para o navegador."}>
						<input id="gmail-client-secret" type="password" className={inputClass} value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} placeholder={data.hasClientSecret ? "••••••••••••" : "GOCSPX-…"} autoComplete="off" spellCheck={false} />
					</Field>
				</div>
			) : (
				<div className="space-y-3">
					<p className="text-sm text-kumo-strong">
						Credenciais do Google já configuradas. Ao continuar, o Google pede para você escolher a conta e autorizar a leitura, a alteração e o envio de e-mails.
					</p>
					<button type="button" onClick={() => setEditing(true)} className="text-xs text-kumo-subtle underline-offset-2 hover:text-kumo-default hover:underline">
						Alterar credenciais
					</button>
				</div>
			)}
		</Modal>
	);
}
