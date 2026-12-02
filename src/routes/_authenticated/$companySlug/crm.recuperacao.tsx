import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { MessageCircle, Info, Clock, XCircle, CheckCircle2, Percent } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { brl } from "@/lib/business/model";
import { fillTemplate } from "@/lib/crm/model";
import { crmPeriodSchema, getCrmRecovery, type CrmPeriod } from "@/lib/crm/crm.functions";
import { ContactSheet, Empty, Kpi, PageHeader, PeriodPicker, ago, fmtPhone, waLink } from "@/components/crm/CrmParts";

const recQuery = (s: CrmPeriod) => queryOptions({ queryKey: ["crm", "recovery", s], queryFn: () => getCrmRecovery({ data: s }) });
export const Route = createFileRoute("/_authenticated/$companySlug/crm/recuperacao")({
  validateSearch: (s): CrmPeriod => crmPeriodSchema.parse(s),
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(recQuery(deps.search)),
  head: () => ({ meta: [
    { title: "Recuperação do CRM | Gotannus" },
    { name: "description", content: "Pix e boletos pendentes para recuperar pelo WhatsApp." },
    { property: "og:title", content: "Recuperação do CRM | Gotannus" },
    { property: "og:description", content: "Pix e boletos pendentes para recuperar pelo WhatsApp." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  component: RecoveryPage,
});
function RecoveryPage() {
  const s = Route.useSearch(), navigate = Route.useNavigate();
  const { data: d } = useSuspenseQuery(recQuery(s));
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-6 p-6">
      <PageHeader title="Recuperação" subtitle="Pedidos Pendentes (Pix/boleto) viram recuperados quando a mesma pessoa paga o mesmo produto; após 7 dias, perdidos.">
        <PeriodPicker value={s} onChange={(p) => navigate({ search: p })} />
      </PageHeader>
      <Alert><Info className="h-4 w-4" /><AlertDescription>O envio automático por WhatsApp entra depois, quando o provedor de WhatsApp for conectado. Por enquanto, use "Chamar no WhatsApp" para abrir a conversa com a mensagem pronta.</AlertDescription></Alert>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Pendente no período" icon={<Clock />} color="amber" value={brl(d.pending.value)} hint={`${d.pending.count} pedidos`} />
        <Kpi label="Não pago em 6 meses" icon={<XCircle />} color="red" value={brl(d.unpaid6m.value)} hint={`${d.unpaid6m.count} pedidos perdidos`} tone="bad" />
        <Kpi label="Recuperado" icon={<CheckCircle2 />} color="green" value={brl(d.recovered.value)} hint={`${d.recovered.count} pedidos no período`} tone="good" />
        <Kpi label="Taxa de recuperação" icon={<Percent />} color="blue" value={d.rate == null ? "—" : `${(d.rate * 100).toFixed(0)}%`} hint="recuperados ÷ (recuperados + perdidos)" />
      </div>
      {d.open.length === 0 ? <Empty title="Nenhuma recuperação em aberto">Pedidos com status Pendente chegam pelos webhooks da Celetus e da Hotmart e aparecem aqui por 7 dias.</Empty> : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Contato</TableHead><TableHead>Telefone</TableHead><TableHead>Produto</TableHead><TableHead className="text-right">Valor do pedido</TableHead><TableHead className="text-right">Sua comissão</TableHead><TableHead>Pendente desde</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{d.open.map((r) => {
              const msg = fillTemplate(d.template, { nome: r.contact?.name?.split(" ")[0] ?? "", produto: r.product_name ?? "seu pedido", valor: brl(Number(r.customer_amount ?? r.amount)) });
              const wa = waLink(r.contact?.phone ?? null, msg);
              return (
                <TableRow key={r.id}>
                  <TableCell><button className="hover:text-primary" onClick={() => r.contact && setOpen(r.contact.id)}>{r.contact?.name ?? r.contact?.email ?? "—"}</button></TableCell>
                  <TableCell>{fmtPhone(r.contact?.phone ?? null)}</TableCell>
                  <TableCell>{r.product_name}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.customer_amount == null ? "—" : brl(Number(r.customer_amount))}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{brl(Number(r.amount))}</TableCell>
                  <TableCell>{ago(r.pending_at)}</TableCell>
                  <TableCell className="text-right">{wa ? <Button size="sm" asChild><a href={wa} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4" />Chamar no WhatsApp</a></Button> : <span className="text-xs text-muted-foreground">sem telefone</span>}</TableCell>
                </TableRow>);
            })}</TableBody>
          </Table>
        </div>
      )}
      <ContactSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
