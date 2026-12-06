// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Button, Loader, useKumoToastManager } from "@cloudflare/kumo";
import {
	ChartBarIcon,
	CheckIcon,
	CurrencyDollarIcon,
	KeyIcon,
	MagnifyingGlassIcon,
	RobotIcon,
} from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { useParams } from "react-router";
import type { AiKeyInfo, AiModelInfo, AiUsageSummary } from "shared/ai";
import SettingsTabs from "~/components/SettingsTabs";
import { Field, inputClass, SegmentedControl } from "~/components/ui/Field";
import { Callout, Section } from "~/components/ui/SettingsParts";
import { staggerContainer } from "~/lib/motion";
import { useAiKeyInfo, useAiModels, useAiSettings, useAiUsage, useUpdateAiSettings } from "~/queries/ai";

export function meta() {
	return [{ title: "Assistente de IA · CF Email" }];
}

// -- Formatação ----------------------------------------------------------

const FALLBACK_FX = 5.5;
const int = new Intl.NumberFormat("pt-BR");
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

function money(value: number, currency: "BRL" | "USD") {
	const digits = value > 0 && value < 1 ? 4 : 2;
	return new Intl.NumberFormat("pt-BR", {
		style: "currency",
		currency,
		minimumFractionDigits: 2,
		maximumFractionDigits: digits,
	}).format(value);
}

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

// -- Conexão -------------------------------------------------------------

function ConnectionSection({ fx }: { fx: number }) {
	const toast = useKumoToastManager();
	const settings = useAiSettings();
	const update = useUpdateAiSettings();
	const [key, setKey] = useState("");
	const hasKey = !!settings.data?.hasKey;
	const keyInfo = useAiKeyInfo(hasKey);

	const save = async (apiKey: string, title: string) => {
		try {
			await update.mutateAsync({ apiKey });
			setKey("");
			toast.add({ title });
		} catch (err) {
			toast.add({ title: "Não foi possível salvar a chave", description: errMessage(err), variant: "error" });
		}
	};

	return (
		<Section
			icon={<KeyIcon size={20} weight="duotone" />}
			title="Conexão com o OpenRouter"
			description={
				<>
					A chave fica guardada só no servidor e nunca volta para o navegador. Crie uma em{" "}
					<a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer" className="text-kumo-brand underline-offset-2 hover:underline">
						openrouter.ai/keys
					</a>
					.
				</>
			}
		>
			{settings.isLoading ? (
				<Loader />
			) : (
				<>
					<Field
						label="Chave de API"
						htmlFor="openrouter-key"
						hint={hasKey ? `Chave salva, terminada em ${settings.data?.keyHint}. Cole outra para substituir.` : "Cole a chave (sk-or-…) para ativar o assistente."}
					>
						<div className="flex gap-2">
							<input
								id="openrouter-key"
								type="password"
								autoComplete="off"
								spellCheck={false}
								className={inputClass}
								value={key}
								onChange={(e) => setKey(e.target.value)}
								placeholder={hasKey ? "••••••••••••••••" : "sk-or-v1-…"}
							/>
							<Button
								variant="primary"
								disabled={!key.trim()}
								loading={update.isPending}
								onClick={() => save(key, "Chave salva")}
							>
								Salvar
							</Button>
							{hasKey && (
								<Button variant="secondary" disabled={update.isPending} onClick={() => save("", "Chave removida")}>
									Remover
								</Button>
							)}
						</div>
					</Field>

					{hasKey && (
						<KeyStatus info={keyInfo.data} loading={keyInfo.isLoading} error={keyInfo.error} fx={fx} />
					)}
					{!hasKey && (
						<Callout tone="warning">Sem chave, o chat do assistente não funciona. O restante do app continua normal.</Callout>
					)}
				</>
			)}
		</Section>
	);
}

