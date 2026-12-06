import { EnvelopeSimpleIcon, GearSixIcon, SparkleIcon } from "@phosphor-icons/react";
import { NavLink, useParams } from "react-router";

/** Alterna entre as páginas de configurações: geral e assistente de IA. */
export default function SettingsTabs() {
	const { mailboxId } = useParams<{ mailboxId: string }>();
	const base = `/mailbox/${mailboxId}/settings`;
	const tab = ({ isActive }: { isActive: boolean }) =>
		`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium no-underline transition-colors ${
			isActive ? "bg-kumo-fill text-kumo-default ring-1 ring-kumo-line" : "text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default"
		}`;
	return (
		<nav aria-label="Seções de configurações" className="mb-5 flex gap-1.5">
			<NavLink to={base} end className={tab}>
				<GearSixIcon size={15} />
				Geral
			</NavLink>
			<NavLink to={`${base}/gmail`} className={tab}>
				<EnvelopeSimpleIcon size={15} />
				Gmail
			</NavLink>
			<NavLink to={`${base}/ai`} className={tab}>
				<SparkleIcon size={15} />
				Assistente de IA
			</NavLink>
		</nav>
	);
}
