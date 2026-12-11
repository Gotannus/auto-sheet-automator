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