function KeyStatus({ info, loading, error, fx }: { info?: AiKeyInfo; loading: boolean; error: unknown; fx: number }) {
	if (loading) return <Loader size="sm" />;
	if (error || !info) {
		return <Callout tone="danger">{errMessage(error) ?? "Não foi possível consultar o saldo da chave."}</Callout>;
	}
	return (
		<div>
			<div className="mb-2 text-xs text-kumo-subtle">
				Chave <span className="text-kumo-strong">{info.label}</span> no OpenRouter (todos os usos da chave, não só desta caixa)
			</div>
			<div className="grid gap-3 sm:grid-cols-3">
				<Stat label="Gasto hoje" value={money(info.usageDaily * fx, "BRL")} note={money(info.usageDaily, "USD")} />
				<Stat label="Gasto no mês" value={money(info.usageMonthly * fx, "BRL")} note={money(info.usageMonthly, "USD")} />
				<Stat
					label={info.limit == null ? "Limite" : "Saldo restante"}
					value={info.limit == null ? "Sem limite" : money((info.limitRemaining ?? 0) * fx, "BRL")}
					note={info.limit == null ? undefined : `de ${money(info.limit, "USD")}`}
				/>
			</div>
		</div>
	);
}

// -- Modelo --------------------------------------------------------------

function ModelSection({ fx }: { fx: number }) {
	const toast = useKumoToastManager();
	const settings = useAiSettings();
	const update = useUpdateAiSettings();
	const models = useAiModels();
	const [query, setQuery] = useState("");
	const [onlyTools, setOnlyTools] = useState(true);
	const current = settings.data?.model;

	const currentInfo = models.data?.find((m) => m.id === current);

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		return (models.data ?? [])
			.filter((m) => (!onlyTools || m.supportsTools) && (!q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)))
			.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
	}, [models.data, query, onlyTools]);
	const shown = filtered.slice(0, 40);

	const choose = async (m: AiModelInfo) => {
		try {
			await update.mutateAsync({ model: m.id });
			toast.add({ title: "Modelo alterado", description: m.name });
		} catch (err) {
			toast.add({ title: "Não foi possível alterar o modelo", description: errMessage(err), variant: "error" });
		}
	};

	return (
		<Section
			icon={<RobotIcon size={20} weight="duotone" />}
			title="Modelo do assistente"
			description="Escolha entre os modelos do OpenRouter. O assistente usa ferramentas (buscar e ler e-mails, criar rascunhos), então prefira modelos com esse suporte."
		>
			<div className="rounded-xl bg-kumo-recessed px-4 py-3 ring-1 ring-kumo-line">
				<div className="text-xs text-kumo-subtle">Em uso</div>
				<div className="mt-0.5 text-[15px] font-semibold text-kumo-default">{currentInfo?.name ?? current ?? "…"}</div>
				<div className="text-xs text-kumo-subtle">{current}</div>
				{currentInfo && (
					<div className="mt-1.5 text-xs tabular-nums text-kumo-strong">
						{perMillion(currentInfo.promptPerM, fx)} entrada · {perMillion(currentInfo.completionPerM, fx)} saída · por 1 mi de tokens
					</div>
				)}
				{currentInfo && !currentInfo.supportsTools && (
					<div className="mt-2">
						<Callout tone="warning">Este modelo não declara suporte a ferramentas; o assistente pode não conseguir ler a caixa.</Callout>
					</div>
				)}
			</div>

			<div className="flex flex-wrap items-center gap-3">
				<div className="relative min-w-[200px] flex-1">
					<MagnifyingGlassIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-kumo-inactive" />
					<input
						className={`${inputClass} pl-9`}
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Buscar modelo (ex.: claude, gpt, gemini)"
						aria-label="Buscar modelo"
					/>
				</div>
				<label className="flex items-center gap-2 text-[13px] text-kumo-strong">
					<input type="checkbox" checked={onlyTools} onChange={(e) => setOnlyTools(e.target.checked)} />
					Só com ferramentas
				</label>
			</div>

			{models.isLoading && <Loader />}
			{models.isError && <Callout tone="danger">{errMessage(models.error) ?? "Não foi possível carregar os modelos do OpenRouter."}</Callout>}
			{models.data && (
				<>
					<ul className="max-h-[420px] divide-y divide-kumo-line overflow-y-auto rounded-xl ring-1 ring-kumo-line">
						{shown.map((m) => {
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
										<span className="shrink-0 text-right text-xs tabular-nums text-kumo-strong">
											<span className="block">{perMillion(m.promptPerM, fx)} entrada</span>
											<span className="block text-kumo-subtle">{perMillion(m.completionPerM, fx)} saída</span>
										</span>
									</button>
								</li>
							);
						})}
						{shown.length === 0 && <li className="px-4 py-6 text-center text-sm text-kumo-subtle">Nenhum modelo encontrado.</li>}
					</ul>
					<div className="text-xs text-kumo-subtle">
						Mostrando {shown.length} de {filtered.length} modelos. Preços em reais por 1 milhão de tokens, na cotação atual.
					</div>
				</>
			)}
		</Section>
	);
}

