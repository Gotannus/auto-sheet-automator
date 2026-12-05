import { createFileRoute } from "@tanstack/react-router";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/public/mentoria-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
        if (token.length < 32) return json({ ok: false, error: "unauthorized" }, 401);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: settings } = await supabaseAdmin.from("crm_settings").select("company_id, companies(slug)").eq("mentoria_token", token).maybeSingle();
        const slug = (settings?.companies as { slug: string } | null)?.slug;
        if (!settings || slug !== "gotannus") return json({ ok: false, error: "unauthorized" }, 401);

        let body: unknown;
        try { body = await request.json(); } catch { return json({ ok: false, error: "invalid json" }, 400); }
        const { mentoriaPayload, ingestMentoria } = await import("@/lib/crm/ingest");
        const parsed = mentoriaPayload.safeParse(body);
        if (!parsed.success) return json({ ok: false, error: "invalid payload", issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
        try {
          const received = await ingestMentoria(supabaseAdmin, settings.company_id, parsed.data);
          await supabaseAdmin.from("crm_settings").update({ mentoria_last_received_at: new Date().toISOString(), mentoria_last_counts: received }).eq("company_id", settings.company_id);
          // Resumo do Agente Gestor sai sozinho a partir das 07:00 (uma vez por dia).
          const { ensureAgentReports } = await import("@/lib/crm/crm2.functions");
          await ensureAgentReports(supabaseAdmin, settings.company_id);
          return json({ ok: true, received });
        } catch (e) {
          console.error("[mentoria-sync]", e);
          return json({ ok: false, error: "processing failed" }, 500);
        }
      },
    },
  },
});
