// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Input, Tooltip } from "@cloudflare/kumo";
import {
	ArchiveIcon,
	CaretUpDownIcon,
	FileDashedIcon,
	FolderSimpleIcon,
	FolderSimplePlusIcon,
	GearSixIcon,
	PaperPlaneTiltIcon,
	PencilSimpleLineIcon,
	PlusIcon,
	TrashIcon,
	TrayIcon,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router";
import { Folders, SYSTEM_FOLDER_IDS, getFolderDisplayName } from "shared/folders";
import Avatar from "~/components/ui/Avatar";
import { AnimatedCount } from "~/components/ui/Micro";
import { springSnappy } from "~/lib/motion";
import Modal from "~/components/ui/Modal";
import { useCreateFolder, useFolders } from "~/queries/folders";
import { useMailbox } from "~/queries/mailboxes";
import { useUIStore } from "~/hooks/useUIStore";
import { useAssistantStore } from "~/hooks/useAssistantStore";
import { SparkleIcon } from "@phosphor-icons/react";

const FOLDER_ICONS: Record<string, React.ReactNode> = {
	[Folders.INBOX]: <TrayIcon size={18} />,
	[Folders.SENT]: <PaperPlaneTiltIcon size={18} />,
	[Folders.DRAFT]: <FileDashedIcon size={18} />,
	[Folders.ARCHIVE]: <ArchiveIcon size={18} />,
	[Folders.TRASH]: <TrashIcon size={18} />,
};

interface NavItemProps {
	to: string;
	icon: React.ReactNode;
	label: string;
	count?: number;
	onClick?: () => void;
	end?: boolean;
}

function NavItem({ to, icon, label, count, onClick, end }: NavItemProps) {
	return (
		<NavLink
			to={to}
			end={end}
			onClick={onClick}
			className={({ isActive }) =>
				`group relative flex h-9 items-center gap-3 rounded-lg px-3 text-[13.5px] no-underline transition-colors duration-150 ${
					isActive ? "font-medium text-kumo-default" : "text-kumo-strong hover:bg-kumo-tint hover:text-kumo-default"
				}`
			}
		>
			{({ isActive }) => (
				<>
					{/* Fundo e barrinha do item ativo deslizam entre as pastas */}
					{isActive && (
						<motion.span layoutId="sidebar-active-bg" transition={springSnappy} className="absolute inset-0 rounded-lg bg-kumo-fill" />
					)}
					{isActive && (
						<motion.span
							layoutId="sidebar-active-bar"
							transition={springSnappy}
							className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-kumo-brand"
						/>
					)}
					<span
						className={`relative shrink-0 transition-[color,transform] duration-200 group-hover:scale-110 ${
							isActive ? "text-kumo-brand" : "text-kumo-subtle group-hover:text-kumo-strong"
						}`}
					>
						{icon}
					</span>
					<span className="relative flex-1 truncate">{label}</span>
					<AnimatePresence initial={false}>
						{count != null && count > 0 && (
							<motion.span
								initial={{ opacity: 0, scale: 0.5 }}
								animate={{ opacity: 1, scale: 1 }}
								exit={{ opacity: 0, scale: 0.5 }}
								transition={springSnappy}
								className={`relative min-w-[22px] rounded-full px-1.5 py-px text-center text-[11px] font-semibold tabular-nums transition-colors ${
									isActive ? "bg-kumo-brand text-white" : "bg-kumo-fill text-kumo-strong"
								}`}
							>
								<AnimatedCount value={count > 999 ? "999+" : count} />
							</motion.span>
						)}
					</AnimatePresence>
				</>
			)}
		</NavLink>
	);
}

export default function Sidebar() {
	const { mailboxId } = useParams<{ mailboxId: string }>();
	const navigate = useNavigate();
	const assistantOpen = useAssistantStore((s) => s.open);
	const toggleAssistant = useAssistantStore((s) => s.toggleOpen);
	const { data: folders = [] } = useFolders(mailboxId);
	const createFolderMutation = useCreateFolder();
	const { startCompose, closeSidebar } = useUIStore();
	const { data: currentMailbox } = useMailbox(mailboxId);
	const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);
	const [newFolderName, setNewFolderName] = useState("");
	const [folderError, setFolderError] = useState<string | null>(null);

	const customFolders = useMemo(
		() => folders.filter((f) => !(SYSTEM_FOLDER_IDS as readonly string[]).includes(f.id) && f.id !== Folders.SPAM),
		[folders],
	);

	const getUnreadCount = (folderId: string) => folders.find((f) => f.id === folderId)?.unreadCount || 0;

	const handleCreateFolder = async (e: React.FormEvent) => {
		e.preventDefault();
		const name = newFolderName.trim();
		if (!name || !mailboxId) return;
		setFolderError(null);
		try {
			await createFolderMutation.mutateAsync({ mailboxId, name });
			setNewFolderName("");
			setIsCreateFolderOpen(false);
		} catch (err) {
			setFolderError(err instanceof Error ? err.message : "Não foi possível criar a pasta.");
		}
	};

	const displayName = useMemo(() => {
		if (currentMailbox?.settings?.fromName) return currentMailbox.settings.fromName;
		return (currentMailbox?.email || mailboxId || "Caixa").split("@")[0];
	}, [currentMailbox, mailboxId]);

	const email = currentMailbox?.email || mailboxId || "";
	const base = `/mailbox/${mailboxId}`;

	return (
		<aside className="flex h-full w-[264px] shrink-0 flex-col bg-kumo-surface md:bg-transparent">
			{/* Identidade da caixa / troca de caixa */}
			<div className="px-3 pt-3">
				<button
					type="button"
					onClick={() => {
						navigate("/");
						closeSidebar();
					}}
					className="group flex w-full cursor-pointer items-center gap-3 rounded-xl border-0 bg-transparent p-2 text-left transition-colors hover:bg-kumo-tint"
					title="Trocar de caixa"
				>
					<Avatar name={displayName} email={email} size="md" />
					<div className="min-w-0 flex-1">
						<div className="truncate text-sm font-semibold text-kumo-default">{displayName}</div>
						<div className="truncate text-xs text-kumo-subtle">{email}</div>
					</div>
					<CaretUpDownIcon size={16} className="shrink-0 text-kumo-inactive group-hover:text-kumo-strong" />
				</button>
			</div>

			{/* Escrever */}
			<div className="px-3 pb-2 pt-3">
				<Button
					variant="primary"
					icon={<PencilSimpleLineIcon size={17} weight="bold" className="transition-transform duration-300 group-hover/compose:-rotate-12 group-hover/compose:scale-110" />}
					onClick={() => startCompose()}
					className="group/compose h-10 w-full justify-center rounded-xl text-sm font-semibold shadow-lg shadow-kumo-brand/20 transition-shadow duration-200 hover:shadow-kumo-brand/40"
				>
					Escrever
				</Button>
			</div>

			<nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pt-2">
				{SYSTEM_FOLDER_IDS.map((id) => (
					<NavItem
						key={id}
						to={`${base}/emails/${id}`}
						icon={FOLDER_ICONS[id]}
						label={getFolderDisplayName(id)}
						count={id === Folders.SENT || id === Folders.TRASH ? 0 : getUnreadCount(id)}
						onClick={closeSidebar}
					/>
				))}

				<div className="pt-6">
					<div className="mb-1 flex items-center justify-between pl-3 pr-1">
						<span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-kumo-inactive">
							Pastas
						</span>
						<Tooltip content="Nova pasta" asChild>
							<Button
								variant="ghost"
								shape="square"
								size="sm"
								icon={<PlusIcon size={14} />}
								onClick={() => setIsCreateFolderOpen(true)}
								aria-label="Criar nova pasta"
							/>
						</Tooltip>
					</div>
					{customFolders.length === 0 ? (
						<button
							type="button"
							onClick={() => setIsCreateFolderOpen(true)}
							className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-dashed border-kumo-line bg-transparent px-3 py-2 text-left text-xs text-kumo-subtle transition-colors hover:border-kumo-interact hover:text-kumo-strong"
						>
							<FolderSimplePlusIcon size={16} />
							Organize e-mails em pastas
						</button>
					) : (
						<AnimatePresence initial={false}>
							{customFolders.map((folder) => (
								<motion.div
									key={folder.id}
									initial={{ opacity: 0, x: -8, height: 0 }}
									animate={{ opacity: 1, x: 0, height: "auto" }}
									exit={{ opacity: 0, x: -8, height: 0 }}
									transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
								>
									<NavItem
										to={`${base}/emails/${folder.id}`}
										icon={<FolderSimpleIcon size={18} />}
										label={folder.name}
										count={folder.unreadCount}
										onClick={closeSidebar}
									/>
								</motion.div>
							))}
						</AnimatePresence>
					)}
				</div>
			</nav>

			<div className="border-t border-kumo-line px-3 py-3">
				<button
					type="button"
					onClick={toggleAssistant}
					aria-pressed={assistantOpen}
					className={`mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13.5px] transition-colors ${
						assistantOpen ? "bg-kumo-brand/15 text-kumo-brand" : "text-kumo-strong hover:bg-kumo-tint hover:text-kumo-default"
					}`}
				>
					<SparkleIcon size={18} weight={assistantOpen ? "fill" : "regular"} />
					Assistente de IA
				</button>
				<NavItem
					to={`${base}/settings`}
					icon={<GearSixIcon size={18} />}
					label="Configurações"
					onClick={closeSidebar}
				/>
			</div>

			<Modal
				open={isCreateFolderOpen}
				onOpenChange={(open) => {
					setIsCreateFolderOpen(open);
					if (!open) setFolderError(null);
				}}
				icon={<FolderSimplePlusIcon size={20} weight="duotone" />}
				title="Nova pasta"
				description="Crie uma pasta para organizar seus e-mails."
				onSubmit={handleCreateFolder}
				footer={
					<>
						<Button type="button" variant="secondary" onClick={() => setIsCreateFolderOpen(false)}>
							Cancelar
						</Button>
						<Button
							type="submit"
							variant="primary"
							disabled={!newFolderName.trim()}
							loading={createFolderMutation.isPending}
						>
							Criar pasta
						</Button>
					</>
				}
			>
				<Input
					label="Nome da pasta"
					placeholder="Ex.: Projetos, Financeiro, Viagens"
					value={newFolderName}
					onChange={(e) => setNewFolderName(e.target.value)}
					autoFocus
					required
				/>
				{folderError && <p className="mt-2 text-xs text-kumo-danger">{folderError}</p>}
			</Modal>
		</aside>
	);
}
