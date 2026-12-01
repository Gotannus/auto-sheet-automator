import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MessageCircle, Mail, Phone, Inbox } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { brl } from "@/lib/business/model";
import { ALL_STAGES, STAGE_LABEL, nextAction, type Stage } from "@/lib/crm/model";
import { getCrmContact, updateCrmContact } from "@/lib/crm/crm.functions";

export const fmtDate = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "short", year: "numeric" }) : "—";
export const ago = (v: string | null | undefined) => {
  if (!v) return "—";
  const d = Math.floor((Date.now() - Date.parse(v)) / 86400000);
  return d <= 0 ? "hoje" : d === 1 ? "há 1 dia" : `há ${d} dias`;
};
export const fmtPhone = (p: string | null) => {
  if (!p) return "—";
  const m = p.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${p}`;
};

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="text-xs text-muted-foreground">Gotannus / CRM</div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export type Period = { days?: number; start?: string; end?: string };
export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const custom = !!(value.start && value.end);
  const [s, setS] = useState(value.start ?? "");
  const [e, setE] = useState(value.end ?? "");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-md border bg-card p-0.5">
        {[7, 30, 90].map((d) => (
          <Button key={d} size="sm" variant={!custom && (value.days ?? 30) === d ? "secondary" : "ghost"} className="h-7" onClick={() => onChange({ days: d })}>
            {d} dias
          </Button>
        ))}
      </div>
      <Input type="date" className="h-8 w-36" value={s} onChange={(ev) => setS(ev.target.value)} aria-label="Início" />
      <Input type="date" className="h-8 w-36" value={e} onChange={(ev) => setE(ev.target.value)} aria-label="Fim" />
      <Button size="sm" variant={custom ? "secondary" : "outline"} disabled={!s || !e || s > e} onClick={() => onChange({ start: s, end: e })}>
        Aplicar intervalo
      </Button>
    </div>
  );
}

export function Kpi({ label, value, hint, icon, tone, children }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: "good" | "bad"; children?: ReactNode }) {
  return (
    <Card>
      <CardContent className="p-4 space-y-1">
        <div className="flex items-center justify-between text-xs text-muted-foreground">{label}{icon}</div>
        <div className={`text-2xl font-semibold tabular-nums ${tone === "good" ? "text-business-profit" : tone === "bad" ? "text-destructive" : ""}`}>{value}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
        {children}
      </CardContent>
    </Card>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-center">
      <Inbox className="h-6 w-6 text-muted-foreground" />
      <div className="font-medium">{title}</div>
      {children && <p className="max-w-md text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}

export function Initials({ name, lg }: { name: string | null; lg?: boolean }) {
  const n = name?.trim() || "?";
  const ini = n.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const hue = [...n].reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
  return (
    <div className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-primary-foreground ${lg ? "h-12 w-12 text-base" : "h-8 w-8 text-xs"}`} style={{ background: `var(--chart-${hue + 1})` }}>
      {ini}
    </div>
  );
}

export function StageBadge({ stage }: { stage: string }) {
  const v = stage === "mentorado" ? "default" : stage === "perdido" ? "destructive" : "secondary";
  return <Badge variant={v}>{STAGE_LABEL[stage as Stage] ?? stage}</Badge>;
}

export const waLink = (phone: string | null, text?: string) =>
  phone ? `https://wa.me/${phone}${text ? `?text=${encodeURIComponent(text)}` : ""}` : null;

