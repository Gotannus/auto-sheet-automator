// Lê os dados do Hub para os agentes Financeiro, Growth, Grupo e Marketing e guarda o relatório
// em crm_agent_reports. O texto sai de ./agents (puro).
import { isPrincipal, isProducer } from "@/lib/celetus/normalize";
import { dateShift, saoPauloDate } from "@/lib/business/model";
import { bookingWho, byEngagement, contactKey, groupEngagement, normalizeEmail, normalizePhone, saleCategory, stageRank } from "./model";
import { ctx, iso, isOrder, loadInvest, loadProducts, loadSales, pages, saleRevenue } from "./crm.functions";
import { financeiroReport, growthReport, grupoReport, marketingReport, saleOrigin, type Report } from "./agents";
import { parseIntake } from "./intake";

type Client = Awaited<ReturnType<typeof ctx>>["client"];
type Sale = Awaited<ReturnType<typeof loadSales>>[number];
const DAY = 86400000;
const spDay = (ts: string) => saoPauloDate(new Date(ts));
const sum = (rows: Sale[]) => ({ revenue: rows.reduce((a, s) => a + saleRevenue(s), 0), orders: rows.filter((s) => isOrder(s)).length });
const total = (rows: { amount: number }[]) => rows.reduce((a, r) => a + r.amount, 0);
const RAIO_X = "Raio X", MENTORIAS = "Mentorias";

async function save(client: Client, company: string, agent: string, r: Report, start: string, end: string) {
  const { data, error } = await client.from("crm_agent_reports").insert({
    company_id: company, agent, title: r.title, summary: r.summary, body_markdown: r.body, period_start: start, period_end: end,
  }).select("id").single();
  if (error) throw new Error(error.message);
  return { id: data.id };
}

async function lastInvestDate(client: Client, company: string) {
  const { data } = await client.from("daily_manual_inputs").select("date").eq("user_id", company).gt("invest_manual", 0).order("date", { ascending: false }).limit(1);
  return data?.[0]?.date ?? null;
}

/** Etapa atual dos contatos (em lotes), por id ou por contact_key. */
async function stagesBy(client: Client, company: string, field: "id" | "contact_key", keys: string[]) {
  const out = new Map<string, string>();
  for (let i = 0; i < keys.length; i += 150) {
    const { data } = await client.from("crm_contacts").select("id,contact_key,stage").eq("company_id", company).in(field, keys.slice(i, i + 150));
    for (const c of data ?? []) out.set(field === "id" ? c.id : c.contact_key, c.stage);
  }
  return out;
}

// ------------------------------------------------------------------ Financeiro (todas as linhas)
export async function buildFinanceiroReport(client: Client, company: string) {
  const today = saoPauloDate();
  const monthStart = `${today.slice(0, 8)}01`;
  const prevEnd = dateShift(monthStart, -1);
  const prevStart = `${prevEnd.slice(0, 8)}01`;
  const dayN = Number(today.slice(8, 10));
  const daysInMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
  const prevSameEnd = [dateShift(prevStart, dayN - 1), prevEnd].sort()[0];
  const week = dateShift(today, -6);
  const [products, sales, invest, lastDate, expenses] = await Promise.all([
    loadProducts(client, company),
    loadSales(client, company, prevStart, today),
    loadInvest(client, company, monthStart, today),
    lastInvestDate(client, company),
    pages<{ amount: number | null }>((o) => client.from("monthly_expenses_items").select("amount").eq("user_id", company)
      .gte("date", monthStart).lte("date", `${today.slice(0, 8)}${String(daysInMonth).padStart(2, "0")}`).order("id").range(o, o + 999)),
  ]);
  const at = (s: Sale) => spDay(s.sale_date);
  const month = sales.filter((s) => at(s) >= monthStart);
  const prevSame = sales.filter((s) => at(s) >= prevStart && at(s) <= prevSameEnd);
  const prevAll = sales.filter((s) => at(s) >= prevStart && at(s) <= prevEnd);
  const lines = new Map<string, { line: string; revenue: number; prev: number }>();
  const line = (s: Sale) => products.get(s.product_id)?.line ?? "Outros";
  const get = (l: string) => lines.get(l) ?? lines.set(l, { line: l, revenue: 0, prev: 0 }).get(l)!;
  for (const s of month) get(line(s)).revenue += saleRevenue(s);
  for (const s of prevSame) get(line(s)).prev += saleRevenue(s);
  // Reembolso pela data do reembolso (ou da venda); pix pendente pela data da venda. Uma vez por transação.
  const refunds = new Map<string, number>(), pending = new Map<string, number>();
  for (const s of sales) {
    const cat = saleCategory(s.status, s.refunded_at);
    if (cat === "reembolso" && spDay(s.refunded_at ?? s.sale_date) >= week && isProducer(s.recipient))
      refunds.set(s.transaction_code, (refunds.get(s.transaction_code) ?? 0) + Number(s.commission_value ?? 0));
    if (cat === "pix_pendente" && at(s) >= week && isPrincipal(s.kind) && !pending.has(s.transaction_code))
      pending.set(s.transaction_code, Number(s.commission_value ?? 0));
  }
  const sumMap = (m: Map<string, number>) => [...m.values()].reduce((a, v) => a + v, 0);
  const report = financeiroReport({
    today, daysInMonth,
    yesterday: sum(sales.filter((s) => at(s) === dateShift(today, -1))),
    month: sum(month), prevMonthSame: sum(prevSame), prevMonthTotal: sum(prevAll).revenue,
    lines: [...lines.values()],
    refunds7: { count: refunds.size, value: sumMap(refunds) },
    pending7: { count: pending.size, value: sumMap(pending) },
    invest: { month: total(invest), lastDate },
    expenses: { month: expenses.reduce((a, e) => a + Number(e.amount ?? 0), 0), count: expenses.length },
  });
  return save(client, company, "financeiro", report, monthStart, today);
}

