import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Area,
  ComposedChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import type { AdminOverviewResult } from "@/lib/celetus/admin-overview.functions";
import { companyPath } from "@/lib/celetus/workspaces";
import { buyerFirstName, shortProductName } from "@/lib/celetus/display-name";
import { ProductRanking } from "@/components/overview/ProductRanking";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type OverviewPreset = "today" | "yesterday" | "last7" | "thisMonth" | "lastMonth" | "custom";
export type OverviewTotals = {
  sales: number;
  principal_qty: number;
  ob_qty: number;
  revenue: number;
  invest_manual: number;
  invest_final: number;
  profit: number;
};

export type LiveOverviewProps = {
  data: AdminOverviewResult | undefined;
  totals: OverviewTotals | null;
  periodLabel: string;
  isFetching: boolean;
  dataUpdatedAt: number;
  error?: string | null;
  preset: OverviewPreset;
  onPresetChange: (p: OverviewPreset) => void;
  customFrom: string;
  customTo: string;
  onCustomFromChange: (v: string) => void;
  onCustomToChange: (v: string) => void;
  salesFilter: string;
  onSalesFilterChange: (v: string) => void;
  onRefresh: () => void;
  visibilityMenu: ReactNode;
  linkCompanies?: boolean;
};

// Discreet mode (short names, sensitive words hidden) for screen sharing; off by default.
const SHORT_KEY = "gotannus_discreet_names";
const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
// Axis ticks stay short so they never wrap on a phone ("1,8k", "450").
const axisCompact = (v: number) =>
  v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : `${Math.round(v)}`;
const int = (v: number) => v.toLocaleString("pt-BR");
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const isBumpKind = (k: string) => ["orderbump", "order_bump", "bump"].includes(k.toLowerCase());
const spDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

function useReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setR(m.matches);
    const on = () => setR(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return r;
}

function useCountUp(target: number, reduced: boolean) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (reduced) {
      setV(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 700);
      const e = 1 - Math.pow(1 - p, 3);
      const cur = a + (target - a) * e;
      setV(cur);
      from.current = cur;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reduced]);
  return v;
}

