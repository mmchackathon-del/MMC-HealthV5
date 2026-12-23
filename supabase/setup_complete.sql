-- =============================================================================
-- SwasthyaSetu — COMPLETE UNIFIED SUPABASE SCHEMA & REALTIME SETUP
-- =============================================================================
-- Generated single-file merge of ALL 16 migrations (0001 through 0016).
--
-- Safe, additive, and 100% IDEMPOTENT:
--   • Works on a brand-new Supabase project in one single execution.
--   • Safe to re-run on an existing project (including legacy setup_complete.sql
--     upgrades): guards types, triggers, policies, publications, buckets, and
--     legacy columns on conversations & user_notifications.
--   • Preserves strict Row Level Security (RLS), zero anon grants on private
--     tables, and zero PII exposure (email/phone/DOB/address).
--
-- INCLUDED MIGRATIONS (in execution order):
--    1. 0001_phase2_auth_profiles_rbac.sql
--    2. 0002_phase3_hospitals_emergency.sql
--    3. 0003_phase4_doctors_appointments.sql
--    4. 0004_phase5_records_prescriptions_medications.sql
--    5. 0005_phase6_maternal_newborn_care.sql
--    6. 0006_phase7_realtime_chat_webrtc.sql
--    7. 0007_phase8_ai_admin_cms_audit.sql
--    8. 0008_fix_hospital_directory_grants.sql
--    9. 0009_google_oauth_profile_metadata.sql
--   10. 0010_doctor_applications_workflow.sql
--   11. 0011_fix_phase2_auth_table_grants.sql
--   12. 0012_fix_analytics_and_doctor_app_permissions.sql
--   13. 0013_fix_appointment_booking_404.sql
--   14. 0014_fix_realtime_comm_identity_notifications.sql
--   15. 0015_repair_identity_realtime_nav.sql
--   16. 0016_bulletproof_identity_and_realtime.sql
--
-- MANUAL POST-SETUP STEP:
--   To promote your first admin user, see the commented snippet at the very
--   bottom of this file (or run supabase/assign_first_admin.sql manually).
-- =============================================================================


-- =============================================================================
-- [1/16] 0001_phase2_auth_profiles_rbac.sql
-- =============================================================================

-- CareConnect Phase 2 Migration: Authentication, Accounts, RBAC, Preferences & Onboarding
-- Safe for PostgreSQL / Supabase. Enables Row Level Security on every table.

create extension if not exists "pgcrypto";

-- 1. Enums
do $$ begin
  create type public.app_role as enum ('patient', 'doctor', 'admin');
exception
  when duplicate_object then null;
end $$;

do $$ begin
  create type public.doctor_verification_status as enum ('pending', 'under_review', 'verified', 'rejected');
exception
  when duplicate_object then null;
end $$;

do $$ begin
  create type public.theme_preference as enum ('light', 'dark', 'system');
exception
  when duplicate_object then null;
end $$;

do $$ begin
  create type public.accent_preference as enum ('blue', 'teal', 'slate');
exception
  when duplicate_object then null;
end $$;

-- 2. Shared updated_at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 3. Profiles (linked 1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null check (char_length(display_name) between 2 and 100),
  avatar_url text check (avatar_url is null or avatar_url ~* '^https://'),
  phone text check (phone is null or char_length(phone) between 7 and 20),
  address text check (address is null or char_length(address) <= 200),
  province text check (province is null or char_length(province) <= 80),
  district text check (district is null or char_length(district) <= 80),
  municipality text check (municipality is null or char_length(municipality) <= 100),
  date_of_birth date check (date_of_birth is null or (date_of_birth >= date '1900-01-01' and date_of_birth <= current_date)),
  emergency_contact_name text check (emergency_contact_name is null or char_length(emergency_contact_name) <= 100),
  emergency_contact_phone text check (emergency_contact_phone is null or char_length(emergency_contact_phone) <= 20),
  preferred_language text not null default 'en' check (preferred_language in ('en', 'ne')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_email on public.profiles (lower(email));
create index if not exists idx_profiles_location on public.profiles (province, district);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- 4. User Roles (strictly separated from editable profile data)
create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);

create index if not exists idx_user_roles_user_id on public.user_roles (user_id);
create index if not exists idx_user_roles_role on public.user_roles (role);

-- Security-definer helper for RLS role checks without recursive policy evaluation
create or replace function public.has_role(target_user_id uuid, target_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = target_user_id
      and role = target_role
  );
$$;

revoke all on function public.has_role(uuid, public.app_role) from public;
grant execute on function public.has_role(uuid, public.app_role) to authenticated;

-- 5. Doctor Profiles (verification_status can ONLY be approved by an admin)
create table if not exists public.doctor_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 120),
  photo_url text check (photo_url is null or photo_url ~* '^https://'),
  specialization text check (specialization is null or char_length(specialization) <= 120),
  qualifications text check (qualifications is null or char_length(qualifications) <= 240),
  registration_number text check (registration_number is null or char_length(registration_number) <= 80),
  hospital_affiliation text check (hospital_affiliation is null or char_length(hospital_affiliation) <= 160),
  consultation_info text check (consultation_info is null or char_length(consultation_info) <= 500),
  availability_status text not null default 'unavailable' check (availability_status in ('available', 'busy', 'unavailable')),
  verification_status public.doctor_verification_status not null default 'pending',
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_doctor_profiles_verification on public.doctor_profiles (verification_status);
create index if not exists idx_doctor_profiles_specialty on public.doctor_profiles (specialization);

drop trigger if exists trg_doctor_profiles_updated_at on public.doctor_profiles;
create trigger trg_doctor_profiles_updated_at
  before update on public.doctor_profiles
  for each row execute function public.set_updated_at();

-- Prevent doctors from self-verifying via UPDATE
create or replace function public.protect_doctor_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.verification_status is distinct from old.verification_status
      or new.verified_by is distinct from old.verified_by
      or new.verified_at is distinct from old.verified_at)
     and not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only an authorized administrator may change doctor verification status.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_doctor_verification on public.doctor_profiles;
create trigger trg_protect_doctor_verification
  before update on public.doctor_profiles
  for each row execute function public.protect_doctor_verification();

-- 6. User Preferences
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme public.theme_preference not null default 'system',
  accent_color public.accent_preference not null default 'blue',
  easy_mode boolean not null default false,
  preferred_language text not null default 'en' check (preferred_language in ('en', 'ne')),
  read_aloud_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_preferences_updated_at on public.user_preferences;
create trigger trg_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- 7. User Notification Preferences
create table if not exists public.user_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email_updates boolean not null default true,
  appointment_reminders boolean not null default true,
  medication_reminders boolean not null default true,
  maternal_updates boolean not null default false,
  platform_announcements boolean not null default true,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_notifications_updated_at on public.user_notification_preferences;
create trigger trg_user_notifications_updated_at
  before update on public.user_notification_preferences
  for each row execute function public.set_updated_at();

-- 8. Onboarding Status
create table if not exists public.onboarding_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  completed boolean not null default false,
  skipped boolean not null default false,
  current_step integer not null default 1 check (current_step between 1 and 11),
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_onboarding_status_updated_at on public.onboarding_status;
create trigger trg_onboarding_status_updated_at
  before update on public.onboarding_status
  for each row execute function public.set_updated_at();

