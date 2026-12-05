// Pure parser for WhatsApp "Export chat" files (Android and iOS, PT and EN), and for exports made by
// browser tools ("[11/30/26, 7:45:37 AM] - +55 ... saíram"), which write the date month first.
import { normalizePhone } from "./model";

export type WaMessage = { at: string; author: string; text: string };
export type WaSystem = { at: string; type: "join" | "leave"; who: string };
export type WaParsed = { messages: WaMessage[]; events: WaSystem[] };

const INVIS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
// Android: 12/03/2024 14:05 - Nome: msg   (also "12/03/24, 2:05 PM - ...")
const ANDROID = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s?([ap]\.?\s?m\.?)?\s[-–]\s(.*)$/i;
// iOS: [12/03/2024, 14:05:33] Nome: msg
const IOS = /^\[(\d{1,2})\/(\d{1,2})\/(\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s?([ap]\.?\s?m\.?)?\]\s(.*)$/i;

function toIso(d: string, m: string, y: string, h: string, mi: string, s: string | undefined, ampm: string | undefined) {
  let year = Number(y); if (year < 100) year += 2000;
  let hour = Number(h);
  if (ampm) { const pm = /p/i.test(ampm); if (pm && hour < 12) hour += 12; if (!pm && hour === 12) hour = 0; }
  const p = (n: number | string) => String(n).padStart(2, "0");
  return `${year}-${p(m)}-${p(d)}T${p(hour)}:${p(mi)}:${p(s ?? 0)}-03:00`;
}
const splitNames = (s: string) => s.split(/,\s*|\s+e\s+|\s+and\s+/).map((x) => x.trim()).filter(Boolean);
const SELF = /^(voce|você|you)$/i;

/** Classifies a system line. Returns join/leave targets or null. */
export function systemEvent(text: string): { type: "join" | "leave"; who: string[] } | null {
  const t = text.replace(INVIS, "").trim().replace(/\.$/, "");
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(.+?) entrou usando o link/i)) || (m = t.match(/^(.+?) joined using/i))) return { type: "join", who: [m[1]!] };
  if ((m = t.match(/^(.+?) entraram usando o link/i))) return { type: "join", who: splitNames(m[1]!) };
  if ((m = t.match(/^(.+?) entrou$/i)) || (m = t.match(/^(.+?) joined$/i))) return { type: "join", who: [m[1]!] };
  if ((m = t.match(/^(.+?) entraram$/i))) return { type: "join", who: splitNames(m[1]!) };
  if ((m = t.match(/^.+? adicionou (.+)$/i)) || (m = t.match(/^.+? added (.+)$/i))) return { type: "join", who: splitNames(m[1]!) };
  if ((m = t.match(/^(.+?) saiu$/i)) || (m = t.match(/^(.+?) left$/i))) return { type: "leave", who: [m[1]!] };
  if ((m = t.match(/^(.+?) sa[ií]ram$/i))) return { type: "leave", who: splitNames(m[1]!) };
  if ((m = t.match(/^.+? removeu (.+)$/i)) || (m = t.match(/^.+? removed (.+)$/i))) return { type: "leave", who: splitNames(m[1]!) };
  return null;
}

