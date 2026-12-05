import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyId } from "@/lib/celetus/companies-resolve";
import { hasIndicationMarker, isIndicationText, isPrincipal, isPaid } from "@/lib/celetus/normalize";
import { BUSINESS_LINES, classifyProduct, dateShift, saoPauloDate } from "@/lib/business/model";
import { ALL_STAGES, STAGES, bookingWho, dropSessionsWithBooking, isActiveMentorship, isOpenApplication, contactKey, crmRules, inCrm, normalizeEmail, normalizePhone, recommendation, revenueOf, saleCategory, stageRank } from "./model";
import { expireRecoveries, pruneCrmProducts, recomputeAllContacts, syncPage } from "./sync";
import { parseIntake } from "./intake";

type Client = SupabaseClient<Database>;
const DAY = 86400000;
async function gotannus(client: Client, userId: string) {
  const id = await resolveCompanyId(client, "gotannus");
  const { data, error } = await client.rpc("has_company_access", { _company_id: id, _user_id: userId });
  if (error || !data) throw new Error("Sem acesso à Gotannus.");
  return id;
}
export const ctx = async (context: { supabase: unknown; userId: string }) => {
  const client = context.supabase as Client;
  return { client, company: await gotannus(client, context.userId) };
};
export async function pages<T>(f: (o: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let o = 0; ; o += 1000) {
    const { data, error } = await f(o);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const crmPeriodSchema = z.object({
  days: z.coerce.number().int().refine((d) => [1, 7, 30, 90].includes(d)).optional(),
  start: day.optional(),
  end: day.optional(),
});
export type CrmPeriod = z.infer<typeof crmPeriodSchema>;
export function crmRange(p: CrmPeriod, today = saoPauloDate()) {
  let start: string, end: string;
  if (p.start && p.end && p.start <= p.end) { start = p.start; end = p.end; }
  else { end = today; start = dateShift(today, -((p.days ?? 30) - 1)); }
  const len = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  return { start, end, prevStart: dateShift(start, -len), prevEnd: dateShift(start, -1) };
}
export const iso = (d: string, endOfDay = false) => `${d}T${endOfDay ? "23:59:59" : "00:00:00"}-03:00`;
const spDay = (ts: string) => saoPauloDate(new Date(ts));

export type AgendaItem = { at: string; time: string; kind: "raio_x" | "call" | "sessao"; name: string | null };
/** Calls e sessões do Mentoria Tannus no dia (São Paulo), em ordem de horário, sem as canceladas. */
export async function dayAgenda(client: Client, company: string, date: string): Promise<AgendaItem[]> {
  const [b, s] = await Promise.all([
    client.from("crm_mentoria_bookings").select("name,scheduled_at,status,notes").eq("company_id", company).gte("scheduled_at", iso(date)).lte("scheduled_at", iso(date, true)).limit(200),
    client.from("crm_mentoria_sessions").select("name,scheduled_at,status").eq("company_id", company).gte("scheduled_at", iso(date)).lte("scheduled_at", iso(date, true)).limit(200),
  ]);
  const ok = (st: string | null) => !/cancel/i.test(st ?? "");
  const time = (at: string) => new Date(at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  const bookings = (b.data ?? []).filter((x) => x.scheduled_at && ok(x.status));
  const sessions = dropSessionsWithBooking((s.data ?? []).filter((x) => x.scheduled_at && ok(x.status)), bookings);
  const items: AgendaItem[] = [
    ...bookings.map((x) => {
      const w = bookingWho(x.name, x.notes, parseIntake(x.notes).kind);
      return { at: x.scheduled_at!, time: time(x.scheduled_at!), kind: w.kind === "raio_x" ? "raio_x" as const : "call" as const, name: w.name };
    }),
    ...sessions.map((x) => ({ at: x.scheduled_at!, time: time(x.scheduled_at!), kind: "sessao" as const, name: x.name })),
  ];
  return items.sort((a, z2) => a.at.localeCompare(z2.at));
}
export const agendaLabel = (a: AgendaItem) =>
  `${a.time} ${a.kind === "raio_x" ? "Raio X" : a.kind === "sessao" ? "Sessão" : "Call"}${a.name ? ` · ${a.name.trim().split(/\s+/)[0]}` : ""}`;

type Sale = {
  product_id: string; sale_date: string; status: string; refunded_at: string | null; recipient: string | null;
  kind: string; quantity: number | null; commission_value: number | null; transaction_code: string;
  buyer_name: string | null; buyer_email: string | null; buyer_phone: string | null; campaign_id: string | null; adset_id: string | null; ad_id: string | null;
  src: string | null; src_tag: string | null; utm_source: string | null; raw: unknown;
};
const ignoredIndication = (s: Sale) =>
  hasIndicationMarker(s.raw) || [s.src, s.src_tag, s.utm_source, s.campaign_id, s.adset_id, s.ad_id].some(isIndicationText);
/** Paid revenue exactly as Visão Geral counts it. */
export const saleRevenue = (s: Sale) => (ignoredIndication(s) ? 0 : revenueOf(s));
export const isOrder = (s: Sale) => isPaid(s.status) && isPrincipal(s.kind) && Number(s.quantity ?? 1) === 1 && saleRevenue(s) > 0;

export async function loadSales(client: Client, company: string, start: string, end: string) {
  return pages<Sale>((o) =>
    client.from("celetus_sales")
      .select("product_id,sale_date,status,refunded_at,recipient,kind,quantity,commission_value,transaction_code,buyer_name,buyer_email,buyer_phone,campaign_id,adset_id,ad_id,src,src_tag,utm_source,raw")
      .eq("user_id", company).gte("sale_date", iso(start)).lte("sale_date", iso(end, true)).order("id").range(o, o + 999),
  );
}
export async function loadInvest(client: Client, company: string, start: string, end: string) {
  const [rows, taxes] = await Promise.all([
    pages<{ product_id: string; date: string; invest_manual: number | null }>((o) =>
      client.from("daily_manual_inputs").select("product_id,date,invest_manual").eq("user_id", company).gte("date", start).lte("date", end).order("id").range(o, o + 999)),
    client.from("monthly_tax_settings").select("year,month,investment_tax_rate").eq("user_id", company),
  ]);
  const tax = (d: string) => Number((taxes.data ?? []).find((t) => t.year === +d.slice(0, 4) && t.month === +d.slice(5, 7))?.investment_tax_rate ?? 0.1215);
  return rows.filter((r) => r.invest_manual != null).map((r) => ({ ...r, amount: Number(r.invest_manual) * (1 + tax(r.date)) }));
}
/** Products with their line and whether they feed the CRM (crm). */
export async function loadProducts(client: Client, company: string) {
  const [{ data }, { data: s }] = await Promise.all([
    client.from("products").select("id,name,display_name,business_line,src").eq("user_id", company),
    client.from("crm_settings").select("crm_products").eq("company_id", company).maybeSingle(),
  ]);
  const rules = crmRules(s?.crm_products);
  return new Map((data ?? []).map((p) => {
    const line = classifyProduct(p);
    return [p.id, { ...p, label: p.display_name || p.name, line, crm: inCrm(p.id, line, rules) }];
  }));
}
type Products = Awaited<ReturnType<typeof loadProducts>>;
const crmOnly = <T extends { product_id: string }>(rows: T[], products: Products) => rows.filter((r) => products.get(r.product_id)?.crm);

function summarize(sales: Sale[]) {
  let revenue = 0, orders = 0, pendingValue = 0;
  const pendingTx = new Set<string>();
  for (const s of sales) {
    revenue += saleRevenue(s);
    if (isOrder(s)) orders++;
    if (saleCategory(s.status, s.refunded_at) === "pix_pendente" && isPrincipal(s.kind) && !pendingTx.has(s.transaction_code)) {
      pendingTx.add(s.transaction_code); pendingValue += Number(s.commission_value ?? 0);
    }
  }
  return { revenue, orders, pendingValue, pendingCount: pendingTx.size };
}

function productTable(sales: Sale[], invest: { product_id: string; amount: number }[], products: Awaited<ReturnType<typeof loadProducts>>) {
  const m = new Map<string, { id: string; name: string; line: string; revenue: number; orders: number; invest: number }>();
  const get = (id: string) => {
    let r = m.get(id);
    if (!r) { const p = products.get(id); r = { id, name: p?.label ?? "Produto", line: p?.line ?? "Outros", revenue: 0, orders: 0, invest: 0 }; m.set(id, r); }
    return r;
  };
  for (const s of sales) { const v = saleRevenue(s); if (v) get(s.product_id).revenue += v; if (isOrder(s)) get(s.product_id).orders++; }
  for (const i of invest) get(i.product_id).invest += i.amount;
  return [...m.values()].filter((r) => r.revenue || r.invest).map((r) => ({
    ...r, roas: r.invest > 0 ? r.revenue / r.invest : null, cpa: r.orders > 0 && r.invest > 0 ? r.invest / r.orders : null,
    recommendation: recommendation(r.invest, r.revenue),
  })).sort((a, b) => b.revenue - a.revenue);
}

export const getCrmFunnel = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => crmPeriodSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const r = crmRange(data);
    const [allSales, allPrevSales, allInvest, allPrevInvest, products, stages, feed] = await Promise.all([
      loadSales(client, company, r.start, r.end), loadSales(client, company, r.prevStart, r.prevEnd),
      loadInvest(client, company, r.start, r.end), loadInvest(client, company, r.prevStart, r.prevEnd),
      loadProducts(client, company),
      pages<{ stage: string }>((o) => client.from("crm_contacts").select("stage").eq("company_id", company).order("id").range(o, o + 999)),
      client.from("crm_events").select("id,type,title,amount,source,occurred_at,crm_contacts(name)").eq("company_id", company).neq("type", "etapa_alterada").order("occurred_at", { ascending: false }).limit(12),
    ]);
    const todayDate = saoPauloDate();
    const [gestor, apps, todaySales, agenda] = await Promise.all([
      client.from("crm_agent_reports").select("id,title,summary,created_at").eq("company_id", company).eq("agent", "gestor").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      client.from("crm_mentoria_applications").select("status").eq("company_id", company).limit(5000),
      loadSales(client, company, todayDate, todayDate),
      dayAgenda(client, company, todayDate),
    ]);
    // "Hoje" no card do resumo: sempre o dia de hoje, qualquer que seja o período escolhido.
    const todaySum = summarize(crmOnly(todaySales, products));
    const openApps = (apps.data ?? []).filter((a) => isOpenApplication(a.status)).length;
    // Só os produtos da mentoria (Configurações do CRM > Produtos do CRM).
    const sales = crmOnly(allSales, products), prevSales = crmOnly(allPrevSales, products);
    const invest = crmOnly(allInvest, products), prevInvest = crmOnly(allPrevInvest, products);
    const cur = summarize(sales), prev = summarize(prevSales);
    const investTotal = invest.reduce((s, i) => s + i.amount, 0);
    const prevInvestTotal = prevInvest.reduce((s, i) => s + i.amount, 0);
    const daily: { date: string; revenue: number; invest: number; orders: number }[] = [];
    for (let d = r.start; d <= r.end; d = dateShift(d, 1)) daily.push({ date: d, revenue: 0, invest: 0, orders: 0 });
    const idx = new Map(daily.map((d, i) => [d.date, i]));
    for (const s of sales) { const row = daily[idx.get(spDay(s.sale_date)) ?? -1]; if (row) { row.revenue += saleRevenue(s); if (isOrder(s)) row.orders++; } }
    for (const i of invest) { const row = daily[idx.get(i.date) ?? -1]; if (row) row.invest += i.amount; }
    const counts = Object.fromEntries(ALL_STAGES.map((s) => [s, 0])) as Record<string, number>;
    for (const c of stages) counts[c.stage] = (counts[c.stage] ?? 0) + 1;
    const reached = STAGES.map((s) => ({ stage: s, count: counts[s] ?? 0, reached: stages.filter((c) => stageRank(c.stage) >= stageRank(s)).length }));
    const table = productTable(sales, invest, products);
    const lines = BUSINESS_LINES.map((line) => ({ line, revenue: table.filter((p) => p.line === line).reduce((s, p) => s + p.revenue, 0) })).filter((l) => l.revenue > 0);
    return {
      range: r,
      revenue: cur.revenue, prevRevenue: prev.revenue, invest: investTotal, prevInvest: prevInvestTotal,
      orders: cur.orders, pendingValue: cur.pendingValue, pendingCount: cur.pendingCount,
      daily, funnel: reached, lost: counts["perdido"] ?? 0, totalContacts: stages.length, lines,
      today: { revenue: todaySum.revenue, orders: todaySum.orders, agenda: agenda.map(agendaLabel) },
      feed: (feed.data ?? []).map((e) => ({ ...e, name: (e.crm_contacts as { name: string | null } | null)?.name ?? null })),
      products: table.slice(0, 8),
      gestor: gestor.data ? { ...gestor.data, summary: (Array.isArray(gestor.data.summary) ? gestor.data.summary : []) as string[] } : null,
      openApps, hasMentoria: (apps.data ?? []).length > 0,
    };
  });

const contactsSchema = z.object({
  q: z.string().max(100).optional(),
  segment: z.enum(["todos", "compradores", "recompra", "quentes", "inativos"]).optional(),
  sort: z.enum(["name", "ltv", "purchases", "score", "last_activity_at"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  origin: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  /** Pipeline: deixa de fora os ex-mentorados (continuam em Contatos). */
  pipeline: z.boolean().optional(),
});

/** Contatos com sessão ou call de mentoria (não Raio X) nos 30 dias antes ou depois de hoje. */
export async function recentMentoriaContacts(client: Client, company: string) {
  const from = new Date(Date.now() - 30 * DAY).toISOString();
  const to = new Date(Date.now() + 30 * DAY).toISOString();
  const [s, b] = await Promise.all([
    client.from("crm_mentoria_sessions").select("contact_id,status").eq("company_id", company).gte("scheduled_at", from).lte("scheduled_at", to).limit(3000),
    client.from("crm_mentoria_bookings").select("contact_id,status,name,notes").eq("company_id", company).gte("scheduled_at", from).lte("scheduled_at", to).limit(3000),
  ]);
  const ids = new Set<string>();
  for (const r of s.data ?? []) if (r.contact_id && !/cancel/i.test(r.status ?? "")) ids.add(r.contact_id);
  for (const r of b.data ?? []) if (r.contact_id && !/cancel/i.test(r.status ?? "") && bookingWho(r.name, r.notes, parseIntake(r.notes).kind).kind !== "raio_x") ids.add(r.contact_id);
  return ids;
}

/**
 * Quem está em mentoria agora: mentoria ativa no Mentoria Tannus, sessão ou call de mentoria nos
 * 30 dias antes ou depois de hoje, ou compra de mentoria nos últimos 90 dias.
 */
export async function activeMenteeIds(client: Client, company: string) {
  const [recent, { data: ments }, { data: buys }] = await Promise.all([
    recentMentoriaContacts(client, company),
    client.from("crm_mentoria_mentorships").select("contact_id,status,end_date").eq("company_id", company).limit(1000),
    client.from("crm_events").select("contact_id").eq("company_id", company).in("type", ["compra", "pagamento_mentoria"]).eq("business_line", "Mentorias")
      .gte("occurred_at", new Date(Date.now() - 90 * DAY).toISOString()).limit(1000),
  ]);
  for (const m of ments ?? []) if (m.contact_id && isActiveMentorship(m)) recent.add(m.contact_id);
  for (const b of buys ?? []) recent.add(b.contact_id);
  return recent;
}

export const listCrmContacts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => contactsSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const size = data.limit ?? 25, page = data.page ?? 1;
    let q = client.from("crm_contacts").select("id,name,email,phone,origin,stage,score,ltv,purchases,last_activity_at,first_contact_at,tags,entry_campaign", { count: "exact" }).eq("company_id", company);
    const term = data.q?.trim().replace(/[,()%]/g, " ");
    if (term) {
      const digits = term.replace(/\D/g, "");
      q = q.or([`name.ilike.%${term}%`, `email.ilike.%${term}%`, digits.length >= 4 ? `phone.ilike.%${digits}%` : null].filter(Boolean).join(","));
    }
    if (data.origin) q = q.eq("origin", data.origin);
    if (data.segment === "compradores") q = q.gte("purchases", 1);
    if (data.segment === "recompra") q = q.gte("purchases", 2);
    if (data.segment === "quentes") q = q.gte("score", 80);
    if (data.segment === "inativos") q = q.lt("last_activity_at", new Date(Date.now() - 60 * 86400000).toISOString());
    const { data: rows, count, error } = await q
      .order(data.sort ?? "last_activity_at", { ascending: data.dir === "asc", nullsFirst: false })
      .range((page - 1) * size, page * size - 1);
    if (error) throw new Error(error.message);
    const { data: origins } = await client.from("crm_contacts").select("origin").eq("company_id", company).not("origin", "is", null).limit(1000);
    let list = rows ?? [], hiddenFormerMentees = 0;
    if (data.pipeline) {
      const active = await activeMenteeIds(client, company);
      const keep = list.filter((r) => r.stage !== "mentorado" || active.has(r.id));
      hiddenFormerMentees = list.length - keep.length;
      list = keep;
    }
    return { rows: list, total: (count ?? 0) - hiddenFormerMentees, hiddenFormerMentees, page, size, origins: [...new Set((origins ?? []).map((o) => o.origin as string))].sort() };
  });

export const getCrmContact = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const [c, ev, rec] = await Promise.all([
      client.from("crm_contacts").select("*").eq("company_id", company).eq("id", data.id).maybeSingle(),
      client.from("crm_events").select("*").eq("company_id", company).eq("contact_id", data.id).order("occurred_at", { ascending: false }).limit(300),
      client.from("crm_recovery").select("*").eq("company_id", company).eq("contact_id", data.id),
    ]);
    if (!c.data) throw new Error("Contato não encontrado.");
    return { contact: c.data, events: ev.data ?? [], recoveries: rec.data ?? [] };
  });

