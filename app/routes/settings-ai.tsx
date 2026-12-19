// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Loader, useKumoToastManager } from "@cloudflare/kumo";
import {
	ChartBarIcon,
	CheckIcon,
	RobotIcon,
} from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router";
import { AI_MODELS, type AiModelInfo, type AiUsageSummary } from "shared/ai";
import SettingsTabs from "~/components/SettingsTabs";
import { inputClass, SegmentedControl } from "~/components/ui/Field";
import { Callout, Section } from "~/components/ui/SettingsParts";
import { staggerContainer } from "~/lib/motion";
import { useAiModelSearch, useAiSettings, useAiUsage, useUpdateAiSettings } from "~/queries/ai";

export function meta() {
	return [{ title: "Assistente de IA · CF Email" }];
}

// -- Formatação ----------------------------------------------------------

const int = new Intl.NumberFormat("pt-BR");
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

const errMessage = (err: unknown) => (err instanceof Error ? err.message : undefined);

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
	return (
		<div className="rounded-xl bg-kumo-recessed px-4 py-3 ring-1 ring-kumo-line">
			<div className="text-xs text-kumo-subtle">{label}</div>
			<div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-kumo-default">{value}</div>
			{note && <div className="mt-0.5 text-xs tabular-nums text-kumo-subtle">{note}</div>}
		</div>
	);
}

// -- Modelo --------------------------------------------------------------

