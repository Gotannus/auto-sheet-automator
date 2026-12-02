// Desenha os slides em 1080x1350 (4:5) no navegador. A prévia da tela e o PNG
// baixado saem do mesmo desenho, então o que se vê é o que se posta.
import type { Carousel, CarouselFormat, CarouselSlide } from "./carousel";
import { counter, richSegments, type Seg } from "./slides";
import avatarUrl from "./rodrigo-avatar.jpg";

export const SLIDE_W = 1080;
export const SLIDE_H = 1350;
const PAD = 96;
const NAME = "Rodrigo Tannus";
const HANDLE = "@rodriigotannus";
const SERIF = '"Newsreader", Georgia, serif';
const SANS = '"Inter", system-ui, sans-serif';

type Theme = { bg: string; ink: string; muted: string; strong: string };
const THEMES: Record<CarouselFormat, Theme> = {
  texto: { bg: "#0b0b0b", ink: "#f3efe6", muted: "#8f897e", strong: "#ffffff" },
  tweet: { bg: "#000000", ink: "#e7e9ea", muted: "#8b98a5", strong: "#ffffff" },
  conceito: { bg: "#f3efe6", ink: "#1c1b19", muted: "#6b665d", strong: "#000000" },
};

type Block = {
  segs: Seg[];
  family: string;
  size: number;
  weight: number;
  boldWeight: number;
  lineHeight: number;
  color: string;
  strongColor: string;
  gapAfter: number;
};
type Run = { text: string; font: string; color: string; x: number; w: number };
type Line = { runs: Run[]; height: number; size: number; gapBefore: number };

function fontOf(family: string, size: number, weight: number, italic?: boolean) {
  // Newsreader só tem itálico no peso 400.
  const w = italic && family === SERIF ? 400 : weight;
  return `${italic ? "italic " : ""}${w} ${Math.round(size)}px ${family}`;
}

function layout(ctx: CanvasRenderingContext2D, block: Block, maxWidth: number, scale: number): Line[] {
  const size = block.size * scale;
  const lh = size * block.lineHeight;
  const lines: Line[] = [];
  let runs: Run[] = [];
  let x = 0;
  let gap = 0;
  // Onde começa a palavra atual: uma palavra pode ter pedaços de trechos
  // diferentes ("**oferta**." = negrito + ponto) e quebra inteira.
  let wordStart = 0;
  const trim = () => {
    const last = runs[runs.length - 1];
    if (last && last.text === " ") {
      runs.pop();
      x = last.x;
    }
  };
  const breakLine = (nextGap: number) => {
    trim();
    if (runs.length) {
      lines.push({ runs, height: lh, size, gapBefore: gap });
      gap = nextGap;
    } else gap = Math.max(gap, nextGap);
    runs = [];
    x = 0;
    wordStart = 0;
  };
  for (const seg of block.segs) {
    const font = fontOf(block.family, size, seg.b ? block.boldWeight : block.weight, seg.i);
    const color = seg.b ? block.strongColor : block.color;
    ctx.font = font;
    for (const part of seg.t.split(/(\n+)/)) {
      if (!part) continue;
      if (/^\n+$/.test(part)) {
        breakLine(part.length > 1 ? lh * 0.55 : 0);
        continue;
      }
      for (const word of part.split(/(\s+)/)) {
        if (!word) continue;
        if (/^\s+$/.test(word)) {
          if (x > 0) {
            runs.push({ text: " ", font, color, x, w: ctx.measureText(" ").width });
            x += runs[runs.length - 1]!.w;
          }
          wordStart = runs.length;
          continue;
        }
        const w = ctx.measureText(word).width;
        if (x > 0 && x + w > maxWidth && wordStart > 0) {
          const carry = runs.splice(wordStart);
          breakLine(0);
          for (const r of carry) {
            runs.push({ ...r, x });
            x += r.w;
          }
        }
        runs.push({ text: word, font, color, x, w });
        x += w;
      }
    }
  }
  breakLine(0);
  return lines;
}

const heightOf = (lines: Line[]) => lines.reduce((h, l) => h + l.gapBefore + l.height, 0);

/** Texto curto ganha letra maior; o `fit` diminui se não couber. */
function startScale(blocks: Block[]) {
  const chars = blocks.reduce((n, b) => n + b.segs.reduce((m, s) => m + s.t.length, 0), 0);
  return chars < 60 ? 1.45 : chars < 140 ? 1.25 : chars < 240 ? 1.1 : 1;
}

