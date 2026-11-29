/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
  buildIndicationRevenue,
  indicationRevenueKey,
  type SaleCandidate,
} from "@/routes/api/public/celetus-webhook";

const candidate = (over: Partial<SaleCandidate["row"]> = {}): SaleCandidate => ({
  productCandidates: ["abc"],
  storedSrc: "abc",
  transactionCode: "TX1",
  productName: "A Coragem de Não ser Escolhida",
  row: { commission_value: 0.3, sale_date: "2026-11-29T01:30:00.000Z", ...over },
});

describe("buildIndicationRevenue", () => {
  test("usa userCommission e data de Brasília", () => {
    const entry = buildIndicationRevenue(
      { commission: { userCommission: 0.3, affiliated: [] } },
      [candidate()],
      "TX1",
    );
    expect(entry).toEqual({
      date: "2026-11-28",
      line: "Indicações",
      description: "Indicação Celetus · A Coragem de Não ser Escolhida",
      amount: 0.3,
      notes: indicationRevenueKey("TX1"),
    });
  });

  test("soma comissões de afiliado quando não há userCommission", () => {
    const entry = buildIndicationRevenue(
      { commission: { affiliated: [{ commissionValue: 0.27 }, { commissionValue: 1.94 }] } },
      [candidate()],
      "TX2",
    );
    expect(entry.amount).toBe(2.21);
    expect(entry.notes).toBe("celetus:TX2");
  });

  test("cai na comissão das linhas quando o payload não traz comissão", () => {
    const entry = buildIndicationRevenue({}, [candidate({ commission_value: 0.29 })], "TX3");
    expect(entry.amount).toBe(0.29);
  });
});