export function ContactSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const fetchContact = useServerFn(getCrmContact);
  const update = useServerFn(updateCrmContact);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["crm-contact", id], queryFn: () => fetchContact({ data: { id: id! } }), enabled: !!id });
  const [notes, setNotes] = useState("");
  useEffect(() => setNotes(q.data?.contact.notes ?? ""), [q.data?.contact.notes]);
  const m = useMutation({
    mutationFn: (v: { stage?: string; notes?: string }) => update({ data: { id: id!, ...v } }),
    onSuccess: () => { toast.success("Contato atualizado"); qc.invalidateQueries({ queryKey: ["crm"] }); qc.invalidateQueries({ queryKey: ["crm-contact", id] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro ao salvar"),
  });
  const c = q.data?.contact;
  const ev = q.data?.events ?? [];
  const buys = ev.filter((e) => e.type === "compra" || e.type === "reembolso" || e.type === "pix_pendente");
  const wa = c ? waLink(c.phone) : null;
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {!c ? (
          <div className="p-6 text-sm text-muted-foreground">{q.isError ? "Não foi possível carregar o contato." : "Carregando…"}</div>
        ) : (
          <div className="space-y-4">
            <SheetHeader>
              <div className="flex items-center gap-3">
                <Initials name={c.name} lg />
                <div className="min-w-0">
                  <SheetTitle className="truncate">{c.name || c.email || "Sem nome"}</SheetTitle>
                  <SheetDescription className="flex items-center gap-2">
                    <StageBadge stage={c.stage} /> score {c.score} · {c.origin ?? "origem desconhecida"}
                  </SheetDescription>
                </div>
              </div>
            </SheetHeader>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" asChild disabled={!wa}>
                <a href={wa ?? undefined} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4" /> WhatsApp</a>
              </Button>
              <Select value={c.stage} onValueChange={(v) => m.mutate({ stage: v })}>
                <SelectTrigger className="h-9 w-44"><SelectValue placeholder="Mudar etapa" /></SelectTrigger>
                <SelectContent>{ALL_STAGES.map((s) => <SelectItem key={s} value={s}>Mudar para {STAGE_LABEL[s]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Tabs defaultValue="geral">
              <TabsList>
                <TabsTrigger value="geral">Visão geral</TabsTrigger>
                <TabsTrigger value="tempo">Linha do tempo</TabsTrigger>
                <TabsTrigger value="compras">Compras</TabsTrigger>
              </TabsList>
              <TabsContent value="geral" className="space-y-4">
                <Card className="border-primary/40 bg-primary/5">
                  <CardContent className="p-3 text-sm">
                    <div className="text-xs font-medium text-primary">Próxima ação sugerida</div>
                    {nextAction({ stage: c.stage, purchases: c.purchases, score: c.score, lastActivity: c.last_activity_at }, q.data!.recoveries.some((r) => r.status === "aberto"))}
                  </CardContent>
                </Card>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <Prop k="E-mail" v={<span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{c.email ?? "—"}</span>} />
                  <Prop k="Telefone" v={<span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{fmtPhone(c.phone)}</span>} />
                  <Prop k="LTV" v={brl(Number(c.ltv))} />
                  <Prop k="Compras" v={c.purchases} />
                  <Prop k="Primeiro contato" v={fmtDate(c.first_contact_at)} />
                  <Prop k="Última atividade" v={ago(c.last_activity_at)} />
                  <Prop k="Campanha de entrada" v={c.entry_campaign ?? "—"} />
                  <Prop k="Etiquetas" v={c.tags.length ? c.tags.join(", ") : "—"} />
                </dl>
                <div>
                  <div className="mb-2 text-sm font-medium">Atividade recente</div>
                  <Timeline events={ev.slice(0, 5)} />
                </div>
                <div className="space-y-2">
                  <div className="text-sm font-medium">Notas</div>
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} placeholder="Anotações sobre este contato" />
                  <Button size="sm" variant="outline" disabled={m.isPending || notes === (c.notes ?? "")} onClick={() => m.mutate({ notes })}>Salvar notas</Button>
                </div>
              </TabsContent>
              <TabsContent value="tempo"><Timeline events={ev} /></TabsContent>
              <TabsContent value="compras">
                {buys.length ? (
                  <div className="divide-y rounded-md border text-sm">
                    {buys.map((b) => (
                      <div key={b.id} className="flex items-center justify-between gap-2 p-2">
                        <div className="min-w-0"><div className="truncate">{b.title}</div><div className="text-xs text-muted-foreground">{fmtDate(b.occurred_at)} · {b.source}</div></div>
                        <div className={`tabular-nums ${b.type === "reembolso" ? "text-destructive" : b.type === "pix_pendente" ? "text-muted-foreground" : ""}`}>{brl(Number(b.amount ?? 0))}</div>
                      </div>
                    ))}
                  </div>
                ) : <Empty title="Nenhuma compra">As compras chegam automaticamente pelos webhooks da Celetus e da Hotmart.</Empty>}
              </TabsContent>
            </Tabs>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
function Prop({ k, v }: { k: string; v: ReactNode }) {
  return <div><dt className="text-xs text-muted-foreground">{k}</dt><dd className="truncate">{v}</dd></div>;
}
export function Timeline({ events }: { events: { id: string; title: string; detail: string | null; occurred_at: string; source: string; amount: number | null; type: string }[] }) {
  if (!events.length) return <p className="text-sm text-muted-foreground">Sem eventos ainda.</p>;
  return (
    <ol className="space-y-3 border-l pl-4">
      {events.map((e) => (
        <li key={e.id} className="relative text-sm">
          <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-primary" />
          <div>{e.title}{e.amount ? <span className="text-muted-foreground"> · {brl(Number(e.amount))}</span> : null}</div>
          <div className="text-xs text-muted-foreground">{e.source} · {fmtDate(e.occurred_at)}{e.detail ? ` · ${e.detail}` : ""}</div>
        </li>
      ))}
    </ol>
  );
}