// ------------------------------------------------------------------ Growth (produtos da mentoria)
export async function buildGrowthReport(client: Client, company: string) {
  const today = saoPauloDate();
  const end = dateShift(today, -1), start = dateShift(end, -6);
  const pEnd = dateShift(start, -1), pStart = dateShift(start, -7);
  const count = (from: string, to: string) => client.from("crm_contacts").select("id", { count: "exact", head: true })
    .eq("company_id", company).gte("first_contact_at", iso(from)).lte("first_contact_at", iso(to, true));
  const [products, allSales, events, newCur, newPrev, bookings] = await Promise.all([
    loadProducts(client, company),
    loadSales(client, company, pStart, end),
    pages<{ contact_id: string; business_line: string | null; occurred_at: string }>((o) => client.from("crm_events").select("contact_id,business_line,occurred_at")
      .eq("company_id", company).eq("type", "compra").gte("occurred_at", iso(dateShift(today, -60))).order("id").range(o, o + 999)),
    count(start, end), count(pStart, pEnd),
    client.from("crm_mentoria_bookings").select("contact_id,name,notes,status,external_created_at").eq("company_id", company).gte("external_created_at", iso(pStart)).lte("external_created_at", iso(end, true)).limit(1000),
  ]);
  const sales = allSales.filter((s) => products.get(s.product_id)?.crm);
  const inWeek = (d: string, prev = false) => (prev ? d >= pStart && d <= pEnd : d >= start && d <= end);
  const kind = (l: string | null) => (l === RAIO_X ? "raioX" : l === MENTORIAS ? "mentoria" : "entrada");
  const people = (prev: boolean, k?: string) => new Set(events.filter((e) => inWeek(spDay(e.occurred_at), prev) && (!k || kind(e.business_line) === k)).map((e) => e.contact_id)).size;
  const pair = (k?: string) => ({ cur: people(false, k), prev: people(true, k) });
  const buyers = [...new Set(events.filter((e) => inWeek(spDay(e.occurred_at))).map((e) => e.contact_id))];
  const returning = new Set<string>();
  for (let i = 0; i < buyers.length; i += 150) {
    const { data } = await client.from("crm_events").select("contact_id").eq("company_id", company).eq("type", "compra")
      .in("contact_id", buyers.slice(i, i + 150)).lt("occurred_at", iso(start)).limit(1000);
    for (const r of data ?? []) returning.add(r.contact_id);
  }
  const stages = await stagesBy(client, company, "id", [...new Set([...events.map((e) => e.contact_id), ...(bookings.data ?? []).map((b) => b.contact_id)].filter(Boolean))] as string[]);
  const since = (days: number, k: string) => new Set(events.filter((e) => kind(e.business_line) === k && spDay(e.occurred_at) >= dateShift(today, -days)).map((e) => e.contact_id));
  const entry60 = [...since(60, "entrada")];
  const calls = (prev: boolean) => (bookings.data ?? []).filter((b) => b.external_created_at && !/cancel/i.test(b.status ?? "") && inWeek(spDay(b.external_created_at), prev)
    && stages.get(b.contact_id ?? "") !== "mentorado" && bookingWho(b.name, b.notes, parseIntake(b.notes).kind).kind !== "raio_x").length;
  const week = sales.filter((s) => inWeek(spDay(s.sale_date))), prevWeek = sales.filter((s) => inWeek(spDay(s.sale_date), true));
  const byProduct = new Map<string, { name: string; revenue: number; orders: number }>();
  for (const s of week) {
    const p = byProduct.get(s.product_id) ?? byProduct.set(s.product_id, { name: products.get(s.product_id)?.label ?? "Produto", revenue: 0, orders: 0 }).get(s.product_id)!;
    p.revenue += saleRevenue(s); if (isOrder(s)) p.orders++;
  }
  const report = growthReport({
    start, end,
    revenue: { cur: sum(week).revenue, prev: sum(prevWeek).revenue }, orders: { cur: sum(week).orders, prev: sum(prevWeek).orders },
    newContacts: { cur: newCur.count ?? 0, prev: newPrev.count ?? 0 },
    buyers: pair(), newBuyers: buyers.filter((b) => !returning.has(b)).length, returningBuyers: buyers.filter((b) => returning.has(b)).length,
    entrada: pair("entrada"), raioX: pair("raioX"), mentoria: pair("mentoria"), calls: { cur: calls(false), prev: calls(true) },
    conversion60: { entry: entry60.length, reachedRaioX: entry60.filter((id) => stageRank(stages.get(id) ?? "") >= stageRank("raio_x")).length },
    openLowTicket: [...since(30, "entrada")].filter((id) => stageRank(stages.get(id) ?? "") < stageRank("raio_x") && stages.get(id) !== "perdido").length,
    openRaioX: [...since(45, "raioX")].filter((id) => stages.get(id) === "raio_x").length,
    topProducts: [...byProduct.values()].filter((p) => p.revenue > 0).sort((a, b) => b.revenue - a.revenue),
  });
  return save(client, company, "growth", report, start, end);
}

