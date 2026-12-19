// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Loader, useKumoToastManager } from "@cloudflare/kumo";
import {
	ArrowRightIcon,
	CaretDownIcon,
	EnvelopeSimpleIcon,
	EnvelopeSimpleOpenIcon,
	GlobeSimpleIcon,
	LockKeyIcon,
	PlusIcon,
	TrashIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link as RouterLink, useNavigate, useSearchParams } from "react-router";
import AddGmailModal from "~/components/AddGmailModal";
import Avatar from "~/components/ui/Avatar";
import { Field, inputClass } from "~/components/ui/Field";
import Modal from "~/components/ui/Modal";
import { EASE_OUT, staggerContainer, staggerItem } from "~/lib/motion";
import api from "~/services/api";
import { useCreateMailbox, useDeleteMailbox, useMailboxes, useVault } from "~/queries/mailboxes";
import { queryKeys } from "~/queries/keys";

export function meta() {
	return [{ title: "Caixas de e-mail · CF Email" }];
}

function sanitizePrefix(value: string) {
	return value.toLowerCase().replace(/\s+/g, ".").replace(/[^a-z0-9._+-]/g, "");
}

export default function HomeRoute() {
	const toastManager = useKumoToastManager();
	const { data: mailboxes = [], refetch: refetchMailboxes, isFetched: mailboxesFetched } = useMailboxes();
	const qc = useQueryClient();
	const { data: vault } = useVault();
	const [vaultOpen, setVaultOpen] = useState(false);
	const [vaultPassword, setVaultPassword] = useState("");
	const [vaultError, setVaultError] = useState<string | null>(null);
	const [vaultBusy, setVaultBusy] = useState(false);
	const [forgot, setForgot] = useState(false);
	const { data: protectedIds = [] } = useQuery({
		queryKey: [...queryKeys.vault, "protected"],
		queryFn: () => api.getProtectedIds(),
		enabled: vaultOpen && forgot,
	});
	const createMailbox = useCreateMailbox();
	const deleteMailbox = useDeleteMailbox();

	const { data: configData } = useQuery({
		queryKey: queryKeys.config,
		queryFn: () => api.getConfig(),
		staleTime: Infinity,
	});

	const domains = configData?.domains ?? [];
	const emailAddresses = configData?.emailAddresses ?? [];

	const [isGmailOpen, setIsGmailOpen] = useState(false);
	const [search] = useSearchParams();
	const navigate = useNavigate();

	// Erro de volta do consentimento do Google (/?gmail=error&msg=…).
	useEffect(() => {
		if (search.get("gmail") !== "error") return;
		toastManager.add({ title: "Não foi possível conectar o Gmail", description: search.get("msg") ?? undefined, variant: "error" });
		navigate("/", { replace: true });
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const [isCreateOpen, setIsCreateOpen] = useState(false);
	const [newPrefix, setNewPrefix] = useState("");
	const [selectedDomain, setSelectedDomain] = useState("");
	const [newName, setNewName] = useState("");
	const [createError, setCreateError] = useState<string | null>(null);
	const [mailboxToDelete, setMailboxToDelete] = useState<{ id: string; email: string } | null>(null);

	useEffect(() => {
		if (domains.length > 0 && !selectedDomain) setSelectedDomain(domains[0]);
	}, [domains, selectedDomain]);

	// Cria automaticamente as caixas listadas em EMAIL_ADDRESSES (uma vez).
	const autoCreateDone = useRef(false);
	useEffect(() => {
		if (autoCreateDone.current) return;
		if (emailAddresses.length === 0 || !mailboxesFetched) return;
		const existing = new Set(mailboxes.map((m) => m.email.toLowerCase()));
		const toCreate = emailAddresses.filter((addr) => !existing.has(addr.toLowerCase()));
		autoCreateDone.current = true;
		if (toCreate.length === 0) return;
		let cancelled = false;
		Promise.all(
			toCreate.map((addr) => api.createMailbox(addr, addr.split("@")[0] || addr).catch(() => {})),
		).then(() => {
			if (!cancelled) refetchMailboxes();
		});
		return () => {
			cancelled = true;
		};
	}, [emailAddresses, mailboxes, mailboxesFetched, refetchMailboxes]);

	const openCreate = () => {
		setCreateError(null);
		setNewPrefix("");
		setNewName("");
		setIsCreateOpen(true);
	};

	const handleCreate = async (e: FormEvent) => {
		e.preventDefault();
		setCreateError(null);
		if (!newPrefix || !selectedDomain) {
			setCreateError("Informe o endereço da caixa.");
			return;
		}
		const email = `${newPrefix}@${selectedDomain}`;
		try {
			await createMailbox.mutateAsync({ email, name: newName.trim() || newPrefix });
			toastManager.add({ title: "Caixa criada", description: email });
			setIsCreateOpen(false);
		} catch (err: unknown) {
			setCreateError((err instanceof Error ? err.message : null) || "Não foi possível criar a caixa.");
		}
	};

	const openVault = () => {
		setVaultPassword("");
		setVaultError(null);
		setForgot(false);
		setVaultOpen(true);
	};

	const handleUnlockVault = async (e: FormEvent) => {
		e.preventDefault();
		if (!vaultPassword || vaultBusy) return;
		setVaultBusy(true);
		setVaultError(null);
		try {
			await api.unlockVault(vaultPassword);
			setVaultOpen(false);
			// Lista de caixas, endereços configurados e estado da senha mudam juntos.
			await qc.invalidateQueries();
		} catch (err) {
			setVaultError(err instanceof Error ? err.message : "Não foi possível desbloquear.");
			setVaultPassword("");
		} finally {
			setVaultBusy(false);
		}
	};

	const handleLockVault = async () => {
		await api.lockVault();
		await qc.invalidateQueries();
	};

	const handleDelete = async () => {
		if (!mailboxToDelete) return;
		try {
			await deleteMailbox.mutateAsync(mailboxToDelete.id);
			toastManager.add({ title: "Caixa excluída", description: mailboxToDelete.email });
			setMailboxToDelete(null);
		} catch {
			toastManager.add({ title: "Não foi possível excluir a caixa", variant: "error" });
		}
	};

	const isConfigured = emailAddresses.length > 0;
	// Endereços configurados + caixas existentes (inclui as criadas ao adicionar uma conta Gmail).
	const configuredSet = new Set(emailAddresses.map((a) => a.toLowerCase()));
	const accounts = [
		...emailAddresses.map((addr) => ({ id: addr, email: addr })),
		...mailboxes.filter((m) => !configuredSet.has(m.email.toLowerCase())).map((m) => ({ id: m.id, email: m.email })),
	].map((a) => ({ ...a, locked: !!mailboxes.find((m) => m.id === a.id)?.locked, name: a.email.split("@")[0] || a.email, removable: !configuredSet.has(a.email.toLowerCase()) }));
	const isLoading = !configData;
	const previewEmail = `${newPrefix || "nome"}@${selectedDomain || "dominio.com"}`;
	const previewName = newName.trim() || newPrefix || "Nome";

	return (
		<div className="relative min-h-dvh overflow-hidden bg-kumo-surface">
			{/* Brilho de fundo */}
			<div className="pointer-events-none absolute -top-40 left-1/2 h-[480px] w-[900px] -translate-x-1/2 rounded-full bg-kumo-brand/10 blur-3xl" />

			<div className="relative mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-20">
				<motion.div
					initial={{ opacity: 0, y: 12 }}
					animate={{ opacity: 1, y: 0 }}
					transition={{ duration: 0.45, ease: EASE_OUT }}
					className="mb-10 flex flex-col items-start gap-6 sm:flex-row sm:items-end sm:justify-between"
				>
					<div>
						<motion.div
							initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
							animate={{ scale: 1, rotate: 0, opacity: 1 }}
							transition={{ type: "spring", stiffness: 380, damping: 16, delay: 0.05 }}
							whileHover={{ rotate: -8, scale: 1.06 }}
							className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-kumo-brand to-amber-500 text-white shadow-lg shadow-kumo-brand/30"
						>
							<EnvelopeSimpleOpenIcon size={26} weight="duotone" />
						</motion.div>
						<h1 className="text-[28px] font-bold tracking-tight text-kumo-default">Suas caixas de e-mail</h1>
						<p className="mt-1.5 text-sm text-kumo-subtle">Escolha uma caixa para ler, escrever e acompanhar suas mensagens.</p>
						{domains.length > 0 && (
							<div className="mt-3 flex flex-wrap gap-1.5">
								{domains.map((d) => (
									<span
										key={d}
										className="inline-flex items-center gap-1.5 rounded-full bg-kumo-base px-2.5 py-1 text-xs text-kumo-strong ring-1 ring-kumo-line"
									>
										<GlobeSimpleIcon size={12} />
										{d}
									</span>
								))}
							</div>
						)}
					</div>
					{accounts.length > 0 && (
						<div className="flex flex-wrap gap-2">
							<Button variant="secondary" icon={<EnvelopeSimpleIcon size={16} />} onClick={() => setIsGmailOpen(true)}>
								Adicionar conta Gmail
							</Button>
							{!isConfigured && (
								<Button variant="primary" icon={<PlusIcon size={16} weight="bold" />} onClick={openCreate}>
									Nova caixa
								</Button>
							)}
						</div>
					)}
				</motion.div>

				{isLoading ? (
					<div className="flex justify-center py-20">
						<Loader size="lg" />
					</div>
				) : accounts.length > 0 ? (
					<motion.div variants={staggerContainer(0.05, 0.15)} initial="initial" animate="animate" className="grid gap-3 sm:grid-cols-2">
						<AnimatePresence initial={false}>
						{accounts.map((account) => (
							<motion.div
								key={account.id}
								layout
								variants={staggerItem}
								exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.18 } }}
							>
							<RouterLink
								to={`/mailbox/${account.id}`}
								className="group relative flex items-center gap-4 rounded-2xl bg-kumo-base p-4 no-underline ring-1 ring-kumo-line transition-all hover:-translate-y-0.5 hover:bg-kumo-elevated hover:ring-kumo-interact hover:shadow-xl hover:shadow-black/30"
							>
								<Avatar name={account.name} email={account.email} size="lg" />
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-1.5 truncate text-sm font-semibold capitalize text-kumo-default">
										{account.name}
										{account.locked && <LockKeyIcon size={13} weight="fill" className="shrink-0 text-kumo-subtle" aria-label="Protegida por senha" />}
									</div>
									<div className="truncate text-[13px] text-kumo-subtle">{account.email}</div>
								</div>
								{account.removable && (
									<button
										type="button"
										aria-label={`Excluir a caixa ${account.email}`}
										onClick={(e) => {
											e.preventDefault();
											e.stopPropagation();
											setMailboxToDelete({ id: account.id, email: account.email });
										}}
										className="rounded-lg p-2 text-kumo-inactive opacity-0 transition hover:bg-kumo-danger/10 hover:text-kumo-danger focus:opacity-100 group-hover:opacity-100"
									>
										<TrashIcon size={16} />
									</button>
								)}
								<ArrowRightIcon
									size={16}
									className="shrink-0 text-kumo-inactive transition-transform duration-200 group-hover:translate-x-1 group-hover:text-kumo-brand"
								/>
							</RouterLink>
							</motion.div>
						))}
						</AnimatePresence>
						<motion.button
							layout
							variants={staggerItem}
							type="button"
							onClick={() => setIsGmailOpen(true)}
							className="group flex min-h-[76px] cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-kumo-line bg-transparent text-sm font-medium text-kumo-subtle transition-colors hover:border-kumo-brand/60 hover:bg-kumo-brand/5 hover:text-kumo-brand"
						>
							<EnvelopeSimpleIcon size={16} />
							Adicionar conta Gmail
						</motion.button>
						{!isConfigured && (
							<motion.button
								layout
								variants={staggerItem}
								type="button"
								onClick={openCreate}
								className="group flex min-h-[76px] cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-kumo-line bg-transparent text-sm font-medium text-kumo-subtle transition-colors hover:border-kumo-brand/60 hover:bg-kumo-brand/5 hover:text-kumo-brand"
							>
								<PlusIcon size={16} weight="bold" className="transition-transform duration-300 group-hover:rotate-90" />
								Adicionar caixa
							</motion.button>
						)}
					</motion.div>
				) : (
					<motion.div
						initial={{ opacity: 0, y: 12 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{ duration: 0.4, ease: EASE_OUT, delay: 0.1 }}
						className="flex flex-col items-center rounded-2xl bg-kumo-base px-6 py-16 text-center ring-1 ring-kumo-line"
					>
						<div className="mb-5 flex h-16 w-16 animate-float items-center justify-center rounded-2xl bg-kumo-fill text-kumo-subtle">
							<EnvelopeSimpleIcon size={32} weight="duotone" />
						</div>
						<h3 className="mb-1.5 text-base font-semibold text-kumo-default">Nenhuma caixa ainda</h3>
						<p className="mb-6 max-w-sm text-sm text-kumo-subtle">
							{isConfigured
								? "O roteamento está configurado, mas nenhuma caixa foi criada ainda. Elas aparecerão aqui automaticamente."
								: "Crie uma caixa para começar a enviar e receber e-mails com o seu domínio."}
						</p>
						<div className="flex flex-wrap justify-center gap-2">
							{!isConfigured && (
								<Button variant="primary" icon={<PlusIcon size={16} weight="bold" />} onClick={openCreate}>
									Criar primeira caixa
								</Button>
							)}
							<Button variant="secondary" icon={<EnvelopeSimpleIcon size={16} />} onClick={() => setIsGmailOpen(true)}>
								Adicionar conta Gmail
							</Button>
						</div>
					</motion.div>
				)}
			</div>

			{/* Caixas protegidas: ficam fora da lista até digitar a senha */}
			{vault?.hasPassword && (
				<div className="relative mx-auto -mt-6 flex max-w-3xl justify-center px-4 pb-12 md:px-6">
					<button
						type="button"
						onClick={vault.unlocked ? handleLockVault : openVault}
						className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-transparent px-4 py-2 text-[13px] text-kumo-subtle ring-1 ring-kumo-line transition-colors hover:bg-kumo-base hover:text-kumo-default"
					>
						<LockKeyIcon size={14} weight={vault.unlocked ? "fill" : "regular"} />
						{vault.unlocked ? "Ocultar caixas protegidas" : "Mostrar caixas protegidas"}
					</button>
				</div>
			)}

			<Modal
				open={vaultOpen}
				onOpenChange={setVaultOpen}
				width="md"
				icon={<LockKeyIcon size={20} weight="duotone" />}
				title={forgot ? "Esqueci a senha" : "Caixas protegidas"}
				description={
					forgot
						? "Sem a senha não dá para abrir essas caixas, mas é possível excluí-las. Os e-mails delas não poderão ser recuperados."
						: "Digite a senha para listar e abrir as caixas protegidas."
				}
				onSubmit={forgot ? undefined : handleUnlockVault}
				footer={
					forgot ? (
						<Button type="button" variant="secondary" onClick={() => setForgot(false)}>
							Voltar
						</Button>
					) : (
						<>
							<Button type="button" variant="secondary" onClick={() => setVaultOpen(false)}>
								Cancelar
							</Button>
							<Button type="submit" variant="primary" loading={vaultBusy} disabled={!vaultPassword}>
								Desbloquear
							</Button>
						</>
					)
				}
			>
				{forgot ? (
					<ul className="divide-y divide-kumo-line overflow-hidden rounded-xl ring-1 ring-kumo-line">
						{protectedIds.map((id) => (
							<li key={id} className="flex items-center gap-3 px-3 py-2.5">
								<span className="min-w-0 flex-1 truncate text-sm text-kumo-default">{id}</span>
								<button
									type="button"
									aria-label={`Excluir a caixa ${id}`}
									onClick={() => {
										setVaultOpen(false);
										setMailboxToDelete({ id, email: id });
									}}
									className="rounded-lg p-2 text-kumo-subtle hover:bg-kumo-danger/10 hover:text-kumo-danger"
								>
									<TrashIcon size={16} />
								</button>
							</li>
						))}
						{protectedIds.length === 0 && <li className="px-3 py-4 text-center text-sm text-kumo-subtle">Nenhuma caixa protegida.</li>}
					</ul>
				) : (
					<div className="space-y-3">
						{vaultError && (
							<div key={vaultError} role="alert" className="flex animate-shake items-start gap-2 rounded-lg bg-kumo-danger/10 px-3 py-2.5 text-sm text-kumo-danger ring-1 ring-kumo-danger/25">
								<WarningCircleIcon size={18} className="mt-px shrink-0" />
								{vaultError}
							</div>
						)}
						<input
							type="password"
							autoFocus
							autoComplete="off"
							className={inputClass}
							value={vaultPassword}
							onChange={(e) => setVaultPassword(e.target.value)}
							placeholder="Senha"
							aria-label="Senha das caixas protegidas"
						/>
						<button type="button" onClick={() => setForgot(true)} className="text-[13px] text-kumo-subtle hover:text-kumo-danger">
							Esqueci a senha
						</button>
					</div>
				)}
			</Modal>

			<AddGmailModal open={isGmailOpen} onOpenChange={setIsGmailOpen} />

			{/* Criar caixa */}
			<Modal
				open={isCreateOpen}
				onOpenChange={setIsCreateOpen}
				width="md"
				icon={<EnvelopeSimpleIcon size={20} weight="duotone" />}
				title="Nova caixa de e-mail"
				description="Crie um endereço no seu domínio para enviar e receber mensagens."
				onSubmit={handleCreate}
				footer={
					<>
						<Button type="button" variant="secondary" onClick={() => setIsCreateOpen(false)}>
							Cancelar
						</Button>
						<Button
							type="submit"
							variant="primary"
							loading={createMailbox.isPending}
							disabled={!selectedDomain || !newPrefix}
						>
							Criar caixa
						</Button>
					</>
				}
			>
				<div className="space-y-5">
					{createError && (
						<div key={createError} className="flex animate-shake items-start gap-2 rounded-lg bg-kumo-danger/10 px-3 py-2.5 text-sm text-kumo-danger ring-1 ring-kumo-danger/25">
							<WarningCircleIcon size={18} className="mt-px shrink-0" />
							{createError}
						</div>
					)}

					<Field label="Endereço" htmlFor="mailbox-prefix">
						<div className="flex h-10 items-stretch overflow-hidden rounded-lg bg-kumo-control ring-1 ring-kumo-line transition focus-within:ring-2 focus-within:ring-kumo-brand/60">
							<input
								id="mailbox-prefix"
								autoFocus
								placeholder="contato"
								value={newPrefix}
								onChange={(e) => setNewPrefix(sanitizePrefix(e.target.value))}
								className="min-w-0 flex-1 bg-transparent px-3 text-sm text-kumo-default placeholder:text-kumo-inactive focus:outline-none"
								autoComplete="off"
								spellCheck={false}
							/>
							<div className="flex items-center border-l border-kumo-line bg-kumo-recessed text-sm text-kumo-strong">
								<span className="pl-3 text-kumo-subtle">@</span>
								{domains.length > 1 ? (
									<div className="relative">
										<select
											aria-label="Domínio"
											value={selectedDomain}
											onChange={(e) => setSelectedDomain(e.target.value)}
											className="h-full cursor-pointer appearance-none bg-transparent py-0 pl-0.5 pr-8 text-sm text-kumo-default focus:outline-none"
										>
											{domains.map((d) => (
												<option key={d} value={d} className="bg-kumo-elevated">
													{d}
												</option>
											))}
										</select>
										<CaretDownIcon
											size={12}
											className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-kumo-subtle"
										/>
									</div>
								) : (
									<span className="pl-0.5 pr-3">{selectedDomain || "sem domínio"}</span>
								)}
							</div>
						</div>
					</Field>

					<Field
						label="Nome de exibição"
						optional
						htmlFor="mailbox-name"
						hint="Aparece como remetente nos e-mails que você enviar."
					>
						<input
							id="mailbox-name"
							className={`${inputClass} h-10`}
							placeholder="Ex.: Equipe de Contato"
							value={newName}
							onChange={(e) => setNewName(e.target.value)}
						/>
					</Field>

					<div className="flex items-center gap-3 rounded-xl bg-kumo-recessed p-3 ring-1 ring-kumo-line">
						<Avatar name={previewName} email={previewEmail} size="md" />
						<div className="min-w-0">
							<div className="text-[11px] uppercase tracking-wider text-kumo-inactive">Os destinatários verão</div>
							<div className="truncate text-sm text-kumo-default">
								<span className="font-medium">{previewName}</span>{" "}
								<span className="text-kumo-subtle">&lt;{previewEmail}&gt;</span>
							</div>
						</div>
					</div>
				</div>
			</Modal>

			{/* Excluir caixa */}
			<Modal
				open={mailboxToDelete !== null}
				onOpenChange={(open) => !open && setMailboxToDelete(null)}
				tone="danger"
				icon={<TrashIcon size={20} weight="duotone" />}
				title="Excluir caixa?"
				description={
					<>
						A caixa <strong className="text-kumo-default">{mailboxToDelete?.email}</strong> deixará de aparecer e de
						receber novos e-mails. Essa ação não pode ser desfeita.
					</>
				}
				footer={
					<>
						<Button variant="secondary" onClick={() => setMailboxToDelete(null)}>
							Cancelar
						</Button>
						<Button variant="destructive" loading={deleteMailbox.isPending} onClick={handleDelete}>
							Excluir caixa
						</Button>
					</>
				}
			/>
		</div>
	);
}