/** Encaixa os blocos na altura disponível, diminuindo a letra se precisar. */
function fit(ctx: CanvasRenderingContext2D, blocks: Block[], maxWidth: number, maxHeight: number) {
  let scale = startScale(blocks);
  for (;;) {
    const laid = blocks.map((b) => ({ block: b, lines: layout(ctx, b, maxWidth, scale) }));
    const total = laid.reduce((h, l, i) => h + heightOf(l.lines) + (i < laid.length - 1 && l.lines.length ? l.block.gapAfter * scale : 0), 0);
    if (total <= maxHeight || scale <= 0.55) return { laid, total, scale };
    scale -= 0.05;
  }
}

function draw(ctx: CanvasRenderingContext2D, laid: ReturnType<typeof fit>["laid"], left: number, top: number, scale: number) {
  let y = top;
  laid.forEach(({ block, lines }, i) => {
    for (const line of lines) {
      y += line.gapBefore;
      const baseline = y + (line.height - line.size) / 2 + line.size * 0.8;
      for (const r of line.runs) {
        ctx.font = r.font;
        ctx.fillStyle = r.color;
        ctx.fillText(r.text, left + r.x, baseline);
      }
      y += line.height;
    }
    if (i < laid.length - 1 && lines.length) y += block.gapAfter * scale;
  });
}

function blocksFor(format: CarouselFormat, s: CarouselSlide, t: Theme): Block[] {
  const segsOf = (text?: string, marks?: string[]) => (text?.trim() ? richSegments(text.trim(), marks) : []);
  const base = { color: t.ink, strongColor: t.strong };
  if (format === "tweet") {
    return [
      { ...base, segs: segsOf(s.titulo, s.destaques), family: SANS, size: 54, weight: 700, boldWeight: 700, lineHeight: 1.22, gapAfter: 30 },
      { ...base, segs: segsOf(s.subtitulo), family: SANS, size: 36, weight: 500, boldWeight: 700, lineHeight: 1.3, color: t.muted, gapAfter: 30 },
      { ...base, segs: segsOf(s.texto, s.destaques), family: SANS, size: 46, weight: 400, boldWeight: 700, lineHeight: 1.42, gapAfter: 0 },
    ].filter((b) => b.segs.length);
  }
  if (format === "conceito") {
    return [
      { ...base, segs: segsOf(s.titulo, s.destaques), family: SERIF, size: 92, weight: 500, boldWeight: 600, lineHeight: 1.08, strongColor: t.strong, gapAfter: 30 },
      { ...base, segs: segsOf(s.subtitulo), family: SANS, size: 34, weight: 500, boldWeight: 600, lineHeight: 1.35, color: t.muted, gapAfter: 52 },
      { ...base, segs: segsOf(s.texto, s.destaques), family: SANS, size: 42, weight: 400, boldWeight: 600, lineHeight: 1.45, gapAfter: 0 },
    ].filter((b) => b.segs.length);
  }
  return [
    { ...base, segs: segsOf(s.titulo, s.destaques), family: SERIF, size: 72, weight: 500, boldWeight: 600, lineHeight: 1.14, gapAfter: 34 },
    { ...base, segs: segsOf(s.subtitulo), family: SANS, size: 32, weight: 500, boldWeight: 600, lineHeight: 1.35, color: t.muted, gapAfter: 44 },
    { ...base, segs: segsOf(s.texto, s.destaques), family: SERIF, size: 50, weight: 400, boldWeight: 600, lineHeight: 1.36, gapAfter: 0 },
  ].filter((b) => b.segs.length);
}

const FONTS_CSS =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&display=swap";

/** O Hub não carrega Newsreader e Inter: põe a folha de fontes na página uma vez. */
function ensureFontSheet(): Promise<void> {
  if (document.querySelector(`link[data-slide-fonts]`)) return Promise.resolve();
  return new Promise((ok) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = FONTS_CSS;
    link.dataset.slideFonts = "1";
    link.onload = () => ok();
    link.onerror = () => ok();
    document.head.appendChild(link);
  });
}

// Foto do Rodrigo no cabeçalho dos slides "tweet", como nos posts dele.
let avatarImg: HTMLImageElement | null = null;
function loadAvatar(): Promise<void> {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => {
      avatarImg = img;
      ok();
    };
    img.onerror = () => ok();
    img.src = avatarUrl;
  });
}

