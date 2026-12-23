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
