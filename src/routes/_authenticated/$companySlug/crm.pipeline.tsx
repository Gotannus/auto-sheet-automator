import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { brl } from "@/lib/business/model";
import { ALL_STAGES } from "@/lib/crm/model";
import { listCrmContacts, updateCrmContact } from "@/lib/crm/crm.functions";
import { ContactSheet, Empty, Initials, PageHeader, STAGE_TONE, StageBadge, ago, crmVar } from "@/components/crm/CrmParts";

const MANUAL = ["proposta", "perdido"];
const pipeQuery = (q: string, origin: string) => queryOptions({ queryKey: ["crm", "pipeline", q, origin], queryFn: () => listCrmContacts({ data: { q: q || undefined, origin: origin || undefined, sort: "score", limit: 1000, pipeline: true } }) });
export const Route = createFileRoute("/_authenticated/$companySlug/crm/pipeline")({
  head: () => ({ meta: [
    { title: "Pipeline do CRM | Gotannus" },
    { name: "description", content: "Quadro kanban dos contatos por etapa do funil Gotannus." },
    { property: "og:title", content: "Pipeline do CRM | Gotannus" },
    { property: "og:description", content: "Quadro kanban dos contatos por etapa do funil Gotannus." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  loader: ({ context }) => context.queryClient.ensureQueryData(pipeQuery("", "")),
  component: PipelinePage,
});
function PipelinePage() {
  const [q, setQ] = useState(""), [origin, setOrigin] = useState("");
  const [open, setOpen] = useState<string | null>(null), [over, setOver] = useState<string | null>(null);
  const { data } = useQuery({ ...pipeQuery(q, origin), placeholderData: (p) => p });
  const update = useServerFn(updateCrmContact);
  const qc = useQueryClient();
  const move = useMutation({
    mutationFn: (v: { id: string; stage: string }) => update({ data: v }),
    onSuccess: () => { toast.success("Etapa alterada"); qc.invalidateQueries({ queryKey: ["crm"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  const rows = data?.rows ?? [];
  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Pipeline" subtitle={`Arraste para Proposta ou Perdido para mudar a etapa manualmente. As demais etapas são automáticas.${data?.hiddenFormerMentees ? ` ${data.hiddenFormerMentees} ex-mentorados (sem mentoria ativa nem call nos últimos 30 dias) ficam só em Contatos.` : ""}`}>
        <Input placeholder="Buscar nome, e-mail ou telefone" className="h-9 w-64" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select value={origin || "all"} onValueChange={(v) => setOrigin(v === "all" ? "" : v)}>
          <SelectTrigger className="h-9 w-44"><SelectValue placeholder="Origem" /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todas as origens</SelectItem>{(data?.origins ?? []).map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
        </Select>
      </PageHeader>
      {data && data.total === 0 && !q && !origin ? <Empty title="Nenhum contato no CRM">Os contatos vêm das vendas da Celetus e da Hotmart. Use "Sincronizar agora" em Configurações do CRM.</Empty> : (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {ALL_STAGES.map((st) => {
            const col = rows.filter((r) => r.stage === st);
            const droppable = MANUAL.includes(st);
            return (
              <div key={st} className={`w-64 shrink-0 rounded-xl border ${over === st ? "ring-2 ring-primary" : ""}`}
                style={{ background: `color-mix(in oklab, ${crmVar(STAGE_TONE[st])} 6%, var(--card))` }}
                onDragOver={(e) => { if (droppable) { e.preventDefault(); setOver(st); } }} onDragLeave={() => setOver(null)}
                onDrop={(e) => { setOver(null); const id = e.dataTransfer.getData("text/plain"); const c = rows.find((r) => r.id === id); if (id && c && c.stage !== st) move.mutate({ id, stage: st }); }}>
                <div className="border-b p-3">
                  <div className="flex items-center justify-between text-sm font-medium"><StageBadge stage={st} /><span className="text-xs font-semibold tabular-nums text-muted-foreground">{col.length}</span></div>
                  <div className="text-xs text-muted-foreground">LTV {brl(col.reduce((s, r) => s + Number(r.ltv), 0))}{droppable ? " · manual" : ""}</div>
                </div>
                <div className="max-h-[70vh] space-y-2 overflow-y-auto p-2">
                  {col.slice(0, 150).map((c) => (
                    <button key={c.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)} onClick={() => setOpen(c.id)}
                      className="w-full rounded-lg border bg-card p-2.5 text-left text-sm shadow-sm hover:border-primary/50">
                      <div className="flex items-center gap-2"><Initials name={c.name} /><div className="min-w-0"><div className="truncate font-medium">{c.name || c.email || "Sem nome"}</div><div className="truncate text-xs text-muted-foreground">{c.origin ?? "—"}</div></div></div>
                      {c.tags.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{c.tags.map((t) => <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>)}</div>}
                      <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{brl(Number(c.ltv))}</span><span>{ago(c.last_activity_at)}</span><span>score {c.score}</span></div>
                    </button>
                  ))}
                  {col.length > 150 && <div className="p-1 text-center text-xs text-muted-foreground">+{col.length - 150} — use a busca ou Contatos</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <ContactSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
