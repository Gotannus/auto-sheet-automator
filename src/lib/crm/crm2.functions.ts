// Etapa 2 server functions: Mentoria, Grupos WhatsApp, Agentes IA, token.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isPaid, isPrincipal } from "@/lib/celetus/normalize";
import { applicationChance, bookingWho, byEngagement, dropSessionsWithBooking, groupEngagement, isActiveMentorship, isOpenApplication, normalizeEmail, normalizePhone } from "./model";
import { agendaLabel, crmPeriodSchema, crmRange, ctx, dayAgenda, isOrder, loadProducts, loadSales, pages, recentMentoriaContacts, saleRevenue } from "./crm.functions";
import { dateShift, saoPauloDate } from "@/lib/business/model";
import { gestorReport } from "./gestor";
import { parseIntake, safePageUrl, type BookingKind } from "./intake";

const DAY = 86400000;
type Client = Awaited<ReturnType<typeof ctx>>["client"];

export const getCrmMentoria = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => crmPeriodSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const r = crmRange(data);
    const [settings, apps, ments, sessions, bookings, sales, products, recent] = await Promise.all([
      client.from("crm_settings").select("mentoria_token,mentoria_last_received_at").eq("company_id", company).maybeSingle(),
      pages<{ id: string; contact_id: string | null; name: string | null; email: string | null; phone: string | null; investment: string | null; status: string | null; external_created_at: string | null }>((o) =>
        client.from("crm_mentoria_applications").select("id,contact_id,name,email,phone,investment,status,external_created_at").eq("company_id", company).order("id").range(o, o + 999)),
      pages<{ email: string | null; phone: string | null; status: string | null; total_value: number | null; end_date: string | null; contact_id: string | null }>((o) =>
        client.from("crm_mentoria_mentorships").select("email,phone,status,total_value,end_date,contact_id").eq("company_id", company).order("id").range(o, o + 999)),
      client.from("crm_mentoria_sessions").select("id,contact_id,name,title,scheduled_at,status").eq("company_id", company).gte("scheduled_at", new Date().toISOString()).order("scheduled_at").limit(30),
      client.from("crm_mentoria_bookings").select("id,contact_id,name,email,scheduled_at,status,meeting_url,notes").eq("company_id", company).gte("scheduled_at", new Date().toISOString()).order("scheduled_at").limit(30),
      loadSales(client, company, r.start, r.end),
      loadProducts(client, company),
      recentMentoriaContacts(client, company),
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
    const active = ments.filter((m) => isActiveMentorship(m, recent, saoPauloDate()));
    const portfolio = active.reduce((s, m) => s + Number(m.total_value ?? 0), 0);
    const notCancelled = (st: string | null) => !/cancel/i.test(st ?? "");
    // Raio X marcado pela página de obrigado: confere se a compra entrou (pelo e-mail).
    const upBookings = (bookings.data ?? []).filter((x) => notCancelled(x.status)).map((x) => {
      const intake = parseIntake(x.notes);
      const w = bookingWho(x.name, x.notes, intake.kind);
      return { ...x, name: w.name, intake: { ...intake, kind: w.kind } };
    });
    const rxEmails = [...new Set(upBookings.filter((b) => b.intake.kind === "raio_x").flatMap((b) => [b.email, normalizeEmail(b.email)]).filter(Boolean))] as string[];
    const paidEmails = new Set<string>();
    if (rxEmails.length) {
      const { data: rx } = await client.from("celetus_sales").select("product_id,status,kind,buyer_email").eq("user_id", company).in("buyer_email", rxEmails);
      for (const s of rx ?? []) {
        const p = products.get(s.product_id);
        const e = normalizeEmail(s.buyer_email);
        if (e && p && (p.line === "Raio X" || p.line === "Mentorias") && isPaid(s.status) && isPrincipal(s.kind)) paidEmails.add(e);
      }
    }
    type Upcoming = { id: string; contactId: string | null; at: string; name: string | null; title: string; url: string | null; kind: BookingKind; phone: string | null; problem: string | null; salesPage: string | null; origin: string | null; paid: boolean | null };
    const upcoming: Upcoming[] = [
      ...dropSessionsWithBooking((sessions.data ?? []).filter((x) => notCancelled(x.status)), upBookings).map((x): Upcoming => ({ id: `s:${x.id}`, contactId: x.contact_id, at: x.scheduled_at!, name: x.name, title: x.title || "Sessão de mentoria", url: null, kind: "mentoria", phone: null, problem: null, salesPage: null, origin: null, paid: null })),
      ...upBookings.map((x): Upcoming => {
        const rx = x.intake.kind === "raio_x";
        const e = normalizeEmail(x.email);
        return {
          id: `b:${x.id}`, contactId: x.contact_id, at: x.scheduled_at!, name: x.name, title: rx ? "Raio X" : "Call agendada", url: x.meeting_url,
          kind: x.intake.kind, phone: x.intake.phone, problem: x.intake.text, salesPage: safePageUrl(x.intake.salesPage), origin: x.intake.origin, paid: rx ? !!(e && paidEmails.has(e)) : null,
        };
      }),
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
      return { ...g, ...act, ...groupEngagement(act) };
    }))).sort(byEngagement);
    const topId = cards[0] && cards[0].talkers30 + cards[0].msgs30 > 0 ? cards[0].id : null;
    const groupId = data.group ?? cards[0]?.id;
    const days = data.days ?? "60";
    const cleanup = members.filter((m) => m.group_id === groupId && !m.left_at).filter((m) => {
      if ((m.contact_id && (purchases.get(m.contact_id) ?? 0) > 0)) return false;
      if (days === "nunca") return !m.last_message_at;
      return !m.last_message_at || now - Date.parse(m.last_message_at) > Number(days) * DAY;
    }).map((m) => ({ id: m.id, name: m.display_name, phone: m.phone, joined_at: m.joined_at, last_message_at: m.last_message_at, messages: m.messages, contactId: m.contact_id }))
      .sort((a, b) => (a.last_message_at ?? "").localeCompare(b.last_message_at ?? ""));
    return { groups: cards, topId, groupId: groupId ?? null, days, cleanup: cleanup.slice(0, 2000), cleanupTotal: cleanup.length };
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
    await ensureGestorReport(client, company);
    const { data } = await client.from("crm_agent_reports").select("*").eq("company_id", company).order("created_at", { ascending: false }).limit(100);
    return { reports: (data ?? []).map((r) => ({ ...r, summary: (Array.isArray(r.summary) ? r.summary : []) as string[] })) };
  });

