// Formato dos carrosséis criados pelo Claude a partir das mentorias.
// Os cards do quadro de Conteúdos guardam exatamente este formato.

export const CAROUSEL_FORMATS = ["texto", "tweet", "conceito"] as const;
export type CarouselFormat = (typeof CAROUSEL_FORMATS)[number];

export type CarouselSlide = {
  titulo?: string;
  subtitulo?: string;
  texto: string;
  destaques?: string[];
  visual?: string;
};

export type Carousel = {
  conceito: string;
  ideia_central: string;
  formato: CarouselFormat;
  slides: CarouselSlide[];
  legenda: string;
  hashtags?: string[];
};

export type CarouselResult = { aproveitavel: boolean; motivo?: string; carrosseis: Carousel[] };

/** O título da reunião pode ter nome do mentorado: só o tipo da call vai para a IA. */
export function callKind(topic: string): "Raio X" | "mentoria" {
  return /raio[\s-]*x/i.test(topic) ? "Raio X" : "mentoria";
}

/** Normaliza a resposta da IA: descarta carrossel vazio e corta exageros. */
export function normalizeResult(raw: unknown): CarouselResult {
  const r = (raw ?? {}) as Partial<CarouselResult>;
  const carrosseis = (Array.isArray(r.carrosseis) ? r.carrosseis : [])
    .map((c) => ({
      conceito: String(c?.conceito ?? "").trim(),
      ideia_central: String(c?.ideia_central ?? "").trim(),
      formato: (CAROUSEL_FORMATS as readonly string[]).includes(String(c?.formato)) ? (c.formato as CarouselFormat) : "texto",
      slides: (Array.isArray(c?.slides) ? c.slides : [])
        .map((s) => ({
          ...(s?.titulo ? { titulo: String(s.titulo).trim() } : {}),
          ...(s?.subtitulo ? { subtitulo: String(s.subtitulo).trim() } : {}),
          texto: String(s?.texto ?? "").trim(),
          ...(Array.isArray(s?.destaques) && s.destaques.length ? { destaques: s.destaques.map(String).slice(0, 6) } : {}),
          ...(s?.visual ? { visual: String(s.visual).trim() } : {}),
        }))
        .filter((s) => s.texto || s.titulo)
        .slice(0, 12),
      legenda: String(c?.legenda ?? "").trim(),
      hashtags: (Array.isArray(c?.hashtags) ? c.hashtags : []).map(String).slice(0, 5),
    }))
    .filter((c) => c.slides.length >= 3)
    .slice(0, 3);
  const aproveitavel = r.aproveitavel !== false && carrosseis.length > 0;
  return { aproveitavel, ...(aproveitavel ? {} : { motivo: String(r.motivo ?? "Sem ensinamento aproveitável nessa conversa.") }), carrosseis };
}
