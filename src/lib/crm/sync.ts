// CRM sync: turns celetus_sales rows (Celetus + Hotmart) into contacts, events
// and recoveries. Idempotent (unique external_ref). Works with either the
// user's RLS client (backfill) or the service client (webhook).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isOrderbump, isProducer } from "@/lib/celetus/normalize";
import {
  autoStage,
  contactKey,
  inferLine,
  nextStage,
  normalizeEmail,
  normalizePhone,
  revenueOf,
  saleCategory,
  scoreContact,
  STAGE_LABEL,
} from "./model";
import { classifyProduct } from "@/lib/business/model";

type Client = SupabaseClient<Database>;
export const SALE_SELECT =
  "id,product_id,product_name,sale_date,status,refunded_at,recipient,kind,quantity,commission_value,buyer_name,buyer_email,buyer_phone,transaction_code,line_item_code,utm_source,campaign_id,adset_id,ad_id,hm:raw->data->purchase->>transaction";
export type SaleRow = {
  id: string;
  product_id: string;
  product_name: string | null;
  sale_date: string;
  status: string;
  refunded_at: string | null;
  recipient: string | null;
  kind: string;
  quantity: number | null;
  commission_value: number | null;
  buyer_name: string | null;
  buyer_email: string | null;
  buyer_phone: string | null;
  transaction_code: string;
  line_item_code: string;
  utm_source: string | null;
  campaign_id: string | null;
  adset_id: string | null;
  ad_id: string | null;
  hm: string | null;
};
export type SyncCounts = { read: number; created: number; updated: number; events: number };
const RECOVERY_DAYS = 7;

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Fills products.business_line only where it is empty. */
export async function fillBusinessLines(client: Client, companyId: string) {
  const { data } = await client.from("products").select("id,name").eq("user_id", companyId).is("business_line", null);
  for (const p of data ?? []) {
    await client.from("products").update({ business_line: inferLine(p.name) }).eq("id", p.id).eq("user_id", companyId);
  }
  return data?.length ?? 0;
}

export async function syncSales(client: Client, companyId: string, rows: SaleRow[]): Promise<SyncCounts> {
  const counts: SyncCounts = { read: rows.length, created: 0, updated: 0, events: 0 };
  const usable = rows
    .filter((r) => !r.recipient || isProducer(r.recipient))
    .map((r) => {
      const phone = normalizePhone(r.buyer_phone);
      const email = normalizeEmail(r.buyer_email);
      return { r, phone, email, key: contactKey(phone, email), cat: saleCategory(r.status, r.refunded_at) };
    })
    .filter((x) => x.key && x.cat);
  if (!usable.length) return counts;

  const { data: products } = await client.from("products").select("id,name,display_name,business_line,src").eq("user_id", companyId);
  const prod = new Map((products ?? []).map((p) => [p.id, { name: p.display_name || p.name, line: classifyProduct(p) }]));

  // Find existing contacts by phone or email (merge).
  const phones = [...new Set(usable.map((x) => x.phone).filter(Boolean))] as string[];
  const emails = [...new Set(usable.map((x) => x.email).filter(Boolean))] as string[];
  type C = Database["public"]["Tables"]["crm_contacts"]["Row"];
  const existing: C[] = [];
  for (const part of chunk(phones, 150)) {
    const { data } = await client.from("crm_contacts").select("*").eq("company_id", companyId).in("phone", part);
    existing.push(...(data ?? []));
  }
  for (const part of chunk(emails, 150)) {
    const { data } = await client.from("crm_contacts").select("*").eq("company_id", companyId).in("email", part);
    existing.push(...(data ?? []));
  }
  const byPhone = new Map<string, C>(), byEmail = new Map<string, C>();
  for (const c of existing) {
    if (c.phone) byPhone.set(c.phone, c);
    if (c.email) byEmail.set(c.email, c);
  }

  const touched = new Set<string>();
  for (const x of usable.sort((a, b) => a.r.sale_date.localeCompare(b.r.sale_date))) {
    let c = (x.phone && byPhone.get(x.phone)) || (x.email && byEmail.get(x.email)) || null;
    if (!c) {
      const { data, error } = await client
        .from("crm_contacts")
        .upsert(
          {
            company_id: companyId,
            contact_key: x.key!,
            name: x.r.buyer_name,
            email: x.email,
            phone: x.phone,
            origin: x.r.utm_source || (x.r.hm ? "Hotmart" : "Celetus"),
            first_contact_at: x.r.sale_date,
          },
          { onConflict: "company_id,contact_key" },
        )
        .select("*")
        .single();
      if (error || !data) continue;
      c = data;
      counts.created++;
    } else if ((!c.phone && x.phone) || (!c.email && x.email) || (!c.name && x.r.buyer_name)) {
      const patch = { phone: c.phone ?? x.phone, email: c.email ?? x.email, name: c.name ?? x.r.buyer_name };
      await client.from("crm_contacts").update(patch).eq("id", c.id).eq("company_id", companyId);
      c = { ...c, ...patch };
    }
    if (c.phone) byPhone.set(c.phone, c);
    if (c.email) byEmail.set(c.email, c);
    touched.add(c.id);

    const p = prod.get(x.r.product_id);
    const pname = p?.name ?? x.r.product_name ?? "Produto";
    const amount = x.cat === "compra" ? revenueOf(x.r) : Number(x.r.commission_value ?? 0);
    const ref = `${x.r.transaction_code}:${x.r.line_item_code}`;
    const title =
      x.cat === "compra" ? `Comprou ${pname}${isOrderbump(x.r.kind) ? " (order bump)" : ""}` :
      x.cat === "pix_pendente" ? `Gerou pedido pendente de ${pname}` :
      x.cat === "reembolso" ? `Reembolso de ${pname}` : `Pedido cancelado: ${pname}`;
    const { error: evErr } = await client.from("crm_events").upsert(
      {
        company_id: companyId,
        contact_id: c.id,
        type: x.cat!,
        title,
        detail: [x.r.status, x.r.campaign_id].filter(Boolean).join(" · ") || null,
        amount,
        source: x.r.hm ? "hotmart" : "celetus",
        occurred_at: x.r.sale_date,
        external_ref: ref,
        product_id: x.r.product_id,
        business_line: p?.line ?? null,
        transaction_code: x.r.transaction_code,
      },
      { onConflict: "company_id,external_ref" },
    );
    if (!evErr) counts.events++;
    if (x.cat === "pix_pendente" && !isOrderbump(x.r.kind)) {
      await client.from("crm_recovery").upsert(
        {
          company_id: companyId,
          contact_id: c.id,
          product_id: x.r.product_id,
          product_name: pname,
          amount: Number(x.r.commission_value ?? 0),
          external_ref: x.r.transaction_code,
          pending_at: x.r.sale_date,
        },
        { onConflict: "company_id,external_ref", ignoreDuplicates: true },
      );
    }
  }
  const recomputed = await recomputeContacts(client, companyId, [...touched]);
  counts.updated = Math.max(0, recomputed - counts.created);
  return counts;
}

