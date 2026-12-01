// Etapa 2 server functions: Mentoria, Grupos WhatsApp, Agentes IA, token.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isPaid, isPrincipal } from "@/lib/celetus/normalize";
import { applicationChance, isActiveMentorship, isOpenApplication, normalizeEmail, normalizePhone } from "./model";
import { crmPeriodSchema, crmRange, ctx, loadProducts, loadSales, pages, saleRevenue } from "./crm.functions";

const DAY = 86400000;

export const getCrmMentoria = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => crmPeriodSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const r = crmRange(data);
    const [settings, apps, ments, sessions, bookings, sales, products] = await Promise.all([
      client.from("crm_settings").select("mentoria_token,mentoria_last_received_at").eq("company_id", company).maybeSingle(),
      pages<{ id: string; contact_id: string | null; name: string | null; email: string | null; phone: string | null; investment: string | null; status: string | null; external_created_at: string | null }>((o) =>
        client.from("crm_mentoria_applications").select("id,contact_id,name,email,phone,investment,status,external_created_at").eq("company_id", company).order("id").range(o, o + 999)),
      pages<{ email: string | null; phone: string | null; status: string | null; total_value: number | null }>((o) =>
        client.from("crm_mentoria_mentorships").select("email,phone,status,total_value").eq("company_id", company).order("id").range(o, o + 999)),
      client.from("crm_mentoria_sessions").select("id,contact_id,name,title,scheduled_at,status").eq("company_id", company).gte("scheduled_at", new Date().toISOString()).order("scheduled_at").limit(30),
      client.from("crm_mentoria_bookings").select("id,contact_id,name,scheduled_at,status,meeting_url").eq("company_id", company).gte("scheduled_at", new Date().toISOString()).order("scheduled_at").limit(30),
      loadSales(client, company, r.start, r.end),
      loadProducts(client, company),
    ]);
    const connected = !!settings.data?.mentoria_token;
    const mentEmails = new Set(ments.map((m) => normalizeEmail(m.email)).filter(Boolean));
    const mentPhones = new Set(ments.map((m) => normalizePhone(m.phone)).filter(Boolean));

    // Celetus/Hotmart sales of Mentorias and Raio X in the period.
    const outside: { name: string | null; email: string | null; product: string; line: string; date: string; value: number }[] = [];
    let rxCount = 0, rxValue = 0;
    for (const s of sales) {
      const p = products.get(s.product_id);
      if (!p || (p.line !== "Mentorias" && p.line !== "Raio X")) continue;
      const v = saleRevenue(s);
      if (!(isPaid(s.status) && isPrincipal(s.kind) && v > 0)) continue;
      if (p.line === "Raio X") { rxCount++; rxValue += v; }
      const e = normalizeEmail(s.buyer_email), ph = normalizePhone(s.buyer_phone);
      if ((e && mentEmails.has(e)) || (ph && mentPhones.has(ph))) continue;
      outside.push({ name: s.buyer_name, email: s.buyer_email, product: p.label, line: p.line, date: s.sale_date, value: v });
    }

    const open = apps.filter((a) => isOpenApplication(a.status));
    const ids = [...new Set(open.map((a) => a.contact_id).filter(Boolean))] as string[];
    const contacts = new Map<string, { score: number; purchases: number; ltv: number; origin: string | null; phone: string | null }>();
    for (let i = 0; i < ids.length; i += 150) {
      const { data: cs } = await client.from("crm_contacts").select("id,score,purchases,ltv,origin,phone").eq("company_id", company).in("id", ids.slice(i, i + 150));
      for (const c of cs ?? []) contacts.set(c.id, { score: c.score, purchases: c.purchases, ltv: Number(c.ltv), origin: c.origin, phone: c.phone });
    }
    const queue = open.map((a) => {
      const c = a.contact_id ? contacts.get(a.contact_id) : undefined;
      const waitDays = a.external_created_at ? Math.floor((Date.now() - Date.parse(a.external_created_at)) / DAY) : null;
      return {
        id: a.id, contactId: a.contact_id, name: a.name ?? a.email ?? "Sem nome", investment: a.investment, status: a.status,
        phone: c?.phone ?? normalizePhone(a.phone), origin: c?.origin ?? null, purchases: c?.purchases ?? 0, createdAt: a.external_created_at, waitDays,
        chance: applicationChance({ score: c?.score ?? 0, investment: a.investment, purchases: c?.purchases ?? 0, createdAt: a.external_created_at }),
      };
    }).sort((x, y) => y.chance - x.chance);
    const oldest = open.map((a) => a.external_created_at).filter(Boolean).sort()[0] ?? null;
    const active = ments.filter((m) => isActiveMentorship(m.status));
    const portfolio = active.reduce((s, m) => s + Number(m.total_value ?? 0), 0);
    const notCancelled = (st: string | null) => !/cancel/i.test(st ?? "");
    const upcoming = [
      ...(sessions.data ?? []).filter((x) => notCancelled(x.status)).map((x) => ({ id: `s:${x.id}`, contactId: x.contact_id, at: x.scheduled_at!, name: x.name, title: x.title || "Sessão de mentoria", url: null as string | null })),
      ...(bookings.data ?? []).filter((x) => notCancelled(x.status)).map((x) => ({ id: `b:${x.id}`, contactId: x.contact_id, at: x.scheduled_at!, name: x.name, title: "Call agendada", url: x.meeting_url })),
    ].sort((a, b) => a.at.localeCompare(b.at)).slice(0, 20);
    return {
      range: r, connected, lastReceived: settings.data?.mentoria_last_received_at ?? null, hasData: apps.length + ments.length > 0,
      openCount: open.length, oldest, activeCount: active.length, portfolio, avgTicket: active.length ? portfolio / active.length : 0,
      raioX: { count: rxCount, value: rxValue }, outside: outside.sort((a, b) => b.date.localeCompare(a.date)), queue, upcoming,
    };
  });

