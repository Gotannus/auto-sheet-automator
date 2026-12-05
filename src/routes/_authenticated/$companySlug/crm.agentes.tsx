import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Sparkles, TrendingUp, MessagesSquare, Megaphone, Wallet, Play } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { generateAgentReport, getCrmAgents, type AgentId } from "@/lib/crm/crm2.functions";
import { Empty, PageHeader, crmVar } from "@/components/crm/CrmParts";

const aQuery = () => queryOptions({ queryKey: ["crm", "agents"], queryFn: () => getCrmAgents() });
export const Route = createFileRoute("/_authenticated/$companySlug/crm/agentes")({
  loader: ({ context }) => context.queryClient.ensureQueryData(aQuery()),
  head: () => ({ meta: [
    { title: "Agentes IA | CRM Gotannus" },
    { name: "description", content: "Relatórios dos agentes Gestor, Financeiro, Growth, Grupo e Marketing." },
    { property: "og:title", content: "Agentes IA | CRM Gotannus" },
    { property: "og:description", content: "Relatórios dos agentes Gestor, Financeiro, Growth, Grupo e Marketing." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  component: AgentsPage,
});
const AGENTS = [
  { id: "gestor", name: "Agente Gestor", when: "Todos os dias, 07:00", icon: Sparkles, tone: "brand" },
  { id: "financeiro", name: "Agente Financeiro", when: "Todos os dias, 07:30", icon: Wallet, tone: "green" },
  { id: "growth", name: "Agente Growth", when: "Segundas, 08:00", icon: TrendingUp, tone: "violet" },
  { id: "grupo", name: "Especialista em grupo", when: "Todos os dias, 22:00", icon: MessagesSquare, tone: "teal" },
  { id: "marketing", name: "Marketing e monetização", when: "Quartas, 09:00", icon: Megaphone, tone: "orange" },
] as const;
const dt = (v: string) => new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
function AgentsPage() {
  const { data } = useSuspenseQuery(aQuery());
  const [sel, setSel] = useState<string | null>(data.reports[0]?.id ?? null);
  const report = data.reports.find((r) => r.id === sel);
  const qc = useQueryClient();
  const gen = useServerFn(generateAgentReport);
  const genM = useMutation({
    mutationFn: (agent: AgentId) => gen({ data: { agent } }),
    onSuccess: async (r) => { await qc.invalidateQueries({ queryKey: ["crm", "agents"] }); setSel(r.id); toast.success("Relatório pronto"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não consegui gerar o relatório"),
  });
  return (
    <div className="space-y-6 p-6">
      <PageHeader title="Agentes de IA" subtitle="Cada agente lê os dados do Hub, escreve um relatório e diz o que fazer. Rodam sozinhos a partir do horário de cada um (Brasília); o botão gera na hora." />
      {data.reports.length === 0 && <Empty title="Nenhum relatório ainda">Os relatórios aparecem aqui assim que passar o horário de cada agente. Para ver agora, clique em "Gerar agora" no agente.</Empty>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {AGENTS.map((a) => {
          const last = data.reports.find((r) => r.agent === a.id);
          const Icon = a.icon;
          return (
            <Card key={a.id} className={last ? "cursor-pointer hover:border-primary/50" : ""} onClick={() => last && setSel(last.id)}>
              <CardHeader className="flex-row items-center gap-3 space-y-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: crmVar(a.tone), color: "var(--card)" }}><Icon className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1"><CardTitle className="text-sm">{a.name}</CardTitle><CardDescription className="text-xs">{a.when}</CardDescription></div>
                <Badge variant={last ? "default" : "outline"}>{last ? dt(last.created_at) : "aguardando"}</Badge>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {last ? (<div><div className="font-medium">{last.title}</div><ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{last.summary.slice(0, 3).map((x, i) => <li key={i}>{x}</li>)}</ul></div>) : <p className="text-muted-foreground">Sem relatório ainda.</p>}
                <Button size="sm" variant="outline" disabled={genM.isPending} onClick={(e) => { e.stopPropagation(); genM.mutate(a.id); }}>
                  <Play className="h-4 w-4" />{genM.isPending && genM.variables === a.id ? "Gerando…" : "Gerar agora"}
                </Button>
              </CardContent>
            </Card>);
        })}
      </div>
      {report && (
        <Card>
          <CardHeader><CardTitle className="text-base">{report.title}</CardTitle><CardDescription>{AGENTS.find((a) => a.id === report.agent)?.name} · {dt(report.created_at)}{report.period_start ? ` · ${report.period_start} a ${report.period_end}` : ""}</CardDescription></CardHeader>
          <CardContent><div className="whitespace-pre-wrap text-sm leading-relaxed">{report.body_markdown || report.summary.join("\n")}</div></CardContent>
        </Card>
      )}
    </div>
  );
}
