ALTER TABLE public.products ADD COLUMN business_line text;

CREATE TABLE public.business_manual_revenue (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id),
 date date NOT NULL,
 line text NOT NULL CHECK (line IN ('Imersões','Mentorias','Raio X','Comunidade','Infoprodutos','Indicações','YouTube','Outros')),
 description text NOT NULL,
 amount numeric NOT NULL DEFAULT 0 CHECK (amount >= 0),
 notes text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_manual_revenue TO authenticated;
GRANT ALL ON public.business_manual_revenue TO service_role;
ALTER TABLE public.business_manual_revenue ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company business revenue" ON public.business_manual_revenue FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
CREATE INDEX business_manual_revenue_company_date ON public.business_manual_revenue(company_id, date);
CREATE TRIGGER business_manual_revenue_updated BEFORE UPDATE ON public.business_manual_revenue FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.business_acquisition (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id),
 date date NOT NULL,
 channel text NOT NULL CHECK (channel IN ('Meta Ads','YouTube Ads','Outro')),
 amount numeric NOT NULL DEFAULT 0 CHECK (amount >= 0),
 new_members integer CHECK (new_members >= 0),
 notes text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_acquisition TO authenticated;
GRANT ALL ON public.business_acquisition TO service_role;
ALTER TABLE public.business_acquisition ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company business acquisition" ON public.business_acquisition FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
CREATE INDEX business_acquisition_company_date ON public.business_acquisition(company_id, date);
CREATE TRIGGER business_acquisition_updated BEFORE UPDATE ON public.business_acquisition FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();