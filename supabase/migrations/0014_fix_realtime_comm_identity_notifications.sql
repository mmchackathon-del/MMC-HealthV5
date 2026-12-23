-- =============================================================================
-- SwasthyaSetu — Migration 0014: Real-Time Communication, Identity & Notifications
-- =============================================================================
-- Safe, additive, and idempotent. Does NOT drop tables or delete existing data.
-- Reuses existing public.user_notifications (zero duplicate notification tables).
--
-- Fixes:
-- 1. Adds sender_id, related_conversation_id, related_call_session_id,
--    related_route, and dedupe protection to public.user_notifications.
-- 2. Publishes public.user_notifications and public.conversations to
--    supabase_realtime so notifications & unread previews arrive in real time.
-- 3. Adds SECURITY DEFINER RPC public.get_authorized_peer_profiles(uuid[])
--    so doctors/patients/admins resolve ONLY authorized display names & avatars
--    without exposing private email, phone, address, DOB, or emergency contacts.
-- 4. Updates send_chat_message, start_call_session, and update_call_session_status
--    to include real sender display names, safe navigation routes, duplicate
--    guards, monotonic call transitions, and authoritative connected_at/duration.
-- 5. Adds mark_all_notifications_read() and scoped admin event triggers for
--    new doctor applications and contact inquiries (never unrelated patient data).
-- =============================================================================

-- 1. Extend existing public.user_notifications (no duplicate tables)
alter table public.user_notifications
  add column if not exists sender_id uuid references auth.users(id) on delete set null,
  add column if not exists related_conversation_id uuid references public.conversations(id) on delete set null,
  add column if not exists related_call_session_id uuid references public.call_sessions(id) on delete set null,
  add column if not exists related_route text check (related_route is null or (related_route like '/%' and char_length(related_route) <= 240));

alter table public.user_notifications
  drop constraint if exists user_notifications_category_check;

alter table public.user_notifications
  add constraint user_notifications_category_check
  check (category in (
    'appointment',
    'verification',
    'system',
    'medication',
    'prescription',
    'follow_up',
    'record',
    'message',
    'call',
    'support'
  ));

create index if not exists idx_user_notifications_user_created
  on public.user_notifications (user_id, created_at desc);

create index if not exists idx_user_notifications_unread
  on public.user_notifications (user_id, created_at desc)
  where read_at is null;

create index if not exists idx_user_notifications_conversation
  on public.user_notifications (related_conversation_id)
  where related_conversation_id is not null;

create index if not exists idx_user_notifications_call_session
  on public.user_notifications (related_call_session_id)
  where related_call_session_id is not null;

-- 2. Internal helper: resolve a user's safe display name (doctor full_name > profile display_name)
create or replace function public.resolve_safe_display_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select nullif(trim(dp.full_name), '')
      from public.doctor_profiles dp
      where dp.user_id = p_user_id
    ),
    (
      select nullif(trim(p.display_name), '')
      from public.profiles p
      where p.id = p_user_id
    ),
    'SwasthyaSetu User'
  );
$$;

revoke all on function public.resolve_safe_display_name(uuid) from public, anon, authenticated;

-- 3. Authorized Peer Profile Resolution RPC (prevents IDOR & PII leakage)
-- Returns ONLY (user_id, display_name, avatar_url, role) for users who share
-- an authorized conversation, call session, or appointment with auth.uid(),
-- or any requested ID when auth.uid() is an admin.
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
      case when exists (select 1 from public.user_roles ur where ur.user_id = a.peer_id and ur.role = 'doctor') then 'Doctor' else 'Member' end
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

-- 4. Mark all unread notifications read for the current authenticated user
create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  update public.user_notifications
  set read_at = now()
  where user_id = v_actor
    and read_at is null;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_all_notifications_read() to authenticated;

-- 5. Update send_chat_message with real sender name, safe preview, dedupe key & route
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
      'chat_message',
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

