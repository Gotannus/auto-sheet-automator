import { describe, expect, it } from "bun:test";
import { cleanInstagramUrl, movePatch, postingPlan, sortForColumn } from "./board";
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
  it("ordena Gerados na ordem da fila: opções 1 das calls mais antigas primeiro", () => {
    const rows = [
      { id: "novo1", status: "gerado", option_index: 1, created_at: "2026-12-05T00:00:00Z", posted_at: null },
      { id: "velho2", status: "gerado", option_index: 2, created_at: "2026-12-01T00:00:00Z", posted_at: null },
      { id: "velho1", status: "gerado", option_index: 1, created_at: "2026-12-01T00:00:00Z", posted_at: null },
    ];
    expect(sortForColumn(rows).map((r) => r.id)).toEqual(["velho1", "novo1", "velho2"]);
  });
  it("agenda 1 carrossel às 8h e 1 às 20h e reconhece o que já foi postado hoje", () => {
    const rows = [
      { id: "feito", status: "postado", option_index: 1, created_at: "2026-12-01T00:00:00Z", posted_at: "2026-12-07T11:10:00Z" }, // 8h10 em SP
      { id: "a", status: "gerado", option_index: 1, created_at: "2026-12-02T00:00:00Z", posted_at: null },
      { id: "b", status: "gerado", option_index: 1, created_at: "2026-12-03T00:00:00Z", posted_at: null },
      { id: "c", status: "gerado", option_index: 2, created_at: "2026-12-02T00:00:00Z", posted_at: null },
    ];
    const plan = postingPlan(rows, new Date("2026-12-07T22:00:00Z")); // 19h em SP
    expect(plan.map((p) => `${p.dayLabel} ${p.slot.hour}h ${p.posted?.id ?? p.next?.id ?? "-"}`)).toEqual(["Hoje 8h feito", "Hoje 20h a", "Amanhã 8h b", "Amanhã 20h c"]);
    expect(plan[1]!.at).toBe("2026-12-07T23:00:00.000Z");
    expect(plan.some((p) => p.late)).toBe(false);
    const tarde = postingPlan(rows.slice(1), new Date("2026-12-07T15:00:00Z")); // meio-dia, manhã sem post
    expect(tarde[0]!.late).toBe(true);
    expect(tarde[0]!.next?.id).toBe("a");
  });
  it("dois posts na mesma noite cumprem os dois horários do dia", () => {
    const rows = [
      { id: "p1", status: "postado", option_index: 1, created_at: "2026-12-01T00:00:00Z", posted_at: "2026-12-07T21:45:00Z" },
      { id: "p2", status: "postado", option_index: 1, created_at: "2026-12-01T00:00:00Z", posted_at: "2026-12-07T21:46:00Z" },
      { id: "a", status: "gerado", option_index: 1, created_at: "2026-12-02T00:00:00Z", posted_at: null },
    ];
    const plan = postingPlan(rows, new Date("2026-12-07T22:50:00Z"));
    expect(plan.map((p) => `${p.dayLabel} ${p.slot.hour}h ${p.posted?.id ?? p.next?.id ?? "-"}`)).toEqual(["Hoje 8h p2", "Hoje 20h p1", "Amanhã 8h a", "Amanhã 20h -"]);
    expect(plan.some((p) => p.late)).toBe(false);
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
