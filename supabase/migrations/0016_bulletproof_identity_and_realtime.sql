-- =============================================================================
-- SwasthyaSetu — Migration 0016: Bulletproof Peer Identity & Realtime Health
-- =============================================================================
-- Safe, additive, and idempotent. Does NOT drop tables, delete records,
-- weaken RLS, or expose private patient PII (email/phone/DOB/address).
--
-- Fixes:
-- 1. Backfills missing/blank public.profiles.display_name from auth.users
--    metadata (without overwriting any existing user display_name).
-- 2. Upgrades public.get_authorized_peer_profiles(uuid[]) to resolve real
--    names from doctor_profiles.full_name -> profiles.display_name ->
--    auth.users.raw_user_meta_data (display_name / full_name / name),
--    returning ONLY (user_id, display_name, avatar_url, role) for authorized
--    peers (conversations, conversation_members, call_sessions, appointments,
--    verified doctors, or admin).
-- 3. Safely backfills read_at from is_read if a legacy is_read column exists.
-- 4. Re-asserts strict recipient-only RLS on user_notifications, sets
--    REPLICA IDENTITY FULL, and re-asserts supabase_realtime publication.
-- 5. Adds authenticated-only diagnostic helper RPC
--    public.check_realtime_notification_health() (returns booleans only, zero PII).
-- =============================================================================

-- 1. Ensure notification routing/identity columns exist safely
alter table public.user_notifications
  add column if not exists sender_id uuid references auth.users(id) on delete set null,
  add column if not exists related_conversation_id uuid references public.conversations(id) on delete set null,
  add column if not exists related_call_session_id uuid references public.call_sessions(id) on delete set null,
  add column if not exists related_route text check (related_route is null or (related_route like '/%' and char_length(related_route) <= 240)),
  add column if not exists read_at timestamptz;

-- Backfill read_at if a legacy boolean is_read column exists
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'user_notifications'
      and column_name = 'is_read'
  ) then
    execute 'update public.user_notifications set read_at = coalesce(read_at, created_at) where is_read = true and read_at is null';
  end if;
end $$;

-- 2. Backfill blank/missing public.profiles.display_name from auth.users metadata
--    (never overwrites existing valid display names)
update public.profiles p
set display_name = left(
  coalesce(
    nullif(trim(au.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(au.raw_user_meta_data->>'name'), ''),
    nullif(trim(split_part(au.email, '@', 1)), ''),
    'Member'
  ),
  100
)
from auth.users au
where au.id = p.id
  and (
    p.display_name is null
    or char_length(trim(p.display_name)) < 2
    or lower(trim(p.display_name)) in ('user', 'patient')
  )
  and coalesce(
    nullif(trim(au.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(au.raw_user_meta_data->>'name'), '')
  ) is not null;

-- 3. Upgrade internal safe display name helper with auth metadata fallback
create or replace function public.resolve_safe_display_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public, auth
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
        and char_length(trim(p.display_name)) >= 2
        and lower(trim(p.display_name)) not in ('user', 'patient')
    ),
    (
      select coalesce(
        nullif(trim(au.raw_user_meta_data->>'display_name'), ''),
        nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
        nullif(trim(au.raw_user_meta_data->>'name'), '')
      )
      from auth.users au
      where au.id = p_user_id
    ),
    'SwasthyaSetu Member'
  );
$$;

revoke all on function public.resolve_safe_display_name(uuid) from public, anon, authenticated;

-- 4. Upgrade authorized peer profile resolution RPC (strictly non-PII)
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
set search_path = public, auth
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
      case
        when p.display_name is not null
          and char_length(trim(p.display_name)) >= 2
          and lower(trim(p.display_name)) not in ('user', 'patient')
        then trim(p.display_name)
        else null
      end,
      nullif(trim(au.raw_user_meta_data->>'display_name'), ''),
      nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
      nullif(trim(au.raw_user_meta_data->>'name'), '')
    ) as display_name,
    coalesce(
      case when dp.photo_url ~* '^https://' then dp.photo_url else null end,
      case when p.avatar_url ~* '^https://' then p.avatar_url else null end,
      case when (au.raw_user_meta_data->>'avatar_url') ~* '^https://' then au.raw_user_meta_data->>'avatar_url' else null end,
      case when (au.raw_user_meta_data->>'picture') ~* '^https://' then au.raw_user_meta_data->>'picture' else null end
    ) as avatar_url,
    case
      when exists (select 1 from public.user_roles ur where ur.user_id = a.peer_id and ur.role = 'admin') then 'admin'
      when exists (select 1 from public.user_roles ur where ur.user_id = a.peer_id and ur.role = 'doctor') or dp.user_id is not null then 'doctor'
      else 'patient'
    end as role
  from authorized a
  left join public.profiles p on p.id = a.peer_id
  left join public.doctor_profiles dp on dp.user_id = a.peer_id
  left join auth.users au on au.id = a.peer_id;
$$;

revoke all on function public.get_authorized_peer_profiles(uuid[]) from public, anon;
grant execute on function public.get_authorized_peer_profiles(uuid[]) to authenticated;

-- 5. Strict recipient-only RLS on public.user_notifications (no client inserts)
alter table public.user_notifications enable row level security;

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

revoke all on public.user_notifications from anon, public;
grant select, update on public.user_notifications to authenticated;

-- 6. REPLICA IDENTITY FULL + supabase_realtime publication membership
alter table public.user_notifications replica identity full;
alter table public.conversations replica identity full;
alter table public.conversation_members replica identity full;
alter table public.messages replica identity full;
alter table public.call_sessions replica identity full;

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

-- 7. Non-PII Realtime & Identity setup verification RPC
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
    'peer_profile_rpc_ready', to_regprocedure('public.get_authorized_peer_profiles(uuid[])') is not null
  );
$$;

revoke all on function public.check_realtime_notification_health() from public, anon;
grant execute on function public.check_realtime_notification_health() to authenticated;

-- 8. Reload PostgREST schema cache
notify pgrst, 'reload schema';