-- 6. Update start_call_session with sender identity, route, and dedupe protection
create or replace function public.start_call_session(
  p_conversation_id uuid,
  p_call_type text,
  p_appointment_id uuid default null
)
returns public.call_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_conv public.conversations;
  v_recipient uuid;
  v_session public.call_sessions;
  v_recent_calls integer;
  v_caller_name text;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if p_call_type not in ('audio', 'video') then
    raise exception 'Invalid call type';
  end if;

  if not public.is_conversation_member(p_conversation_id, v_actor) then
    raise exception 'Not authorized to call in this conversation';
  end if;

  select * into v_conv from public.conversations where id = p_conversation_id;
  v_recipient := case when v_conv.patient_id = v_actor then v_conv.doctor_id else v_conv.patient_id end;

  -- Clean up stale ringing calls from the same caller in this conversation (> 60s old)
  update public.call_sessions
  set status = 'missed',
      ended_at = now(),
      end_reason = 'superseded_or_timeout'
  where conversation_id = p_conversation_id
    and initiated_by = v_actor
    and status = 'ringing'
    and started_at < (now() - interval '60 seconds');

  -- Rate limit: 10 call attempts per minute
  select count(*) into v_recent_calls
  from public.call_sessions
  where initiated_by = v_actor
    and created_at >= (now() - interval '60 seconds');
  if v_recent_calls >= 10 then
    raise exception 'Too many call attempts. Please wait a moment.';
  end if;

  insert into public.call_sessions (
    conversation_id,
    appointment_id,
    initiated_by,
    recipient_id,
    call_type,
    status,
    recording_enabled
  ) values (
    p_conversation_id,
    coalesce(p_appointment_id, v_conv.appointment_id),
    v_actor,
    v_recipient,
    p_call_type,
    'ringing',
    false
  )
  returning * into v_session;

  insert into public.call_participants (call_session_id, user_id, participant_role, joined_at)
  values
    (
      v_session.id,
      v_conv.patient_id,
      'patient',
      case when v_actor = v_conv.patient_id then now() else null end
    ),
    (
      v_session.id,
      v_conv.doctor_id,
      'doctor',
      case when v_actor = v_conv.doctor_id then now() else null end
    )
  on conflict (call_session_id, user_id) do nothing;

  if v_session.appointment_id is not null then
    update public.appointments
    set last_call_session_id = v_session.id
    where id = v_session.appointment_id;
  end if;

  v_caller_name := public.resolve_safe_display_name(v_actor);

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
    v_recipient,
    v_actor,
    'call',
    'incoming_' || p_call_type || '_call',
    left(case when p_call_type = 'video' then 'Incoming video call from ' else 'Incoming audio call from ' end || v_caller_name, 160),
    'Open SwasthyaSetu to answer or decline privately.',
    v_session.appointment_id,
    v_session.conversation_id,
    v_session.id,
    '/messages?c=' || v_session.conversation_id::text,
    'call-start:' || v_session.id::text,
    true
  )
  on conflict (dedupe_key) where dedupe_key is not null do nothing;

  return v_session;
end;
$$;

-- 7. Update update_call_session_status with monotonic state guard & no duplicate notifications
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

  -- Prevent stale state updates from overwriting a terminal call state
  if v_was_terminal then
    return v_session;
  end if;

  -- Only the intended recipient may accept or decline a ringing call
  if p_new_status in ('accepted', 'declined') and v_actor <> v_session.recipient_id then
    raise exception 'Only the call recipient may accept or decline this call';
  end if;

  -- Prevent regressing from connected back to ringing/accepted
  if v_prev_status = 'connected' and p_new_status in ('ringing', 'accepted') then
    return v_session;
  end if;

  -- Prevent accepting a call that is no longer ringing (idempotent if already accepted)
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
      when 'declined' then 'Call declined'
      when 'missed' then 'Missed call'
      when 'failed' then 'Call connection failed'
      else 'Call ended'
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
        'call_' || p_new_status,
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

