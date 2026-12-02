import { describe, expect, it } from "bun:test";
import { cleanInstagramUrl, movePatch, sortForColumn } from "./board";
import { normalizeResult } from "./carousel";
import { richSegments } from "./slides";

describe("quadro de conteúdos", () => {
  const now = new Date("2026-12-02T15:00:00Z");
  it("marca a data do post só na primeira vez que sai para Postados ou Deram bom", () => {
    expect(movePatch("postado", { posted_at: null }, now)).toEqual({ status: "postado", posted_at: now.toISOString() });
    expect(movePatch("deu_bom", { posted_at: "2026-11-30T10:00:00Z" }, now)).toEqual({ status: "deu_bom" });
    expect(movePatch("descartado", { posted_at: null }, now)).toEqual({ status: "descartado" });
    expect(movePatch("gerado", { posted_at: "2026-11-30T10:00:00Z" }, now)).toEqual({ status: "gerado" });
  });
  it("ordena Gerados pelos mais novos e Postados pela data do post", () => {
    const rows = [
      { id: "a", status: "postado", created_at: "2026-12-01T00:00:00Z", posted_at: "2026-12-01T10:00:00Z" },
      { id: "b", status: "postado", created_at: "2026-11-01T00:00:00Z", posted_at: "2026-12-02T10:00:00Z" },
    ];
    expect(sortForColumn(rows).map((r) => r.id)).toEqual(["b", "a"]);
  });
  it("aceita só link de post do Instagram", () => {
    expect(cleanInstagramUrl("instagram.com/p/DfD2SiiDdNJ/?igsh=x")).toBe("https://instagram.com/p/DfD2SiiDdNJ/");
    expect(cleanInstagramUrl("https://www.instagram.com/reel/Abc_1-2/")).toBe("https://www.instagram.com/reel/Abc_1-2/");
    expect(cleanInstagramUrl("  ")).toBeNull();
    expect(() => cleanInstagramUrl("https://evil.com/instagram.com/p/x")).toThrow();
  });
  it("card com formato desconhecido vira texto e destaques viram negrito", () => {
    const r = normalizeResult({ aproveitavel: true, carrosseis: [{ conceito: "X", formato: "?", slides: [{ texto: "1" }, { texto: "2" }, { texto: "3" }], legenda: "" }] });
    expect(r.carrosseis[0]!.formato).toBe("texto");
    expect(richSegments("CPA máximo manda", ["CPA máximo"])[0]).toEqual({ t: "CPA máximo", b: true });
  });
});
