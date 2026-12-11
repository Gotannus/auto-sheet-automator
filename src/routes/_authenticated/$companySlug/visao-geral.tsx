import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  getAdminOverview,
  listOverviewCompanySettings,
  setCompanyOverviewVisibility,
} from "@/lib/celetus/admin-overview.functions";
import { LiveOverview, type OverviewPreset } from "@/components/overview/LiveOverview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { SlidersHorizontal } from "lucide-react";

export const Route = createFileRoute("/_authenticated/$companySlug/visao-geral")({
  head: () => ({ meta: [{ title: "Visão Geral - Gotannus" }] }),
  beforeLoad: ({ params }) => {
    if (params.companySlug !== "gotannus") {
      throw redirect({ to: "/$companySlug/dashboard", params: { companySlug: params.companySlug } });
    }
  },
  component: VisaoGeralPage,
  errorComponent: ({ error }) => <div className="p-6">Erro: {(error as Error).message}</div>,
});

const PASS = "4188";
const SS_KEY = "gotannus_admin_unlocked";

type Preset = OverviewPreset;

function brtNow() {
  return new Date(Date.now() - 3 * 60 * 60 * 1000);
}
function toYMD(d: Date) {
  return d.toISOString().slice(0, 10);
}
function addDays(ymd: string, delta: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}
function firstDayOfMonth(ymd: string) {
  const [y, m] = ymd.split("-");
  return `${y}-${m}-01`;
}
function lastDayOfMonth(ymd: string) {
  const [y, m] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function addMonths(ymd: string, delta: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, d)).toISOString().slice(0, 10);
}
function fmtBR(ymd: string) {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

function rangeForPreset(preset: Preset, custom?: { from: string; to: string }) {
  const today = toYMD(brtNow());
  if (preset === "today") return { from: today, to: today, label: `Hoje · ${fmtBR(today)}` };
  if (preset === "yesterday") {
    const y = addDays(today, -1);
    return { from: y, to: y, label: `Ontem · ${fmtBR(y)}` };
  }
  if (preset === "thisMonth") {
    const from = firstDayOfMonth(today);
    return { from, to: today, label: `Este mês · ${fmtBR(from)} → ${fmtBR(today)}` };
  }
  if (preset === "lastMonth") {
    const from = addMonths(firstDayOfMonth(today), -1);
    const to = lastDayOfMonth(from);
    return { from, to, label: `Mês passado · ${fmtBR(from)} → ${fmtBR(to)}` };
  }
  if (preset === "custom" && custom) {
    return {
      from: custom.from,
      to: custom.to,
      label: `Personalizado · ${fmtBR(custom.from)} → ${fmtBR(custom.to)}`,
    };
  }
  const from = addDays(today, -6);
  return { from, to: today, label: `Últimos 7 dias · ${fmtBR(from)} → ${fmtBR(today)}` };
}


function VisaoGeralPage() {
  const [unlocked, setUnlocked] = useState(
    () => typeof window !== "undefined" && sessionStorage.getItem(SS_KEY) === "1",
  );
  if (!unlocked) return <PasswordGate onUnlock={() => setUnlocked(true)} />;
  return <OverviewInner />;
}

function PasswordGate({ onUnlock }: { onUnlock: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState(false);
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pw === PASS) {
            sessionStorage.setItem(SS_KEY, "1");
            onUnlock();
          } else {
            setErr(true);
          }
        }}
        className="w-full max-w-sm space-y-4 rounded-lg border bg-card p-6 shadow-sm"
      >
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">Acesso restrito</h1>
          <p className="text-sm text-muted-foreground">Senha de 4 dígitos para a visão geral.</p>
        </div>
        <Input
          type="password"
          inputMode="numeric"
          maxLength={4}
          autoFocus
          value={pw}
          onChange={(e) => {
            setPw(e.target.value);
            if (err) setErr(false);
          }}
          placeholder="••••"
        />
        {err && <p className="text-sm text-destructive">Senha incorreta.</p>}
        <Button type="submit" className="w-full">
          Entrar
        </Button>
      </form>
    </div>
  );
}

function CompanyVisibilityMenu() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["overview-company-settings"],
    queryFn: () => listOverviewCompanySettings(),
  });
  const mut = useMutation({
    mutationFn: (v: { companyId: string; show: boolean }) =>
      setCompanyOverviewVisibility({ data: v }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["overview-company-settings"] });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
    },
  });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className="h-9 gap-2 px-2.5 border-white/10 bg-zinc-900/60 text-zinc-100 hover:bg-zinc-800"
          aria-label="Empresas exibidas"
          title="Empresas exibidas"
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span className="hidden sm:inline">Empresas exibidas</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">
        <div className="px-2 py-1.5 text-xs text-muted-foreground">
          Escolha quais empresas aparecem nesta visão geral.
        </div>
        {!q.data ? (
          <div className="p-2 space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-8 bg-muted rounded animate-pulse" />
            ))}
          </div>
        ) : q.data.length === 0 ? (
          <div className="p-2 text-sm text-muted-foreground">Nenhuma empresa.</div>
        ) : (
          <ul className="space-y-0.5">
            {q.data.map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-3 px-2 py-1.5 rounded-md hover:bg-muted/60"
              >
                <span className="text-sm truncate">{c.name}</span>
                <Switch
                  checked={c.show_in_overview}
                  disabled={mut.isPending}
                  onCheckedChange={(v) => mut.mutate({ companyId: c.id, show: v })}
                />
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

function OverviewInner() {
  const [preset, setPreset] = useState<Preset>("today");
  const todayYmd = useMemo(() => toYMD(brtNow()), []);
  const [customFrom, setCustomFrom] = useState(firstDayOfMonth(todayYmd));
  const [customTo, setCustomTo] = useState(todayYmd);
  const [salesFilter, setSalesFilter] = useState<string>("all");
  const r = useMemo(
    () => rangeForPreset(preset, { from: customFrom, to: customTo }),
    [preset, customFrom, customTo],
  );

  const query = useQuery({
    queryKey: ["admin-overview", r.from, r.to],
    queryFn: () => getAdminOverview({ data: { from: r.from, to: r.to } }),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const data = query.data;

  const totals = useMemo(() => {
    if (!data || data.companies.length === 0) return null;
    return data.companies.reduce(
      (a, c) => ({
        sales: a.sales + c.sales,
        principal_qty: a.principal_qty + c.principal_qty,
        ob_qty: a.ob_qty + c.ob_qty,
        revenue: a.revenue + c.revenue,
        invest_manual: a.invest_manual + c.invest_manual,
        invest_final: a.invest_final + c.invest_final,
        profit: a.profit + c.profit,
      }),
      { sales: 0, principal_qty: 0, ob_qty: 0, revenue: 0, invest_manual: 0, invest_final: 0, profit: 0 },
    );
  }, [data]);

  return (
    <LiveOverview
      data={data}
      totals={totals}
      periodLabel={r.label}
      isFetching={query.isFetching}
      dataUpdatedAt={query.dataUpdatedAt}
      error={query.error ? query.error.message : null}
      preset={preset}
      onPresetChange={setPreset}
      customFrom={customFrom}
      customTo={customTo}
      onCustomFromChange={setCustomFrom}
      onCustomToChange={setCustomTo}
      salesFilter={salesFilter}
      onSalesFilterChange={setSalesFilter}
      onRefresh={() => query.refetch()}
      visibilityMenu={<CompanyVisibilityMenu />}
    />
  );
}
