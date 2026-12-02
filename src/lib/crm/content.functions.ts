// Quadro de Conteúdos: carrosséis gerados das mentorias (cards criados pelo Claude).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ctx } from "./crm.functions";
import { CONTENT_STATUSES, cleanInstagramUrl, movePatch } from "./content/board";
import { normalizeResult } from "./content/carousel";

const COLS = "id,status,source,source_ref,option_index,call_kind,recorded_at,conceito,ideia_central,formato,slides,legenda,hashtags,alertas,instagram_url,notes,posted_at,created_at";

export const listCrmContent = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { client, company } = await ctx(context);
    const { data, error } = await client.from("crm_content_posts").select(COLS).eq("company_id", company).order("created_at", { ascending: false }).limit(500);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => {
      // Mesmo formato que a tela desenha; slide quebrado é descartado aqui.
      const [c] = normalizeResult({ aproveitavel: true, carrosseis: [{ ...r, slides: r.slides }] }).carrosseis;
      return { ...r, slides: c?.slides ?? [], formato: c?.formato ?? "texto" };
    });
  });

const id = z.string().uuid();

export const moveCrmContent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id, status: z.enum(CONTENT_STATUSES) }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const { data: cur, error } = await client.from("crm_content_posts").select("posted_at").eq("company_id", company).eq("id", data.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!cur) throw new Error("Post não encontrado.");
    const { error: e2 } = await client.from("crm_content_posts").update(movePatch(data.status, cur)).eq("company_id", company).eq("id", data.id);
    if (e2) throw new Error(e2.message);
    return { ok: true };
  });

export const updateCrmContent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id, instagram_url: z.string().max(500).optional(), notes: z.string().max(5000).optional() }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const patch: { instagram_url?: string | null; notes?: string | null } = {};
    if (data.instagram_url !== undefined) patch.instagram_url = cleanInstagramUrl(data.instagram_url);
    if (data.notes !== undefined) patch.notes = data.notes.trim() || null;
    const { error } = await client.from("crm_content_posts").update(patch).eq("company_id", company).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true, instagram_url: patch.instagram_url };
  });

export const deleteCrmContent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id }).parse(i))
  .handler(async ({ data, context }) => {
    const { client, company } = await ctx(context);
    const { error } = await client.from("crm_content_posts").delete().eq("company_id", company).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