export const updateCrmContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id: z.string().uuid(), stage: z.enum(ALL_STAGES as [string, ...string[]]).optional(), notes: z.string().max(5000).optional() }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const { data: c } = await client.from("crm_contacts").select("stage").eq("company_id", company).eq("id", data.id).maybeSingle();
    if (!c) throw new Error("Contato não encontrado.");
    const patch: { stage?: string; notes?: string } = {};
    if (data.stage) patch.stage = data.stage;
    if (data.notes !== undefined) patch.notes = data.notes;
    const { error } = await client.from("crm_contacts").update(patch).eq("company_id", company).eq("id", data.id);
    if (error) throw new Error(error.message);
    if (data.stage && data.stage !== c.stage)
      await client.from("crm_events").insert({ company_id: company, contact_id: data.id, type: "etapa_alterada", title: `Etapa alterada: ${c.stage} → ${data.stage}`, detail: "manual", source: "manual" });
    if (data.notes !== undefined)
      await client.from("crm_events").insert({ company_id: company, contact_id: data.id, type: "nota", title: "Nota atualizada", detail: data.notes.slice(0, 500), source: "manual" });
    return { ok: true };
  });

export const getCrmRecovery = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => crmPeriodSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    await expireRecoveries(client, company);
    const r = crmRange(data);
    const six = new Date(Date.now() - 183 * 86400000).toISOString();
    const [all, open, settings] = await Promise.all([
      pages<{ status: string; amount: number; pending_at: string }>((o) => client.from("crm_recovery").select("status,amount,pending_at").eq("company_id", company).gte("pending_at", six).order("id").range(o, o + 999)),
      client.from("crm_recovery").select("id,product_name,amount,customer_amount,pending_at,status,crm_contacts(id,name,phone,email)").eq("company_id", company).eq("status", "aberto").order("pending_at", { ascending: false }).limit(200),
      client.from("crm_settings").select("recovery_template").eq("company_id", company).maybeSingle(),
    ]);
    const inPeriod = all.filter((x) => x.pending_at >= iso(r.start) && x.pending_at <= iso(r.end, true));
    const sum = (a: typeof all) => a.reduce((s, x) => s + Number(x.amount), 0);
    const recovered = inPeriod.filter((x) => x.status === "recuperado");
    const closed = inPeriod.filter((x) => x.status !== "aberto");
    return {
      range: r,
      pending: { value: sum(inPeriod), count: inPeriod.length },
      unpaid6m: { value: sum(all.filter((x) => x.status === "perdido")), count: all.filter((x) => x.status === "perdido").length },
      recovered: { value: sum(recovered), count: recovered.length },
      rate: closed.length ? recovered.length / closed.length : null,
      open: (open.data ?? []).map((o) => ({ ...o, contact: o.crm_contacts as { id: string; name: string | null; phone: string | null; email: string | null } | null })),
      template: settings.data?.recovery_template ?? DEFAULT_TEMPLATE,
    };
  });
