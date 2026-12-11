// Pure helpers for the Visão Geral revenue chart (additive output only).
export type SeriesPoint = { bucket: string; revenue: number; sales: number };

function spParts(iso: string) {
  // São Paulo has no DST (UTC-3), same offset the overview queries use.
  const d = new Date(new Date(iso).getTime() - 3 * 60 * 60 * 1000).toISOString();
  return { day: d.slice(0, 10), hour: d.slice(11, 13) };
}

function daysBetween(from: string, to: string) {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end && out.length < 400) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** One empty point per hour (single day) or per day (range). */
export function emptySeries(from: string, to: string): Map<string, SeriesPoint> {
  const keys =
    from === to
      ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"))
      : daysBetween(from, to);
  return new Map(keys.map((k) => [k, { bucket: k, revenue: 0, sales: 0 }]));
}

export function seriesKey(saleDate: string, from: string, to: string) {
  const p = spParts(saleDate);
  return from === to ? p.hour : p.day;
}

export type CompareSeries = { days: string[]; avg: SeriesPoint[] };

/**
 * Revenue a sale adds under the same rules as the Visão Geral company totals
 * (producer rows only; a main sale with quantity 1 counts as a sale; a bump adds revenue).
 * Indication sales must be filtered out by the caller.
 */
export function saleContribution(s: {
  recipient: string | null;
  kind: string | null;
  commission_value: number | null;
  quantity: number | null;
}): { revenue: number; sale: boolean } | null {
  const rec = String(s.recipient ?? "").toLowerCase();
  if (rec !== "produtor" && rec !== "producer") return null;
  const kind = String(s.kind ?? "").toLowerCase();
  const commission = Number(s.commission_value ?? 0);
  if (kind === "principal" || kind === "main") {
    return Number(s.quantity ?? 1) === 1 ? { revenue: commission, sale: true } : null;
  }
  if (kind === "orderbump" || kind === "order_bump" || kind === "bump") {
    return { revenue: commission, sale: false };
  }
  return null;
}

/** Average per hour (São Paulo) across the given days. */
export function hourlyAverage(
  days: string[],
  rows: Array<{ sale_date: string; revenue: number; sale: boolean }>,
): SeriesPoint[] {
  const out = [...emptySeries("x", "x").values()];
  const wanted = new Set(days);
  for (const r of rows) {
    const p = spParts(r.sale_date);
    if (!wanted.has(p.day)) continue;
    const pt = out[Number(p.hour)]!;
    pt.revenue += r.revenue;
    if (r.sale) pt.sales += 1;
  }
  const n = Math.max(1, days.length);
  return out.map((pt) => ({ bucket: pt.bucket, revenue: pt.revenue / n, sales: pt.sales / n }));
}

export function previousDays(ymd: string, count: number) {
  const out: string[] = [];
  for (let i = count; i >= 1; i--) {
    const d = new Date(`${ymd}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/** São Paulo day (YYYY-MM-DD) and hour (0-23) of an ISO timestamp. */
export function spDayHour(iso: string) {
  const p = spParts(iso);
  return { day: p.day, hour: Number(p.hour) };
}

export type ProductRow = {
  user_id: string;
  product_name: string;
  revenue: number;
  sales: number;
  bumps: number;
  /** Same product on the previous day (up to the same hour when looking at today); null when not compared. */
  prev_revenue: number | null;
  prev_sales: number | null;
};

type ProductInput = { user_id: string; product_name: string | null; revenue: number; sale: boolean };

/** Revenue and sales per product (per company), highest revenue first. */
export function productRanking(rows: ProductInput[], prevRows: ProductInput[] | null): ProductRow[] {
  const map = new Map<string, ProductRow>();
  const get = (r: ProductInput) => {
    const name = (r.product_name ?? "").trim() || "—";
    const k = `${r.user_id}::${name}`;
    let row = map.get(k);
    if (!row) {
      row = {
        user_id: r.user_id,
        product_name: name,
        revenue: 0,
        sales: 0,
        bumps: 0,
        prev_revenue: prevRows ? 0 : null,
        prev_sales: prevRows ? 0 : null,
      };
      map.set(k, row);
    }
    return row;
  };
  for (const r of rows) {
    const row = get(r);
    row.revenue += r.revenue;
    if (r.sale) row.sales += 1;
    else row.bumps += 1;
  }
  for (const r of prevRows ?? []) {
    const row = get(r);
    row.prev_revenue = (row.prev_revenue ?? 0) + r.revenue;
    if (r.sale) row.prev_sales = (row.prev_sales ?? 0) + 1;
  }
  return [...map.values()]
    .filter((r) => r.revenue > 0 || r.sales > 0 || (r.prev_revenue ?? 0) > 0)
    .sort((a, b) => b.revenue - a.revenue || (b.prev_revenue ?? 0) - (a.prev_revenue ?? 0));
}