function ModelSection() {
	const toast = useKumoToastManager();
	const settings = useAiSettings();
	const update = useUpdateAiSettings();
	const [custom, setCustom] = useState("");
	const [debounced, setDebounced] = useState("");
	useEffect(() => {
		const t = setTimeout(() => setDebounced(custom.trim()), 250);
		return () => clearTimeout(t);
	}, [custom]);
	const search = useAiModelSearch(debounced);
	const current = settings.data?.model;

	const choose = async (m: AiModelInfo) => {
		try {
			await update.mutateAsync({ model: m.id });
			toast.add({ title: "Modelo alterado", description: m.name });
			return true;
		} catch (err) {
			toast.add({ title: "Não foi possível alterar o modelo", description: errMessage(err), variant: "error" });
			return false;
		}
	};

	return (
		<Section
			icon={<RobotIcon size={20} weight="duotone" />}
			title="Modelo do assistente"
			description="Modelos do Workers AI da Cloudflare. Não precisa de chave de API: o acesso é pelo próprio Worker. Todos aceitam ferramentas (buscar e ler e-mails, criar rascunhos)."
		>
			<form
				className="flex gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					const id = custom.trim();
					if (id) choose({ id, name: id, contextLength: null }).then((ok) => ok && setCustom(""));
				}}
			>
				<input
					className={inputClass}
					value={custom}
					onChange={(e) => setCustom(e.target.value)}
					placeholder="Buscar outro modelo do Workers AI (ex.: kimi, qwen, gemma)"
					aria-label="Id de outro modelo do Workers AI"
					spellCheck={false}
				/>
				<Button type="submit" variant="primary" disabled={!custom.trim()} loading={update.isPending}>
					Usar
				</Button>
			</form>
			{debounced.length >= 2 && (
				<ul className="max-h-64 divide-y divide-kumo-line overflow-y-auto rounded-xl ring-1 ring-kumo-line">
					{search.isLoading && <li className="px-4 py-3"><Loader size="sm" /></li>}
					{search.isError && <li className="px-4 py-3 text-sm text-kumo-subtle">{errMessage(search.error) ?? "Não foi possível buscar."}</li>}
					{search.data?.length === 0 && <li className="px-4 py-3 text-sm text-kumo-subtle">Nenhum modelo encontrado.</li>}
					{search.data?.map((m) => (
						<li key={m.id}>
							<button
								type="button"
								disabled={update.isPending}
								onClick={() => choose(m).then((ok) => ok && setCustom(""))}
								className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-kumo-tint"
							>
								<span className="min-w-0 flex-1">
									<span className="block truncate text-[13.5px] font-medium text-kumo-default">{m.name}</span>
									<span className="block truncate text-xs text-kumo-subtle">{m.id}</span>
								</span>
								<span className={`shrink-0 text-xs ${m.supportsTools ? "text-kumo-brand" : "text-kumo-subtle"}`}>
									{m.supportsTools ? "com ferramentas" : "sem ferramentas"}
								</span>
							</button>
						</li>
					))}
				</ul>
			)}
			{current && !AI_MODELS.some((m) => m.id === current) && (
				<Callout tone="info">Em uso: modelo personalizado <span className="font-medium">{current}</span>.</Callout>
			)}
			<ul className="divide-y divide-kumo-line overflow-hidden rounded-xl ring-1 ring-kumo-line">
				{AI_MODELS.map((m) => {
					const active = m.id === current;
					return (
						<li key={m.id}>
							<button
								type="button"
								onClick={() => !active && choose(m)}
								disabled={update.isPending}
								aria-pressed={active}
								className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
									active ? "bg-kumo-brand/10" : "hover:bg-kumo-tint"
								}`}
							>
								<span className="flex h-5 w-5 shrink-0 items-center justify-center text-kumo-brand">
									{active && <CheckIcon size={15} weight="bold" />}
								</span>
								<span className="min-w-0 flex-1">
									<span className="block truncate text-[13.5px] font-medium text-kumo-default">{m.name}</span>
									<span className="block truncate text-xs text-kumo-subtle">
										{m.id}
										{m.contextLength ? ` · ${compact.format(m.contextLength)} de contexto` : ""}
									</span>
								</span>
							</button>
						</li>
					);
				})}
			</ul>
		</Section>
	);
}

// -- Painel de consumo ---------------------------------------------------

function dayKeys(sinceIso: string, days: number) {
	const start = new Date(sinceIso);
	return Array.from({ length: days }, (_, i) => {
		const d = new Date(start);
		d.setUTCDate(start.getUTCDate() + i);
		return d.toISOString().slice(0, 10);
	});
}

function shortDate(key: string) {
	const [, m, d] = key.split("-");
	return `${d}/${m}`;
}

function UsageSection({ days, setDays, usage }: { days: number; setDays: (d: number) => void; usage: ReturnType<typeof useAiUsage> }) {
	const data = usage.data;

	const series = useMemo(() => {
		if (!data) return [];
		const byDay = new Map(data.byDay.map((d) => [d.day, d]));
		return dayKeys(data.since, data.days).map((day) => ({ day, tokens: byDay.get(day)?.totalTokens ?? 0, requests: byDay.get(day)?.requests ?? 0 }));
	}, [data]);
	const maxDay = Math.max(...series.map((s) => s.tokens), 0);

	return (
		<Section
			icon={<ChartBarIcon size={20} weight="duotone" />}
			title="Painel de consumo"
			description="Tokens de cada requisição do assistente nesta caixa. O Workers AI cobra em neurons (consulte o painel da Cloudflare), por isso não há valor em reais aqui."
			badge={
				<SegmentedControl
					value={String(days)}
					onChange={(v) => setDays(Number(v))}
					options={[
						{ value: "7", label: "7 dias" },
						{ value: "30", label: "30 dias" },
						{ value: "90", label: "90 dias" },
					]}
					className="ml-auto"
				/>
			}
		>
			{usage.isLoading && <Loader />}
			{usage.isError && <Callout tone="danger">{errMessage(usage.error) ?? "Não foi possível carregar o consumo."}</Callout>}
			{data && data.totals.requests === 0 && (
				<Callout tone="info">Ainda não há consumo neste período. Converse com o assistente e os números aparecem aqui.</Callout>
			)}
			{data && data.totals.requests > 0 && (
				<>
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
						<Stat label="Requisições" value={int.format(data.totals.requests)} />
						<Stat label="Tokens no total" value={compact.format(data.totals.totalTokens)} note={int.format(data.totals.totalTokens)} />
						<Stat label="Tokens de entrada" value={compact.format(data.totals.promptTokens)} note={`${int.format(data.totals.promptTokens)} no total`} />
						<Stat label="Tokens de saída" value={compact.format(data.totals.completionTokens)} note={`${int.format(data.totals.completionTokens)} no total`} />
					</div>

					<div>
						<div className="mb-2 text-[13px] font-medium text-kumo-strong">Tokens por dia</div>
						<div className="flex h-32 items-end gap-[3px]" role="img" aria-label="Gráfico de tokens por dia">
							{series.map((s, i) => {
								const h = maxDay > 0 ? Math.max((s.tokens / maxDay) * 100, s.tokens > 0 ? 3 : 0) : 0;
								return (
									<div
										key={s.day}
										className="group relative flex h-full min-w-0 flex-1 items-end"
										title={`${shortDate(s.day)}: ${compact.format(s.tokens)} tokens · ${s.requests} req.`}
									>
										<motion.div
											initial={{ height: 0 }}
											animate={{ height: `${h}%` }}
											transition={{ delay: Math.min(i * 0.01, 0.3), duration: 0.35 }}
											className={`w-full rounded-t ${s.tokens > 0 ? "bg-kumo-brand" : "bg-kumo-line"}`}
											style={s.tokens === 0 ? { height: "2px" } : undefined}
										/>
									</div>
								);
							})}
						</div>
						<div className="mt-1 flex justify-between text-[11px] text-kumo-inactive">
							<span>{shortDate(series[0].day)}</span>
							<span>{shortDate(series[series.length - 1].day)}</span>
						</div>
					</div>

					<ModelTable data={data} />
					<RecentTable data={data} />
				</>
			)}
		</Section>
	);
}

function ModelTable({ data }: { data: AiUsageSummary }) {
	const total = data.totals.totalTokens;
	return (
		<div>
			<div className="mb-2 text-[13px] font-medium text-kumo-strong">Consumo por modelo</div>
			<div className="overflow-x-auto rounded-xl ring-1 ring-kumo-line">
				<table className="w-full min-w-[560px] text-left text-[13px]">
					<thead className="bg-kumo-recessed text-xs text-kumo-subtle">
						<tr>
							<th className="px-3 py-2 font-medium">Modelo</th>
							<th className="px-3 py-2 text-right font-medium">Req.</th>
							<th className="px-3 py-2 text-right font-medium">Entrada</th>
							<th className="px-3 py-2 text-right font-medium">Saída</th>
							<th className="px-3 py-2 text-right font-medium">Total</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-kumo-line tabular-nums">
						{data.byModel.map((m) => {
							const share = total > 0 ? (m.totalTokens / total) * 100 : 0;
							return (
								<tr key={m.model}>
									<td className="max-w-[240px] px-3 py-2">
										<div className="truncate font-medium text-kumo-default">{m.model}</div>
										<div className="mt-1 h-1 rounded-full bg-kumo-line">
											<div className="h-1 rounded-full bg-kumo-brand" style={{ width: `${share}%` }} />
										</div>
									</td>
									<td className="px-3 py-2 text-right">{int.format(m.requests)}</td>
									<td className="px-3 py-2 text-right">{compact.format(m.promptTokens)}</td>
									<td className="px-3 py-2 text-right">{compact.format(m.completionTokens)}</td>
									<td className="px-3 py-2 text-right">
										<div className="font-medium text-kumo-default">{compact.format(m.totalTokens)}</div>
										<div className="text-xs text-kumo-subtle">{share.toFixed(0)}%</div>
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
		</div>
	);
}

function RecentTable({ data }: { data: AiUsageSummary }) {
	return (
		<div>
			<div className="mb-2 text-[13px] font-medium text-kumo-strong">Últimas requisições</div>
			<div className="max-h-72 overflow-auto rounded-xl ring-1 ring-kumo-line">
				<table className="w-full min-w-[560px] text-left text-[13px]">
					<thead className="sticky top-0 bg-kumo-recessed text-xs text-kumo-subtle">
						<tr>
							<th className="px-3 py-2 font-medium">Quando</th>
							<th className="px-3 py-2 font-medium">Modelo</th>
							<th className="px-3 py-2 text-right font-medium">Tokens (ent. / saída)</th>
							
						</tr>
					</thead>
					<tbody className="divide-y divide-kumo-line tabular-nums">
						{data.recent.map((r) => (
							<tr key={r.id}>
								<td className="whitespace-nowrap px-3 py-2 text-kumo-strong">
									{new Date(r.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
								</td>
								<td className="max-w-[220px] truncate px-3 py-2">{r.model}</td>
								<td className="px-3 py-2 text-right">
									{int.format(r.promptTokens)} / {int.format(r.completionTokens)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}

// -- Página --------------------------------------------------------------

export default function AiSettingsRoute() {
	const { mailboxId } = useParams<{ mailboxId: string }>();
	const [days, setDays] = useState(30);
	const usage = useAiUsage(mailboxId, days);

	return (
		<div className="h-full overflow-y-auto">
			<div className="mx-auto max-w-3xl px-4 pb-28 pt-6 md:px-8 md:pt-8">
				<div className="mb-6">
					<h1 className="text-xl font-semibold tracking-tight text-kumo-default">Configurações</h1>
					<p className="mt-1 text-sm text-kumo-subtle">
						Modelo e consumo do assistente de IA de <span className="text-kumo-strong">{mailboxId}</span>. O modelo vale para todas as caixas; o painel mostra o consumo desta caixa.
					</p>
				</div>

				<SettingsTabs />

				<motion.div variants={staggerContainer(0.06, 0.04)} initial="initial" animate="animate" className="space-y-5">
					<ModelSection />
					<UsageSection days={days} setDays={setDays} usage={usage} />
				</motion.div>
			</div>
		</div>
	);
}

