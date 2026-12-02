-- Produtos que alimentam o CRM: { product_id: true|false }. Sem entrada, vale a linha do produto
-- (Mentorias, Raio X e Imersões entram; o resto fica fora).
ALTER TABLE public.crm_settings ADD COLUMN crm_products jsonb NOT NULL DEFAULT '{}'::jsonb;
