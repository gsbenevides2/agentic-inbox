import { Loader } from "@cloudflare/kumo";
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router";
import api from "~/services/api";

export function meta() {
	return [{ title: "Abrindo e-mail… · Agentic Inbox" }];
}

/**
 * Link direto para um e-mail (usado pelas notificações do Gotify):
 * /mailbox/<caixa>/email/<id> descobre a pasta atual do e-mail e abre a mensagem.
 */
export default function EmailRedirectRoute() {
	const { mailboxId, emailId } = useParams<{ mailboxId: string; emailId: string }>();
	const navigate = useNavigate();

	useEffect(() => {
		if (!mailboxId || !emailId) return;
		let cancelled = false;
		api
			.getEmail(mailboxId, emailId)
			.then((email) => {
				if (cancelled) return;
				navigate(`/mailbox/${mailboxId}/emails/${email.folder_id || "inbox"}?email=${encodeURIComponent(emailId)}`, { replace: true });
			})
			.catch(() => {
				// E-mail apagado ou inexistente: cai na caixa de entrada.
				if (!cancelled) navigate(`/mailbox/${mailboxId}/emails/inbox`, { replace: true });
			});
		return () => {
			cancelled = true;
		};
	}, [mailboxId, emailId, navigate]);

	return (
		<div className="flex h-full flex-col items-center justify-center gap-3">
			<Loader size="lg" />
			<span className="text-sm text-kumo-subtle">Abrindo e-mail…</span>
		</div>
	);
}
