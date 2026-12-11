// Display-only product names for the Visão Geral (never changes stored data).
// Examples:
//   shortProductName("Gatilhos Sexuais", "short")                       -> "Gatilhos"
//   shortProductName("Sussurros Proibidos", "short")                    -> "Sussurros"
//   shortProductName("Palavras de Tentação - Sedução Erótica", "short") -> "Palavras"
//   shortProductName("Gatilhos Sexuais", "full")                        -> "Gatilhos Sexuais"
//   shortProductName("Reconquista Proibida", "short")                   -> "Reconquista"
//   shortProductName("Sedução Sussurrada", "short")                     -> "Produto"
//   shortProductName("Kit PEI em Trilha - Plano Educacional", "short")  -> "Kit PEI"
//   shortProductName("Antes Só do que Mal Amada", "short")              -> "Antes Só"
//   shortProductName("Cerâmica Fria: Guia Completo", "short")           -> "Cerâmica Fria"
//   shortProductName("Livro: O Peso da Cama Feita", "short")            -> "O Peso"
//   shortProductName("Kit PEI em Trilha - Plano Educacional", "full")   -> unchanged

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const SENSITIVE = [
  "sexual", "sexua", "sexo", "erotic", "seducao", "seduc", "sensual", "proibid", "tentacao", "sussurr",
  "desejo", "prazer", "orgasm", "intim", "safad", "picante", "libido", "amante", "tesao",
];
// "sussurr" alone is fine as a first word (owner's example "Sussurros Proibidos" -> "Sussurros").
const FIRST_WORD_SENSITIVE = SENSITIVE.filter((w) => w !== "sussurr");
const CONNECTORS = new Set(["de", "do", "da", "dos", "das", "e", "em", "para", "com", "o", "a"]);
const MAX = 22;
const clip = (s: string) => (s.length > MAX ? `${s.slice(0, MAX - 1).trimEnd()}…` : s);
const stripPunct = (w: string) => w.replace(/[\s.,;:!?\-–|()]+$/u, "");
export function isSensitiveName(name: string) {
  const n = norm(name);
  return SENSITIVE.some((w) => n.includes(w));
}
export function shortProductName(name: string, mode: "short" | "full"): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "—";
  // Full mode shows the real name; the discreet ("short") mode hides sensitive words.
  if (mode === "full") return trimmed;
  if (isSensitiveName(trimmed)) {
    const first = stripPunct(trimmed.split(/\s+/)[0] ?? "");
    if (!first || FIRST_WORD_SENSITIVE.some((w) => norm(first).includes(w))) return "Produto";
    return clip(first);
  }
  let s = trimmed.replace(/^(livro|kit|e-?book|curso|guia)\s*:\s*(?=\S)/iu, "");
  const cut = s.search(/ - | – |:|\||\(/u);
  if (cut > 0) s = s.slice(0, cut);
  const words = s.trim().split(/\s+/).map(stripPunct).filter(Boolean);
  if (words.length <= 2 && !(words.length === 2 && CONNECTORS.has(norm(words[1]!)))) {
    return clip(words.join(" ") || trimmed);
  }
  const second = words[1]!;
  if (!CONNECTORS.has(norm(second))) return clip(`${words[0]} ${second}`);
  const meaningful = words.filter((w) => !CONNECTORS.has(norm(w))).slice(0, 2);
  return clip(meaningful.join(" ") || words[0]!);
}
export function buyerFirstName(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0];
  if (!first || first.includes("@") || /\d{3,}/.test(first)) return null;
  return first;
}
