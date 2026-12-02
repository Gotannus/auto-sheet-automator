import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Copy, Download, ExternalLink, ImageIcon, Trash2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { deleteCrmContent, moveCrmContent, updateCrmContent } from "@/lib/crm/content.functions";
import { CONTENT_COLUMNS, CONTENT_STATUSES, type ContentStatus } from "@/lib/crm/content/board";
import type { Carousel } from "@/lib/crm/content/carousel";
import { captionWithTags, carouselPlainText } from "@/lib/crm/content/slides";
import { fmtDate } from "./CrmParts";

export type ContentCard = Carousel & {
  id: string;
  status: string;
  call_kind: string | null;
  recorded_at: string | null;
  option_index: number;
  alertas: string[];
  instagram_url: string | null;
  notes: string | null;
  posted_at: string | null;
  created_at: string;
};

export const FORMAT_LABEL: Record<Carousel["formato"], string> = { texto: "Texto", tweet: "Tweet", conceito: "Conceito" };

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copiado`);
  } catch {
    toast.error("Não consegui copiar. Selecione o texto e copie à mão.");
  }
}

/** Detalhe do card: todos os slides (o mesmo desenho do PNG), legenda, link do post e notas. */
export function ContentSheet({ card, onClose }: { card: ContentCard | null; onClose: () => void }) {
  const qc = useQueryClient();
  const move = useServerFn(moveCrmContent);
  const update = useServerFn(updateCrmContent);
  const remove = useServerFn(deleteCrmContent);
  const [images, setImages] = useState<string[] | null>(null);
  const [link, setLink] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLink(card?.instagram_url ?? "");
    setNotes(card?.notes ?? "");
  }, [card?.id, card?.instagram_url, card?.notes]);

  useEffect(() => {
    let alive = true;
    setImages(null);
    if (!card) return;
    import("@/lib/crm/content/canvas")
      .then((m) => m.slideImages(card))
      .then((imgs) => alive && setImages(imgs))
      .catch(() => alive && setImages([]));
    return () => {
      alive = false;
    };
  }, [card]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["crm", "conteudos"] });
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : "Erro");
  const moveM = useMutation({ mutationFn: (status: ContentStatus) => move({ data: { id: card!.id, status } }), onSuccess: () => { toast.success("Card movido"); refresh(); }, onError: fail });
  const saveM = useMutation({ mutationFn: () => update({ data: { id: card!.id, instagram_url: link, notes } }), onSuccess: () => { toast.success("Salvo"); refresh(); }, onError: fail });
  const delM = useMutation({ mutationFn: () => remove({ data: { id: card!.id } }), onSuccess: () => { toast.success("Card apagado"); refresh(); onClose(); }, onError: fail });

  const download = async (index: number | "all") => {
    if (!card) return;
    setBusy(true);
    try {
      const m = await import("@/lib/crm/content/canvas");
      if (index === "all") await m.downloadAllSlides(card);
      else await m.downloadSlide(card, index);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={!!card} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="crm-theme w-full overflow-y-auto sm:max-w-2xl">
        {card && (
          <div className="space-y-5">
            <SheetHeader>
              <SheetTitle className="font-display text-2xl">{card.conceito}</SheetTitle>
              <SheetDescription>{card.ideia_central}</SheetDescription>
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                <Badge variant="outline">{FORMAT_LABEL[card.formato]}</Badge>
                <span>{card.slides.length} slides</span>
                <span>·</span>
                <span className="capitalize">{card.call_kind ?? "mentoria"}</span>
                {card.recorded_at && <span>de {fmtDate(card.recorded_at)}</span>}
                <span>· opção {card.option_index}</span>
              </div>
            </SheetHeader>

            {card.alertas.length > 0 && (
              <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                <div className="space-y-0.5">{card.alertas.map((a) => <p key={a}>{a}</p>)}</div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Select value={card.status} onValueChange={(v) => moveM.mutate(v as ContentStatus)}>
                <SelectTrigger className="h-9 w-44" aria-label="Coluna"><SelectValue /></SelectTrigger>
                <SelectContent>{CONTENT_STATUSES.map((s) => <SelectItem key={s} value={s}>{CONTENT_COLUMNS[s].label}</SelectItem>)}</SelectContent>
              </Select>
              <Button size="sm" onClick={() => download("all")} disabled={busy || !images}><Download className="mr-1.5 h-4 w-4" />Baixar slides</Button>
              <Button size="sm" variant="outline" onClick={() => copy(captionWithTags(card), "Legenda")}><Copy className="mr-1.5 h-4 w-4" />Copiar legenda</Button>
              <Button size="sm" variant="outline" onClick={() => copy(carouselPlainText(card), "Texto dos slides")}><Copy className="mr-1.5 h-4 w-4" />Texto dos slides</Button>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {card.slides.map((s, i) => (
                <figure key={i} className="space-y-1.5">
                  <div className="group relative overflow-hidden rounded-md border">
                    {images ? (
                      images[i] ? <img src={images[i]} alt={`Slide ${i + 1}`} className="block aspect-[4/5] w-full object-cover" />
                        : <div className="flex aspect-[4/5] items-center justify-center bg-muted p-3 text-center text-xs text-muted-foreground">{s.titulo || s.texto.slice(0, 120)}</div>
                    ) : <Skeleton className="aspect-[4/5] w-full rounded-none" />}
                    <Button type="button" size="icon" variant="secondary" aria-label={`Baixar slide ${i + 1}`} disabled={busy}
                      className="absolute right-2 top-2 h-8 w-8 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100" onClick={() => download(i)}>
                      <Download className="h-4 w-4" />
                    </Button>
                  </div>
                  {s.visual && (
                    <figcaption className="flex gap-1.5 text-[11px] leading-snug text-muted-foreground">
                      <ImageIcon className="mt-0.5 h-3 w-3 shrink-0" aria-hidden /><span>Ilustração sugerida: {s.visual}</span>
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>

            <div className="space-y-2 rounded-md border bg-muted/30 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Legenda</div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{captionWithTags(card)}</p>
            </div>

            <div className="space-y-3 rounded-md border p-4">
              <div className="space-y-1.5">
                <label htmlFor="content-link" className="text-sm font-medium">Link do post no Instagram</label>
                <div className="flex gap-2">
                  <Input id="content-link" placeholder="https://www.instagram.com/p/..." value={link} onChange={(e) => setLink(e.target.value)} />
                  {card.instagram_url && (
                    <Button asChild size="icon" variant="outline" aria-label="Abrir post">
                      <a href={card.instagram_url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /></a>
                    </Button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="content-notes" className="text-sm font-medium">Notas (resultado, ideias)</label>
                <Textarea id="content-notes" rows={3} placeholder="Ex.: 1.200 salvamentos, 80 comentários RAIO X" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <Button size="sm" onClick={() => saveM.mutate()} disabled={saveM.isPending}>Salvar</Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="ghost" className="text-destructive"><Trash2 className="mr-1.5 h-4 w-4" />Apagar card</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Apagar este carrossel?</AlertDialogTitle>
                      <AlertDialogDescription>Ele some do quadro e não volta. Para só tirar da frente, arraste para Descartados.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                      <AlertDialogAction onClick={() => delM.mutate()}>Apagar</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
