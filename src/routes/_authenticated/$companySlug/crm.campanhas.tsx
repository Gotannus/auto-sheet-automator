import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { brl } from "@/lib/business/model";
import { crmPeriodSchema, getCrmCampaigns, type CrmPeriod } from "@/lib/crm/crm.functions";
import { Empty, PageHeader, PeriodPicker } from "@/components/crm/CrmParts";

const campQuery = (s: CrmPeriod) => queryOptions({ queryKey: ["crm", "campaigns", s], queryFn: () => getCrmCampaigns({ data: s }) });
export const Route = createFileRoute("/_authenticated/$companySlug/crm/campanhas")({
  validateSearch: (s): CrmPeriod => crmPeriodSchema.parse(s),
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(campQuery(deps.search)),
  head: () => ({ meta: [
    { title: "Campanhas do CRM | Gotannus" },
    { name: "description", content: "Resultado por produto, campanha e anúncio no funil Gotannus." },
    { property: "og:title", content: "Campanhas do CRM | Gotannus" },
    { property: "og:description", content: "Resultado por produto, campanha e anúncio no funil Gotannus." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  component: CampaignsPage,
});
const REC: Record<string, "default" | "secondary" | "destructive" | "outline"> = { Escalar: "default", Manter: "secondary", Revisar: "destructive", "Orgânico": "outline" };
function CampaignsPage() {
  const s = Route.useSearch(), navigate = Route.useNavigate();
  const { data: d } = useSuspenseQuery(campQuery(s));
  const Group = ({ rows, label }: { rows: typeof d.byCampaign; label: string }) => rows.length === 0 ? <Empty title="Sem vendas pagas no período" /> : (
    <div className="rounded-lg border bg-card"><Table>
      <TableHeader><TableRow><TableHead>{label}</TableHead><TableHead className="text-right">Investido</TableHead><TableHead className="text-right">Pedidos</TableHead><TableHead className="text-right">Receita</TableHead><TableHead className="text-right">Compradores</TableHead><TableHead className="text-right">Chegaram a Raio X</TableHead><TableHead className="text-right">Mentoria</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map((r) => (
        <TableRow key={r.id}><TableCell className="max-w-xs truncate font-mono text-xs">{r.id}</TableCell>
          <TableCell className="text-right"><Badge variant="outline">conecte o Meta Ads</Badge></TableCell>
          <TableCell className="text-right tabular-nums">{r.orders}</TableCell><TableCell className="text-right tabular-nums">{brl(r.revenue)}</TableCell>
          <TableCell className="text-right tabular-nums">{r.buyers}</TableCell><TableCell className="text-right tabular-nums">{r.raioX}</TableCell><TableCell className="text-right tabular-nums">{r.mentoria}</TableCell></TableRow>))}</TableBody>
    </Table></div>
  );
  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Campanhas" subtitle="Recomendação: ROAS ≥ 2 Escalar · ≥ 1,6 Manter · < 1,6 Revisar · sem investimento Orgânico">
        <PeriodPicker value={s} onChange={(p) => navigate({ search: p })} />
      </PageHeader>
      <Tabs defaultValue="produto">
        <TabsList><TabsTrigger value="produto">Por produto</TabsTrigger><TabsTrigger value="campanha">Por campanha</TabsTrigger><TabsTrigger value="anuncio">Por anúncio</TabsTrigger></TabsList>
        <TabsContent value="produto">
          {d.byProduct.length === 0 ? <Empty title="Sem vendas nem investimento no período" /> : (
            <div className="rounded-lg border bg-card"><Table>
              <TableHeader><TableRow><TableHead>Produto</TableHead><TableHead className="text-right">Investido</TableHead><TableHead className="text-right">Pedidos</TableHead><TableHead className="text-right">Receita</TableHead><TableHead className="text-right">CPA</TableHead><TableHead className="text-right">ROAS</TableHead><TableHead>Recomendação</TableHead></TableRow></TableHeader>
              <TableBody>{d.byProduct.map((p) => (
                <TableRow key={p.id}><TableCell>{p.name}</TableCell><TableCell className="text-right tabular-nums">{brl(p.invest)}</TableCell><TableCell className="text-right tabular-nums">{p.orders}</TableCell>
                  <TableCell className="text-right tabular-nums">{brl(p.revenue)}</TableCell><TableCell className="text-right tabular-nums">{p.cpa == null ? "—" : brl(p.cpa)}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.roas == null ? "—" : p.roas.toFixed(2).replace(".", ",")}</TableCell><TableCell><Badge variant={REC[p.recommendation]}>{p.recommendation}</Badge></TableCell></TableRow>))}</TableBody>
            </Table></div>
          )}
        </TabsContent>
        <TabsContent value="campanha"><Group rows={d.byCampaign} label="Campanha (campaign_id)" /></TabsContent>
        <TabsContent value="anuncio"><Group rows={d.byAd} label="Anúncio (ad_id)" /></TabsContent>
      </Tabs>
    </div>
  );
}
