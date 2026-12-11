/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { hourlyAverage, previousDays, saleContribution } from "./overview-series";

describe("overview series", () => {
  test("previousDays", () => {
    expect(previousDays("2026-12-01", 2)).toEqual(["2026-11-29", "2026-11-30"]);
  });
  test("saleContribution follows the totals rules", () => {
    expect(saleContribution({ recipient: "Produtor", kind: "principal", commission_value: 10, quantity: 1 })).toEqual({ revenue: 10, sale: true });
    expect(saleContribution({ recipient: "producer", kind: "principal", commission_value: 10, quantity: 2 })).toBeNull();
    expect(saleContribution({ recipient: "produtor", kind: "orderbump", commission_value: 5, quantity: 1 })).toEqual({ revenue: 5, sale: false });
    expect(saleContribution({ recipient: "afiliado", kind: "principal", commission_value: 10, quantity: 1 })).toBeNull();
  });
  test("hourlyAverage buckets by São Paulo hour and divides by days", () => {
    const avg = hourlyAverage(["2026-12-09", "2026-12-10"], [
      { sale_date: "2026-12-09T13:30:00Z", revenue: 20, sale: true }, // 10h SP
      { sale_date: "2026-12-10T13:10:00Z", revenue: 10, sale: true }, // 10h SP
      { sale_date: "2026-12-11T13:10:00Z", revenue: 99, sale: true }, // other day, ignored
    ]);
    expect(avg).toHaveLength(24);
    expect(avg[10]).toEqual({ bucket: "10", revenue: 15, sales: 1 });
    expect(avg[11]!.revenue).toBe(0);
  });
});
