ALTER TABLE public.crm_contacts DROP CONSTRAINT IF EXISTS crm_contacts_stage_check;
ALTER TABLE public.crm_contacts ADD CONSTRAINT crm_contacts_stage_check CHECK (stage IN ('grupo','engajado','lead','low_ticket','raio_x','aplicou','proposta','mentorado','perdido'));
ALTER TABLE public.crm_recovery ADD COLUMN IF NOT EXISTS customer_amount numeric;
ALTER TABLE public.crm_settings ADD COLUMN IF NOT EXISTS mentoria_token text UNIQUE;
ALTER TABLE public.crm_settings ADD COLUMN IF NOT EXISTS mentoria_last_received_at timestamptz;
ALTER TABLE public.crm_settings ADD COLUMN IF NOT EXISTS mentoria_last_counts jsonb;

CREATE TABLE public.crm_mentoria_applications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 external_id text NOT NULL, contact_id uuid REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
 name text, email text, phone text, goals text, challenges text, investment text, availability text, status text, notes text,
 external_created_at timestamptz, external_updated_at timestamptz, raw jsonb, received_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, external_id));
CREATE TABLE public.crm_mentoria_bookings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 external_id text NOT NULL, contact_id uuid REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
 name text, email text, scheduled_at timestamptz, duration_minutes integer, status text, meeting_url text, notes text,
 external_created_at timestamptz, external_updated_at timestamptz, raw jsonb, received_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, external_id));
CREATE TABLE public.crm_mentoria_mentorships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 external_id text NOT NULL, contact_id uuid REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
 name text, email text, phone text, start_date text, end_date text, status text, total_value numeric, sessions_per_week numeric, needs_attention boolean,
 external_created_at timestamptz, external_updated_at timestamptz, raw jsonb, received_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, external_id));
CREATE TABLE public.crm_mentoria_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 external_id text NOT NULL, contact_id uuid REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
 mentorship_external_id text, name text, email text, phone text, title text, scheduled_at timestamptz, duration_minutes integer, status text,
 external_created_at timestamptz, external_updated_at timestamptz, raw jsonb, received_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, external_id));
CREATE TABLE public.crm_mentoria_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 external_id text NOT NULL, contact_id uuid REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
 mentorship_external_id text, name text, email text, phone text, amount numeric, method text, paid_at timestamptz, reference_month text,
 external_created_at timestamptz, raw jsonb, received_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, external_id));

CREATE TABLE public.crm_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 name text NOT NULL, link text, last_import_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (company_id, name));
CREATE TABLE public.crm_group_members (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 group_id uuid NOT NULL REFERENCES public.crm_groups(id) ON DELETE CASCADE,
 contact_id uuid REFERENCES public.crm_contacts(id) ON DELETE SET NULL,
 member_key text NOT NULL, display_name text, phone text,
 joined_at timestamptz, left_at timestamptz, messages integer NOT NULL DEFAULT 0, last_message_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (group_id, member_key));
CREATE INDEX crm_group_members_company ON public.crm_group_members(company_id, group_id);
CREATE TABLE public.crm_group_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 group_id uuid NOT NULL REFERENCES public.crm_groups(id) ON DELETE CASCADE,
 member_id uuid REFERENCES public.crm_group_members(id) ON DELETE CASCADE,
 sent_at timestamptz NOT NULL, text text NOT NULL, hash text NOT NULL,
 UNIQUE (group_id, hash));
CREATE INDEX crm_group_messages_time ON public.crm_group_messages(company_id, sent_at DESC);

CREATE TABLE public.crm_agent_reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 agent text NOT NULL CHECK (agent IN ('financeiro','gestor','growth','grupo','marketing')),
 title text NOT NULL, summary jsonb NOT NULL DEFAULT '[]'::jsonb, body_markdown text,
 period_start date, period_end date, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX crm_agent_reports_latest ON public.crm_agent_reports(company_id, agent, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_mentoria_applications TO authenticated;
GRANT ALL ON public.crm_mentoria_applications TO service_role;
ALTER TABLE public.crm_mentoria_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_mentoria_applications FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_mentoria_bookings TO authenticated;
GRANT ALL ON public.crm_mentoria_bookings TO service_role;
ALTER TABLE public.crm_mentoria_bookings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_mentoria_bookings FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_mentoria_mentorships TO authenticated;
GRANT ALL ON public.crm_mentoria_mentorships TO service_role;
ALTER TABLE public.crm_mentoria_mentorships ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_mentoria_mentorships FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_mentoria_sessions TO authenticated;
GRANT ALL ON public.crm_mentoria_sessions TO service_role;
ALTER TABLE public.crm_mentoria_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_mentoria_sessions FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_mentoria_payments TO authenticated;
GRANT ALL ON public.crm_mentoria_payments TO service_role;
ALTER TABLE public.crm_mentoria_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_mentoria_payments FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_groups TO authenticated;
GRANT ALL ON public.crm_groups TO service_role;
ALTER TABLE public.crm_groups ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_groups FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_group_members TO authenticated;
GRANT ALL ON public.crm_group_members TO service_role;
ALTER TABLE public.crm_group_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_group_members FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_group_messages TO authenticated;
GRANT ALL ON public.crm_group_messages TO service_role;
ALTER TABLE public.crm_group_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_group_messages FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_agent_reports TO authenticated;
GRANT ALL ON public.crm_agent_reports TO service_role;
ALTER TABLE public.crm_agent_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "company access" ON public.crm_agent_reports FOR ALL TO authenticated USING (public.has_company_access(auth.uid(), company_id)) WITH CHECK (public.has_company_access(auth.uid(), company_id));