export const DEFAULT_TEMPLATE = "Oi {nome}! Vi que seu pedido de {produto} ({valor}) ficou pendente. Posso te ajudar a finalizar?";

export const getCrmCampaigns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => crmPeriodSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const r = crmRange(data);
    const [allSales, allInvest, products] = await Promise.all([loadSales(client, company, r.start, r.end), loadInvest(client, company, r.start, r.end), loadProducts(client, company)]);
    const sales = crmOnly(allSales, products), invest = crmOnly(allInvest, products);
    const paid = sales.filter((s) => saleRevenue(s) > 0);
    const keys = new Set<string>();
    for (const s of paid) { const k = contactKey(normalizePhone(s.buyer_phone), normalizeEmail(s.buyer_email)); if (k) keys.add(k); }
    const stageByKey = new Map<string, string>();
    const keyList = [...keys];
    for (let i = 0; i < keyList.length; i += 150) {
      const { data: cs } = await client.from("crm_contacts").select("contact_key,stage").eq("company_id", company).in("contact_key", keyList.slice(i, i + 150));
      for (const c of cs ?? []) stageByKey.set(c.contact_key, c.stage);
    }
    const group = (field: "campaign_id" | "ad_id") => {
      const m = new Map<string, { id: string; revenue: number; orders: number; buyers: Set<string>; raioX: number; mentoria: number }>();
      for (const s of paid) {
        const id = s[field] || "(sem identificação)";
        let g = m.get(id); if (!g) { g = { id, revenue: 0, orders: 0, buyers: new Set(), raioX: 0, mentoria: 0 }; m.set(id, g); }
        g.revenue += saleRevenue(s); if (isOrder(s)) g.orders++;
        const k = contactKey(normalizePhone(s.buyer_phone), normalizeEmail(s.buyer_email));
        if (k && !g.buyers.has(k)) {
          g.buyers.add(k); const st = stageByKey.get(k) ?? "";
          if (stageRank(st) >= stageRank("raio_x")) g.raioX++;
          if (st === "mentorado") g.mentoria++;
        }
      }
      return [...m.values()].map((g) => ({ id: g.id, revenue: g.revenue, orders: g.orders, buyers: g.buyers.size, raioX: g.raioX, mentoria: g.mentoria })).sort((a, b) => b.revenue - a.revenue);
    };
    return { range: r, byProduct: productTable(sales, invest, products), byCampaign: group("campaign_id"), byAd: group("ad_id") };
  });

