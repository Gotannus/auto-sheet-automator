import { describe, expect, test } from "bun:test";
import { parseIntake, safePageUrl } from "./intake";

describe("intake do agendamento (formato do Mentoria)", () => {
  test("lê o Raio X das notas", () => {
    expect(parseIntake("Tipo: Raio X\nWhatsApp: 11988887777\nPágina de vendas: exemplo.com\nProblema: CPA alto")).toEqual({
      kind: "raio_x", phone: "11988887777", salesPage: "exemplo.com", text: "CPA alto",
    });
    expect(parseIntake("Quero falar de tráfego").kind).toBe("mentoria");
  });

  test("link da página de vendas", () => {
    expect(safePageUrl("exemplo.com/oferta")).toBe("https://exemplo.com/oferta");
    expect(safePageUrl("http://a.com")).toBe("http://a.com");
    expect(safePageUrl("javascript:alert(1)")).toBeNull();
    expect(safePageUrl("  ")).toBeNull();
  });
});
