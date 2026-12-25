-- 0305 — En Instagram y Facebook la IA no contesta: una conversación sin dueño espera a una
-- persona ('aguardando') y aparece en la Fila, no en «Automático».
create or replace function public.comando_da_conversa(c public.conversations)
returns text
language sql
stable
set search_path = public
as $comando$
  select public.fn_comando_da_conversa(
    c.status,
    c.assigned_to_user_id,
    c.bot_silenced_until,
    coalesce((select ct.force_human from public.contacts ct where ct.id = c.contact_id), false)
      or exists (select 1 from public.channel_sessions s
                  where s.id = c.channel_session_id and s.organization_id = c.organization_id
                    and s.platform <> 'whatsapp'),
    coalesce((select ct.is_blocked from public.contacts ct where ct.id = c.contact_id), false),
    now()
  );
$comando$;