export function parseWhatsApp(raw: string): WaParsed {
  const messages: WaMessage[] = [], events: WaSystem[] = [];
  let last: WaMessage | null = null;
  const pushSystem = (at: string, body: string) => {
    const ev = systemEvent(body);
    if (ev) for (const who of ev.who) if (!SELF.test(who)) events.push({ at, type: ev.type, who: who.replace(INVIS, "").trim() });
  };
  const lines = raw.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/^[‎﻿]+/, ""));
  const heads = lines.map((l) => l.match(IOS) ?? l.match(ANDROID));
  // Dia primeiro (Brasil), a não ser que o arquivo mostre o contrário (segundo número acima de 12).
  const dayFirst = heads.some((h) => h && Number(h[1]) > 12) || !heads.some((h) => h && Number(h[2]) > 12);
  lines.forEach((line, i) => {
    const m = heads[i];
    if (!m) { if (last && line.trim()) last.text += `\n${line.replace(INVIS, "")}`; return; }
    const at = dayFirst ? toIso(m[1]!, m[2]!, m[3]!, m[4]!, m[5]!, m[6], m[7]) : toIso(m[2]!, m[1]!, m[3]!, m[4]!, m[5]!, m[6], m[7]);
    const rest = m[8]!;
    last = null;
    // Ferramentas de exportação escrevem as linhas do sistema como "[data] - texto".
    if (line.startsWith("[") && /^[-–]\s/.test(rest)) { pushSystem(at, rest.replace(/^[-–]\s+/, "")); return; }
    const sep = rest.indexOf(": ");
    if (sep < 0) { pushSystem(at, rest); return; }
    const author = rest.slice(0, sep).replace(INVIS, "").trim();
    const body = rest.slice(sep + 2);
    // iOS writes system lines as "<group>: ‎<event>".
    if (/^\s*‎/.test(body) && systemEvent(body)) { pushSystem(at, body); return; }
    const text = body.replace(INVIS, "").trim();
    if (!text) return;
    last = { at, author, text };
    messages.push(last);
  });
  return { messages, events };
}

/** Phone for a display name that is a number, else null. */
export function phoneFromName(name: string) {
  const n = name.replace(INVIS, "").trim();
  if (!/^\+?[\d\s().-]+$/.test(n)) return null;
  const d = n.replace(/\D/g, "");
  return d.length >= 10 ? normalizePhone(d) : null;
}
export const memberKey = (name: string) => {
  const p = phoneFromName(name);
  return p ? `tel:${p}` : `name:${name.replace(INVIS, "").trim().toLowerCase()}`;
};

/** Small stable hash (FNV-1a, hex) for message de-duplication. */
export function hashText(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0") + s.length.toString(36);
}

export type MemberAgg = { key: string; name: string; phone: string | null; messages: number; lastMessageAt: string | null; joinedAt: string | null; leftAt: string | null; days: Set<string> };
/** Aggregates per member (messages, first join, last leave if after last join). */
export function aggregateMembers(p: WaParsed, participants: string[] = []) {
  const m = new Map<string, MemberAgg & { lastJoin: string | null }>();
  const get = (name: string) => {
    const key = memberKey(name);
    let a = m.get(key);
    if (!a) { a = { key, name: name.trim(), phone: phoneFromName(name), messages: 0, lastMessageAt: null, joinedAt: null, leftAt: null, lastJoin: null, days: new Set() }; m.set(key, a); }
    return a;
  };
  for (const e of p.events) {
    const a = get(e.who);
    if (e.type === "join") { if (!a.joinedAt || e.at < a.joinedAt) a.joinedAt = e.at; if (!a.lastJoin || e.at > a.lastJoin) a.lastJoin = e.at; }
    else if (!a.leftAt || e.at > a.leftAt) a.leftAt = e.at;
  }
  for (const msg of p.messages) {
    if (SELF.test(msg.author)) continue; // "Você" é o dono do celular que exportou, não um membro.
    const a = get(msg.author);
    a.messages++;
    if (!a.lastMessageAt || msg.at > a.lastMessageAt) a.lastMessageAt = msg.at;
    if (!a.joinedAt || msg.at < a.joinedAt) a.joinedAt = msg.at;
    a.days.add(msg.at.slice(0, 10));
  }
  for (const name of participants.map((x) => x.trim()).filter(Boolean)) get(name);
  return [...m.values()].map((a) => {
    const back = (a.lastJoin && a.leftAt && a.lastJoin > a.leftAt) || (a.lastMessageAt && a.leftAt && a.lastMessageAt > a.leftAt);
    const { lastJoin: _lj, ...rest } = a;
    return { ...rest, leftAt: back ? null : a.leftAt };
  });
}

/** "Conversa do WhatsApp com X.txt" / "WhatsApp Chat with X.txt" → "X". */
export function groupNameFromFile(file: string) {
  const base = file.replace(/\.(txt|zip)$/i, "");
  const m = base.match(/(?:Conversa do WhatsApp com|WhatsApp Chat (?:with|-))\s*(.+)$/i);
  return (m?.[1] ?? base).trim();
}
