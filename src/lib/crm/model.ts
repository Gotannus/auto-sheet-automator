// Pure CRM rules (no I/O). Shared by sync, server functions and UI.
import { isOrderbump, isPaid, isPrincipal, isProducer, norm } from "@/lib/celetus/normalize";

export const STAGES = [
  "grupo",
  "engajado",
  "low_ticket",
  "raio_x",
  "aplicou",
  "proposta",
  "mentorado",
] as const;
export type AutoStage = (typeof STAGES)[number];
export type Stage = AutoStage | "perdido";
export const ALL_STAGES: Stage[] = [...STAGES, "perdido"];
export const STAGE_LABEL: Record<Stage, string> = {
  grupo: "Grupo",
  engajado: "Engajado",
  low_ticket: "Low ticket",
  raio_x: "Raio X",
  aplicou: "Aplicou",
  proposta: "Proposta",
  mentorado: "Mentorado",
  perdido: "Perdido",
};
export const stageRank = (s: string) => STAGES.indexOf(s as AutoStage);

/** E.164 for Brazil: digits only with 55 prefix. Returns null when unusable. */
export function normalizePhone(raw: unknown): string | null {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (!d) return null;
  d = d.replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (d.length < 12 || d.length > 13) return d.length >= 8 ? d : null;
  return d;
}
export const normalizeEmail = (raw: unknown) => {
  const e = String(raw ?? "").trim().toLowerCase();
  return e.includes("@") ? e : null;
};
/** Unique key per company: phone first, else lowercase email. */
export function contactKey(phone: string | null, email: string | null) {
  return phone ? `tel:${phone}` : email ? `email:${email}` : null;
}

export type SaleCategory = "compra" | "pix_pendente" | "reembolso" | "cancelamento" | null;
export function saleCategory(status: string, refundedAt?: string | null): SaleCategory {
  const s = norm(status);
  if (refundedAt || /refund|reembols|chargeback|chargedback/.test(s)) return "reembolso";
  if (isPaid(status)) return "compra";
  if (/pendente|pending|waiting|aguardando|billet|boleto|pix|printed/.test(s)) return "pix_pendente";
  if (/cancel|recusad|refused|declin|expired|expirad/.test(s)) return "cancelamento";
  return null; // Abandonado, TestWebhook, etc. are ignored.
}

/**
 * Same revenue rule as Visão Geral (admin-overview): paid, producer recipient,
 * commission value, principal only when quantity = 1, order bumps always.
 */
export function revenueOf(row: { status: string; recipient: string | null; kind: string; quantity: number | null; commission_value: number | null }) {
  if (!isPaid(row.status) || !isProducer(row.recipient)) return 0;
  const v = Number(row.commission_value ?? 0);
  if (isPrincipal(row.kind)) return Number(row.quantity ?? 1) === 1 ? v : 0;
  if (isOrderbump(row.kind)) return v;
  return 0;
}

/** Automatic stage from events. Highest reached wins. */
export function autoStage(events: { type: string; business_line?: string | null }[]): AutoStage {
  let r = 0;
  for (const e of events) {
    if (e.type === "mensagem_grupo") r = Math.max(r, stageRank("engajado"));
    if (e.type === "compra" || e.type === "pagamento_mentoria") {
      r = Math.max(r, stageRank("low_ticket"));
      if (e.business_line === "Raio X") r = Math.max(r, stageRank("raio_x"));
      if (e.business_line === "Mentorias" || e.type === "pagamento_mentoria")
        r = Math.max(r, stageRank("mentorado"));
    }
    if (e.type === "aplicacao") r = Math.max(r, stageRank("aplicou"));
  }
  return STAGES[r] ?? "grupo";
}
/** Never regresses on its own; "perdido" is manual and kept unless the person becomes a mentee. */
export function nextStage(current: string | null, auto: AutoStage): Stage {
  if (current === "perdido") return auto === "mentorado" ? "mentorado" : "perdido";
  return stageRank(current ?? "") > stageRank(auto) ? (current as Stage) : auto;
}

/**
 * Score 0–100 (simple, documented heuristic):
 *  - purchases: 10 pts each, max 30
 *  - money: LTV R$ 50 → 5, R$ 200 → 10, R$ 1.000 → 20
 *  - recency of last activity: ≤7d 20, ≤30d 12, ≤60d 6
 *  - stage: 3 pts per stage rank (max 18)
 *  - applied for mentorship: +12
 */
export function scoreContact(c: { purchases: number; ltv: number; lastActivity: string | null; stage: string; applied: boolean }, now = Date.now()) {
  let s = Math.min(30, c.purchases * 10);
  s += c.ltv >= 1000 ? 20 : c.ltv >= 200 ? 10 : c.ltv >= 50 ? 5 : 0;
  if (c.lastActivity) {
    const days = (now - Date.parse(c.lastActivity)) / 86400000;
    s += days <= 7 ? 20 : days <= 30 ? 12 : days <= 60 ? 6 : 0;
  }
  s += Math.max(0, stageRank(c.stage)) * 3;
  if (c.applied) s += 12;
  return Math.max(0, Math.min(100, Math.round(s)));
}

/** Business line inferred from the name (used only where it is empty). */
export function inferLine(name: string) {
  const n = norm(name);
  if (n.includes("mentoria")) return "Mentorias";
  if (n.includes("raio x")) return "Raio X";
  if (n.includes("imersao")) return "Imersões";
  return "Infoprodutos";
}

export function recommendation(invest: number, revenue: number) {
  if (invest <= 0) return "Orgânico" as const;
  const roas = revenue / invest;
  if (roas >= 2) return "Escalar" as const;
  if (roas >= 1.6) return "Manter" as const;
  return "Revisar" as const;
}

export function nextAction(c: { stage: string; purchases: number; score: number; lastActivity: string | null }, hasOpenRecovery: boolean, now = Date.now()) {
  if (hasOpenRecovery) return "Tem Pix/boleto pendente: chamar no WhatsApp para recuperar o pedido.";
  const days = c.lastActivity ? (now - Date.parse(c.lastActivity)) / 86400000 : Infinity;
  if (c.stage === "aplicou") return "Aplicou para a mentoria: entrar em contato hoje.";
  if (c.stage === "mentorado") return "Mentorado: acompanhar resultados e pedir depoimento.";
  if (c.stage === "raio_x") return "Já fez o Raio X: convidar para aplicar na mentoria.";
  if (c.purchases >= 2) return "Recomprou: candidato ao Raio X do Tannus.";
  if (c.purchases === 1 && days > 60) return "Inativo há mais de 60 dias: oferecer novo produto.";
  if (c.purchases === 1) return "Primeira compra: oferecer o próximo produto da esteira.";
  return "Sem compra ainda: acompanhar no grupo.";
}

export function fillTemplate(tpl: string, v: { nome: string; produto: string; valor: string }) {
  return tpl.replaceAll("{nome}", v.nome).replaceAll("{produto}", v.produto).replaceAll("{valor}", v.valor);
}
