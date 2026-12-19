// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Loader, Switch, Tooltip, useKumoToastManager } from "@cloudflare/kumo";
import {
	BellRingingIcon,
	CheckCircleIcon,
	CheckIcon,
	CopyIcon,
	DeviceMobileIcon,
	EyeIcon,
	EyeSlashIcon,
	GlobeIcon,
	InfoIcon,
	LockKeyIcon,
	PaperPlaneTiltIcon,
	PlugsConnectedIcon,
	SignatureIcon,
	UserCircleIcon,
	WarningCircleIcon,
	WrenchIcon,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import {
	type AppSettings,
	DEFAULT_APP_SETTINGS,
	type MailboxNotificationSettings,
	resolveNotificationSettings,
	resolveTrackingSettings,
} from "shared/settings";
import EmailEditor from "~/components/editor/EmailEditor";
import SettingsTabs from "~/components/SettingsTabs";
import { Field, inputClass, SegmentedControl } from "~/components/ui/Field";
import Modal from "~/components/ui/Modal";
import { Callout, Section } from "~/components/ui/SettingsParts";
import { SwapIcon } from "~/components/ui/Micro";
import { usePwa } from "~/hooks/usePwa";
import { collapseVariants, springSoft, staggerContainer, staggerItem } from "~/lib/motion";
import { type BodyFormat, isComplexHtml } from "~/lib/html";
import { htmlToPlainText } from "~/lib/utils";
import api from "~/services/api";
import { useMailbox, useUpdateMailbox, useVault } from "~/queries/mailboxes";
import { useAppSettings, useTestGotify, useUpdateAppSettings } from "~/queries/settings";

export function meta() {
	return [{ title: "Configurações · CF Email" }];
}

const MCP_TOOLS = [
	["list_mailboxes", "Lista as caixas"],
	["list_emails", "Lista e-mails de uma pasta"],
	["get_email", "Lê um e-mail completo"],
	["get_thread", "Carrega uma conversa"],
	["search_emails", "Busca e-mails"],
	["draft_reply", "Cria rascunho de resposta"],
	["create_draft", "Cria um rascunho"],
	["update_draft", "Atualiza um rascunho"],
	["send_reply", "Envia uma resposta"],
	["send_email", "Envia um novo e-mail"],
	["get_email_tracking", "Status de entrega e abertura"],
	["mark_email_read", "Marca como lido/não lido"],
	["move_email", "Move para outra pasta"],
	["delete_email", "Exclui um e-mail"],
] as const;

function ToggleRow({
	title,
	description,
	checked,
	onChange,
	disabled,
}: {
	title: string;
	description?: ReactNode;
	checked: boolean;
	onChange: (v: boolean) => void;
	disabled?: boolean;
}) {
	return (
		<div className={`flex items-start justify-between gap-4 ${disabled ? "opacity-50" : ""}`}>
			<div className="min-w-0">
				<div className="text-sm font-medium text-kumo-default">{title}</div>
				{description && <div className="mt-0.5 text-xs leading-relaxed text-kumo-subtle">{description}</div>}
			</div>
			<Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={title} />
		</div>
	);
}

function CopyField({ value }: { value: string }) {
	const [copied, setCopied] = useState(false);
	return (
		<div className="flex items-center gap-2 rounded-lg bg-kumo-recessed py-1 pl-3 pr-1 ring-1 ring-kumo-line">
			<code className="min-w-0 flex-1 truncate font-mono text-xs text-kumo-default">{value}</code>
			<Tooltip content={copied ? "Copiado!" : "Copiar"} asChild>
				<Button
					variant="ghost"
					shape="square"
					size="sm"
					aria-label="Copiar"
					icon={copied ? <CheckIcon size={14} className="text-kumo-success" /> : <CopyIcon size={14} />}
					onClick={async () => {
						try {
							await navigator.clipboard.writeText(value);
							setCopied(true);
							setTimeout(() => setCopied(false), 1800);
						} catch {
							/* área de transferência indisponível */
						}
					}}
				/>
			</Tooltip>
		</div>
	);
}

type PublicCheck = { state: "idle" } | { state: "checking" } | { state: "ok" } | { state: "blocked"; message: string };

/** Proteção por senha. A senha é uma só para todas as caixas protegidas; age direto no servidor, sem o botão Salvar da página. */
function PasswordSection({ mailboxId, locked }: { mailboxId: string; locked: boolean }) {
	const toast = useKumoToastManager();
	const qc = useQueryClient();
	const { data: vault } = useVault();
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	const [current, setCurrent] = useState("");
	const [busy, setBusy] = useState(false);
	const needsNew = !vault?.hasPassword; // ainda não existe senha: esta caixa vai criá-la
	const mismatch = confirm !== "" && confirm !== password;

	const run = async (action: () => Promise<unknown>, title: string) => {
		setBusy(true);
		try {
			await action();
			setPassword("");
			setConfirm("");
			setCurrent("");
			toast.add({ title });
			// A lista de caixas, a senha e os endereços configurados mudam de uma vez.
			await qc.invalidateQueries();
		} catch (err) {
			toast.add({ title: "Não foi possível concluir", description: err instanceof Error ? err.message : undefined, variant: "error" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<Section
			icon={<LockKeyIcon size={20} weight="duotone" />}
			title="Proteção por senha"
			description="Caixas protegidas somem da lista de caixas até você digitar a senha, que é a mesma para todas (vale por 12 horas neste navegador). O servidor MCP não acessa caixas protegidas."
		>
			{!locked ? (
				<>
					<div className="grid gap-4 sm:grid-cols-2">
						{needsNew ? (
							<>
								<Field label="Crie uma senha" htmlFor="mbx-password">
									<input id="mbx-password" type="password" autoComplete="new-password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
								</Field>
								<Field label="Repita a senha" htmlFor="mbx-password2" hint={mismatch ? "As senhas não coincidem." : "Mínimo de 4 caracteres."}>
									<input id="mbx-password2" type="password" autoComplete="new-password" className={inputClass} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
								</Field>
							</>
						) : (
							!vault?.unlocked && (
								<Field label="Senha das caixas protegidas" htmlFor="mbx-password">
									<input id="mbx-password" type="password" autoComplete="current-password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
								</Field>
							)
						)}
					</div>
					<div>
						<Button
							type="button"
							variant="primary"
							loading={busy}
							disabled={needsNew ? password.length < 4 || password !== confirm : !vault?.unlocked && !password}
							onClick={() => run(() => api.protectMailbox(mailboxId, password || undefined), "Caixa protegida")}
						>
							Proteger esta caixa
						</Button>
					</div>
				</>
			) : (
				<>
					<div className="flex flex-wrap gap-2">
						<Button type="button" variant="secondary" disabled={busy} onClick={() => run(() => api.lockVault(), "Caixas protegidas bloqueadas")}>
							Bloquear agora
						</Button>
						<Button type="button" variant="secondary" disabled={busy} onClick={() => run(() => api.unprotectMailbox(mailboxId), "Proteção removida desta caixa")}>
							Remover proteção desta caixa
						</Button>
					</div>
					<div className="space-y-3 border-t border-kumo-line pt-4">
						<div className="text-[13px] font-medium text-kumo-strong">Alterar a senha (vale para todas as caixas protegidas)</div>
						<div className="grid gap-3 sm:grid-cols-3">
							<input type="password" autoComplete="current-password" aria-label="Senha atual" placeholder="Senha atual" className={inputClass} value={current} onChange={(e) => setCurrent(e.target.value)} />
							<input type="password" autoComplete="new-password" aria-label="Nova senha" placeholder="Nova senha" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
							<input type="password" autoComplete="new-password" aria-label="Repita a nova senha" placeholder="Repita a nova senha" className={inputClass} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
						</div>
						{mismatch && <p className="text-xs text-kumo-danger">As senhas não coincidem.</p>}
						<Button
							type="button"
							variant="secondary"
							loading={busy}
							disabled={!current || password.length < 4 || password !== confirm}
							onClick={() => run(() => api.changeVaultPassword(current, password), "Senha alterada")}
						>
							Alterar senha
						</Button>
					</div>
				</>
			)}
		</Section>
	);
}

export default function SettingsRoute() {
	const { mailboxId } = useParams<{ mailboxId: string }>();
	const toastManager = useKumoToastManager();
	const { data: mailbox } = useMailbox(mailboxId);
	const { data: savedAppSettings } = useAppSettings();
	const updateMailbox = useUpdateMailbox();
	const updateAppSettings = useUpdateAppSettings();
	const testGotify = useTestGotify();

	const origin = typeof window !== "undefined" ? window.location.origin : "";
	const pwa = usePwa();

	// Caixa
	const [displayName, setDisplayName] = useState("");
	const [signatureEnabled, setSignatureEnabled] = useState(false);
	const [signatureHtml, setSignatureHtml] = useState("");
	const [signatureModal, setSignatureModal] = useState(false);
	const [signatureFormat, setSignatureFormat] = useState<BodyFormat>("rich");
	const [trackOpensDefault, setTrackOpensDefault] = useState(false);
	const [notifications, setNotifications] = useState<MailboxNotificationSettings>(resolveNotificationSettings(null));
	// Global
	const [app, setApp] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
	const [showToken, setShowToken] = useState(false);
	const [showEdgeValue, setShowEdgeValue] = useState(false);
	const [publicCheck, setPublicCheck] = useState<PublicCheck>({ state: "idle" });
	const [isSaving, setIsSaving] = useState(false);
	const [justSaved, setJustSaved] = useState(false);
	/** Estado salvo da caixa, para saber se há alterações pendentes. */
	const [mailboxBaseline, setMailboxBaseline] = useState<string | null>(null);

	useEffect(() => {
		if (!mailbox) return;
		const s = mailbox.settings ?? {};
		setDisplayName(s.fromName || mailbox.name || "");
		setSignatureEnabled(Boolean(s.signature?.enabled));
		const sigHtml = s.signature?.html || (s.signature?.text ? `<p>${s.signature.text.replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>` : "");
		setSignatureHtml(sigHtml);
		// HTML que o editor visual perderia (tabelas, estilos) abre direto no modo HTML.
		setSignatureFormat(isComplexHtml(sigHtml) ? "html" : "rich");
		setTrackOpensDefault(resolveTrackingSettings(s.tracking).opens);
		setNotifications(resolveNotificationSettings(s.notifications));
		setMailboxBaseline(null);
	}, [mailbox]);

	useEffect(() => {
		if (savedAppSettings) setApp(savedAppSettings);
	}, [savedAppSettings]);

	const appDirty = useMemo(
		() => savedAppSettings !== undefined && JSON.stringify(savedAppSettings) !== JSON.stringify(app),
		[savedAppSettings, app],
	);

	const mailboxSnapshot = JSON.stringify({ displayName, signatureEnabled, signatureHtml, trackOpensDefault, notifications });
	// A linha de base é capturada logo depois que os campos são preenchidos
	// (e após o editor normalizar a assinatura).
	useEffect(() => {
		if (!mailbox || mailboxBaseline !== null) return;
		const t = setTimeout(() => setMailboxBaseline(mailboxSnapshot), 250);
		return () => clearTimeout(t);
	}, [mailbox, mailboxBaseline, mailboxSnapshot]);
	const mailboxDirty = mailboxBaseline !== null && mailboxBaseline !== mailboxSnapshot;
	const needsInitialSave = !!savedAppSettings && !savedAppSettings.publicUrl;
	const showSaveBar = mailboxDirty || appDirty || needsInitialSave || justSaved;
	const saveHint = appDirty
		? "Há alterações globais não salvas"
		: mailboxDirty
			? "Você tem alterações não salvas"
			: "Salve para definir a URL pública";

	const effectivePublicUrl = app.publicUrl || origin;
	const mcpUrl = `${origin}/mcp`;

	const setGotify = (patch: Partial<AppSettings["gotify"]>) => setApp((a) => ({ ...a, gotify: { ...a.gotify, ...patch } }));

	const handleSave = async () => {
		if (!mailbox || !mailboxId) return;
		setIsSaving(true);
		try {
			await updateMailbox.mutateAsync({
				mailboxId,
				settings: {
					...mailbox.settings,
					fromName: displayName.trim(),
					signature: {
						enabled: signatureEnabled,
						html: signatureHtml,
						text: signatureHtml ? htmlToPlainText(signatureHtml) : "",
					},
					tracking: { opens: trackOpensDefault },
					notifications,
					agentSystemPrompt: undefined,
				},
			});
			// Sem URL pública salva, as notificações não teriam link e o MCP não
			// conseguiria rastrear aberturas; usa o endereço atual como padrão.
			const nextApp = app.publicUrl ? app : { ...app, publicUrl: origin };
			if (appDirty || !savedAppSettings?.publicUrl) await updateAppSettings.mutateAsync(nextApp);
			setMailboxBaseline(mailboxSnapshot);
			setJustSaved(true);
			setTimeout(() => setJustSaved(false), 1600);
		} catch (err) {
			toastManager.add({
				title: "Não foi possível salvar",
				description: err instanceof Error ? err.message : undefined,
				variant: "error",
			});
		} finally {
			setIsSaving(false);
		}
	};

	const handleTestGotify = async () => {
		try {
			await testGotify.mutateAsync({ ...app, gotify: { ...app.gotify, enabled: true } });
			toastManager.add({ title: "Notificação de teste enviada", description: "Confira o seu celular." });
		} catch (err) {
			toastManager.add({
				title: "Falha no teste do Gotify",
				description: err instanceof Error ? err.message : undefined,
				variant: "error",
			});
		}
	};

	const checkPublicAccess = async () => {
		setPublicCheck({ state: "checking" });
		try {
			const res = await fetch(`${effectivePublicUrl}/t/ping`, { credentials: "omit", redirect: "manual", cache: "no-store" });
			if (res.type === "opaqueredirect" || res.status === 302 || res.status === 401 || res.status === 403) {
				setPublicCheck({
					state: "blocked",
					message: "O Cloudflare Access está bloqueando /t/*. Crie uma política “Bypass” para esse caminho.",
				});
				return;
			}
			const text = await res.text().catch(() => "");
			if (res.ok && text.trim() === "ok") setPublicCheck({ state: "ok" });
			else setPublicCheck({ state: "blocked", message: `Resposta inesperada (${res.status}). Confira a URL pública.` });
		} catch {
			setPublicCheck({
				state: "blocked",
				message: "Não foi possível acessar o endereço. Ele pode estar bloqueado pelo Access (CORS) ou indisponível.",
			});
		}
	};

	if (!mailbox) {
		return (
			<div className="flex justify-center py-20">
				<Loader size="lg" />
			</div>
		);
	}

	// O mesmo editor serve à seção e ao modal; só um fica montado por vez.
	const signatureEditor = (
		<EmailEditor
			value={signatureHtml}
			onChange={setSignatureHtml}
			format={signatureFormat}
			onFormatChange={setSignatureFormat}
			placeholder="Ex.: Seu nome · (11) 99999-9999 · seusite.com"
		/>
	);

	return (
		<div className="h-full overflow-y-auto">
			<div className="mx-auto max-w-3xl px-4 pb-28 pt-6 md:px-8 md:pt-8">
				<div className="mb-6">
					<h1 className="text-xl font-semibold tracking-tight text-kumo-default">Configurações</h1>
					<p className="mt-1 text-sm text-kumo-subtle">
						Preferências de <span className="text-kumo-strong">{mailbox.email}</span>. Itens marcados como globais valem para todas as caixas.
					</p>
				</div>

				<SettingsTabs />

				<motion.div variants={staggerContainer(0.06, 0.04)} initial="initial" animate="animate" className="space-y-5">
					{/* Conta */}
					<Section icon={<UserCircleIcon size={20} weight="duotone" />} title="Conta" description="Como você aparece para quem recebe seus e-mails.">
						<div className="grid gap-4 sm:grid-cols-2">
							<Field label="Nome de exibição" htmlFor="display-name">
								<input id="display-name" className={inputClass} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Seu nome" />
							</Field>
							<Field label="Endereço" htmlFor="mailbox-email">
								<input id="mailbox-email" className={inputClass} value={mailbox.email} disabled />
							</Field>
						</div>
					</Section>

					{/* Aplicativo (PWA) */}
					<Section
						icon={<DeviceMobileIcon size={20} weight="duotone" />}
						title="Aplicativo"
						description="Instale o CF Email como aplicativo no celular ou no computador: abre em janela própria, com ícone na tela inicial."
					>
						{pwa.installed ? (
							<Callout tone="success">O CF Email já está instalado neste dispositivo.</Callout>
						) : pwa.canInstall ? (
							<div className="flex flex-wrap items-center gap-3">
								<Button
									type="button"
									variant="primary"
									icon={<DeviceMobileIcon size={15} />}
									onClick={async () => {
										const outcome = await pwa.install();
										if (outcome === "accepted") toastManager.add({ title: "Aplicativo instalado" });
									}}
								>
									Instalar aplicativo
								</Button>
								<span className="text-xs text-kumo-subtle">Funciona offline apenas para mostrar o aviso de conexão; seus e-mails nunca ficam salvos no aparelho.</span>
							</div>
						) : pwa.isIos ? (
							<Callout>
								No iPhone/iPad, abra no Safari, toque em <strong className="text-kumo-default">Compartilhar</strong> e escolha{" "}
								<strong className="text-kumo-default">Adicionar à Tela de Início</strong>.
							</Callout>
						) : (
							<Callout>
								Use o menu do navegador e escolha <strong className="text-kumo-default">Instalar aplicativo</strong> (Chrome/Edge) ou{" "}
								<strong className="text-kumo-default">Adicionar à tela inicial</strong>. A opção só aparece em conexão segura (HTTPS) e depois da primeira visita.
							</Callout>
						)}
					</Section>

					{mailboxId && <PasswordSection mailboxId={mailboxId} locked={!!mailbox.locked} />}

					{/* Assinatura */}
					<Section icon={<SignatureIcon size={20} weight="duotone" />} title="Assinatura" description="Adicionada automaticamente ao final de novas mensagens, respostas e encaminhamentos.">
						<ToggleRow title="Usar assinatura" checked={signatureEnabled} onChange={setSignatureEnabled} />
						<div className={signatureEnabled ? "" : "pointer-events-none opacity-50"}>
							<div className="mb-2 flex justify-end">
								<Button type="button" variant="secondary" size="xs" onClick={() => setSignatureModal(true)}>
									Abrir em tela maior
								</Button>
							</div>
							{!signatureModal && signatureEditor}
						</div>
						<Modal
							open={signatureModal}
							onOpenChange={setSignatureModal}
							width="xl"
							icon={<SignatureIcon size={20} weight="duotone" />}
							title="Editar assinatura"
							description="As alterações valem para a assinatura; lembre de salvar depois de fechar."
							footer={<Button variant="primary" onClick={() => setSignatureModal(false)}>Concluir</Button>}
						>
							{signatureModal && signatureEditor}
						</Modal>
					</Section>

					{/* Rastreamento */}
					<Section
						icon={<EyeIcon size={20} weight="duotone" />}
						title="Confirmação de entrega e abertura"
						description="Acompanhe se seus e-mails foram aceitos para entrega e quando foram abertos."
					>
						<Callout>
							<strong className="text-kumo-default">Entrega:</strong> todo envio registra se o Cloudflare Email Service aceitou a mensagem (ou o erro, se falhar).{" "}
							<strong className="text-kumo-default">Abertura:</strong> um pixel invisível é incluído no e-mail; quando o destinatário carrega as imagens, a abertura é registrada.
							Recibos de leitura padrão (MDN) não são suportados pelo Email Service.
						</Callout>

						<ToggleRow
							title="Rastrear abertura por padrão"
							description="Define o estado inicial do botão “Rastrear abertura” no editor. Também vale para envios pelo MCP."
							checked={trackOpensDefault}
							onChange={setTrackOpensDefault}
						/>

						<Field
							label={
								<>
									URL pública <span className="rounded bg-kumo-fill px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-kumo-subtle">global</span>
								</>
							}
							htmlFor="public-url"
							hint={
								<>
									Usada no pixel de abertura e nos links das notificações. Se vazio, usa o endereço atual ({origin || "—"}). O caminho{" "}
									<code className="rounded bg-kumo-fill px-1 text-kumo-strong">/t/*</code> precisa estar liberado no Cloudflare Access.
								</>
							}
						>
							<div className="flex flex-col gap-2 sm:flex-row">
								<input
									id="public-url"
									className={inputClass}
									value={app.publicUrl}
									placeholder={origin || "https://inbox.seudominio.com"}
									onChange={(e) => {
										setApp((a) => ({ ...a, publicUrl: e.target.value }));
										setPublicCheck({ state: "idle" });
									}}
								/>
								<Button
									type="button"
									variant="secondary"
									icon={<GlobeIcon size={15} />}
									loading={publicCheck.state === "checking"}
									onClick={checkPublicAccess}
									className="shrink-0"
								>
									Testar acesso público
								</Button>
							</div>
						</Field>
						<AnimatePresence initial={false} mode="wait">
						{publicCheck.state === "ok" && (
							<motion.div key="ok" variants={collapseVariants} initial="initial" animate="animate" exit="exit" className="overflow-hidden">
								<Callout tone="success">Tudo certo: o pixel de rastreamento está acessível publicamente.</Callout>
							</motion.div>
						)}
						{publicCheck.state === "blocked" && (
							<motion.div key="blocked" variants={collapseVariants} initial="initial" animate="animate" exit="exit" className="overflow-hidden">
							<Callout tone="danger">
								{publicCheck.message}
								<div className="mt-1 text-kumo-subtle">
									Zero Trust → Access → Aplicações → adicione uma aplicação para <code>{effectivePublicUrl.replace(/^https?:\/\//, "")}/t/*</code> com
									política de ação <strong>Bypass</strong> para “Everyone”.
								</div>
							</Callout>
							</motion.div>
						)}
						</AnimatePresence>
					</Section>

					{/* Notificações */}
					<Section
						icon={<BellRingingIcon size={20} weight="duotone" />}
						title="Notificações no celular (Gotify)"
						description={
							<>
								Receba avisos push pelo{" "}
								<a href="https://gotify.net" target="_blank" rel="noreferrer" className="text-kumo-link hover:underline">
									Gotify
								</a>
								. Crie um aplicativo no seu servidor Gotify e cole o token abaixo.
							</>
						}
						badge={<span className="rounded bg-kumo-fill px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-kumo-subtle">servidor global</span>}
					>
						<ToggleRow title="Ativar notificações" checked={app.gotify.enabled} onChange={(v) => setGotify({ enabled: v })} />

						<div className={`space-y-4 ${app.gotify.enabled ? "" : "pointer-events-none opacity-50"}`}>
							<div className="grid gap-4 sm:grid-cols-2">
								<Field label="Servidor Gotify" htmlFor="gotify-url">
									<input
										id="gotify-url"
										className={inputClass}
										value={app.gotify.url}
										placeholder="https://gotify.seudominio.com"
										onChange={(e) => setGotify({ url: e.target.value })}
									/>
								</Field>
								<Field label="Token do aplicativo" htmlFor="gotify-token">
									<div className="relative">
										<input
											id="gotify-token"
											type={showToken ? "text" : "password"}
											className={`${inputClass} pr-10 font-mono`}
											value={app.gotify.token}
											placeholder="AbCdEf123…"
											autoComplete="off"
											onChange={(e) => setGotify({ token: e.target.value })}
										/>
										<button
											type="button"
											onClick={() => setShowToken((v) => !v)}
											aria-label={showToken ? "Ocultar token" : "Mostrar token"}
											className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
										>
											{showToken ? <EyeSlashIcon size={15} /> : <EyeIcon size={15} />}
										</button>
									</div>
								</Field>
							</div>

							<div className="rounded-xl bg-kumo-recessed p-4 ring-1 ring-kumo-line">
								<div className="mb-1 text-sm font-medium text-kumo-default">Autenticação de borda (opcional)</div>
								<p className="mb-3 text-xs leading-relaxed text-kumo-subtle">
									Use se o proxy na frente do Gotify exige um cabeçalho secreto injetado pelo Cloudflare (ex.: <code className="rounded bg-kumo-fill px-1 text-kumo-strong">Edge-Auth-Token</code>).
									Como o app e o Gotify ficam na mesma zona do Cloudflare, a chamada do Worker não passa pelo Cloudflare e o cabeçalho não é injetado, então o app precisa enviá-lo.
								</p>
								<div className="grid gap-4 sm:grid-cols-2">
									<Field label="Nome do cabeçalho" htmlFor="gotify-edge-name">
										<input
											id="gotify-edge-name"
											className={`${inputClass} font-mono`}
											value={app.gotify.edgeHeaderName}
											placeholder="Edge-Auth-Token"
											autoComplete="off"
											spellCheck={false}
											onChange={(e) => setGotify({ edgeHeaderName: e.target.value })}
										/>
									</Field>
									<Field label="Valor (segredo)" htmlFor="gotify-edge-value">
										<div className="relative">
											<input
												id="gotify-edge-value"
												type={showEdgeValue ? "text" : "password"}
												className={`${inputClass} pr-10 font-mono`}
												value={app.gotify.edgeHeaderValue}
												placeholder="••••••••"
												autoComplete="off"
												spellCheck={false}
												onChange={(e) => setGotify({ edgeHeaderValue: e.target.value })}
											/>
											<button
												type="button"
												onClick={() => setShowEdgeValue((v) => !v)}
												aria-label={showEdgeValue ? "Ocultar valor" : "Mostrar valor"}
												className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
											>
												{showEdgeValue ? <EyeSlashIcon size={15} /> : <EyeIcon size={15} />}
											</button>
										</div>
									</Field>
								</div>
							</div>

							<Field label={`Prioridade padrão: ${app.gotify.priority}`} hint="No app Android do Gotify: 0 não alerta · 1–3 silenciosa · 4–7 normal (com som) · 8–10 alta (aparece em destaque). Falhas de envio usam no mínimo 8.">
								<input
									type="range"
									min={0}
									max={10}
									value={app.gotify.priority}
									onChange={(e) => setGotify({ priority: Number(e.target.value) })}
									className="w-full rounded accent-[var(--color-kumo-brand)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-kumo-brand/70"
								/>
							</Field>

							<div className="flex flex-wrap items-center gap-2">
								<Button
									type="button"
									variant="secondary"
									icon={<PaperPlaneTiltIcon size={15} />}
									loading={testGotify.isPending}
									disabled={!app.gotify.url || !app.gotify.token}
									onClick={handleTestGotify}
								>
									Enviar notificação de teste
								</Button>
								<span className="text-xs text-kumo-subtle">Usa os valores preenchidos, mesmo antes de salvar.</span>
							</div>

							<div className="rounded-xl bg-kumo-recessed p-4 ring-1 ring-kumo-line">
								<div className="mb-3 text-xs font-semibold uppercase tracking-wider text-kumo-subtle">Avisar nesta caixa quando…</div>
								<div className="space-y-4">
									<ToggleRow
										title="Chegar um novo e-mail"
										description="Mostra remetente, assunto e um trecho da mensagem."
										checked={notifications.newEmail}
										onChange={(v) => setNotifications((n) => ({ ...n, newEmail: v }))}
									/>
									<div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
										<div>
											<div className="text-sm font-medium text-kumo-default">Um e-mail rastreado for aberto</div>
											<div className="mt-0.5 text-xs text-kumo-subtle">Aberturas suspeitas (robôs, pré-carregamento) não geram aviso.</div>
										</div>
										<SegmentedControl
											size="xs"
											value={notifications.opens}
											onChange={(v) => setNotifications((n) => ({ ...n, opens: v }))}
											options={[
												{ value: "off", label: "Nunca" },
												{ value: "first", label: "1ª abertura" },
												{ value: "all", label: "Todas" },
											]}
										/>
									</div>
									<ToggleRow
										title="Um envio falhar"
										description="Útil principalmente para envios feitos por ferramentas de IA via MCP."
										checked={notifications.failures}
										onChange={(v) => setNotifications((n) => ({ ...n, failures: v }))}
									/>
								</div>
							</div>
						</div>
					</Section>

					{/* MCP */}
					<Section
						icon={<PlugsConnectedIcon size={20} weight="duotone" />}
						title="Integração MCP"
						description="Conecte assistentes de IA (Claude Code, Cursor etc.) para ler, buscar, rascunhar e enviar e-mails desta aplicação."
					>
						<Field label="URL do servidor">
							<CopyField value={mcpUrl} />
						</Field>
						<Field label="Adicionar ao Claude Code">
							<CopyField value={`claude mcp add --transport http cf-email ${mcpUrl}`} />
						</Field>
						<Callout tone="warning">
							O endpoint <code>/mcp</code> fica atrás do Cloudflare Access. Clientes MCP precisam de um token de serviço do Access
							(cabeçalhos <code>CF-Access-Client-Id</code> e <code>CF-Access-Client-Secret</code>) ou de uma política que permita o acesso.
							Quem acessa o MCP pode operar em qualquer caixa.
						</Callout>
						<div>
							<div className="mb-2 text-xs font-semibold uppercase tracking-wider text-kumo-subtle">Ferramentas disponíveis</div>
							<div className="grid gap-px overflow-hidden rounded-xl bg-kumo-line ring-1 ring-kumo-line sm:grid-cols-2">
								{MCP_TOOLS.map(([name, desc]) => (
									<div key={name} className="flex items-center gap-2.5 bg-kumo-base px-3 py-2">
										<WrenchIcon size={12} className="shrink-0 text-kumo-brand" />
										<code className="truncate text-xs text-kumo-default">{name}</code>
										<span className="ml-auto truncate text-[11px] text-kumo-subtle">{desc}</span>
									</div>
								))}
							</div>
						</div>
					</Section>
				</motion.div>
			</div>

			{/* Barra de salvar: aparece só quando há algo para salvar */}
			<div className="pointer-events-none sticky bottom-0 flex justify-center px-4 pb-4">
				<AnimatePresence>
					{showSaveBar && (
						<motion.div
							key="savebar"
							initial={{ y: 80, opacity: 0, scale: 0.96 }}
							animate={{ y: 0, opacity: 1, scale: 1 }}
							exit={{ y: 80, opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
							transition={springSoft}
							className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-kumo-elevated/95 py-2 pl-4 pr-2 shadow-2xl shadow-black/50 ring-1 ring-kumo-line backdrop-blur"
						>
							<AnimatePresence mode="wait" initial={false}>
								<motion.span
									key={justSaved ? "saved" : saveHint}
									initial={{ opacity: 0, y: 4 }}
									animate={{ opacity: 1, y: 0 }}
									exit={{ opacity: 0, y: -4 }}
									transition={{ duration: 0.15 }}
									className={`flex items-center gap-1.5 text-xs ${justSaved ? "font-medium text-kumo-success" : "text-kumo-subtle"}`}
								>
									{justSaved ? (
										<>
											<CheckCircleIcon size={15} weight="fill" /> Alterações salvas
										</>
									) : (
										<>
											<span className="h-1.5 w-1.5 animate-pulse rounded-full bg-kumo-warning" />
											{saveHint}
										</>
									)}
								</motion.span>
							</AnimatePresence>
							<Button
								variant="primary"
								onClick={handleSave}
								loading={isSaving}
								disabled={justSaved}
								icon={justSaved ? <SwapIcon id="ok"><CheckIcon size={15} weight="bold" /></SwapIcon> : undefined}
							>
								{justSaved ? "Salvo" : "Salvar alterações"}
							</Button>
						</motion.div>
					)}
				</AnimatePresence>
			</div>
		</div>
	);
}
