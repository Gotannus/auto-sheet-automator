// CRM sync: turns celetus_sales rows (Celetus + Hotmart) into contacts, events
// and recoveries. Batched per page and idempotent (unique external_ref / contact_key).
// Works with either the user's RLS client (backfill) or the service client (webhook).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isOrderbump, isProducer } from "@/lib/celetus/normalize";
import {
  STAGE_LABEL,
  autoStage,
  contactKey,
  countsAsActivity,
  crmRules,
  inCrm,
  inferLine,
  nextStage,
  normalizeEmail,
  normalizePhone,
  revenueOf,
  saleCategory,
  mentoriaStage,
  scoreContact,
  stageRank,
  stageReachedAt,
} from "./model";
import { parseIntake } from "./intake";
import { classifyProduct } from "@/lib/business/model";

type Client = SupabaseClient<Database>;
type Tables = Database["public"]["Tables"];
export const SALE_SELECT =
  "id,product_id,product_name,sale_date,status,refunded_at,recipient,kind,quantity,commission_value,gross_value,buyer_name,buyer_email,buyer_phone,transaction_code,line_item_code,utm_source,campaign_id,adset_id,ad_id,hm:raw->data->purchase->>transaction";
export type SaleRow = {
  id: string; product_id: string; product_name: string | null; sale_date: string; status: string; refunded_at: string | null;
  recipient: string | null; kind: string; quantity: number | null; commission_value: number | null; gross_value: number | null;
  buyer_name: string | null; buyer_email: string | null; buyer_phone: string | null; transaction_code: string; line_item_code: string;
  utm_source: string | null; campaign_id: string | null; adset_id: string | null; ad_id: string | null; hm: string | null;
};
export type SyncCounts = { read: number; created: number; updated: number; events: number };
export type SyncOpts = { realtime?: boolean };
const RECOVERY_DAYS = 7;

