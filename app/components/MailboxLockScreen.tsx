import { Button } from "@cloudflare/kumo";
import { LockKeyIcon, TrashIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import Modal from "~/components/ui/Modal";
import { inputClass } from "~/components/ui/Field";
import { EASE_OUT } from "~/lib/motion";
import { useDeleteMailbox } from "~/queries/mailboxes";
import api from "~/services/api";

/** Tela mostrada no lugar da caixa enquanto a senha não é informada. */
export default function MailboxLockScreen({ mailboxId }: { mailboxId: string }) {
	const qc = useQueryClient();
	const navigate = useNavigate();
	const deleteMailbox = useDeleteMailbox();
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [confirmDelete, setConfirmDelete] = useState(false);

	const unlock = async (e: FormEvent) => {
		e.preventDefault();
		if (!password || busy) return;
		setBusy(true);
		setError(null);
		try {
			await api.unlockMailbox(mailboxId, password);
			// Tudo que falhou por falta de senha precisa ser buscado de novo.
			await qc.invalidateQueries();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Não foi possível desbloquear.");
			setPassword("");
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="flex min-h-dvh items-center justify-center bg-kumo-surface px-4">
			<motion.form
				onSubmit={unlock}
				initial={{ opacity: 0, y: 12, scale: 0.98 }}
				animate={{ opacity: 1, y: 0, scale: 1 }}
				transition={{ duration: 0.3, ease: EASE_OUT }}
				className="w-full max-w-sm space-y-5 rounded-2xl bg-kumo-base p-6 ring-1 ring-kumo-line"
			>
				<div className="flex flex-col items-center text-center">
					<div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-kumo-brand/15 text-kumo-brand ring-1 ring-kumo-brand/30">
						<LockKeyIcon size={24} weight="duotone" />
					</div>
					<h1 className="text-lg font-semibold text-kumo-default">Caixa protegida</h1>
					<p className="mt-1 break-all text-sm text-kumo-subtle">{mailboxId}</p>
				</div>

				{error && (
					<div key={error} role="alert" className="flex animate-shake items-start gap-2 rounded-lg bg-kumo-danger/10 px-3 py-2.5 text-sm text-kumo-danger ring-1 ring-kumo-danger/25">
						<WarningCircleIcon size={18} className="mt-px shrink-0" />
						{error}
					</div>
				)}

				<input
					type="password"
					autoFocus
					autoComplete="off"
					className={inputClass}
					value={password}
					onChange={(e) => setPassword(e.target.value)}
					placeholder="Senha da caixa"
					aria-label="Senha da caixa"
				/>
				<Button type="submit" variant="primary" className="w-full" loading={busy} disabled={!password}>
					Desbloquear
				</Button>

				<div className="flex items-center justify-between text-[13px]">
					<Link to="/" className="text-kumo-subtle no-underline hover:text-kumo-default">
						Voltar às caixas
					</Link>
					<button
						type="button"
						onClick={() => setConfirmDelete(true)}
						className="inline-flex items-center gap-1 text-kumo-subtle hover:text-kumo-danger"
					>
						<TrashIcon size={13} />
						Esqueci a senha
					</button>
				</div>
			</motion.form>

			<Modal
				open={confirmDelete}
				onOpenChange={setConfirmDelete}
				tone="danger"
				icon={<TrashIcon size={20} weight="duotone" />}
				title="Excluir esta caixa?"
				description="Sem a senha não dá para abrir a caixa, mas é possível excluí-la. Os e-mails dela não poderão ser recuperados."
				footer={
					<>
						<Button variant="secondary" onClick={() => setConfirmDelete(false)}>
							Cancelar
						</Button>
						<Button
							variant="destructive"
							loading={deleteMailbox.isPending}
							onClick={async () => {
								await deleteMailbox.mutateAsync(mailboxId);
								navigate("/");
							}}
						>
							Excluir caixa
						</Button>
					</>
				}
			/>
		</div>
	);
}
