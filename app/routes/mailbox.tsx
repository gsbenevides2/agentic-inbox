// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Outlet, useLocation, useParams } from "react-router";
import { pageVariants } from "~/lib/motion";
import Header from "~/components/Header";
import SearchFilterBar from "~/components/SearchFilterBar";
import AssistantPanel from "~/components/assistant/AssistantPanel";
import { useAssistantStore } from "~/hooks/useAssistantStore";
import Sidebar from "~/components/Sidebar";
import { useGmailAutoSync } from "~/queries/gmail";
import MailboxLockScreen from "~/components/MailboxLockScreen";
import { useMailbox } from "~/queries/mailboxes";
import { useUIStore } from "~/hooks/useUIStore";

export function meta({ params }: { params: { mailboxId?: string } }) {
	return [{ title: params.mailboxId ? `${params.mailboxId} · CF Email` : "CF Email" }];
}

export default function MailboxRoute() {
	const { mailboxId } = useParams<{ mailboxId: string }>();
	// Prefetch mailbox data for child components
	const { data: mailbox } = useMailbox(mailboxId);
	const needsPassword = !!mailbox?.locked && !mailbox.unlocked;
	// Caixas com Gmail conectado sincronizam ao abrir e a cada poucos minutos.
	useGmailAutoSync(needsPassword ? undefined : mailboxId);
	const prevMailboxIdRef = useRef<string | undefined>(undefined);
	const { isSidebarOpen, closeSidebar, closePanel } = useUIStore();
	const assistantOpen = useAssistantStore((s) => s.open);
	const assistantSide = useAssistantStore((s) => s.side);
	const assistantPlacement = useAssistantStore((s) => s.placement);
	const location = useLocation();
	// Anima a troca de seção (lista ↔ busca ↔ configurações), não cada pasta.
	const section = location.pathname.includes("/settings") ? "settings" : location.pathname.includes("/search") ? "search" : "list";

	useEffect(() => {
		if (prevMailboxIdRef.current && mailboxId && prevMailboxIdRef.current !== mailboxId) {
			closePanel();
			closeSidebar();
		}
		prevMailboxIdRef.current = mailboxId;
	}, [mailboxId, closePanel, closeSidebar]);

	if (needsPassword && mailboxId) return <MailboxLockScreen mailboxId={mailboxId} />;

	return (
		<div className="flex h-dvh overflow-hidden bg-kumo-surface">
			{/* Fundo escurecido do menu lateral no celular */}
			{isSidebarOpen && (
				<div
					className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm animate-fade-in md:hidden"
					onClick={closeSidebar}
					onKeyDown={(e) => e.key === "Escape" && closeSidebar()}
					role="button"
					tabIndex={-1}
					aria-label="Fechar menu"
				/>
			)}

			<div
				className={`fixed inset-y-0 left-0 z-40 w-[264px] transform transition-transform duration-200 ease-out md:relative md:translate-x-0 md:z-0 ${
					isSidebarOpen ? "translate-x-0" : "-translate-x-full"
				}`}
			>
				<Sidebar />
			</div>

			{/* Assistente: flutuante ou acoplado à esquerda/direita (ver store). */}
			<AnimatePresence>
				{assistantOpen && <AssistantPanel key="assistant" placement={assistantPlacement} side={assistantSide} />}
			</AnimatePresence>

			<div className="flex min-w-0 flex-1 flex-col md:py-2 md:pr-2">
				<div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-kumo-base md:rounded-xl md:ring-1 md:ring-kumo-line">
					<Header />
					<SearchFilterBar />
					<motion.main
						key={section}
						variants={pageVariants}
						initial="initial"
						animate="animate"
						className="min-h-0 flex-1 overflow-hidden"
					>
						<Outlet />
					</motion.main>
				</div>
			</div>
		</div>
	);
}
