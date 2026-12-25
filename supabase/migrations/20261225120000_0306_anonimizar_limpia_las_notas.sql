-- 0306 — Anonimizar un contacto también limpia sus notas (`lead_notes`). La cascada no las tocaba y
-- el nombre o el teléfono seguían legibles. Trigger sobre `contacts`, como en tareas y agenda.
-- Se conserva que hubo una nota y cuándo. Del titular queda solo el prefijo del importador
-- («Base c12 · », «Base t5 · »): sin él, volver a importar crearía de nuevo a la persona.
create or replace function public.fn_redactar_notas_del_contacto_anonimizado()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.lead_notes
     set headline  = coalesce(substring(headline from '^Base [ctpr][0-9]+ · '), '') || 'Nota anonimizada',
         body      = 'Nota anonimizada',
         embedding = null
   where organization_id = new.organization_id
     and contact_id = new.id;
  return new;
end;
$$;

revoke execute on function public.fn_redactar_notas_del_contacto_anonimizado() from public, anon, authenticated;
grant  execute on function public.fn_redactar_notas_del_contacto_anonimizado() to service_role;

drop trigger if exists trg_redactar_notas_al_anonimizar on public.contacts;
create trigger trg_redactar_notas_al_anonimizar
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized is true and old.is_anonymized is distinct from true)
  execute function public.fn_redactar_notas_del_contacto_anonimizado();

-- Los que ya se habían anonimizado.
update public.lead_notes n
   set headline  = coalesce(substring(n.headline from '^Base [ctpr][0-9]+ · '), '') || 'Nota anonimizada',
       body      = 'Nota anonimizada',
       embedding = null
  from public.contacts c
 where c.id = n.contact_id
   and c.organization_id = n.organization_id
   and c.is_anonymized
   and n.body <> 'Nota anonimizada';
