// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { motion } from "motion/react";
import type { ReactNode } from "react";
import ComposePanel from "~/components/ComposePanel";
import EmailPanel from "~/components/EmailPanel";
import { EASE_OUT } from "~/lib/motion";

interface MailboxSplitViewProps {
	selectedEmailId: string | null;
	isComposing: boolean;
	children: ReactNode;
}

export default function MailboxSplitView({ selectedEmailId, isComposing, children }: MailboxSplitViewProps) {
	const isPanelOpen = selectedEmailId !== null || isComposing;
	// Cada troca de conteúdo (outro e-mail, escrever) reinicia a animação de entrada.
	const panelKey = isComposing ? "compose" : (selectedEmailId ?? "none");

	return (
		<div className="flex h-full">
			<div
				className={`flex min-w-0 shrink-0 flex-col transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
					isPanelOpen ? "hidden md:flex md:w-[360px] md:border-r md:border-kumo-line lg:w-[400px]" : "w-full"
				}`}
			>
				{children}
			</div>
			{isPanelOpen && (
				<motion.div
					key={panelKey}
					initial={{ opacity: 0, x: 18 }}
					animate={{ opacity: 1, x: 0 }}
					transition={{ duration: 0.26, ease: EASE_OUT }}
					className="flex w-full min-w-0 flex-1 flex-col overflow-hidden md:w-auto"
				>
					{isComposing ? <ComposePanel /> : selectedEmailId ? <EmailPanel emailId={selectedEmailId} /> : null}
				</motion.div>
			)}
		</div>
	);
}
