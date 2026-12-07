import { useEffect, useMemo, useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, CheckCircle2, Link2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { listCrmContent, moveCrmContent } from "@/lib/crm/content.functions";
import { CONTENT_COLUMNS, CONTENT_STATUSES, POST_SLOTS, postingPlan, sortForColumn, type ContentStatus, type PlanSlot } from "@/lib/crm/content/board";
import { ContentSheet, FORMAT_LABEL, type ContentCard } from "@/components/crm/ContentSheet";
import { Empty, PageHeader, crmVar, fmtDate } from "@/components/crm/CrmParts";

const contentQuery = () => queryOptions({ queryKey: ["crm", "conteudos"], queryFn: () => listCrmContent() });

export const Route = createFileRoute("/_authenticated/$companySlug/crm/conteudos")({
  head: () => ({ meta: [
    { title: "Conteúdos do CRM | Gotannus" },
    { name: "description", content: "Quadro dos carrosséis de Instagram feitos a partir das mentorias." },
    { property: "og:title", content: "Conteúdos do CRM | Gotannus" },
    { property: "og:description", content: "Quadro dos carrosséis de Instagram feitos a partir das mentorias." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  loader: ({ context }) => context.queryClient.ensureQueryData(contentQuery()),
  component: ContentPage,
});

/** Capa do carrossel desenhada no navegador (mesmo desenho do PNG). */
function Cover({ card }: { card: ContentCard }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    import("@/lib/crm/content/canvas").then((m) => m.coverImage(card)).then((s) => alive && setSrc(s)).catch(() => alive && setSrc(""));
    return () => { alive = false; };
  }, [card]);
  if (src === null) return <Skeleton className="aspect-[4/5] w-full rounded-md" />;
  if (!src) return <div className="flex aspect-[4/5] items-center justify-center rounded-md bg-muted p-2 text-center text-xs text-muted-foreground">{card.conceito}</div>;
  return <img src={src} alt="" className="block aspect-[4/5] w-full rounded-md object-cover" draggable={false} />;
}

const slotTime = (h: number) => `${h}h`;

/** Agenda padrão: 1 carrossel de manhã e 1 à noite, com o próximo da fila em cada horário. */
function PostingPlan({ plan, onOpen }: { plan: PlanSlot<ContentCard>[]; onOpen: (id: string) => void }) {
  return (
    <section aria-label="Agenda de postagem" className="rounded-xl border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="h-4 w-4" aria-hidden />Agenda de postagem</h2>
        <span className="text-xs text-muted-foreground">Padrão: 1 carrossel por horário, {POST_SLOTS.map((s) => `${s.label.toLowerCase()} às ${slotTime(s.hour)}`).join(" e ")}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {plan.map((p) => {
          const card = p.posted ?? p.next;
          return (
            <button key={`${p.day}-${p.slot.key}`} type="button" disabled={!card} onClick={() => card && onOpen(card.id)}
              className={`rounded-lg border p-2 text-left text-sm transition enabled:hover:border-primary/50 ${p.late ? "border-amber-500/60" : ""}`}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">{p.dayLabel} · {slotTime(p.slot.hour)}</span>
                {p.posted ? <span className="flex items-center gap-1 text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Postado</span>
                  : p.late ? <span className="text-amber-600">Atrasado</span>
                  : <span className="text-muted-foreground">{p.slot.label}</span>}
              </div>
              <div className={`mt-1 line-clamp-2 leading-snug ${p.posted ? "text-muted-foreground" : "font-medium"}`}>
                {card ? card.conceito : "Sem carrossel na fila"}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ContentPage() {
  const { data } = useQuery(contentQuery());
  const move = useServerFn(moveCrmContent);
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState<ContentStatus | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const cards = (data ?? []) as ContentCard[];
  const moveM = useMutation({
    mutationFn: (v: { id: string; status: ContentStatus }) => move({ data: v }),
    // Move na tela na hora; se o servidor recusar, volta.
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ["crm", "conteudos"] });
      const prev = qc.getQueryData<ContentCard[]>(["crm", "conteudos"]);
      qc.setQueryData<ContentCard[]>(["crm", "conteudos"], (old) => old?.map((c) => (c.id === v.id ? { ...c, status: v.status, posted_at: c.posted_at ?? (v.status === "postado" || v.status === "deu_bom" ? new Date().toISOString() : null) } : c)));
      return { prev };
    },
    onError: (e, _v, ctx) => { if (ctx?.prev) qc.setQueryData(["crm", "conteudos"], ctx.prev); toast.error(e instanceof Error ? e.message : "Não consegui mover"); },
    onSettled: () => qc.invalidateQueries({ queryKey: ["crm", "conteudos"] }),
  });

  const columns = useMemo(() => CONTENT_STATUSES.map((st) => ({ st, rows: sortForColumn(cards.filter((c) => c.status === st)) })), [cards]);
  const current = cards.find((c) => c.id === open) ?? null;
  const plan = useMemo(() => postingPlan(cards), [cards]);
  const slotOf = useMemo(() => new Map(plan.filter((p) => p.next).map((p) => [p.next!.id, `${p.dayLabel.toLowerCase()} ${slotTime(p.slot.hour)}`])), [plan]);

  const drop = (st: ContentStatus, id: string) => {
    setOver(null);
    setDragging(null);
    const c = cards.find((r) => r.id === id);
    if (c && c.status !== st) moveM.mutate({ id, status: st });
  };

  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Conteúdos" subtitle="Carrosséis feitos a partir das suas mentorias e Raio X. Arraste os cards entre as colunas; clique para ver os slides, copiar a legenda e baixar." />
      {cards.length === 0 ? (
        <Empty title="Nenhum carrossel ainda">Depois de cada mentoria ou Raio X gravado no Zoom com transcrição, o Claude escreve 2 opções de carrossel no seu estilo e elas aparecem aqui em Gerados.</Empty>
      ) : (
        <>
        <PostingPlan plan={plan} onOpen={setOpen} />
        <div className="flex gap-3 overflow-x-auto pb-4">
          {columns.map(({ st, rows }) => {
            const meta = CONTENT_COLUMNS[st];
            return (
              <section key={st} aria-label={meta.label}
                className={`flex w-72 shrink-0 flex-col rounded-xl border transition-shadow ${over === st ? "ring-2 ring-primary" : ""} ${st === "descartado" ? "opacity-80" : ""}`}
                style={{ background: `color-mix(in oklab, ${crmVar(meta.tone)} 6%, var(--card))` }}
                onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(st); } }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
                onDrop={(e) => { e.preventDefault(); drop(st, e.dataTransfer.getData("text/plain")); }}>
                <header className="border-b p-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      <span className="h-2 w-2 rounded-full" style={{ background: crmVar(meta.tone) }} aria-hidden />{meta.label}
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-muted-foreground">{rows.length}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">{meta.hint}</div>
                </header>
                <div className="max-h-[75vh] flex-1 space-y-2 overflow-y-auto p-2">
                  {rows.map((c) => (
                    <button key={c.id} type="button" draggable
                      onDragStart={(e) => { e.dataTransfer.setData("text/plain", c.id); e.dataTransfer.effectAllowed = "move"; setDragging(c.id); }}
                      onDragEnd={() => { setDragging(null); setOver(null); }}
                      onClick={() => setOpen(c.id)}
                      className={`w-full cursor-grab rounded-lg border bg-card p-2 text-left text-sm shadow-sm transition hover:border-primary/50 active:cursor-grabbing ${dragging === c.id ? "opacity-50" : ""}`}>
                      <div className="flex gap-2.5">
                        <div className="w-16 shrink-0"><Cover card={c} /></div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="line-clamp-2 font-medium leading-snug">{c.conceito}</div>
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant="outline" className="text-[10px]">{FORMAT_LABEL[c.formato]}</Badge>
                            <span className="text-[11px] text-muted-foreground">{c.slides.length} slides</span>
                            {c.alertas.length > 0 && <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-label="Conferir antes de postar" />}
                            {c.instagram_url && <Link2 className="h-3.5 w-3.5 text-muted-foreground" aria-label="Tem link do post" />}
                          </div>
                          <div className="text-[11px] capitalize text-muted-foreground">
                            {c.call_kind ?? "mentoria"}{c.recorded_at ? ` · ${fmtDate(c.recorded_at)}` : ""}
                            {(st === "postado" || st === "deu_bom") && c.posted_at ? ` · postado ${fmtDate(c.posted_at)}` : ""}
                          </div>
                          {st === "gerado" && slotOf.has(c.id) && <div className="text-[11px] font-medium text-primary">Postar {slotOf.get(c.id)}</div>}
                        </div>
                      </div>
                    </button>
                  ))}
                  {rows.length === 0 && <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">Arraste um card para cá</div>}
                </div>
              </section>
            );
          })}
        </div>
        </>
      )}
      <ContentSheet card={current} onClose={() => setOpen(null)} />
    </div>
  );
}
