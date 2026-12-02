// Server-side ingestion for Mentoria Tannus batches and WhatsApp exports.
// Bulk upserts by external id / hash, so re-sending the same data is safe.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { normalizeEmail, normalizePhone, isActiveMentorship } from "./model";
import { parseIntake } from "./intake";
import { chunk, recomputeContacts, resolveContacts, type Candidate } from "./sync";
import { aggregateMembers, hashText, memberKey, parseWhatsApp } from "./whatsapp";

type Client = SupabaseClient<Database>;
type Tables = Database["public"]["Tables"];

const s = z.union([z.string(), z.number()]).nullish().transform((v) => (v == null || v === "" ? null : String(v)));
const n = z.union([z.number(), z.string()]).nullish().transform((v) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v)));
const b = z.union([z.boolean(), z.string()]).nullish().transform((v) => (v == null ? null : v === true || v === "true"));
const id = z.union([z.string().min(1).max(200), z.number()]).transform(String);
const arr = <T extends z.ZodTypeAny>(t: T) => z.array(t).max(5000).default([]);
export const mentoriaPayload = z.object({
  source: z.literal("mentoria-tannus"),
  sent_at: z.string().optional(),
  full: z.boolean().optional(),
  batch: z.object({
    applications: arr(z.object({ id, name: s, email: s, phone: s, goals: s, challenges: s, investment: s, availability: s, status: s, notes: s, created_at: s, updated_at: s }).passthrough()),
    bookings: arr(z.object({ id, name: s, email: s, scheduled_at: s, duration_minutes: n, status: s, meeting_url: s, notes: s, created_at: s, updated_at: s }).passthrough()),
    mentorships: arr(z.object({ id, mentorado_name: s, mentorado_email: s, mentorado_phone: s, start_date: s, end_date: s, status: s, total_value: n, sessions_per_week: n, needs_attention: b, created_at: s, updated_at: s }).passthrough()),
    sessions: arr(z.object({ id, mentorship_id: s, mentorado_name: s, mentorado_email: s, mentorado_phone: s, title: s, scheduled_at: s, duration_minutes: n, status: s, created_at: s, updated_at: s }).passthrough()),
    payments: arr(z.object({ id, mentorship_id: s, mentorado_name: s, mentorado_email: s, mentorado_phone: s, amount: n, method: s, paid_at: s, reference_month: s, created_at: s }).passthrough()),
  }).default({ applications: [], bookings: [], mentorships: [], sessions: [], payments: [] }),
});
export type MentoriaPayload = z.infer<typeof mentoriaPayload>;

const ts = (v: string | null) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const nowIso = () => new Date().toISOString();

async function upsertAll<T extends keyof Tables>(client: Client, table: T, rows: Tables[T]["Insert"][], onConflict: string, ignoreDuplicates = false) {
  for (const part of chunk(rows, 500)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (client.from(table) as any).upsert(part, { onConflict, ignoreDuplicates });
    if (error) throw new Error(`${String(table)}: ${error.message}`);
  }
}

