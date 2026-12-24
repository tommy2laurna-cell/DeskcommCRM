-- 0304 — Instagram y Facebook por el canal Zernio: plataforma del canal e identidad social.
--
-- `platform` dice qué red atiende la sesión; todo lo que ya existe queda en
-- 'whatsapp'. El contacto de una red se identifica con `social_identity`
-- (`ig:<IGSID>` / `fb:<PSID>`), generada como `wa_identity`: sale de
-- `source_metadata`, así que la anonimización la borra sola. No toca `phone:`/`lid:`.
--
-- Mientras la IA no esté cortada por canal, un mensaje de una sesión social no
-- emite eventos, no abre demanda y no pide ruteo (una conversación cerrada solo se reabre). Las tres funciones son las
-- vigentes con ese único corte agregado.
alter table public.channel_sessions
  add column if not exists platform text not null default 'whatsapp';

alter table public.channel_sessions
  drop constraint if exists channel_sessions_platform_check;
alter table public.channel_sessions
  add constraint channel_sessions_platform_check
  check (platform = any (array['whatsapp'::text, 'instagram'::text, 'facebook'::text]));

alter table public.contacts
  add column if not exists social_identity text
  generated always as (
    case when source_metadata->>'social_identity' ~ '^(ig|fb):.+$'
      then source_metadata->>'social_identity' end
  ) stored;

create unique index if not exists uniq_contacts_org_social_identity
  on public.contacts (organization_id, social_identity)
  where social_identity is not null and is_merged_into is null;

CREATE OR REPLACE FUNCTION "public"."fn_emit_message_event"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_event text;
begin
  -- 0304: un DM de Instagram o Facebook todavía no despierta nada.
  if exists (select 1 from public.channel_sessions
              where id = new.channel_session_id and platform <> 'whatsapp') then
    return new;
  end if;

  if new.direction = 'inbound' then
    v_event := 'message.received';
  else
    v_event := case new.status
                 when 'sending' then 'message.sending'
                 when 'sent' then 'message.sent'
                 when 'failed' then 'message.failed'
                 else 'message.outbound'
               end;
  end if;

  perform public.fn_log_event(
    new.organization_id, v_event,
    jsonb_build_object(
      'message_id', new.id, 'conversation_id', new.conversation_id,
      'contact_id', new.contact_id, 'direction', new.direction,
      'type', new.type, 'status', new.status, 'external_id', new.external_id,
      'channel_session_id', new.channel_session_id,
      'body_preview', "left"(new.body, 280)
    )
  );
  return new;
end$$;

create or replace function public.fn_service_inbound(p_message uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.messages; c public.conversations; d public.demandas; reopened boolean; pre_contact uuid;
begin
 select * into m from public.messages where id = p_message;
 if not found or m.direction <> 'inbound' or m.service_revision is not null then return; end if;
 select * into c from public.conversations where id = m.conversation_id;
 if not found or c.organization_id is distinct from m.organization_id
    or c.channel_session_id is distinct from m.channel_session_id
    or not exists(select 1 from public.channel_sessions where id=m.channel_session_id and organization_id=m.organization_id)
 then raise exception 'service_scope_mismatch' using errcode='23503'; end if;
 if c.is_group or coalesce(c.group_chat_id,'') like '%@g.us' then return; end if;
 if c.contact_id is distinct from m.contact_id
    or not exists(select 1 from public.contacts where id=m.contact_id and organization_id=m.organization_id)
 then raise exception 'service_scope_mismatch' using errcode='23503'; end if;
 pre_contact:=c.contact_id;
 perform public.fn_service_lock(c.organization_id,c.contact_id);
 select * into c from public.conversations where id=m.conversation_id and organization_id=m.organization_id for no key update;
 if c.contact_id is distinct from pre_contact then raise exception 'service_contact_changed' using errcode='40001'; end if;
 if m.sent_at <= c.service_closed_at then return; end if;
 reopened := c.status in ('closed','resolved','archived');
 -- 0304: Instagram y Facebook solo reabren la conversación: sin demanda ni ruteo.
 if exists(select 1 from public.channel_sessions where id=m.channel_session_id and organization_id=m.organization_id and platform<>'whatsapp') then
   if reopened then
     update public.conversations set status='open', status_changed_at=clock_timestamp()
      where id=c.id and organization_id=c.organization_id;
   end if;
   return;
 end if;
 if not reopened then
   select x.* into d from public.demandas x join public.demanda_conversas dc on dc.demanda_id=x.id
    where x.id=c.current_demanda_id and x.organization_id=c.organization_id and x.contact_id=c.contact_id
      and dc.organization_id=c.organization_id and dc.conversation_id=c.id
      and dc.service_revision=c.service_revision and x.fechada_em is null;
 end if;
 if d.id is null then
   insert into public.demandas(organization_id,contact_id,aberta_em,origem,estado,dono_kind,proximo_passo)
    values(c.organization_id,c.contact_id,m.sent_at,'inbound','aberta','ia','Responder à nova mensagem do cliente') returning * into d;
 end if;
 if reopened then
   update public.conversations set status='open', status_changed_at=clock_timestamp(),
     service_revision=service_revision+1,service_started_at=m.sent_at,
     assigned_to_user_id=null,assigned_at=null,assignee_kind=null,active_ai_agent_id=null,
     current_demanda_id=d.id where id=c.id and organization_id=c.organization_id returning * into c;

 else
   update public.conversations set
     service_revision=service_revision+case when current_demanda_id is not null and current_demanda_id<>d.id then 1 else 0 end,
     service_started_at=case when current_demanda_id is not null and current_demanda_id<>d.id then m.sent_at else coalesce(service_started_at,m.sent_at) end,
     current_demanda_id=d.id
    where id=c.id and organization_id=c.organization_id returning * into c;
 end if;
 insert into public.demanda_conversas(organization_id,demanda_id,conversation_id,service_revision)
  values(c.organization_id,d.id,c.id,c.service_revision) on conflict(demanda_id,conversation_id)
  do update set service_revision=excluded.service_revision;
 update public.messages set service_revision=c.service_revision,demanda_id=d.id,demanda_revision=d.revision
  where id=m.id and organization_id=c.organization_id;
end; $$;

create or replace function public.fn_request_channel_routing(p_org uuid,p_conversation uuid)
returns void language plpgsql security definer set search_path=public as $$
declare c public.conversations;
begin
 select * into c from public.conversations where organization_id=p_org and id=p_conversation;
 if not found or c.assigned_to_user_id is not null or c.status not in('open','pending','claimed','ai_handling') then return;end if;
 -- 0304: sin ruteo automático para Instagram y Facebook.
 if exists(select 1 from public.channel_sessions where id=c.channel_session_id and organization_id=p_org and platform<>'whatsapp') then return;end if;
 insert into public.event_log(organization_id,event_type,entity_kind,entity_id,payload)
 values(p_org,'conversation.routing_requested','conversation',c.id,
  jsonb_build_object('organization_id',p_org,'conversation_id',c.id,'channel_session_id',c.channel_session_id))
 on conflict(organization_id,entity_id) where event_type='conversation.routing_requested' and status in('pending','processing')
 do update set next_attempt_at=case when event_log.status='pending' then now() else event_log.next_attempt_at end;
end;
$$;