// ------------------------------------------------------------------ Grupos
export type GroupMember = { id: string; group_id: string; contact_id: string | null; display_name: string | null; phone: string | null; joined_at: string | null; left_at: string | null; messages: number; last_message_at: string | null };
/** Grupos com o engajamento dos 30 dias até a última importação, do mais engajado para o menos. */
export async function loadGroups(client: Client, company: string) {
  const { data: groups } = await client.from("crm_groups").select("id,name,link,last_import_at,created_at").eq("company_id", company).order("name");
  const members = await pages<GroupMember>((o) =>
    client.from("crm_group_members").select("id,group_id,contact_id,display_name,phone,joined_at,left_at,messages,last_message_at").eq("company_id", company).order("id").range(o, o + 999));
  const cids = [...new Set(members.map((m) => m.contact_id).filter(Boolean))] as string[];
  const purchases = new Map<string, number>();
  for (let i = 0; i < cids.length; i += 150) {
    const { data: cs } = await client.from("crm_contacts").select("id,purchases").eq("company_id", company).in("id", cids.slice(i, i + 150));
    for (const c of cs ?? []) purchases.set(c.id, c.purchases);
  }
  const now = Date.now();
  // Engajamento nos 30 dias até a última importação (a conversa exportada é uma foto daquele momento).
  const countMsgs = async (groupId: string, from: number, to: number) => {
    const { count } = await client.from("crm_group_messages").select("id", { count: "exact", head: true })
      .eq("company_id", company).eq("group_id", groupId).gt("sent_at", new Date(from).toISOString()).lte("sent_at", new Date(to).toISOString());
    return count ?? 0;
  };
  const cards = (await Promise.all((groups ?? []).map(async (g) => {
    const ref = g.last_import_at ? Math.min(now, Date.parse(g.last_import_at)) : now;
    const ms = members.filter((m) => m.group_id === g.id && !m.left_at);
    const talkers30 = ms.filter((m) => m.last_message_at && Date.parse(m.last_message_at) > ref - 30 * DAY).length;
    const [msgs30, msgsPrev30] = await Promise.all([countMsgs(g.id, ref - 30 * DAY, ref), countMsgs(g.id, ref - 60 * DAY, ref - 30 * DAY)]);
    const act = { members: ms.length, talkers30, msgs30, msgsPrev30 };
    return { ...g, ...act, ...groupEngagement(act), ref };
  }))).sort(byEngagement);
  return { cards, members, purchases, now };
}