function perMillion(usdPerM: number, fx: number) {
	return usdPerM === 0 ? "grátis" : money(usdPerM * fx, "BRL");
}

// -- Câmbio --------------------------------------------------------------

function FxSection({ fx }: { fx: AiUsageSummary["fx"] | undefined }) {
	const toast = useKumoToastManager();
	const settings = useAiSettings();
	const update = useUpdateAiSettings();
	const [draft, setDraft] = useState<string | null>(null);
	const manual = settings.data?.usdBrlManual ?? 0;
	const value = draft ?? (manual > 0 ? String(manual) : "");
	const parsed = value.trim() === "" ? 0 : Number(value.replace(",", "."));
	const valid = Number.isFinite(parsed) && parsed >= 0 && parsed < 1000;

	const save = async () => {
		try {
			await update.mutateAsync({ usdBrlManual: parsed });
			setDraft(null);
			toast.add({ title: parsed > 0 ? "Cotação manual salva" : "Usando a cotação automática" });
		} catch (err) {
			toast.add({ title: "Não foi possível salvar a cotação", description: errMessage(err), variant: "error" });
		}
	};

	const sourceText =
		fx?.source === "manual"
			? "manual"
			: fx?.source === "auto"
				? "automática"
				: "valor aproximado (não foi possível consultar a cotação)";

	return (
		<Section
			icon={<CurrencyDollarIcon size={20} weight="duotone" />}
			title="Cotação do dólar"
			description="O OpenRouter cobra em dólar. Os valores em reais do painel usam esta cotação."
		>
			<Field
				label="Cotação manual (R$ por US$ 1)"
				htmlFor="usd-brl"
				hint="Deixe vazio para usar a cotação automática."
				className="max-w-md"
			>
				<div className="flex gap-2">
					<input
						id="usd-brl"
						inputMode="decimal"
						className={inputClass}
						value={value}
						onChange={(e) => setDraft(e.target.value)}
						placeholder={fx?.auto ? fx.auto.toFixed(2).replace(".", ",") : "ex.: 5,50"}
					/>
					<Button variant="primary" disabled={draft === null || !valid} loading={update.isPending} onClick={save}>
						Salvar
					</Button>
				</div>
			</Field>
			{fx && (
				<div className="text-xs text-kumo-subtle">
					Em uso: <span className="font-medium tabular-nums text-kumo-strong">R$ {fx.rate.toFixed(2).replace(".", ",")}</span> ({sourceText})
				</div>
			)}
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
	const fx = data?.fx.rate ?? FALLBACK_FX;

	const series = useMemo(() => {
		if (!data) return [];
		const byDay = new Map(data.byDay.map((d) => [d.day, d]));
		return dayKeys(data.since, data.days).map((day) => ({ day, costUsd: byDay.get(day)?.costUsd ?? 0, requests: byDay.get(day)?.requests ?? 0 }));
	}, [data]);
	const maxDay = Math.max(...series.map((s) => s.costUsd), 0);

	return (
		<Section
			icon={<ChartBarIcon size={20} weight="duotone" />}
			title="Painel de consumo"
			description="Tokens e custo de cada requisição do assistente nesta caixa, registrados pelo custo informado pelo OpenRouter."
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
						<Stat label="Custo no período" value={money(data.totals.costUsd * fx, "BRL")} note={money(data.totals.costUsd, "USD")} />
						<Stat label="Requisições" value={int.format(data.totals.requests)} note={`${money((data.totals.costUsd / data.totals.requests) * fx, "BRL")} em média`} />
						<Stat label="Tokens de entrada" value={compact.format(data.totals.promptTokens)} note={`${int.format(data.totals.promptTokens)} no total`} />
						<Stat label="Tokens de saída" value={compact.format(data.totals.completionTokens)} note={`${int.format(data.totals.completionTokens)} no total`} />
					</div>

					<div>
						<div className="mb-2 text-[13px] font-medium text-kumo-strong">Custo por dia</div>
						<div className="flex h-32 items-end gap-[3px]" role="img" aria-label="Gráfico de custo por dia">
							{series.map((s, i) => {
								const h = maxDay > 0 ? Math.max((s.costUsd / maxDay) * 100, s.costUsd > 0 ? 3 : 0) : 0;
								return (
									<div
										key={s.day}
										className="group relative flex h-full min-w-0 flex-1 items-end"
										title={`${shortDate(s.day)}: ${money(s.costUsd * fx, "BRL")} (${money(s.costUsd, "USD")}) · ${s.requests} req.`}
									>
										<motion.div
											initial={{ height: 0 }}
											animate={{ height: `${h}%` }}
											transition={{ delay: Math.min(i * 0.01, 0.3), duration: 0.35 }}
											className={`w-full rounded-t ${s.costUsd > 0 ? "bg-kumo-brand" : "bg-kumo-line"}`}
											style={s.costUsd === 0 ? { height: "2px" } : undefined}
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

					<ModelTable data={data} fx={fx} />
					<RecentTable data={data} fx={fx} />
				</>
			)}
		</Section>
	);
}

function ModelTable({ data, fx }: { data: AiUsageSummary; fx: number }) {
	const total = data.totals.costUsd;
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
							<th className="px-3 py-2 text-right font-medium">Custo</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-kumo-line tabular-nums">
						{data.byModel.map((m) => {
							const share = total > 0 ? (m.costUsd / total) * 100 : 0;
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
										<div className="font-medium text-kumo-default">{money(m.costUsd * fx, "BRL")}</div>
										<div className="text-xs text-kumo-subtle">{money(m.costUsd, "USD")} · {share.toFixed(0)}%</div>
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

function RecentTable({ data, fx }: { data: AiUsageSummary; fx: number }) {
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
							<th className="px-3 py-2 text-right font-medium">Custo</th>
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
								<td className="px-3 py-2 text-right">
									{money(r.costUsd * fx, "BRL")}
									<span className="ml-1.5 text-xs text-kumo-subtle">{money(r.costUsd, "USD")}</span>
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
	const fx = usage.data?.fx.rate ?? FALLBACK_FX;

	return (
		<div className="h-full overflow-y-auto">
			<div className="mx-auto max-w-3xl px-4 pb-28 pt-6 md:px-8 md:pt-8">
				<div className="mb-6">
					<h1 className="text-xl font-semibold tracking-tight text-kumo-default">Configurações</h1>
					<p className="mt-1 text-sm text-kumo-subtle">
						Chave, modelo e consumo do assistente de IA de <span className="text-kumo-strong">{mailboxId}</span>. Chave, modelo e cotação valem para todas as caixas; o painel mostra o consumo desta caixa.
					</p>
				</div>

				<SettingsTabs />

				<motion.div variants={staggerContainer(0.06, 0.04)} initial="initial" animate="animate" className="space-y-5">
					<ConnectionSection fx={fx} />
					<ModelSection fx={fx} />
					<FxSection fx={usage.data?.fx} />
					<UsageSection days={days} setDays={setDays} usage={usage} />
				</motion.div>
			</div>
		</div>
	);
}

