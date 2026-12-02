import { useMemo, useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Flame, Info, MessagesSquare, TrendingDown, TrendingUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCrmGroups, importWhatsappExport, markMembersRemoved } from "@/lib/crm/crm2.functions";
import type { GroupHealth } from "@/lib/crm/model";
import { ContactSheet, Empty, PageHeader, fmtDate, fmtPhone, tintStyle, type CrmTone } from "@/components/crm/CrmParts";

const HEALTH_TONE: Record<GroupHealth, CrmTone> = { "Saudável": "green", "Atenção": "amber", "Parado": "red" };
const nf1 = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: n < 10 ? 1 : 0 });

const search = z.object({ group: z.string().uuid().optional(), days: z.enum(["30", "60", "90", "nunca"]).optional() });
type S = z.infer<typeof search>;
const gQuery = (s: S) => queryOptions({ queryKey: ["crm", "groups", s], queryFn: () => getCrmGroups({ data: s }) });
export const Route = createFileRoute("/_authenticated/$companySlug/crm/grupos")({
  validateSearch: (s): S => search.parse(s),
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(gQuery(deps.search)),
  head: () => ({ meta: [
    { title: "Grupos WhatsApp | CRM Gotannus" },
    { name: "description", content: "Saúde dos grupos de WhatsApp, membros ativos e limpeza sugerida." },
    { property: "og:title", content: "Grupos WhatsApp | CRM Gotannus" },
    { property: "og:description", content: "Saúde dos grupos de WhatsApp, membros ativos e limpeza sugerida." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  component: GroupsPage,
});
function GroupsPage() {
  const s = Route.useSearch(), navigate = Route.useNavigate();
  const { data: d } = useQuery({ ...gQuery(s), placeholderData: (p) => p });
  const qc = useQueryClient();
  const importFn = useServerFn(importWhatsappExport), removeFn = useServerFn(markMembersRemoved);
  const [file, setFile] = useState<File | null>(null);
  const [groupName, setGroupName] = useState(""), [link, setLink] = useState(""), [participants, setParticipants] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const imp = useMutation({
    mutationFn: () => { const fd = new FormData(); fd.append("file", file!); fd.append("groupName", groupName); fd.append("link", link); fd.append("participants", participants); return importFn({ data: fd }); },
    onSuccess: (r) => { toast.success(`${r.group}: ${r.messages} mensagens, ${r.members} membros, ${r.linked} ligados a contatos`); setFile(null); setParticipants(""); qc.invalidateQueries({ queryKey: ["crm"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao importar"),
  });
  const rm = useMutation({
    mutationFn: (ids: string[]) => removeFn({ data: { ids } }),
    onSuccess: (r) => { toast.success(`${r.count} marcados como removidos`); setPicked(new Set()); qc.invalidateQueries({ queryKey: ["crm"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro"),
  });
  const cleanup = d?.cleanup ?? [];
  const allPicked = cleanup.length > 0 && cleanup.every((m) => picked.has(m.id));
  const pickedRows = useMemo(() => cleanup.filter((m) => picked.has(m.id)), [cleanup, picked]);
  const copyList = () => navigator.clipboard.writeText(pickedRows.map((m) => (m.phone ? `+${m.phone}` : m.name)).join("\n")).then(() => toast.success("Lista copiada"));
  const current = d?.groups.find((g) => g.id === d.groupId);
  const maxTalkers = Math.max(1, ...(d?.groups ?? []).map((g) => g.talkers30));
  return (
    <div className="space-y-6 p-6">
      <PageHeader title="Grupos de WhatsApp" subtitle="Saúde pelo engajamento: quem fala e quanto se fala nos últimos 30 dias. Mais engajado primeiro." />
      <Alert><Info className="h-4 w-4" /><AlertDescription>Por enquanto os dados vêm da conversa exportada do WhatsApp (Mais opções → Exportar conversa → Sem mídia). O WhatsApp em tempo real virá depois, com um provedor conectado.</AlertDescription></Alert>
      <Card>
        <CardHeader><CardTitle className="text-base">Importar conversa</CardTitle><CardDescription>Envie o .txt ou o .zip exportado. Reimportar a mesma conversa não duplica nada.</CardDescription></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <Input type="file" accept=".txt,.zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <Input placeholder="Nome do grupo (opcional: vem do nome do arquivo)" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
            <Input placeholder="Link de convite (opcional)" value={link} onChange={(e) => setLink(e.target.value)} />
            <Button disabled={!file || imp.isPending} onClick={() => imp.mutate()}><Upload className="h-4 w-4" />{imp.isPending ? "Importando…" : "Importar"}</Button>
          </div>
          <Textarea rows={6} placeholder="Opcional: cole a lista atual de participantes, um nome ou número por linha" value={participants} onChange={(e) => setParticipants(e.target.value)} />
        </CardContent>
      </Card>
      {!d || d.groups.length === 0 ? <Empty title="Nenhum grupo importado">Importe a primeira conversa acima.</Empty> : (<>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {d.groups.map((g) => (
            <Card key={g.id} className={`cursor-pointer ${g.id === d.groupId ? "ring-2 ring-primary" : ""}`} onClick={() => { setPicked(new Set()); navigate({ search: { ...s, group: g.id } }); }}>
              <CardHeader className="flex-row items-center gap-3 space-y-0">
                <div className="flex h-9 w-9 items-center justify-center rounded-md" style={tintStyle(HEALTH_TONE[g.status])}><MessagesSquare className="h-4 w-4" /></div>
                <div className="min-w-0 flex-1">
                  <CardTitle className="truncate text-sm">{g.name}</CardTitle>
                  <CardDescription className="flex items-center gap-1.5 text-xs">
                    {g.members.toLocaleString("pt-BR")} membros
                    {g.id === d.topId && <span className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-medium" style={tintStyle("violet")}><Flame className="h-3 w-3" />Mais engajado</span>}
                  </CardDescription>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium" style={tintStyle(HEALTH_TONE[g.status])}><span className="h-1.5 w-1.5 rounded-full bg-current" />{g.status}</span>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Pessoas que falaram (30 dias)</span><b className="tabular-nums">{g.talkers30.toLocaleString("pt-BR")} <span className="font-normal text-muted-foreground">· {nf1(g.activePct * 100)}% do grupo</span></b></div>
                <div className="h-1.5 rounded bg-muted" title="Comparado ao grupo mais engajado"><div className="h-1.5 rounded bg-primary" style={{ width: `${Math.round((g.talkers30 / maxTalkers) * 100)}%` }} /></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Mensagens por dia</span>
                  <b className="inline-flex items-center gap-1.5 tabular-nums">{nf1(g.perDay)}
                    {g.trend !== null && <span className="inline-flex items-center gap-0.5 text-xs font-medium" style={{ color: `var(--crm-${g.trend >= 0 ? "green" : "red"})` }}>{g.trend >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}{g.trend >= 0 ? "+" : ""}{Math.round(g.trend * 100)}%</span>}
                  </b></div>
                <div className="text-xs text-muted-foreground">30 dias até a importação de {fmtDate(g.last_import_at)}{g.trend !== null && " · comparado aos 30 dias anteriores"}</div>
              </CardContent>
            </Card>))}
        </div>
        <Card>
          <CardHeader className="flex-row flex-wrap items-end justify-between gap-2 space-y-0">
            <div><CardTitle className="text-base">Limpeza sugerida · {current?.name}</CardTitle><CardDescription>Sem mensagem no período e sem compra. Quem já comprou nunca entra. A remoção em si é feita no WhatsApp.</CardDescription></div>
            <Select value={d.days} onValueChange={(v) => { setPicked(new Set()); navigate({ search: { ...s, days: v as S["days"] } }); }}>
              <SelectTrigger className="h-9 w-48"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="30">Sem mensagem há 30 dias</SelectItem><SelectItem value="60">Sem mensagem há 60 dias</SelectItem><SelectItem value="90">Sem mensagem há 90 dias</SelectItem><SelectItem value="nunca">Nunca mandou mensagem</SelectItem></SelectContent>
            </Select>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted/50 p-2 text-sm">
              <Checkbox checked={allPicked} onCheckedChange={(v) => setPicked(v ? new Set(cleanup.map((m) => m.id)) : new Set())} aria-label="Selecionar todos" />
              <b>{picked.size} selecionados</b><span className="text-muted-foreground">de {d.cleanupTotal}</span>
              <span className="flex-1" />
              <Button size="sm" variant="outline" disabled={!picked.size} onClick={copyList}>Copiar lista</Button>
              <Button size="sm" disabled={!picked.size || rm.isPending} onClick={() => rm.mutate([...picked])}>Marcar como removidos</Button>
            </div>
            {cleanup.length === 0 ? <p className="text-sm text-muted-foreground">Ninguém para limpar com esse filtro.</p> : (
              <Table><TableHeader><TableRow><TableHead className="w-10" /><TableHead>Membro</TableHead><TableHead>Entrou</TableHead><TableHead>Última mensagem</TableHead><TableHead className="text-right">Mensagens</TableHead></TableRow></TableHeader>
                <TableBody>{cleanup.slice(0, 500).map((m) => (
                  <TableRow key={m.id}>
                    <TableCell><Checkbox checked={picked.has(m.id)} onCheckedChange={(v) => setPicked((p) => { const n = new Set(p); if (v) n.add(m.id); else n.delete(m.id); return n; })} aria-label="Selecionar" /></TableCell>
                    <TableCell>{m.contactId ? <button className="hover:text-primary" onClick={() => setOpen(m.contactId)}>{m.name}</button> : m.name}{m.phone && m.name !== fmtPhone(m.phone) && <span className="ml-2 text-xs text-muted-foreground">{fmtPhone(m.phone)}</span>}</TableCell>
                    <TableCell>{fmtDate(m.joined_at)}</TableCell>
                    <TableCell>{m.last_message_at ? fmtDate(m.last_message_at) : "nunca"}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.messages}</TableCell>
                  </TableRow>))}</TableBody></Table>)}
            {cleanup.length > 500 && <p className="text-xs text-muted-foreground">Mostrando 500 de {cleanup.length}. "Selecionar todos" inclui todos.</p>}
          </CardContent>
        </Card>
      </>)}
      <ContactSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
