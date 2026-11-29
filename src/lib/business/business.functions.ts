import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyId } from "@/lib/celetus/companies-resolve";
import {
  BUSINESS_LINES,
  CHANNELS,
  businessPeriods,
  monthRange,
  summarizeBusiness,
  type BusinessInputs,
  type PeriodSearch,
} from "./model";

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) => !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
    "Data inválida",
  );
export const businessSearchSchema = z.object({
  period: z.enum(["month", "quarter", "year", "custom"]).optional(),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  start: date.optional(),
  end: date.optional(),
});
async function gotannus(client: SupabaseClient<Database>, userId: string) {
  const id = await resolveCompanyId(client, "gotannus");
  const { data, error } = await client.rpc("has_company_access", {
    _company_id: id,
    _user_id: userId,
  });
  if (error || !data) throw new Error("Sem acesso à Gotannus.");
  return id;
}
async function pages<T>(
  fetchPage: (
    offset: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const result = await fetchPage(offset);
    if (result.error) throw new Error("Não foi possível carregar os lançamentos.");
    const chunk = result.data ?? [];
    rows.push(...chunk);
    if (chunk.length < 500) return rows;
  }
}
export const getBusiness = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => businessSearchSchema.parse(input))
  .handler(async ({ data, context }) => {
    const client = context.supabase as SupabaseClient<Database>;
    const company = await gotannus(client, context.userId);
    const periods = businessPeriods(data as PeriodSearch);
    const start = [periods.current.start, periods.previous.start, periods.chart.start].sort()[0];
    const end = [periods.current.end, periods.previous.end, periods.chart.end].sort().at(-1);
    if (!start || !end) throw new Error("Período inválido.");
    const [products, sales, manual, acquisition, direct, expenses, taxes] = await Promise.all([
      pages((offset) =>
        client
          .from("products")
          .select("id,name,display_name,business_line,src")
          .eq("user_id", company)
          .order("id")
          .range(offset, offset + 499),
      ),
      pages((offset) =>
        client
          .from("celetus_sales")
          .select("product_id,sale_date,commission_value,quantity,kind,status,refunded_at")
          .eq("user_id", company)
          .is("refunded_at", null)
          .gte("sale_date", `${start}T00:00:00-03:00`)
          .lte("sale_date", `${end}T23:59:59.999-03:00`)
          .order("id")
          .range(offset, offset + 499),
      ),
      pages((offset) =>
        client
          .from("business_manual_revenue")
          .select("id,date,line,description,amount,notes")
          .eq("company_id", company)
          .gte("date", start)
          .lte("date", end)
          .order("date")
          .order("id")
          .range(offset, offset + 499),
      ),
      pages((offset) =>
        client
          .from("business_acquisition")
          .select("id,date,channel,amount,new_members,notes")
          .eq("company_id", company)
          .gte("date", start)
          .lte("date", end)
          .order("date")
          .order("id")
          .range(offset, offset + 499),
      ),
      pages((offset) =>
        client
          .from("daily_manual_inputs")
          .select("product_id,date,invest_manual")
          .eq("user_id", company)
          .gte("date", start)
          .lte("date", end)
          .order("id")
          .range(offset, offset + 499),
      ),
      pages((offset) =>
        client
          .from("monthly_expenses_items")
          .select("date,amount")
          .eq("user_id", company)
          .gte("date", start)
          .lte("date", end)
          .order("id")
          .range(offset, offset + 499),
      ),
      pages((offset) =>
        client
          .from("monthly_tax_settings")
          .select("year,month,investment_tax_rate")
          .eq("user_id", company)
          .order("id")
          .range(offset, offset + 499),
      ),
    ]);
    const input = {
      products,
      sales,
      manual,
      acquisition,
      direct,
      expenses,
      taxes,
    } as BusinessInputs;
    const [year, month] = periods.chart.end.split("-").map(Number);
    const chart = Array.from({ length: 6 }, (_, i) => {
      const range = monthRange(year, month - 5 + i);
      const summary = summarizeBusiness(input, range);
      return {
        month: range.start.slice(0, 7),
        acquisition: summary.acquisitionTaxed,
        ...Object.fromEntries(summary.lines.map((l) => [l.line, l.revenue])),
      };
    });
    return {
      current: summarizeBusiness(input, periods.current),
      previous: summarizeBusiness(input, periods.previous),
      periods,
      chart,
    };
  });

const revenueSchema = z.object({
  id: z.string().uuid().optional(),
  date,
  line: z.enum(BUSINESS_LINES),
  description: z.string().trim().min(1).max(255),
  amount: z.number().finite().min(0),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export const saveBusinessRevenue = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => revenueSchema.parse(input))
  .handler(async ({ data, context }) => {
    const client = context.supabase as SupabaseClient<Database>;
    const company = await gotannus(client, context.userId);
    const { id, ...values } = data;
    const result = id
      ? await client
          .from("business_manual_revenue")
          .update(values)
          .eq("id", id)
          .eq("company_id", company)
          .select("id")
          .single()
      : await client
          .from("business_manual_revenue")
          .insert({ ...values, company_id: company })
          .select("id")
          .single();
    if (result.error) throw new Error("Não foi possível salvar a receita.");
    return { ok: true };
  });
const acquisitionSchema = z.object({
  id: z.string().uuid().optional(),
  date,
  channel: z.enum(CHANNELS),
  amount: z.number().finite().min(0),
  new_members: z.number().int().min(0).nullable(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export const saveBusinessAcquisition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => acquisitionSchema.parse(input))
  .handler(async ({ data, context }) => {
    const client = context.supabase as SupabaseClient<Database>;
    const company = await gotannus(client, context.userId);
    const { id, ...values } = data;
    const result = id
      ? await client
          .from("business_acquisition")
          .update(values)
          .eq("id", id)
          .eq("company_id", company)
          .select("id")
          .single()
      : await client
          .from("business_acquisition")
          .insert({ ...values, company_id: company })
          .select("id")
          .single();
    if (result.error) throw new Error("Não foi possível salvar a captação.");
    return { ok: true };
  });
export const deleteBusinessEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), type: z.enum(["revenue", "acquisition"]) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const client = context.supabase as SupabaseClient<Database>;
    const company = await gotannus(client, context.userId);
    const table = data.type === "revenue" ? "business_manual_revenue" : "business_acquisition";
    const result = await client
      .from(table)
      .delete()
      .eq("id", data.id)
      .eq("company_id", company)
      .select("id")
      .single();
    if (result.error) throw new Error("Não foi possível excluir o lançamento.");
    return { ok: true };
  });
export const setBusinessLine = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), line: z.enum(BUSINESS_LINES).nullable() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const client = context.supabase as SupabaseClient<Database>;
    const company = await gotannus(client, context.userId);
    const result = await client
      .from("products")
      .update({ business_line: data.line })
      .eq("id", data.id)
      .eq("user_id", company)
      .select("id")
      .single();
    if (result.error) throw new Error("Não foi possível salvar a linha do produto.");
    return { ok: true };
  });
