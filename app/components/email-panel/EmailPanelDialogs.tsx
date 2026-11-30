// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button } from "@cloudflare/kumo";
import { CodeIcon, DownloadSimpleIcon, ImageIcon } from "@phosphor-icons/react";
import Modal from "~/components/ui/Modal";
import { downloadFile } from "~/lib/utils";
import type { Email } from "~/types";

interface PreviewImage {
	url: string;
	filename: string;
}

interface EmailPanelDialogsProps {
	sourceViewEmail: Email | null;
	previewImage: PreviewImage | null;
	onCloseSource: () => void;
	onClosePreview: () => void;
}

function getSourceHeaders(msg: Email): { key: string; value: string }[] {
	if (msg.raw_headers) {
		try {
			const parsed = JSON.parse(msg.raw_headers);
			if (Array.isArray(parsed)) {
				return parsed.map((header) => ({ key: header.key || header.name || "", value: String(header.value || "") }));
			}
			if (typeof parsed === "object" && parsed !== null) {
				return Object.entries(parsed).map(([key, value]) => ({ key, value: String(value) }));
			}
		} catch {
			// Usa os campos do e-mail abaixo.
		}
	}

	const headers: { key: string; value: string }[] = [];
	if (msg.sender) headers.push({ key: "From", value: msg.sender });
	if (msg.recipient) headers.push({ key: "To", value: msg.recipient });
	if (msg.cc) headers.push({ key: "Cc", value: msg.cc });
	if (msg.bcc) headers.push({ key: "Bcc", value: msg.bcc });
	if (msg.subject) headers.push({ key: "Subject", value: msg.subject });
	if (msg.date) headers.push({ key: "Date", value: msg.date });
	if (msg.message_id) headers.push({ key: "Message-ID", value: msg.message_id });
	if (msg.in_reply_to) headers.push({ key: "In-Reply-To", value: msg.in_reply_to });
	if (msg.email_references) headers.push({ key: "References", value: msg.email_references });
	if (msg.thread_id) headers.push({ key: "X-Thread-ID", value: msg.thread_id });
	return headers;
}

export default function EmailPanelDialogs({ sourceViewEmail, previewImage, onCloseSource, onClosePreview }: EmailPanelDialogsProps) {
	const sourceHeaders = sourceViewEmail ? getSourceHeaders(sourceViewEmail) : [];

	return (
		<>
			<Modal
				open={sourceViewEmail !== null}
				onOpenChange={(open) => !open && onCloseSource()}
				width="lg"
				tone="neutral"
				icon={<CodeIcon size={20} />}
				title="Cabeçalhos da mensagem"
				description={sourceViewEmail?.subject || "(sem assunto)"}
				bodyClassName="!px-0 !pb-0"
				footer={
					<Button variant="secondary" onClick={onCloseSource}>
						Fechar
					</Button>
				}
			>
				<div className="max-h-[60vh] overflow-y-auto border-t border-kumo-line">
					{sourceHeaders.length === 0 ? (
						<p className="py-8 text-center text-sm text-kumo-subtle">Nenhum cabeçalho disponível para este e-mail.</p>
					) : (
						<table className="w-full border-collapse text-xs">
							<tbody>
								{sourceHeaders.map((header, idx) => (
									<tr key={`${header.key}-${idx}`} className="border-b border-kumo-line last:border-0">
										<td className="w-[170px] whitespace-nowrap px-6 py-2 align-top font-mono font-semibold text-kumo-brand">{header.key}</td>
										<td className="break-all px-6 py-2 font-mono text-kumo-strong">{header.value}</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
				</div>
			</Modal>

			<Modal
				open={previewImage !== null}
				onOpenChange={(open) => !open && onClosePreview()}
				width="lg"
				tone="neutral"
				icon={<ImageIcon size={20} />}
				title={previewImage?.filename ?? "Imagem"}
				footer={
					<>
						<Button
							variant="secondary"
							icon={<DownloadSimpleIcon size={15} />}
							onClick={() => previewImage && downloadFile(previewImage.url, previewImage.filename)}
						>
							Baixar original
						</Button>
						<Button variant="primary" onClick={onClosePreview}>
							Fechar
						</Button>
					</>
				}
			>
				{previewImage && (
					<div className="flex min-h-[200px] items-center justify-center rounded-xl bg-kumo-recessed p-4 ring-1 ring-kumo-line">
						<img src={previewImage.url} alt={previewImage.filename} className="max-h-[65vh] max-w-full rounded object-contain" />
					</div>
				)}
			</Modal>
		</>
	);
}
