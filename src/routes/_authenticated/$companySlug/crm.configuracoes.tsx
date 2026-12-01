import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BUSINESS_LINES, classifyProduct } from "@/lib/business/model";
import { getCrmSettings, runCrmSyncPage, saveCrmTemplate, setProductLine } from "@/lib/crm/crm.functions";
import { PageHeader, fmtDate } from "@/components/crm/CrmParts";

const settingsQuery = () => queryOptions({ queryKey: ["crm", "settings"], queryFn: () => getCrmSettings() });
export const Route = createFileRoute("/_authenticated/$companySlug/crm/configuracoes")({
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQuery()),
  head: () => ({ meta: [
    { title: "Configurações do CRM | Gotannus" },
    { name: "description", content: "Sincronização, linhas de negócio e mensagem de recuperação do CRM Gotannus." },
    { property: "og:title", content: "Configurações do CRM | Gotannus" },
    { property: "og:description", content: "Sincronização, linhas de negócio e mensagem de recuperação do CRM Gotannus." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  component: SettingsPage,
});
function SettingsPage() {
  const { data } = useSuspenseQuery(settingsQuery());
  const qc = useQueryClient();
  const sync = useServerFn(runCrmSyncPage), saveTpl = useServerFn(saveCrmTemplate), setLine = useServerFn(setProductLine);
  const [tpl, setTpl] = useState(data.template);
  const [progress, setProgress] = useState<{ read: number; created: number; updated: number; running: boolean } | null>(null);
  const runSync = async () => {
    const t = { read: 0, created: 0, updated: 0, running: true };
    setProgress({ ...t });
    try {
      for (let offset = 0; ; ) {
        const r = await sync({ data: { offset } });
        t.read += r.read; t.created += r.created; t.updated += r.updated; setProgress({ ...t });
        if (r.done) break;
        offset = r.next;
      }
      toast.success("Sincronização concluída");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha na sincronização"); }
    setProgress({ ...t, running: false });
    qc.invalidateQueries({ queryKey: ["crm"] });
  };
  const tplM = useMutation({ mutationFn: () => saveTpl({ data: { template: tpl } }), onSuccess: () => { toast.success("Modelo salvo"); qc.invalidateQueries({ queryKey: ["crm"] }); }, onError: (e) => toast.error(e instanceof Error ? e.message : "Erro") });
  const lineM = useMutation({ mutationFn: (v: { productId: string; line: (typeof BUSINESS_LINES)[number] }) => setLine({ data: v }), onSuccess: () => { toast.success("Linha atualizada"); qc.invalidateQueries({ queryKey: ["crm"] }); }, onError: (e) => toast.error(e instanceof Error ? e.message : "Erro") });
  return (
    <div className="space-y-6 p-6">
      <PageHeader title="Configurações do CRM" />
      <Card>
        <CardHeader><CardTitle className="text-base">Sincronizar histórico</CardTitle>
          <CardDescription>Lê todas as vendas da Celetus e da Hotmart desta empresa e cria contatos, eventos e recuperações. Pode rodar quantas vezes quiser: nada é duplicado. Novas vendas entram sozinhas pelo webhook. Última sincronização: {data.lastSync ? fmtDate(data.lastSync) : "nunca"}.</CardDescription></CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4">
          <Button onClick={runSync} disabled={progress?.running}><RefreshCw className={`h-4 w-4 ${progress?.running ? "animate-spin" : ""}`} />{progress?.running ? "Sincronizando…" : "Sincronizar agora"}</Button>
          {progress && <div className="text-sm tabular-nums">Lidos {progress.read.toLocaleString("pt-BR")} · Criados {progress.created.toLocaleString("pt-BR")} · Atualizados {progress.updated.toLocaleString("pt-BR")}</div>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Mensagem de recuperação</CardTitle><CardDescription>Variáveis: {"{nome}"}, {"{produto}"}, {"{valor}"}.</CardDescription></CardHeader>
        <CardContent className="space-y-2"><Textarea rows={3} value={tpl} onChange={(e) => setTpl(e.target.value)} /><Button size="sm" disabled={tplM.isPending || !tpl.trim()} onClick={() => tplM.mutate()}>Salvar modelo</Button></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Linha de negócio por produto</CardTitle><CardDescription>Define quando a pessoa chega em Raio X ou Mentorado e a receita por linha. Produtos sem linha recebem uma automática ao sincronizar.</CardDescription></CardHeader>
        <CardContent><Table>
          <TableHeader><TableRow><TableHead>Produto</TableHead><TableHead className="w-56">Linha</TableHead></TableRow></TableHeader>
          <TableBody>{data.products.map((p) => (
            <TableRow key={p.id}><TableCell>{p.display_name || p.name}{!p.is_active && <span className="ml-2 text-xs text-muted-foreground">inativo</span>}</TableCell>
              <TableCell><Select value={p.business_line ?? classifyProduct(p)} onValueChange={(v) => lineM.mutate({ productId: p.id, line: v as (typeof BUSINESS_LINES)[number] })}>
                <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                <SelectContent>{BUSINESS_LINES.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent></Select></TableCell></TableRow>))}</TableBody>
        </Table></CardContent>
      </Card>
    </div>
  );
}
