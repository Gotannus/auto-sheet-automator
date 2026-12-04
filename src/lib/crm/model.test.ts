/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { applicationChance, budgetPoints, isOpenApplication, stageReachedAt, STAGES, countsAsActivity, autoStage, nextStage, normalizePhone, recommendation, revenueOf, saleCategory, contactKey, groupEngagement, byEngagement, isActiveMentorship, inCrm, bookingWho, dropSessionsWithBooking, mentoriaStage, normalizeEmail, withMentoria } from "./model";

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
  it("lead stage: checkout without payment sits between engajado and low_ticket", () => {
    expect(STAGES.slice(0, 4)).toEqual(["grupo", "engajado", "lead", "low_ticket"]);
    expect(autoStage([{ type: "pix_pendente" }])).toBe("lead");
    expect(autoStage([{ type: "cancelamento" }])).toBe("lead");
    expect(autoStage([{ type: "pix_pendente" }, { type: "compra", business_line: "Infoprodutos" }])).toBe("low_ticket");
  });
  it("automatic stage events are not activity and use the causing event time", () => {
    expect(countsAsActivity("etapa_alterada")).toBe(false);
    expect(countsAsActivity("compra")).toBe(true);
    const ev = [
      { type: "compra", business_line: "Infoprodutos", occurred_at: "2026-01-01T10:00:00Z" },
      { type: "compra", business_line: "Raio X", occurred_at: "2026-02-01T10:00:00Z" },
      { type: "compra", business_line: "Infoprodutos", occurred_at: "2026-03-01T10:00:00Z" },
    ];
    expect(stageReachedAt(ev, "raio_x")).toBe("2026-02-01T10:00:00Z");
  });
  it("mentoria applications: budget and open status", () => {
    expect(budgetPoints("R$ 3.000–5.000")).toBe(30);
    expect(budgetPoints("R$ 1.000–3.000")).toBe(22);
    expect(budgetPoints("Até R$ 1.000")).toBe(12);
    expect(isOpenApplication("em análise")).toBe(true);
    expect(isOpenApplication("aprovado")).toBe(false);
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(applicationChance({ score: 60, investment: "R$ 3.000–5.000", purchases: 2, createdAt: "2026-12-01T00:00:00Z" }, now)).toBe(80);
  });
  it("group health is engagement only: size does not make a group healthy", () => {
    const big = { members: 1024, talkers30: 6, msgs30: 40, msgsPrev30: 50 };
    const lively = { members: 1022, talkers30: 214, msgs30: 2880, msgsPrev30: 2400 };
    expect(groupEngagement(big).status).toBe("Parado");
    expect(groupEngagement(lively).status).toBe("Saudável");
    expect(groupEngagement(lively).perDay).toBe(96);
    expect(groupEngagement(lively).trend).toBeCloseTo(0.2);
    expect(groupEngagement({ members: 900, talkers30: 12, msgs30: 120, msgsPrev30: 0 })).toMatchObject({ status: "Atenção", trend: null });
    expect([big, lively].sort(byEngagement)[0]).toBe(lively);
  });
});

describe("mentoria ativa", () => {
  const today = "2026-12-02";
  it("status ativo, prazo ou call recente", () => {
    expect(isActiveMentorship({ status: "ativa" }, undefined, today)).toBe(true);
    expect(isActiveMentorship({ status: "finalizada", end_date: "2026-12-09" }, undefined, today)).toBe(true);
    expect(isActiveMentorship({ status: "finalizada", end_date: "2026-11-01", contact_id: "c1" }, new Set(["c1"]), today)).toBe(true);
    expect(isActiveMentorship({ status: "finalizada", end_date: "2026-11-01", contact_id: "c2" }, new Set(["c1"]), today)).toBe(false);
    expect(isActiveMentorship({ status: "cancelada", end_date: "2026-12-30" }, undefined, today)).toBe(false);
  });
});

describe("produtos do CRM", () => {
  it("regra explícita vence a linha; sem regra entram Mentorias, Raio X e Imersões", () => {
    expect(inCrm("p1", "Mentorias", {})).toBe(true);
    expect(inCrm("p1", "Infoprodutos", {})).toBe(false);
    expect(inCrm("p1", "Infoprodutos", { p1: true })).toBe(true);
    expect(inCrm("p1", "Raio X", { p1: false })).toBe(false);
    expect(inCrm(null, "Mentorias", {})).toBe(false);
  });
});