let fontsReady: Promise<unknown> | null = null;
/** Espera as fontes dos slides (Newsreader e Inter) e a foto do cabeçalho antes de desenhar. */
export function loadSlideFonts() {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  fontsReady ??= Promise.all([
    ensureFontSheet().then(() =>
      Promise.all(
        ['400 50px "Newsreader"', 'italic 400 50px "Newsreader"', '500 50px "Newsreader"', '600 50px "Newsreader"', '400 40px "Inter"', '500 40px "Inter"', '600 40px "Inter"', '700 40px "Inter"'].map(
          (f) => document.fonts.load(f).catch(() => null),
        ),
      ),
    ),
    loadAvatar(),
  ]);
  return fontsReady;
}

/** Só a capa, menor, para o card do quadro. */
export async function coverImage(c: Carousel): Promise<string> {
  await loadSlideFonts();
  const full = renderSlide(c, 0);
  const small = document.createElement("canvas");
  small.width = 360;
  small.height = 450;
  small.getContext("2d")!.drawImage(full, 0, 0, 360, 450);
  return small.toDataURL("image/jpeg", 0.85);
}

export function renderSlide(c: Carousel, index: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = SLIDE_W;
  canvas.height = SLIDE_H;
  const ctx = canvas.getContext("2d")!;
  const t = THEMES[c.formato] ?? THEMES.texto;
  const s = c.slides[index]!;
  const total = c.slides.length;
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, SLIDE_W, SLIDE_H);
  ctx.textBaseline = "alphabetic";
  const width = SLIDE_W - PAD * 2;
  const blocks = blocksFor(c.formato, s, t);

  if (c.formato === "tweet") {
    const avatar = 104;
    const headerGap = 56;
    const { laid, total: bodyH, scale } = fit(ctx, blocks, width, SLIDE_H - PAD * 2 - avatar - headerGap);
    const top = Math.max(PAD, (SLIDE_H - (avatar + headerGap + bodyH)) / 2);
    if (avatarImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(PAD + avatar / 2, top + avatar / 2, avatar / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(avatarImg, PAD, top, avatar, avatar);
      ctx.restore();
    } else {
      ctx.fillStyle = "#2f3336";
      ctx.beginPath();
      ctx.arc(PAD + avatar / 2, top + avatar / 2, avatar / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = fontOf(SANS, 38, 600);
      ctx.textAlign = "center";
      ctx.fillText("RT", PAD + avatar / 2, top + avatar / 2 + 13);
    }
    ctx.textAlign = "left";
    ctx.font = fontOf(SANS, 38, 700);
    ctx.fillStyle = t.strong;
    ctx.fillText(NAME, PAD + avatar + 28, top + 44);
    ctx.font = fontOf(SANS, 32, 400);
    ctx.fillStyle = t.muted;
    ctx.fillText(HANDLE, PAD + avatar + 28, top + 90);
    ctx.textAlign = "right";
    ctx.font = fontOf(SANS, 32, 500);
    ctx.fillText(counter(index, total), SLIDE_W - PAD, top + 44);
    ctx.textAlign = "left";
    draw(ctx, laid, PAD, top + avatar + headerGap, scale);
    return canvas;
  }

  const footer = 90;
  const { laid, total: bodyH, scale } = fit(ctx, blocks, width, SLIDE_H - PAD * 2 - footer);
  const area = SLIDE_H - PAD * 2 - footer;
  const top = c.formato === "conceito" ? PAD + Math.max(40, (area - bodyH) * 0.42) : PAD + Math.max(0, (area - bodyH) / 2);
  draw(ctx, laid, PAD, top, scale);
  ctx.font = fontOf(SANS, 26, 500);
  ctx.fillStyle = t.muted;
  ctx.fillText(HANDLE, PAD, SLIDE_H - PAD + 8);
  ctx.textAlign = "right";
  ctx.fillText(counter(index, total), SLIDE_W - PAD, SLIDE_H - PAD + 8);
  ctx.textAlign = "left";
  return canvas;
}

export async function slideImages(c: Carousel): Promise<string[]> {
  await loadSlideFonts();
  return c.slides.map((_, i) => renderSlide(c, i).toDataURL("image/png"));
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "carrossel";

export async function downloadSlide(c: Carousel, index: number) {
  await loadSlideFonts();
  const blob = await new Promise<Blob | null>((ok) => renderSlide(c, index).toBlob(ok, "image/png"));
  if (!blob) throw new Error("Não consegui gerar a imagem");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug(c.conceito)}-${String(index + 1).padStart(2, "0")}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

export async function downloadAllSlides(c: Carousel) {
  for (let i = 0; i < c.slides.length; i++) {
    await downloadSlide(c, i);
    await new Promise((r) => setTimeout(r, 350));
  }
}
