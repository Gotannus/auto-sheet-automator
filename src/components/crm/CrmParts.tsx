import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MessageCircle, Mail, Phone, Inbox, ShoppingCart, Wallet, Undo2, Clock, XCircle, UserPlus,
  MessagesSquare, GraduationCap, CalendarClock, ArrowRightLeft, StickyNote, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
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

export type CrmTone = "deep" | "brand" | "blue" | "orange" | "green" | "red" | "amber" | "violet" | "pink" | "teal" | "slate";
export const crmVar = (t: CrmTone) => `var(--crm-${t})`;
/** Tinted chip: icon and text in the color, over the same color at 13%. */
export const tintStyle = (t: CrmTone): CSSProperties => ({ color: crmVar(t), backgroundColor: `color-mix(in oklab, ${crmVar(t)} 13%, transparent)` });
export const STAGE_TONE: Record<Stage, CrmTone> = {
  grupo: "slate", engajado: "blue", lead: "amber", low_ticket: "teal", raio_x: "orange",
  aplicou: "violet", proposta: "pink", mentorado: "green", perdido: "red",
};
const AVATAR_TONES: CrmTone[] = ["blue", "teal", "amber", "violet", "pink", "green"];
export const EVENT_META: Record<string, { icon: LucideIcon; tone: CrmTone }> = {
  compra: { icon: ShoppingCart, tone: "green" },
  pagamento_mentoria: { icon: Wallet, tone: "green" },
  reembolso: { icon: Undo2, tone: "red" },
  pix_pendente: { icon: Clock, tone: "amber" },
  cancelamento: { icon: XCircle, tone: "slate" },
  entrou_grupo: { icon: UserPlus, tone: "teal" },
  mensagem_grupo: { icon: MessagesSquare, tone: "blue" },
  aplicacao: { icon: GraduationCap, tone: "violet" },
  sessao: { icon: CalendarClock, tone: "amber" },
  etapa_alterada: { icon: ArrowRightLeft, tone: "slate" },
  nota: { icon: StickyNote, tone: "slate" },
};
export const eventMeta = (type: string) => EVENT_META[type] ?? { icon: StickyNote, tone: "slate" as CrmTone };

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="text-xs text-muted-foreground">Gotannus / CRM</div>
        <h1 className="font-display text-3xl font-extrabold tracking-tight">{title}</h1>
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
        {[1, 7, 30, 90].map((d) => (
          <Button key={d} size="sm" variant={!custom && (value.days ?? 30) === d ? "secondary" : "ghost"} className="h-7" onClick={() => onChange({ days: d })}>
            {d === 1 ? "Hoje" : `${d} dias`}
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

export function Kpi({ label, value, hint, icon, tone, color = "brand", children }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: "good" | "bad"; color?: CrmTone; children?: ReactNode }) {
  return (
    <Card className="rounded-xl shadow-sm">
      <CardContent className="p-4">
        <div className="flex items-center gap-2.5 text-[13px] font-semibold text-foreground/80">
          {icon && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4" style={tintStyle(color)}>{icon}</span>}
          <span className="min-w-0">{label}</span>
        </div>
        <div className={`mt-3 font-display text-[28px] font-extrabold leading-tight tracking-tight tabular-nums ${tone === "good" ? "text-business-profit" : tone === "bad" ? "text-destructive" : ""}`}>{value}</div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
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
  const tone = AVATAR_TONES[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length]!;
  return (
    <div className={`flex shrink-0 items-center justify-center rounded-full font-semibold ${lg ? "h-12 w-12 text-base" : "h-8 w-8 text-xs"}`} style={{ background: crmVar(tone), color: "var(--card)" }}>
      {ini}
    </div>
  );
}

export function StageBadge({ stage }: { stage: string }) {
  const tone = STAGE_TONE[stage as Stage] ?? "slate";
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium" style={tintStyle(tone)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {STAGE_LABEL[stage as Stage] ?? stage}
    </span>
  );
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
      <SheetContent className="crm-theme w-full overflow-y-auto sm:max-w-xl">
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
    <ol className="space-y-3">
      {events.map((e) => {
        const m = eventMeta(e.type);
        const Icon = m.icon;
        return (
          <li key={e.id} className="flex gap-3 text-sm">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full" style={tintStyle(m.tone)}><Icon className="h-3.5 w-3.5" /></span>
            <div className="min-w-0">
              <div>{e.title}{e.amount ? <span className="text-muted-foreground"> · {brl(Number(e.amount))}</span> : null}</div>
              <div className="text-xs text-muted-foreground">{e.source} · {fmtDate(e.occurred_at)}{e.detail ? ` · ${e.detail}` : ""}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
