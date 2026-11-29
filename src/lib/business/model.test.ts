/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
  BUSINESS_LINES,
  businessPeriods,
  classifyProduct,
  saoPauloDate,
  summarizeBusiness,
  type BusinessInputs,
  type BusinessSale,
} from "./model";
const range = { start: "2026-11-01", end: "2026-11-30" };
const product = {
  id: "p1",
  name: "Imersão",
  display_name: null,
  business_line: null,
  src: "teste",
};
const sale: BusinessSale = {
  product_id: "p1",
  sale_date: "2026-11-10T12:00:00Z",
  commission_value: 100,
  quantity: 1,
  kind: "Principal",
  status: "Pago",
  refunded_at: null,
};
const empty = (): BusinessInputs => ({
  products: [product],
  sales: [],
  manual: [],
  acquisition: [],
  direct: [],
  expenses: [],
  taxes: [],
});
describe("linhas de receita", () => {
  test("oito linhas fixas", () =>
    expect([...BUSINESS_LINES]).toEqual([
      "Imersões",
      "Mentorias",
      "Raio X",
      "Comunidade",
      "Infoprodutos",
      "Indicações",
      "YouTube",
      "Outros",
    ]));
  for (const [name, line] of [
    ["IMERSÃO AO VIVO", "Imersões"],
    ["Gravação do evento", "Imersões"],
    ["MENTORIA Premium", "Mentorias"],
    ["Raio X da operação", "Raio X"],
    ["Afilia 360", "Comunidade"],
    ["Clube de negócios", "Comunidade"],
    ["Livro novo", "Infoprodutos"],
  ] as const) {
    test(`classifica ${name}`, () => expect(classifyProduct({ name: name ?? "" })).toBe(line));
  }
  test("nome visual tem prioridade e acentos são ignorados", () =>
    expect(classifyProduct({ name: "Mentoria", display_name: "GRAVAÇÃO" })).toBe("Imersões"));
  test("escolha manual tem prioridade", () =>
    expect(classifyProduct({ name: "Imersão", business_line: "YouTube" })).toBe("YouTube"));
  test("business_line vazia usa classificação automática", () =>
    expect(classifyProduct({ name: "mentoria", business_line: "" })).toBe("Mentorias"));
});
describe("receitas e custos", () => {
  test("receita usa comissão, OB pertence ao product_id principal", () => {
    const input = empty();
    input.sales = [sale, { ...sale, commission_value: 20, kind: "Orderbump", quantity: 2 }];
    const result = summarizeBusiness(input, range);
    expect(result.revenue).toBe(120);
    expect(result.lines[0]?.principal).toBe(1);
    expect(result.lines[0]?.bumps).toBe(2);
    expect(result.lines[0]?.products.length).toBe(1);
  });
  for (const status of [
    "Reembolso",
    "REFUNDED",
    "Chargeback",
    "ChargedBack",
    "Cancelado",
    "Pendente",
    "TestWebhook",
  ])
    test(`ignora ${status}`, () => {
      const input = empty();
      input.sales = [{ ...sale, status }];
      expect(summarizeBusiness(input, range).revenue).toBe(0);
    });
  test("ignora refunded_at mesmo se status ainda Pago", () => {
    const input = empty();
    input.sales = [{ ...sale, refunded_at: "2026-11-11T12:00:00Z" }];
    expect(summarizeBusiness(input, range).revenue).toBe(0);
  });
  test("sales usam dia em São Paulo, não UTC", () => {
    expect(saoPauloDate(new Date("2026-12-01T02:59:59Z"))).toBe("2026-11-30");
    const input = empty();
    input.sales = [
      { ...sale, sale_date: "2026-12-01T02:59:59Z" },
      { ...sale, sale_date: "2026-12-01T03:00:00Z" },
    ];
    expect(summarizeBusiness(input, range).revenue).toBe(100);
  });
  test("12,15% de imposto padrão sobre captação e tráfego, lucro desconta custos gerais", () => {
    const input = empty();
    input.sales = [{ ...sale, commission_value: 1000 }];
    input.acquisition = [
      {
        id: "a",
        date: "2026-11-10",
        channel: "Meta Ads",
        amount: 100,
        new_members: 10,
        notes: null,
      },
    ];
    input.direct = [{ product_id: "p1", date: "2026-11-10", invest_manual: 200 }];
    input.expenses = [{ date: "2026-11-10", amount: 50 }];
    const r = summarizeBusiness(input, range);
    expect(r.acquisitionTaxed).toBeCloseTo(112.15);
    expect(r.direct).toBeCloseTo(224.3);
    expect(r.investment).toBeCloseTo(336.45);
    expect(r.profit).toBeCloseTo(613.55);
    expect(r.lines[0]?.profit).toBeCloseTo(775.7);
  });
  test("aplica imposto específico de cada mês e respeita taxa zero", () => {
    const input = empty();
    input.taxes = [
      { year: 2026, month: 10, investment_tax_rate: 0.1 },
      { year: 2026, month: 11, investment_tax_rate: 0 },
    ];
    input.direct = [
      { product_id: "p1", date: "2026-10-10", invest_manual: 100 },
      { product_id: "p1", date: "2026-11-10", invest_manual: 100 },
    ];
    input.acquisition = [
      {
        id: "a",
        date: "2026-10-10",
        channel: "Outro",
        amount: 100,
        new_members: null,
        notes: null,
      },
    ];
    const r = summarizeBusiness(input, { start: "2026-10-01", end: "2026-11-30" });
    expect(r.direct).toBeCloseTo(210);
    expect(r.acquisitionTaxed).toBeCloseTo(110);
  });
  test("receitas manuais entram na linha escolhida, ROI exclui YouTube e Outros", () => {
    const input = empty();
    input.sales = [sale];
    input.manual = [
      {
        id: "m",
        date: "2026-11-10",
        line: "Mentorias",
        description: "Pix",
        amount: 200,
        notes: null,
      },
      {
        id: "y",
        date: "2026-11-10",
        line: "YouTube",
        description: "AdSense",
        amount: 100,
        notes: null,
      },
      {
        id: "o",
        date: "2026-11-10",
        line: "Outros",
        description: "Extra",
        amount: 50,
        notes: null,
      },
    ];
    input.acquisition = [
      {
        id: "a",
        date: "2026-11-10",
        channel: "Meta Ads",
        amount: 100,
        new_members: 10,
        notes: null,
      },
    ];
    const r = summarizeBusiness(input, range);
    expect(r.revenue).toBe(450);
    expect(r.groupRoi).toBe(3);
    expect(r.revenuePerMember).toBe(30);
    expect(r.costPerMember).toBeCloseTo(11.215);
  });
  test("zero captação/membros não gera infinito", () => {
    const r = summarizeBusiness(empty(), range);
    expect(r.groupRoi).toBeNull();
    expect(r.costPerMember).toBeNull();
    expect(r.revenuePerMember).toBeNull();
  });
  test("produto com gasto e sem venda continua no lucro da linha", () => {
    const input = empty();
    input.direct = [{ product_id: "p1", date: "2026-11-10", invest_manual: 100 }];
    const r = summarizeBusiness(input, range);
    expect(r.lines[0]?.products.length).toBe(1);
    expect(r.lines[0]?.profit).toBeCloseTo(-112.15);
    expect(r.products.length).toBe(0);
  });
});
describe("períodos e comparação", () => {
  test("padrão mês atual e mês anterior", () => {
    const p = businessPeriods({}, "2026-11-29");
    expect(p.current).toEqual(range);
    expect(p.previous).toEqual({ start: "2026-10-01", end: "2026-10-31" });
  });
  test("últimos três meses e três anteriores", () => {
    const p = businessPeriods({ period: "quarter" }, "2026-11-29");
    expect(p.current).toEqual({ start: "2026-09-01", end: "2026-11-30" });
    expect(p.previous).toEqual({ start: "2026-06-01", end: "2026-08-31" });
  });
  test("ano e ano anterior", () => {
    const p = businessPeriods({ period: "year", year: 2026 }, "2026-11-29");
    expect(p.current).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(p.previous).toEqual({ start: "2025-01-01", end: "2025-12-31" });
  });
  test("personalizado compara mesma duração anterior", () => {
    const p = businessPeriods(
      { period: "custom", start: "2026-11-10", end: "2026-11-14" },
      "2026-11-29",
    );
    expect(p.previous).toEqual({ start: "2026-11-05", end: "2026-11-09" });
  });
  test("gráfico seis meses até o atual", () => {
    expect(businessPeriods({}, "2026-11-29").chart).toEqual({
      start: "2026-06-01",
      end: "2026-11-30",
    });
  });
  test("rejeita datas invertidas", () =>
    expect(() =>
      businessPeriods({ period: "custom", start: "2026-11-14", end: "2026-11-10" }),
    ).toThrow());
});
