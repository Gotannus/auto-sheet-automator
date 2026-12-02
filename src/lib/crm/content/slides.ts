// Ajudantes puros dos slides: trechos em negrito/itálico e textos para copiar.
import type { Carousel, CarouselSlide } from "./carousel";

export type Seg = { t: string; b?: boolean; i?: boolean };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "*itálico*" vira itálico; os trechos de `destaques` viram negrito. */
export function richSegments(text: string, destaques: string[] = []): Seg[] {
  const out: Seg[] = [];
  const marks = destaques.map((d) => d.trim()).filter((d) => d.length > 1).sort((a, b) => b.length - a.length);
  const boldRe = marks.length ? new RegExp(`(${marks.map(escapeRe).join("|")})`, "gi") : null;
  text.split(/(\*[^*\n]+\*)/g).forEach((part) => {
    if (!part) return;
    const italic = /^\*[^*\n]+\*$/.test(part);
    const body = italic ? part.slice(1, -1) : part;
    const pieces = boldRe ? body.split(boldRe) : [body];
    pieces.forEach((p, idx) => {
      if (!p) return;
      const bold = !!boldRe && idx % 2 === 1;
      out.push({ t: p, ...(bold ? { b: true } : {}), ...(italic ? { i: true } : {}) });
    });
  });
  return out;
}

const plain = (s: string | undefined) => (s ?? "").replace(/\*([^*\n]+)\*/g, "$1").trim();

export function slidePlainText(s: CarouselSlide): string {
  return [plain(s.titulo), plain(s.subtitulo), plain(s.texto)].filter(Boolean).join("\n\n");
}

/** Texto de todos os slides, para colar no Canva ou mandar ao designer. */
export function carouselPlainText(c: Carousel): string {
  return c.slides
    .map((s, i) => `Slide ${i + 1}\n${slidePlainText(s)}${s.visual ? `\n\n[Ilustração: ${s.visual}]` : ""}`)
    .join("\n\n---\n\n");
}

export function captionWithTags(c: Carousel): string {
  const tags = (c.hashtags ?? [])
    .map((h) => h.trim().replace(/^#*/, "#").replace(/\s+/g, ""))
    .filter((h) => h.length > 1);
  return tags.length ? `${c.legenda}\n\n${tags.join(" ")}` : c.legenda;
}

export const counter = (i: number, total: number) =>
  `${String(i + 1).padStart(2, "0")}/${String(total).padStart(2, "0")}`;