export async function ingestMentoria(client: Client, companyId: string, p: MentoriaPayload) {
  const B = p.batch;
  const who = (name: string | null, email: string | null, phone: string | null): Candidate => ({ name, email: normalizeEmail(email), phone: normalizePhone(phone), origin: "Mentoria Tannus" });
  const cands = [
    ...B.applications.map((a) => who(a.name, a.email, a.phone)),
    // No Raio X a pessoa diz de onde veio; isso vira a origem do contato.
    ...B.bookings.map((a) => { const i = parseIntake(a.notes); return { ...who(a.name, a.email, i.phone), origin: i.origin ?? "Mentoria Tannus" }; }),
    ...B.mentorships.map((a) => who(a.mentorado_name, a.mentorado_email, a.mentorado_phone)),
    ...B.sessions.map((a) => who(a.mentorado_name, a.mentorado_email, a.mentorado_phone)),
    ...B.payments.map((a) => who(a.mentorado_name, a.mentorado_email, a.mentorado_phone)),
  ];
  const res = await resolveContacts(client, companyId, cands);
  const cid = (email: string | null, phone: string | null) => res.find(normalizePhone(phone), normalizeEmail(email));
  const touched = new Set<string>();
  const events: Tables["crm_events"]["Insert"][] = [];
  const ev = (contact: string | null, e: Omit<Tables["crm_events"]["Insert"], "company_id" | "contact_id" | "source">) => {
    if (!contact) return;
    touched.add(contact);
    events.push({ ...e, company_id: companyId, contact_id: contact, source: "mentoria" });
  };
  const common = (x: { created_at: string | null; updated_at?: string | null }) => ({ company_id: companyId, external_created_at: ts(x.created_at), raw: x as never, received_at: nowIso() });

  const apps = B.applications.map((a) => {
    const c = cid(a.email, a.phone);
    ev(c, { type: "aplicacao", title: "Aplicou para a mentoria", detail: a.investment, occurred_at: ts(a.created_at) ?? nowIso(), external_ref: `mt:app:${a.id}` });
    return { ...common(a), external_updated_at: ts(a.updated_at), external_id: a.id, contact_id: c, name: a.name, email: normalizeEmail(a.email), phone: normalizePhone(a.phone), goals: a.goals, challenges: a.challenges, investment: a.investment, availability: a.availability, status: a.status, notes: a.notes };
  });
  const books = B.bookings.map((a) => {
    const intake = parseIntake(a.notes);
    const c = cid(a.email, intake.phone);
    ev(c, { type: "sessao", title: intake.kind === "raio_x" ? "Raio X agendado" : "Call agendada", detail: ts(a.scheduled_at) ? `para ${new Date(a.scheduled_at!).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : a.status, occurred_at: ts(a.created_at) ?? nowIso(), external_ref: `mt:booking:${a.id}` });
    return { ...common(a), external_updated_at: ts(a.updated_at), external_id: a.id, contact_id: c, name: a.name, email: normalizeEmail(a.email), scheduled_at: ts(a.scheduled_at), duration_minutes: a.duration_minutes, status: a.status, meeting_url: a.meeting_url, notes: a.notes };
  });
  const ments = B.mentorships.map((a) => {
    const c = cid(a.mentorado_email, a.mentorado_phone);
    if (c) touched.add(c);
    return { ...common(a), external_updated_at: ts(a.updated_at), external_id: a.id, contact_id: c, name: a.mentorado_name, email: normalizeEmail(a.mentorado_email), phone: normalizePhone(a.mentorado_phone), start_date: a.start_date, end_date: a.end_date, status: a.status, total_value: a.total_value, sessions_per_week: a.sessions_per_week, needs_attention: a.needs_attention };
  });
  const sess = B.sessions.map((a) => {
    const c = cid(a.mentorado_email, a.mentorado_phone);
    const at = ts(a.scheduled_at);
    ev(c, { type: "sessao", title: a.title || "Sessão de mentoria", detail: a.status, occurred_at: at && Date.parse(at) <= Date.now() ? at : ts(a.created_at) ?? nowIso(), external_ref: `mt:session:${a.id}` });
    return { ...common(a), external_updated_at: ts(a.updated_at), external_id: a.id, contact_id: c, mentorship_external_id: a.mentorship_id, name: a.mentorado_name, email: normalizeEmail(a.mentorado_email), phone: normalizePhone(a.mentorado_phone), title: a.title, scheduled_at: at, duration_minutes: a.duration_minutes, status: a.status };
  });
  const pays = B.payments.map((a) => {
    const c = cid(a.mentorado_email, a.mentorado_phone);
    ev(c, { type: "pagamento_mentoria", title: `Pagamento da mentoria${a.reference_month ? ` (${a.reference_month})` : ""}`, detail: a.method, amount: a.amount ?? 0, occurred_at: ts(a.paid_at) ?? ts(a.created_at) ?? nowIso(), external_ref: `mt:payment:${a.id}`, business_line: "Mentorias" });
    return { ...common(a), external_id: a.id, contact_id: c, mentorship_external_id: a.mentorship_id, name: a.mentorado_name, email: normalizeEmail(a.mentorado_email), phone: normalizePhone(a.mentorado_phone), amount: a.amount, method: a.method, paid_at: ts(a.paid_at), reference_month: a.reference_month };
  });
  const k = "company_id,external_id";
  await upsertAll(client, "crm_mentoria_applications", apps, k);
  await upsertAll(client, "crm_mentoria_bookings", books, k);
  await upsertAll(client, "crm_mentoria_mentorships", ments, k);
  await upsertAll(client, "crm_mentoria_sessions", sess, k);
  await upsertAll(client, "crm_mentoria_payments", pays, k);
  await upsertAll(client, "crm_events", [...new Map(events.map((e) => [e.external_ref!, e])).values()], "company_id,external_ref");
  await recomputeContacts(client, companyId, [...touched], { realtime: true });
  return {
    applications: apps.length, bookings: books.length, mentorships: ments.length, sessions: sess.length, payments: pays.length,
    active_mentorships: ments.filter((m) => isActiveMentorship(m.status)).length, contacts: touched.size,
  };
}

// ---------------------------------------------------------------- WhatsApp
const DAY = 86400000;
export async function importWhatsappChat(client: Client, companyId: string, input: { groupName: string; link?: string | null; text: string; participants?: string[] }) {
  const parsed = parseWhatsApp(input.text);
  const agg = aggregateMembers(parsed, input.participants ?? []);
  if (!parsed.messages.length && !parsed.events.length && !agg.length) throw new Error("Não encontrei mensagens nesse arquivo. Exporte a conversa pelo WhatsApp (sem mídia) e envie o .txt ou .zip.");

  const { data: g, error: gErr } = await client.from("crm_groups")
    .upsert({ company_id: companyId, name: input.groupName, ...(input.link ? { link: input.link } : {}), last_import_at: nowIso() }, { onConflict: "company_id,name" })
    .select("id,name").single();
  if (gErr || !g) throw new Error(gErr?.message ?? "Falha ao salvar grupo");

  const { data: existing } = await client.from("crm_group_members").select("member_key,joined_at,left_at,messages,last_message_at,contact_id").eq("group_id", g.id).limit(20000);
  const ex = new Map((existing ?? []).map((m) => [m.member_key, m]));
  const res = await resolveContacts(client, companyId, agg.filter((a) => a.phone).map((a) => ({ phone: a.phone, email: null, name: null, origin: g.name })));

  const min = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
  const max = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
  const rows = agg.map((a) => {
    const e = ex.get(a.key);
    return {
      company_id: companyId, group_id: g.id, member_key: a.key, display_name: a.name, phone: a.phone,
      contact_id: (a.phone ? res.find(a.phone, null) : null) ?? e?.contact_id ?? null,
      joined_at: min(a.joinedAt, e?.joined_at ?? null), left_at: a.leftAt ?? e?.left_at ?? null,
      messages: Math.max(a.messages, e?.messages ?? 0), last_message_at: max(a.lastMessageAt, e?.last_message_at ?? null),
    };
  });
  await upsertAll(client, "crm_group_members", rows, "group_id,member_key");
  const { data: mem } = await client.from("crm_group_members").select("id,member_key,contact_id,joined_at").eq("group_id", g.id).limit(20000);
  const memId = new Map((mem ?? []).map((m) => [m.member_key, m]));

  const cutoff = new Date(Date.now() - 90 * DAY).toISOString();
  const msgs = parsed.messages.filter((m) => new Date(m.at).toISOString() >= cutoff).map((m) => ({
    company_id: companyId, group_id: g.id, member_id: memId.get(memberKey(m.author))?.id ?? null,
    sent_at: m.at, text: m.text.slice(0, 4000), hash: hashText(`${m.at}|${m.author}|${m.text}`),
  }));
  await upsertAll(client, "crm_group_messages", [...new Map(msgs.map((m) => [m.hash, m])).values()], "group_id,hash", true);
  await client.from("crm_group_messages").delete().eq("company_id", companyId).lt("sent_at", cutoff);

  const events: Tables["crm_events"]["Insert"][] = [];
  const touched = new Set<string>();
  for (const a of agg) {
    const m = memId.get(a.key);
    if (!m?.contact_id) continue;
    touched.add(m.contact_id);
    events.push({ company_id: companyId, contact_id: m.contact_id, type: "entrou_grupo", title: `Entrou em ${g.name}`, source: "whatsapp", occurred_at: m.joined_at ?? a.joinedAt ?? nowIso(), external_ref: `wa:join:${g.id}:${a.key}` });
    for (const d of a.days) {
      if (`${d}T23:59:59-03:00` < cutoff) continue;
      events.push({ company_id: companyId, contact_id: m.contact_id, type: "mensagem_grupo", title: `Mensagem em ${g.name}`, source: "whatsapp", occurred_at: `${d}T12:00:00-03:00`, external_ref: `wa:msg:${g.id}:${a.key}:${d}` });
    }
  }
  await upsertAll(client, "crm_events", events, "company_id,external_ref", true);
  await recomputeContacts(client, companyId, [...touched], { realtime: true });
  return { group: g.name, messages: parsed.messages.length, stored: msgs.length, members: agg.length, linked: touched.size, joins: parsed.events.filter((e) => e.type === "join").length, leaves: parsed.events.filter((e) => e.type === "leave").length };
}
