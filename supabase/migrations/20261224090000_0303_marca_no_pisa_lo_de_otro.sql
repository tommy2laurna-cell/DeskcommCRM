-- 0303 — Dos administradores guardan la marca a la vez: el segundo recibe un aviso.
--
-- `fn_definir_marca_da_organizacao` (0157/0158) reemplaza `settings.branding`
-- entero con lo que armó la app a partir de una lectura anterior, así que ganaba
-- el último. Esta función recibe además lo que la pantalla LEYÓ, lo compara con
-- la fila bloqueada y, si cambió, no escribe. Compara jsonb contra jsonb: el
-- orden de las claves no importa. `logo_path` queda afuera porque tiene su propio
-- escritor y la 0158 ya lo preserva.
--
-- Nombre nuevo, no una sobrecarga: la app anterior sigue llamando a la de tres
-- argumentos durante la actualización. Permisos y escritura siguen en ella.
-- Mismo bloque en el apéndice del baseline.

create or replace function public.fn_definir_marca_si_no_cambio(
  p_org uuid,
  p_actor uuid,
  p_marca jsonb,
  p_leido jsonb
) returns integer
    language plpgsql
    volatile
    security definer
    set search_path to 'public', 'pg_temp'
as $$
declare
  v_actual jsonb;
begin
  select o.settings -> 'branding' into v_actual
    from public.organizations o
   where o.id = p_org
     for update;

  if (case when jsonb_typeof(v_actual) = 'object' then v_actual - 'logo_path' else '{}'::jsonb end)
     is distinct from
     (case when jsonb_typeof(p_leido) = 'object' then p_leido - 'logo_path' else '{}'::jsonb end)
  then
    raise exception 'marca_cambio_mientras_tanto' using errcode = 'P0001';
  end if;

  return public.fn_definir_marca_da_organizacao(p_org, p_actor, p_marca);
end;
$$;

comment on function public.fn_definir_marca_si_no_cambio(uuid, uuid, jsonb, jsonb) is
  'fn_definir_marca_da_organizacao con control de edición simultánea: bloquea la fila, compara el branding actual con el que leyó la pantalla (p_leido) y levanta P0001 marca_cambio_mientras_tanto si otro guardó en el medio. Llamadores: app/actions/settings/updateMarcaDaOrganizacao.ts y updateTemaDaOrganizacao.ts.';

revoke execute on function public.fn_definir_marca_si_no_cambio(uuid, uuid, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.fn_definir_marca_si_no_cambio(uuid, uuid, jsonb, jsonb)
  to service_role;

notify pgrst, 'reload schema';