export const getCrmSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { client, company } = await ctx(context);
    const [s, p] = await Promise.all([
      client.from("crm_settings").select("*").eq("company_id", company).maybeSingle(),
      client.from("products").select("id,name,display_name,business_line,is_active").eq("user_id", company).order("name"),
    ]);
    const rules = crmRules(s.data?.crm_products);
    return {
      template: s.data?.recovery_template ?? DEFAULT_TEMPLATE, lastSync: s.data?.last_sync_at ?? null,
      products: (p.data ?? []).map((x) => ({ ...x, crm: inCrm(x.id, classifyProduct(x), rules) })),
      mentoriaToken: s.data?.mentoria_token ?? null, mentoriaLastAt: s.data?.mentoria_last_received_at ?? null,
      mentoriaLastCounts: (s.data?.mentoria_last_counts ?? null) as Record<string, number> | null,
    };
  });

export const saveCrmTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ template: z.string().min(1).max(1000) }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const { error } = await client.from("crm_settings").upsert({ company_id: company, recovery_template: data.template }, { onConflict: "company_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setProductLine = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ productId: z.string().uuid(), line: z.enum(BUSINESS_LINES) }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const { error } = await client.from("products").update({ business_line: data.line }).eq("id", data.productId).eq("user_id", company);
    if (error) throw new Error(error.message);
    await client.from("crm_events").update({ business_line: data.line }).eq("company_id", company).eq("product_id", data.productId);
    return { ok: true };
  });