/** Recalculates LTV, purchases, stage, score, dates, entry UTM and recoveries. */
export async function recomputeContacts(client: Client, companyId: string, ids: string[]) {
  let n = 0;
  for (const part of chunk(ids, 100)) {
    const [{ data: contacts }, { data: events }, { data: recs }] = await Promise.all([
      client.from("crm_contacts").select("id,stage,origin").eq("company_id", companyId).in("id", part),
      client.from("crm_events").select("contact_id,type,amount,occurred_at,business_line,product_id,transaction_code,detail").eq("company_id", companyId).in("contact_id", part).order("occurred_at"),
      client.from("crm_recovery").select("id,contact_id,product_id,pending_at,status").eq("company_id", companyId).eq("status", "aberto").in("contact_id", part),
    ]);
    const now = Date.now();
    for (const c of contacts ?? []) {
      const ev = (events ?? []).filter((e) => e.contact_id === c.id);
      const buys = ev.filter((e) => e.type === "compra");
      const ltv = buys.reduce((s, e) => s + Number(e.amount ?? 0), 0);
      const purchases = new Set(buys.map((e) => e.transaction_code)).size;
      const stage = nextStage(c.stage, autoStage(ev));
      const last = ev.at(-1)?.occurred_at ?? null;
      const firstBuy = buys[0];
      const score = scoreContact({ purchases, ltv, lastActivity: last, stage, applied: ev.some((e) => e.type === "aplicacao") });
      const patch: Database["public"]["Tables"]["crm_contacts"]["Update"] = {
        ltv, purchases, stage, score, last_activity_at: last, first_contact_at: ev[0]?.occurred_at ?? null,
      };
      if (firstBuy?.detail) patch.entry_campaign = firstBuy.detail.split(" · ")[1] ?? null;
      await client.from("crm_contacts").update(patch).eq("id", c.id).eq("company_id", companyId);
      if (stage !== c.stage) {
        await client.from("crm_events").insert({ company_id: companyId, contact_id: c.id, type: "etapa_alterada", title: `Etapa automática: ${STAGE_LABEL[stage]}`, detail: "automático", source: "manual", occurred_at: new Date().toISOString() });
      }
      for (const r of (recs ?? []).filter((r) => r.contact_id === c.id)) {
        const paid = buys.find((b) => b.product_id === r.product_id && b.occurred_at > r.pending_at);
        if (paid) await client.from("crm_recovery").update({ status: "recuperado", recovered_at: paid.occurred_at }).eq("id", r.id).eq("company_id", companyId);
        else if (now - Date.parse(r.pending_at) > RECOVERY_DAYS * 86400000)
          await client.from("crm_recovery").update({ status: "perdido" }).eq("id", r.id).eq("company_id", companyId);
      }
      n++;
    }
  }
  return n;
}

/** Marks open recoveries older than 7 days as lost. */
export async function expireRecoveries(client: Client, companyId: string) {
  const cutoff = new Date(Date.now() - RECOVERY_DAYS * 86400000).toISOString();
  await client.from("crm_recovery").update({ status: "perdido" }).eq("company_id", companyId).eq("status", "aberto").lt("pending_at", cutoff);
}

/** One backfill page of celetus_sales (ordered, offset-based). */
export async function syncPage(client: Client, companyId: string, offset: number, size = 500) {
  if (offset === 0) await fillBusinessLines(client, companyId);
  const { data, error } = await client.from("celetus_sales").select(SALE_SELECT).eq("user_id", companyId).order("sale_date").order("id").range(offset, offset + size - 1);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as SaleRow[];
  const counts = await syncSales(client, companyId, rows);
  return { ...counts, done: rows.length < size, next: offset + rows.length };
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
    await syncSales(client, companyId, (data ?? []) as unknown as SaleRow[]);
  } catch (e) {
    console.error("[crm] sync failed", e);
  }
}
