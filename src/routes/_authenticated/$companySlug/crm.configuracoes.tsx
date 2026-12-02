import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, Copy, KeyRound } from "lucide-react";
import { Input } from "@/components/ui/input";
import { regenerateMentoriaToken } from "@/lib/crm/crm2.functions";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { BUSINESS_LINES, classifyProduct } from "@/lib/business/model";
import { getCrmSettings, pruneCrmScope, runCrmSyncPage, saveCrmTemplate, setCrmProduct, setProductLine } from "@/lib/crm/crm.functions";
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
  const [progress, setProgress] = useState<{ read: number; total: number; created: number; updated: number; running: boolean } | null>(null);
  const regen = useServerFn(regenerateMentoriaToken);
  const tokenM = useMutation({ mutationFn: () => regen(), onSuccess: () => { toast.success("Novo token gerado. Atualize-o no Mentoria Tannus."); qc.invalidateQueries({ queryKey: ["crm"] }); }, onError: (e) => toast.error(e instanceof Error ? e.message : "Erro") });
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const endpoint = `${/id-preview|lovableproject/.test(origin) ? "https://auto-sheet-automator.lovable.app" : origin}/api/public/mentoria-sync`;
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast.success("Copiado"));
  const runSync = async () => {
    const t = { read: 0, total: 0, created: 0, updated: 0, running: true };
    setProgress({ ...t });
    try {
      for (let offset = 0; ; ) {
        const r = await sync({ data: { offset } });
        t.read += r.read; t.total = r.total; t.created += r.created; t.updated += r.updated; setProgress({ ...t });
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
  const setCrm = useServerFn(setCrmProduct), prune = useServerFn(pruneCrmScope);
  const crmM = useMutation({
    mutationFn: (v: { productId: string; include: boolean }) => setCrm({ data: v }),
    onSuccess: (r, v) => {
      if (v.include) toast.success("Produto no CRM. Clique em Sincronizar agora para trazer o histórico dele.");
      else toast.success(`Produto fora do CRM${r.removed ? `: ${r.removed.contacts} contatos e ${r.removed.events} registros saíram` : ""}.`);
      qc.invalidateQueries({ queryKey: ["crm"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  const pruneM = useMutation({
    mutationFn: () => prune(),
    onSuccess: (r) => { toast.success(`Limpo: ${r.contacts} contatos, ${r.events} registros e ${r.recoveries} recuperações saíram do CRM.`); qc.invalidateQueries({ queryKey: ["crm"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  const offCount = data.products.filter((p) => !p.crm).length;
  return (
    <div className="space-y-6 p-6">
      <PageHeader title="Configurações do CRM" />
      <Card>
        <CardHeader><CardTitle className="text-base">Sincronizar histórico</CardTitle>
          <CardDescription>Lê todas as vendas da Celetus e da Hotmart desta empresa e cria contatos, eventos e recuperações. Pode rodar quantas vezes quiser: nada é duplicado. Novas vendas entram sozinhas pelo webhook. Última sincronização: {data.lastSync ? fmtDate(data.lastSync) : "nunca"}.</CardDescription></CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4">
          <Button onClick={runSync} disabled={progress?.running}><RefreshCw className={`h-4 w-4 ${progress?.running ? "animate-spin" : ""}`} />{progress?.running ? "Sincronizando…" : "Sincronizar agora"}</Button>
          {progress && <div className="text-sm tabular-nums">Lidas {progress.read.toLocaleString("pt-BR")} de {progress.total ? progress.total.toLocaleString("pt-BR") : "…"} vendas · Criados {progress.created.toLocaleString("pt-BR")} · Atualizados {progress.updated.toLocaleString("pt-BR")}</div>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Conexão com o Mentoria Tannus</CardTitle>
          <CardDescription>O Mentoria Tannus envia aplicações, calls, mentorias, sessões e pagamentos a cada 10 minutos para este endereço, usando o token abaixo.</CardDescription></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="space-y-1"><div className="text-xs text-muted-foreground">Endereço (POST)</div>
            <div className="flex gap-2"><Input readOnly value={endpoint} className="font-mono text-xs" /><Button variant="outline" size="icon" aria-label="Copiar endereço" onClick={() => copy(endpoint)}><Copy className="h-4 w-4" /></Button></div></div>
          <div className="space-y-1"><div className="text-xs text-muted-foreground">Token (Authorization: Bearer …)</div>
            {data.mentoriaToken ? <div className="flex gap-2"><Input readOnly value={data.mentoriaToken} className="font-mono text-xs" /><Button variant="outline" size="icon" aria-label="Copiar token" onClick={() => copy(data.mentoriaToken!)}><Copy className="h-4 w-4" /></Button></div>
              : <p className="text-muted-foreground">Nenhum token ainda.</p>}
            <Button size="sm" variant={data.mentoriaToken ? "outline" : "default"} disabled={tokenM.isPending} onClick={() => { if (!data.mentoriaToken || confirm("Gerar um novo token? O token atual para de funcionar.")) tokenM.mutate(); }}><KeyRound className="h-4 w-4" />{data.mentoriaToken ? "Gerar novo token" : "Gerar token"}</Button></div>
          <div className="text-muted-foreground">Último recebimento: {data.mentoriaLastAt ? new Date(data.mentoriaLastAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "nunca"}
            {data.mentoriaLastCounts && <> · {data.mentoriaLastCounts["applications"] ?? 0} aplicações, {data.mentoriaLastCounts["bookings"] ?? 0} calls, {data.mentoriaLastCounts["mentorships"] ?? 0} mentorias, {data.mentoriaLastCounts["sessions"] ?? 0} sessões, {data.mentoriaLastCounts["payments"] ?? 0} pagamentos</>}</div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Mensagem de recuperação</CardTitle><CardDescription>Variáveis: {"{nome}"}, {"{produto}"}, {"{valor}"}.</CardDescription></CardHeader>
        <CardContent className="space-y-2"><Textarea rows={3} value={tpl} onChange={(e) => setTpl(e.target.value)} /><Button size="sm" disabled={tplM.isPending || !tpl.trim()} onClick={() => tplM.mutate()}>Salvar modelo</Button></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Produtos do CRM</CardTitle>
          <CardDescription>Só os produtos ligados em "No CRM" viram contato, pipeline, campanha e recuperação. Os livros, moldes e clubes da editora ficam de fora; as vendas deles continuam no Hub (Lucro do negócio). A linha define quando a pessoa chega em Raio X ou Mentorado.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <AlertDialog>
            <AlertDialogTrigger asChild><Button size="sm" variant="outline" disabled={pruneM.isPending || offCount === 0}>{pruneM.isPending ? "Limpando…" : "Tirar do CRM o que veio dos produtos desligados"}</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader><AlertDialogTitle>Limpar o CRM?</AlertDialogTitle>
                <AlertDialogDescription>Saem do CRM os registros de compra e as recuperações dos {offCount} produtos desligados, e os contatos que só tinham isso. As vendas continuam guardadas no Hub. Se ligar um produto de novo, "Sincronizar agora" traz o histórico de volta.</AlertDialogDescription></AlertDialogHeader>
              <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => pruneM.mutate()}>Limpar</AlertDialogAction></AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Table>
          <TableHeader><TableRow><TableHead>Produto</TableHead><TableHead className="w-24 text-center">No CRM</TableHead><TableHead className="w-56">Linha</TableHead></TableRow></TableHeader>
          <TableBody>{[...data.products].sort((a, b) => Number(b.crm) - Number(a.crm)).map((p) => (
            <TableRow key={p.id} className={p.crm ? "" : "text-muted-foreground"}><TableCell>{p.display_name || p.name}{!p.is_active && <span className="ml-2 text-xs text-muted-foreground">inativo</span>}</TableCell>
              <TableCell className="text-center"><Switch checked={p.crm} disabled={crmM.isPending} aria-label={`${p.display_name || p.name} no CRM`}
                onCheckedChange={(v) => { if (v || confirm("Tirar este produto do CRM? Os registros dele saem do CRM (as vendas continuam no Hub).")) crmM.mutate({ productId: p.id, include: v }); }} /></TableCell>
              <TableCell><Select value={p.business_line ?? classifyProduct(p)} onValueChange={(v) => lineM.mutate({ productId: p.id, line: v as (typeof BUSINESS_LINES)[number] })}>
                <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                <SelectContent>{BUSINESS_LINES.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent></Select></TableCell></TableRow>))}</TableBody>
        </Table></CardContent>
      </Card>
    </div>
  );
}