/** Agente Gestor sob demanda: monta o resumo do dia com os números do CRM e guarda. */
export const generateGestorReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { client, company } = await ctx(context);
    return buildGestorReport(client, company);
  });

const spHour = (d = new Date()) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(d));
/**
 * Agente Gestor automático: a partir das 07:00 (São Paulo), se ainda não há resumo de hoje, monta e
 * guarda. Roda quando o Mentoria Tannus manda dados e quando alguém abre o CRM. Nunca lança erro.
 */
export async function ensureGestorReport(client: Client, company: string) {
  try {
    if (spHour() < 7) return null;
    const { data } = await client.from("crm_agent_reports").select("id").eq("company_id", company).eq("agent", "gestor")
      .gte("created_at", `${saoPauloDate()}T00:00:00-03:00`).limit(1);
    if (data?.length) return null;
    return await buildGestorReport(client, company);
  } catch (e) {
    console.error("[crm] gestor automático", e);
    return null;
  }
}

/** Monta o resumo do dia com os números do CRM e guarda em crm_agent_reports. */
export async function buildGestorReport(client: Client, company: string) {
    const today = saoPauloDate();
    const now = new Date();
    const in7 = new Date(now.getTime() + 7 * DAY).toISOString();
    const [products, sales14, monthSales, apps, ments, recs, newContacts, sessions, bookings, recent, agendaToday] = await Promise.all([
      loadProducts(client, company),
      loadSales(client, company, dateShift(today, -14), today),
      loadSales(client, company, `${today.slice(0, 8)}01`, today),
      pages<{ status: string | null; external_created_at: string | null }>((o) => client.from("crm_mentoria_applications").select("status,external_created_at").eq("company_id", company).order("id").range(o, o + 999)),
      pages<{ status: string | null; end_date: string | null; contact_id: string | null }>((o) => client.from("crm_mentoria_mentorships").select("status,end_date,contact_id").eq("company_id", company).order("id").range(o, o + 999)),
      client.from("crm_recovery").select("amount").eq("company_id", company).eq("status", "aberto").limit(1000),
      client.from("crm_contacts").select("id", { count: "exact", head: true }).eq("company_id", company).gte("first_contact_at", new Date(now.getTime() - 7 * DAY).toISOString()),
      client.from("crm_mentoria_sessions").select("status,scheduled_at").eq("company_id", company).gte("scheduled_at", now.toISOString()).lte("scheduled_at", in7).limit(500),
      client.from("crm_mentoria_bookings").select("name,email,status,notes,scheduled_at").eq("company_id", company).gte("scheduled_at", now.toISOString()).lte("scheduled_at", in7).limit(500),
      recentMentoriaContacts(client, company),
      dayAgenda(client, company, today),
    ]);
    const crm = <T extends { product_id: string }>(rows: T[]) => rows.filter((s) => products.get(s.product_id)?.crm);
    const day = (s: { sale_date: string }) => saoPauloDate(new Date(s.sale_date));
    const sum = (rows: typeof sales14) => ({ revenue: rows.reduce((a, s) => a + saleRevenue(s), 0), orders: rows.filter((s) => isOrder(s)).length });
    const s14 = crm(sales14);
    const last7 = s14.filter((s) => day(s) > dateShift(today, -7));
    const prev7 = s14.filter((s) => day(s) <= dateShift(today, -7));
    const byProduct = new Map<string, number>();
    for (const s of last7) byProduct.set(s.product_id, (byProduct.get(s.product_id) ?? 0) + saleRevenue(s));
    const top = [...byProduct.entries()].sort((a, b) => b[1] - a[1])[0];
    const rxMonth = crm(monthSales).filter((s) => products.get(s.product_id)?.line === "Raio X" && isOrder(s));
    const open = apps.filter((a) => isOpenApplication(a.status));
    const oldest = open.map((a) => a.external_created_at).filter(Boolean).sort()[0] ?? null;
    const notCancelled = (st: string | null) => !/cancel/i.test(st ?? "");
    const upBookings = (bookings.data ?? []).filter((b) => notCancelled(b.status)).map((b) => {
      const intake = parseIntake(b.notes);
      return { ...b, intake: { ...intake, kind: bookingWho(b.name, b.notes, intake.kind).kind } };
    });
    const rx = upBookings.filter((b) => b.intake.kind === "raio_x");
    let rxUnpaid = 0;
    if (rx.length) {
      const emails = [...new Set(rx.flatMap((b) => [b.email, normalizeEmail(b.email)]).filter(Boolean))] as string[];
      const { data: paidRows } = await client.from("celetus_sales").select("product_id,status,kind,buyer_email").eq("user_id", company).in("buyer_email", emails);
      const paid = new Set((paidRows ?? []).filter((s) => { const p = products.get(s.product_id); return p && (p.line === "Raio X" || p.line === "Mentorias") && isPaid(s.status) && isPrincipal(s.kind); }).map((s) => normalizeEmail(s.buyer_email)));
      rxUnpaid = rx.filter((b) => !paid.has(normalizeEmail(b.email))).length;
    }
    const report = gestorReport({
      today,
      sales7: sum(last7), salesPrev7: sum(prev7), salesYesterday: sum(s14.filter((s) => day(s) === dateShift(today, -1))),
      salesToday: sum(s14.filter((s) => day(s) === today)), agendaToday: agendaToday.map(agendaLabel),
      raioXMonth: { count: rxMonth.length, revenue: rxMonth.reduce((a, s) => a + saleRevenue(s), 0) },
      openApps: { count: open.length, oldestDays: oldest ? Math.floor((now.getTime() - Date.parse(oldest)) / DAY) : null },
      activeMentorships: ments.filter((m) => isActiveMentorship(m, recent, today)).length,
      openRecoveries: { count: recs.data?.length ?? 0, value: (recs.data ?? []).reduce((a, r) => a + Number(r.amount ?? 0), 0) },
      newContacts7: newContacts.count ?? 0,
      upcoming7: { calls: upBookings.length - rx.length, raioX: rx.length, raioXUnpaid: rxUnpaid, sessions: dropSessionsWithBooking((sessions.data ?? []).filter((x) => notCancelled(x.status)), upBookings).length },
      topProduct: top ? { name: products.get(top[0])?.label ?? "Produto", revenue: top[1] } : null,
    });
    const { data: row, error } = await client.from("crm_agent_reports").insert({
      company_id: company, agent: "gestor", title: report.title, summary: report.summary, body_markdown: report.body,
      period_start: dateShift(today, -6), period_end: today,
    }).select("id").single();
    if (error) throw new Error(error.message);
    return { id: row.id };
}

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

