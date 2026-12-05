/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { aggregateMembers, groupNameFromFile, parseWhatsApp, phoneFromName } from "./whatsapp";

const ANDROID = `12/03/2024 14:05 - Maria Silva entrou usando o link de convite deste grupo
12/03/2024 14:10 - Maria Silva: Oi pessoal!
continua na linha de baixo
12/03/2024 15:00 - Admin adicionou +55 48 99122-0034 e João
13/03/2024 09:00 - +55 48 99122-0034: Bom dia
14/03/2024 10:00 - João saiu`;
const IOS = `[12/03/2024, 14:05:33] Comunidade Tannus 01: \u200eAna Lima joined using this group's invite link
[12/03/2024, 14:06:01] Ana Lima: Alguém faz mentoria?
[13/03/2024, 08:00:00] Comunidade Tannus 01: \u200eAdmin removed Ana Lima
[13/03/2024, 09:00:00] Comunidade Tannus 01: \u200eBruno left`;

describe("whatsapp parser", () => {
  it("parses Android with multi-line messages and PT system lines", () => {
    const p = parseWhatsApp(ANDROID);
    expect(p.messages).toHaveLength(2);
    expect(p.messages[0]!.text).toBe("Oi pessoal!\ncontinua na linha de baixo");
    expect(p.messages[0]!.at).toBe("2024-03-12T14:10:00-03:00");
    expect(p.events.map((e) => `${e.type}:${e.who}`)).toEqual(["join:Maria Silva", "join:+55 48 99122-0034", "join:João", "leave:João"]);
    const members = aggregateMembers(p);
    const phone = members.find((m) => m.phone === "5548991220034")!;
    expect(phone.messages).toBe(1);
    expect(members.find((m) => m.name === "João")!.leftAt).toBe("2024-03-14T10:00:00-03:00");
  });
  it("parses iOS with seconds and EN system lines", () => {
    const p = parseWhatsApp(IOS);
    expect(p.messages).toEqual([{ at: "2024-03-12T14:06:01-03:00", author: "Ana Lima", text: "Alguém faz mentoria?" }]);
    expect(p.events.map((e) => `${e.type}:${e.who}`)).toEqual(["join:Ana Lima", "leave:Ana Lima", "leave:Bruno"]);
  });
  it("re-parsing the same file gives the same result (idempotent import)", () => {
    expect(parseWhatsApp(ANDROID)).toEqual(parseWhatsApp(ANDROID));
  });
  it("helpers", () => {
    expect(phoneFromName("Maria")).toBeNull();
    expect(groupNameFromFile("Conversa do WhatsApp com Comunidade Tannus 03.txt")).toBe("Comunidade Tannus 03");
    expect(aggregateMembers({ messages: [], events: [] }, ["Carla", "+55 11 98770-4512"])).toHaveLength(2);
  });
});

describe("exportação feita por ferramenta do navegador (mês primeiro, AM/PM)", () => {
  const raw = [
    "As mensagens e as ligações são protegidas com a criptografia de ponta a ponta.",
    "[11/30/26, 12:41:20 AM] Você: Links do grupo",
    "segunda linha",
    "[11/30/26, 7:45:37 AM] - +55 47 9632-6577 saíram",
    "[11/30/26, 8:00:00 AM] - +55 11 98888-7777 entraram usando o link de convite",
    "[12/1/26, 1:05:10 PM] - Ana Mentorada mudou as configurações: somente admins podem enviar mensagens",
    "[12/1/26, 1:06:00 PM] - [Notificação do sistema]",
    "[12/2/26, 8:48:44 PM] +55 21 98267-3050: Valeu, muito top.",
  ].join("\n");
  it("lê a data no formato americano e as linhas do sistema", () => {
    const p = parseWhatsApp(raw);
    expect(p.messages.map((m) => m.at)).toEqual(["2026-11-30T00:41:20-03:00", "2026-12-02T20:48:44-03:00"]);
    expect(p.messages[0]!.text).toBe("Links do grupo\nsegunda linha");
    expect(p.events).toEqual([
      { at: "2026-11-30T07:45:37-03:00", type: "leave", who: "+55 47 9632-6577" },
      { at: "2026-11-30T08:00:00-03:00", type: "join", who: "+55 11 98888-7777" },
    ]);
  });
  it("\"Você\" não vira membro do grupo", () => {
    const agg = aggregateMembers(parseWhatsApp(raw));
    expect(agg.map((a) => a.name).sort()).toEqual(["+55 11 98888-7777", "+55 21 98267-3050", "+55 47 9632-6577"]);
  });
  it("data brasileira continua dia primeiro", () => {
    const p = parseWhatsApp("[02/12/2026, 14:05:33] Ana: oi\n[01/12/2026, 09:00:00] Bia: olá");
    expect(p.messages.map((m) => m.at)).toEqual(["2026-12-02T14:05:33-03:00", "2026-12-01T09:00:00-03:00"]);
  });
});
