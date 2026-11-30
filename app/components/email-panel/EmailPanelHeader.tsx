// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { ChatsCircleIcon } from "@phosphor-icons/react";

interface EmailPanelHeaderProps {
	subject: string;
	messageCount: number;
	showThreadCount: boolean;
}

export default function EmailPanelHeader({ subject, messageCount, showThreadCount }: EmailPanelHeaderProps) {
	return (
		<div className="shrink-0 px-4 pb-2 pt-5 md:px-6">
			<h2 className="text-xl font-semibold leading-snug tracking-tight text-kumo-default">{subject || "(sem assunto)"}</h2>
			{showThreadCount && (
				<span className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-kumo-subtle">
					<ChatsCircleIcon size={14} />
					{messageCount} mensagens nesta conversa
				</span>
			)}
		</div>
	);
}
