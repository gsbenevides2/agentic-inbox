import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useEffect, useState } from "react";
import api from "~/services/api";

/** Campo de destinatários (separados por vírgula) que sugere endereços já usados na caixa. */
export default function RecipientInput({
	mailboxId,
	value,
	onChange,
	...rest
}: { mailboxId: string; value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
	const [focused, setFocused] = useState(false);
	const [active, setActive] = useState(0);
	const cut = value.lastIndexOf(",") + 1;
	const token = value.slice(cut).trim().toLowerCase();
	const [debounced, setDebounced] = useState(token);
	useEffect(() => {
		const t = setTimeout(() => setDebounced(token), 120);
		return () => clearTimeout(t);
	}, [token]);

	const { data = [] } = useQuery({
		queryKey: ["contacts", mailboxId, debounced],
		queryFn: () => api.getContacts(mailboxId, debounced),
		enabled: focused && debounced.length > 0,
		staleTime: 60_000,
		placeholderData: (prev) => prev,
	});
	// Já digitados não voltam como sugestão.
	const used = new Set(value.toLowerCase().split(",").slice(0, -1).map((s) => s.trim()));
	const list = token ? data.filter((c) => !used.has(c.email) && c.email !== token) : [];
	const open = focused && list.length > 0;

	const pick = (email: string) => {
		onChange(`${value.slice(0, cut)}${cut ? " " : ""}${email}, `);
		setActive(0);
	};
	const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
		if (!open) return;
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			setActive((a) => (a + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length);
		} else if (e.key === "Enter" || e.key === "Tab") {
			e.preventDefault();
			pick(list[Math.min(active, list.length - 1)].email);
		} else if (e.key === "Escape") {
			e.stopPropagation();
			setFocused(false);
		}
	};

	return (
		<div className="relative min-w-0 flex-1">
			<input
				{...rest}
				value={value}
				onChange={(e) => {
					onChange(e.target.value);
					setActive(0);
				}}
				onFocus={() => setFocused(true)}
				onBlur={() => setFocused(false)}
				onKeyDown={onKeyDown}
				role="combobox"
				aria-expanded={open}
				autoComplete="off"
			/>
			{open && (
				<ul role="listbox" className="absolute left-0 top-full z-30 mt-1 max-h-64 w-full min-w-64 overflow-y-auto rounded-lg bg-kumo-base py-1 shadow-lg ring-1 ring-kumo-line">
					{list.map((c, i) => (
						<li
							key={c.email}
							role="option"
							aria-selected={i === active}
							onMouseDown={(e) => {
								e.preventDefault(); // não tira o foco do campo
								pick(c.email);
							}}
							onMouseEnter={() => setActive(i)}
							className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-sm ${i === active ? "bg-kumo-tint text-kumo-default" : "text-kumo-strong"}`}
						>
							<span className="truncate">{c.email}</span>
							<span className="shrink-0 text-[11px] text-kumo-subtle">{c.count}×</span>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
