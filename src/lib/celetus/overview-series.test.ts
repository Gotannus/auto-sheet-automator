/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { hourlyAverage, previousDays, productRanking, saleContribution, spDayHour } from "./overview-series";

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
  test("spDayHour uses São Paulo time", () => {
    expect(spDayHour("2026-12-11T02:30:00Z")).toEqual({ day: "2026-12-10", hour: 23 });
  });
  test("productRanking sums per product and compares with the previous day", () => {
    const rows = [
      { user_id: "a", product_name: "Kit PEI", revenue: 20, sale: true },
      { user_id: "a", product_name: "Kit PEI", revenue: 10, sale: false },
      { user_id: "a", product_name: "Antes Só", revenue: 40, sale: true },
    ];
    const prev = [
      { user_id: "a", product_name: "Kit PEI", revenue: 15, sale: true },
      { user_id: "b", product_name: "Velho", revenue: 5, sale: true },
    ];
    const r = productRanking(rows, prev);
    expect(r.map((x) => x.product_name)).toEqual(["Antes Só", "Kit PEI", "Velho"]);
    expect(r[1]).toMatchObject({ revenue: 30, sales: 1, bumps: 1, prev_revenue: 15, prev_sales: 1 });
    expect(r[0]).toMatchObject({ prev_revenue: 0, prev_sales: 0 });
    expect(productRanking(rows, null)[0]).toMatchObject({ prev_revenue: null, prev_sales: null });
  });
});
