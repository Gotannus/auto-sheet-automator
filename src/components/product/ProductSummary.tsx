import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { Projection } from "@/lib/celetus/projection";

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
const pct = (v: number) =>
  (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + "%";

const HORIZON = 30;

/**
 * Shareable summary for students: daily average of one product and what it
 * becomes in 30 days at the same pace. Uses the page's own projection averages
 * (realized ÷ days since the product started this month); presentation only.
 */
export function ProductSummary({ projection }: { projection: Projection }) {
  const [copied, setCopied] = useState(false);
  const days = projection.daysElapsed;
  const avg = projection.runningAverage;
  const roi = avg.invest > 0 ? avg.profit / avg.invest : null;
  const in30 = { revenue: avg.revenue * HORIZON, invest: avg.invest * HORIZON, profit: avg.profit * HORIZON };
  const positive = avg.profit >= 0;

  if (days <= 0) return null;

  const text = [
    `1 produto · ${days} ${days === 1 ? "dia" : "dias"} rodando`,
    `Investimento: ${brl(avg.invest)}/dia`,
    `Faturamento: ${brl(avg.revenue)}/dia`,
    `Lucro: ${brl(avg.profit)}/dia${roi !== null ? ` (ROI ${pct(roi)})` : ""}`,
    `Se mantiver assim, em ${HORIZON} dias: ${brl(in30.profit)} de lucro`,
    `(faturamento ${brl(in30.revenue)} · investimento ${brl(in30.invest)})`,
  ].join("\n");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Card className="overflow-hidden border-0 bg-gradient-to-br from-zinc-950 via-zinc-900 to-emerald-950 text-zinc-50 shadow-lg">
      <CardContent className="p-5 md:p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-300/90">
              1 produto · {days} {days === 1 ? "dia" : "dias"} rodando
            </div>
            <h3 className="mt-1 text-lg md:text-xl font-semibold tracking-tight">Resultado por dia</h3>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={copy}
            className="shrink-0 gap-1.5 border-white/15 bg-white/5 text-zinc-100 hover:bg-white/10 hover:text-white"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copiado" : "Copiar texto"}
          </Button>
        </div>

        <div className="grid grid-cols-3 gap-2 md:gap-3">
          <PerDay label="Investimento" value={brl(avg.invest)} tone="text-amber-300" />
          <PerDay label="Faturamento" value={brl(avg.revenue)} tone="text-sky-300" />
          <PerDay
            label="Lucro"
            value={brl(avg.profit)}
            tone={positive ? "text-emerald-300" : "text-rose-300"}
            sub={roi !== null ? `ROI ${pct(roi)}` : undefined}
          />
        </div>

        <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.06] p-4 md:p-5">
          <div className="text-xs text-zinc-300">Se mantiver esse ritmo, em {HORIZON} dias:</div>
          <div
            className={`mt-1 text-3xl md:text-4xl font-extrabold tabular-nums tracking-tight ${positive ? "text-emerald-300" : "text-rose-300"}`}
          >
            {brl(in30.profit)}
            <span className="ml-2 text-sm font-medium text-zinc-300">de lucro</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-300 tabular-nums">
            <span>Faturamento {brl(in30.revenue)}</span>
            <span>Investimento {brl(in30.invest)}</span>
          </div>
        </div>

        <p className="text-[11px] text-zinc-400">
          Média dos {days} {days === 1 ? "dia" : "dias"} desde a primeira venda/investimento do mês. É uma
          conta de ritmo, não uma promessa.
        </p>
      </CardContent>
    </Card>
  );
}

function PerDay({ label, value, tone, sub }: { label: string; value: string; tone: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 min-w-0">
      <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">{label}</div>
      <div className={`mt-1 text-sm sm:text-lg font-bold tabular-nums truncate ${tone}`}>{value}</div>
      <div className="text-[10px] text-zinc-400 tabular-nums">{sub ?? "por dia"}</div>
    </div>
  );
}