// ---------------------------------------------------------------- Groups
export const getCrmGroups = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ group: z.string().uuid().optional(), days: z.enum(["30", "60", "90", "nunca"]).optional() }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const { data: groups } = await client.from("crm_groups").select("id,name,link,last_import_at,created_at").eq("company_id", company).order("name");
    const members = await pages<{ id: string; group_id: string; contact_id: string | null; display_name: string | null; phone: string | null; joined_at: string | null; left_at: string | null; messages: number; last_message_at: string | null }>((o) =>
      client.from("crm_group_members").select("id,group_id,contact_id,display_name,phone,joined_at,left_at,messages,last_message_at").eq("company_id", company).order("id").range(o, o + 999));
    const cids = [...new Set(members.map((m) => m.contact_id).filter(Boolean))] as string[];
    const purchases = new Map<string, number>(), rev90 = new Map<string, number>();
    const since90 = new Date(Date.now() - 90 * DAY).toISOString();
    for (let i = 0; i < cids.length; i += 150) {
      const part = cids.slice(i, i + 150);
      const [{ data: cs }, evs] = await Promise.all([
        client.from("crm_contacts").select("id,purchases").eq("company_id", company).in("id", part),
        pages<{ contact_id: string; amount: number | null }>((o) => client.from("crm_events").select("contact_id,amount").eq("company_id", company).eq("type", "compra").gte("occurred_at", since90).in("contact_id", part).order("id").range(o, o + 999)),
      ]);
      for (const c of cs ?? []) purchases.set(c.id, c.purchases);
      for (const e of evs) rev90.set(e.contact_id, (rev90.get(e.contact_id) ?? 0) + Number(e.amount ?? 0));
    }
    const now = Date.now(), month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
    const cards = (groups ?? []).map((g) => {
      const ms = members.filter((m) => m.group_id === g.id && !m.left_at);
      const active = ms.filter((m) => m.last_message_at && now - Date.parse(m.last_message_at) <= 30 * DAY).length;
      const pct = ms.length ? active / ms.length : 0;
      const revenue = [...new Set(ms.map((m) => m.contact_id).filter(Boolean))].reduce((s, c) => s + (rev90.get(c!) ?? 0), 0);
      return {
        ...g, members: ms.length, activePct: pct, joinedMonth: ms.filter((m) => m.joined_at && Date.parse(m.joined_at) >= month.getTime()).length,
        revenue, status: pct >= 0.3 ? "Saudável" : pct >= 0.15 ? "Atenção" : "Parado",
      };
    });
    const groupId = data.group ?? cards[0]?.id;
    const days = data.days ?? "60";
    const cleanup = members.filter((m) => m.group_id === groupId && !m.left_at).filter((m) => {
      if ((m.contact_id && (purchases.get(m.contact_id) ?? 0) > 0)) return false;
      if (days === "nunca") return !m.last_message_at;
      return !m.last_message_at || now - Date.parse(m.last_message_at) > Number(days) * DAY;
    }).map((m) => ({ id: m.id, name: m.display_name, phone: m.phone, joined_at: m.joined_at, last_message_at: m.last_message_at, messages: m.messages, contactId: m.contact_id }))
      .sort((a, b) => (a.last_message_at ?? "").localeCompare(b.last_message_at ?? ""));
    return { groups: cards, groupId: groupId ?? null, days, cleanup: cleanup.slice(0, 2000), cleanupTotal: cleanup.length };
  });

