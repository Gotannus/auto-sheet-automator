import { useMemo, useState } from "react";
import type { ProductOverviewRow } from "@/lib/celetus/admin-overview.functions";

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
const int = (v: number) => v.toLocaleString("pt-BR");

type Metric = "revenue" | "sales";

function Change({ now, before }: { now: number; before: number | null }) {
  if (before == null) return null;
  if (before <= 0) return now > 0 ? <span className="text-emerald-300">novo</span> : null;
  const d = now / before - 1;
  if (Math.abs(d) < 0.005) return <span className="text-zinc-400">=</span>;
  return (
    <span className={d > 0 ? "text-emerald-300" : "text-rose-300"}>
      {d > 0 ? "▲" : "▼"} {Math.abs(d * 100).toFixed(0)}%
    </span>
  );
}

/** Horizontal bars: which product sells most in the period, with yesterday next to it. */
export function ProductRanking({
  products,
  nameOf,
  compareLabel,
  loading,
}: {
  products: ProductOverviewRow[] | undefined;
  nameOf: (name: string) => string;
  /** e.g. "ontem até 14h"; null when the period is not a single day. */
  compareLabel: string | null;
  loading: boolean;
}) {
  const [metric, setMetric] = useState<Metric>("revenue");
  const [showAll, setShowAll] = useState(false);

  const rows = useMemo(() => {
    const list = [...(products ?? [])];
    list.sort((a, b) =>
      metric === "revenue" ? b.revenue - a.revenue : b.sales - a.sales || b.revenue - a.revenue,
    );
    return list;
  }, [products, metric]);

  const max = Math.max(
    1,
    ...rows.map((r) =>
      metric === "revenue" ? Math.max(r.revenue, r.prev_revenue ?? 0) : Math.max(r.sales, r.prev_sales ?? 0),
    ),
  );
  const visible = showAll ? rows : rows.slice(0, 6);

  return (
    <section className="rounded-2xl border border-white/5 bg-zinc-900/60 p-4 min-w-0">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-zinc-200">Vendas por produto</h2>
          {compareLabel && (
            <div className="mt-0.5 flex items-center gap-3 text-[11px] text-zinc-400">
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-3 rounded-full bg-emerald-400/80" /> Hoje
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-3 rounded-full bg-zinc-500/70" /> {compareLabel}
              </span>
            </div>
          )}
        </div>
        <div className="flex shrink-0 rounded-lg border border-white/10 p-0.5 text-[11px]">
          {(["revenue", "sales"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMetric(m)}
              className={`whitespace-nowrap rounded-md px-2 py-1 transition ${metric === m ? "bg-emerald-500/15 text-emerald-300" : "text-zinc-400 hover:text-zinc-200"}`}
            >
              {m === "revenue" ? "Faturamento" : "Vendas"}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-10 rounded-lg bg-white/5 animate-pulse" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="py-4 text-sm text-zinc-400">Sem vendas no período.</div>
      ) : (
        <ul className="space-y-3">
          {visible.map((r, i) => {
            const now = metric === "revenue" ? r.revenue : r.sales;
            const before = metric === "revenue" ? r.prev_revenue : r.prev_sales;
            return (
              <li key={`${r.user_id}::${r.product_name}`} className="min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="w-4 shrink-0 text-[11px] text-zinc-500 tabular-nums">{i + 1}</span>
                    <span className="truncate text-sm font-medium" title={r.product_name}>
                      {nameOf(r.product_name)}
                    </span>
                  </div>
                  <div className="shrink-0 text-sm font-semibold tabular-nums text-emerald-400">
                    {metric === "revenue" ? brl(r.revenue) : `${int(r.sales)} vendas`}
                  </div>
                </div>
                <div className="mt-1 ml-5 space-y-0.5">
                  <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-400/80 transition-[width] duration-700"
                      style={{ width: `${(now / max) * 100}%` }}
                    />
                  </div>
                  {before != null && (
                    <div className="h-1 rounded-full bg-white/5 overflow-hidden">
                      <div className="h-full rounded-full bg-zinc-500/70" style={{ width: `${(before / max) * 100}%` }} />
                    </div>
                  )}
                </div>
                <div className="mt-1 ml-5 flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-500 tabular-nums">
                  <span className="truncate max-w-[45%]">{r.company_name}</span>
                  <span>
                    {metric === "revenue"
                      ? `${int(r.sales)} vendas${r.bumps ? ` · ${int(r.bumps)} bump` : ""}`
                      : brl(r.revenue)}
                  </span>
                  {before != null && (
                    <span>
                      · ontem {metric === "revenue" ? brl(before) : int(before)} <Change now={now} before={before} />
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 6 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-3 text-xs text-emerald-300 hover:text-emerald-200"
        >
          {showAll ? "Mostrar menos" : `Ver todos (${rows.length})`}
        </button>
      )}
    </section>
  );
}