export async function buildGrupoReport(client: Client, company: string) {
  const today = saoPauloDate();
  const { cards, members, purchases } = await loadGroups(client, company);
  const bought = (m: GroupMember) => !!m.contact_id && (purchases.get(m.contact_id) ?? 0) > 0;
  const report = grupoReport({
    today,
    groups: cards.map((g) => {
      const ms = members.filter((m) => m.group_id === g.id);
      const active = ms.filter((m) => !m.left_at);
      const recent = (ts: string | null) => !!ts && Date.parse(ts) > g.ref - 7 * DAY;
      return {
        name: g.name, members: g.members, talkers30: g.talkers30, msgs30: g.msgs30, perDay: g.perDay, status: g.status, trend: g.trend,
        lastImportAt: g.last_import_at, joined7: ms.filter((m) => recent(m.joined_at)).length, left7: ms.filter((m) => recent(m.left_at)).length,
        buyers: active.filter(bought).length,
        quiet60: active.filter((m) => !bought(m) && (!m.last_message_at || g.ref - Date.parse(m.last_message_at) > 60 * DAY)).length,
      };
    }),
  });
  return save(client, company, "grupo", report, dateShift(today, -29), today);
}

// ------------------------------------------------------------------ Marketing (produtos da mentoria)
export async function buildMarketingReport(client: Client, company: string) {
  const today = saoPauloDate();
  const end = dateShift(today, -1), start = dateShift(end, -6);
  const pStart = dateShift(start, -7);
  const [products, allSales, allInvest, lastDate, posts] = await Promise.all([
    loadProducts(client, company),
    loadSales(client, company, pStart, end),
    loadInvest(client, company, start, end),
    lastInvestDate(client, company),
    pages<{ status: string; created_at: string; posted_at: string | null }>((o) => client.from("crm_content_posts").select("status,created_at,posted_at").eq("company_id", company).order("id").range(o, o + 999)),
  ]);
  const sales = allSales.filter((s) => products.get(s.product_id)?.crm && saleRevenue(s) > 0);
  const week = sales.filter((s) => spDay(s.sale_date) >= start);
  const prev = sales.filter((s) => spDay(s.sale_date) < start);
  const key = (s: Sale) => contactKey(normalizePhone(s.buyer_phone), normalizeEmail(s.buyer_email));
  const stages = await stagesBy(client, company, "contact_key", [...new Set(week.map(key).filter(Boolean))] as string[]);
  const origins = new Map<string, { label: string; orders: number; revenue: number; buyers: Set<string>; advanced: number; byProduct: Map<string, number> }>();
  for (const s of week) {
    const label = saleOrigin(s);
    const o = origins.get(label) ?? origins.set(label, { label, orders: 0, revenue: 0, buyers: new Set(), advanced: 0, byProduct: new Map() }).get(label)!;
    o.revenue += saleRevenue(s); o.byProduct.set(s.product_id, (o.byProduct.get(s.product_id) ?? 0) + saleRevenue(s)); if (isOrder(s)) o.orders++;
    const k = key(s);
    if (k && !o.buyers.has(k)) { o.buyers.add(k); if (stageRank(stages.get(k) ?? "") >= stageRank("raio_x")) o.advanced++; }
  }
  const generated = posts.filter((p) => p.status === "gerado");
  const oldest = generated.map((p) => p.created_at).sort()[0];
  const report = marketingReport({
    start, end,
    revenue: { cur: sum(week).revenue, prev: sum(prev).revenue },
    origins: [...origins.values()].map(({ byProduct, ...o }) => {
      const top = [...byProduct.entries()].sort((a, b) => b[1] - a[1])[0];
      return { ...o, buyers: o.buyers.size, product: o.label !== "sem origem" && top ? products.get(top[0])?.label : undefined };
    }).sort((a, b) => b.revenue - a.revenue),
    invest: { week: total(allInvest.filter((i) => products.get(i.product_id)?.crm)), lastDate },
    content: {
      generated: generated.length, oldestGeneratedDays: oldest ? Math.floor((Date.now() - Date.parse(oldest)) / DAY) : null,
      posted7: posts.filter((p) => p.posted_at && Date.now() - Date.parse(p.posted_at) <= 7 * DAY).length,
      postedTotal: posts.filter((p) => p.status === "postado" || p.status === "deu_bom").length,
      good: posts.filter((p) => p.status === "deu_bom").length,
    },
  });
  return save(client, company, "marketing", report, start, end);
}
