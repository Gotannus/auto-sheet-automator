// Regras do quadro de Conteúdos (puras, testáveis).
import type { CrmTone } from "@/components/crm/CrmParts";

export const CONTENT_STATUSES = ["gerado", "postado", "deu_bom", "descartado"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const CONTENT_COLUMNS: Record<ContentStatus, { label: string; hint: string; tone: CrmTone }> = {
  gerado: { label: "Gerados", hint: "Prontos para revisar e postar", tone: "violet" },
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

/** Ordem dentro da coluna: Gerados pelos mais novos; Postados e Deram bom pela data do post. */
export function sortForColumn<T extends { status: string; created_at: string; posted_at: string | null }>(rows: T[]): T[] {
  const key = (r: T) => Date.parse((r.status === "postado" || r.status === "deu_bom" ? r.posted_at : null) ?? r.created_at) || 0;
  return [...rows].sort((a, b) => key(b) - key(a));
}

/** Aceita só link de post do Instagram (ou vazio para apagar). */
export function cleanInstagramUrl(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  const u = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  if (!/^https:\/\/(www\.)?instagram\.com\/(p|reel|tv)\/[\w-]+/i.test(u.replace(/^http:/i, "https:"))) throw new Error("Cole o link do post do Instagram (instagram.com/p/...).");
  return u.replace(/^http:/i, "https:").split("?")[0]!;
}
