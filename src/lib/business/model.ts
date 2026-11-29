import { isOrderbump, isPaid, isPrincipal, norm } from "@/lib/celetus/normalize";

export const BUSINESS_LINES = [
  "Imersões",
  "Mentorias",
  "Raio X",
  "Comunidade",
  "Infoprodutos",
  "Indicações",
  "YouTube",
  "Outros",
] as const;
export type BusinessLine = (typeof BUSINESS_LINES)[number];
export const CHANNELS = ["Meta Ads", "YouTube Ads", "Outro"] as const;
export type PeriodSearch = {
  period?: "month" | "quarter" | "year" | "custom";
  month?: string;
  year?: number;
  start?: string;
  end?: string;
};
export type DateRange = { start: string; end: string };
export const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export function saoPauloDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function dateShift(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function monthRange(year: number, month: number): DateRange {
  return {
    start: new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10),
    end: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  };
}
export function businessPeriods(search: PeriodSearch, today = saoPauloDate()) {
  const [y, m] = (search.month || today.slice(0, 7)).split("-").map(Number);
  const year = search.year || Number(today.slice(0, 4));
  let current: DateRange, previous: DateRange;
  if (search.period === "custom") {
    current = { start: search.start || today, end: search.end || today };
    if (current.end < current.start)
      throw new Error("A data final deve ser igual ou posterior à inicial.");
    const duration =
      Math.round((Date.parse(current.end) - Date.parse(current.start)) / 86400000) + 1;
    previous = { start: dateShift(current.start, -duration), end: dateShift(current.start, -1) };
  } else if (search.period === "year") {
    current = { start: `${year}-01-01`, end: `${year}-12-31` };
    previous = { start: `${year - 1}-01-01`, end: `${year - 1}-12-31` };
  } else if (search.period === "quarter") {
    current = { start: monthRange(y, m - 2).start, end: monthRange(y, m).end };
    previous = { start: monthRange(y, m - 5).start, end: monthRange(y, m - 3).end };
  } else {
    current = monthRange(y, m);
    previous = monthRange(y, m - 1);
  }
  const [cy, cm] = today.split("-").map(Number);
  const chart = { start: monthRange(cy, cm - 5).start, end: monthRange(cy, cm).end };
  return { current, previous, chart };
}
export function classifyProduct(product: {
  business_line?: string | null;
  display_name?: string | null;
  name: string;
}): BusinessLine {
  if (BUSINESS_LINES.includes(product.business_line as BusinessLine))
    return product.business_line as BusinessLine;
  const name = norm(product.display_name || product.name);
  if (name.includes("imersao") || name.includes("gravacao")) return "Imersões";
  if (name.includes("mentoria")) return "Mentorias";
  if (name.includes("raio x")) return "Raio X";
  if (name.includes("afilia 360") || name.includes("clube")) return "Comunidade";
  return "Infoprodutos";
}
export type BusinessProduct = {
  id: string;
  name: string;
  display_name: string | null;
  business_line: string | null;
  src: string;
};
export type BusinessSale = {
  product_id: string;
  sale_date: string;
  commission_value: number;
  quantity: number;
  kind: string;
  status: string;
  refunded_at: string | null;
};
export type ManualRevenue = {
  id: string;
  date: string;
  line: BusinessLine;
  description: string;
  amount: number;
  notes: string | null;
};
export type Acquisition = {
  id: string;
  date: string;
  channel: (typeof CHANNELS)[number];
  amount: number;
  new_members: number | null;
  notes: string | null;
};
export type BusinessInputs = {
  products: BusinessProduct[];
  sales: BusinessSale[];
  manual: ManualRevenue[];
  acquisition: Acquisition[];
  direct: { product_id: string; date: string; invest_manual: number | null }[];
  expenses: { date: string; amount: number }[];
  taxes: { year: number; month: number; investment_tax_rate: number }[];
};
export const validBusinessSale = (s: BusinessSale) =>
  !s.refunded_at &&
  !/refund|reembols|chargeback|chargedback/.test(norm(s.status)) &&
  isPaid(s.status);
export function summarizeBusiness(input: BusinessInputs, range: DateRange) {
  const within = (date: string) => date >= range.start && date <= range.end;
  const tax = (date: string) =>
    input.taxes.find(
      (t) => t.year === Number(date.slice(0, 4)) && t.month === Number(date.slice(5, 7)),
    )?.investment_tax_rate ?? 0.1215;
  const productRows = input.products.map((p) => ({
    ...p,
    label: p.display_name || p.name,
    line: classifyProduct(p),
    revenue: 0,
    direct: 0,
    principal: 0,
    bumps: 0,
    hasSales: false,
  }));
  const map = new Map(productRows.map((p) => [p.id, p]));
  for (const sale of input.sales) {
    if (!validBusinessSale(sale) || !within(saoPauloDate(new Date(sale.sale_date)))) continue;
    const p = map.get(sale.product_id);
    if (!p) continue;
    p.hasSales = true;
    p.revenue += Number(sale.commission_value);
    if (isPrincipal(sale.kind)) p.principal += Number(sale.quantity);
    if (isOrderbump(sale.kind)) p.bumps += Number(sale.quantity);
  }
  for (const d of input.direct) {
    if (!within(d.date)) continue;
    const p = map.get(d.product_id);
    if (p) p.direct += Number(d.invest_manual ?? 0) * (1 + tax(d.date));
  }
  const manual = input.manual.filter((r) => within(r.date));
  const acquisition = input.acquisition.filter((r) => within(r.date));
  const lines = BUSINESS_LINES.map((line) => {
    const products = productRows.filter((p) => p.line === line && (p.hasSales || p.direct !== 0));
    const manualRevenue = manual
      .filter((r) => r.line === line)
      .reduce((s, r) => s + Number(r.amount), 0);
    const revenue = products.reduce((s, p) => s + p.revenue, manualRevenue);
    const direct = products.reduce((s, p) => s + p.direct, 0);
    return {
      line,
      revenue,
      direct,
      profit: revenue - direct,
      manualRevenue,
      principal: products.reduce((s, p) => s + p.principal, 0),
      bumps: products.reduce((s, p) => s + p.bumps, 0),
      products,
    };
  });
  const revenue = lines.reduce((s, l) => s + l.revenue, 0);
  const direct = lines.reduce((s, l) => s + l.direct, 0);
  const acquisitionRaw = acquisition.reduce((s, a) => s + Number(a.amount), 0);
  const acquisitionTaxed = acquisition.reduce(
    (s, a) => s + Number(a.amount) * (1 + tax(a.date)),
    0,
  );
  const expenses = input.expenses
    .filter((e) => within(e.date))
    .reduce((s, e) => s + Number(e.amount), 0);
  const members = acquisition.reduce((s, a) => s + Number(a.new_members ?? 0), 0);
  const groupRevenue = lines
    .filter((l) => l.line !== "YouTube" && l.line !== "Outros")
    .reduce((s, l) => s + l.revenue, 0);
  return {
    lines,
    revenue,
    direct,
    acquisitionRaw,
    acquisitionTaxed,
    expenses,
    investment: direct + acquisitionTaxed,
    profit: revenue - direct - acquisitionTaxed - expenses,
    groupRoi: acquisitionRaw > 0 ? groupRevenue / acquisitionRaw : null,
    members,
    costPerMember: members > 0 ? acquisitionTaxed / members : null,
    revenuePerMember: members > 0 ? groupRevenue / members : null,
    products: productRows.filter((p) => p.hasSales),
    manual,
    acquisition,
  };
}
export type BusinessSummary = ReturnType<typeof summarizeBusiness>;