function useNow(ms: number) {
  const [n, setN] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setN(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return n;
}

function Kpi({
  label,
  value,
  format,
  tone,
  reduced,
  loading,
  hint,
}: {
  label: string;
  value: number;
  format: (n: number) => string;
  tone?: string;
  reduced: boolean;
  loading: boolean;
  hint?: ReactNode;
}) {
  const v = useCountUp(value, reduced);
  return (
    <div className="rounded-2xl border border-white/5 bg-gradient-to-b from-zinc-900/80 to-zinc-900/40 p-3.5 sm:p-4 min-w-0">
      <div className="text-[11px] uppercase tracking-wider text-zinc-400">{label}</div>
      {loading ? (
        <div className="mt-2 h-7 w-24 rounded bg-white/5 animate-pulse" />
      ) : (
        <div className={`mt-1 text-xl sm:text-2xl font-semibold tabular-nums truncate ${tone ?? "text-zinc-50"}`}>
          {format(v)}
        </div>
      )}
      {!loading && hint && <div className="mt-1 text-[11px] text-zinc-400 tabular-nums truncate">{hint}</div>}
    </div>
  );
}

/** "+12%" green / "−8%" red / "=" grey, comparing now against before. */
function Delta({ now, before }: { now: number; before: number }) {
  if (before <= 0) return now > 0 ? <span className="text-emerald-300">novo</span> : <span>—</span>;
  const d = now / before - 1;
  if (Math.abs(d) < 0.005) return <span className="text-zinc-300">=</span>;
  return (
    <span className={d > 0 ? "text-emerald-300" : "text-rose-300"}>
      {d > 0 ? "▲" : "▼"} {Math.abs(d * 100).toFixed(0)}%
    </span>
  );
}

const darkField = "border-white/10 bg-zinc-900/60 text-zinc-100";

export function LiveOverview(p: LiveOverviewProps) {
  const reduced = useReducedMotion();
  const now = useNow(1000);
  const [shortNames, setShortNames] = useState(false);
  useEffect(() => {
    const s = localStorage.getItem(SHORT_KEY);
    if (s != null) setShortNames(s === "1");
  }, []);
  const toggleShort = (v: boolean) => {
    setShortNames(v);
    localStorage.setItem(SHORT_KEY, v ? "1" : "0");
  };
  const nameOf = (n: string) => shortProductName(n, shortNames ? "short" : "full");

  const { data, totals } = p;
  const roi = totals && totals.invest_final > 0 ? totals.profit / totals.invest_final : 0;
  const singleDay = !!data && data.from === data.to;
  const [chartMode, setChartMode] = useState<"cumulative" | "bucket">("cumulative");

  // Last hour to compare: the current São Paulo hour when looking at today, else the whole day.
  const spHourNow =
    Number(new Date(now).toLocaleString("en-US", { hour: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" })) %
    24;
  const isToday = !!data && data.from === spDay(new Date(now));
  const lastHour = isToday ? spHourNow : 23;

  const chartData = useMemo(() => {
    const s = data?.series ?? [];
    const avg = data?.compare?.avg ?? [];
    let acc = 0;
    let accAvg = 0;
    return s.map((pt, i) => {
      acc += pt.revenue;
      accAvg += avg[i]?.revenue ?? 0;
      const label = singleDay ? `${pt.bucket}h` : `${pt.bucket.slice(8, 10)}/${pt.bucket.slice(5, 7)}`;
      const cum = chartMode === "cumulative";
      return {
        label,
        // Today's line stops at the current hour; the average runs the whole day.
        value: singleDay && i > lastHour ? null : cum ? acc : pt.revenue,
        avg: avg.length ? (cum ? accAvg : (avg[i]?.revenue ?? 0)) : null,
        sales: pt.sales,
      };
    });
  }, [data, chartMode, singleDay, lastHour]);

  // Today so far vs. the 2-day average up to the same hour.
  // Today vs. yesterday up to the same hour (single-day views only).
  const vsYesterday = useMemo(() => {
    const y = data?.compare?.yesterday;
    if (!singleDay || !y?.length || !data) return null;
    const upTo = (arr: { revenue: number; sales: number }[], key: "revenue" | "sales") =>
      arr.slice(0, lastHour + 1).reduce((t, p) => t + p[key], 0);
    return {
      revenue: upTo(data.series, "revenue"),
      prevRevenue: upTo(y, "revenue"),
      sales: upTo(data.series, "sales"),
      prevSales: upTo(y, "sales"),
      label: isToday ? `ontem até ${String(lastHour).padStart(2, "0")}h` : "dia anterior",
    };
  }, [data, singleDay, lastHour, isToday]);

  const pace = useMemo(() => {
    const avg = data?.compare?.avg;
    if (!singleDay || !avg?.length || !data) return null;
    const upTo = (arr: { revenue: number }[]) => arr.slice(0, lastHour + 1).reduce((t, p) => t + p.revenue, 0);
    const mine = upTo(data.series);
    const base = upTo(avg);
    return { mine, base, diff: base > 0 ? mine / base - 1 : null };
  }, [data, singleDay, lastHour]);

  // Track sales already seen so only new ones animate (never on first load).
  const known = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!data) return;
    const ids = data.recent_sales.map((s) => s.id);
    if (known.current === null) {
      known.current = new Set(ids);
      return;
    }
    const seen = known.current;
    const added = ids.filter((id) => !seen.has(id));
    ids.forEach((id) => seen.add(id));
    if (added.length) {
      setFresh(new Set(added));
      const t = setTimeout(() => setFresh(new Set()), 2000);
      return () => clearTimeout(t);
    }
  }, [data]);

  const feed = useMemo(() => {
    if (!data) return [];
    return p.salesFilter === "all"
      ? data.recent_sales
      : data.recent_sales.filter((s) => s.company_slug === p.salesFilter);
  }, [data, p.salesFilter]);

  const ago = p.dataUpdatedAt ? Math.max(0, Math.round((now - p.dataUpdatedAt) / 1000)) : null;
  const todaySp = spDay(new Date(now));
  const loading = !data;

  return (
    <div className="dark min-h-screen bg-zinc-950 text-zinc-100 overflow-x-hidden">
      <header className="sticky top-0 z-20 border-b border-white/5 bg-zinc-950/85 backdrop-blur">
        <div className="mx-auto max-w-[1400px] px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <div className="w-full sm:w-auto sm:flex-1 min-w-0">
            <div className="flex items-center gap-2 whitespace-nowrap">
              <h1 className="text-lg font-semibold tracking-tight">Visão Geral</h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-400">
                <span className="relative flex h-1.5 w-1.5">
                  {!reduced && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
                </span>
                ao vivo
              </span>
            </div>
            <div className="text-xs text-zinc-400 truncate tabular-nums">
              {p.periodLabel}
              {ago != null && <> · atualizado há {ago < 60 ? `${ago}s` : `${Math.floor(ago / 60)}min`}</>}
            </div>
          </div>
          <div className="flex w-full sm:w-auto items-center gap-2">
            <Select value={p.preset} onValueChange={(v) => p.onPresetChange(v as OverviewPreset)}>
              <SelectTrigger className={`h-9 w-[132px] ${darkField}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Hoje</SelectItem>
                <SelectItem value="yesterday">Ontem</SelectItem>
                <SelectItem value="last7">Últimos 7 dias</SelectItem>
                <SelectItem value="thisMonth">Este mês</SelectItem>
                <SelectItem value="lastMonth">Mês passado</SelectItem>
                <SelectItem value="custom">Personalizado</SelectItem>
              </SelectContent>
            </Select>
            {p.visibilityMenu}
            <Button
              variant="outline"
              size="icon"
              className={`h-9 w-9 hover:bg-zinc-800 ${darkField}`}
              onClick={p.onRefresh}
              title="Atualizar"
              aria-label="Atualizar"
            >
              <RefreshCw className={`h-4 w-4 ${p.isFetching && !reduced ? "animate-spin" : ""}`} />
            </Button>
            <label className="ml-auto sm:ml-2 flex items-center gap-2 text-xs text-zinc-400 whitespace-nowrap">
              <span>
                Modo <span className="hidden min-[360px]:inline">discreto</span>
              </span>
              <Switch
                checked={shortNames}
                onCheckedChange={toggleShort}
                className="data-[state=checked]:bg-emerald-500 data-[state=unchecked]:bg-zinc-700"
              />
            </label>
          </div>
          {p.preset === "custom" && (
            <div className="w-full flex items-center gap-2">
              <Input
                type="date"
                value={p.customFrom}
                max={p.customTo}
                onChange={(e) => p.onCustomFromChange(e.target.value)}
                className={`h-8 w-[150px] ${darkField}`}
              />
              <span className="text-zinc-500 text-xs">→</span>
              <Input
                type="date"
                value={p.customTo}
                min={p.customFrom}
                onChange={(e) => p.onCustomToChange(e.target.value)}
                className={`h-8 w-[150px] ${darkField}`}
              />
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-4 py-4 space-y-4">
        {p.error && (
          <div className="rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 text-sm text-rose-300">
            Erro: {p.error}
          </div>
        )}

        <section className="space-y-2">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <Kpi
              label="Faturamento"
              value={totals?.revenue ?? 0}
              format={brl}
              reduced={reduced}
              loading={loading}
              hint={
                vsYesterday && (
                  <>
                    <Delta now={vsYesterday.revenue} before={vsYesterday.prevRevenue} /> vs {vsYesterday.label}
                    <span className="hidden sm:inline"> ({brl(vsYesterday.prevRevenue)})</span>
                  </>
                )
              }
            />
            <Kpi
              label="Lucro"
              value={totals?.profit ?? 0}
              format={brl}
              reduced={reduced}
              loading={loading}
              tone={(totals?.profit ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"}
            />
            <Kpi
              label="Investimento"
              value={totals?.invest_final ?? 0}
              format={brl}
              reduced={reduced}
              loading={loading}
              tone="text-sky-300"
            />
            <Kpi
              label="ROI"
              value={roi}
              format={(n) => (totals && totals.invest_final > 0 ? pct(n) : "—")}
              reduced={reduced}
              loading={loading}
              tone="text-amber-300"
            />
          </div>
          <div className="text-xs text-zinc-400 tabular-nums px-1">
            {totals ? `${int(totals.sales)} vendas · ${int(totals.principal_qty)}P / ${int(totals.ob_qty)}B` : " "}
            {vsYesterday && (
              <>
                {" · "}
                {vsYesterday.label}: {int(vsYesterday.prevSales)} vendas{" "}
                <Delta now={vsYesterday.sales} before={vsYesterday.prevSales} />
              </>
            )}
          </div>
        </section>

        {/* Phone order: chart, products, live feed, companies. Desktop: feed in the right column. */}
        <div className="grid grid-cols-1 lg:grid-cols-3 lg:grid-rows-[auto_auto_1fr] gap-4">
          <section className="lg:col-span-2 lg:col-start-1 lg:row-start-1 min-w-0 rounded-2xl border border-white/5 bg-zinc-900/60 p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="min-w-0">
                <h2 className="text-sm font-medium text-zinc-200">
                  {singleDay ? "Gráfico do dia" : "Gráfico do período"}
                </h2>
                {pace && (
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400 tabular-nums">
                    {pace.diff == null ? (
                      <span>Sem vendas nos 2 dias anteriores até aqui</span>
                    ) : (
                      <span
                        className={`rounded-full px-1.5 py-px font-medium ${
                          Math.abs(pace.diff) < 0.1
                            ? "bg-zinc-700/50 text-zinc-200"
                            : pace.diff > 0
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {Math.abs(pace.diff) < 0.1
                          ? "Na média"
                          : `${pace.diff > 0 ? "+" : "−"}${Math.abs(pace.diff * 100).toFixed(0)}% ${pace.diff > 0 ? "acima" : "abaixo"} da média`}
                      </span>
                    )}
                    <span>
                      {isToday ? `até ${String(lastHour).padStart(2, "0")}h` : "no dia"} · média {brl(pace.base)}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex shrink-0 rounded-lg border border-white/10 p-0.5 text-[11px]">
                {(["cumulative", "bucket"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setChartMode(m)}
                    className={`whitespace-nowrap rounded-md px-2 py-1 transition ${chartMode === m ? "bg-emerald-500/15 text-emerald-300" : "text-zinc-400 hover:text-zinc-200"}`}
                  >
                    {m === "cumulative" ? "Acumulado" : singleDay ? "Por hora" : "Por dia"}
                  </button>
                ))}
              </div>
            </div>
            <div className="h-52 sm:h-64">
              {loading ? (
                <div className="h-full rounded-xl bg-white/5 animate-pulse" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="lo-rev" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#34d399" stopOpacity={0.45} />
                        <stop offset="100%" stopColor="#34d399" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#a1a1aa", fontSize: 10 }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={16}
                    />
                    <YAxis
                      tick={{ fill: "#a1a1aa", fontSize: 10 }}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                      tickFormatter={axisCompact}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#18181b",
                        border: "1px solid rgba(255,255,255,0.08)",
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                      labelStyle={{ color: "#a1a1aa" }}
                      formatter={(v: number, name: string) => [brl(v), name === "avg" ? "Média 2 dias" : "Hoje"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="#34d399"
                      strokeWidth={2}
                      fill="url(#lo-rev)"
                      isAnimationActive={!reduced}
                    />
                    {data?.compare && (
                      <Line
                        type="monotone"
                        dataKey="avg"
                        stroke="#a1a1aa"
                        strokeWidth={1.5}
                        strokeDasharray="4 4"
                        dot={false}
                        isAnimationActive={!reduced}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
            {data?.compare && (
              <div className="mt-2 flex items-center gap-4 text-[11px] text-zinc-400">
                <span className="flex items-center gap-1.5">
                  <span className="h-0.5 w-4 rounded bg-emerald-400" /> {isToday ? "Hoje" : "Dia"}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-4 border-t border-dashed border-zinc-400" /> Média dos 2 dias anteriores
                </span>
              </div>
            )}
          </section>

          <div className="lg:col-span-2 lg:col-start-1 lg:row-start-2 min-w-0">
            <ProductRanking
              products={data?.products}
              nameOf={nameOf}
              compareLabel={vsYesterday ? vsYesterday.label.replace(/^./, (c) => c.toUpperCase()) : null}
              loading={loading}
            />
          </div>

          <section className="lg:col-start-3 lg:row-start-1 lg:row-span-3 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 className="text-xs uppercase tracking-wider text-zinc-400">Vendas ao vivo</h2>
              {data && data.companies.length > 0 && (
                <Select value={p.salesFilter} onValueChange={p.onSalesFilterChange}>
                  <SelectTrigger className={`h-8 w-[170px] text-xs ${darkField}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas as empresas</SelectItem>
                    {data.companies.map((c) => (
                      <SelectItem key={c.company_id} value={c.company_slug}>
                        {c.company_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="rounded-2xl border border-white/5 bg-zinc-900/60 overflow-y-auto max-h-[520px] lg:max-h-[760px]">
              {loading ? (
                <div className="p-3 space-y-2">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="h-12 rounded-lg bg-white/5 animate-pulse" />
                  ))}
                </div>
              ) : feed.length === 0 ? (
                <div className="p-6 text-sm text-zinc-400">Sem vendas recentes.</div>
              ) : (
                <ul className="divide-y divide-white/5">
                  {feed.map((s) => {
                    const dt = new Date(s.sale_date);
                    const time = dt.toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "America/Sao_Paulo",
                    });
                    const day =
                      spDay(dt) === todaySp
                        ? null
                        : dt.toLocaleDateString("pt-BR", {
                            day: "2-digit",
                            month: "2-digit",
                            timeZone: "America/Sao_Paulo",
                          });
                    const buyer = shortNames ? null : buyerFirstName(s.buyer_name);
                    return (
                      <li
                        key={s.id}
                        className={`flex items-center gap-3 px-3.5 py-2.5 ${fresh.has(s.id) ? "animate-live-in" : ""}`}
                      >
                        <div className="w-11 shrink-0 text-right tabular-nums leading-tight">
                          <div className="text-sm text-zinc-200">{time}</div>
                          {day && <div className="text-[10px] text-zinc-500">{day}</div>}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="truncate text-sm font-medium">{nameOf(s.product_name)}</span>
                            {isBumpKind(s.kind) && (
                              <span className="shrink-0 rounded bg-amber-400/10 px-1 text-[10px] uppercase text-amber-300">
                                bump
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 min-w-0">
                            <span className="truncate rounded-full bg-white/5 px-1.5 py-px">{s.company_name}</span>
                            {buyer && <span className="truncate">{buyer}</span>}
                          </div>
                        </div>
                        <div className="shrink-0 text-sm font-semibold tabular-nums text-emerald-400">
                          {brl(s.commission_value)}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          <section className="lg:col-span-2 lg:col-start-1 lg:row-start-3 self-start space-y-2 min-w-0">
            <h2 className="text-xs uppercase tracking-wider text-zinc-400 px-1">
              Empresas {data ? `(${data.companies.length})` : ""}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {!data
                ? Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="h-28 rounded-2xl bg-zinc-900/60 animate-pulse" />
                  ))
                : data.companies.length === 0
                  ? <div className="text-sm text-zinc-400 px-1">Nenhuma empresa cadastrada.</div>
                  : data.companies.map((c) => {
                      const share = totals && totals.revenue > 0 ? c.revenue / totals.revenue : 0;
                      const body = (
                        <div className="h-full rounded-2xl border border-white/5 bg-zinc-900/60 p-3.5 transition hover:border-emerald-500/30">
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-medium truncate">{c.company_name}</div>
                            <ArrowUpRight className="h-4 w-4 shrink-0 text-zinc-500" />
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm tabular-nums">
                            <div>
                              <div className="text-[11px] text-zinc-500">Faturamento</div>
                              {brl(c.revenue)}
                            </div>
                            <div>
                              <div className="text-[11px] text-zinc-500">Investimento</div>
                              <span className="text-sky-300">{brl(c.invest_final)}</span>
                            </div>
                            <div>
                              <div className="text-[11px] text-zinc-500">Lucro</div>
                              <span className={c.profit >= 0 ? "text-emerald-400 font-medium" : "text-rose-400 font-medium"}>
                                {brl(c.profit)}
                              </span>
                            </div>
                            <div>
                              <div className="text-[11px] text-zinc-500">ROI</div>
                              <span className="text-amber-300">{c.invest_final > 0 ? pct(c.roi) : "—"}</span>
                            </div>
                          </div>
                          <div className="mt-3 h-1 rounded-full bg-white/5 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-400/70 transition-[width] duration-700"
                              style={{ width: `${(share * 100).toFixed(1)}%` }}
                            />
                          </div>
                          <div className="mt-1.5 flex justify-between text-[11px] text-zinc-500 tabular-nums">
                            <span>
                              {int(c.sales)} vendas · {int(c.principal_qty)}P / {int(c.ob_qty)}B
                            </span>
                            <span>{pct(share)}</span>
                          </div>
                        </div>
                      );
                      return p.linkCompanies === false ? (
                        <div key={c.company_id}>{body}</div>
                      ) : (
                        <Link key={c.company_id} to={companyPath(c.company_slug, "dashboard")} className="block">
                          {body}
                        </Link>
                      );
                    })}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
