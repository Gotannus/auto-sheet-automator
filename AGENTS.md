# Architecture rules

- Keep business-profit calculations and mutations in dedicated business modules; existing dashboard calculations must remain unchanged.
- Business-profit endpoints resolve the Gotannus workspace and verify company access before reads or writes; all row mutations also scope by company.
- Business periods use URL search parameters and São Paulo dates; query loaders prime the cache and components subscribe with suspense.
- CRM logic lives in `src/lib/crm` (pure rules in model, sync, server functions); it reuses Visão Geral revenue rules and never changes existing screens.
- Webhooks call the CRM sync only after the sale is stored, wrapped in try/catch, so a CRM failure never fails or loses a sale.
- Conteúdos (`crm_content_posts`, page `crm/conteudos`): cards are created by Claude from the Zoom transcripts of mentorias and Raio X, two carousel options per call, inserted with `ON CONFLICT DO NOTHING` on `(company_id, source, source_ref, option_index)`. The table keeps only the finished post (concept, slides, caption), never the transcript, the meeting title or any participant name. Why: the owner wants no person or product names in posts, and transcripts hold mentees' private details. Slides are drawn in the browser from the JSON (`src/lib/crm/content/canvas.ts`), so preview and downloaded PNG are the same.
- WhatsApp group health is engagement only (`groupEngagement` in `src/lib/crm/model.ts`): people who spoke and messages per day in the 30 days up to the last import. Member count, new joins and revenue never decide it. Why: the owner judges groups by conversation; a big quiet group is not healthy.
