// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { toDateKey } from "~/lib/search-parser";

const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];

/** Chave YYYY-MM-DD → Date local (meio-dia evita saltos de fuso). */
function fromKey(key: string): Date {
	const [y, m, d] = key.split("-").map(Number);
	return new Date(y, m - 1, d, 12);
}

function addMonths(date: Date, delta: number): Date {
	return new Date(date.getFullYear(), date.getMonth() + delta, 1, 12);
}

/**
 * Calendário de intervalo. Dois cliques definem início e fim:
 * - sem início, ou intervalo já completo → o clique vira o novo início;
 * - com início → o clique vira o fim (se for antes do início, troca os dois).
 * Estado controlado: `start` / `end` em YYYY-MM-DD.
 */
export default function DateRangeCalendar({
	start,
	end,
	onChange,
}: {
	start: string;
	end: string;
	onChange: (start: string, end: string) => void;
}) {
	const [month, setMonth] = useState(() => fromKey(start || toDateKey(new Date())));
	const todayKey = toDateKey(new Date());

	const first = new Date(month.getFullYear(), month.getMonth(), 1, 12);
	const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
	const cells: (string | null)[] = [];
	for (let i = 0; i < first.getDay(); i++) cells.push(null);
	for (let d = 1; d <= daysInMonth; d++) {
		cells.push(toDateKey(new Date(month.getFullYear(), month.getMonth(), d, 12)));
	}
	while (cells.length % 7 !== 0) cells.push(null);

	const pick = (key: string) => {
		if (!start || end) onChange(key, "");
		else if (key < start) onChange(key, start);
		else onChange(start, key);
	};

	const monthTitle = month.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

	return (
		<div className="select-none">
			<div className="mb-2 flex items-center justify-between">
				<button
					type="button"
					onClick={() => setMonth((m) => addMonths(m, -1))}
					aria-label="Mês anterior"
					className="rounded-md p-1 text-kumo-subtle transition-colors hover:bg-kumo-tint hover:text-kumo-default"
				>
					<CaretLeftIcon size={14} />
				</button>
				<div className="text-[13px] font-semibold capitalize text-kumo-default">{monthTitle}</div>
				<button
					type="button"
					onClick={() => setMonth((m) => addMonths(m, 1))}
					aria-label="Próximo mês"
					className="rounded-md p-1 text-kumo-subtle transition-colors hover:bg-kumo-tint hover:text-kumo-default"
				>
					<CaretRightIcon size={14} />
				</button>
			</div>

			<div className="grid grid-cols-7 gap-y-0.5 text-center">
				{WEEKDAYS.map((w, i) => (
					<span key={i} className="pb-1 text-[11px] font-medium text-kumo-inactive">
						{w}
					</span>
				))}
				{cells.map((key, i) => {
					if (!key) return <span key={i} />;
					const isStart = key === start;
					const isEnd = key === end;
					const inRange = !!start && !!end && key > start && key < end;
					const isToday = key === todayKey;
					const endpoint = isStart || isEnd;
					return (
						<button
							key={key}
							type="button"
							onClick={() => pick(key)}
							aria-pressed={endpoint}
							aria-label={fromKey(key).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" })}
							className={`relative h-8 text-xs tabular-nums transition-colors ${
								endpoint
									? "z-[1] rounded-md bg-kumo-brand font-semibold text-white"
									: inRange
										? "bg-kumo-brand/15 text-kumo-default"
										: "rounded-md text-kumo-default hover:bg-kumo-tint"
							} ${isToday && !endpoint ? "ring-1 ring-inset ring-kumo-brand/60" : ""}`}
						>
							{fromKey(key).getDate()}
						</button>
					);
				})}
			</div>
		</div>
	);
}