describe("agenda do Mentoria", () => {
  it("booking feito à mão como 'Raio X com Fulano' vira Raio X com o nome certo", () => {
    expect(bookingWho("Mentorado", "Raio X com Claudinho\n\nMeet: https://x", "mentoria")).toEqual({ kind: "raio_x", name: "Claudinho" });
    expect(bookingWho("Ana Souza", "Raio X com Claudinho", "mentoria")).toEqual({ kind: "raio_x", name: "Ana Souza" });
    expect(bookingWho("Ana", "Quero falar com o Rodrigo", "mentoria")).toEqual({ kind: "mentoria", name: "Ana" });
    expect(bookingWho("Ana", "Tipo: Raio X\nProblema: CPA", "raio_x").kind).toBe("raio_x");
  });

  it("sessão no mesmo horário de um booking não conta duas vezes", () => {
    const sessions = [{ scheduled_at: "2026-12-02 22:00:00+00" }, { scheduled_at: "2026-12-03T10:00:00Z" }];
    const bookings = [{ scheduled_at: "2026-12-02T22:00:00.000Z" }];
    expect(dropSessionsWithBooking(sessions, bookings)).toEqual([{ scheduled_at: "2026-12-03T10:00:00Z" }]);
  });
});

describe("etapa vinda do Mentoria Tannus", () => {
  it("e-mail falso do agendamento manual não vira contato", () => {
    expect(normalizeEmail("rodrigo-1234@manual.local")).toBeNull();
    expect(normalizeEmail(" Fulano@Gmail.com ")).toBe("fulano@gmail.com");
  });
  it("call marcada em /agendar, sessão ou mentoria fazem do contato um mentorado", () => {
    const none = { mentorships: [], sessions: [], bookings: [] };
    expect(mentoriaStage(none)).toBeNull();
    const call = { status: "pendente", name: "Bruno", notes: null, kind: "mentoria" as const };
    expect(mentoriaStage({ ...none, bookings: [call, call, call] })).toBe("mentorado");
    expect(mentoriaStage({ ...none, bookings: [call, { ...call, status: "cancelada" }] })).toBe("call");
    expect(mentoriaStage({ ...none, sessions: [{ status: "finalizada" }] })).toBe("mentorado");
    expect(mentoriaStage({ ...none, mentorships: [{ status: "finalizada" }] })).toBe("mentorado");
    expect(mentoriaStage({ ...none, mentorships: [{ status: "cancelada" }] })).toBeNull();
  });
  it("Raio X marcado leva ao Raio X; call cancelada não conta", () => {
    const none = { mentorships: [], sessions: [] };
    expect(mentoriaStage({ ...none, bookings: [{ status: "confirmada", name: "Ana", notes: "Tipo: Raio X\nWhatsApp: 11999999999", kind: "raio_x" }] })).toBe("raio_x");
    expect(mentoriaStage({ ...none, bookings: [{ status: "confirmada", name: "Mentorado", notes: "Raio X com Ana", kind: "mentoria" }] })).toBe("raio_x");
    expect(mentoriaStage({ ...none, bookings: [{ status: "cancelada", name: "Ana", notes: null, kind: "mentoria" }] })).toBeNull();
  });
  it("1 ou 2 calls antigas sem compra: ex-mentorado; com compra, fica onde está", () => {
    const now = Date.parse("2026-12-04T12:00:00Z");
    const old = { status: "pendente", name: "Saulo", notes: null, kind: "mentoria" as const, scheduled_at: "2026-06-06T15:00:00Z" };
    const none = { mentorships: [], sessions: [] };
    expect(mentoriaStage({ ...none, bookings: [old] }, now)).toBe("call_antiga");
    expect(mentoriaStage({ ...none, bookings: [old, { ...old, scheduled_at: "2026-12-07T15:00:00Z" }] }, now)).toBe("call");
    expect(withMentoria("grupo", "call_antiga")).toBe("mentorado");
    expect(withMentoria("low_ticket", "call_antiga")).toBe("low_ticket");
    expect(withMentoria("raio_x", "call_antiga")).toBe("raio_x");
  });
  it("1 ou 2 calls: quem comprou o Raio X fica no Raio X; quem não comprou vira Aplicou", () => {
    expect(withMentoria("raio_x", "call")).toBe("raio_x");
    expect(withMentoria("low_ticket", "call")).toBe("aplicou");
    expect(withMentoria("grupo", "raio_x")).toBe("raio_x");
    expect(withMentoria("mentorado", null)).toBe("mentorado");
    expect(withMentoria("low_ticket", "mentorado")).toBe("mentorado");
  });
});