-- 9. Contact Inquiries (server-persisted once Supabase is configured)
create table if not exists public.contact_inquiries (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  user_id uuid references auth.users(id) on delete set null,
  name text not null check (char_length(name) between 2 and 100),
  email text not null check (char_length(email) between 5 and 254),
  subject text not null check (char_length(subject) between 3 and 140),
  message text not null check (char_length(message) between 15 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists idx_contact_inquiries_created_at on public.contact_inquiries (created_at desc);

-- 10. Automatic provisioning on new Auth signup (NEVER permits admin self-assignment)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text;
  safe_role public.app_role;
  safe_name text;
  safe_lang text;
begin
  requested_role := lower(coalesce(new.raw_user_meta_data->>'requested_role', 'patient'));
  -- Admin can NEVER be self-assigned during signup
  if requested_role = 'doctor' then
    safe_role := 'doctor';
  else
    safe_role := 'patient';
  end if;

  safe_name := coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1));
  safe_name := left(safe_name, 100);
  if char_length(safe_name) < 2 then
    safe_name := 'User';
  end if;

  safe_lang := case when (new.raw_user_meta_data->>'preferred_language') = 'ne' then 'ne' else 'en' end;

  insert into public.profiles (id, email, display_name, preferred_language)
  values (new.id, new.email, safe_name, safe_lang)
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, safe_role)
  on conflict (user_id, role) do nothing;

  if safe_role = 'doctor' then
    insert into public.doctor_profiles (user_id, full_name, verification_status)
    values (new.id, safe_name, 'pending')
    on conflict (user_id) do nothing;
  end if;

  insert into public.user_preferences (user_id, preferred_language)
  values (new.id, safe_lang)
  on conflict (user_id) do nothing;

  insert into public.user_notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.onboarding_status (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 11. Row Level Security Policies
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.doctor_profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.user_notification_preferences enable row level security;
alter table public.onboarding_status enable row level security;
alter table public.contact_inquiries enable row level security;

-- profiles
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  using (auth.uid() = id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- user_roles (read own or admin; mutate ONLY admin)
drop policy if exists "user_roles_select_own_or_admin" on public.user_roles;
create policy "user_roles_select_own_or_admin"
  on public.user_roles for select
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "user_roles_insert_admin_only" on public.user_roles;
create policy "user_roles_insert_admin_only"
  on public.user_roles for insert
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "user_roles_update_admin_only" on public.user_roles;
create policy "user_roles_update_admin_only"
  on public.user_roles for update
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "user_roles_delete_admin_only" on public.user_roles;
create policy "user_roles_delete_admin_only"
  on public.user_roles for delete
  using (public.has_role(auth.uid(), 'admin'));

-- doctor_profiles (verified public; owner & admin read all; owner updates own non-verification fields)
drop policy if exists "doctor_profiles_select_verified_or_owner_or_admin" on public.doctor_profiles;
create policy "doctor_profiles_select_verified_or_owner_or_admin"
  on public.doctor_profiles for select
  using (
    verification_status = 'verified'
    or auth.uid() = user_id
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "doctor_profiles_insert_own_pending" on public.doctor_profiles;
create policy "doctor_profiles_insert_own_pending"
  on public.doctor_profiles for insert
  with check (
    auth.uid() = user_id
    and verification_status = 'pending'
    and public.has_role(auth.uid(), 'doctor')
  );

drop policy if exists "doctor_profiles_update_own_or_admin" on public.doctor_profiles;
create policy "doctor_profiles_update_own_or_admin"
  on public.doctor_profiles for update
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'))
  with check (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'));

-- user_preferences
drop policy if exists "user_preferences_all_own" on public.user_preferences;
create policy "user_preferences_all_own"
  on public.user_preferences for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- user_notification_preferences
drop policy if exists "user_notifications_all_own" on public.user_notification_preferences;
create policy "user_notifications_all_own"
  on public.user_notification_preferences for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- onboarding_status
drop policy if exists "onboarding_status_all_own" on public.onboarding_status;
create policy "onboarding_status_all_own"
  on public.onboarding_status for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- contact_inquiries (anyone can submit; only admin or submitter can read)
drop policy if exists "contact_inquiries_insert_any" on public.contact_inquiries;
create policy "contact_inquiries_insert_any"
  on public.contact_inquiries for insert
  with check (user_id is null or auth.uid() = user_id);

drop policy if exists "contact_inquiries_select_owner_or_admin" on public.contact_inquiries;
create policy "contact_inquiries_select_owner_or_admin"
  on public.contact_inquiries for select
  using (
    (auth.uid() is not null and auth.uid() = user_id)
    or public.has_role(auth.uid(), 'admin')
  );

-- 12. Storage Bucket for Avatars (2 MB max, JPEG/PNG/WebP only, user folder isolation)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read"
  on storage.objects for select
  using (bucket_id = 'avatars');

drop policy if exists "avatars_owner_insert" on storage.objects;
create policy "avatars_owner_insert"
  on storage.objects for insert
  with check (
    bucket_id = 'avatars'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_owner_update" on storage.objects;
create policy "avatars_owner_update"
  on storage.objects for update
  using (
    bucket_id = 'avatars'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_owner_delete" on storage.objects;
create policy "avatars_owner_delete"
  on storage.objects for delete
  using (
    bucket_id = 'avatars'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );


-- =============================================================================
-- [2/16] 0002_phase3_hospitals_emergency.sql
-- =============================================================================

-- CareConnect Phase 3 Migration: Hospital Directory, Global Extensibility & Emergency Contacts
-- Reference source: Nepal National Health Facility Registry (NHFR) https://nhfr.mohp.gov.np/
-- Run after 0001_phase2_auth_profiles_rbac.sql (requires public.has_role and public.set_updated_at)

do $$
begin
  create type public.facility_verification_status as enum (
  'unverified',
  'registered',
  'verified',
  'disputed'
);
exception when duplicate_object then null;
end $$;

-- 1. Authorized data sources (NHFR, MoHP, provincial registries, partner imports)
create table if not exists public.facility_data_sources (
  id uuid primary key default gen_random_uuid(),
  country_code char(2) not null default 'NP',
  source_key text not null unique,
  name text not null,
  official_url text,
  license_note text,
  coverage_note text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists facility_data_sources_updated_at on public.facility_data_sources;
create trigger facility_data_sources_updated_at
  before update on public.facility_data_sources
  for each row execute function public.set_updated_at();

-- 2. Healthcare facilities (country-extensible; Nepal priority)
create table if not exists public.healthcare_facilities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  country_code char(2) not null default 'NP',
  name text not null,
  facility_type text not null,
  ownership text,
  authority_level text,
  province text not null,
  district text not null,
  municipality text not null,
  ward text,
  address text,
  phone text,
  official_website text,
  latitude double precision check (latitude is null or (latitude >= -90 and latitude <= 90)),
  longitude double precision check (longitude is null or (longitude >= -180 and longitude <= 180)),
  emergency_services_verified boolean not null default false,
  bed_capacity integer check (bed_capacity is null or bed_capacity >= 0),
  departments text[] not null default '{}',
  specializations text[] not null default '{}',
  data_source_id uuid references public.facility_data_sources(id) on delete set null,
  verification_status public.facility_verification_status not null default 'unverified',
  last_verified_at timestamptz,
  is_active boolean not null default true,
  deactivated_reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists healthcare_facilities_updated_at on public.healthcare_facilities;
create trigger healthcare_facilities_updated_at
  before update on public.healthcare_facilities
  for each row execute function public.set_updated_at();

-- 3. Facility services (normalized service tags per facility)
create table if not exists public.facility_services (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.healthcare_facilities(id) on delete cascade,
  service_name text not null,
  service_category text,
  is_verified boolean not null default false,
  created_at timestamptz not null default now(),
  unique (facility_id, service_name)
);

-- 4. External registry identifiers (preserves NHFR codes, HMIS codes, global IDs)
create table if not exists public.facility_identifiers (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.healthcare_facilities(id) on delete cascade,
  identifier_type text not null,
  identifier_value text not null,
  source_id uuid references public.facility_data_sources(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (identifier_type, identifier_value)
);

-- 5. Verification audit trail (admin-only writes)
create table if not exists public.facility_verifications (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.healthcare_facilities(id) on delete cascade,
  previous_status public.facility_verification_status,
  new_status public.facility_verification_status not null,
  notes text,
  verified_by uuid not null references auth.users(id) on delete restrict,
  verified_at timestamptz not null default now()
);

-- 6. Country-specific verified emergency numbers (never reuse Nepal numbers for other countries)
create table if not exists public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  country_code char(2) not null,
  service_code text not null,
  service_name_en text not null,
  service_name_ne text,
  phone_number text not null,
  coverage_en text not null,
  coverage_ne text,
  description_en text not null,
  description_ne text,
  source_url text,
  verified_on date not null,
  is_primary_ambulance boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (country_code, service_code)
);

drop trigger if exists emergency_contacts_updated_at on public.emergency_contacts;
create trigger emergency_contacts_updated_at
  before update on public.emergency_contacts
  for each row execute function public.set_updated_at();

-- Indexes for fast regional filtering, geographic bounding-box scans & text search
create index if not exists idx_facilities_country_active_region
  on public.healthcare_facilities (country_code, is_active, province, district, municipality);

create index if not exists idx_facilities_type
  on public.healthcare_facilities (facility_type);

create index if not exists idx_facilities_geo
  on public.healthcare_facilities (latitude, longitude)
  where latitude is not null and longitude is not null and is_active = true;

create index if not exists idx_facilities_search_fts
  on public.healthcare_facilities
  using gin (to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(address, '') || ' ' || coalesce(municipality, '') || ' ' || coalesce(district, '') || ' ' || coalesce(province, '')));

create index if not exists idx_facility_services_name
  on public.facility_services (service_name);

create index if not exists idx_facility_identifiers_lookup
  on public.facility_identifiers (identifier_type, identifier_value);

create index if not exists idx_emergency_contacts_country
  on public.emergency_contacts (country_code, is_active, sort_order);

-- Row Level Security
alter table public.facility_data_sources enable row level security;
alter table public.healthcare_facilities enable row level security;
alter table public.facility_services enable row level security;
alter table public.facility_identifiers enable row level security;
alter table public.facility_verifications enable row level security;
alter table public.emergency_contacts enable row level security;

-- Public read policies (active directory records only; scoped by role so anon never calls has_role)
drop policy if exists "Public can read data sources" on public.facility_data_sources;
create policy "Public can read data sources"
  on public.facility_data_sources for select
  to anon, authenticated
  using (true);

drop policy if exists "Anon can read active facilities" on public.healthcare_facilities;
create policy "Anon can read active facilities"
  on public.healthcare_facilities for select
  to anon
  using (is_active = true);

drop policy if exists "Authenticated can read active facilities" on public.healthcare_facilities;
create policy "Authenticated can read active facilities"
  on public.healthcare_facilities for select
  to authenticated
  using (is_active = true or public.has_role(auth.uid(), 'admin'));

drop policy if exists "Anon can read services of active facilities" on public.facility_services;
create policy "Anon can read services of active facilities"
  on public.facility_services for select
  to anon
  using (
    exists (
      select 1 from public.healthcare_facilities f
      where f.id = facility_id and f.is_active = true
    )
  );

drop policy if exists "Authenticated can read services of active facilities" on public.facility_services;
create policy "Authenticated can read services of active facilities"
  on public.facility_services for select
  to authenticated
  using (
    exists (
      select 1 from public.healthcare_facilities f
      where f.id = facility_id and (f.is_active = true or public.has_role(auth.uid(), 'admin'))
    )
  );

drop policy if exists "Anon can read identifiers of active facilities" on public.facility_identifiers;
create policy "Anon can read identifiers of active facilities"
  on public.facility_identifiers for select
  to anon
  using (
    exists (
      select 1 from public.healthcare_facilities f
      where f.id = facility_id and f.is_active = true
    )
  );

drop policy if exists "Authenticated can read identifiers of active facilities" on public.facility_identifiers;
create policy "Authenticated can read identifiers of active facilities"
  on public.facility_identifiers for select
  to authenticated
  using (
    exists (
      select 1 from public.healthcare_facilities f
      where f.id = facility_id and (f.is_active = true or public.has_role(auth.uid(), 'admin'))
    )
  );

drop policy if exists "Admins can read verification logs" on public.facility_verifications;
create policy "Admins can read verification logs"
  on public.facility_verifications for select
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Anon can read active emergency contacts" on public.emergency_contacts;
create policy "Anon can read active emergency contacts"
  on public.emergency_contacts for select
  to anon
  using (is_active = true);

drop policy if exists "Authenticated can read active emergency contacts" on public.emergency_contacts;
create policy "Authenticated can read active emergency contacts"
  on public.emergency_contacts for select
  to authenticated
  using (is_active = true or public.has_role(auth.uid(), 'admin'));

-- Admin-only write policies (scoped to authenticated so anon never executes has_role)
drop policy if exists "Admins manage data sources" on public.facility_data_sources;
create policy "Admins manage data sources"
  on public.facility_data_sources for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins manage healthcare facilities" on public.healthcare_facilities;
create policy "Admins manage healthcare facilities"
  on public.healthcare_facilities for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins manage facility services" on public.facility_services;
create policy "Admins manage facility services"
  on public.facility_services for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins manage facility identifiers" on public.facility_identifiers;
create policy "Admins manage facility identifiers"
  on public.facility_identifiers for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins insert verification logs" on public.facility_verifications;
create policy "Admins insert verification logs"
  on public.facility_verifications for insert
  to authenticated
  with check (public.has_role(auth.uid(), 'admin') and verified_by = auth.uid());

drop policy if exists "Admins manage emergency contacts" on public.emergency_contacts;
create policy "Admins manage emergency contacts"
  on public.emergency_contacts for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- Explicit least-privilege table grants (RLS policies still enforce row-level security)
grant select on public.facility_data_sources to anon, authenticated;
grant insert, update, delete on public.facility_data_sources to authenticated;

grant select on public.healthcare_facilities to anon, authenticated;
grant insert, update, delete on public.healthcare_facilities to authenticated;

grant select on public.facility_services to anon, authenticated;
grant insert, update, delete on public.facility_services to authenticated;

grant select on public.facility_identifiers to anon, authenticated;
grant insert, update, delete on public.facility_identifiers to authenticated;

revoke all on public.facility_verifications from anon, public;
grant select, insert on public.facility_verifications to authenticated;

grant select on public.emergency_contacts to anon, authenticated;
grant insert, update, delete on public.emergency_contacts to authenticated;

-- Seed ONLY authoritative data source metadata & verified public Nepal emergency numbers (NO fabricated hospitals)
insert into public.facility_data_sources (country_code, source_key, name, official_url, license_note, coverage_note)
values (
  'NP',
  'nhfr-mohp-nepal',
  'Nepal National Health Facility Registry (NHFR) — MoHP',
  'https://nhfr.mohp.gov.np/',
  'Official Ministry of Health and Population registry. Programmatic API access requires developer sign-up/authorization.',
  'No bulk records are auto-scraped. Administrators import authorized CSV exports or verified individual records.'
)
on conflict (source_key) do nothing;

insert into public.emergency_contacts (
  country_code, service_code, service_name_en, service_name_ne, phone_number,
  coverage_en, coverage_ne, description_en, description_ne,
  source_url, verified_on, is_primary_ambulance, sort_order
)
values
  ('NP', 'ambulance', 'Ambulance Dispatch (102)', 'एम्बुलेन्स सेवा (१०२)', '102', 'Nepal · Toll-free 24/7', 'नेपाल · निःशुल्क २४/७', 'Primary ambulance dispatch short code. Routes calls including Nepal Ambulance Service (NAS) in greater Kathmandu/Patan valleys.', 'मुख्य एम्बुलेन्स डिस्प्याच नम्बर। काठमाडौं/पाटन उपत्यकालगायत नेपाल एम्बुलेन्स सेवासमेत यसैमा जोडिन्छ।', 'https://www.nepalambulanceservice.org/content/index/call', '2026-12-22', true, 10),
  ('NP', 'police', 'Nepal Police', 'नेपाल प्रहरी', '100', 'Nepal · Toll-free', 'नेपाल · निःशुल्क', 'National police emergency response and immediate safety assistance.', 'राष्ट्रिय प्रहरी आकस्मिक सहयोग र सुरक्षा सेवा।', 'https://www.ncell.com.np/en/individual/emergency-services-information', '2026-12-22', false, 20),
  ('NP', 'fire', 'Fire Brigade', 'दमकल सेवा', '101', 'Nepal · Toll-free', 'नेपाल · निःशुल्क', 'Firefighting and fire rescue emergency line.', 'आगलागी नियन्त्रण तथा उद्धार आकस्मिक सेवा।', 'https://www.ncell.com.np/en/individual/emergency-services-information', '2026-12-22', false, 30),
  ('NP', 'traffic', 'Traffic Police', 'ट्राफिक प्रहरी', '103', 'Nepal · Toll-free', 'नेपाल · निःशुल्क', 'Road accident reporting and traffic emergency assistance.', 'सडक दुर्घटना सूचना तथा ट्राफिक आकस्मिक सहयोग।', 'https://www.ncell.com.np/en/individual/emergency-services-information', '2026-12-22', false, 40),
  ('NP', 'bipad', 'Bipad Disaster Helpline', 'विपद् आकस्मिक हेल्पलाइन', '1234', 'Nepal · MoHA NEOC/DEOC', 'नेपाल · गृह मन्त्रालय NEOC/DEOC', 'Disaster rescue and relief coordination for floods, landslides, and earthquakes.', 'बाढी, पहिरो र भूकम्पजस्ता विपद् उद्धार तथा राहत समन्वय सेवा।', 'https://www.ncell.com.np/en/individual/emergency-services-information', '2026-12-22', false, 50),
  ('NP', 'child', 'Child Helpline', 'बाल हेल्पलाइन', '1098', 'Nepal · Toll-free', 'नेपाल · निःशुल्क', 'Support and protection helpline for children in distress.', 'संकटमा परेका बालबालिकाको सहयोग र संरक्षण सेवा।', 'https://www.ncell.com.np/en/individual/emergency-services-information', '2026-12-22', false, 60),
  ('NP', 'women', 'Women Helpline', 'महिला हेल्पलाइन', '1145', 'Nepal · Toll-free', 'नेपाल · निःशुल्क', 'Support helpline for women facing violence or urgent distress.', 'हिंसा वा समस्यामा परेका महिलाका लागि सहयोग हेल्पलाइन।', 'https://www.ncell.com.np/en/individual/emergency-services-information', '2026-12-22', false, 70),
  ('NP', 'weather', 'Hydrology & Flood Warning', 'मौसम तथा बाढी पूर्वसूचना', '1155', 'Nepal · DHM', 'नेपाल · जल तथा मौसम विभाग', 'Flood early warning and disaster weather alerts.', 'बाढी पूर्वसूचना तथा विपद् मौसम जानकारी।', 'https://www.ncell.com.np/en/individual/emergency-services-information', '2026-12-22', false, 80),
  ('NP', 'mental_health', 'National Suicide Prevention Helpline', 'राष्ट्रिय आत्महत्या रोकथाम हेल्पलाइन', '1166', 'Nepal · Toll-free', 'नेपाल · निःशुल्क', 'Mental health crisis counseling helpline (Patan Hospital / national line).', 'मानसिक स्वास्थ्य संकट परामर्श हेल्पलाइन।', 'https://www.ncell.com.np/en/individual/emergency-services-information', '2026-12-22', false, 90)
on conflict (country_code, service_code) do nothing;


-- =============================================================================
-- [3/16] 0003_phase4_doctors_appointments.sql
-- =============================================================================

-- CareConnect Phase 4 Migration: Doctor Management, Verification, Availability, Appointments & Notifications
-- Run after 0001_phase2_auth_profiles_rbac.sql and 0002_phase3_hospitals_emergency.sql
-- Safe for PostgreSQL / Supabase. Enables RLS on every table and uses transaction-safe booking + GiST exclusion.

create extension if not exists "btree_gist";

-- 1. Extend existing enums / create new Phase 4 enums
alter type public.doctor_verification_status add value if not exists 'suspended';

do $$ begin
  create type public.consultation_method as enum ('in_person', 'remote');
exception
  when duplicate_object then null;
end $$;

do $$ begin
  create type public.appointment_status as enum (
    'pending',
    'confirmed',
    'rejected',
    'cancelled',
    'completed',
    'rescheduled'
  );
exception
  when duplicate_object then null;
end $$;

do $$ begin
  create type public.availability_entry_type as enum (
    'recurring',
    'one_time',
    'exception_unavailable',
    'break'
  );
exception
  when duplicate_object then null;
end $$;

-- 2. Extend existing public.doctor_profiles (do NOT duplicate table)
alter table public.doctor_profiles
  add column if not exists slug text unique,
  add column if not exists bio text check (bio is null or char_length(bio) <= 1500),
  add column if not exists province text check (province is null or char_length(province) <= 80),
  add column if not exists district text check (district is null or char_length(district) <= 80),
  add column if not exists municipality text check (municipality is null or char_length(municipality) <= 100),
  add column if not exists hospital_facility_id uuid references public.healthcare_facilities(id) on delete set null,
  add column if not exists consultation_methods public.consultation_method[] not null default array['in_person'::public.consultation_method],
  add column if not exists consultation_fee_npr integer check (consultation_fee_npr is null or consultation_fee_npr >= 0),
  add column if not exists languages_spoken text[] not null default array['en', 'ne'],
  add column if not exists slot_duration_minutes integer not null default 30 check (slot_duration_minutes between 10 and 120),
  add column if not exists booking_instructions text check (booking_instructions is null or char_length(booking_instructions) <= 1000),
  add column if not exists verification_note text check (verification_note is null or char_length(verification_note) <= 1000);

create index if not exists idx_doctor_profiles_location
  on public.doctor_profiles (province, district);
create index if not exists idx_doctor_profiles_facility
  on public.doctor_profiles (hospital_facility_id);
create index if not exists idx_doctor_profiles_slug
  on public.doctor_profiles (slug);

-- Protect new admin-only column verification_note in existing trigger
create or replace function public.protect_doctor_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.verification_status is distinct from old.verification_status
      or new.verified_by is distinct from old.verified_by
      or new.verified_at is distinct from old.verified_at
      or new.verification_note is distinct from old.verification_note)
     and not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only an authorized administrator may change doctor verification status.';
  end if;
  return new;
end;
$$;

-- 3. Doctor Credentials (private supporting documents & licensing details)
create table if not exists public.doctor_credentials (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctor_profiles(user_id) on delete cascade,
  credential_type text not null check (credential_type in ('license', 'degree', 'registration', 'affiliation', 'other')),
  title text not null check (char_length(title) between 2 and 160),
  issuing_authority text check (issuing_authority is null or char_length(issuing_authority) <= 160),
  credential_number text check (credential_number is null or char_length(credential_number) <= 100),
  issued_on date,
  expires_on date,
  storage_path text,
  file_name text,
  mime_type text,
  file_size_bytes integer check (file_size_bytes is null or (file_size_bytes > 0 and file_size_bytes <= 5242880)),
  review_status text not null default 'pending' check (review_status in ('pending', 'verified', 'rejected', 'info_requested')),
  review_note text check (review_note is null or char_length(review_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_doctor_credentials_doctor
  on public.doctor_credentials (doctor_id);

drop trigger if exists trg_doctor_credentials_updated_at on public.doctor_credentials;
create trigger trg_doctor_credentials_updated_at
  before update on public.doctor_credentials
  for each row execute function public.set_updated_at();

-- 4. Doctor Verification Audit Log (admin-only writes)
create table if not exists public.doctor_verifications (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctor_profiles(user_id) on delete cascade,
  previous_status public.doctor_verification_status,
  new_status public.doctor_verification_status not null,
  action_type text not null check (action_type in ('under_review', 'verified', 'rejected', 'suspended', 'info_requested', 'reinstated')),
  notes text check (notes is null or char_length(notes) <= 1500),
  reviewed_by uuid not null references auth.users(id) on delete restrict,
  reviewed_at timestamptz not null default now()
);

create index if not exists idx_doctor_verifications_doctor
  on public.doctor_verifications (doctor_id, reviewed_at desc);

-- 5. Doctor Availability (Nepal timezone Asia/Kathmandu local schedule rules)
create table if not exists public.doctor_availability (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctor_profiles(user_id) on delete cascade,
  entry_type public.availability_entry_type not null default 'recurring',
  day_of_week smallint check (day_of_week is null or day_of_week between 0 and 6),
  specific_date date,
  start_time time,
  end_time time,
  slot_duration_minutes integer not null default 30 check (slot_duration_minutes between 10 and 120),
  consultation_methods public.consultation_method[] not null default array['in_person'::public.consultation_method],
  timezone text not null default 'Asia/Kathmandu',
  note text check (note is null or char_length(note) <= 240),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_availability_date_or_day check (
    (entry_type = 'recurring' and day_of_week is not null and start_time is not null and end_time is not null and start_time < end_time)
    or (entry_type = 'one_time' and specific_date is not null and start_time is not null and end_time is not null and start_time < end_time)
    or (entry_type = 'exception_unavailable' and specific_date is not null)
    or (entry_type = 'break' and (day_of_week is not null or specific_date is not null) and start_time is not null and end_time is not null and start_time < end_time)
  )
);

create index if not exists idx_doctor_availability_doctor
  on public.doctor_availability (doctor_id, is_active, entry_type);

drop trigger if exists trg_doctor_availability_updated_at on public.doctor_availability;
create trigger trg_doctor_availability_updated_at
  before update on public.doctor_availability
  for each row execute function public.set_updated_at();

-- 6. Appointments (UTC timestamptz storage + explicit Asia/Kathmandu presentation timezone)
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  patient_id uuid not null references auth.users(id) on delete cascade,
  doctor_id uuid not null references public.doctor_profiles(user_id) on delete restrict,
  hospital_facility_id uuid references public.healthcare_facilities(id) on delete set null,
  appointment_type public.consultation_method not null,
  status public.appointment_status not null default 'pending',
  scheduled_start timestamptz not null,
  scheduled_end timestamptz not null,
  timezone text not null default 'Asia/Kathmandu',
  reason_for_visit text check (reason_for_visit is null or char_length(reason_for_visit) <= 500),
  patient_questions text check (patient_questions is null or char_length(patient_questions) <= 2000),
  consultation_instructions text check (consultation_instructions is null or char_length(consultation_instructions) <= 1500),
  cancellation_reason text check (cancellation_reason is null or char_length(cancellation_reason) <= 500),
  rejection_reason text check (rejection_reason is null or char_length(rejection_reason) <= 500),
  rescheduled_from_id uuid references public.appointments(id) on delete set null,
  follow_up_required boolean not null default false,
  follow_up_date date,
  follow_up_instructions text check (follow_up_instructions is null or char_length(follow_up_instructions) <= 1500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_appointments_time_order check (scheduled_end > scheduled_start),
  constraint excl_doctor_no_double_booking exclude using gist (
    doctor_id with =,
    tstzrange(scheduled_start, scheduled_end, '[)') with &&
  ) where (status in ('pending', 'confirmed', 'rescheduled'))
);

create index if not exists idx_appointments_patient on public.appointments (patient_id, scheduled_start desc);
create index if not exists idx_appointments_doctor on public.appointments (doctor_id, scheduled_start asc);
create index if not exists idx_appointments_status on public.appointments (status);

drop trigger if exists trg_appointments_updated_at on public.appointments;
create trigger trg_appointments_updated_at
  before update on public.appointments
  for each row execute function public.set_updated_at();

-- 7. Appointment Participants (explicit authorization mapping)
create table if not exists public.appointment_participants (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  participant_role text not null check (participant_role in ('patient', 'doctor')),
  joined_at timestamptz not null default now(),
  unique (appointment_id, user_id)
);

create index if not exists idx_appointment_participants_user
  on public.appointment_participants (user_id, appointment_id);

-- 8. Appointment Status History (immutable audit log)
create table if not exists public.appointment_status_history (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  previous_status public.appointment_status,
  new_status public.appointment_status not null,
  changed_by uuid references auth.users(id) on delete set null,
  note text check (note is null or char_length(note) <= 1000),
  changed_at timestamptz not null default now()
);

create index if not exists idx_appointment_history_appt
  on public.appointment_status_history (appointment_id, changed_at desc);

-- 9. Appointment Documents (authorized private supporting files)
create table if not exists public.appointment_documents (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 200),
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes integer not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  note text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists idx_appointment_documents_appt
  on public.appointment_documents (appointment_id);

-- 10. User Notifications (Phase 4 initial appointment notification integration)
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('appointment', 'verification', 'system')),
  event_type text not null,
  title text not null check (char_length(title) <= 160),
  body text not null check (char_length(body) <= 500),
  related_appointment_id uuid references public.appointments(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_user_notifications_user
  on public.user_notifications (user_id, read_at, created_at desc);

-- Helper: check if caller is participant on an appointment
create or replace function public.is_appointment_participant(target_appointment_id uuid, target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.appointment_participants p
    where p.appointment_id = target_appointment_id
      and p.user_id = target_user_id
  );
$$;

revoke all on function public.is_appointment_participant(uuid, uuid) from public;
grant execute on function public.is_appointment_participant(uuid, uuid) to authenticated;

-- Helper: insert notification honoring user_notification_preferences.appointment_reminders
create or replace function public.notify_user_appointment_event(
  target_user_id uuid,
  p_event_type text,
  p_title text,
  p_body text,
  p_appointment_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  prefs_enabled boolean := true;
begin
  select coalesce(appointment_reminders, true)
    into prefs_enabled
  from public.user_notification_preferences
  where user_id = target_user_id;

  if coalesce(prefs_enabled, true) then
    insert into public.user_notifications (
      user_id, category, event_type, title, body, related_appointment_id
    )
    values (
      target_user_id, 'appointment', p_event_type, left(p_title, 160), left(p_body, 500), p_appointment_id
    );
  end if;
end;
$$;

-- Helper: validate that a requested slot falls inside doctor's Asia/Kathmandu availability & not in break/exception
create or replace function public.is_slot_within_doctor_availability(
  p_doctor_id uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_method public.consultation_method
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  local_start timestamp;
  local_end timestamp;
  slot_date date;
  slot_dow smallint;
  slot_start_time time;
  slot_end_time time;
  has_window boolean := false;
  has_block boolean := false;
begin
  local_start := p_start at time zone 'Asia/Kathmandu';
  local_end := p_end at time zone 'Asia/Kathmandu';

  -- Slots must stay within the same Asia/Kathmandu calendar day
  if local_start::date <> local_end::date then
    return false;
  end if;

  slot_date := local_start::date;
  slot_dow := extract(dow from local_start)::smallint;
  slot_start_time := local_start::time;
  slot_end_time := local_end::time;

  -- Check full-day unavailable exception
  select exists (
    select 1 from public.doctor_availability a
    where a.doctor_id = p_doctor_id
      and a.is_active = true
      and a.entry_type = 'exception_unavailable'
      and a.specific_date = slot_date
      and (a.start_time is null or (a.start_time < slot_end_time and a.end_time > slot_start_time))
  ) into has_block;

  if has_block then
    return false;
  end if;

  -- Check overlapping breaks
  select exists (
    select 1 from public.doctor_availability a
    where a.doctor_id = p_doctor_id
      and a.is_active = true
      and a.entry_type = 'break'
      and (
        (a.specific_date = slot_date)
        or (a.specific_date is null and a.day_of_week = slot_dow)
      )
      and a.start_time < slot_end_time
      and a.end_time > slot_start_time
  ) into has_block;

  if has_block then
    return false;
  end if;

  -- Check covering working window (one_time or recurring) supporting requested method
  select exists (
    select 1 from public.doctor_availability a
    where a.doctor_id = p_doctor_id
      and a.is_active = true
      and (
        (a.entry_type = 'one_time' and a.specific_date = slot_date)
        or (a.entry_type = 'recurring' and a.day_of_week = slot_dow)
      )
      and a.start_time <= slot_start_time
      and a.end_time >= slot_end_time
      and p_method = any(a.consultation_methods)
  ) into has_window;

  return has_window;
end;
$$;

-- 11. Transaction-safe RPC: Book Appointment
create or replace function public.book_appointment(
  p_doctor_id uuid,
  p_scheduled_start timestamptz,
  p_scheduled_end timestamptz,
  p_appointment_type public.consultation_method,
  p_reason_for_visit text default null,
  p_patient_questions text default null
)
returns public.appointments
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  doc_row public.doctor_profiles%rowtype;
  created_appt public.appointments%rowtype;
  ref_code text;
begin
  if caller_id is null then
    raise exception 'Authentication required to book an appointment.';
  end if;

  if caller_id = p_doctor_id then
    raise exception 'Doctors cannot book an appointment with themselves.';
  end if;

  if p_scheduled_start <= now() or p_scheduled_end <= p_scheduled_start then
    raise exception 'Please choose a valid future appointment time slot.';
  end if;

  select * into doc_row
  from public.doctor_profiles
  where user_id = p_doctor_id;

  if not found or doc_row.verification_status <> 'verified' then
    raise exception 'Only verified doctors can accept appointments.';
  end if;

  if not (p_appointment_type = any(doc_row.consultation_methods)) then
    raise exception 'Selected consultation method is not supported by this doctor.';
  end if;

  if not public.is_slot_within_doctor_availability(p_doctor_id, p_scheduled_start, p_scheduled_end, p_appointment_type) then
    raise exception 'Selected slot is outside the doctor''s available working hours or overlaps a break.';
  end if;

  ref_code := 'APT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.appointments (
    reference_code,
    patient_id,
    doctor_id,
    hospital_facility_id,
    appointment_type,
    status,
    scheduled_start,
    scheduled_end,
    timezone,
    reason_for_visit,
    patient_questions,
    consultation_instructions
  )
  values (
    ref_code,
    caller_id,
    p_doctor_id,
    doc_row.hospital_facility_id,
    p_appointment_type,
    'pending',
    p_scheduled_start,
    p_scheduled_end,
    'Asia/Kathmandu',
    nullif(left(trim(coalesce(p_reason_for_visit, '')), 500), ''),
    nullif(left(trim(coalesce(p_patient_questions, '')), 2000), ''),
    doc_row.booking_instructions
  )
  returning * into created_appt;

  insert into public.appointment_participants (appointment_id, user_id, participant_role)
  values
    (created_appt.id, caller_id, 'patient'),
    (created_appt.id, p_doctor_id, 'doctor')
  on conflict (appointment_id, user_id) do nothing;

  insert into public.appointment_status_history (appointment_id, previous_status, new_status, changed_by, note)
  values (created_appt.id, null, 'pending', caller_id, 'Appointment requested by patient.');

  perform public.notify_user_appointment_event(
    p_doctor_id,
    'new_request',
    'New appointment request',
    'Reference ' || ref_code || ' requested for ' || to_char(p_scheduled_start at time zone 'Asia/Kathmandu', 'YYYY-MM-DD HH24:MI') || ' NPT.',
    created_appt.id
  );

  return created_appt;
exception
  when exclusion_violation then
    raise exception 'This time slot has just been booked. Please select another available slot.';
end;
$$;

revoke all on function public.book_appointment(uuid, timestamptz, timestamptz, public.consultation_method, text, text) from public;
grant execute on function public.book_appointment(uuid, timestamptz, timestamptz, public.consultation_method, text, text) to authenticated;

-- 12. Transaction-safe RPC: Transition Status / Reschedule / Follow-up
create or replace function public.transition_appointment_status(
  p_appointment_id uuid,
  p_new_status public.appointment_status,
  p_note text default null,
  p_new_start timestamptz default null,
  p_new_end timestamptz default null,
  p_follow_up_required boolean default null,
  p_follow_up_date date default null,
  p_follow_up_instructions text default null
)
returns public.appointments
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  appt public.appointments%rowtype;
  updated_appt public.appointments%rowtype;
  is_patient boolean;
  is_doctor boolean;
  is_admin boolean;
  allowed boolean := false;
  target_notify_id uuid;
begin
  if caller_id is null then
    raise exception 'Authentication required.';
  end if;

  select * into appt from public.appointments where id = p_appointment_id for update;
  if not found then
    raise exception 'Appointment not found.';
  end if;

  is_patient := caller_id = appt.patient_id;
  is_doctor := caller_id = appt.doctor_id;
  is_admin := public.has_role(caller_id, 'admin');

  if not (is_patient or is_doctor or is_admin) then
    raise exception 'Not authorized to modify this appointment.';
  end if;

  -- Enforce strict state transitions by role
  if is_patient then
    allowed := (p_new_status = 'cancelled' and appt.status in ('pending', 'confirmed', 'rescheduled'))
               or (p_new_status = 'rescheduled' and appt.status in ('pending', 'confirmed', 'rescheduled'));
  end if;

  if is_doctor then
    allowed := allowed
      or (p_new_status = 'confirmed' and appt.status in ('pending', 'rescheduled'))
      or (p_new_status = 'rejected' and appt.status in ('pending', 'rescheduled'))
      or (p_new_status = 'cancelled' and appt.status in ('pending', 'confirmed', 'rescheduled'))
      or (p_new_status = 'rescheduled' and appt.status in ('pending', 'confirmed', 'rescheduled'))
      or (p_new_status = 'completed' and appt.status in ('confirmed', 'rescheduled', 'completed'));
  end if;

  if is_admin and p_new_status = 'cancelled' and appt.status in ('pending', 'confirmed', 'rescheduled') then
    allowed := true;
  end if;

  if not allowed then
    raise exception 'Status transition from % to % is not permitted for your role.', appt.status, p_new_status;
  end if;

  if p_new_status = 'rescheduled' then
    if p_new_start is null or p_new_end is null or p_new_start <= now() or p_new_end <= p_new_start then
      raise exception 'Valid future start and end times are required to reschedule.';
    end if;
    if not public.is_slot_within_doctor_availability(appt.doctor_id, p_new_start, p_new_end, appt.appointment_type) then
      raise exception 'Requested reschedule time is outside available working hours.';
    end if;
  end if;

  perform set_config('app.via_appt_rpc', '1', true);

  update public.appointments
  set
    status = p_new_status,
    scheduled_start = case when p_new_status = 'rescheduled' then p_new_start else scheduled_start end,
    scheduled_end = case when p_new_status = 'rescheduled' then p_new_end else scheduled_end end,
    cancellation_reason = case when p_new_status = 'cancelled' then left(coalesce(p_note, ''), 500) else cancellation_reason end,
    rejection_reason = case when p_new_status = 'rejected' then left(coalesce(p_note, ''), 500) else rejection_reason end,
    follow_up_required = case when is_doctor and p_follow_up_required is not null then p_follow_up_required else follow_up_required end,
    follow_up_date = case when is_doctor and p_follow_up_date is not null then p_follow_up_date else follow_up_date end,
    follow_up_instructions = case when is_doctor and p_follow_up_instructions is not null then left(p_follow_up_instructions, 1500) else follow_up_instructions end
  where id = p_appointment_id
  returning * into updated_appt;

  insert into public.appointment_status_history (appointment_id, previous_status, new_status, changed_by, note)
  values (p_appointment_id, appt.status, p_new_status, caller_id, left(coalesce(p_note, ''), 1000));

  target_notify_id := case when caller_id = appt.patient_id then appt.doctor_id else appt.patient_id end;
  perform public.notify_user_appointment_event(
    target_notify_id,
    'status_' || p_new_status::text,
    'Appointment ' || initcap(p_new_status::text),
    'Appointment ' || appt.reference_code || ' is now ' || p_new_status::text || coalesce(' · ' || left(p_note, 180), ''),
    p_appointment_id
  );

  return updated_appt;
exception
  when exclusion_violation then
    raise exception 'The requested reschedule slot is already occupied.';
end;
$$;

revoke all on function public.transition_appointment_status(uuid, public.appointment_status, text, timestamptz, timestamptz, boolean, date, text) from public;
grant execute on function public.transition_appointment_status(uuid, public.appointment_status, text, timestamptz, timestamptz, boolean, date, text) to authenticated;

-- 13. Admin-only RPC: Review Doctor Verification
create or replace function public.review_doctor_verification(
  p_doctor_id uuid,
  p_new_status public.doctor_verification_status,
  p_action_type text,
  p_notes text default null
)
returns public.doctor_profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  prev_status public.doctor_verification_status;
  updated_doc public.doctor_profiles%rowtype;
begin
  if caller_id is null or not public.has_role(caller_id, 'admin') then
    raise exception 'Only authorized administrators may verify or suspend doctors.';
  end if;

  select verification_status into prev_status
  from public.doctor_profiles
  where user_id = p_doctor_id;

  if not found then
    raise exception 'Doctor profile not found.';
  end if;

  update public.doctor_profiles
  set
    verification_status = p_new_status,
    verification_note = left(coalesce(p_notes, ''), 1000),
    verified_by = case when p_new_status = 'verified' then caller_id else verified_by end,
    verified_at = case when p_new_status = 'verified' then now() else verified_at end
  where user_id = p_doctor_id
  returning * into updated_doc;

  insert into public.doctor_verifications (doctor_id, previous_status, new_status, action_type, notes, reviewed_by)
  values (p_doctor_id, prev_status, p_new_status, p_action_type, left(coalesce(p_notes, ''), 1500), caller_id);

  insert into public.user_notifications (user_id, category, event_type, title, body)
  values (
    p_doctor_id,
    'verification',
    'verification_' || p_action_type,
    'Verification status updated: ' || replace(initcap(p_new_status::text), '_', ' '),
    left(coalesce(nullif(trim(p_notes), ''), 'Your CareConnect doctor verification submission has been reviewed.'), 500)
  );

  return updated_doc;
end;
$$;

revoke all on function public.review_doctor_verification(uuid, public.doctor_verification_status, text, text) from public;
grant execute on function public.review_doctor_verification(uuid, public.doctor_verification_status, text, text) to authenticated;

-- 14. Public RPC helper for non-PII occupied slot intervals (never exposes patient details!)
create or replace function public.get_doctor_booked_slots(
  p_doctor_id uuid,
  p_range_start timestamptz,
  p_range_end timestamptz
)
returns table (scheduled_start timestamptz, scheduled_end timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select a.scheduled_start, a.scheduled_end
  from public.appointments a
  where a.doctor_id = p_doctor_id
    and a.status in ('pending', 'confirmed', 'rescheduled')
    and a.scheduled_end > p_range_start
    and a.scheduled_start < p_range_end;
$$;

grant execute on function public.get_doctor_booked_slots(uuid, timestamptz, timestamptz) to anon, authenticated;

-- 15. Row Level Security on new Phase 4 tables
alter table public.doctor_credentials enable row level security;
alter table public.doctor_verifications enable row level security;
alter table public.doctor_availability enable row level security;
alter table public.appointments enable row level security;
alter table public.appointment_participants enable row level security;
alter table public.appointment_status_history enable row level security;
alter table public.appointment_documents enable row level security;
alter table public.user_notifications enable row level security;

-- doctor_credentials (owner & admin only — NEVER public)
drop policy if exists "doctor_credentials_select_owner_or_admin" on public.doctor_credentials;
create policy "doctor_credentials_select_owner_or_admin"
  on public.doctor_credentials for select
  using (auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "doctor_credentials_insert_owner" on public.doctor_credentials;
create policy "doctor_credentials_insert_owner"
  on public.doctor_credentials for insert
  with check (auth.uid() = doctor_id and public.has_role(auth.uid(), 'doctor'));

drop policy if exists "doctor_credentials_update_owner_or_admin" on public.doctor_credentials;
create policy "doctor_credentials_update_owner_or_admin"
  on public.doctor_credentials for update
  using (auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'))
  with check (auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "doctor_credentials_delete_owner_pending_or_admin" on public.doctor_credentials;
create policy "doctor_credentials_delete_owner_pending_or_admin"
  on public.doctor_credentials for delete
  using (
    (auth.uid() = doctor_id and review_status <> 'verified')
    or public.has_role(auth.uid(), 'admin')
  );

-- doctor_verifications (doctor sees own audit log; admin sees/writes all)
drop policy if exists "doctor_verifications_select_owner_or_admin" on public.doctor_verifications;
create policy "doctor_verifications_select_owner_or_admin"
  on public.doctor_verifications for select
  using (auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "doctor_verifications_insert_admin_only" on public.doctor_verifications;
create policy "doctor_verifications_insert_admin_only"
  on public.doctor_verifications for insert
  with check (public.has_role(auth.uid(), 'admin') and reviewed_by = auth.uid());

-- doctor_availability (public reads verified doctors' schedules; owning doctor & admin manage)
drop policy if exists "doctor_availability_select_verified_or_owner_or_admin" on public.doctor_availability;
create policy "doctor_availability_select_verified_or_owner_or_admin"
  on public.doctor_availability for select
  using (
    auth.uid() = doctor_id
    or public.has_role(auth.uid(), 'admin')
    or exists (
      select 1 from public.doctor_profiles d
      where d.user_id = doctor_id and d.verification_status = 'verified'
    )
  );

drop policy if exists "doctor_availability_manage_owner_or_admin" on public.doctor_availability;
create policy "doctor_availability_manage_owner_or_admin"
  on public.doctor_availability for all
  using (auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'))
  with check (auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'));

-- appointments (strictly patient/doctor participant or admin — prevents IDOR)
drop policy if exists "appointments_select_participant_or_admin" on public.appointments;
create policy "appointments_select_participant_or_admin"
  on public.appointments for select
  using (
    auth.uid() = patient_id
    or auth.uid() = doctor_id
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "appointments_update_patient_questions" on public.appointments;
create policy "appointments_update_patient_questions"
  on public.appointments for update
  using (auth.uid() = patient_id or auth.uid() = doctor_id)
  with check (auth.uid() = patient_id or auth.uid() = doctor_id);

-- Guard direct UPDATEs so status, schedule, participants, and follow-up fields cannot bypass RPC rules
create or replace function public.protect_appointment_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_setting('app.via_appt_rpc', true) = '1' then
    return new;
  end if;

  if new.patient_id is distinct from old.patient_id
     or new.doctor_id is distinct from old.doctor_id
     or new.status is distinct from old.status
     or new.scheduled_start is distinct from old.scheduled_start
     or new.scheduled_end is distinct from old.scheduled_end
     or new.appointment_type is distinct from old.appointment_type
     or new.reference_code is distinct from old.reference_code
     or new.follow_up_required is distinct from old.follow_up_required
     or new.follow_up_date is distinct from old.follow_up_date
     or new.follow_up_instructions is distinct from old.follow_up_instructions then
    raise exception 'Appointment status, schedule, and follow-up fields must be updated through the authorized appointment workflow.';
  end if;

  if auth.uid() = old.patient_id and new.consultation_instructions is distinct from old.consultation_instructions then
    raise exception 'Patients cannot edit doctor consultation instructions.';
  end if;

  if auth.uid() = old.doctor_id and (
    new.patient_questions is distinct from old.patient_questions
    or new.reason_for_visit is distinct from old.reason_for_visit
  ) then
    raise exception 'Doctors cannot edit patient visit notes or questions.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_appointment_fields on public.appointments;
create trigger trg_protect_appointment_fields
  before update on public.appointments
  for each row execute function public.protect_appointment_fields();

-- appointment_participants
drop policy if exists "appointment_participants_select_own_or_admin" on public.appointment_participants;
create policy "appointment_participants_select_own_or_admin"
  on public.appointment_participants for select
  using (
    public.is_appointment_participant(appointment_id, auth.uid())
    or public.has_role(auth.uid(), 'admin')
  );

-- appointment_status_history
drop policy if exists "appointment_history_select_participant_or_admin" on public.appointment_status_history;
create policy "appointment_history_select_participant_or_admin"
  on public.appointment_status_history for select
  using (
    public.is_appointment_participant(appointment_id, auth.uid())
    or public.has_role(auth.uid(), 'admin')
  );

-- appointment_documents (strictly participants only)
drop policy if exists "appointment_documents_select_participant" on public.appointment_documents;
create policy "appointment_documents_select_participant"
  on public.appointment_documents for select
  using (
    public.is_appointment_participant(appointment_id, auth.uid())
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "appointment_documents_insert_participant" on public.appointment_documents;
create policy "appointment_documents_insert_participant"
  on public.appointment_documents for insert
  with check (
    auth.uid() = uploaded_by
    and public.is_appointment_participant(appointment_id, auth.uid())
  );

drop policy if exists "appointment_documents_delete_uploader" on public.appointment_documents;
create policy "appointment_documents_delete_uploader"
  on public.appointment_documents for delete
  using (auth.uid() = uploaded_by or public.has_role(auth.uid(), 'admin'));

-- user_notifications (strictly own notifications)
drop policy if exists "user_notifications_select_own" on public.user_notifications;
create policy "user_notifications_select_own"
  on public.user_notifications for select
  using (auth.uid() = user_id);

drop policy if exists "user_notifications_update_own" on public.user_notifications;
create policy "user_notifications_update_own"
  on public.user_notifications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 16. Private Storage Buckets (NEVER public)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'doctor-credentials',
    'doctor-credentials',
    false,
    5242880,
    array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'appointment-documents',
    'appointment-documents',
    false,
    10485760,
    array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  )
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Private doctor-credentials storage policies (folder = doctor auth.uid())
drop policy if exists "doctor_creds_storage_select" on storage.objects;
create policy "doctor_creds_storage_select"
  on storage.objects for select
  using (
    bucket_id = 'doctor-credentials'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.has_role(auth.uid(), 'admin')
    )
  );

drop policy if exists "doctor_creds_storage_insert" on storage.objects;
create policy "doctor_creds_storage_insert"
  on storage.objects for insert
  with check (
    bucket_id = 'doctor-credentials'
    and public.has_role(auth.uid(), 'doctor')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "doctor_creds_storage_delete" on storage.objects;
create policy "doctor_creds_storage_delete"
  on storage.objects for delete
  using (
    bucket_id = 'doctor-credentials'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.has_role(auth.uid(), 'admin')
    )
  );

-- Private appointment-documents storage policies (folder = appointment uuid)
drop policy if exists "appt_docs_storage_select" on storage.objects;
create policy "appt_docs_storage_select"
  on storage.objects for select
  using (
    bucket_id = 'appointment-documents'
    and (
      public.is_appointment_participant(((storage.foldername(name))[1])::uuid, auth.uid())
      or public.has_role(auth.uid(), 'admin')
    )
  );

drop policy if exists "appt_docs_storage_insert" on storage.objects;
create policy "appt_docs_storage_insert"
  on storage.objects for insert
  with check (
    bucket_id = 'appointment-documents'
    and public.is_appointment_participant(((storage.foldername(name))[1])::uuid, auth.uid())
  );

drop policy if exists "appt_docs_storage_delete" on storage.objects;
create policy "appt_docs_storage_delete"
  on storage.objects for delete
  using (
    bucket_id = 'appointment-documents'
    and (
      public.is_appointment_participant(((storage.foldername(name))[1])::uuid, auth.uid())
      or public.has_role(auth.uid(), 'admin')
    )
  );

-- 17. Explicit least-privilege table grants (RLS policies still enforce row-level security)
grant select on public.doctor_profiles to anon, authenticated;
grant select on public.doctor_availability to anon, authenticated;
grant insert, update, delete on public.doctor_availability to authenticated;
grant select, insert, update, delete on public.doctor_credentials to authenticated;
grant select, insert on public.doctor_verifications to authenticated;
grant select, update on public.appointments to authenticated;
grant select on public.appointment_participants to authenticated;
grant select on public.appointment_status_history to authenticated;
grant select, insert, delete on public.appointment_documents to authenticated;
grant select, update on public.user_notifications to authenticated;


-- =============================================================================
-- [4/16] 0004_phase5_records_prescriptions_medications.sql
-- =============================================================================

-- Legacy compatibility guard if an older setup_complete.sql created user_notifications
do $$
begin
  if to_regclass('public.user_notifications') is not null then
    alter table public.user_notifications
      add column if not exists event_type text,
      add column if not exists related_appointment_id uuid,
      add column if not exists related_conversation_id uuid,
      add column if not exists related_call_session_id uuid,
      add column if not exists sender_id uuid,
      add column if not exists read_at timestamptz;
  end if;
end $$;

-- CareConnect Phase 5 of 8: Medical Records, Prescriptions, Medication Management, Reminders & Follow-Ups
-- Depends on: 0001_phase2_auth_profiles_rbac.sql, 0002_phase3_hospitals_emergency.sql, 0003_phase4_doctors_appointments.sql
--
-- Security & Architecture notes:
-- - Zero fabricated patient records, lab reports, or prescriptions are seeded.
-- - Reuses public.user_notifications (no duplicate notification table).
-- - Medical document storage bucket 'medical-records' is STRICTLY private (public = false).
-- - Doctor-issued prescriptions are immutable via trigger; edits occur ONLY via authorized
--   amendment/replacement RPC preserving the full history chain (replaces_prescription_id).
-- - Server-side scheduled push notifications require an external cron/Edge Function worker
--   with VAPID keys (see Section 15 comment below); this schema tracks delivery_status honestly
--   and enforces unique dedupe_key constraints so duplicate reminders cannot be created.

-- 1. Helper: check whether a doctor has an authorized clinical relationship with a patient
create or replace function public.doctor_has_patient_relationship(
  p_doctor_id uuid,
  p_patient_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.appointments a
    where a.doctor_id = p_doctor_id
      and a.patient_id = p_patient_id
      and a.status in ('pending', 'confirmed', 'rescheduled', 'completed')
  );
$$;

-- 2. Extend existing public.user_notifications (avoid duplicate notifications table)
alter table public.user_notifications
  drop constraint if exists user_notifications_category_check;

alter table public.user_notifications
  add constraint user_notifications_category_check
  check (category in ('appointment', 'verification', 'system', 'medication', 'prescription', 'follow_up', 'record'));

alter table public.user_notifications
  add column if not exists channel text not null default 'in_app'
    check (channel in ('in_app', 'web_push', 'email')),
  add column if not exists delivery_status text not null default 'pending'
    check (delivery_status in ('pending', 'sent', 'delivered', 'failed', 'suppressed')),
  add column if not exists dedupe_key text,
  add column if not exists scheduled_for timestamptz,
  add column if not exists delivered_at timestamptz,
  add column if not exists retry_count integer not null default 0 check (retry_count >= 0),
  add column if not exists last_error text,
  add column if not exists privacy_preview_redacted boolean not null default true;

create unique index if not exists idx_user_notifications_dedupe
  on public.user_notifications (dedupe_key)
  where dedupe_key is not null;

-- 3. Web Push subscriptions (strictly private per user; VAPID dispatch runs server-side)
create table if not exists public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh_key text,
  auth_key text,
  user_agent text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

drop trigger if exists trg_web_push_subscriptions_updated_at on public.web_push_subscriptions;
create trigger trg_web_push_subscriptions_updated_at
  before update on public.web_push_subscriptions
  for each row execute function public.set_updated_at();

-- 4. Patient medical records
create table if not exists public.patient_records (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in (
    'history',
    'allergy',
    'prescription',
    'lab_report',
    'test_result',
    'document',
    'consultation_summary',
    'previous_visit',
    'follow_up'
  )),
  title text not null check (length(trim(title)) between 1 and 200),
  description text,
  record_date date not null default current_date,
  author_id uuid references auth.users(id) on delete set null,
  author_role text not null default 'patient' check (author_role in ('patient', 'doctor')),
  provider_name text,
  facility_name text,
  linked_appointment_id uuid references public.appointments(id) on delete set null,
  tags text[] not null default '{}',
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_patient_records_patient_date
  on public.patient_records (patient_id, record_date desc, created_at desc);
create index if not exists idx_patient_records_category
  on public.patient_records (patient_id, category);
create index if not exists idx_patient_records_appt
  on public.patient_records (linked_appointment_id);

drop trigger if exists trg_patient_records_updated_at on public.patient_records;
create trigger trg_patient_records_updated_at
  before update on public.patient_records
  for each row execute function public.set_updated_at();

-- 5. Private record files metadata (stored in private 'medical-records' bucket)
create table if not exists public.record_files (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.patient_records(id) on delete cascade,
  patient_id uuid not null references auth.users(id) on delete cascade,
  uploaded_by uuid references auth.users(id) on delete set null,
  file_name text not null,
  storage_path text not null unique,
  mime_type text not null check (mime_type in (
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp'
  )),
  file_size_bytes integer not null check (file_size_bytes > 0 and file_size_bytes <= 15728640),
  created_at timestamptz not null default now()
);

create index if not exists idx_record_files_record
  on public.record_files (record_id);
create index if not exists idx_record_files_patient
  on public.record_files (patient_id);

-- 6. Immutable medical data access & change audit log
create table if not exists public.record_audit_logs (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  entity_type text not null check (entity_type in (
    'patient_record',
    'record_file',
    'prescription',
    'consultation_summary',
    'follow_up_task'
  )),
  entity_id uuid not null,
  action text not null check (action in (
    'created',
    'viewed',
    'downloaded',
    'updated',
    'amended',
    'replaced',
    'archived'
  )),
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists idx_record_audit_logs_patient
  on public.record_audit_logs (patient_id, created_at desc);

-- 7. Doctor-issued prescriptions (immutable history chain via replaces_prescription_id)
create table if not exists public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  patient_id uuid not null references auth.users(id) on delete restrict,
  doctor_id uuid not null references public.doctor_profiles(user_id) on delete restrict,
  appointment_id uuid references public.appointments(id) on delete set null,
  prescription_date date not null default current_date,
  status text not null default 'active'
    check (status in ('active', 'amended', 'replaced', 'expired', 'cancelled')),
  replaces_prescription_id uuid references public.prescriptions(id) on delete restrict,
  amendment_reason text,
  general_notes text,
  valid_until date,
  refill_reminder_enabled boolean not null default false,
  refill_status text not null default 'not_due'
    check (refill_status in ('not_due', 'due_soon', 'requested', 'completed')),
  pharmacy_contact text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_prescriptions_patient
  on public.prescriptions (patient_id, prescription_date desc, created_at desc);
create index if not exists idx_prescriptions_doctor
  on public.prescriptions (doctor_id, created_at desc);
create index if not exists idx_prescriptions_appt
  on public.prescriptions (appointment_id);

drop trigger if exists trg_prescriptions_updated_at on public.prescriptions;
create trigger trg_prescriptions_updated_at
  before update on public.prescriptions
  for each row execute function public.set_updated_at();

create table if not exists public.prescription_items (
  id uuid primary key default gen_random_uuid(),
  prescription_id uuid not null references public.prescriptions(id) on delete cascade,
  medicine_name text not null check (length(trim(medicine_name)) between 1 and 200),
  doctor_instructions text not null check (length(trim(doctor_instructions)) between 1 and 1500),
  frequency_label text not null check (length(trim(frequency_label)) between 1 and 160),
  duration_days integer check (duration_days is null or (duration_days between 1 and 3650)),
  start_date date not null,
  end_date date,
  time_of_day_slots text[] not null default '{"morning"}',
  custom_times text[] not null default '{}',
  refill_notes text,
  created_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);

create index if not exists idx_prescription_items_rx
  on public.prescription_items (prescription_id);

-- Prevent tampering with doctor-issued prescription contents outside authorized RPCs
create or replace function public.protect_prescription_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_setting('app.via_rx_rpc', true) = '1' then
    return new;
  end if;

  if new.patient_id is distinct from old.patient_id
     or new.doctor_id is distinct from old.doctor_id
     or new.appointment_id is distinct from old.appointment_id
     or new.prescription_date is distinct from old.prescription_date
     or new.status is distinct from old.status
     or new.replaces_prescription_id is distinct from old.replaces_prescription_id
     or new.amendment_reason is distinct from old.amendment_reason
     or new.general_notes is distinct from old.general_notes
     or new.valid_until is distinct from old.valid_until
     or new.reference_code is distinct from old.reference_code then
    raise exception 'Prescription clinical fields are immutable and can only be changed through an authorized doctor amendment.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_prescription_fields on public.prescriptions;
create trigger trg_protect_prescription_fields
  before update on public.prescriptions
  for each row execute function public.protect_prescription_fields();

-- 8. Medication reminder preferences (per patient)
create table if not exists public.medication_reminder_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  in_app_enabled boolean not null default true,
  browser_push_enabled boolean not null default false,
  hide_medicine_in_preview boolean not null default true,
  morning_time text not null default '08:00',
  afternoon_time text not null default '13:00',
  evening_time text not null default '20:00',
  quiet_hours_start text,
  quiet_hours_end text,
  snooze_minutes integer not null default 15 check (snooze_minutes between 5 and 180),
  refill_lead_days integer not null default 5 check (refill_lead_days between 1 and 30),
  timezone text not null default 'Asia/Kathmandu',
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_med_reminder_prefs_updated_at on public.medication_reminder_preferences;
create trigger trg_med_reminder_prefs_updated_at
  before update on public.medication_reminder_preferences
  for each row execute function public.set_updated_at();

-- 9. Medication schedules (strictly derived from doctor-issued prescription_items)
create table if not exists public.medication_schedules (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  prescription_id uuid not null references public.prescriptions(id) on delete cascade,
  prescription_item_id uuid not null references public.prescription_items(id) on delete cascade,
  time_period text not null check (time_period in ('morning', 'afternoon', 'evening', 'custom')),
  scheduled_time text not null,
  start_date date not null,
  end_date date,
  timezone text not null default 'Asia/Kathmandu',
  is_active boolean not null default true,
  dedupe_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_med_schedules_patient
  on public.medication_schedules (patient_id, is_active);

drop trigger if exists trg_med_schedules_updated_at on public.medication_schedules;
create trigger trg_med_schedules_updated_at
  before update on public.medication_schedules
  for each row execute function public.set_updated_at();

-- 10. Medication reminder events (taken / skipped / snoozed / due / upcoming / expired)
create table if not exists public.medication_events (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  schedule_id uuid references public.medication_schedules(id) on delete set null,
  prescription_item_id uuid not null references public.prescription_items(id) on delete cascade,
  scheduled_for timestamptz not null,
  status text not null default 'upcoming'
    check (status in ('upcoming', 'due', 'taken', 'skipped', 'snoozed', 'expired')),
  snoozed_until timestamptz,
  acted_at timestamptz,
  delivery_status text not null default 'pending'
    check (delivery_status in ('pending', 'sent', 'delivered', 'failed', 'suppressed')),
  patient_note text,
  dedupe_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_med_events_patient_scheduled
  on public.medication_events (patient_id, scheduled_for desc);

drop trigger if exists trg_med_events_updated_at on public.medication_events;
create trigger trg_med_events_updated_at
  before update on public.medication_events
  for each row execute function public.set_updated_at();

-- 11. Consultation summaries & clearly separated consultation notes
create table if not exists public.consultation_summaries (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments(id) on delete cascade,
  patient_id uuid not null references auth.users(id) on delete restrict,
  doctor_id uuid not null references public.doctor_profiles(user_id) on delete restrict,
  consultation_date date not null default current_date,
  summary_text text not null check (length(trim(summary_text)) between 1 and 4000),
  recommendations text,
  attached_record_ids uuid[] not null default '{}',
  follow_up_recommended boolean not null default false,
  follow_up_date date,
  follow_up_instructions text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_consultation_summaries_patient
  on public.consultation_summaries (patient_id, consultation_date desc);

drop trigger if exists trg_consultation_summaries_updated_at on public.consultation_summaries;
create trigger trg_consultation_summaries_updated_at
  before update on public.consultation_summaries
  for each row execute function public.set_updated_at();

create table if not exists public.consultation_notes (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  patient_id uuid not null references auth.users(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete restrict,
  author_role text not null check (author_role in ('doctor', 'patient')),
  note_text text not null check (length(trim(note_text)) between 1 and 3000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_consultation_notes_appt
  on public.consultation_notes (appointment_id, created_at asc);

drop trigger if exists trg_consultation_notes_updated_at on public.consultation_notes;
create trigger trg_consultation_notes_updated_at
  before update on public.consultation_notes
  for each row execute function public.set_updated_at();

-- 12. Follow-up tasks linked to consultations
create table if not exists public.follow_up_tasks (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  doctor_id uuid not null references public.doctor_profiles(user_id) on delete restrict,
  source_appointment_id uuid references public.appointments(id) on delete set null,
  summary_id uuid references public.consultation_summaries(id) on delete set null,
  booked_appointment_id uuid references public.appointments(id) on delete set null,
  suggested_date date,
  instructions text,
  status text not null default 'pending'
    check (status in ('pending', 'scheduled', 'completed', 'dismissed')),
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_follow_up_tasks_patient
  on public.follow_up_tasks (patient_id, status, suggested_date asc);

drop trigger if exists trg_follow_up_tasks_updated_at on public.follow_up_tasks;
create trigger trg_follow_up_tasks_updated_at
  before update on public.follow_up_tasks
  for each row execute function public.set_updated_at();

-- 13. Transaction-safe SECURITY DEFINER RPCs
create or replace function public.issue_prescription(
  p_patient_id uuid,
  p_appointment_id uuid default null,
  p_general_notes text default null,
  p_valid_until date default null,
  p_refill_reminder_enabled boolean default false,
  p_pharmacy_contact text default null,
  p_replaces_prescription_id uuid default null,
  p_amendment_reason text default null,
  p_items jsonb default '[]'::jsonb
)
returns public.prescriptions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_is_admin boolean := public.has_role(v_caller, 'admin');
  v_doc public.doctor_profiles%rowtype;
  v_rx public.prescriptions%rowtype;
  v_item jsonb;
  v_item_row public.prescription_items%rowtype;
  v_ref text;
  v_slot text;
  v_custom text;
  v_prefs public.medication_reminder_preferences%rowtype;
  v_med_notif_enabled boolean := true;
  v_time_str text;
begin
  if v_caller is null then
    raise exception 'Authentication required to issue a prescription.';
  end if;

  if not v_is_admin then
    if not public.has_role(v_caller, 'doctor') then
      raise exception 'Only authorized verified doctors can issue prescriptions.';
    end if;
    select * into v_doc from public.doctor_profiles where user_id = v_caller;
    if v_doc.verification_status <> 'verified' then
      raise exception 'Your doctor account must be verified by an administrator before issuing prescriptions.';
    end if;
    if not public.doctor_has_patient_relationship(v_caller, p_patient_id) then
      raise exception 'No authorized appointment relationship exists with this patient.';
    end if;
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one prescription medicine item is required.';
  end if;

  perform set_config('app.via_rx_rpc', '1', true);

  if p_replaces_prescription_id is not null then
    update public.prescriptions
       set status = case when coalesce(trim(p_amendment_reason), '') <> '' then 'amended' else 'replaced' end
     where id = p_replaces_prescription_id
       and patient_id = p_patient_id
       and (doctor_id = v_caller or v_is_admin);
    update public.medication_schedules
       set is_active = false
     where prescription_id = p_replaces_prescription_id;
  end if;

  v_ref := 'RX-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.prescriptions (
    reference_code,
    patient_id,
    doctor_id,
    appointment_id,
    prescription_date,
    status,
    replaces_prescription_id,
    amendment_reason,
    general_notes,
    valid_until,
    refill_reminder_enabled,
    pharmacy_contact
  ) values (
    v_ref,
    p_patient_id,
    v_caller,
    p_appointment_id,
    current_date,
    'active',
    p_replaces_prescription_id,
    nullif(trim(coalesce(p_amendment_reason, '')), ''),
    nullif(trim(coalesce(p_general_notes, '')), ''),
    p_valid_until,
    coalesce(p_refill_reminder_enabled, false),
    nullif(trim(coalesce(p_pharmacy_contact, '')), '')
  )
  returning * into v_rx;

  select * into v_prefs from public.medication_reminder_preferences where user_id = p_patient_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.prescription_items (
      prescription_id,
      medicine_name,
      doctor_instructions,
      frequency_label,
      duration_days,
      start_date,
      end_date,
      time_of_day_slots,
      custom_times,
      refill_notes
    ) values (
      v_rx.id,
      trim(v_item->>'medicine_name'),
      trim(v_item->>'doctor_instructions'),
      trim(v_item->>'frequency_label'),
      nullif(v_item->>'duration_days', '')::integer,
      coalesce((v_item->>'start_date')::date, current_date),
      nullif(v_item->>'end_date', '')::date,
      coalesce(
        array(select jsonb_array_elements_text(coalesce(v_item->'time_of_day_slots', '[]'::jsonb))),
        '{}'::text[]
      ),
      coalesce(
        array(select jsonb_array_elements_text(coalesce(v_item->'custom_times', '[]'::jsonb))),
        '{}'::text[]
      ),
      nullif(trim(coalesce(v_item->>'refill_notes', '')), '')
    )
    returning * into v_item_row;

    -- Auto-generate structured schedules strictly from doctor-provided periods & times
    foreach v_slot in array v_item_row.time_of_day_slots loop
      if v_slot in ('morning', 'afternoon', 'evening') then
        v_time_str := case v_slot
          when 'morning' then coalesce(v_prefs.morning_time, '08:00')
          when 'afternoon' then coalesce(v_prefs.afternoon_time, '13:00')
          else coalesce(v_prefs.evening_time, '20:00')
        end;
        insert into public.medication_schedules (
          patient_id, prescription_id, prescription_item_id,
          time_period, scheduled_time, start_date, end_date,
          timezone, is_active, dedupe_key
        ) values (
          p_patient_id, v_rx.id, v_item_row.id,
          v_slot, v_time_str, v_item_row.start_date, v_item_row.end_date,
          coalesce(v_prefs.timezone, 'Asia/Kathmandu'), true,
          v_item_row.id::text || ':' || v_slot || ':' || v_time_str
        )
        on conflict (dedupe_key) do nothing;
      end if;
    end loop;

    foreach v_custom in array v_item_row.custom_times loop
      if v_custom ~ '^\d{2}:\d{2}$' then
        insert into public.medication_schedules (
          patient_id, prescription_id, prescription_item_id,
          time_period, scheduled_time, start_date, end_date,
          timezone, is_active, dedupe_key
        ) values (
          p_patient_id, v_rx.id, v_item_row.id,
          'custom', v_custom, v_item_row.start_date, v_item_row.end_date,
          coalesce(v_prefs.timezone, 'Asia/Kathmandu'), true,
          v_item_row.id::text || ':custom:' || v_custom
        )
        on conflict (dedupe_key) do nothing;
      end if;
    end loop;
  end loop;

  -- Add audit log entry
  insert into public.record_audit_logs (patient_id, actor_id, entity_type, entity_id, action, detail)
  values (
    p_patient_id,
    v_caller,
    'prescription',
    v_rx.id,
    case when p_replaces_prescription_id is not null then 'amended' else 'created' end,
    case when p_replaces_prescription_id is not null then 'Replaced/amended previous prescription.' else 'Issued new prescription.' end
  );

  -- Create privacy-redacted patient notification respecting preference
  select coalesce(medication_reminders, true) into v_med_notif_enabled
  from public.user_notification_preferences
  where user_id = p_patient_id;

  if coalesce(v_med_notif_enabled, true) then
    insert into public.user_notifications (
      user_id, category, event_type, title, body, related_appointment_id,
      channel, delivery_status, dedupe_key, privacy_preview_redacted
    ) values (
      p_patient_id,
      'prescription',
      case when p_replaces_prescription_id is not null then 'prescription_amended' else 'prescription_issued' end,
      case when p_replaces_prescription_id is not null then 'Updated prescription available' else 'New prescription available' end,
      'Your doctor has added an authorized prescription in CareConnect. Open your account to review details privately.',
      p_appointment_id,
      'in_app',
      'delivered',
      'rx:' || v_rx.id::text,
      true
    )
    on conflict (dedupe_key) do nothing;
  end if;

  return v_rx;
end;
$$;

grant execute on function public.issue_prescription(uuid, uuid, text, date, boolean, text, uuid, text, jsonb) to authenticated;

create or replace function public.log_record_access(
  p_patient_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_action text,
  p_detail text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
begin
  if v_caller is null then
    raise exception 'Authentication required.';
  end if;
  if v_caller <> p_patient_id
     and not public.doctor_has_patient_relationship(v_caller, p_patient_id)
     and not public.has_role(v_caller, 'admin') then
    raise exception 'Unauthorized access.';
  end if;
  insert into public.record_audit_logs (patient_id, actor_id, entity_type, entity_id, action, detail)
  values (p_patient_id, v_caller, p_entity_type, p_entity_id, p_action, p_detail);
end;
$$;

grant execute on function public.log_record_access(uuid, text, uuid, text, text) to authenticated;

-- 14. Row Level Security on all Phase 5 tables
alter table public.web_push_subscriptions enable row level security;
alter table public.patient_records enable row level security;
alter table public.record_files enable row level security;
alter table public.record_audit_logs enable row level security;
alter table public.prescriptions enable row level security;
alter table public.prescription_items enable row level security;
alter table public.medication_reminder_preferences enable row level security;
alter table public.medication_schedules enable row level security;
alter table public.medication_events enable row level security;
alter table public.consultation_summaries enable row level security;
alter table public.consultation_notes enable row level security;
alter table public.follow_up_tasks enable row level security;

drop policy if exists "push_subs_manage_own" on public.web_push_subscriptions;
create policy "push_subs_manage_own"
  on public.web_push_subscriptions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "patient_records_select_authorized" on public.patient_records;
create policy "patient_records_select_authorized"
  on public.patient_records for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "patient_records_insert_authorized" on public.patient_records;
create policy "patient_records_insert_authorized"
  on public.patient_records for insert
  with check (
    (auth.uid() = patient_id and author_role = 'patient')
    or (public.doctor_has_patient_relationship(auth.uid(), patient_id) and author_role = 'doctor')
  );

drop policy if exists "patient_records_update_owner_or_author" on public.patient_records;
create policy "patient_records_update_owner_or_author"
  on public.patient_records for update
  using (
    (auth.uid() = patient_id and author_role = 'patient')
    or auth.uid() = author_id
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "record_files_select_authorized" on public.record_files;
create policy "record_files_select_authorized"
  on public.record_files for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "record_files_insert_authorized" on public.record_files;
create policy "record_files_insert_authorized"
  on public.record_files for insert
  with check (
    auth.uid() = uploaded_by
    and (
      auth.uid() = patient_id
      or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    )
  );

drop policy if exists "record_audit_logs_select_authorized" on public.record_audit_logs;
create policy "record_audit_logs_select_authorized"
  on public.record_audit_logs for select
  using (auth.uid() = patient_id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "prescriptions_select_authorized" on public.prescriptions;
create policy "prescriptions_select_authorized"
  on public.prescriptions for select
  using (
    auth.uid() = patient_id
    or auth.uid() = doctor_id
    or public.has_role(auth.uid(), 'admin')
  );

-- Patient may only update refill_status / refill_reminder_enabled / pharmacy_contact; trigger guards all clinical fields
drop policy if exists "prescriptions_update_patient_refill_prefs" on public.prescriptions;
create policy "prescriptions_update_patient_refill_prefs"
  on public.prescriptions for update
  using (auth.uid() = patient_id)
  with check (auth.uid() = patient_id);

drop policy if exists "prescription_items_select_authorized" on public.prescription_items;
create policy "prescription_items_select_authorized"
  on public.prescription_items for select
  using (
    exists (
      select 1 from public.prescriptions p
      where p.id = prescription_id
        and (p.patient_id = auth.uid() or p.doctor_id = auth.uid() or public.has_role(auth.uid(), 'admin'))
    )
  );

drop policy if exists "med_reminder_prefs_manage_own" on public.medication_reminder_preferences;
create policy "med_reminder_prefs_manage_own"
  on public.medication_reminder_preferences for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "med_schedules_select_authorized" on public.medication_schedules;
create policy "med_schedules_select_authorized"
  on public.medication_schedules for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "med_schedules_update_own_active" on public.medication_schedules;
create policy "med_schedules_update_own_active"
  on public.medication_schedules for update
  using (auth.uid() = patient_id)
  with check (auth.uid() = patient_id);

drop policy if exists "med_events_manage_own" on public.medication_events;
create policy "med_events_manage_own"
  on public.medication_events for all
  using (auth.uid() = patient_id)
  with check (auth.uid() = patient_id);

drop policy if exists "consultation_summaries_select_authorized" on public.consultation_summaries;
create policy "consultation_summaries_select_authorized"
  on public.consultation_summaries for select
  using (
    auth.uid() = patient_id
    or auth.uid() = doctor_id
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "consultation_summaries_write_doctor" on public.consultation_summaries;
create policy "consultation_summaries_write_doctor"
  on public.consultation_summaries for all
  using (auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'))
  with check (auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "consultation_notes_select_authorized" on public.consultation_notes;
create policy "consultation_notes_select_authorized"
  on public.consultation_notes for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "consultation_notes_insert_authorized" on public.consultation_notes;
create policy "consultation_notes_insert_authorized"
  on public.consultation_notes for insert
  with check (
    auth.uid() = author_id
    and (
      (auth.uid() = patient_id and author_role = 'patient')
      or (public.doctor_has_patient_relationship(auth.uid(), patient_id) and author_role = 'doctor')
    )
  );

drop policy if exists "follow_up_tasks_select_authorized" on public.follow_up_tasks;
create policy "follow_up_tasks_select_authorized"
  on public.follow_up_tasks for select
  using (
    auth.uid() = patient_id
    or auth.uid() = doctor_id
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "follow_up_tasks_write_doctor" on public.follow_up_tasks;
create policy "follow_up_tasks_write_doctor"
  on public.follow_up_tasks for insert
  with check (auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "follow_up_tasks_update_participant" on public.follow_up_tasks;
create policy "follow_up_tasks_update_participant"
  on public.follow_up_tasks for update
  using (auth.uid() = patient_id or auth.uid() = doctor_id or public.has_role(auth.uid(), 'admin'));

-- 15. Private Medical Records Storage Bucket (strictly public = false, 15 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'medical-records',
  'medical-records',
  false,
  15728640,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "medical_records_storage_select" on storage.objects;
create policy "medical_records_storage_select"
  on storage.objects for select
  using (
    bucket_id = 'medical-records'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.doctor_has_patient_relationship(auth.uid(), ((storage.foldername(name))[1])::uuid)
      or public.has_role(auth.uid(), 'admin')
    )
  );

drop policy if exists "medical_records_storage_insert" on storage.objects;
create policy "medical_records_storage_insert"
  on storage.objects for insert
  with check (
    bucket_id = 'medical-records'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.doctor_has_patient_relationship(auth.uid(), ((storage.foldername(name))[1])::uuid)
    )
  );

drop policy if exists "medical_records_storage_delete" on storage.objects;
create policy "medical_records_storage_delete"
  on storage.objects for delete
  using (
    bucket_id = 'medical-records'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.has_role(auth.uid(), 'admin')
    )
  );

-- 16. Least-privilege table grants (no anon grants on ANY private medical data!)
grant select, insert, update, delete on public.web_push_subscriptions to authenticated;
grant select, insert, update on public.patient_records to authenticated;
grant select, insert on public.record_files to authenticated;
grant select on public.record_audit_logs to authenticated;
grant select, update on public.prescriptions to authenticated;
grant select on public.prescription_items to authenticated;
grant select, insert, update on public.medication_reminder_preferences to authenticated;
grant select, update on public.medication_schedules to authenticated;
grant select, insert, update on public.medication_events to authenticated;
grant select, insert, update on public.consultation_summaries to authenticated;
grant select, insert on public.consultation_notes to authenticated;
grant select, insert, update on public.follow_up_tasks to authenticated;

-- Note for server-side scheduled push delivery (when deployed with VAPID secrets):
-- Configure a Supabase Edge Function + pg_cron job polling public.user_notifications
-- where delivery_status = 'pending' and scheduled_for <= now(), sending redacted web-push
-- payloads to public.web_push_subscriptions, incrementing retry_count on transient failure,
-- and setting delivery_status = 'sent' / 'delivered' ONLY upon confirmed transport response.


-- =============================================================================
-- [5/16] 0005_phase6_maternal_newborn_care.sql
-- =============================================================================

-- CareConnect Phase 6 of 8: Pregnancy, Maternal & Newborn Care + Scoped Caregiver Access
-- Depends on: 0001_phase2_auth_profiles_rbac.sql .. 0004_phase5_records_prescriptions_medications.sql
--
-- Security & Privacy notes:
-- - Zero fabricated pregnancy, maternal, or newborn records are seeded.
-- - Reuses existing private storage bucket 'medical-records' (public = false). Zero public URLs.
-- - Zero 'anon' grants on any maternal, newborn, or caregiver table.
-- - Caregiver access is strictly opt-in, permission-scoped, consent-gated, and revocable at any time.
-- - Deactivating a pregnancy profile preserves medical history via soft deactivation (never auto-deletes).

-- 1. Extend record_audit_logs entity_type check constraint for Phase 6 entities
alter table public.record_audit_logs
  drop constraint if exists record_audit_logs_entity_type_check;

alter table public.record_audit_logs
  add constraint record_audit_logs_entity_type_check
  check (entity_type in (
    'patient_record',
    'record_file',
    'prescription',
    'consultation_summary',
    'follow_up_task',
    'pregnancy_record',
    'newborn_record',
    'caregiver_permission'
  ));

-- 2. Caregiver invitations & scoped permissions (created before RLS helper)
create table if not exists public.caregiver_invitations (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  invited_email text not null,
  caregiver_label text not null check (length(trim(caregiver_label)) between 1 and 120),
  relationship text not null check (length(trim(relationship)) between 1 and 80),
  allowed_scopes text[] not null default '{}',
  selected_document_ids uuid[] not null default '{}',
  guardian_consent_confirmed boolean not null default false,
  token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_caregiver_invitations_patient
  on public.caregiver_invitations (patient_id, status);

drop trigger if exists trg_caregiver_invitations_updated_at on public.caregiver_invitations;
create trigger trg_caregiver_invitations_updated_at
  before update on public.caregiver_invitations
  for each row execute function public.set_updated_at();

create table if not exists public.caregiver_permissions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  caregiver_user_id uuid references auth.users(id) on delete cascade,
  invitation_id uuid references public.caregiver_invitations(id) on delete set null,
  caregiver_label text not null check (length(trim(caregiver_label)) between 1 and 120),
  relationship text not null check (length(trim(relationship)) between 1 and 80),
  allowed_scopes text[] not null default '{}',
  selected_document_ids uuid[] not null default '{}',
  guardian_consent_confirmed boolean not null default false,
  is_active boolean not null default true,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_caregiver_permissions_patient
  on public.caregiver_permissions (patient_id, is_active);
create index if not exists idx_caregiver_permissions_caregiver
  on public.caregiver_permissions (caregiver_user_id, is_active);

drop trigger if exists trg_caregiver_permissions_updated_at on public.caregiver_permissions;
create trigger trg_caregiver_permissions_updated_at
  before update on public.caregiver_permissions
  for each row execute function public.set_updated_at();

-- Helper: check whether an actor holds an active, explicitly granted caregiver scope for a patient
create or replace function public.has_caregiver_scope(
  p_patient_id uuid,
  p_actor_id uuid,
  p_scope text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.caregiver_permissions cp
    where cp.patient_id = p_patient_id
      and cp.caregiver_user_id = p_actor_id
      and cp.is_active = true
      and cp.revoked_at is null
      and cp.guardian_consent_confirmed = true
      and p_scope = any(cp.allowed_scopes)
  );
$$;

-- 3. Optional pregnancy profile (soft deactivation preserves clinical history)
create table if not exists public.pregnancy_records (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'active'
    check (status in ('active', 'postnatal', 'completed', 'deactivated')),
  pregnancy_start_date date,
  estimated_due_date date,
  clinician_confirmed_due_date date,
  relevant_history text,
  allergies text,
  provider_name text,
  facility_name text,
  emergency_contact_name text,
  emergency_contact_phone text,
  deactivated_at timestamptz,
  deactivation_reason text,
  retention_note text not null default 'Deactivating hides active tracking while retaining linked medical records for safety and history.',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pregnancy_records_patient
  on public.pregnancy_records (patient_id, status, created_at desc);

drop trigger if exists trg_pregnancy_records_updated_at on public.pregnancy_records;
create trigger trg_pregnancy_records_updated_at
  before update on public.pregnancy_records
  for each row execute function public.set_updated_at();

-- 4. Antenatal & Postnatal visits (distinct author_role: patient vs doctor)
create table if not exists public.maternal_visits (
  id uuid primary key default gen_random_uuid(),
  pregnancy_id uuid not null references public.pregnancy_records(id) on delete cascade,
  patient_id uuid not null references auth.users(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  visit_phase text not null check (visit_phase in ('antenatal', 'postnatal')),
  visit_date date not null default current_date,
  provider_name text,
  facility_name text,
  author_id uuid references auth.users(id) on delete set null,
  author_role text not null default 'patient' check (author_role in ('patient', 'doctor')),
  notes text,
  clinician_instructions text,
  follow_up_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_maternal_visits_pregnancy
  on public.maternal_visits (pregnancy_id, visit_date desc);

drop trigger if exists trg_maternal_visits_updated_at on public.maternal_visits;
create trigger trg_maternal_visits_updated_at
  before update on public.maternal_visits
  for each row execute function public.set_updated_at();

-- 5. Maternal measurements (recorded factual values only — zero automatic risk scoring)
create table if not exists public.maternal_measurements (
  id uuid primary key default gen_random_uuid(),
  pregnancy_id uuid not null references public.pregnancy_records(id) on delete cascade,
  visit_id uuid references public.maternal_visits(id) on delete set null,
  patient_id uuid not null references auth.users(id) on delete cascade,
  measurement_type text not null check (length(trim(measurement_type)) between 1 and 80),
  measurement_value text not null check (length(trim(measurement_value)) between 1 and 80),
  unit text,
  recorded_on date not null default current_date,
  author_id uuid references auth.users(id) on delete set null,
  author_role text not null default 'patient' check (author_role in ('patient', 'doctor')),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_maternal_measurements_pregnancy
  on public.maternal_measurements (pregnancy_id, recorded_on desc);

-- 6. Newborn profiles & visits (strictly linked to authorized parent/guardian account)
create table if not exists public.newborn_records (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  pregnancy_id uuid references public.pregnancy_records(id) on delete set null,
  display_name text not null check (length(trim(display_name)) between 1 and 120),
  birth_date date not null,
  birth_notes text,
  provider_name text,
  facility_name text,
  guardian_consent_confirmed boolean not null default true,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_newborn_records_patient
  on public.newborn_records (patient_id, birth_date desc);

drop trigger if exists trg_newborn_records_updated_at on public.newborn_records;
create trigger trg_newborn_records_updated_at
  before update on public.newborn_records
  for each row execute function public.set_updated_at();

create table if not exists public.newborn_visits (
  id uuid primary key default gen_random_uuid(),
  newborn_id uuid not null references public.newborn_records(id) on delete cascade,
  patient_id uuid not null references auth.users(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  visit_date date not null default current_date,
  visit_type text not null check (visit_type in ('checkup', 'vaccination_log', 'growth_note', 'follow_up')),
  provider_name text,
  author_id uuid references auth.users(id) on delete set null,
  author_role text not null default 'patient' check (author_role in ('patient', 'doctor')),
  summary text,
  clinician_measurements text,
  clinician_instructions text,
  next_due_date date,
  reference_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_newborn_visits_newborn
  on public.newborn_visits (newborn_id, visit_date desc);

drop trigger if exists trg_newborn_visits_updated_at on public.newborn_visits;
create trigger trg_newborn_visits_updated_at
  before update on public.newborn_visits
  for each row execute function public.set_updated_at();

-- 7. Maternal & newborn private documents (uses private 'medical-records' bucket)
create table if not exists public.maternal_documents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  pregnancy_id uuid references public.pregnancy_records(id) on delete set null,
  newborn_id uuid references public.newborn_records(id) on delete set null,
  doc_category text not null check (doc_category in (
    'lab_report',
    'ultrasound',
    'antenatal_record',
    'postnatal_record',
    'newborn_record',
    'other'
  )),
  title text not null check (length(trim(title)) between 1 and 180),
  document_date date not null default current_date,
  uploaded_by uuid references auth.users(id) on delete set null,
  author_role text not null default 'patient' check (author_role in ('patient', 'doctor')),
  file_name text not null,
  storage_path text not null unique,
  mime_type text not null check (mime_type in (
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp'
  )),
  file_size_bytes integer not null check (file_size_bytes > 0 and file_size_bytes <= 15728640),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_maternal_documents_patient
  on public.maternal_documents (patient_id, document_date desc);
create index if not exists idx_maternal_documents_pregnancy
  on public.maternal_documents (pregnancy_id);
create index if not exists idx_maternal_documents_newborn
  on public.maternal_documents (newborn_id);

-- 8. Row Level Security on all Phase 6 tables
alter table public.caregiver_invitations enable row level security;
alter table public.caregiver_permissions enable row level security;
alter table public.pregnancy_records enable row level security;
alter table public.maternal_visits enable row level security;
alter table public.maternal_measurements enable row level security;
alter table public.newborn_records enable row level security;
alter table public.newborn_visits enable row level security;
alter table public.maternal_documents enable row level security;

drop policy if exists "caregiver_invitations_owner_only" on public.caregiver_invitations;
create policy "caregiver_invitations_owner_only"
  on public.caregiver_invitations for all
  using (auth.uid() = patient_id or public.has_role(auth.uid(), 'admin'))
  with check (auth.uid() = patient_id);

drop policy if exists "caregiver_permissions_select_owner_or_caregiver" on public.caregiver_permissions;
create policy "caregiver_permissions_select_owner_or_caregiver"
  on public.caregiver_permissions for select
  using (
    auth.uid() = patient_id
    or auth.uid() = caregiver_user_id
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "caregiver_permissions_manage_owner" on public.caregiver_permissions;
create policy "caregiver_permissions_manage_owner"
  on public.caregiver_permissions for all
  using (auth.uid() = patient_id)
  with check (auth.uid() = patient_id);

drop policy if exists "pregnancy_records_select_scoped" on public.pregnancy_records;
create policy "pregnancy_records_select_scoped"
  on public.pregnancy_records for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_caregiver_scope(patient_id, auth.uid(), 'view_pregnancy_overview')
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "pregnancy_records_write_owner" on public.pregnancy_records;
create policy "pregnancy_records_write_owner"
  on public.pregnancy_records for insert
  with check (auth.uid() = patient_id);

drop policy if exists "pregnancy_records_update_owner" on public.pregnancy_records;
create policy "pregnancy_records_update_owner"
  on public.pregnancy_records for update
  using (auth.uid() = patient_id or public.has_role(auth.uid(), 'admin'))
  with check (auth.uid() = patient_id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "maternal_visits_select_scoped" on public.maternal_visits;
create policy "maternal_visits_select_scoped"
  on public.maternal_visits for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_caregiver_scope(patient_id, auth.uid(), 'view_timeline')
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "maternal_visits_insert_authorized" on public.maternal_visits;
create policy "maternal_visits_insert_authorized"
  on public.maternal_visits for insert
  with check (
    (auth.uid() = patient_id and author_role = 'patient')
    or (public.doctor_has_patient_relationship(auth.uid(), patient_id) and author_role = 'doctor')
  );

drop policy if exists "maternal_measurements_select_scoped" on public.maternal_measurements;
create policy "maternal_measurements_select_scoped"
  on public.maternal_measurements for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_caregiver_scope(patient_id, auth.uid(), 'view_timeline')
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "maternal_measurements_insert_authorized" on public.maternal_measurements;
create policy "maternal_measurements_insert_authorized"
  on public.maternal_measurements for insert
  with check (
    (auth.uid() = patient_id and author_role = 'patient')
    or (public.doctor_has_patient_relationship(auth.uid(), patient_id) and author_role = 'doctor')
  );

drop policy if exists "newborn_records_select_scoped" on public.newborn_records;
create policy "newborn_records_select_scoped"
  on public.newborn_records for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_caregiver_scope(patient_id, auth.uid(), 'view_newborn')
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "newborn_records_write_owner" on public.newborn_records;
create policy "newborn_records_write_owner"
  on public.newborn_records for insert
  with check (auth.uid() = patient_id and guardian_consent_confirmed = true);

drop policy if exists "newborn_records_update_owner" on public.newborn_records;
create policy "newborn_records_update_owner"
  on public.newborn_records for update
  using (auth.uid() = patient_id)
  with check (auth.uid() = patient_id);

drop policy if exists "newborn_visits_select_scoped" on public.newborn_visits;
create policy "newborn_visits_select_scoped"
  on public.newborn_visits for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_caregiver_scope(patient_id, auth.uid(), 'view_newborn')
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "newborn_visits_insert_authorized" on public.newborn_visits;
create policy "newborn_visits_insert_authorized"
  on public.newborn_visits for insert
  with check (
    (auth.uid() = patient_id and author_role = 'patient')
    or (public.doctor_has_patient_relationship(auth.uid(), patient_id) and author_role = 'doctor')
  );

drop policy if exists "maternal_documents_select_scoped" on public.maternal_documents;
create policy "maternal_documents_select_scoped"
  on public.maternal_documents for select
  using (
    auth.uid() = patient_id
    or public.doctor_has_patient_relationship(auth.uid(), patient_id)
    or public.has_role(auth.uid(), 'admin')
    or exists (
      select 1 from public.caregiver_permissions cp
      where cp.patient_id = maternal_documents.patient_id
        and cp.caregiver_user_id = auth.uid()
        and cp.is_active = true
        and cp.revoked_at is null
        and cp.guardian_consent_confirmed = true
        and 'view_selected_documents' = any(cp.allowed_scopes)
        and maternal_documents.id = any(cp.selected_document_ids)
    )
  );

drop policy if exists "maternal_documents_insert_authorized" on public.maternal_documents;
create policy "maternal_documents_insert_authorized"
  on public.maternal_documents for insert
  with check (
    auth.uid() = uploaded_by
    and (
      (auth.uid() = patient_id and author_role = 'patient')
      or (public.doctor_has_patient_relationship(auth.uid(), patient_id) and author_role = 'doctor')
    )
  );

-- 9. Explicitly revoke anon access & grant least-privilege authenticated access
grant select, insert, update on public.caregiver_invitations to authenticated;
grant select, insert, update on public.caregiver_permissions to authenticated;
grant select, insert, update on public.pregnancy_records to authenticated;
grant select, insert on public.maternal_visits to authenticated;
grant select, insert on public.maternal_measurements to authenticated;
grant select, insert, update on public.newborn_records to authenticated;
grant select, insert on public.newborn_visits to authenticated;
grant select, insert on public.maternal_documents to authenticated;


-- =============================================================================
-- [6/16] 0006_phase7_realtime_chat_webrtc.sql
-- =============================================================================

-- Legacy compatibility guard if an older setup_complete.sql created conversations without patient_id/doctor_id
do $$
begin
  if to_regclass('public.conversations') is not null then
    alter table public.conversations
      add column if not exists patient_id uuid references auth.users(id) on delete cascade,
      add column if not exists doctor_id uuid references auth.users(id) on delete cascade,
      add column if not exists status text default 'active',
      add column if not exists last_message_at timestamptz,
      add column if not exists last_message_preview text;
  end if;
end $$;

-- CareConnect Phase 7 of 8: Realtime Chat, Voice Messages, Audio & Video Calling (WebRTC)
-- Depends on: 0001_phase2_auth_profiles_rbac.sql .. 0005_phase6_maternal_newborn_care.sql
--
-- Security & Privacy notes:
-- - Zero fabricated conversations, messages, or call sessions are seeded.
-- - Reuses existing public.user_notifications (no duplicate notification table).
-- - Extends existing public.appointments with communication metadata.
-- - All tables enforce strict RLS with ZERO 'anon' grants.
-- - Private storage bucket 'chat-media' (public = false, 15 MB) restricts access strictly
--   to conversation members via path prefix '<conversation_id>/...'.
-- - Call audio/video is NOT recorded by default (check constraint enforces recording_enabled = false).
-- - Signaling table 'call_signals' is readable/writable ONLY by verified call participants.

-- 1. Extend existing user_notifications categories for chat messages & calls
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
    'call'
  ));

-- 2. Extend existing appointments table with communication metadata
alter table public.appointments
  add column if not exists call_enabled boolean not null default true,
  add column if not exists last_call_session_id uuid,
  add column if not exists consultation_started_at timestamptz,
  add column if not exists consultation_ended_at timestamptz;

-- 3. Conversations & Membership
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  conversation_type text not null default 'direct_patient_doctor'
    check (conversation_type in ('direct_patient_doctor', 'appointment')),
  patient_id uuid not null references auth.users(id) on delete cascade,
  doctor_id uuid not null references auth.users(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  last_message_at timestamptz,
  last_message_preview text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (patient_id <> doctor_id)
);

create unique index if not exists idx_conversations_direct_pair
  on public.conversations (patient_id, doctor_id)
  where appointment_id is null;

create unique index if not exists idx_conversations_appointment
  on public.conversations (appointment_id)
  where appointment_id is not null;

create index if not exists idx_conversations_patient
  on public.conversations (patient_id, last_message_at desc nulls last);
create index if not exists idx_conversations_doctor
  on public.conversations (doctor_id, last_message_at desc nulls last);

drop trigger if exists trg_conversations_updated_at on public.conversations;
create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create table if not exists public.conversation_members (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_role text not null check (member_role in ('patient', 'doctor')),
  last_read_at timestamptz,
  last_delivered_at timestamptz,
  muted boolean not null default false,
  joined_at timestamptz not null default now(),
  unique (conversation_id, user_id)
);

create index if not exists idx_conversation_members_user
  on public.conversation_members (user_id, conversation_id);

-- 4. Messages (text, voice notes, authorized private documents, call event summaries)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  message_type text not null default 'text'
    check (message_type in ('text', 'voice', 'document', 'call_event')),
  body text check (body is null or length(body) <= 4000),
  attachment_path text,
  attachment_name text check (attachment_name is null or length(attachment_name) <= 200),
  attachment_mime text check (attachment_mime is null or attachment_mime in (
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/mpeg',
    'audio/wav'
  )),
  attachment_size_bytes integer check (
    attachment_size_bytes is null
    or (attachment_size_bytes > 0 and attachment_size_bytes <= 15728640)
  ),
  voice_duration_seconds integer check (
    voice_duration_seconds is null
    or (voice_duration_seconds >= 0 and voice_duration_seconds <= 300)
  ),
  delivery_status text not null default 'sent'
    check (delivery_status in ('sent', 'delivered', 'read')),
  read_at timestamptz,
  client_temp_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_created
  on public.messages (conversation_id, created_at desc);

create unique index if not exists idx_messages_idempotency
  on public.messages (conversation_id, sender_id, client_temp_id)
  where client_temp_id is not null;

-- 5. Call Sessions, Participants & Protected WebRTC Signaling
create table if not exists public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  appointment_id uuid references public.appointments(id) on delete set null,
  initiated_by uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  call_type text not null check (call_type in ('audio', 'video')),
  status text not null default 'ringing'
    check (status in ('ringing', 'accepted', 'connected', 'declined', 'missed', 'ended', 'failed')),
  started_at timestamptz not null default now(),
  connected_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  connection_quality text not null default 'unknown'
    check (connection_quality in ('unknown', 'good', 'fair', 'poor', 'reconnecting')),
  end_reason text,
  recording_enabled boolean not null default false check (recording_enabled = false),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (initiated_by <> recipient_id)
);

create index if not exists idx_call_sessions_conversation
  on public.call_sessions (conversation_id, started_at desc);
create index if not exists idx_call_sessions_recipient_status
  on public.call_sessions (recipient_id, status, started_at desc);
create index if not exists idx_call_sessions_initiator
  on public.call_sessions (initiated_by, started_at desc);

drop trigger if exists trg_call_sessions_updated_at on public.call_sessions;
create trigger trg_call_sessions_updated_at
  before update on public.call_sessions
  for each row execute function public.set_updated_at();

create table if not exists public.call_participants (
  id uuid primary key default gen_random_uuid(),
  call_session_id uuid not null references public.call_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  participant_role text not null check (participant_role in ('patient', 'doctor')),
  joined_at timestamptz,
  left_at timestamptz,
  muted_audio boolean not null default false,
  camera_enabled boolean not null default true,
  ice_connection_state text default 'new',
  unique (call_session_id, user_id)
);

create table if not exists public.call_signals (
  id uuid primary key default gen_random_uuid(),
  call_session_id uuid not null references public.call_sessions(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  signal_type text not null
    check (signal_type in ('offer', 'answer', 'ice_candidate', 'hangup', 'renegotiate')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_call_signals_session_created
  on public.call_signals (call_session_id, created_at asc);

-- 6. SECURITY DEFINER Membership Helpers (avoids RLS recursion & prevents IDOR)
create or replace function public.is_conversation_member(
  p_conversation_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = p_conversation_id
      and cm.user_id = p_user_id
  );
$$;

create or replace function public.is_call_participant(
  p_call_session_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.call_sessions cs
    where cs.id = p_call_session_id
      and (cs.initiated_by = p_user_id or cs.recipient_id = p_user_id)
  );
$$;

-- 7. Authorized Conversation Creation RPC
create or replace function public.ensure_patient_doctor_conversation(
  p_patient_id uuid,
  p_doctor_id uuid,
  p_appointment_id uuid default null
)
returns public.conversations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_conv public.conversations;
  v_doctor_verified boolean := false;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if v_actor <> p_patient_id and v_actor <> p_doctor_id then
    raise exception 'Not authorized to access this conversation';
  end if;

  if p_patient_id = p_doctor_id then
    raise exception 'Cannot start a conversation with yourself';
  end if;

  if p_appointment_id is not null then
    if not exists (
      select 1 from public.appointments a
      where a.id = p_appointment_id
        and a.patient_id = p_patient_id
        and a.doctor_id = p_doctor_id
        and a.status not in ('rejected', 'cancelled')
    ) then
      raise exception 'Authorized appointment not found';
    end if;

    select * into v_conv
    from public.conversations
    where appointment_id = p_appointment_id
    limit 1;
  else
    select exists (
      select 1 from public.doctor_profiles dp
      where dp.user_id = p_doctor_id
        and dp.verification_status = 'verified'
    ) into v_doctor_verified;

    if not v_doctor_verified and not public.doctor_has_patient_relationship(p_doctor_id, p_patient_id) then
      raise exception 'Direct communication requires a verified doctor or active appointment';
    end if;

    select * into v_conv
    from public.conversations
    where patient_id = p_patient_id
      and doctor_id = p_doctor_id
      and appointment_id is null
    limit 1;
  end if;

  if v_conv.id is null then
    insert into public.conversations (
      conversation_type,
      patient_id,
      doctor_id,
      appointment_id
    ) values (
      case when p_appointment_id is not null then 'appointment' else 'direct_patient_doctor' end,
      p_patient_id,
      p_doctor_id,
      p_appointment_id
    )
    returning * into v_conv;

    insert into public.conversation_members (conversation_id, user_id, member_role)
    values
      (v_conv.id, p_patient_id, 'patient'),
      (v_conv.id, p_doctor_id, 'doctor')
    on conflict (conversation_id, user_id) do nothing;
  end if;

  return v_conv;
end;
$$;

-- 8. Rate-Limited Message Sending RPC (max 30 messages/min per user per conversation)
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
    when 'voice' then 'Voice message'
    when 'document' then 'Shared document'
    when 'call_event' then coalesce(left(p_body, 60), 'Call update')
    else 'New message'
  end;

  update public.conversations
  set last_message_at = v_msg.created_at,
      last_message_preview = v_preview
  where id = p_conversation_id;

  v_recipient := case when v_conv.patient_id = v_actor then v_conv.doctor_id else v_conv.patient_id end;

  if p_message_type <> 'call_event' then
    insert into public.user_notifications (
      user_id,
      category,
      event_type,
      title,
      body,
      related_appointment_id,
      privacy_preview_redacted
    ) values (
      v_recipient,
      'message',
      'chat_message',
      'New CareConnect message',
      'Open Messages to view your private message.',
      v_conv.appointment_id,
      true
    );
  end if;

  return v_msg;
end;
$$;

-- 9. Call Lifecycle RPCs (authorized, rate-limited, no recording by default)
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

  -- Privacy-redacted incoming call notification
  insert into public.user_notifications (
    user_id,
    category,
    event_type,
    title,
    body,
    related_appointment_id,
    privacy_preview_redacted
  ) values (
    v_recipient,
    'call',
    'incoming_' || p_call_type || '_call',
    case when p_call_type = 'video' then 'Incoming video call' else 'Incoming audio call' end,
    'Open CareConnect to answer or decline.',
    v_session.appointment_id,
    true
  );

  return v_session;
end;
$$;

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
  v_now timestamptz := now();
  v_duration integer;
  v_other_user uuid;
  v_event_label text;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_call_participant(p_call_session_id, v_actor) then
    raise exception 'Not authorized to update this call';
  end if;

  select * into v_session from public.call_sessions where id = p_call_session_id for update;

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
        when p_new_status in ('declined', 'missed', 'ended', 'failed') then coalesce(ended_at, v_now)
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

  if p_new_status in ('declined', 'missed', 'ended', 'failed') then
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
    values (v_session.conversation_id, v_actor, 'call_event', v_event_label, 'delivered');

    v_other_user := case when v_session.initiated_by = v_actor then v_session.recipient_id else v_session.initiated_by end;

    insert into public.user_notifications (
      user_id, category, event_type, title, body, related_appointment_id, privacy_preview_redacted
    ) values (
      v_other_user, 'call', 'call_' || p_new_status, v_event_label,
      'Open CareConnect to view call history.', v_session.appointment_id, true
    );
  end if;

  return v_session;
end;
$$;

-- 10. Enable Row Level Security & Strict Policies
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.call_sessions enable row level security;
alter table public.call_participants enable row level security;
alter table public.call_signals enable row level security;

drop policy if exists "conversations_select_member" on public.conversations;
create policy "conversations_select_member"
  on public.conversations for select
  using (public.is_conversation_member(id, auth.uid()));

drop policy if exists "conversation_members_select_member" on public.conversation_members;
create policy "conversation_members_select_member"
  on public.conversation_members for select
  using (public.is_conversation_member(conversation_id, auth.uid()));

drop policy if exists "conversation_members_update_self" on public.conversation_members;
create policy "conversation_members_update_self"
  on public.conversation_members for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member"
  on public.messages for select
  using (public.is_conversation_member(conversation_id, auth.uid()));

drop policy if exists "messages_update_receipt_member" on public.messages;
create policy "messages_update_receipt_member"
  on public.messages for update
  using (public.is_conversation_member(conversation_id, auth.uid()) and sender_id <> auth.uid())
  with check (public.is_conversation_member(conversation_id, auth.uid()) and sender_id <> auth.uid());

drop policy if exists "call_sessions_select_participant" on public.call_sessions;
create policy "call_sessions_select_participant"
  on public.call_sessions for select
  using (auth.uid() = initiated_by or auth.uid() = recipient_id);

drop policy if exists "call_participants_select_participant" on public.call_participants;
create policy "call_participants_select_participant"
  on public.call_participants for select
  using (public.is_call_participant(call_session_id, auth.uid()));

drop policy if exists "call_participants_update_self" on public.call_participants;
create policy "call_participants_update_self"
  on public.call_participants for update
  using (auth.uid() = user_id and public.is_call_participant(call_session_id, auth.uid()))
  with check (auth.uid() = user_id and public.is_call_participant(call_session_id, auth.uid()));

drop policy if exists "call_signals_select_participant" on public.call_signals;
create policy "call_signals_select_participant"
  on public.call_signals for select
  using (
    public.is_call_participant(call_session_id, auth.uid())
    and (auth.uid() = sender_id or auth.uid() = recipient_id)
  );

drop policy if exists "call_signals_insert_participant" on public.call_signals;
create policy "call_signals_insert_participant"
  on public.call_signals for insert
  with check (
    auth.uid() = sender_id
    and public.is_call_participant(call_session_id, auth.uid())
    and public.is_call_participant(call_session_id, recipient_id)
  );

-- 11. Least-Privilege Grants (ZERO anon grants)
grant select on public.conversations to authenticated;
grant select, update on public.conversation_members to authenticated;
grant select, update on public.messages to authenticated;
grant select on public.call_sessions to authenticated;
grant select, update on public.call_participants to authenticated;
grant select, insert on public.call_signals to authenticated;

grant execute on function public.ensure_patient_doctor_conversation(uuid, uuid, uuid) to authenticated;
grant execute on function public.send_chat_message(uuid, text, text, text, text, text, integer, integer, text) to authenticated;
grant execute on function public.start_call_session(uuid, text, uuid) to authenticated;
grant execute on function public.update_call_session_status(uuid, text, text, text) to authenticated;

-- 12. Private Storage Bucket for Voice Notes & Authorized Chat Documents
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-media',
  'chat-media',
  false,
  15728640,
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/mpeg',
    'audio/wav'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "chat_media_select_member" on storage.objects;
create policy "chat_media_select_member"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'chat-media'
    and split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$'
    and public.is_conversation_member(split_part(name, '/', 1)::uuid, auth.uid())
  );

drop policy if exists "chat_media_insert_member" on storage.objects;
create policy "chat_media_insert_member"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'chat-media'
    and split_part(name, '/', 1) ~* '^[0-9a-f-]{36}$'
    and public.is_conversation_member(split_part(name, '/', 1)::uuid, auth.uid())
  );

-- 13. Add tables to Supabase Realtime publication safely
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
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
    begin
      alter publication supabase_realtime add table public.conversation_members;
    exception when duplicate_object then null;
    end;
  end if;
end $$;


-- =============================================================================
-- [7/16] 0007_phase8_ai_admin_cms_audit.sql
-- =============================================================================

-- CareConnect Phase 8 Migration: AI Assistants, Admin CMS, Support Tickets, Analytics & Audit Logs
-- Preserves all Phase 2-7 tables and enforces strict least-privilege RLS.

-- 1. Account status support on profiles (admin-controlled, tamper-protected)
alter table public.profiles
  add column if not exists account_status text not null default 'active'
    check (account_status in ('active', 'suspended')),
  add column if not exists status_reason text
    check (status_reason is null or char_length(status_reason) <= 300);

create or replace function public.protect_profile_account_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.account_status is distinct from old.account_status
      or new.status_reason is distinct from old.status_reason)
     and not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only an authorized administrator may change account status.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_account_status on public.profiles;
create trigger trg_protect_profile_account_status
  before update on public.profiles
  for each row execute function public.protect_profile_account_status();

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own_or_admin"
  on public.profiles for update
  using (auth.uid() = id or public.has_role(auth.uid(), 'admin'))
  with check (auth.uid() = id or public.has_role(auth.uid(), 'admin'));

-- 2. Extend contact_inquiries into full support ticket management
alter table public.contact_inquiries
  add column if not exists status text not null default 'open'
    check (status in ('open', 'in_progress', 'resolved', 'closed')),
  add column if not exists priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high')),
  add column if not exists assigned_to uuid references auth.users(id) on delete set null,
  add column if not exists admin_reply text check (admin_reply is null or char_length(admin_reply) <= 2000),
  add column if not exists replied_by uuid references auth.users(id) on delete set null,
  add column if not exists replied_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists trg_contact_inquiries_updated_at on public.contact_inquiries;
create trigger trg_contact_inquiries_updated_at
  before update on public.contact_inquiries
  for each row execute function public.set_updated_at();

create index if not exists idx_contact_inquiries_status
  on public.contact_inquiries (status, created_at desc);

drop policy if exists "contact_inquiries_update_admin_only" on public.contact_inquiries;
create policy "contact_inquiries_update_admin_only"
  on public.contact_inquiries for update
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- 3. Platform Announcements (connected to Homepage)
create table if not exists public.platform_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 180),
  summary text not null check (char_length(trim(summary)) between 10 and 400),
  body text check (body is null or char_length(body) <= 4000),
  category text not null default 'update'
    check (category in ('update', 'feature', 'service', 'maintenance')),
  is_published boolean not null default false,
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_platform_announcements_pub
  on public.platform_announcements (is_published, published_at desc, created_at desc);

drop trigger if exists trg_platform_announcements_updated_at on public.platform_announcements;
create trigger trg_platform_announcements_updated_at
  before update on public.platform_announcements
  for each row execute function public.set_updated_at();

alter table public.platform_announcements enable row level security;

drop policy if exists "platform_announcements_select_published_or_admin" on public.platform_announcements;
create policy "platform_announcements_select_published_or_admin"
  on public.platform_announcements for select
  using (is_published = true or public.has_role(auth.uid(), 'admin'));

drop policy if exists "platform_announcements_admin_all" on public.platform_announcements;
create policy "platform_announcements_admin_all"
  on public.platform_announcements for all
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- 4. CMS FAQs & Help Articles (bilingual EN/NE, published publicly when approved)
create table if not exists public.cms_faqs (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('general', 'appointments', 'privacy', 'emergency', 'roadmap')),
  question_en text not null check (char_length(trim(question_en)) between 5 and 240),
  answer_en text not null check (char_length(trim(answer_en)) between 10 and 2000),
  question_ne text not null check (char_length(trim(question_ne)) between 3 and 300),
  answer_ne text not null check (char_length(trim(answer_ne)) between 5 and 2400),
  related_route text default '/help',
  related_label_en text default 'Learn more',
  related_label_ne text default 'थप जान्नुहोस्',
  sort_order integer not null default 100,
  is_published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_cms_faqs_pub on public.cms_faqs (is_published, sort_order asc, created_at desc);

drop trigger if exists trg_cms_faqs_updated_at on public.cms_faqs;
create trigger trg_cms_faqs_updated_at
  before update on public.cms_faqs
  for each row execute function public.set_updated_at();

alter table public.cms_faqs enable row level security;

drop policy if exists "cms_faqs_select_published_or_admin" on public.cms_faqs;
create policy "cms_faqs_select_published_or_admin"
  on public.cms_faqs for select
  using (is_published = true or public.has_role(auth.uid(), 'admin'));

drop policy if exists "cms_faqs_admin_all" on public.cms_faqs;
create policy "cms_faqs_admin_all"
  on public.cms_faqs for all
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

create table if not exists public.cms_help_articles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,100}$'),
  title_en text not null check (char_length(trim(title_en)) between 3 and 180),
  body_en text not null check (char_length(trim(body_en)) between 10 and 4000),
  title_ne text not null check (char_length(trim(title_ne)) between 3 and 220),
  body_ne text not null check (char_length(trim(body_ne)) between 5 and 5000),
  is_published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_cms_help_articles_updated_at on public.cms_help_articles;
create trigger trg_cms_help_articles_updated_at
  before update on public.cms_help_articles
  for each row execute function public.set_updated_at();

alter table public.cms_help_articles enable row level security;

drop policy if exists "cms_help_articles_select_published_or_admin" on public.cms_help_articles;
create policy "cms_help_articles_select_published_or_admin"
  on public.cms_help_articles for select
  using (is_published = true or public.has_role(auth.uid(), 'admin'));

drop policy if exists "cms_help_articles_admin_all" on public.cms_help_articles;
create policy "cms_help_articles_admin_all"
  on public.cms_help_articles for all
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- 5. Server-Managed AI Provider Configuration (Encrypted API Key, STRICTLY ZERO anonymous or non-admin access)
create table if not exists public.ai_provider_configs (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('gemini', 'openai', 'anthropic', 'openai_compatible')),
  label text not null check (char_length(trim(label)) between 2 and 120),
  model text not null check (char_length(trim(model)) between 2 and 120),
  endpoint_url text check (endpoint_url is null or endpoint_url ~* '^https://'),
  encrypted_api_key text,
  key_hint text check (key_hint is null or char_length(key_hint) <= 24),
  is_enabled boolean not null default false,
  is_active boolean not null default true,
  last_tested_at timestamptz,
  last_test_status text check (last_test_status is null or last_test_status in ('passed', 'failed', 'untested')),
  last_error text check (last_error is null or char_length(last_error) <= 400),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_ai_provider_configs_updated_at on public.ai_provider_configs;
create trigger trg_ai_provider_configs_updated_at
  before update on public.ai_provider_configs
  for each row execute function public.set_updated_at();

alter table public.ai_provider_configs enable row level security;

-- Only admins may inspect metadata; backend Express server uses service-role key and never returns encrypted_api_key to browser
drop policy if exists "ai_provider_configs_admin_only" on public.ai_provider_configs;
create policy "ai_provider_configs_admin_only"
  on public.ai_provider_configs for all
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- 6. AI Health Assistant Conversations & Messages (Strict User Ownership Only)
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 140),
  language text not null default 'en' check (language in ('en', 'ne')),
  disclaimer_accepted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_conversations_user
  on public.ai_conversations (user_id, updated_at desc);

drop trigger if exists trg_ai_conversations_updated_at on public.ai_conversations;
create trigger trg_ai_conversations_updated_at
  before update on public.ai_conversations
  for each row execute function public.set_updated_at();

alter table public.ai_conversations enable row level security;

drop policy if exists "ai_conversations_owner_only" on public.ai_conversations;
create policy "ai_conversations_owner_only"
  on public.ai_conversations for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(trim(content)) between 1 and 8000),
  classification text not null default 'general_health_info'
    check (classification in ('general_health_info', 'doctor_provided_info', 'uncertain_or_unavailable', 'emergency_referral')),
  sources jsonb not null default '[]'::jsonb,
  shared_context_consent boolean not null default false,
  shared_context_summary text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_messages_conv
  on public.ai_messages (conversation_id, created_at asc);

alter table public.ai_messages enable row level security;

drop policy if exists "ai_messages_owner_only" on public.ai_messages;
create policy "ai_messages_owner_only"
  on public.ai_messages for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 7. Unified Platform Audit Logs (zero secrets, zero clinical details)
create table if not exists public.platform_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action_category text not null check (action_category in (
    'role_change',
    'doctor_verification',
    'record_access',
    'prescription_change',
    'appointment_change',
    'caregiver_permission',
    'ai_config_change',
    'user_status_change',
    'cms_change',
    'support_change',
    'admin_action'
  )),
  target_type text not null,
  target_id text,
  summary text not null check (char_length(summary) <= 280),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_platform_audit_logs_created
  on public.platform_audit_logs (created_at desc);
create index if not exists idx_platform_audit_logs_category
  on public.platform_audit_logs (action_category, created_at desc);

alter table public.platform_audit_logs enable row level security;

drop policy if exists "platform_audit_logs_admin_read" on public.platform_audit_logs;
create policy "platform_audit_logs_admin_read"
  on public.platform_audit_logs for select
  using (public.has_role(auth.uid(), 'admin'));

drop policy if exists "platform_audit_logs_admin_insert" on public.platform_audit_logs;
create policy "platform_audit_logs_admin_insert"
  on public.platform_audit_logs for insert
  with check (public.has_role(auth.uid(), 'admin'));

-- Audit triggers for key clinical/governance tables (never storing secrets or medical notes)
create or replace function public.audit_role_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.platform_audit_logs (actor_id, action_category, target_type, target_id, summary)
    values (coalesce(new.assigned_by, auth.uid()), 'role_change', 'user_roles', new.user_id::text, 'Assigned role: ' || new.role::text);
  elsif tg_op = 'DELETE' then
    insert into public.platform_audit_logs (actor_id, action_category, target_type, target_id, summary)
    values (auth.uid(), 'role_change', 'user_roles', old.user_id::text, 'Revoked role: ' || old.role::text);
  end if;
  return null;
end;
$$;

drop trigger if exists trg_audit_role_changes on public.user_roles;
create trigger trg_audit_role_changes
  after insert or delete on public.user_roles
  for each row execute function public.audit_role_changes();

create or replace function public.audit_doctor_verif_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.platform_audit_logs (actor_id, action_category, target_type, target_id, summary)
  values (
    coalesce(new.reviewed_by, auth.uid()),
    'doctor_verification',
    'doctor_profiles',
    new.doctor_id::text,
    'Doctor verification ' || new.action_type || ' -> ' || new.new_status::text
  );
  return new;
end;
$$;

drop trigger if exists trg_audit_doctor_verif_changes on public.doctor_verifications;
create trigger trg_audit_doctor_verif_changes
  after insert on public.doctor_verifications
  for each row execute function public.audit_doctor_verif_changes();

create or replace function public.audit_record_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.platform_audit_logs (actor_id, action_category, target_type, target_id, summary)
  values (
    coalesce(new.actor_id, auth.uid()),
    case when new.entity_type = 'prescription' then 'prescription_change'
         when new.entity_type = 'caregiver_permission' then 'caregiver_permission'
         else 'record_access' end,
    new.entity_type,
    new.entity_id::text,
    new.entity_type || ' action: ' || new.action
  );
  return new;
end;
$$;

drop trigger if exists trg_audit_record_events on public.record_audit_logs;
create trigger trg_audit_record_events
  after insert on public.record_audit_logs
  for each row execute function public.audit_record_events();

create or replace function public.audit_appointment_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.platform_audit_logs (actor_id, action_category, target_type, target_id, summary)
  values (
    coalesce(new.changed_by, auth.uid()),
    'appointment_change',
    'appointments',
    new.appointment_id::text,
    'Appointment status changed to ' || new.new_status::text
  );
  return new;
end;
$$;

drop trigger if exists trg_audit_appointment_events on public.appointment_status_history;
create trigger trg_audit_appointment_events
  after insert on public.appointment_status_history
  for each row execute function public.audit_appointment_events();

-- 8. Privacy-Respecting Aggregate Analytics RPCs (Admin + Non-PII Public Totals)
create or replace function public.get_public_platform_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  patient_count bigint;
  doctor_count bigint;
  hospital_count bigint;
  completed_consultations bigint;
begin
  select count(distinct user_id) into patient_count from public.user_roles where role = 'patient';
  select count(*) into doctor_count from public.doctor_profiles where verification_status = 'verified';
  select count(*) into hospital_count from public.healthcare_facilities where is_active = true;
  select count(*) into completed_consultations from public.appointments where status = 'completed';

  return jsonb_build_object(
    'registered_patients', coalesce(patient_count, 0),
    'verified_doctors', coalesce(doctor_count, 0),
    'listed_hospitals', coalesce(hospital_count, 0),
    'completed_consultations', coalesce(completed_consultations, 0)
  );
end;
$$;

revoke all on function public.get_public_platform_stats() from public;
grant execute on function public.get_public_platform_stats() to anon, authenticated;

create or replace function public.admin_get_platform_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  total_users bigint;
  total_patients bigint;
  verified_doctors bigint;
  pending_doctors bigint;
  listed_hospitals bigint;
  verified_hospitals bigint;
  total_appointments bigint;
  completed_consultations bigint;
  cancelled_appointments bigint;
  active_reminders bigint;
  open_support bigint;
  total_support bigint;
  published_announcements bigint;
  published_faqs bigint;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only authorized administrators may read platform analytics.';
  end if;

  select count(*) into total_users from public.profiles;
  select count(distinct user_id) into total_patients from public.user_roles where role = 'patient';
  select count(*) into verified_doctors from public.doctor_profiles where verification_status = 'verified';
  select count(*) into pending_doctors from public.doctor_profiles where verification_status in ('pending', 'under_review');
  select count(*) into listed_hospitals from public.healthcare_facilities where is_active = true;
  select count(*) into verified_hospitals from public.healthcare_facilities where is_active = true and verification_status = 'verified';
  select count(*) into total_appointments from public.appointments;
  select count(*) into completed_consultations from public.appointments where status = 'completed';
  select count(*) into cancelled_appointments from public.appointments where status in ('cancelled', 'rejected');
  select count(*) into active_reminders from public.medication_schedules where is_active = true;
  select count(*) into open_support from public.contact_inquiries where status in ('open', 'in_progress');
  select count(*) into total_support from public.contact_inquiries;
  select count(*) into published_announcements from public.platform_announcements where is_published = true;
  select count(*) into published_faqs from public.cms_faqs where is_published = true;

  return jsonb_build_object(
    'total_users', coalesce(total_users, 0),
    'total_patients', coalesce(total_patients, 0),
    'verified_doctors', coalesce(verified_doctors, 0),
    'pending_doctors', coalesce(pending_doctors, 0),
    'listed_hospitals', coalesce(listed_hospitals, 0),
    'verified_hospitals', coalesce(verified_hospitals, 0),
    'total_appointments', coalesce(total_appointments, 0),
    'completed_consultations', coalesce(completed_consultations, 0),
    'cancelled_appointments', coalesce(cancelled_appointments, 0),
    'active_reminders', coalesce(active_reminders, 0),
    'open_support', coalesce(open_support, 0),
    'total_support', coalesce(total_support, 0),
    'published_announcements', coalesce(published_announcements, 0),
    'published_faqs', coalesce(published_faqs, 0)
  );
end;
$$;

revoke all on function public.admin_get_platform_analytics() from public;
grant execute on function public.admin_get_platform_analytics() to authenticated;

-- 9. Grants
revoke all on public.ai_provider_configs from anon, public;
grant select, insert, update, delete on public.ai_provider_configs to authenticated;

grant select on public.platform_announcements to anon, authenticated;
grant insert, update, delete on public.platform_announcements to authenticated;

grant select on public.cms_faqs to anon, authenticated;
grant insert, update, delete on public.cms_faqs to authenticated;

grant select on public.cms_help_articles to anon, authenticated;
grant insert, update, delete on public.cms_help_articles to authenticated;

grant select, insert, update, delete on public.ai_conversations to authenticated;
grant select, insert, update, delete on public.ai_messages to authenticated;
grant select, insert on public.platform_audit_logs to authenticated;


-- =============================================================================
-- [8/16] 0008_fix_hospital_directory_grants.sql
-- =============================================================================

-- SwasthyaSetu Fix Migration: Phase 3 Hospital Directory & Emergency Contacts Table Grants
-- Fixes: ERROR 42501: permission denied for table healthcare_facilities (and related Phase 3 tables)
-- Safe & idempotent: Run this directly in the Supabase SQL Editor after 0002_phase3_hospitals_emergency.sql.
-- Least privilege:
--   - anon: SELECT only on active public directory records (never invokes public.has_role, zero write access)
--   - authenticated: SELECT active records; admin-only writes strictly enforced by RLS policies

-- 1. Replace Phase 3 RLS policies so anon never evaluates public.has_role()
drop policy if exists "Public can read active facilities" on public.healthcare_facilities;
drop policy if exists "Anon can read active facilities" on public.healthcare_facilities;
drop policy if exists "Authenticated can read active facilities" on public.healthcare_facilities;

create policy "Anon can read active facilities"
  on public.healthcare_facilities for select
  to anon
  using (is_active = true);

drop policy if exists "Authenticated can read active facilities" on public.healthcare_facilities;
create policy "Authenticated can read active facilities"
  on public.healthcare_facilities for select
  to authenticated
  using (is_active = true or public.has_role(auth.uid(), 'admin'));

drop policy if exists "Public can read services of active facilities" on public.facility_services;
drop policy if exists "Anon can read services of active facilities" on public.facility_services;
drop policy if exists "Authenticated can read services of active facilities" on public.facility_services;

create policy "Anon can read services of active facilities"
  on public.facility_services for select
  to anon
  using (
    exists (
      select 1 from public.healthcare_facilities f
      where f.id = facility_id and f.is_active = true
    )
  );

drop policy if exists "Authenticated can read services of active facilities" on public.facility_services;
create policy "Authenticated can read services of active facilities"
  on public.facility_services for select
  to authenticated
  using (
    exists (
      select 1 from public.healthcare_facilities f
      where f.id = facility_id and (f.is_active = true or public.has_role(auth.uid(), 'admin'))
    )
  );

drop policy if exists "Public can read identifiers of active facilities" on public.facility_identifiers;
drop policy if exists "Anon can read identifiers of active facilities" on public.facility_identifiers;
drop policy if exists "Authenticated can read identifiers of active facilities" on public.facility_identifiers;

create policy "Anon can read identifiers of active facilities"
  on public.facility_identifiers for select
  to anon
  using (
    exists (
      select 1 from public.healthcare_facilities f
      where f.id = facility_id and f.is_active = true
    )
  );

drop policy if exists "Authenticated can read identifiers of active facilities" on public.facility_identifiers;
create policy "Authenticated can read identifiers of active facilities"
  on public.facility_identifiers for select
  to authenticated
  using (
    exists (
      select 1 from public.healthcare_facilities f
      where f.id = facility_id and (f.is_active = true or public.has_role(auth.uid(), 'admin'))
    )
  );

drop policy if exists "Admins can read verification logs" on public.facility_verifications;
create policy "Admins can read verification logs"
  on public.facility_verifications for select
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Public can read active emergency contacts" on public.emergency_contacts;
drop policy if exists "Anon can read active emergency contacts" on public.emergency_contacts;
drop policy if exists "Authenticated can read active emergency contacts" on public.emergency_contacts;

create policy "Anon can read active emergency contacts"
  on public.emergency_contacts for select
  to anon
  using (is_active = true);

drop policy if exists "Authenticated can read active emergency contacts" on public.emergency_contacts;
create policy "Authenticated can read active emergency contacts"
  on public.emergency_contacts for select
  to authenticated
  using (is_active = true or public.has_role(auth.uid(), 'admin'));

-- Scope admin-only mutation policies strictly to authenticated so anon never executes public.has_role()
drop policy if exists "Admins manage data sources" on public.facility_data_sources;
create policy "Admins manage data sources"
  on public.facility_data_sources for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins manage healthcare facilities" on public.healthcare_facilities;
create policy "Admins manage healthcare facilities"
  on public.healthcare_facilities for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins manage facility services" on public.facility_services;
create policy "Admins manage facility services"
  on public.facility_services for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins manage facility identifiers" on public.facility_identifiers;
create policy "Admins manage facility identifiers"
  on public.facility_identifiers for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins insert verification logs" on public.facility_verifications;
create policy "Admins insert verification logs"
  on public.facility_verifications for insert
  to authenticated
  with check (public.has_role(auth.uid(), 'admin') and verified_by = auth.uid());

drop policy if exists "Admins manage emergency contacts" on public.emergency_contacts;
create policy "Admins manage emergency contacts"
  on public.emergency_contacts for all
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- 2. Explicit least-privilege table grants (required when default public schema privileges are revoked)
grant select on public.facility_data_sources to anon, authenticated;
grant insert, update, delete on public.facility_data_sources to authenticated;

grant select on public.healthcare_facilities to anon, authenticated;
grant insert, update, delete on public.healthcare_facilities to authenticated;

grant select on public.facility_services to anon, authenticated;
grant insert, update, delete on public.facility_services to authenticated;

grant select on public.facility_identifiers to anon, authenticated;
grant insert, update, delete on public.facility_identifiers to authenticated;

revoke all on public.facility_verifications from anon, public;
grant select, insert on public.facility_verifications to authenticated;

grant select on public.emergency_contacts to anon, authenticated;
grant insert, update, delete on public.emergency_contacts to authenticated;

-- Notify PostgREST to reload schema cache
notify pgrst, 'reload schema';


-- =============================================================================
-- [9/16] 0009_google_oauth_profile_metadata.sql
-- =============================================================================

-- =============================================================================
-- SwasthyaSetu — Migration 0009: Google OAuth Profile Metadata Support
-- =============================================================================
-- Safely updates public.handle_new_user() so new Google OAuth sign-ins receive
-- their verified Google display name and HTTPS avatar URL while strictly
-- preserving least-privilege defaults:
--   * New Google users ALWAYS receive the safe default 'patient' role
--     (requested_role is absent for OAuth sign-ins).
--   * 'admin' can NEVER be self-assigned or granted by email matching.
--   * Existing users keep all existing roles and profile data untouched.
-- =============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text;
  safe_role public.app_role;
  safe_name text;
  safe_lang text;
  raw_avatar text;
  safe_avatar text;
begin
  requested_role := lower(coalesce(new.raw_user_meta_data->>'requested_role', 'patient'));
  -- Admin can NEVER be self-assigned or granted via OAuth metadata/email matching
  if requested_role = 'doctor' then
    safe_role := 'doctor';
  else
    safe_role := 'patient';
  end if;

  safe_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    split_part(new.email, '@', 1)
  );
  safe_name := left(safe_name, 100);
  if char_length(safe_name) < 2 then
    safe_name := 'User';
  end if;

  safe_lang := case when (new.raw_user_meta_data->>'preferred_language') = 'ne' then 'ne' else 'en' end;

  raw_avatar := nullif(trim(coalesce(
    new.raw_user_meta_data->>'avatar_url',
    new.raw_user_meta_data->>'picture',
    ''
  )), '');
  if raw_avatar is not null and raw_avatar ~* '^https://' then
    safe_avatar := left(raw_avatar, 512);
  else
    safe_avatar := null;
  end if;

  insert into public.profiles (id, email, display_name, preferred_language, avatar_url)
  values (new.id, new.email, safe_name, safe_lang, safe_avatar)
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, safe_role)
  on conflict (user_id, role) do nothing;

  if safe_role = 'doctor' then
    insert into public.doctor_profiles (user_id, full_name, verification_status)
    values (new.id, safe_name, 'pending')
    on conflict (user_id) do nothing;
  end if;

  insert into public.user_preferences (user_id, preferred_language)
  values (new.id, safe_lang)
  on conflict (user_id) do nothing;

  insert into public.user_notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.onboarding_status (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;


-- =============================================================================
-- [10/16] 0010_doctor_applications_workflow.sql
-- =============================================================================

-- =============================================================================
-- SwasthyaSetu — Migration 0010: Doctor Applications & Admin Verification Workflow
-- =============================================================================
-- Additive, idempotent migration (never resets/deletes existing data or
-- auto-promotes any existing patient).
--
-- Creates:
--   1. public.doctor_applications
--   2. public.doctor_application_documents
--   3. public.doctor_application_history (append-only audit trail)
--   4. Private Storage bucket: 'doctor-application-documents'
--   5. Atomic admin-only RPC: public.review_doctor_application(...)
--
-- Security guarantees:
--   * Duplicate active applications (pending / under_review / more_info_required)
--     are blocked via partial unique index.
--   * Patients can only read/create their own applications & documents and
--     resubmit when status = 'more_info_required'.
--   * Patients CANNOT change status to approved/rejected/under_review or assign
--     roles (enforced by RLS + trigger + admin-only RPC).
--   * Doctors CANNOT access other applicants' applications or documents.
--   * Private verification documents are strictly owner + admin only (signed URLs).
-- =============================================================================

-- 1. Doctor Applications
create table if not exists public.doctor_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  email text not null check (char_length(trim(email)) between 5 and 254),
  phone text not null check (char_length(trim(phone)) between 7 and 24),
  specialization text not null check (char_length(trim(specialization)) between 2 and 120),
  registration_number text not null check (char_length(trim(registration_number)) between 2 and 80),
  qualification text not null check (char_length(trim(qualification)) between 2 and 160),
  medical_institution text not null check (char_length(trim(medical_institution)) between 2 and 160),
  experience_years integer not null default 0 check (experience_years between 0 and 70),
  experience_summary text check (experience_summary is null or char_length(experience_summary) <= 2000),
  status text not null default 'pending' check (
    status in ('pending', 'under_review', 'more_info_required', 'approved', 'rejected')
  ),
  admin_note text check (admin_note is null or char_length(admin_note) <= 1500),
  rejection_reason text check (rejection_reason is null or char_length(rejection_reason) <= 1000),
  credentials_confirmed boolean not null default false,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Prevent duplicate active applications per user (rejected applicants may reapply)
create unique index if not exists idx_doctor_applications_one_active
  on public.doctor_applications (applicant_user_id)
  where status in ('pending', 'under_review', 'more_info_required');

create index if not exists idx_doctor_applications_status_submitted
  on public.doctor_applications (status, submitted_at desc);

create index if not exists idx_doctor_applications_applicant
  on public.doctor_applications (applicant_user_id, submitted_at desc);

drop trigger if exists trg_doctor_applications_updated_at on public.doctor_applications;
create trigger trg_doctor_applications_updated_at
  before update on public.doctor_applications
  for each row execute function public.set_updated_at();

-- Trigger preventing non-admins from mutating review/approval columns or self-approving
create or replace function public.protect_doctor_application_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.has_role(auth.uid(), 'admin') then
    return new;
  end if;

  if new.applicant_user_id is distinct from old.applicant_user_id then
    raise exception 'Application ownership cannot be changed.';
  end if;

  if new.reviewed_by is distinct from old.reviewed_by
     or new.reviewed_at is distinct from old.reviewed_at
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at
     or new.credentials_confirmed is distinct from old.credentials_confirmed
     or new.admin_note is distinct from old.admin_note
     or new.rejection_reason is distinct from old.rejection_reason then
    raise exception 'Only an authorized administrator may modify review fields.';
  end if;

  if old.status <> 'more_info_required' then
    raise exception 'Applications can only be edited when more information is requested.';
  end if;

  if new.status not in ('more_info_required', 'pending') then
    raise exception 'Applicants cannot approve, reject, or self-review applications.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_doctor_application_fields on public.doctor_applications;
create trigger trg_protect_doctor_application_fields
  before update on public.doctor_applications
  for each row execute function public.protect_doctor_application_fields();

-- 2. Private Verification Document Metadata
create table if not exists public.doctor_application_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.doctor_applications(id) on delete cascade,
  applicant_user_id uuid not null references auth.users(id) on delete cascade,
  document_type text not null check (
    document_type in ('license', 'degree', 'registration', 'id_proof', 'experience', 'other')
  ),
  file_name text not null check (char_length(trim(file_name)) between 1 and 200),
  storage_path text not null unique check (char_length(trim(storage_path)) between 5 and 500),
  mime_type text not null check (
    mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  ),
  file_size_bytes integer not null check (file_size_bytes > 0 and file_size_bytes <= 5242880),
  created_at timestamptz not null default now()
);

create index if not exists idx_doctor_app_docs_application
  on public.doctor_application_documents (application_id, created_at desc);

create index if not exists idx_doctor_app_docs_applicant
  on public.doctor_application_documents (applicant_user_id);

-- 3. Immutable Application Review & Audit History
create table if not exists public.doctor_application_history (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.doctor_applications(id) on delete cascade,
  previous_status text,
  new_status text not null check (
    new_status in ('pending', 'under_review', 'more_info_required', 'approved', 'rejected')
  ),
  action_type text not null check (
    action_type in ('submitted', 'resubmitted', 'under_review', 'more_info_required', 'approved', 'rejected')
  ),
  actor_id uuid references auth.users(id) on delete set null,
  notes text check (notes is null or char_length(notes) <= 1500),
  credentials_confirmed boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_doctor_app_history_application
  on public.doctor_application_history (application_id, created_at desc);

create index if not exists idx_doctor_app_history_created
  on public.doctor_application_history (created_at desc);

-- 4. Enable Row Level Security
alter table public.doctor_applications enable row level security;
alter table public.doctor_application_documents enable row level security;
alter table public.doctor_application_history enable row level security;

-- doctor_applications policies (authenticated only; never anon)
drop policy if exists "doctor_apps_select_own_or_admin" on public.doctor_applications;
create policy "doctor_apps_select_own_or_admin"
  on public.doctor_applications for select
  to authenticated
  using (
    auth.uid() = applicant_user_id
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "doctor_apps_insert_own_pending" on public.doctor_applications;
create policy "doctor_apps_insert_own_pending"
  on public.doctor_applications for insert
  to authenticated
  with check (
    auth.uid() = applicant_user_id
    and status = 'pending'
    and credentials_confirmed = false
    and reviewed_by is null
    and reviewed_at is null
    and approved_by is null
    and approved_at is null
  );

drop policy if exists "doctor_apps_update_own_more_info_or_admin" on public.doctor_applications;
create policy "doctor_apps_update_own_more_info_or_admin"
  on public.doctor_applications for update
  to authenticated
  using (
    (auth.uid() = applicant_user_id and status = 'more_info_required')
    or public.has_role(auth.uid(), 'admin')
  )
  with check (
    (auth.uid() = applicant_user_id and status in ('more_info_required', 'pending'))
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "doctor_apps_delete_admin_only" on public.doctor_applications;
create policy "doctor_apps_delete_admin_only"
  on public.doctor_applications for delete
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));

-- doctor_application_documents policies (owner & admin ONLY — doctors cannot read other applicants)
drop policy if exists "doctor_app_docs_select_own_or_admin" on public.doctor_application_documents;
create policy "doctor_app_docs_select_own_or_admin"
  on public.doctor_application_documents for select
  to authenticated
  using (
    auth.uid() = applicant_user_id
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "doctor_app_docs_insert_own_active" on public.doctor_application_documents;
create policy "doctor_app_docs_insert_own_active"
  on public.doctor_application_documents for insert
  to authenticated
  with check (
    auth.uid() = applicant_user_id
    and split_part(storage_path, '/', 1) = auth.uid()::text
    and exists (
      select 1 from public.doctor_applications a
      where a.id = application_id
        and a.applicant_user_id = auth.uid()
        and a.status in ('pending', 'more_info_required')
    )
  );

drop policy if exists "doctor_app_docs_delete_own_or_admin" on public.doctor_application_documents;
create policy "doctor_app_docs_delete_own_or_admin"
  on public.doctor_application_documents for delete
  to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or (
      auth.uid() = applicant_user_id
      and exists (
        select 1 from public.doctor_applications a
        where a.id = application_id
          and a.applicant_user_id = auth.uid()
          and a.status in ('pending', 'more_info_required')
      )
    )
  );

-- doctor_application_history policies (append-only; owner sees own, admin sees all)
drop policy if exists "doctor_app_history_select_own_or_admin" on public.doctor_application_history;
create policy "doctor_app_history_select_own_or_admin"
  on public.doctor_application_history for select
  to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or exists (
      select 1 from public.doctor_applications a
      where a.id = application_id
        and a.applicant_user_id = auth.uid()
    )
  );

drop policy if exists "doctor_app_history_insert_own_submit_or_admin" on public.doctor_application_history;
create policy "doctor_app_history_insert_own_submit_or_admin"
  on public.doctor_application_history for insert
  to authenticated
  with check (
    (
      public.has_role(auth.uid(), 'admin')
      and actor_id = auth.uid()
    )
    or (
      actor_id = auth.uid()
      and action_type in ('submitted', 'resubmitted')
      and new_status = 'pending'
      and credentials_confirmed = false
      and exists (
        select 1 from public.doctor_applications a
        where a.id = application_id
          and a.applicant_user_id = auth.uid()
      )
    )
  );

-- 5. Explicit Table Grants (authenticated only; never anon)
revoke all on public.doctor_applications from anon;
revoke all on public.doctor_application_documents from anon;
revoke all on public.doctor_application_history from anon;

grant select, insert, update, delete on public.doctor_applications to authenticated;
grant select, insert, delete on public.doctor_application_documents to authenticated;
grant select, insert on public.doctor_application_history to authenticated;

-- 6. Private Storage Bucket for Verification Documents (NEVER public)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'doctor-application-documents',
  'doctor-application-documents',
  false,
  5242880,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "doctor_app_docs_storage_select" on storage.objects;
create policy "doctor_app_docs_storage_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'doctor-application-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.has_role(auth.uid(), 'admin')
    )
  );

drop policy if exists "doctor_app_docs_storage_insert" on storage.objects;
create policy "doctor_app_docs_storage_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'doctor-application-documents'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "doctor_app_docs_storage_delete" on storage.objects;
create policy "doctor_app_docs_storage_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'doctor-application-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.has_role(auth.uid(), 'admin')
    )
  );

-- 7. Atomic Admin-Only Review & Role Assignment RPC
create or replace function public.review_doctor_application(
  p_application_id uuid,
  p_action text,
  p_notes text default null,
  p_rejection_reason text default null,
  p_credentials_confirmed boolean default false
)
returns public.doctor_applications
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_id uuid := auth.uid();
  v_app public.doctor_applications%rowtype;
  v_prev_status text;
  v_new_status text;
  v_clean_note text := nullif(trim(coalesce(p_notes, '')), '');
  v_clean_reason text := nullif(trim(coalesce(p_rejection_reason, '')), '');
  v_now timestamptz := now();
  v_slug text;
  v_notif_title text;
  v_notif_body text;
begin
  if v_admin_id is null or not public.has_role(v_admin_id, 'admin') then
    raise exception 'Administrator privileges required to review doctor applications.';
  end if;

  if p_action not in ('under_review', 'more_info_required', 'approve', 'reject') then
    raise exception 'Unsupported review action.';
  end if;

  select * into v_app
  from public.doctor_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'Doctor application not found.';
  end if;

  if v_app.status in ('approved', 'rejected') then
    raise exception 'This application has already been finalized.';
  end if;

  v_prev_status := v_app.status;

  if p_action = 'approve' then
    if not coalesce(p_credentials_confirmed, false) then
      raise exception 'Confirm that professional credentials were reviewed before approving.';
    end if;
    v_new_status := 'approved';
  elsif p_action = 'reject' then
    if v_clean_reason is null or char_length(v_clean_reason) < 5 then
      raise exception 'A clear rejection reason (at least 5 characters) is required.';
    end if;
    v_new_status := 'rejected';
  elsif p_action = 'more_info_required' then
    if v_clean_note is null or char_length(v_clean_note) < 5 then
      raise exception 'Please explain what additional information or documents are required.';
    end if;
    v_new_status := 'more_info_required';
  else
    v_new_status := 'under_review';
  end if;

  update public.doctor_applications
  set status = v_new_status,
      admin_note = case when v_clean_note is not null then left(v_clean_note, 1500) else admin_note end,
      rejection_reason = case when v_new_status = 'rejected' then left(v_clean_reason, 1000) else rejection_reason end,
      credentials_confirmed = case when v_new_status = 'approved' then true else credentials_confirmed end,
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      approved_by = case when v_new_status = 'approved' then v_admin_id else approved_by end,
      approved_at = case when v_new_status = 'approved' then v_now else approved_at end
  where id = p_application_id
  returning * into v_app;

  -- ONLY explicit admin approval assigns the 'doctor' role and verified doctor profile
  if v_new_status = 'approved' then
    insert into public.user_roles (user_id, role)
    values (v_app.applicant_user_id, 'doctor'::public.app_role)
    on conflict (user_id, role) do nothing;

    v_slug := regexp_replace(lower(v_app.full_name), '[^a-z0-9]+', '-', 'g');
    v_slug := trim(both '-' from v_slug) || '-' || substr(replace(v_app.applicant_user_id::text, '-', ''), 1, 6);

    insert into public.doctor_profiles (
      user_id,
      full_name,
      slug,
      specialization,
      qualifications,
      registration_number,
      hospital_affiliation,
      verification_status,
      verified_by,
      verified_at,
      verification_note
    )
    values (
      v_app.applicant_user_id,
      v_app.full_name,
      v_slug,
      v_app.specialization,
      v_app.qualification,
      v_app.registration_number,
      v_app.medical_institution,
      'verified'::public.doctor_verification_status,
      v_admin_id,
      v_now,
      v_clean_note
    )
    on conflict (user_id) do update
    set full_name = excluded.full_name,
        specialization = excluded.specialization,
        qualifications = excluded.qualifications,
        registration_number = excluded.registration_number,
        hospital_affiliation = excluded.hospital_affiliation,
        verification_status = 'verified'::public.doctor_verification_status,
        verified_by = v_admin_id,
        verified_at = v_now,
        verification_note = excluded.verification_note;

    insert into public.doctor_verifications (
      doctor_id,
      previous_status,
      new_status,
      action_type,
      notes,
      reviewed_by,
      reviewed_at
    )
    values (
      v_app.applicant_user_id,
      null,
      'verified'::public.doctor_verification_status,
      'verified',
      coalesce(v_clean_note, 'Approved via Doctor Applications review workflow.'),
      v_admin_id,
      v_now
    );

    v_notif_title := 'Doctor application approved';
    v_notif_body := 'Your credentials have been verified and the Doctor role is now active on your account.';
  elsif v_new_status = 'rejected' then
    v_notif_title := 'Doctor application update';
    v_notif_body := 'Your doctor application was not approved. Reason: ' || left(v_clean_reason, 300);
  elsif v_new_status = 'more_info_required' then
    v_notif_title := 'Additional information requested';
    v_notif_body := left(coalesce(v_clean_note, 'Please upload the requested verification details.'), 300);
  else
    v_notif_title := 'Doctor application under review';
    v_notif_body := 'An administrator has started reviewing your submitted doctor credentials.';
  end if;

  insert into public.doctor_application_history (
    application_id,
    previous_status,
    new_status,
    action_type,
    actor_id,
    notes,
    credentials_confirmed
  )
  values (
    v_app.id,
    v_prev_status,
    v_new_status,
    case p_action
      when 'approve' then 'approved'
      when 'reject' then 'rejected'
      else p_action
    end,
    v_admin_id,
    coalesce(v_clean_reason, v_clean_note),
    v_new_status = 'approved'
  );

  insert into public.platform_audit_logs (
    actor_id,
    action_category,
    target_type,
    target_id,
    summary,
    metadata
  )
  values (
    v_admin_id,
    case when v_new_status = 'approved' then 'role_change' else 'doctor_verification' end,
    'doctor_application',
    v_app.id::text,
    left('Doctor application ' || v_new_status || ' for ' || v_app.full_name, 280),
    jsonb_build_object(
      'applicant_user_id', v_app.applicant_user_id,
      'previous_status', v_prev_status,
      'new_status', v_new_status,
      'credentials_confirmed', v_new_status = 'approved'
    )
  );

  insert into public.user_notifications (
    user_id,
    category,
    event_type,
    title,
    body
  )
  values (
    v_app.applicant_user_id,
    'verification',
    'doctor_application_' || v_new_status,
    v_notif_title,
    v_notif_body
  );

  return v_app;
end;
$$;

revoke all on function public.review_doctor_application(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.review_doctor_application(uuid, text, text, text, boolean) to authenticated;


-- =============================================================================
-- [11/16] 0011_fix_phase2_auth_table_grants.sql
-- =============================================================================

-- =============================================================================
-- SwasthyaSetu — Migration 0011: Fix Phase 2 Auth & RBAC Table Grants
-- =============================================================================
-- Fixes: ERROR 42501: permission denied for table profiles / user_roles /
--        user_preferences / user_notification_preferences / onboarding_status
--        (and permission denied for function has_role) right after Google or
--        email/password sign-in.
--
-- Root cause: 0001_phase2_auth_profiles_rbac.sql created RLS policies for all
-- Phase 2 tables but omitted explicit table-level GRANT statements. On Supabase
-- projects where default public schema privileges are revoked, RLS policies
-- alone are insufficient — Postgres also requires explicit GRANTs.
--
-- Safe & idempotent: preserves all existing rows, roles, and RLS protections.
-- =============================================================================

-- 1. Explicitly scope Phase 2 RLS policies to the right roles so anon never
--    triggers public.has_role() (which is intentionally revoked from anon).

-- profiles (private: own row or admin)
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- user_roles (private: read own or admin; mutate admin only)
drop policy if exists "user_roles_select_own_or_admin" on public.user_roles;
create policy "user_roles_select_own_or_admin"
  on public.user_roles for select
  to authenticated
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'));

drop policy if exists "user_roles_insert_admin_only" on public.user_roles;
create policy "user_roles_insert_admin_only"
  on public.user_roles for insert
  to authenticated
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "user_roles_update_admin_only" on public.user_roles;
create policy "user_roles_update_admin_only"
  on public.user_roles for update
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "user_roles_delete_admin_only" on public.user_roles;
create policy "user_roles_delete_admin_only"
  on public.user_roles for delete
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));

-- doctor_profiles (verified rows are public; owner/admin can read all; owner updates non-verification fields)
drop policy if exists "doctor_profiles_select_verified_or_owner_or_admin" on public.doctor_profiles;
drop policy if exists "doctor_profiles_select_verified_anon" on public.doctor_profiles;
drop policy if exists "doctor_profiles_select_authenticated" on public.doctor_profiles;

create policy "doctor_profiles_select_verified_anon"
  on public.doctor_profiles for select
  to anon
  using (verification_status = 'verified');

drop policy if exists "doctor_profiles_select_authenticated" on public.doctor_profiles;
create policy "doctor_profiles_select_authenticated"
  on public.doctor_profiles for select
  to authenticated
  using (
    verification_status = 'verified'
    or auth.uid() = user_id
    or public.has_role(auth.uid(), 'admin')
  );

drop policy if exists "doctor_profiles_insert_own_pending" on public.doctor_profiles;
create policy "doctor_profiles_insert_own_pending"
  on public.doctor_profiles for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and verification_status = 'pending'
    and public.has_role(auth.uid(), 'doctor')
  );

drop policy if exists "doctor_profiles_update_own_or_admin" on public.doctor_profiles;
create policy "doctor_profiles_update_own_or_admin"
  on public.doctor_profiles for update
  to authenticated
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'))
  with check (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'));

-- user_preferences / user_notification_preferences / onboarding_status (own row only)
drop policy if exists "user_preferences_all_own" on public.user_preferences;
create policy "user_preferences_all_own"
  on public.user_preferences for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "user_notifications_all_own" on public.user_notification_preferences;
create policy "user_notifications_all_own"
  on public.user_notification_preferences for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "onboarding_status_all_own" on public.onboarding_status;
create policy "onboarding_status_all_own"
  on public.onboarding_status for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- contact_inquiries (anyone may submit; only owner or admin may read)
drop policy if exists "contact_inquiries_insert_any" on public.contact_inquiries;
create policy "contact_inquiries_insert_any"
  on public.contact_inquiries for insert
  to anon, authenticated
  with check (user_id is null or auth.uid() = user_id);

drop policy if exists "contact_inquiries_select_owner_or_admin" on public.contact_inquiries;
create policy "contact_inquiries_select_owner_or_admin"
  on public.contact_inquiries for select
  to authenticated
  using (
    (auth.uid() is not null and auth.uid() = user_id)
    or public.has_role(auth.uid(), 'admin')
  );

-- 2. Explicit least-privilege table grants (RLS continues to enforce row ownership & admin checks)
revoke all on public.profiles from anon, public;
grant select, update on public.profiles to authenticated;

revoke all on public.user_roles from anon, public;
grant select, insert, update, delete on public.user_roles to authenticated;

revoke all on public.doctor_profiles from anon, public;
grant select on public.doctor_profiles to anon, authenticated;
grant insert, update on public.doctor_profiles to authenticated;

revoke all on public.user_preferences from anon, public;
grant select, insert, update on public.user_preferences to authenticated;

revoke all on public.user_notification_preferences from anon, public;
grant select, insert, update on public.user_notification_preferences to authenticated;

revoke all on public.onboarding_status from anon, public;
grant select, insert, update on public.onboarding_status to authenticated;

revoke all on public.contact_inquiries from anon, public;
grant insert on public.contact_inquiries to anon, authenticated;
grant select on public.contact_inquiries to authenticated;

-- 3. Reload PostgREST schema cache so grants take effect immediately
notify pgrst, 'reload schema';


-- =============================================================================
-- [12/16] 0012_fix_analytics_and_doctor_app_permissions.sql
-- =============================================================================

-- =============================================================================
-- SwasthyaSetu — Migration 0012: Fix Analytics RPC Enum & Verify Admin Grants
-- =============================================================================
-- Fixes:
--   1. ERROR 22P02: invalid input value for enum appointment_status: "cancelled_patient"
--      in public.admin_get_platform_analytics() (valid enum values in 0003 are
--      'pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'rescheduled').
--   2. Ensures all Phase 8 & Phase 10 admin tables, functions, and schema cache
--      have proper least-privilege GRANTs for authenticated administrators.
--
-- Safe & idempotent: preserves all existing rows, roles, and RLS protections.
-- =============================================================================

create or replace function public.admin_get_platform_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  total_users bigint;
  total_patients bigint;
  verified_doctors bigint;
  pending_doctors bigint;
  listed_hospitals bigint;
  verified_hospitals bigint;
  total_appointments bigint;
  completed_consultations bigint;
  cancelled_appointments bigint;
  active_reminders bigint;
  open_support bigint;
  total_support bigint;
  published_announcements bigint;
  published_faqs bigint;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only authorized administrators may read platform analytics.';
  end if;

  select count(*) into total_users from public.profiles;
  select count(distinct user_id) into total_patients from public.user_roles where role = 'patient';
  select count(*) into verified_doctors from public.doctor_profiles where verification_status = 'verified';

  if to_regclass('public.doctor_applications') is not null then
    execute $q$
      select count(*)
      from public.doctor_applications
      where status in ('pending', 'under_review', 'more_info_required')
    $q$ into pending_doctors;
  else
    select count(*)
    into pending_doctors
    from public.doctor_profiles
    where verification_status in ('pending', 'under_review');
  end if;

  select count(*) into listed_hospitals from public.healthcare_facilities where is_active = true;
  select count(*) into verified_hospitals from public.healthcare_facilities where is_active = true and verification_status = 'verified';
  select count(*) into total_appointments from public.appointments;
  select count(*) into completed_consultations from public.appointments where status = 'completed';
  select count(*) into cancelled_appointments from public.appointments where status in ('cancelled', 'rejected');
  select count(*) into active_reminders from public.medication_schedules where is_active = true;
  select count(*) into open_support from public.contact_inquiries where status in ('open', 'in_progress');
  select count(*) into total_support from public.contact_inquiries;
  select count(*) into published_announcements from public.platform_announcements where is_published = true;
  select count(*) into published_faqs from public.cms_faqs where is_published = true;

  return jsonb_build_object(
    'total_users', coalesce(total_users, 0),
    'total_patients', coalesce(total_patients, 0),
    'verified_doctors', coalesce(verified_doctors, 0),
    'pending_doctors', coalesce(pending_doctors, 0),
    'listed_hospitals', coalesce(listed_hospitals, 0),
    'verified_hospitals', coalesce(verified_hospitals, 0),
    'total_appointments', coalesce(total_appointments, 0),
    'completed_consultations', coalesce(completed_consultations, 0),
    'cancelled_appointments', coalesce(cancelled_appointments, 0),
    'active_reminders', coalesce(active_reminders, 0),
    'open_support', coalesce(open_support, 0),
    'total_support', coalesce(total_support, 0),
    'published_announcements', coalesce(published_announcements, 0),
    'published_faqs', coalesce(published_faqs, 0)
  );
end;
$$;

revoke all on function public.admin_get_platform_analytics() from public, anon;
grant execute on function public.admin_get_platform_analytics() to authenticated;

-- Ensure Phase 8 admin & CMS table grants are present
do $$ begin
  grant select, insert, update, delete on public.ai_provider_configs to authenticated;
  grant select on public.platform_announcements to anon, authenticated;
  grant insert, update, delete on public.platform_announcements to authenticated;
  grant select on public.cms_faqs to anon, authenticated;
  grant insert, update, delete on public.cms_faqs to authenticated;
  grant select on public.cms_help_articles to anon, authenticated;
  grant insert, update, delete on public.cms_help_articles to authenticated;
  grant select, insert on public.platform_audit_logs to authenticated;
exception
  when undefined_table then null;
end $$;

-- Reload PostgREST schema cache
notify pgrst, 'reload schema';


-- =============================================================================
-- [13/16] 0013_fix_appointment_booking_404.sql
-- =============================================================================

-- =============================================================================
-- SwasthyaSetu — Migration 0013: Fix Appointment Booking 404 & Doctor Slugs
-- =============================================================================
-- Fixes:
--   1. PostgREST HTTP 404 (PGRST202 / schema cache) on /rest/v1/rpc/book_appointment
--      and /rest/v1/rpc/get_doctor_booked_slots by re-asserting schema/function
--      grants and issuing `notify pgrst, 'reload schema'`.
--   2. Broken/empty/leading-hyphen doctor slugs (`-a1b2c3` from non-ASCII names or
--      NULL slugs when `doctor_profiles` already existed prior to approval),
--      which caused `/doctors/:slug` to fall through to the frontend 404 page.
--
-- Safe & idempotent: preserves existing data, roles, and RLS policies.
-- =============================================================================

-- 1. Safe doctor slug generator (always starts with [a-z0-9], max 72 chars)
create or replace function public.build_doctor_slug(
  p_full_name text,
  p_user_id uuid
)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_base text;
  v_suffix text;
begin
  v_base := regexp_replace(lower(coalesce(p_full_name, '')), '[^a-z0-9]+', '-', 'g');
  v_base := trim(both '-' from left(v_base, 60));
  v_base := trim(both '-' from v_base);
  if v_base = '' then
    v_base := 'doctor';
  end if;
  v_suffix := substr(replace(p_user_id::text, '-', ''), 1, 6);
  return v_base || '-' || v_suffix;
end;
$$;

-- 2. Backfill any missing or malformed slugs on existing doctor_profiles
do $$
declare
  r record;
  v_candidate text;
begin
  for r in
    select user_id, full_name, slug
    from public.doctor_profiles
    where slug is null
       or slug = ''
       or slug !~ '^[a-z0-9][a-z0-9-]{0,119}$'
  loop
    v_candidate := public.build_doctor_slug(r.full_name, r.user_id);

    if exists (
      select 1
      from public.doctor_profiles dp
      where dp.slug = v_candidate
        and dp.user_id <> r.user_id
    ) then
      v_candidate := left(v_candidate, 60) || '-' || substr(replace(r.user_id::text, '-', ''), 7, 4);
    end if;

    update public.doctor_profiles
    set slug = v_candidate
    where user_id = r.user_id;
  end loop;
end $$;

-- 3. Update review_doctor_application so newly approved doctors (including updates
--    to pre-existing doctor_profiles rows) always receive a valid URL-safe slug.
do $$
begin
  if to_regclass('public.doctor_applications') is not null then
    execute $fn$
      create or replace function public.review_doctor_application(
        p_application_id uuid,
        p_action text,
        p_notes text default null,
        p_rejection_reason text default null,
        p_credentials_confirmed boolean default false
      )
      returns public.doctor_applications
      language plpgsql
      security definer
      set search_path = public
      as $body$
      declare
        v_admin_id uuid := auth.uid();
        v_app public.doctor_applications%rowtype;
        v_prev_status text;
        v_new_status text;
        v_clean_note text := nullif(trim(coalesce(p_notes, '')), '');
        v_clean_reason text := nullif(trim(coalesce(p_rejection_reason, '')), '');
        v_now timestamptz := now();
        v_slug text;
        v_notif_title text;
        v_notif_body text;
      begin
        if v_admin_id is null or not public.has_role(v_admin_id, 'admin') then
          raise exception 'Administrator privileges required to review doctor applications.';
        end if;

        if p_action not in ('under_review', 'more_info_required', 'approve', 'reject') then
          raise exception 'Unsupported review action.';
        end if;

        select * into v_app
        from public.doctor_applications
        where id = p_application_id
        for update;

        if not found then
          raise exception 'Doctor application not found.';
        end if;

        if v_app.status in ('approved', 'rejected') then
          raise exception 'This application has already been finalized.';
        end if;

        v_prev_status := v_app.status;

        if p_action = 'approve' then
          if not coalesce(p_credentials_confirmed, false) then
            raise exception 'Confirm that professional credentials were reviewed before approving.';
          end if;
          v_new_status := 'approved';
        elsif p_action = 'reject' then
          if v_clean_reason is null or char_length(v_clean_reason) < 5 then
            raise exception 'A clear rejection reason (at least 5 characters) is required.';
          end if;
          v_new_status := 'rejected';
        elsif p_action = 'more_info_required' then
          if v_clean_note is null or char_length(v_clean_note) < 5 then
            raise exception 'Please explain what additional information or documents are required.';
          end if;
          v_new_status := 'more_info_required';
        else
          v_new_status := 'under_review';
        end if;

        update public.doctor_applications
        set status = v_new_status,
            admin_note = case when v_clean_note is not null then left(v_clean_note, 1500) else admin_note end,
            rejection_reason = case when v_new_status = 'rejected' then left(v_clean_reason, 1000) else rejection_reason end,
            credentials_confirmed = case when v_new_status = 'approved' then true else credentials_confirmed end,
            reviewed_by = v_admin_id,
            reviewed_at = v_now,
            approved_by = case when v_new_status = 'approved' then v_admin_id else approved_by end,
            approved_at = case when v_new_status = 'approved' then v_now else approved_at end
        where id = p_application_id
        returning * into v_app;

        if v_new_status = 'approved' then
          insert into public.user_roles (user_id, role)
          values (v_app.applicant_user_id, 'doctor'::public.app_role)
          on conflict (user_id, role) do nothing;

          v_slug := public.build_doctor_slug(v_app.full_name, v_app.applicant_user_id);

          if exists (
            select 1
            from public.doctor_profiles dp
            where dp.slug = v_slug
              and dp.user_id <> v_app.applicant_user_id
          ) then
            v_slug := left(v_slug, 60) || '-' || substr(replace(v_app.applicant_user_id::text, '-', ''), 7, 4);
          end if;

          insert into public.doctor_profiles (
            user_id,
            full_name,
            slug,
            specialization,
            qualifications,
            registration_number,
            hospital_affiliation,
            verification_status,
            verified_by,
            verified_at,
            verification_note
          )
          values (
            v_app.applicant_user_id,
            v_app.full_name,
            v_slug,
            v_app.specialization,
            v_app.qualification,
            v_app.registration_number,
            v_app.medical_institution,
            'verified'::public.doctor_verification_status,
            v_admin_id,
            v_now,
            v_clean_note
          )
          on conflict (user_id) do update
          set full_name = excluded.full_name,
              slug = case
                when public.doctor_profiles.slug is null
                  or public.doctor_profiles.slug = ''
                  or public.doctor_profiles.slug !~ '^[a-z0-9][a-z0-9-]{0,119}$'
                then excluded.slug
                else public.doctor_profiles.slug
              end,
              specialization = excluded.specialization,
              qualifications = excluded.qualifications,
              registration_number = excluded.registration_number,
              hospital_affiliation = excluded.hospital_affiliation,
              verification_status = 'verified'::public.doctor_verification_status,
              verified_by = v_admin_id,
              verified_at = v_now,
              verification_note = excluded.verification_note;

          insert into public.doctor_verifications (
            doctor_id,
            previous_status,
            new_status,
            action_type,
            notes,
            reviewed_by,
            reviewed_at
          )
          values (
            v_app.applicant_user_id,
            null,
            'verified'::public.doctor_verification_status,
            'verified',
            coalesce(v_clean_note, 'Approved via Doctor Applications review workflow.'),
            v_admin_id,
            v_now
          );

          v_notif_title := 'Doctor application approved';
          v_notif_body := 'Your credentials have been verified and the Doctor role is now active on your account.';
        elsif v_new_status = 'rejected' then
          v_notif_title := 'Doctor application update';
          v_notif_body := 'Your doctor application was not approved. Reason: ' || left(v_clean_reason, 300);
        elsif v_new_status = 'more_info_required' then
          v_notif_title := 'Additional information requested';
          v_notif_body := left(coalesce(v_clean_note, 'Please upload the requested verification details.'), 300);
        else
          v_notif_title := 'Doctor application under review';
          v_notif_body := 'An administrator has started reviewing your submitted doctor credentials.';
        end if;

        insert into public.doctor_application_history (
          application_id,
          previous_status,
          new_status,
          action_type,
          actor_id,
          notes,
          credentials_confirmed
        )
        values (
          v_app.id,
          v_prev_status,
          v_new_status,
          case p_action
            when 'approve' then 'approved'
            when 'reject' then 'rejected'
            else p_action
          end,
          v_admin_id,
          coalesce(v_clean_reason, v_clean_note),
          v_new_status = 'approved'
        );

        insert into public.platform_audit_logs (
          actor_id,
          action_category,
          target_type,
          target_id,
          summary,
          metadata
        )
        values (
          v_admin_id,
          case when v_new_status = 'approved' then 'role_change' else 'doctor_verification' end,
          'doctor_application',
          v_app.id::text,
          left('Doctor application ' || v_new_status || ' for ' || v_app.full_name, 280),
          jsonb_build_object(
            'applicant_user_id', v_app.applicant_user_id,
            'previous_status', v_prev_status,
            'new_status', v_new_status,
            'credentials_confirmed', v_new_status = 'approved'
          )
        );

        insert into public.user_notifications (
          user_id,
          category,
          event_type,
          title,
          body
        )
        values (
          v_app.applicant_user_id,
          'verification',
          'doctor_application_' || v_new_status,
          v_notif_title,
          v_notif_body
        );

        return v_app;
      end;
      $body$;
    $fn$;

    revoke all on function public.review_doctor_application(uuid, text, text, text, boolean) from public, anon;
    grant execute on function public.review_doctor_application(uuid, text, text, text, boolean) to authenticated;
  end if;
end $$;

-- 4. Re-assert least-privilege schema, table, and RPC grants for appointment booking
grant usage on schema public to anon, authenticated;

do $$
begin
  grant select on public.doctor_profiles to anon, authenticated;
  grant select on public.doctor_availability to anon, authenticated;
  grant insert, update, delete on public.doctor_availability to authenticated;
  grant select, update on public.appointments to authenticated;
  grant select on public.appointment_participants to authenticated;
  grant select on public.appointment_status_history to authenticated;
  grant select, insert, delete on public.appointment_documents to authenticated;
  grant select, update on public.user_notifications to authenticated;
exception
  when undefined_table then null;
end $$;

do $$
begin
  if to_regprocedure('public.book_appointment(uuid,timestamptz,timestamptz,public.consultation_method,text,text)') is not null then
    revoke all on function public.book_appointment(uuid, timestamptz, timestamptz, public.consultation_method, text, text) from public;
    grant execute on function public.book_appointment(uuid, timestamptz, timestamptz, public.consultation_method, text, text) to authenticated;
  end if;

  if to_regprocedure('public.get_doctor_booked_slots(uuid,timestamptz,timestamptz)') is not null then
    grant execute on function public.get_doctor_booked_slots(uuid, timestamptz, timestamptz) to anon, authenticated;
  end if;

  if to_regprocedure('public.transition_appointment_status(uuid,public.appointment_status,text,timestamptz,timestamptz,boolean,date,text)') is not null then
    revoke all on function public.transition_appointment_status(uuid, public.appointment_status, text, timestamptz, timestamptz, boolean, date, text) from public;
    grant execute on function public.transition_appointment_status(uuid, public.appointment_status, text, timestamptz, timestamptz, boolean, date, text) to authenticated;
  end if;
end $$;

-- 5. Force PostgREST schema cache reload so /rest/v1/rpc/book_appointment never returns PGRST202 404
notify pgrst, 'reload schema';


-- =============================================================================
-- [14/16] 0014_fix_realtime_comm_identity_notifications.sql
-- =============================================================================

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


-- =============================================================================
-- [15/16] 0015_repair_identity_realtime_nav.sql
-- =============================================================================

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


-- =============================================================================
-- [16/16] 0016_bulletproof_identity_and_realtime.sql
-- =============================================================================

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

-- =============================================================================
-- SwasthyaSetu — Migration 0017: Auto-Read Sync, Identity & Video Call Metadata
-- =============================================================================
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
      or un.event_type like 'incoming_%'
      or un.event_type like 'call_%'
    )
    and (
      un.related_conversation_id = p_conversation_id
      or un.related_route = ('/messages?c=' || p_conversation_id::text)
      or (
        v_conv.appointment_id is not null
        and un.related_conversation_id is null
        and un.related_appointment_id = v_conv.appointment_id
      )
    );

  get diagnostics v_notif_count = row_count;
  return v_notif_count;
end;
$$;

revoke all on function public.mark_conversation_as_read(uuid) from public, anon;
grant execute on function public.mark_conversation_as_read(uuid) to authenticated;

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
        and lower(trim(dp.full_name)) not in ('doctor', 'patient', 'user', 'member', 'swasthyasetu user', 'swasthyasetu member')
    ),
    (
      select nullif(trim(p.display_name), '')
      from public.profiles p
      where p.id = p_user_id
        and char_length(trim(p.display_name)) >= 2
        and lower(trim(p.display_name)) not in ('user', 'patient', 'doctor', 'member', 'swasthyasetu user', 'swasthyasetu member')
    ),
    (
      select coalesce(
        nullif(trim(au.raw_user_meta_data->>'display_name'), ''),
        nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
        nullif(trim(au.raw_user_meta_data->>'name'), ''),
        nullif(trim(concat_ws(' ', nullif(trim(au.raw_user_meta_data->>'given_name'), ''), nullif(trim(au.raw_user_meta_data->>'family_name'), ''))), '')
      )
      from auth.users au
      where au.id = p_user_id
    ),
    'SwasthyaSetu Member'
  );
$$;

revoke all on function public.resolve_safe_display_name(uuid) from public, anon, authenticated;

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
      case
        when dp.full_name is not null
          and char_length(trim(dp.full_name)) >= 2
          and lower(trim(dp.full_name)) not in ('doctor', 'patient', 'user', 'member', 'swasthyasetu user', 'swasthyasetu member')
        then trim(dp.full_name)
        else null
      end,
      case
        when p.display_name is not null
          and char_length(trim(p.display_name)) >= 2
          and lower(trim(p.display_name)) not in ('user', 'patient', 'doctor', 'member', 'swasthyasetu user', 'swasthyasetu member')
        then trim(p.display_name)
        else null
      end,
      nullif(trim(au.raw_user_meta_data->>'display_name'), ''),
      nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
      nullif(trim(au.raw_user_meta_data->>'name'), ''),
      nullif(trim(concat_ws(' ', nullif(trim(au.raw_user_meta_data->>'given_name'), ''), nullif(trim(au.raw_user_meta_data->>'family_name'), ''))), '')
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

  if p_new_status in ('accepted', 'connected', 'declined', 'ended') then
    update public.user_notifications
    set read_at = coalesce(read_at, v_now)
    where user_id = v_session.recipient_id
      and read_at is null
      and (
        related_call_session_id = p_call_session_id
        or dedupe_key = ('call-start:' || p_call_session_id::text)
      )
      and event_type like 'incoming_%';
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
    'mark_conversation_as_read_ready', to_regprocedure('public.mark_conversation_as_read(uuid)') is not null
  );
$$;

revoke all on function public.check_realtime_notification_health() from public, anon;
grant execute on function public.check_realtime_notification_health() to authenticated;

-- =============================================================================
-- Migration 0018: Call Notification Read Sync & Hardened Thread Sync
-- =============================================================================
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

-- =============================================================================
-- Final PostgREST schema cache reload
-- =============================================================================
notify pgrst, 'reload schema';

-- =============================================================================
-- OPTIONAL MANUAL STEP: Assign Your First Administrator
-- (Uncomment, replace the email, and run once after signing up)
-- =============================================================================
-- insert into public.user_roles (user_id, role)
-- select id, 'admin'::public.app_role
-- from auth.users
-- where lower(email) = lower('your-admin-email@example.com')
-- on conflict (user_id, role) do nothing;
--
-- =============================================================================
-- OPTIONAL HEALTH CHECK (run while authenticated or inspect output)
-- =============================================================================
-- select public.check_realtime_notification_health();
