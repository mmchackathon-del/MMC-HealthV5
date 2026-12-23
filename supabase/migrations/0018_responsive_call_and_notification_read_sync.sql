-- =============================================================================
-- SwasthyaSetu — Migration 0018: Call Notification Read Sync & Hardened Thread Sync
-- =============================================================================
-- Safe, additive, and idempotent. Does NOT drop tables, delete records,
-- mutate call outcomes when notifications are read, or weaken RLS.
--
-- Fixes:
-- 1. Adds public.mark_call_notifications_read(uuid, text) RPC so accepting an
--    incoming call or viewing a specific call notification session marks only
--    that recipient's authorized call notifications as read without altering
--    call_sessions.status.
-- 2. Enhances public.mark_conversation_as_read(uuid) to also resolve legacy
--    call notifications via call_sessions.conversation_id strictly scoped to the
--    authorized member and target conversation.
-- 3. Updates public.update_call_session_status(...) so superseded incoming_%
--    ring alerts are marked read on missed/failed transitions as well as
--    accepted/declined/ended, while leaving terminal missed/declined/ended
--    notifications unread until viewed.
-- =============================================================================

-- 1. Scoped Call Notification Read Sync RPC (never modifies call outcome/status)
create or replace function public.mark_call_notifications_read(
  p_call_session_id uuid,
  p_event_prefix text default 'incoming_'
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := now();
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if p_call_session_id is null then
    raise exception 'Call session ID required';
  end if;

  if p_event_prefix not in ('incoming_', 'all') then
    raise exception 'Invalid notification event scope';
  end if;

  if not public.is_call_participant(p_call_session_id, v_actor) then
    raise exception 'Not authorized for this call session';
  end if;

  update public.user_notifications un
  set read_at = v_now
  where un.user_id = v_actor
    and un.read_at is null
    and (
      un.related_call_session_id = p_call_session_id
      or un.dedupe_key = ('call-start:' || p_call_session_id::text)
    )
    and (
      case
        when p_event_prefix = 'incoming_' then un.event_type like 'incoming\_%' escape '\'
        else (
          un.category = 'call'
          or un.event_type like 'incoming\_%' escape '\'
          or un.event_type like 'call\_%' escape '\'
        )
      end
    );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.mark_call_notifications_read(uuid, text) from public, anon;
grant execute on function public.mark_call_notifications_read(uuid, text) to authenticated;

-- 2. Harden mark_conversation_as_read with call_sessions join fallback for legacy call alerts
create or replace function public.mark_conversation_as_read(
  p_conversation_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_conv public.conversations;
  v_now timestamptz := now();
  v_notif_count integer := 0;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if p_conversation_id is null then
    raise exception 'Conversation ID required';
  end if;

  if not public.is_conversation_member(p_conversation_id, v_actor) then
    raise exception 'Not a member of this conversation';
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id;

  update public.conversation_members
  set last_read_at = v_now,
      last_delivered_at = v_now
  where conversation_id = p_conversation_id
    and user_id = v_actor;

  update public.messages
  set delivery_status = 'read',
      read_at = coalesce(read_at, v_now)
  where conversation_id = p_conversation_id
    and sender_id <> v_actor
    and delivery_status <> 'read';

  update public.user_notifications un
  set read_at = v_now
  where un.user_id = v_actor
    and un.read_at is null
    and (
      un.category in ('message', 'call')
      or un.event_type in ('chat_message', 'message_received', 'new_message')
      or un.event_type like 'incoming\_%' escape '\'
      or un.event_type like 'call\_%' escape '\'
    )
    and (
      un.related_conversation_id = p_conversation_id
      or (
        un.related_conversation_id is null
        and (
          un.related_route = ('/messages?c=' || p_conversation_id::text)
          or exists (
            select 1
            from public.call_sessions cs
            where cs.id = un.related_call_session_id
              and cs.conversation_id = p_conversation_id
          )
          or (
            v_conv.appointment_id is not null
            and un.related_appointment_id = v_conv.appointment_id
          )
        )
      )
    );

  get diagnostics v_notif_count = row_count;
  return v_notif_count;
end;
$$;

revoke all on function public.mark_conversation_as_read(uuid) from public, anon;
grant execute on function public.mark_conversation_as_read(uuid) to authenticated;

-- 3. Clear superseded ringing incoming_% alerts on missed/failed transitions as well
create or replace function public.update_call_session_status(
  p_call_session_id uuid,
  p_new_status text,
  p_connection_quality text default null,
  p_end_reason text default null
)
returns public.call_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_session public.call_sessions;
  v_prev_status text;
  v_now timestamptz := now();
  v_duration integer;
  v_other_user uuid;
  v_actor_name text;
  v_event_label text;
  v_is_terminal boolean;
  v_was_terminal boolean;
  v_is_video boolean;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if p_new_status not in ('ringing', 'accepted', 'connected', 'declined', 'missed', 'ended', 'failed') then
    raise exception 'Invalid call status';
  end if;

  if not public.is_call_participant(p_call_session_id, v_actor) then
    raise exception 'Not authorized to update this call';
  end if;

  select * into v_session from public.call_sessions where id = p_call_session_id for update;
  v_prev_status := v_session.status;
  v_was_terminal := v_prev_status in ('declined', 'missed', 'ended', 'failed');
  v_is_terminal := p_new_status in ('declined', 'missed', 'ended', 'failed');
  v_is_video := (v_session.call_type = 'video');

  if v_was_terminal then
    return v_session;
  end if;

  if p_new_status in ('accepted', 'declined') and v_actor <> v_session.recipient_id then
    raise exception 'Only the call recipient may accept or decline this call';
  end if;

  if v_prev_status = 'connected' and p_new_status in ('ringing', 'accepted') then
    return v_session;
  end if;

  if p_new_status = 'accepted' and v_prev_status = 'accepted' then
    return v_session;
  end if;

  v_duration := case
    when p_new_status in ('ended', 'failed') and v_session.connected_at is not null
      then greatest(0, floor(extract(epoch from (v_now - v_session.connected_at)))::integer)
    else v_session.duration_seconds
  end;

  update public.call_sessions
  set status = p_new_status,
      connected_at = case
        when p_new_status = 'connected' and connected_at is null then v_now
        else connected_at
      end,
      ended_at = case
        when v_is_terminal then coalesce(ended_at, v_now)
        else ended_at
      end,
      duration_seconds = v_duration,
      connection_quality = coalesce(p_connection_quality, connection_quality),
      end_reason = coalesce(p_end_reason, end_reason)
  where id = p_call_session_id
  returning * into v_session;

  if p_new_status = 'accepted' then
    update public.call_participants set joined_at = coalesce(joined_at, v_now)
    where call_session_id = p_call_session_id and user_id = v_actor;
  end if;

  -- Mark the ringing incoming_% notification as read once answered, declined, ended, missed, or failed
  -- (when missed/declined/ended/failed, the terminal call_* notification created below remains unread until viewed).
  if p_new_status in ('accepted', 'connected', 'declined', 'ended', 'missed', 'failed') then
    update public.user_notifications
    set read_at = coalesce(read_at, v_now)
    where user_id = v_session.recipient_id
      and read_at is null
      and (
        related_call_session_id = p_call_session_id
        or dedupe_key = ('call-start:' || p_call_session_id::text)
      )
      and event_type like 'incoming\_%' escape '\';
  end if;

  if p_new_status = 'connected' and v_session.appointment_id is not null then
    update public.appointments
    set consultation_started_at = coalesce(consultation_started_at, v_now)
    where id = v_session.appointment_id;
  end if;

  if v_is_terminal and not v_was_terminal then
    update public.call_participants set left_at = coalesce(left_at, v_now)
    where call_session_id = p_call_session_id and left_at is null;

    if p_new_status = 'ended' and v_session.appointment_id is not null then
      update public.appointments
      set consultation_ended_at = v_now
      where id = v_session.appointment_id;
    end if;

    v_event_label := case p_new_status
      when 'declined' then case when v_is_video then 'Video call declined' else 'Audio call declined' end
      when 'missed' then case when v_is_video then 'Missed video call' else 'Missed audio call' end
      when 'failed' then case when v_is_video then 'Video call connection failed' else 'Audio call connection failed' end
      else case when v_is_video then 'Video call ended' else 'Audio call ended' end
    end;

    insert into public.messages (conversation_id, sender_id, message_type, body, delivery_status)
    values (
      v_session.conversation_id,
      v_actor,
      'call_event',
      case when v_session.duration_seconds > 0
        then v_event_label || ' (' || (v_session.duration_seconds / 60)::text || ':' || lpad((v_session.duration_seconds % 60)::text, 2, '0') || ')'
        else v_event_label
      end,
      'delivered'
    );

    v_other_user := case when v_session.initiated_by = v_actor then v_session.recipient_id else v_session.initiated_by end;
    v_actor_name := public.resolve_safe_display_name(v_actor);

    if v_other_user is not null and v_other_user <> v_actor then
      insert into public.user_notifications (
        user_id,
        sender_id,
        category,
        event_type,
        title,
        body,
        related_appointment_id,
        related_conversation_id,
        related_call_session_id,
        related_route,
        dedupe_key,
        privacy_preview_redacted
      ) values (
        v_other_user,
        v_actor,
        'call',
        'call_' || p_new_status || '_' || v_session.call_type,
        left(v_event_label || ' · ' || v_actor_name, 160),
        'Open Messages to view your call history.',
        v_session.appointment_id,
        v_session.conversation_id,
        v_session.id,
        '/messages?c=' || v_session.conversation_id::text,
        'call-terminal:' || v_session.id::text || ':' || p_new_status,
        true
      )
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
    end if;
  end if;

  return v_session;
end;
$$;

-- 4. Update diagnostic health check with call notification read RPC
create or replace function public.check_realtime_notification_health()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select jsonb_build_object(
    'notifications_published', exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'user_notifications'
    ),
    'conversations_published', exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'conversations'
    ),
    'messages_published', exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'messages'
    ),
    'notifications_replica_identity_full', exists (
      select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'user_notifications'
        and c.relreplident = 'f'
    ),
    'peer_profile_rpc_ready', to_regprocedure('public.get_authorized_peer_profiles(uuid[])') is not null,
    'mark_conversation_as_read_ready', to_regprocedure('public.mark_conversation_as_read(uuid)') is not null,
    'mark_call_notifications_read_ready', to_regprocedure('public.mark_call_notifications_read(uuid,text)') is not null
  );
$$;

revoke all on function public.check_realtime_notification_health() from public, anon;
grant execute on function public.check_realtime_notification_health() to authenticated;

notify pgrst, 'reload schema';
