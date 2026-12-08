// O que a pessoa preenche ao marcar (tipo da call, WhatsApp, página de vendas, origem e
// problema ou recado) fica no campo `notes` do agendamento, em linhas com rótulo.
// Assim o calendário, o botão de WhatsApp e o Hub CRM leem tudo sem coluna nova.
// Cópia de src/lib/booking-intake.ts do Mentoria (o formato vem de lá): mude os dois juntos.

export type BookingKind = "mentoria" | "raio_x";

export type BookingIntake = {
  kind: BookingKind;
  phone: string | null;
  salesPage: string | null;
  /** De onde a pessoa veio (uma das ORIGINS), quando ela respondeu. */
  origin: string | null;
  /** Problema (Raio X) ou recado (mentoria). */
  text: string | null;
  /** Raio X em 2 encontros de 1 hora: "1 de 2" ou "2 de 2". */
  meeting?: string;
};

/** Opções de "Como você chegou até o Rodrigo?" na página do Raio X. */
export const ORIGINS = ["Grupo gratuito", "YouTube", "Instagram", "Indicação", "Outro"] as const;
export type Origin = (typeof ORIGINS)[number];

/** Texto que vai no convite e na confirmação no lugar do link do Zoom. */
export const ZOOM_LINK_NOTE = "O link do Zoom chega no seu WhatsApp na hora da call.";

export function kindLabel(kind: BookingKind): string {
  return kind === "raio_x" ? "Raio X" : "Mentoria";
}

export function intakeNotes(i: {
  kind: BookingKind;
  phone?: string | null;
  salesPage?: string | null;
  origin?: string | null;
  text?: string | null;
  meeting?: string | null;
}): string | null {
  const lines: string[] = [];
  if (i.kind === "raio_x") lines.push("Tipo: Raio X");
  const meeting = i.meeting?.trim();
  if (meeting) lines.push(`Encontro: ${meeting}`);
  const phone = i.phone?.trim();
  if (phone) lines.push(`WhatsApp: ${phone}`);
  const page = i.salesPage?.trim().replace(/\s+/g, "");
  if (page) lines.push(`Página de vendas: ${page}`);
  const origin = i.origin?.trim();
  if (origin) lines.push(`Origem: ${origin}`);
  const text = i.text?.trim();
  if (text) lines.push(`${i.kind === "raio_x" ? "Problema" : "Recado"}: ${text}`);
  return lines.length ? lines.join("\n") : null;
}

// Agendamento manual guarda o link no fim das notas ("Zoom: https://...").
const TRAILING_ZOOM = /\n*\s*Zoom:\s*(https?:\/\/\S+)\s*$/i;

export function parseIntake(notes: string | null | undefined): BookingIntake {
  const out: BookingIntake = { kind: "mentoria", phone: null, salesPage: null, origin: null, text: null };
  if (!notes) return out;
  const lines = notes.replace(TRAILING_ZOOM, "").split(/\r?\n/);
  let i = 0;
  for (; i < lines.length; i++) {
    const l = lines[i].trim();
    if (/^tipo:\s*raio[\s-]*x$/i.test(l)) {
      out.kind = "raio_x";
      continue;
    }
    const meeting = l.match(/^encontro:\s*(.+)$/i);
    if (meeting) {
      out.meeting = meeting[1].trim();
      continue;
    }
    const phone = l.match(/^whatsapp:\s*(.+)$/i);
    if (phone) {
      out.phone = phone[1].trim();
      continue;
    }
    const page = l.match(/^p[áa]gina de vendas:\s*(.+)$/i);
    if (page) {
      out.salesPage = page[1].trim();
      continue;
    }
    const origin = l.match(/^origem:\s*(.+)$/i);
    if (origin) {
      out.origin = origin[1].trim();
      continue;
    }
    break;
  }
  const rest = lines.slice(i).join("\n").trim().replace(/^(problema|recado):\s*/i, "").trim();
  out.text = rest || null;
  return out;
}

/** Link do Zoom guardado nas notas de um agendamento manual. */
export function zoomUrlFromNotes(notes: string | null | undefined): string | null {
  return notes?.match(TRAILING_ZOOM)?.[1] ?? null;
}

/** Número para o wa.me: só dígitos, com 55 quando é um celular brasileiro sem DDI. */
export function waNumber(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return d.length <= 11 ? `55${d}` : d;
}

/**
 * Abre o WhatsApp na conversa da pessoa com a mensagem e o link prontos.
 * Sem telefone, abre o WhatsApp para escolher o contato.
 */
export function whatsappLink(i: {
  phone: string | null | undefined;
  name: string | null | undefined;
  startISO: string;
  url: string;
  kind: BookingKind;
}): string {
  const first = (i.name ?? "").trim().split(/\s+/)[0];
  const when = new Date(i.startISO).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).replace(",", " às");
  const what = i.kind === "raio_x" ? "call do Raio X" : "mentoria";
  const text = `Oi${first ? `, ${first}` : ""}! Aqui está o link da nossa ${what} (${when}):\n${i.url}`;
  const n = waNumber(i.phone);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(text)}`;
}

/** Link da página de vendas digitado pela pessoa: só http(s); sem esquema, assume https. */
export function safePageUrl(s: string | null | undefined): string | null {
  const t = (s ?? "").trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return null;
  return `https://${t}`;
}