export const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
async function all<T>(f: (o: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let o = 0; ; o += 1000) {
    const { data, error } = await f(o);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

/** Fills products.business_line only where it is empty. */
export async function fillBusinessLines(client: Client, companyId: string) {
  const { data } = await client.from("products").select("id,name").eq("user_id", companyId).is("business_line", null);
  for (const p of data ?? []) {
    await client.from("products").update({ business_line: inferLine(p.name) }).eq("id", p.id).eq("user_id", companyId);
  }
  return data?.length ?? 0;
}

// ---------------------------------------------------------------- contacts
export type Candidate = { phone: string | null; email: string | null; name: string | null; origin: string | null };
// Origens que o sistema põe sozinho. A origem que a pessoa declara (Grupo gratuito, YouTube...) passa por cima delas.
const AUTO_ORIGINS = new Set(["Celetus", "Hotmart", "Mentoria Tannus"]);
type Slot = { id?: string; key: string; phone: string | null; email: string | null; name: string | null; origin: string | null; isNew: boolean; dirty: boolean };

/**
 * Resolves many people to contacts at once (phone first, then email), creating
 * the missing ones and filling empty phone/email/name in bulk.
 */
export async function resolveContacts(client: Client, companyId: string, cands: Candidate[]) {
  const phones = [...new Set(cands.map((c) => c.phone).filter(Boolean))] as string[];
  const emails = [...new Set(cands.map((c) => c.email).filter(Boolean))] as string[];
  const byPhone = new Map<string, Slot>(), byEmail = new Map<string, Slot>();
  const sel = "id,contact_key,phone,email,name,origin";
  const load = async (col: "phone" | "email", vals: string[]) => {
    for (const part of chunk(vals, 150)) {
      const { data, error } = await client.from("crm_contacts").select(sel).eq("company_id", companyId).in(col, part);
      if (error) throw new Error(error.message);
      for (const c of data ?? []) {
        const s: Slot = { id: c.id, key: c.contact_key, phone: c.phone, email: c.email, name: c.name, origin: c.origin, isNew: false, dirty: false };
        if (c.phone && !byPhone.has(c.phone)) byPhone.set(c.phone, s);
        if (c.email && !byEmail.has(c.email)) byEmail.set(c.email, s);
      }
    }
  };
  await load("phone", phones);
  await load("email", emails);

  const slots = new Set<Slot>();
  for (const c of cands) {
    const key = contactKey(c.phone, c.email);
    if (!key) continue;
    let s = (c.phone && byPhone.get(c.phone)) || (c.email && byEmail.get(c.email)) || null;
    if (!s) {
      s = { key, phone: c.phone, email: c.email, name: c.name, origin: c.origin, isNew: true, dirty: false };
    } else {
      if (!s.phone && c.phone) { s.phone = c.phone; s.dirty = true; }
      if (!s.email && c.email) { s.email = c.email; s.dirty = true; }
      if (!s.name && c.name) { s.name = c.name; s.dirty = true; }
      if (c.origin && !AUTO_ORIGINS.has(c.origin) && (!s.origin || AUTO_ORIGINS.has(s.origin))) { s.origin = c.origin; s.dirty = true; }
    }
    if (s.phone) byPhone.set(s.phone, s);
    if (s.email) byEmail.set(s.email, s);
    slots.add(s);
  }
  const fresh = [...slots].filter((s) => s.isNew);
  for (const part of chunk(fresh, 500)) {
    const { data, error } = await client.from("crm_contacts")
      .upsert(part.map((s) => ({ company_id: companyId, contact_key: s.key, name: s.name, email: s.email, phone: s.phone, origin: s.origin })), { onConflict: "company_id,contact_key" })
      .select("id,contact_key");
    if (error) throw new Error(error.message);
    const ids = new Map((data ?? []).map((r) => [r.contact_key, r.id]));
    for (const s of part) s.id = ids.get(s.key);
  }
  const dirty = [...slots].filter((s) => !s.isNew && s.dirty && s.id);
  for (const part of chunk(dirty, 500)) {
    const { error } = await client.from("crm_contacts")
      .upsert(part.map((s) => ({ id: s.id!, company_id: companyId, contact_key: s.key, name: s.name, email: s.email, phone: s.phone, origin: s.origin })), { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  return {
    find: (phone: string | null, email: string | null) => ((phone && byPhone.get(phone)) || (email && byEmail.get(email)) || null)?.id ?? null,
    created: fresh.filter((s) => s.id).length,
  };
}

// ------------------------------------------------------------------- sales
export async function syncSales(client: Client, companyId: string, rows: SaleRow[], opts: SyncOpts = {}): Promise<SyncCounts> {
  const counts: SyncCounts = { read: rows.length, created: 0, updated: 0, events: 0 };
  const usable = rows
    .filter((r) => !r.recipient || isProducer(r.recipient))
    .map((r) => {
      const phone = normalizePhone(r.buyer_phone);
      const email = normalizeEmail(r.buyer_email);
      return { r, phone, email, key: contactKey(phone, email), cat: saleCategory(r.status, r.refunded_at) };
    })
    .filter((x) => x.key && x.cat)
    .sort((a, b) => a.r.sale_date.localeCompare(b.r.sale_date));
  if (!usable.length) return counts;

  const [{ data: products }, { data: settings }] = await Promise.all([
    client.from("products").select("id,name,display_name,business_line,src").eq("user_id", companyId),
    client.from("crm_settings").select("crm_products").eq("company_id", companyId).maybeSingle(),
  ]);
  const rules = crmRules(settings?.crm_products);
  const prod = new Map((products ?? []).map((p) => {
    const line = classifyProduct(p);
    return [p.id, { name: p.display_name || p.name, line, crm: inCrm(p.id, line, rules) }];
  }));
  // Só vendas dos produtos da mentoria viram contato, evento e recuperação.
  const scoped = usable.filter((x) => prod.get(x.r.product_id)?.crm);
  usable.length = 0;
  usable.push(...scoped);
  if (!usable.length) return counts;

  const res = await resolveContacts(client, companyId, usable.map((x) => ({
    phone: x.phone, email: x.email, name: x.r.buyer_name, origin: x.r.utm_source || (x.r.hm ? "Hotmart" : "Celetus"),
  })));
  counts.created = res.created;

  // Customer price of a pending order = sum of gross_value of its pending producer lines.
  const grossByTx = new Map<string, number>();
  for (const x of usable) if (x.cat === "pix_pendente") grossByTx.set(x.r.transaction_code, (grossByTx.get(x.r.transaction_code) ?? 0) + Number(x.r.gross_value ?? 0));

  const events: Tables["crm_events"]["Insert"][] = [];
  const recs = new Map<string, Tables["crm_recovery"]["Insert"]>();
  const touched = new Set<string>();
  for (const x of usable) {
    const cid = res.find(x.phone, x.email);
    if (!cid) continue;
    touched.add(cid);
    const p = prod.get(x.r.product_id);
    const pname = p?.name ?? x.r.product_name ?? "Produto";
    const title =
      x.cat === "compra" ? `Comprou ${pname}${isOrderbump(x.r.kind) ? " (order bump)" : ""}` :
      x.cat === "pix_pendente" ? `Gerou pedido pendente de ${pname}` :
      x.cat === "reembolso" ? `Reembolso de ${pname}` : `Pedido cancelado: ${pname}`;
    events.push({
      company_id: companyId, contact_id: cid, type: x.cat!, title,
      detail: [x.r.status, x.r.campaign_id].filter(Boolean).join(" · ") || null,
      amount: x.cat === "compra" ? revenueOf(x.r) : Number(x.r.commission_value ?? 0),
      source: x.r.hm ? "hotmart" : "celetus", occurred_at: x.r.sale_date,
      external_ref: `${x.r.transaction_code}:${x.r.line_item_code}`,
      product_id: x.r.product_id, business_line: p?.line ?? null, transaction_code: x.r.transaction_code,
    });
    if (x.cat === "pix_pendente" && !isOrderbump(x.r.kind) && !recs.has(x.r.transaction_code)) {
      const gross = grossByTx.get(x.r.transaction_code) ?? 0;
      recs.set(x.r.transaction_code, {
        company_id: companyId, contact_id: cid, product_id: x.r.product_id, product_name: pname,
        amount: Number(x.r.commission_value ?? 0), customer_amount: gross > 0 ? gross : null,
        external_ref: x.r.transaction_code, pending_at: x.r.sale_date,
      });
    }
  }
  // Same external_ref may appear twice within one page; keep the last.
  const evUnique = [...new Map(events.map((e) => [e.external_ref!, e])).values()];
  for (const part of chunk(evUnique, 500)) {
    const { error } = await client.from("crm_events").upsert(part, { onConflict: "company_id,external_ref" });
    if (error) throw new Error(error.message);
    counts.events += part.length;
  }
  // Status/recovered_at are not in the payload, so a re-run never resets them.
  for (const part of chunk([...recs.values()], 500)) {
    const { error } = await client.from("crm_recovery").upsert(part, { onConflict: "company_id,external_ref" });
    if (error) throw new Error(error.message);
  }
  const recomputed = await recomputeContacts(client, companyId, [...touched], opts);
  counts.updated = Math.max(0, recomputed - counts.created);
  return counts;
}

/**
 * Recalculates LTV, purchases, stage, score, dates, entry campaign and
 * recoveries for many contacts in bulk. Automatic stage-change events are only
 * written in real time (webhooks/integrations), never during a backfill.
 */
export async function recomputeContacts(client: Client, companyId: string, ids: string[], opts: SyncOpts = {}) {
  let n = 0;
  type Ev = { contact_id: string; type: string; amount: number | null; occurred_at: string; business_line: string | null; product_id: string | null; transaction_code: string | null; detail: string | null };
  for (const part of chunk(ids, 150)) {
    type Status = { contact_id: string; status: string | null };
    type Booking = Status & { name: string | null; notes: string | null };
    const [{ data: contacts }, events, { data: recs }, ments, sess, books] = await Promise.all([
      client.from("crm_contacts").select("id,contact_key,stage,entry_campaign").eq("company_id", companyId).in("id", part),
      all<Ev>((o) => client.from("crm_events").select("contact_id,type,amount,occurred_at,business_line,product_id,transaction_code,detail")
        .eq("company_id", companyId).in("contact_id", part).neq("type", "etapa_alterada").order("occurred_at").order("id").range(o, o + 999)),
      client.from("crm_recovery").select("id,contact_id,product_id,pending_at,external_ref").eq("company_id", companyId).eq("status", "aberto").in("contact_id", part),
      all<Status>((o) => client.from("crm_mentoria_mentorships").select("contact_id,status").eq("company_id", companyId).in("contact_id", part).order("id").range(o, o + 999)),
      all<Status>((o) => client.from("crm_mentoria_sessions").select("contact_id,status").eq("company_id", companyId).in("contact_id", part).order("id").range(o, o + 999)),
      all<Booking>((o) => client.from("crm_mentoria_bookings").select("contact_id,status,name,notes").eq("company_id", companyId).in("contact_id", part).order("id").range(o, o + 999)),
    ]);
    const evBy = new Map<string, Ev[]>();
    for (const e of events) (evBy.get(e.contact_id) ?? evBy.set(e.contact_id, []).get(e.contact_id)!).push(e);
    // Quem teve mentoria, sessão ou call de mentoria no Mentoria Tannus chegou em Mentorado, mesmo que
    // já tenha terminado; quem marcou Raio X chegou ao Raio X.
    const of = <T extends { contact_id: string }>(rows: T[], id: string) => rows.filter((r) => r.contact_id === id);
    const fromMentoria = new Map(part.map((id) => [id, mentoriaStage({
      mentorships: of(ments, id), sessions: of(sess, id),
      bookings: of(books, id).map((b) => ({ ...b, kind: parseIntake(b.notes).kind })),
    })]));
    const mentee = new Set(part.filter((id) => fromMentoria.get(id) === "mentorado"));
    const now = Date.now();
    const patches: Tables["crm_contacts"]["Insert"][] = [];
    const stageEvents: Tables["crm_events"]["Insert"][] = [];
    const recovered: Tables["crm_recovery"]["Insert"][] = [];
    const lost: string[] = [];
    for (const c of contacts ?? []) {
      const ev = (evBy.get(c.id) ?? []).filter((e) => countsAsActivity(e.type));
      const buys = ev.filter((e) => e.type === "compra");
      const ltv = ev.filter((e) => e.type === "compra" || e.type === "pagamento_mentoria").reduce((s, e) => s + Number(e.amount ?? 0), 0);
      const purchases = new Set(buys.map((e) => e.transaction_code)).size;
      const byEvents = autoStage(ev);
      const auto = mentee.has(c.id) ? "mentorado" : fromMentoria.get(c.id) === "raio_x" && stageRank(byEvents) < stageRank("raio_x") ? "raio_x" : byEvents;
      const stage = nextStage(c.stage, auto);
      const last = ev.at(-1)?.occurred_at ?? null;
      const score = scoreContact({ purchases, ltv, lastActivity: last, stage, applied: ev.some((e) => e.type === "aplicacao") });
      patches.push({
        id: c.id, company_id: companyId, contact_key: c.contact_key, ltv, purchases, stage, score,
        last_activity_at: last, first_contact_at: ev[0]?.occurred_at ?? null,
        entry_campaign: buys[0]?.detail?.split(" · ")[1] ?? c.entry_campaign ?? null,
      });
      if (opts.realtime && stage !== c.stage && ev.length) {
        stageEvents.push({
          company_id: companyId, contact_id: c.id, type: "etapa_alterada", title: `Etapa automática: ${STAGE_LABEL[stage]}`,
          detail: "automático", source: "manual",
          occurred_at: mentee.has(c.id) && auto === "mentorado" && stage === "mentorado" ? (last ?? new Date().toISOString()) : stageReachedAt(ev, stage) ?? new Date().toISOString(),
          external_ref: `stage:${c.id}:${stage}`,
        });
      }
      for (const r of (recs ?? []).filter((r) => r.contact_id === c.id)) {
        const paid = buys.find((b) => b.product_id === r.product_id && b.occurred_at > r.pending_at);
        if (paid) recovered.push({ id: r.id, company_id: companyId, contact_id: c.id, external_ref: r.external_ref, pending_at: r.pending_at, status: "recuperado", recovered_at: paid.occurred_at });
        else if (now - Date.parse(r.pending_at) > RECOVERY_DAYS * 86400000) lost.push(r.id);
      }
      n++;
    }
    const ops: PromiseLike<{ error: { message: string } | null }>[] = [];
    if (patches.length) ops.push(client.from("crm_contacts").upsert(patches, { onConflict: "id" }));
    if (stageEvents.length) ops.push(client.from("crm_events").upsert(stageEvents, { onConflict: "company_id,external_ref", ignoreDuplicates: true }));
    if (recovered.length) ops.push(client.from("crm_recovery").upsert(recovered, { onConflict: "id" }));
    if (lost.length) ops.push(client.from("crm_recovery").update({ status: "perdido" }).eq("company_id", companyId).in("id", lost));
    for (const r of await Promise.all(ops)) if (r.error) throw new Error(r.error.message);
  }
  return n;
}

/**
 * Removes from the CRM what came from these products (sale events and recoveries),
 * deletes contacts left with nothing (no events, no Mentoria record, no WhatsApp group)
 * and recomputes the rest. Sales stay in celetus_sales.
 */
export async function pruneCrmProducts(client: Client, companyId: string, productIds: string[]) {
  const out = { events: 0, recoveries: 0, contacts: 0 };
  if (!productIds.length) return out;
  const affected = new Set<string>();
  for (const part of chunk(productIds, 100)) {
    const evs = await all<{ id: string; contact_id: string }>((o) => client.from("crm_events").select("id,contact_id")
      .eq("company_id", companyId).in("product_id", part).in("source", ["celetus", "hotmart"]).order("id").range(o, o + 999));
    for (const e of evs) affected.add(e.contact_id);
    for (const ids of chunk(evs.map((e) => e.id), 200)) {
      const { error } = await client.from("crm_events").delete().eq("company_id", companyId).in("id", ids);
      if (error) throw new Error(error.message);
      out.events += ids.length;
    }
    const { data: recs, error } = await client.from("crm_recovery").delete().eq("company_id", companyId).in("product_id", part).select("contact_id");
    if (error) throw new Error(error.message);
    for (const r of recs ?? []) affected.add(r.contact_id);
    out.recoveries += recs?.length ?? 0;
  }
  const ids = [...affected];
  const orphans: string[] = [];
  for (const part of chunk(ids, 150)) {
    const [ev, apps, books, ments, sess, pays, members] = await Promise.all([
      client.from("crm_events").select("contact_id").eq("company_id", companyId).in("contact_id", part).neq("type", "etapa_alterada"),
      client.from("crm_mentoria_applications").select("contact_id").eq("company_id", companyId).in("contact_id", part),
      client.from("crm_mentoria_bookings").select("contact_id").eq("company_id", companyId).in("contact_id", part),
      client.from("crm_mentoria_mentorships").select("contact_id").eq("company_id", companyId).in("contact_id", part),
      client.from("crm_mentoria_sessions").select("contact_id").eq("company_id", companyId).in("contact_id", part),
      client.from("crm_mentoria_payments").select("contact_id").eq("company_id", companyId).in("contact_id", part),
      client.from("crm_group_members").select("contact_id").eq("company_id", companyId).in("contact_id", part),
    ]);
    const keep = new Set<string>();
    for (const r of [ev, apps, books, ments, sess, pays, members]) {
      if (r.error) throw new Error(r.error.message);
      for (const x of (r.data ?? []) as { contact_id: string | null }[]) if (x.contact_id) keep.add(x.contact_id);
    }
    orphans.push(...part.filter((id) => !keep.has(id)));
  }
  for (const part of chunk(orphans, 200)) {
    const { error } = await client.from("crm_contacts").delete().eq("company_id", companyId).in("id", part);
    if (error) throw new Error(error.message);
    out.contacts += part.length;
  }
  const left = ids.filter((id) => !orphans.includes(id));
  if (left.length) {
    // A etapa só sobe sozinha (nextStage); quem saiu de "Low ticket" por causa de livro volta a ser calculado do zero.
    for (const part of chunk(left, 200)) await client.from("crm_contacts").update({ stage: "grupo" }).eq("company_id", companyId).in("id", part).not("stage", "in", "(proposta,perdido)");
    await recomputeContacts(client, companyId, left);
  }
  return out;
}

/** Recalcula todos os contatos da empresa (fim do "Sincronizar agora"), inclusive os que só vêm do Mentoria Tannus. */
export async function recomputeAllContacts(client: Client, companyId: string) {
  const ids = await all<{ id: string }>((o) => client.from("crm_contacts").select("id").eq("company_id", companyId).order("id").range(o, o + 999));
  return recomputeContacts(client, companyId, ids.map((r) => r.id));
}

/** Marks open recoveries older than 7 days as lost. */
export async function expireRecoveries(client: Client, companyId: string) {
  const cutoff = new Date(Date.now() - RECOVERY_DAYS * 86400000).toISOString();
  await client.from("crm_recovery").update({ status: "perdido" }).eq("company_id", companyId).eq("status", "aberto").lt("pending_at", cutoff);
}

/** One backfill page of celetus_sales (ordered, offset-based). No automatic stage events. */
export async function syncPage(client: Client, companyId: string, offset: number, size = 500) {
  if (offset === 0) {
    await fillBusinessLines(client, companyId);
    // Earlier versions wrote automatic stage events during backfill; drop them.
    await client.from("crm_events").delete().eq("company_id", companyId).eq("type", "etapa_alterada").eq("detail", "automático");
  }
  const [{ data, error }, { count }] = await Promise.all([
    client.from("celetus_sales").select(SALE_SELECT).eq("user_id", companyId).order("sale_date").order("id").range(offset, offset + size - 1),
    client.from("celetus_sales").select("id", { count: "exact", head: true }).eq("user_id", companyId),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as SaleRow[];
  const counts = await syncSales(client, companyId, rows, { realtime: false });
  return { ...counts, total: count ?? 0, done: rows.length < size, next: offset + rows.length };
}

/**
 * Called by the webhooks AFTER the sale is stored. Never throws: a CRM failure
 * must not affect the webhook. Only runs for the Gotannus workspace.
 */
export async function syncCrmTransaction(client: Client, companyId: string, transactionCode: string | null | undefined) {
  try {
    if (!transactionCode) return;
    const { data: company } = await client.from("companies").select("slug").eq("id", companyId).maybeSingle();
    if (company?.slug !== "gotannus") return;
    const { data } = await client.from("celetus_sales").select(SALE_SELECT).eq("user_id", companyId).eq("transaction_code", transactionCode);
    await syncSales(client, companyId, (data ?? []) as unknown as SaleRow[], { realtime: true });
  } catch (e) {
    console.error("[crm] sync failed", e);
  }
}