/**
 * Liga ou desliga um produto no CRM. Ao desligar, os eventos e recuperações dele
 * saem do CRM e somem os contatos que ficaram sem nada (as vendas continuam no Hub).
 * Ao ligar, o histórico entra com "Sincronizar agora".
 */
export const setCrmProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ productId: z.string().uuid(), include: z.boolean() }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const { data: s } = await client.from("crm_settings").select("crm_products").eq("company_id", company).maybeSingle();
    const rules = { ...crmRules(s?.crm_products), [data.productId]: data.include };
    const { error } = await client.from("crm_settings").upsert({ company_id: company, crm_products: rules }, { onConflict: "company_id" });
    if (error) throw new Error(error.message);
    const removed = data.include ? null : await pruneCrmProducts(client, company, [data.productId]);
    return { ok: true, removed };
  });

/** Tira do CRM tudo o que veio de produtos fora do CRM (limpeza geral). */
export const pruneCrmScope = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { client, company } = await ctx(context);
    const products = await loadProducts(client, company);
    const out = [...products.values()].filter((p) => !p.crm).map((p) => p.id);
    return pruneCrmProducts(client, company, out);
  });

export const runCrmSyncPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ offset: z.number().int().min(0) }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const res = await syncPage(client, company, data.offset);
    if (res.done) {
      await recomputeAllContacts(client, company);
      await expireRecoveries(client, company);
      await client.from("crm_settings").upsert({ company_id: company, last_sync_at: new Date().toISOString() }, { onConflict: "company_id" });
    }
    return res;
  });
