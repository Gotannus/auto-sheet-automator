// Regras do quadro de Conteúdos (puras, testáveis).
import type { CrmTone } from "@/components/crm/CrmParts";

export const CONTENT_STATUSES = ["gerado", "postado", "deu_bom", "descartado"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const CONTENT_COLUMNS: Record<ContentStatus, { label: string; hint: string; tone: CrmTone }> = {
  gerado: { label: "Gerados", hint: "Na ordem da fila: o de cima é o próximo", tone: "violet" },
  postado: { label: "Postados", hint: "Já estão no Instagram", tone: "blue" },
  deu_bom: { label: "Deram bom", hint: "Os que performaram", tone: "green" },
  descartado: { label: "Descartados", hint: "Não vão ser usados", tone: "slate" },
};

export const isContentStatus = (s: string): s is ContentStatus => (CONTENT_STATUSES as readonly string[]).includes(s);

/** O que muda ao arrastar: a data do post é marcada na primeira vez que sai de Gerados para Postados ou Deram bom. */
export function movePatch(to: ContentStatus, current: { posted_at: string | null }, now = new Date()): { status: ContentStatus; posted_at?: string } {
  if ((to === "postado" || to === "deu_bom") && !current.posted_at) return { status: to, posted_at: now.toISOString() };
  return { status: to };
}

/** Ordem dentro da coluna: Gerados na ordem da fila de postagem; Postados e Deram bom pelo post mais novo. */
export function sortForColumn<T extends { status: string; created_at: string; posted_at: string | null; option_index?: number }>(rows: T[]): T[] {
  if (rows.length && rows.every((r) => r.status === "gerado")) return queueOrder(rows);
  const key = (r: T) => Date.parse((r.status === "postado" || r.status === "deu_bom" ? r.posted_at : null) ?? r.created_at) || 0;
  return [...rows].sort((a, b) => key(b) - key(a));
}

/**
 * Padrão de postagem: 1 carrossel de manhã e 1 à noite, no horário de São Paulo.
 * Um post feito antes das 14h ocupa o horário da manhã; depois, o da noite. Dois posts no mesmo período cumprem o dia.
 * Why: o dono definiu esse ritmo em 07/12/2026 ("1 cedo e 1 a noite").
 */
export const POST_SLOTS = [
  { key: "manha", label: "Manhã", hour: 8 },
  { key: "noite", label: "Noite", hour: 20 },
] as const;
const SLOT_CUT_HOUR = 14;
const SP_OFFSET_H = 3; // São Paulo é UTC-3 o ano todo (sem horário de verão desde 2019)

/**
 * Fila dos Gerados: primeiro a opção 1 de cada call, da mais antiga para a mais nova; depois as opções 2.
 * Why: as duas opções da mesma call falam do mesmo assunto e não devem sair uma atrás da outra.
 */
export function queueOrder<T extends { created_at: string; option_index?: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.option_index ?? 1) - (b.option_index ?? 1) || (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0));
}

const spDay = (ms: number) => new Date(ms - SP_OFFSET_H * 3600000).toISOString().slice(0, 10);
const spHour = (ms: number) => new Date(ms - SP_OFFSET_H * 3600000).getUTCHours();

export type PlanSlot<T> = {
  day: string; // AAAA-MM-DD em São Paulo
  dayLabel: string; // "Hoje", "Amanhã" ou dia/mês
  slot: (typeof POST_SLOTS)[number];
  at: string; // ISO do horário do post
  posted: T | null; // já postado neste horário
  next: T | null; // carrossel da fila para este horário
  late: boolean; // o horário já passou e nada foi postado
};

/** Próximos horários de postagem a partir de hoje (inclui os de hoje já feitos), com o carrossel da fila em cada um. */
export function postingPlan<T extends { id: string; status: string; created_at: string; posted_at: string | null; option_index?: number }>(rows: T[], now = new Date(), count = 4): PlanSlot<T>[] {
  const nowMs = now.getTime();
  const today = spDay(nowMs);
  // Cada post ocupa o horário do seu período; se ele já estiver ocupado, ocupa o outro horário livre do mesmo dia.
  const postedIn = new Map<string, T>();
  const posts = rows
    .filter((r) => (r.status === "postado" || r.status === "deu_bom") && r.posted_at && Date.parse(r.posted_at))
    .sort((a, b) => Date.parse(a.posted_at!) - Date.parse(b.posted_at!));
  for (const r of posts) {
    const ms = Date.parse(r.posted_at!);
    const day = spDay(ms);
    const own = spHour(ms) < SLOT_CUT_HOUR ? "manha" : "noite";
    const key = [own, ...POST_SLOTS.map((s) => s.key).filter((k) => k !== own)].find((k) => !postedIn.has(`${day}|${k}`));
    if (key) postedIn.set(`${day}|${key}`, r);
  }
  const queue = queueOrder(rows.filter((r) => r.status === "gerado"));
  const out: PlanSlot<T>[] = [];
  for (let d = 0; out.length < count && d < 60; d++) {
    const base = Date.parse(`${today}T00:00:00Z`) + d * 86400000;
    const day = new Date(base).toISOString().slice(0, 10);
    const [, mm, dd] = day.split("-");
    const dayLabel = d === 0 ? "Hoje" : d === 1 ? "Amanhã" : `${dd}/${mm}`;
    for (const slot of POST_SLOTS) {
      if (out.length >= count) break;
      const atMs = base + (slot.hour + SP_OFFSET_H) * 3600000;
      const posted = postedIn.get(`${day}|${slot.key}`) ?? null;
      const next = posted ? null : queue.shift() ?? null;
      out.push({ day, dayLabel, slot, at: new Date(atMs).toISOString(), posted, next, late: !posted && atMs < nowMs });
    }
  }
  return out;
}

/** Aceita só link de post do Instagram (ou vazio para apagar). */
export function cleanInstagramUrl(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  const u = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  if (!/^https:\/\/(www\.)?instagram\.com\/(p|reel|tv)\/[\w-]+/i.test(u.replace(/^http:/i, "https:"))) throw new Error("Cole o link do post do Instagram (instagram.com/p/...).");
  return u.replace(/^http:/i, "https:").split("?")[0]!;
}
