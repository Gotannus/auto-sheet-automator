-- Quadro de Conteúdos do CRM: carrosséis de Instagram feitos a partir das
-- mentorias e Raio X. O Claude cria os cards (Gerados); o dono arrasta para
-- Postados, Deram bom ou Descartados. Só o post fica aqui, nunca a transcrição.
CREATE TABLE public.crm_content_posts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'gerado' CHECK (status IN ('gerado', 'postado', 'deu_bom', 'descartado')),
 source text NOT NULL DEFAULT 'zoom',
 source_ref text,
 option_index integer NOT NULL DEFAULT 1,
 call_kind text,
 recorded_at timestamptz,
 conceito text NOT NULL,
 ideia_central text NOT NULL DEFAULT '',
 formato text NOT NULL DEFAULT 'texto' CHECK (formato IN ('texto', 'tweet', 'conceito')),
 slides jsonb NOT NULL DEFAULT '[]'::jsonb,
 legenda text NOT NULL DEFAULT '',
 hashtags text[] NOT NULL DEFAULT '{}',
 alertas text[] NOT NULL DEFAULT '{}',
 instagram_url text,
 notes text,
 posted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, source, source_ref, option_index));
CREATE INDEX crm_content_posts_board ON public.crm_content_posts(company_id, status, created_at DESC);
CREATE TRIGGER crm_content_posts_updated BEFORE UPDATE ON public.crm_content_posts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_content_posts TO authenticated;
GRANT ALL ON public.crm_content_posts TO service_role;
ALTER TABLE public.crm_content_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_content_posts FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
