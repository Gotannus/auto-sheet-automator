import { createFileRoute, notFound, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Sparkles, ArrowUpRight, ArrowDownRight, DollarSign, Megaphone, TrendingUp, ShoppingCart, RotateCcw, GraduationCap } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { brl } from "@/lib/business/model";
import { STAGE_LABEL } from "@/lib/crm/model";
import { crmPeriodSchema, getCrmFunnel, type CrmPeriod } from "@/lib/crm/crm.functions";
import { Empty, Kpi, PageHeader, PeriodPicker, ago, crmVar, eventMeta, tintStyle, type CrmTone } from "@/components/crm/CrmParts";

const LINE_TONE: Record<string, CrmTone> = { Infoprodutos: "blue", Mentorias: "violet", "Raio X": "amber", "Imersões": "teal", "Indicações": "pink", YouTube: "red" };

const funnelQuery = (s: CrmPeriod) => queryOptions({ queryKey: ["crm", "funnel", s], queryFn: () => getCrmFunnel({ data: s }) });
export const Route = createFileRoute("/_authenticated/$companySlug/crm/funil")({
  validateSearch: (s): CrmPeriod => crmPeriodSchema.parse(s),
  loaderDeps: ({ search }) => ({ search }),
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(funnelQuery(deps.search)),
  head: () => ({ meta: [
    { title: "Funil do CRM | Gotannus" },
    { name: "description", content: "Receita, investimento, funil de contatos e eventos do CRM Gotannus." },
    { property: "og:title", content: "Funil do CRM | Gotannus" },
    { property: "og:description", content: "Visão geral do funil: grupo, compra, Raio X e mentoria." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: FunnelPage,
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
});
const pct = (v: number | null) => (v == null || !isFinite(v) ? "—" : `${(v * 100).toFixed(0)}%`);
// Uma cor só, clareando para escurecendo conforme a etapa avança (rampa azul validada).
const FUNNEL_RAMP = ["#86b6ef", "#6da7ec", "#5598e7", "#3987e5", "#2a78d6", "#256abf", "#1c5cab", "#184f95"];
function Delta({ cur, prev }: { cur: number; prev: number }) {
  if (!prev) return <span>sem período anterior</span>;
  const d = (cur - prev) / Math.abs(prev);
  const up = d >= 0;
  return <span className={up ? "text-business-profit" : "text-destructive"}>{up ? <ArrowUpRight className="inline h-3 w-3" /> : <ArrowDownRight className="inline h-3 w-3" />}{pct(Math.abs(d))} vs anterior</span>;
}
function FunnelPage() {
  const search = Route.useSearch(), navigate = Route.useNavigate();
  const { data: d } = useSuspenseQuery(funnelQuery(search));
  const profit = d.revenue - d.invest;
  const roas = d.invest > 0 ? d.revenue / d.invest : null;
  const lineMax = Math.max(1, ...d.lines.map((l) => l.revenue));
  return (
    <div className="space-y-6 p-6">
      <PageHeader title="Funil" subtitle="Grupo → YouTube → Celetus → Raio X → aplicação → mentoria">
        <PeriodPicker value={search} onChange={(p) => navigate({ search: p })} />
      </PageHeader>
      <Card className="border-crm-brand/30 bg-crm-deep text-white">
        <CardContent className="flex items-start gap-4 p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-crm-brand text-white"><Sparkles className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2 font-medium">Resumo do dia · Agente Gestor
              {d.gestor && <Badge variant="outline" className="border-white/20 text-white/80">{new Date(d.gestor.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</Badge>}
              <Link to="/$companySlug/crm/agentes" params={{ companySlug: "gotannus" }} className="ml-auto text-xs font-medium text-crm-side-active hover:underline">Ver relatório completo</Link></div>
            <div className="mt-2 mb-2 flex flex-wrap gap-x-5 gap-y-1 rounded-md bg-white/10 px-3 py-2 text-sm">
              <span>Hoje até agora: <strong>{brl(d.today.revenue)}</strong> em {d.today.orders} {d.today.orders === 1 ? "venda" : "vendas"}</span>
              <span className="min-w-0">Agenda de hoje: {d.today.agenda.length ? <>{d.today.agenda.slice(0, 6).join(" · ")}{d.today.agenda.length > 6 ? ` · +${d.today.agenda.length - 6}` : ""}</> : "nada marcado"}</span>
            </div>
            {d.gestor ? (<><div className="text-sm">{d.gestor.title}</div><ul className="mt-1 list-disc pl-5 text-sm text-white/70">{d.gestor.summary.slice(0, 3).map((x, i) => <li key={i}>{x}</li>)}</ul></>)
              : <p className="text-sm text-white/70">Ainda sem resumo. Em Agentes, clique em "Gerar relatório de hoje".</p>}</div>
        </CardContent>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi label="Receita líquida" icon={<DollarSign />} color="blue" value={brl(d.revenue)} hint={<Delta cur={d.revenue} prev={d.prevRevenue} />}>
          <div className="mt-3 h-9"><ResponsiveContainer><ComposedChart data={d.daily}><Line dataKey="revenue" dot={false} stroke="var(--crm-blue)" strokeWidth={2} /></ComposedChart></ResponsiveContainer></div>
        </Kpi>
        <Kpi label="Investimento em anúncios" icon={<Megaphone />} color="orange" value={brl(d.invest)} hint={<>com imposto · <Delta cur={d.invest} prev={d.prevInvest} /></>} />
        <Kpi label="Lucro após anúncios" icon={<TrendingUp />} color="green" value={brl(profit)} tone={profit < 0 ? "bad" : "good"} hint={`ROAS ${roas == null ? "—" : roas.toFixed(2).replace(".", ",")}`} />
        <Kpi label="Pedidos pagos" icon={<ShoppingCart />} color="violet" value={d.orders.toLocaleString("pt-BR")} hint={`Ticket médio ${d.orders ? brl(d.revenue / d.orders) : "—"}`} />
        <Kpi label="Pix/boleto pendentes" icon={<RotateCcw />} color="amber" value={brl(d.pendingValue)} hint={`${d.pendingCount} pedidos não pagos no período`} />
        <Kpi label="Aplicações de mentoria em aberto" icon={<GraduationCap />} color="pink" value={d.hasMentoria ? d.openApps : "—"} hint={d.hasMentoria ? <Link to="/$companySlug/crm/mentoria" params={{ companySlug: "gotannus" }} className="text-primary hover:underline">Abrir fila</Link> : <Badge variant="outline">conecte o Mentoria Tannus em Configurações do CRM</Badge>} />
      </div>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">Receita × investimento por dia</CardTitle>
          <div className="flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-crm-blue" />Receita</span>
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded bg-crm-orange" />Investimento</span>
          </div>
        </CardHeader>
        <CardContent className="h-72">
          <ResponsiveContainer>
            <ComposedChart data={d.daily}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(8) + "/" + v.slice(5, 7)} fontSize={11} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)" }} />
              <YAxis tickFormatter={(v: number) => brl(v).replace(",00", "")} fontSize={11} width={80} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)" }} />
              <Tooltip content={({ active, payload }) => {
                const p = payload?.[0]?.payload as (typeof d.daily)[number] | undefined;
                if (!active || !p) return null;
                return <div className="rounded-md border bg-popover p-2 text-xs shadow"><div className="font-medium">{p.date.split("-").reverse().join("/")}</div>
                  <div>Receita {brl(p.revenue)}</div><div>Investimento {brl(p.invest)}</div>
                  <div>ROAS {p.invest ? (p.revenue / p.invest).toFixed(2) : "—"}</div><div>Pedidos {p.orders}</div></div>;
              }} />
              <Bar dataKey="revenue" fill="var(--crm-blue)" radius={[4, 4, 0, 0]} />
              <Line dataKey="invest" stroke="var(--crm-orange)" dot={false} strokeWidth={2} />
            </ComposedChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Funil de contatos</CardTitle>
            <CardDescription>Quantas pessoas estão em cada etapa agora e quantas já passaram por ela. Só conta quem veio dos produtos da mentoria, do Mentoria Tannus e dos grupos.</CardDescription></CardHeader>
          <CardContent className="space-y-2.5">
            {d.totalContacts === 0 ? <Empty title="Nenhum contato ainda">Os contatos vêm das vendas dos produtos da mentoria, do Mentoria Tannus e dos grupos de WhatsApp.</Empty> :
              d.funnel.map((f, i) => (
                <div key={f.stage} className="text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span>{STAGE_LABEL[f.stage]}</span>
                    <span className="tabular-nums"><span className="font-semibold">{f.count}</span> <span className="text-xs text-muted-foreground">agora · {f.reached} já passaram ({pct(f.reached / Math.max(1, d.totalContacts))})</span></span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted"><div className="h-2 rounded-full" style={{ width: `${(f.reached / Math.max(1, d.totalContacts)) * 100}%`, background: FUNNEL_RAMP[Math.min(i, FUNNEL_RAMP.length - 1)] }} /></div>
                </div>
              ))}
            {d.totalContacts > 0 && (d.funnel.find((f) => f.stage === "engajado")?.count ?? 0) === 0 && (
              <p className="rounded-md bg-muted/60 p-2 text-xs text-muted-foreground">Grupo e Engajado enchem quando os grupos de WhatsApp forem importados. Pedido sem pagamento = gerou Pix ou boleto e não pagou.</p>
            )}
            {d.lost > 0 && <div className="text-xs text-muted-foreground">Perdidos (manual): {d.lost}</div>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Receita por linha de negócio</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {d.lines.map((l) => {
              const off = l.line === "Indicações" || l.line === "YouTube";
              return (
                <div key={l.line}>
                  <div className="flex justify-between"><span>{l.line === "Indicações" ? "Indicações Celetus" : l.line}</span>
                    {off && !l.revenue ? <Badge variant="outline">não conectado</Badge> : <span className="tabular-nums">{brl(l.revenue)}</span>}</div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted"><div className="h-2 rounded-full" style={{ width: `${(l.revenue / lineMax) * 100}%`, background: crmVar(LINE_TONE[l.line] ?? "slate") }} /></div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader><CardTitle className="text-base">Produtos que mais faturaram</CardTitle></CardHeader>
          <CardContent>
            {d.products.length ? (
              <Table><TableHeader><TableRow><TableHead>Produto</TableHead><TableHead className="text-right">Pedidos</TableHead><TableHead className="text-right">Receita</TableHead><TableHead className="text-right">ROAS</TableHead></TableRow></TableHeader>
                <TableBody>{d.products.map((p) => (
                  <TableRow key={p.id}><TableCell><Link to="/$companySlug/produto/$productId" params={{ companySlug: "gotannus", productId: p.id }} className="hover:text-primary">{p.name}</Link></TableCell>
                    <TableCell className="text-right tabular-nums">{p.orders}</TableCell><TableCell className="text-right tabular-nums">{brl(p.revenue)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.roas == null ? <span className="text-muted-foreground">orgânico</span> : <span className="rounded-md px-1.5 py-0.5 text-xs font-semibold" style={tintStyle(p.roas >= 2 ? "green" : p.roas >= 1.6 ? "slate" : "amber")}>{p.roas.toFixed(2).replace(".", ",")}x</span>}</TableCell></TableRow>))}</TableBody></Table>
            ) : <Empty title="Sem vendas pagas no período" />}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle className="text-base">Últimos eventos</CardTitle></CardHeader>
          <CardContent>
            {d.feed.length ? <ul className="space-y-2 text-sm">{d.feed.map((e) => (
              <li key={e.id} className="flex items-start gap-3">{(() => { const m = eventMeta(e.type); const Icon = m.icon; return <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={tintStyle(m.tone)}><Icon className="h-4 w-4" /></span>; })()}<div className="min-w-0 flex-1"><div className="truncate">{e.name ?? "Contato"} · {e.title}</div><div className="text-xs text-muted-foreground">{e.source} · {ago(e.occurred_at)}</div></div>
                {e.amount ? <span className="tabular-nums text-xs">{brl(Number(e.amount))}</span> : null}</li>))}</ul>
              : <Empty title="Sem eventos">Os eventos aparecem quando chegam vendas pelos webhooks ou após sincronizar o histórico.</Empty>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
