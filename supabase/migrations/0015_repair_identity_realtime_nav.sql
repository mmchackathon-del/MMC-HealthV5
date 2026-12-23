-- =============================================================================
-- SwasthyaSetu — Migration 0015: Repair Peer Identity, Realtime & Notification Nav
-- =============================================================================
-- Safe, additive, and idempotent follow-up to migration 0014.
-- Does NOT drop tables, delete records, weaken RLS, or leak private PII.
--
-- Fixes:
-- 1. Backfills legacy chat/call rows in public.user_notifications with
--    unambiguous related_conversation_id, sender_id, and /messages?c=... route
--    so older notifications open the right conversation and show real names.
-- 2. Repairs any message/call notification whose related_route pointed to
--    /appointments... so it always targets /messages.
-- 3. Ensures get_authorized_peer_profiles(uuid[]) also authorizes via
--    public.conversation_members and returns real profile display_name /
--    doctor full_name without exposing email, phone, DOB, or address.
-- 4. Updates send_chat_message to emit event_type = 'message_received' with
--    sender_id, related_conversation_id, related_route, and real sender name.
-- 5. Sets REPLICA IDENTITY FULL and re-asserts supabase_realtime publication
--    for user_notifications, conversations, messages, and call_sessions so
--    realtime updates fire reliably without manual page refreshes.
-- =============================================================================

-- 1. Ensure columns exist even if executed before/after partial 0014 runs
alter table public.user_notifications
  add column if not exists sender_id uuid references auth.users(id) on delete set null,
  add column if not exists related_conversation_id uuid references public.conversations(id) on delete set null,
  add column if not exists related_call_session_id uuid references public.call_sessions(id) on delete set null,
  add column if not exists related_route text check (related_route is null or (related_route like '/%' and char_length(related_route) <= 240));

-- 2. Backfill related_conversation_id ONLY when appointment_id maps to exactly 1 conversation
with unique_appt_conv as (
  select appointment_id, min(id::text)::uuid as conversation_id
  from public.conversations
  where appointment_id is not null
  group by appointment_id
  having count(*) = 1
)
update public.user_notifications un
set related_conversation_id = uac.conversation_id
from unique_appt_conv uac
where un.related_conversation_id is null
  and un.related_appointment_id = uac.appointment_id
  and (
    un.category in ('message', 'call')
    or un.event_type in ('chat_message', 'message_received', 'new_message')
    or un.event_type like 'incoming_%'
    or un.event_type like 'call_%'
  );

-- 3. Backfill sender_id on 1:1 conversation notifications when missing
update public.user_notifications un
set sender_id = case
  when conv.patient_id = un.user_id then conv.doctor_id
  when conv.doctor_id = un.user_id then conv.patient_id
  else null
end
from public.conversations conv
where un.sender_id is null
  and un.related_conversation_id = conv.id
  and (
    un.category in ('message', 'call')
    or un.event_type in ('chat_message', 'message_received', 'new_message')
    or un.event_type like 'incoming_%'
    or un.event_type like 'call_%'
  );

-- 4. Repair related_route for all message/call notifications (never /appointments)
update public.user_notifications un
set related_route = case
  when un.related_conversation_id is not null then '/messages?c=' || un.related_conversation_id::text
  else '/messages'
end
where (
  un.category in ('message', 'call')
  or un.event_type in ('chat_message', 'message_received', 'new_message')
  or un.event_type like 'incoming_%'
  or un.event_type like 'call_%'
)
and (
  un.related_route is null
  or un.related_route like '/appointments%'
  or (un.related_conversation_id is not null and un.related_route = '/messages')
);

-- 5. Re-assert authorized peer profile resolution (includes conversation_members)
create or replace function public.get_authorized_peer_profiles(p_peer_ids uuid[])
returns table (
  user_id uuid,
  display_name text,
  avatar_url text,
  role text
)
language sql
stable
security definer
set search_path = public
as $$
  with caller as (
    select auth.uid() as uid,
           public.has_role(auth.uid(), 'admin') as is_admin
  ),
  requested as (
    select distinct unnest(coalesce(p_peer_ids, array[]::uuid[])) as peer_id
    limit 100
  ),
  authorized as (
    select r.peer_id
    from requested r
    cross join caller c
    where c.uid is not null
      and (
        r.peer_id = c.uid
        or c.is_admin
        or exists (
          select 1 from public.conversations conv
          where (conv.patient_id = c.uid and conv.doctor_id = r.peer_id)
             or (conv.doctor_id = c.uid and conv.patient_id = r.peer_id)
        )
        or exists (
          select 1
          from public.conversation_members cm1
          join public.conversation_members cm2 on cm2.conversation_id = cm1.conversation_id
          where cm1.user_id = c.uid and cm2.user_id = r.peer_id
        )
        or exists (
          select 1 from public.call_sessions cs
          where (cs.initiated_by = c.uid and cs.recipient_id = r.peer_id)
             or (cs.recipient_id = c.uid and cs.initiated_by = r.peer_id)
        )
        or exists (
          select 1 from public.appointments a
          where (a.patient_id = c.uid and a.doctor_id = r.peer_id)
             or (a.doctor_id = c.uid and a.patient_id = r.peer_id)
        )
        or exists (
          select 1 from public.doctor_profiles dp
          where dp.user_id = r.peer_id
            and dp.verification_status = 'verified'
        )
      )
  )
  select
    a.peer_id as user_id,
    coalesce(
      nullif(trim(dp.full_name), ''),
      nullif(trim(p.display_name), ''),
      case
        when exists (select 1 from public.user_roles ur where ur.user_id = a.peer_id and ur.role = 'doctor') then 'Doctor'
        else null
      end
    ) as display_name,
    coalesce(
      case when dp.photo_url ~* '^https://' then dp.photo_url else null end,
      case when p.avatar_url ~* '^https://' then p.avatar_url else null end
    ) as avatar_url,
    case
      when exists (select 1 from public.user_roles ur where ur.user_id = a.peer_id and ur.role = 'admin') then 'admin'
      when exists (select 1 from public.user_roles ur where ur.user_id = a.peer_id and ur.role = 'doctor') or dp.user_id is not null then 'doctor'
      else 'patient'
    end as role
  from authorized a
  left join public.profiles p on p.id = a.peer_id
  left join public.doctor_profiles dp on dp.user_id = a.peer_id;
