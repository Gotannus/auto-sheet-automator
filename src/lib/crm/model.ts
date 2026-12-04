// Pure CRM rules (no I/O). Shared by sync, server functions and UI.
import { isOrderbump, isPaid, isPrincipal, isProducer, norm } from "@/lib/celetus/normalize";

export const STAGES = [
  "grupo",
  "engajado",
  "lead",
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
  lead: "Pedido sem pagamento",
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
/** Agendamento feito à mão no Mentoria Tannus leva um e-mail falso (@manual.local), o mesmo para todo mundo. */
const PLACEHOLDER_EMAIL = /@manual\.local$/;
export const normalizeEmail = (raw: unknown) => {
  const e = String(raw ?? "").trim().toLowerCase();
  return e.includes("@") && !PLACEHOLDER_EMAIL.test(e) ? e : null;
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
    if (e.type === "pix_pendente" || e.type === "cancelamento") r = Math.max(r, stageRank("lead"));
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
/**
 * Etapa vinda do Mentoria Tannus (calls canceladas não contam):
 *  - "mentorado": tem mentoria, sessão ou 3+ calls marcadas em /agendar (mentorado marca toda semana);
 *  - "raio_x": marcou um Raio X;
 *  - "call": marcou 1 ou 2 calls, alguma nos últimos 30 dias ou para frente. Quem comprou o Raio X
 *    costuma marcar a call dele assim, e quem não comprou nada está conversando sobre a mentoria;
 *  - "call_antiga": 1 ou 2 calls, todas com mais de 30 dias. Sem compra, é ex-mentorado (muitas vezes
 *    o mesmo mentorado com outro e-mail).
 */
export const MENTEE_MIN_CALLS = 3;
export function mentoriaStage(c: {
  mentorships: { status: string | null }[];
  sessions: { status: string | null }[];
  bookings: { status: string | null; name: string | null; notes: string | null; kind: "mentoria" | "raio_x"; scheduled_at?: string | null }[];
}, now = Date.now()): "mentorado" | "raio_x" | "call" | "call_antiga" | null {
  const live = (s: string | null) => !/cancel|desist|reembols/i.test(s ?? "");
  const books = c.bookings.filter((b) => live(b.status)).map((b) => ({ at: b.scheduled_at, kind: bookingWho(b.name, b.notes, b.kind).kind }));
  const calls = books.filter((b) => b.kind === "mentoria");
  if (c.mentorships.some((m) => live(m.status)) || c.sessions.some((s) => live(s.status)) || calls.length >= MENTEE_MIN_CALLS) return "mentorado";
  if (books.some((b) => b.kind === "raio_x")) return "raio_x";
  if (!calls.length) return null;
  const recent = calls.some((b) => !b.at || Date.parse(b.at) >= now - 30 * 86400000);
  return recent ? "call" : "call_antiga";
}
/** Junta a etapa das vendas/eventos com a do Mentoria Tannus. */
export function withMentoria(byEvents: AutoStage, fromMentoria: ReturnType<typeof mentoriaStage>): AutoStage {
  if (fromMentoria === "mentorado") return "mentorado";
  const below = stageRank(byEvents) < stageRank("raio_x");
  if (fromMentoria === "raio_x") return below ? "raio_x" : byEvents;
  if (fromMentoria === "call") return below ? "aplicou" : byEvents;
  if (fromMentoria === "call_antiga") return stageRank(byEvents) < stageRank("low_ticket") ? "mentorado" : byEvents;
  return byEvents;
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

/**
 * Products that feed the CRM. Only the mentoria business counts: by default the
 * lines below; crm_settings.crm_products overrides per product ({ id: true|false }).
 * Editora products (books, molds, clubs) stay out of contacts, pipeline and campaigns.
 */
export const CRM_DEFAULT_LINES: readonly string[] = ["Mentorias", "Raio X", "Imersões"];
export type CrmProductRules = Record<string, boolean>;
export function crmRules(v: unknown): CrmProductRules {
  const out: CrmProductRules = {};
  if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, b] of Object.entries(v)) if (typeof b === "boolean") out[k] = b;
  return out;
}
export function inCrm(productId: string | null | undefined, line: string | null | undefined, rules: CrmProductRules): boolean {
  if (!productId) return false;
  const r = rules[productId];
  return typeof r === "boolean" ? r : CRM_DEFAULT_LINES.includes(line ?? "");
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

/** Automatic stage changes are bookkeeping, never "activity". */
export const countsAsActivity = (type: string) => type !== "etapa_alterada";

/**
 * Timestamp of the event that made the contact reach `target`: the first
 * event (chronological) after which autoStage reaches that rank.
 */
export function stageReachedAt(events: { type: string; business_line?: string | null; occurred_at: string }[], target: string) {
  const want = stageRank(target);
  const acc: typeof events = [];
  for (const e of events) {
    acc.push(e);
    if (stageRank(autoStage(acc)) >= want) return e.occurred_at;
  }
  return events.at(-1)?.occurred_at ?? null;
}

/** Points (0–30) from the declared budget text, e.g. "R$ 3.000–5.000". */
export function budgetPoints(text: string | null | undefined) {
  const t = norm(String(text ?? ""));
  if (!t) return 0;
  const nums = [...t.matchAll(/(\d+(?:[.,]\d{3})*(?:,\d+)?)\s*(mil|k)?/g)].map((m) => {
    const n = Number(m[1]!.replace(/\./g, "").replace(",", "."));
    return m[2] ? n * 1000 : n;
  }).filter((n) => n >= 100);
  const top = nums.length ? Math.max(...nums) : 0;
  if (/acima|mais de/.test(t) && top >= 5000) return 30;
  return top >= 5000 ? 30 : top >= 3000 ? 22 : top >= 1000 ? 12 : top > 0 ? 4 : 0;
}

/** Chance (0–100) for the application queue. */
export function applicationChance(a: { score: number; investment: string | null; purchases: number; createdAt: string | null }, now = Date.now()) {
  let s = a.score * 0.5 + budgetPoints(a.investment) + Math.min(10, a.purchases * 5);
  if (a.createdAt) {
    const d = (now - Date.parse(a.createdAt)) / 86400000;
    s += d <= 2 ? 10 : d <= 7 ? 5 : 0;
  }
  return Math.max(0, Math.min(100, Math.round(s)));
}

export const isOpenApplication = (status: string | null) => ["novo", "em_analise", "new", "pending"].includes(norm(String(status ?? "")).replace(/\s+/g, "_"));
/**
 * Mentoria ativa: status ativo, dentro do prazo (end_date) ou com call/sessão nos 30 dias antes ou
 * depois de hoje (`recent`, por contato). O Mentoria Tannus marca quase tudo como "finalizada" e
 * o prazo nem sempre é atualizado, então o status sozinho dava zero. Cancelada nunca conta.
 */
export function isActiveMentorship(
  m: { status: string | null; end_date?: string | null; contact_id?: string | null },
  recent?: Set<string>,
  today = new Date().toISOString().slice(0, 10),
): boolean {
  const s = norm(String(m.status ?? ""));
  if (/cancel|desist|reembols/.test(s)) return false;
  if (/^(ativ|active|em_andamento|andamento)/.test(s)) return true;
  if (m.end_date && m.end_date.slice(0, 10) >= today) return true;
  return !!(m.contact_id && recent?.has(m.contact_id));
}

// ---------------------------------------------------------------- Grupos
export type GroupHealth = "Saudável" | "Atenção" | "Parado";
export type GroupActivity = { members: number; talkers30: number; msgs30: number; msgsPrev30: number };
/**
 * Saúde do grupo = engajamento: quantas pessoas falaram e quantas mensagens por
 * dia nos 30 dias até a última importação. Tamanho do grupo, entradas e receita
 * não entram na conta.
 */
export function groupEngagement(g: GroupActivity) {
  const perDay = g.msgs30 / 30;
  const activePct = g.members ? g.talkers30 / g.members : 0;
  const status: GroupHealth = perDay >= 10 && g.talkers30 >= 10 ? "Saudável" : perDay >= 2 && g.talkers30 >= 3 ? "Atenção" : "Parado";
  const trend = g.msgsPrev30 > 0 ? (g.msgs30 - g.msgsPrev30) / g.msgsPrev30 : null;
  return { perDay, activePct, status, trend };
}
/** Do mais engajado para o menos: mais pessoas falando; empate pelo volume de mensagens. */
export const byEngagement = (a: GroupActivity, b: GroupActivity) => b.talkers30 - a.talkers30 || b.msgs30 - a.msgs30;

const GENERIC_NAME = /^(mentorad[oa]|cliente|alun[oa]|lead)$/i;
/**
 * Booking criado à mão no Mentoria Tannus ("Raio X com Fulano" nas notas) também é Raio X, e um
 * nome genérico ("Mentorado") vira o nome escrito ali.
 */
export function bookingWho(name: string | null, notes: string | null, kind: "mentoria" | "raio_x") {
  const first = (notes ?? "").split("\n")[0].trim();
  const rx = kind === "raio_x" || /^raio\s*x\b/i.test(first);
  const named = first.match(/^raio\s*x\s+com\s+(.{2,40})$/i)?.[1]?.trim();
  const generic = !name?.trim() || GENERIC_NAME.test(name.trim());
  return { kind: rx ? ("raio_x" as const) : kind, name: generic && named ? named : name };
}

/**
 * O Mentoria Tannus cria uma sessão quando confirma um booking, no mesmo horário. Para contar e
 * listar a agenda sem repetir, fica só o booking (passe só os bookings não cancelados).
 */
export function dropSessionsWithBooking<S extends { scheduled_at: string | null }>(sessions: S[], bookings: { scheduled_at: string | null }[]): S[] {
  const taken = new Set(bookings.flatMap((b) => (b.scheduled_at ? [Date.parse(b.scheduled_at)] : [])));
  return sessions.filter((s) => !s.scheduled_at || !taken.has(Date.parse(s.scheduled_at)));
}
