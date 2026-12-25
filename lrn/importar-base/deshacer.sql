-- Borra lo que creó el importador en UNA organización. Correr solo antes de que el cliente la use:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -v org=slug-del-cliente -f lrn/importar-base/deshacer.sql
-- No toca contactos que ya existían, respuestas rápidas ni marca (eso se ajusta desde las pantallas).
-- Las fichas anonimizadas, sus notas y sus oportunidades quedan: son lo que impide volver a cargarles datos.
begin;
delete from public.calendar_appointments where organization_id = (select id from public.organizations where slug = :'org') and notes ~ '^base:t[0-9]+$';
delete from public.crm_tasks where organization_id = (select id from public.organizations where slug = :'org') and description ~ '^base:t[0-9]+$';
delete from public.crm_lead_activities where organization_id = (select id from public.organizations where slug = :'org') and source_module = 'importar-base';
delete from public.crm_leads where organization_id = (select id from public.organizations where slug = :'org') and source = 'importar-base'
   and not exists (select 1 from public.contacts c where c.id = crm_leads.contact_id and c.is_anonymized);
delete from public.lead_notes where organization_id = (select id from public.organizations where slug = :'org') and headline ~ '^Base [ctpr][0-9]+ ·'
   and not exists (select 1 from public.contacts c where c.id = lead_notes.contact_id and c.is_anonymized);
delete from public.contacts where organization_id = (select id from public.organizations where slug = :'org') and source = 'importar-base' and not is_anonymized;
delete from public.crm_stages s using public.crm_pipelines p
 where p.id = s.pipeline_id and p.organization_id = (select id from public.organizations where slug = :'org') and p.settings->>'importado_por' = 'importar-base'
   and not exists (select 1 from public.crm_leads l where l.pipeline_id = p.id);
delete from public.crm_pipelines p
 where p.organization_id = (select id from public.organizations where slug = :'org') and p.settings->>'importado_por' = 'importar-base'
   and not exists (select 1 from public.crm_leads l where l.pipeline_id = p.id);
commit;
