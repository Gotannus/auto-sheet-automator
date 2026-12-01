/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { autoStage, nextStage, normalizePhone, recommendation, revenueOf, saleCategory, contactKey } from "./model";

describe("crm rules", () => {
  it("normalizes BR phones to 55 + digits", () => {
    expect(normalizePhone("(31) 98812-4410")).toBe("5531988124410");
    expect(normalizePhone("+55 31 98812-4410")).toBe("5531988124410");
  });
  it("keys by phone, else lowercase email", () => {
    expect(contactKey(null, "a@b.com")).toBe("email:a@b.com");
    expect(contactKey("5531988124410", "a@b.com")).toBe("tel:5531988124410");
  });
  it("highest stage wins and never regresses", () => {
    expect(autoStage([{ type: "compra", business_line: "Raio X" }, { type: "compra", business_line: "Infoprodutos" }])).toBe("raio_x");
    expect(nextStage("proposta", "low_ticket")).toBe("proposta");
    expect(nextStage("perdido", "raio_x")).toBe("perdido");
    expect(autoStage([{ type: "compra", business_line: "Mentorias" }])).toBe("mentorado");
  });
  it("recommendation thresholds", () => {
    expect(recommendation(100, 200)).toBe("Escalar");
    expect(recommendation(100, 160)).toBe("Manter");
    expect(recommendation(100, 159)).toBe("Revisar");
    expect(recommendation(0, 500)).toBe("Orgânico");
  });
  it("status mapping and Visão Geral revenue rule", () => {
    expect(saleCategory("Pendente")).toBe("pix_pendente");
    expect(saleCategory("Abandonado")).toBeNull();
    expect(saleCategory("Pago", "2026-01-01")).toBe("reembolso");
    expect(revenueOf({ status: "Pago", recipient: "Produtor", kind: "Principal", quantity: 1, commission_value: 47 })).toBe(47);
    expect(revenueOf({ status: "Pago", recipient: "Coprodutor", kind: "Principal", quantity: 1, commission_value: 47 })).toBe(0);
  });
});