-- 8. Enrich appointment notifications with sender_id & route (keeps privacy safe)
drop function if exists public.notify_user_appointment_event(uuid, text, text, text, uuid);
create or replace function public.notify_user_appointment_event(
  target_user_id uuid,
  evt_type text,
  notif_title text,
  notif_body text,
  appt_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_name text;
begin
  if target_user_id is null or (v_actor is not null and target_user_id = v_actor) then
    return;
  end if;

  v_actor_name := case when v_actor is not null then public.resolve_safe_display_name(v_actor) else null end;

  insert into public.user_notifications (
    user_id,
    sender_id,
    category,
    event_type,
    title,
    body,
    related_appointment_id,
    related_route,
    privacy_preview_redacted
  ) values (
    target_user_id,
    v_actor,
    'appointment',
    evt_type,
    left(case when v_actor_name is not null then notif_title || ' · ' || v_actor_name else notif_title end, 160),
    left(notif_body, 500),
    appt_id,
    case when appt_id is not null then '/appointments/' || appt_id::text else '/appointments' end,
    true
  );
end;
$$;

-- 9. Scoped Administrator Event Notifications (ONLY admin-relevant events; never patient clinical chats)
create or replace function public.notify_admins_event(
  p_category text,
  p_event_type text,
  p_title text,
  p_body text,
  p_route text default '/dashboard/admin',
  p_dedupe_prefix text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_id uuid;
begin
  for v_admin_id in
    select distinct ur.user_id
    from public.user_roles ur
    where ur.role = 'admin'
  loop
    insert into public.user_notifications (
      user_id,
      category,
      event_type,
      title,
      body,
      related_route,
      dedupe_key,
      privacy_preview_redacted
    ) values (
      v_admin_id,
      case when p_category in ('verification', 'system', 'support') then p_category else 'system' end,
      left(coalesce(p_event_type, 'admin_event'), 80),
      left(coalesce(p_title, 'Administrator update'), 160),
      left(coalesce(p_body, 'Open the Admin Dashboard to review.'), 500),
      case when p_route like '/%' then left(p_route, 240) else '/dashboard/admin' end,
      case when p_dedupe_prefix is not null then p_dedupe_prefix || ':' || v_admin_id::text else null end,
      true
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end loop;
end;
$$;

revoke all on function public.notify_admins_event(text, text, text, text, text, text) from public, anon, authenticated;

-- Trigger for new doctor verification applications -> notify admins only
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'doctor_applications') then
    execute $fn$
      create or replace function public.trg_fn_notify_admins_doctor_app()
      returns trigger
      language plpgsql
      security definer
      set search_path = public
      as $body$
      begin
        if new.status in ('submitted', 'pending') then
          perform public.notify_admins_event(
            'verification',
            'doctor_application_submitted',
            'New doctor application received',
            'A clinician submitted a verification application. Open Admin Dashboard to review.',
            '/dashboard/admin',
            'admin-doc-app:' || new.id::text
          );
        end if;
        return new;
      end;
      $body$;
    $fn$;

    drop trigger if exists trg_notify_admins_doctor_app on public.doctor_applications;
    create trigger trg_notify_admins_doctor_app
      after insert on public.doctor_applications
      for each row execute function public.trg_fn_notify_admins_doctor_app();
  end if;
end $$;

-- Trigger for new contact inquiries -> notify admins only
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'contact_inquiries') then
    execute $fn$
      create or replace function public.trg_fn_notify_admins_contact_inquiry()
      returns trigger
      language plpgsql
      security definer
      set search_path = public
      as $body$
      begin
        perform public.notify_admins_event(
          'support',
          'new_contact_inquiry',
          'New support inquiry (' || coalesce(new.reference_code, 'ticket') || ')',
          'A visitor submitted a contact inquiry. Open Admin Dashboard → Support to respond.',
          '/dashboard/admin',
          'admin-inquiry:' || new.id::text
        );
        return new;
      end;
      $body$;
    $fn$;

    drop trigger if exists trg_notify_admins_contact_inquiry on public.contact_inquiries;
    create trigger trg_notify_admins_contact_inquiry
      after insert on public.contact_inquiries
      for each row execute function public.trg_fn_notify_admins_contact_inquiry();
  end if;
end $$;

-- 10. Strict RLS policies on user_notifications (recipient-only read & mark-read; ZERO direct client insert spoofing)
drop policy if exists "user_notifications_select_own" on public.user_notifications;
create policy "user_notifications_select_own"
  on public.user_notifications for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "user_notifications_update_own" on public.user_notifications;
create policy "user_notifications_update_own"
  on public.user_notifications for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 11. Least-privilege grants (ZERO anon grants on private communication tables)
revoke all on public.user_notifications from anon, public;
grant select, update on public.user_notifications to authenticated;

revoke all on public.conversations, public.conversation_members, public.messages,
  public.call_sessions, public.call_participants, public.call_signals from anon, public;
grant select on public.conversations to authenticated;
grant select, update on public.conversation_members to authenticated;
grant select, update on public.messages to authenticated;
grant select on public.call_sessions to authenticated;
grant select, update on public.call_participants to authenticated;
grant select, insert on public.call_signals to authenticated;

-- 12. Publish real-time tables safely (CRITICAL FIX: user_notifications was missing!)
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

-- 13. Reload PostgREST schema cache
notify pgrst, 'reload schema';