export const importWhatsappExport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => {
    if (!(i instanceof FormData)) throw new Error("Envie o arquivo exportado.");
    const file = i.get("file");
    if (!(file instanceof File)) throw new Error("Selecione o arquivo .txt ou .zip.");
    if (file.size > 30 * 1024 * 1024) throw new Error("Arquivo muito grande (máx. 30 MB). Exporte sem mídia.");
    return {
      file, groupName: String(i.get("groupName") ?? "").trim().slice(0, 120), link: String(i.get("link") ?? "").trim().slice(0, 300) || null,
      participants: String(i.get("participants") ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 5000),
    };
  })
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const { groupNameFromFile } = await import("./whatsapp");
    const { importWhatsappChat } = await import("./ingest");
    let text: string;
    const buf = new Uint8Array(await data.file.arrayBuffer());
    if (/\.zip$/i.test(data.file.name) || (buf[0] === 0x50 && buf[1] === 0x4b)) {
      const { unzipSync, strFromU8 } = await import("fflate");
      const files = unzipSync(buf, { filter: (f) => /\.txt$/i.test(f.name) });
      const name = Object.keys(files).find((n) => /_chat\.txt$/i.test(n)) ?? Object.keys(files)[0];
      if (!name) throw new Error("O .zip não tem o arquivo da conversa (_chat.txt).");
      text = strFromU8(files[name]!);
    } else text = new TextDecoder().decode(buf);
    const groupName = data.groupName || groupNameFromFile(data.file.name);
    if (!groupName) throw new Error("Informe o nome do grupo.");
    return importWhatsappChat(client, company, { groupName, link: data.link, text, participants: data.participants });
  });

export const markMembersRemoved = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ ids: z.array(z.string().uuid()).min(1).max(2000) }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    for (let i = 0; i < data.ids.length; i += 200) {
      const { error } = await client.from("crm_group_members").update({ left_at: new Date().toISOString() }).eq("company_id", company).is("left_at", null).in("id", data.ids.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }
    return { ok: true, count: data.ids.length };
  });

// ---------------------------------------------------------------- Agents
export const getCrmAgents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { client, company } = await ctx(context);
    const { data } = await client.from("crm_agent_reports").select("*").eq("company_id", company).order("created_at", { ascending: false }).limit(100);
    return { reports: (data ?? []).map((r) => ({ ...r, summary: (Array.isArray(r.summary) ? r.summary : []) as string[] })) };
  });

// ---------------------------------------------------------------- Token
export const regenerateMentoriaToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { client, company } = await ctx(context);
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = `mt_${[...bytes].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
    const { error } = await client.from("crm_settings").upsert({ company_id: company, mentoria_token: token }, { onConflict: "company_id" });
    if (error) throw new Error(error.message);
    return { token };
  });

