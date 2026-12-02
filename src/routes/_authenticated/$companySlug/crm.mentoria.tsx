import { useState } from "react";
import { createFileRoute, notFound, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { AlertTriangle, MessageCircle, Video, GraduationCap, Users, Wallet, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { brl } from "@/lib/business/model";
import { crmPeriodSchema, type CrmPeriod } from "@/lib/crm/crm.functions";
import { getCrmMentoria } from "@/lib/crm/crm2.functions";
import { whatsappLink } from "@/lib/crm/intake";
import { ContactSheet, Empty, Kpi, PageHeader, PeriodPicker, fmtDate, waLink } from "@/components/crm/CrmParts";

const mQuery = (s: CrmPeriod) => queryOptions({ queryKey: ["crm", "mentoria", s], queryFn: () => getCrmMentoria({ data: s }) });
export const Route = createFileRoute("/_authenticated/$companySlug/crm/mentoria")({
  validateSearch: (s): CrmPeriod => crmPeriodSchema.parse(s),
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(mQuery(deps.search)),
  head: () => ({ meta: [
    { title: "Mentoria | CRM Gotannus" },
    { name: "description", content: "Aplicações, Raio X, sessões e mentorados do Mentoria Tannus." },
    { property: "og:title", content: "Mentoria | CRM Gotannus" },
    { property: "og:description", content: "Aplicações, Raio X, sessões e mentorados do Mentoria Tannus." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  component: MentoriaPage,
});
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
function MentoriaPage() {
  const s = Route.useSearch(), navigate = Route.useNavigate();
  const { data: d } = useSuspenseQuery(mQuery(s));
  const [open, setOpen] = useState<string | null>(null);
  const header = (
    <PageHeader title="Mentoria" subtitle="Aplicações, Raio X, propostas e mentorados, com a origem de cada um no funil.">
      <PeriodPicker value={s} onChange={(p) => navigate({ search: p })} />
    </PageHeader>
  );
  if (!d.connected && !d.hasData) return (
    <div className="space-y-6 p-6">{header}
      <Empty title="Mentoria Tannus ainda não conectado">Abra <Link to="/$companySlug/crm/configuracoes" params={{ companySlug: "gotannus" }} className="text-primary underline">Configurações do CRM</Link>, gere o token e cole o endereço e o token no Mentoria Tannus. Os dados passam a chegar a cada 10 minutos.</Empty>
    </div>
  );
  const sumOutside = (line: string) => d.outside.filter((o) => o.line === line);
  return (
    <div className="space-y-6 p-6">{header}
      {d.outside.length > 0 && (
        <Alert className="border-destructive/40"><AlertTriangle className="h-4 w-4" /><AlertTitle>Vendas fora do Mentoria Tannus</AlertTitle>
          <AlertDescription>
            No período entraram pela Celetus/Hotmart {sumOutside("Mentorias").length} pedidos de Mentorias ({brl(sumOutside("Mentorias").reduce((a, o) => a + o.value, 0))}) e {sumOutside("Raio X").length} de Raio X ({brl(sumOutside("Raio X").reduce((a, o) => a + o.value, 0))}) de compradores sem mentoria cadastrada no Mentoria Tannus.
            <details className="mt-2"><summary className="cursor-pointer text-sm">Ver lista</summary>
              <ul className="mt-2 space-y-1 text-sm">{d.outside.slice(0, 100).map((o, i) => <li key={i}>{fmtDate(o.date)} · {o.name ?? o.email ?? "—"} · {o.product} · {brl(o.value)}</li>)}</ul></details>
          </AlertDescription></Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Aplicações em aberto" icon={<GraduationCap />} color="violet" value={d.openCount} hint={d.oldest ? `mais antiga: ${fmtDate(d.oldest)}` : "status novo ou em análise"} />
        <Kpi label="Mentorias ativas" icon={<Users />} color="teal" value={d.activeCount} hint={`carteira de ${brl(d.portfolio)}`} />
        <Kpi label="Ticket médio" icon={<Wallet />} color="green" value={brl(d.avgTicket)} hint="mentorias ativas" />
        <Kpi label="Raio X vendidos no período" icon={<Zap />} color="amber" value={d.raioX.count} hint={`${brl(d.raioX.value)} · porta de entrada`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader><CardTitle className="text-base">Fila de aplicações</CardTitle><CardDescription>Ordenada pela chance: score do contato, orçamento declarado, compras e quão recente é a aplicação.</CardDescription></CardHeader>
          <CardContent>{d.queue.length === 0 ? <Empty title="Nenhuma aplicação em aberto" /> : (
            <Table><TableHeader><TableRow><TableHead>Pessoa</TableHead><TableHead>Orçamento declarado</TableHead><TableHead>Origem</TableHead><TableHead>Espera</TableHead><TableHead>Chance</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>{d.queue.map((a) => {
                const wa = waLink(a.phone, `Oi ${a.name.split(" ")[0]}! Vi sua aplicação para a mentoria. Podemos conversar?`);
                return (
                  <TableRow key={a.id} className={a.contactId ? "cursor-pointer" : ""} onClick={() => a.contactId && setOpen(a.contactId)}>
                    <TableCell className="font-medium">{a.name}</TableCell>
                    <TableCell>{a.investment ?? "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{a.origin ?? "—"}{a.purchases ? ` · ${a.purchases} compra${a.purchases > 1 ? "s" : ""}` : ""}</TableCell>
                    <TableCell>{a.waitDays == null ? "—" : <Badge variant={a.waitDays > 2 ? "destructive" : "secondary"}>{a.waitDays === 0 ? "hoje" : `${a.waitDays} dias`}</Badge>}</TableCell>
                    <TableCell><div className="flex items-center gap-2"><div className="h-1.5 w-16 rounded bg-muted"><div className={`h-1.5 rounded ${a.chance >= 80 ? "bg-business-profit" : "bg-muted-foreground"}`} style={{ width: `${a.chance}%` }} /></div><span className="tabular-nums text-xs">{a.chance}</span></div></TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>{wa ? <Button size="sm" variant="outline" asChild><a href={wa} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4" />WhatsApp</a></Button> : <span className="text-xs text-muted-foreground">sem telefone</span>}</TableCell>
                  </TableRow>);
              })}</TableBody></Table>)}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Próximas sessões e calls</CardTitle><CardDescription>Do Mentoria Tannus</CardDescription></CardHeader>
          <CardContent>{d.upcoming.length === 0 ? <p className="text-sm text-muted-foreground">Nada agendado.</p> : (
            <ul className="space-y-3 text-sm">{d.upcoming.map((u) => (
              <li key={u.id} className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <button className="min-w-0 text-left" onClick={() => u.contactId && setOpen(u.contactId)}>
                    <div className="text-xs text-muted-foreground">{when(u.at)}</div>
                    <div className="truncate font-medium">{u.name ?? "—"}</div>
                    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      <span>{u.title}</span>
                      {u.paid === true && <Badge className="bg-emerald-600 px-1.5 py-0 text-[10px] text-white hover:bg-emerald-600">pago</Badge>}
                      {u.paid === false && <Badge variant="outline" className="border-amber-500 px-1.5 py-0 text-[10px] text-amber-700">não achei o pagamento</Badge>}
                    </div>
                  </button>
                  <div className="flex shrink-0">
                    {u.url && <Button size="icon" variant="ghost" asChild aria-label="Mandar link no WhatsApp" title="Mandar link no WhatsApp"><a href={whatsappLink({ phone: u.phone, name: u.name, startISO: u.at, url: u.url, kind: u.kind })} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4 text-emerald-600" /></a></Button>}
                    {u.url && <Button size="icon" variant="ghost" asChild aria-label="Abrir reunião"><a href={u.url} target="_blank" rel="noreferrer"><Video className="h-4 w-4" /></a></Button>}
                  </div>
                </div>
                {u.problem && <p className="line-clamp-3 whitespace-pre-line text-xs text-muted-foreground">{u.problem}</p>}
                {(u.salesPage || u.origin) && <div className="flex flex-wrap items-center gap-x-3 text-xs">
                  {u.salesPage && <a href={u.salesPage} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">Página de vendas</a>}
                  {u.origin && <span className="text-muted-foreground">Veio de: {u.origin}</span>}
                </div>}
              </li>))}</ul>)}</CardContent>
        </Card>
      </div>
      <ContactSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
