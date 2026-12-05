import { describe, expect, test } from "bun:test";
import { financeiroReport, growthReport, grupoReport, lastDue, marketingReport, saleOrigin } from "./agents";

describe("horário dos agentes (São Paulo)", () => {
  const at = (iso: string) => new Date(iso);
  test("diário: hoje se já passou da hora, senão ontem", () => {
    expect(lastDue(at("2026-12-04T11:00:00Z"), { hour: 7, minute: 30 }).toISOString()).toBe("2026-12-04T10:30:00.000Z");
    expect(lastDue(at("2026-12-04T10:00:00Z"), { hour: 7, minute: 30 }).toISOString()).toBe("2026-12-03T10:30:00.000Z");
  });
  test("22:00 de São Paulo é 01:00 UTC do dia seguinte", () => {
    expect(lastDue(at("2026-12-05T01:30:00Z"), { hour: 22 }).toISOString()).toBe("2026-12-05T01:00:00.000Z");
    expect(lastDue(at("2026-12-04T23:00:00Z"), { hour: 22 }).toISOString()).toBe("2026-12-04T01:00:00.000Z");
  });
  test("semanal: a última segunda 08:00 já passada", () => {
    // 04/12/2026 é sexta.
    expect(lastDue(at("2026-12-04T15:00:00Z"), { hour: 8, weekday: 1 }).toISOString()).toBe("2026-11-30T11:00:00.000Z");
    expect(lastDue(at("2026-12-07T12:00:00Z"), { hour: 8, weekday: 1 }).toISOString()).toBe("2026-12-07T11:00:00.000Z");
    expect(lastDue(at("2026-12-07T10:00:00Z"), { hour: 8, weekday: 1 }).toISOString()).toBe("2026-11-30T11:00:00.000Z");
    expect(lastDue(at("2026-12-04T15:00:00Z"), { hour: 9, weekday: 3 }).toISOString()).toBe("2026-12-02T12:00:00.000Z");
  });
});

describe("Agente Financeiro", () => {
  const base = {
    today: "2026-12-10", daysInMonth: 31,
    yesterday: { revenue: 500, orders: 2 },
    month: { revenue: 5000, orders: 20 },
    prevMonthSame: { revenue: 10000, orders: 40 },
    prevMonthTotal: 30000,
    lines: [{ line: "Raio X", revenue: 1000, prev: 500 }, { line: "Mentorias", revenue: 4000, prev: 9500 }, { line: "Imersões", revenue: 0, prev: 0 }],
    refunds7: { count: 1, value: 197 },
    pending7: { count: 2, value: 94 },
    invest: { month: 0, lastDate: "2026-07-14" },
    expenses: { month: 0, count: 0 },
  };
  test("projeção, queda e ações", () => {
    const r = financeiroReport(base);
    expect(r.title).toBe("Financeiro de 10/12/2026");
    expect(r.summary[0]).toContain("50% abaixo do mesmo período do mês passado");
    expect(r.summary[0]).toContain("fecha perto de R$");
    expect(r.summary[1]).toContain("Mentorias");
    expect(r.summary[2]).toContain("o último lançamento é de 14/07/2026");
    expect(r.body).toContain("Cobrar 2 pix pendentes");
    expect(r.body).toContain("Olhar 1 reembolso");
    expect(r.body).toContain("Para empatar faltam");
    expect(r.body).not.toContain("Imersões");
    expect(r.body).toContain("Lançar as despesas do mês");
  });
  test("com investimento em dia mostra ROAS e sobra", () => {
    const r = financeiroReport({ ...base, invest: { month: 1000, lastDate: "2026-12-09" }, expenses: { month: 500, count: 3 }, refunds7: { count: 0, value: 0 }, pending7: { count: 0, value: 0 } });
    expect(r.body).toContain("ROAS do mês: 5,00");
    expect(r.body).toContain("Sobra (faturamento − anúncios − despesas): R$");
    expect(r.body).not.toContain("Lançar o investimento");
  });
});