$$;

revoke all on function public.get_authorized_peer_profiles(uuid[]) from public, anon;
grant execute on function public.get_authorized_peer_profiles(uuid[]) to authenticated;

-- 6. Update send_chat_message to emit message_received with real sender name & conversation route
create or replace function public.send_chat_message(
  p_conversation_id uuid,
  p_message_type text,
  p_body text default null,
  p_attachment_path text default null,
  p_attachment_name text default null,
  p_attachment_mime text default null,
  p_attachment_size_bytes integer default null,
  p_voice_duration_seconds integer default null,
  p_client_temp_id text default null
)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_conv public.conversations;
  v_msg public.messages;
  v_recent_count integer;
  v_recipient uuid;
  v_preview text;
  v_sender_name text;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_conversation_member(p_conversation_id, v_actor) then
    raise exception 'Not a member of this conversation';
  end if;

  select * into v_conv from public.conversations where id = p_conversation_id;

  -- Idempotency check
  if p_client_temp_id is not null then
    select * into v_msg
    from public.messages
    where conversation_id = p_conversation_id
      and sender_id = v_actor
      and client_temp_id = p_client_temp_id
    limit 1;
    if v_msg.id is not null then
      return v_msg;
    end if;
  end if;

  -- Rate limit: 30 messages per 60 seconds
  select count(*) into v_recent_count
  from public.messages
  where conversation_id = p_conversation_id
    and sender_id = v_actor
    and created_at >= (now() - interval '60 seconds');

  if v_recent_count >= 30 then
    raise exception 'Rate limit exceeded. Please wait a moment before sending more messages.';
  end if;

  insert into public.messages (
    conversation_id,
    sender_id,
    message_type,
    body,
    attachment_path,
    attachment_name,
    attachment_mime,
    attachment_size_bytes,
    voice_duration_seconds,
    delivery_status,
    client_temp_id
  ) values (
    p_conversation_id,
    v_actor,
    p_message_type,
    p_body,
    p_attachment_path,
    p_attachment_name,
    p_attachment_mime,
    p_attachment_size_bytes,
    p_voice_duration_seconds,
    'sent',
    p_client_temp_id
  )
  returning * into v_msg;

  -- Privacy-safe preview (never leak sensitive medical text into notifications)
  v_preview := case p_message_type
    when 'voice' then 'Sent a voice message'
    when 'document' then 'Shared a document'
    when 'call_event' then coalesce(left(p_body, 60), 'Call update')
    else 'Sent a new message'
  end;

  update public.conversations
  set last_message_at = v_msg.created_at,
      last_message_preview = v_preview
  where id = p_conversation_id;

  v_recipient := case when v_conv.patient_id = v_actor then v_conv.doctor_id else v_conv.patient_id end;

  if p_message_type <> 'call_event' and v_recipient is not null and v_recipient <> v_actor then
    v_sender_name := public.resolve_safe_display_name(v_actor);
    insert into public.user_notifications (
      user_id,
      sender_id,
      category,
      event_type,
      title,
      body,
      related_appointment_id,
      related_conversation_id,
      related_route,
      dedupe_key,
      privacy_preview_redacted
    ) values (
      v_recipient,
      v_actor,
      'message',
      'message_received',
      left('New message from ' || v_sender_name, 160),
      left(v_preview || '. Open Messages to read privately.', 500),
      v_conv.appointment_id,
      v_conv.id,
      '/messages?c=' || v_conv.id::text,
      'chat-msg:' || v_msg.id::text,
      true
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end if;

  return v_msg;
end;
$$;

-- 7. Ensure REPLICA IDENTITY FULL for complete Supabase Realtime payloads
alter table public.user_notifications replica identity full;
alter table public.conversations replica identity full;
alter table public.messages replica identity full;
alter table public.call_sessions replica identity full;

-- 8. Re-assert supabase_realtime publication membership safely
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.user_notifications;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.conversations;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.conversation_members;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.messages;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.call_sessions;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.call_signals;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- 9. Reload PostgREST schema cache
notify pgrst, 'reload schema';
