CREATE TABLE public.crm_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 contact_key text NOT NULL,
 name text,
 email text,
 phone text,
 origin text,
 stage text NOT NULL DEFAULT 'grupo' CHECK (stage IN ('grupo','engajado','low_ticket','raio_x','aplicou','proposta','mentorado','perdido')),
 score integer NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
 ltv numeric NOT NULL DEFAULT 0,
 purchases integer NOT NULL DEFAULT 0,
 first_contact_at timestamptz,
 last_activity_at timestamptz,
 entry_campaign text,
 entry_adset text,
 entry_ad text,
 tags text[] NOT NULL DEFAULT '{}',
 notes text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, contact_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_contacts TO authenticated;
GRANT ALL ON public.crm_contacts TO service_role;
ALTER TABLE public.crm_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company crm contacts" ON public.crm_contacts FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
CREATE INDEX crm_contacts_company_phone ON public.crm_contacts(company_id, phone);
CREATE INDEX crm_contacts_company_email ON public.crm_contacts(company_id, email);
CREATE INDEX crm_contacts_company_stage ON public.crm_contacts(company_id, stage);
CREATE TRIGGER crm_contacts_updated BEFORE UPDATE ON public.crm_contacts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.crm_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 contact_id uuid NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
 type text NOT NULL CHECK (type IN ('compra','pix_pendente','reembolso','cancelamento','entrou_grupo','mensagem_grupo','aplicacao','sessao','pagamento_mentoria','etapa_alterada','nota')),
 title text NOT NULL,
 detail text,
 amount numeric,
 source text NOT NULL CHECK (source IN ('celetus','hotmart','mentoria','whatsapp','manual')),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 external_ref text,
 product_id uuid,
 business_line text,
 transaction_code text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, external_ref)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_events TO authenticated;
GRANT ALL ON public.crm_events TO service_role;
ALTER TABLE public.crm_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company crm events" ON public.crm_events FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
CREATE INDEX crm_events_company_contact ON public.crm_events(company_id, contact_id, occurred_at DESC);
CREATE INDEX crm_events_company_time ON public.crm_events(company_id, occurred_at DESC);

CREATE TABLE public.crm_recovery (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 contact_id uuid NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
 product_id uuid,
 product_name text,
 amount numeric NOT NULL DEFAULT 0,
 external_ref text NOT NULL,
 pending_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','recuperado','perdido')),
 recovered_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, external_ref)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_recovery TO authenticated;
GRANT ALL ON public.crm_recovery TO service_role;
ALTER TABLE public.crm_recovery ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company crm recovery" ON public.crm_recovery FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
CREATE INDEX crm_recovery_company_status ON public.crm_recovery(company_id, status, pending_at DESC);
CREATE TRIGGER crm_recovery_updated BEFORE UPDATE ON public.crm_recovery FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.crm_settings (
 company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
 recovery_template text NOT NULL DEFAULT 'Oi {nome}! Vi que seu pedido de {produto} ({valor}) ficou pendente. Posso te ajudar a finalizar?',
 last_sync_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_settings TO authenticated;
GRANT ALL ON public.crm_settings TO service_role;
ALTER TABLE public.crm_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company crm settings" ON public.crm_settings FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));