describe("Agente Growth", () => {
  test("semana, funil e oportunidades", () => {
    const p = (cur: number, prev: number) => ({ cur, prev });
    const r = growthReport({
      start: "2026-11-30", end: "2026-12-06",
      revenue: p(3000, 2000), orders: p(10, 8), newContacts: p(5, 10), buyers: p(9, 7), newBuyers: 6, returningBuyers: 3,
      entrada: p(7, 6), raioX: p(2, 1), mentoria: p(1, 0), calls: p(3, 2),
      conversion60: { entry: 40, reachedRaioX: 10 }, openLowTicket: 12, openRaioX: 4,
      topProducts: [{ name: "Raio X do Tannus", revenue: 394, orders: 2 }],
    });
    expect(r.title).toBe("Growth da semana 30/11 a 06/12");
    expect(r.summary[0]).toContain("50% acima da semana anterior");
    expect(r.summary[0]).toContain("6 de primeira vez, 3 voltando");
    expect(r.summary[2]).toContain("Oferecer o Raio X a 12 pessoas");
    expect(r.body).toContain("25% já fez o Raio X (10 de 40)");
    expect(r.body).toContain("Entraram menos contatos");
  });
});

describe("Especialista em grupo", () => {
  const g = { name: "Networking", members: 0, talkers30: 0, msgs30: 0, perDay: 0, status: "Parado" as const, trend: null, lastImportAt: "2026-12-04T10:00:00Z", joined7: 0, left7: 0, buyers: 0, quiet60: 0 };
  test("sem grupo nenhum pede a importação", () => {
    const r = grupoReport({ today: "2026-12-04", groups: [] });
    expect(r.summary[1]).toContain("Exportar a conversa");
  });
  test("grupo importado vazio pede para importar de novo", () => {
    const r = grupoReport({ today: "2026-12-04", groups: [g] });
    expect(r.summary[0]).toBe("Networking: sem membros nem mensagens no Hub.");
    expect(r.summary[1]).toContain("entrou no Hub sem membros e sem mensagens");
  });
  test("grupo parado e importação velha", () => {
    const r = grupoReport({ today: "2026-12-10", groups: [{ ...g, members: 200, talkers30: 2, msgs30: 30, perDay: 1, trend: -0.5, quiet60: 80, buyers: 15 }] });
    expect(r.summary[0]).toContain("Parado, 2 pessoas falando e 1,0 mensagens por dia");
    expect(r.body).toContain("(−50% vs 30 dias antes)");
    expect(r.body).toContain("80 membros do Networking sem falar há 60 dias");
    expect(r.body).toContain("são de 04/12/2026");
  });
});

describe("Marketing e monetização", () => {
  test("origens, conteúdo e investimento", () => {
    const r = marketingReport({
      start: "2026-11-25", end: "2026-12-01", revenue: { cur: 2000, prev: 1000 },
      origins: [
        { label: "link raiox-youtube", product: "Raio X", orders: 4, revenue: 800, buyers: 4, advanced: 4 },
        { label: "sem origem", orders: 5, revenue: 900, buyers: 5, advanced: 1 },
        { label: "link B3ZKWF", orders: 10, revenue: 300, buyers: 10, advanced: 0 },
      ],
      invest: { week: 0, lastDate: null },
      content: { generated: 12, oldestGeneratedDays: 3, posted7: 0, postedTotal: 0, good: 0 },
    });
    expect(r.title).toBe("Marketing da semana 25/11 a 01/12");
    expect(r.summary[0]).toContain("2 origens marcadas; a maior foi link raiox-youtube (Raio X), com R$");
    expect(r.summary[2]).toContain("Postar os 12 carrosséis");
    expect(r.body).toContain("foi link raiox-youtube (Raio X): 4 pessoas");
    expect(r.body).toContain("45% do faturamento da semana veio sem origem");
    expect(r.body).toContain("nenhum lançamento");
  });
  test("origem de cada venda", () => {
    expect(saleOrigin({ campaign_id: "igjLj6af9hQwK21wXxR120254984146590640hQwK21wXxRpaid", utm_source: null, src: null })).toBe("campanha Meta …590640");
    expect(saleOrigin({ campaign_id: null, utm_source: "Instagram ", src: "x" })).toBe("utm instagram");
    expect(saleOrigin({ campaign_id: null, utm_source: null, src: "raiox-youtube" })).toBe("link raiox-youtube");
    expect(saleOrigin({ campaign_id: null, utm_source: " ", src: null })).toBe("sem origem");
  });
});
