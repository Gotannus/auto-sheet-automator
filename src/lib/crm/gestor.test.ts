import { describe, expect, test } from "bun:test";
import { gestorReport } from "./gestor";

const base = {
  today: "2026-12-02",
  sales7: { revenue: 1000, orders: 10 },
  salesPrev7: { revenue: 2000, orders: 20 },
  salesYesterday: { revenue: 100, orders: 1 },
  salesToday: { revenue: 497, orders: 1 },
  agendaToday: ["10:00 Sessão · Ana", "14:00 Raio X · João"],
  raioXMonth: { count: 2, revenue: 994 },
  openApps: { count: 3, oldestDays: 5 },
  activeMentorships: 12,
  openRecoveries: { count: 0, value: 0 },
  newContacts7: 4,
  upcoming7: { calls: 1, raioX: 2, raioXUnpaid: 1, sessions: 6 },
  topProduct: { name: "Raio X do Tannus", revenue: 497 },
};

describe("relatório do Agente Gestor", () => {
  test("resume a semana e lista as ações", () => {
    const r = gestorReport(base);
    expect(r.title).toBe("Resumo do dia 02/12/2026");
    expect(r.summary[0]).toContain("50% abaixo");
    expect(r.summary[2]).toContain("Responder 3 aplicações abertas");
    expect(r.body).toContain("Conferir o pagamento de 1 Raio X agendado");
    expect(r.body).toContain("caiu mais de 20%");
    expect(r.summary[0]).toContain("Hoje até agora: R$");
    expect(r.summary[0]).toContain("em 1 venda.");
    expect(r.summary[1]).toContain("Agenda de hoje: 10:00 Sessão · Ana, 14:00 Raio X · João.");
    expect(r.body).toContain("## Hoje");
  });

  test("dia sem agenda", () => {
    const r = gestorReport({ ...base, agendaToday: [] });
    expect(r.summary[1]).toContain("Agenda de hoje: nada marcado.");
  });

  test("sem pendências", () => {
    const r = gestorReport({ ...base, salesPrev7: { revenue: 0, orders: 0 }, openApps: { count: 0, oldestDays: null }, upcoming7: { calls: 0, raioX: 0, raioXUnpaid: 0, sessions: 0 } });
    expect(r.summary[2]).toBe("Nada urgente hoje: seguir com conteúdo e grupo.");
  });
});
