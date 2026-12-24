import React from 'react';
import {
  CheckCircle2,
  MapPin,
  Pencil,
  PhoneCall,
  Settings,
  ShieldCheck,
  Stethoscope,
  User,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { getInitials } from '../utils/authValidation';
import { getProfileCompletionDetails } from '../utils/profileCompletion';
import { AppLink } from '../components/ui/Button';
import { PageHeader } from '../components/shared/PageHeader';
import { ProtectedRoute } from '../components/shared/ProtectedRoute';

function ProfileFieldRow({
  label,
  value,
  fallback,
  mono = false,
}: {
  label: string;
  value: string | null | undefined;
  fallback: string;
  mono?: boolean;
}) {
  const clean = typeof value === 'string' ? value.trim() : '';
  return (
    <div className="rounded-xl border border-border/80 bg-canvas/60 px-4 py-3">
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd
        className={`mt-1 text-sm leading-relaxed ${
          clean ? 'font-medium text-ink' : 'italic text-ink-muted'
        } ${mono && clean ? 'font-mono tabular-nums' : ''}`}
      >
        {clean || fallback}
      </dd>
    </div>
  );
}

/**
 * Dedicated read-only profile page (/profile).
 * Displays the authenticated user's profile in organized sections without any editable form controls.
 */
export function ProfilePage() {
  const { p2, p4, language } = useApp();
  const { account, user, roles, primaryRole } = useAuth();

  const profile = account?.profile ?? null;
  const doctor = account?.doctorProfile ?? null;
  const displayName = profile?.display_name ?? user?.email ?? '';
  const avatarUrl = profile?.avatar_url ?? null;
  const completion = getProfileCompletionDetails(profile);

  const roleLabel =
    primaryRole === 'admin'
      ? language === 'ne'
        ? 'प्रशासक'
        : 'Administrator'
      : primaryRole === 'doctor'
        ? p2.auth.roleDoctor
        : p2.auth.rolePatient;

  const languageLabel =
    profile?.preferred_language === 'ne' ? 'नेपाली (Nepali)' : 'English';

  const availabilityLabel =
    doctor?.availability_status === 'available'
      ? p2.profile.availAvailable
      : doctor?.availability_status === 'busy'
        ? p2.profile.availBusy
        : p2.profile.availUnavailable;

  const verificationLabel =
    doctor?.verification_status === 'verified'
      ? p4.adminDoctors.statusLabels.verified
      : doctor?.verification_status === 'under_review'
        ? p4.adminDoctors.statusLabels.under_review
        : doctor?.verification_status === 'rejected'
          ? p4.adminDoctors.statusLabels.rejected
          : doctor?.verification_status === 'suspended'
            ? p4.adminDoctors.statusLabels.suspended
            : p4.adminDoctors.statusLabels.pending;

  return (
    <ProtectedRoute>
      <div className="bg-canvas pb-14">
        <PageHeader
          variant="crimson"
          maxWidth="max-w-4xl"
          kicker={p2.accountMenu.viewProfile}
          title={p2.profile.viewTitle}
          description={p2.profile.viewSubtitle}
          actions={
            <>
              <AppLink to="/profile/edit" variant="surface" size="sm">
                <Pencil className="h-4 w-4" aria-hidden="true" />
                <span>{p2.profile.editAction}</span>
              </AppLink>
              <AppLink to="/settings" variant="glass" size="sm">
                <Settings className="h-4 w-4" aria-hidden="true" />
                <span>{p2.profile.viewSettings}</span>
              </AppLink>
            </>
          }
        />

        <div className="mx-auto max-w-4xl space-y-6 px-4 pt-8 sm:px-6 lg:px-8">
          {/* Identity Summary Card */}
          <section
            aria-labelledby="profile-identity-heading"
            className="flex flex-col justify-between gap-5 rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)] sm:flex-row sm:items-center"
          >
            <div className="flex items-center gap-4">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border-strong bg-brand-soft text-xl font-bold text-brand-strong">
                {avatarUrl && avatarUrl.startsWith('https://') ? (
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{getInitials(displayName || 'SS')}</span>
                )}
              </div>
              <div className="min-w-0">
                <h2
                  id="profile-identity-heading"
                  className="truncate font-display text-xl font-bold text-ink"
                >
                  {displayName || p2.profile.notProvided}
                </h2>
                <p className="mt-0.5 truncate text-sm text-ink-secondary">
                  {user?.email ?? p2.profile.notProvided}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle px-2.5 py-1 font-medium text-ink-secondary">
                    <ShieldCheck className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    <span>{roleLabel}</span>
                  </span>
                  {completion.isComplete ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-success-soft px-2.5 py-1 font-semibold text-success">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{p2.dashboards.profileCompleteLabel}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-md bg-brand-soft px-2.5 py-1 font-semibold text-brand-strong tabular-nums">
                      {p2.dashboards.profileCompletion}: {completion.percent}%
                    </span>
                  )}
                </div>
                <p className="mt-2 text-xs text-ink-muted">{p2.profile.avatarViewNote}</p>
              </div>
            </div>
            <AppLink to="/profile/edit" variant="primary" size="md" className="w-fit shrink-0">
              <Pencil className="h-4 w-4" aria-hidden="true" />
              <span>{p2.profile.editAction}</span>
            </AppLink>
          </section>

          {/* Personal Information */}
          <section
            aria-labelledby="profile-personal-heading"
            className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <User className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2 id="profile-personal-heading" className="text-lg font-semibold text-ink">
                {p2.profile.personalHeading}
              </h2>
            </div>
            <dl className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <ProfileFieldRow
                label={p2.profile.displayName}
                value={profile?.display_name}
                fallback={p2.profile.notProvided}
              />
              <ProfileFieldRow
                label={p2.profile.email}
                value={user?.email}
                fallback={p2.profile.notProvided}
              />
              <ProfileFieldRow
                label={p2.profile.phone}
                value={profile?.phone}
                fallback={p2.profile.notProvided}
                mono
              />
              <ProfileFieldRow
                label={p2.profile.dateOfBirth}
                value={profile?.date_of_birth}
                fallback={p2.profile.notProvided}
                mono
              />
              <ProfileFieldRow
                label={p2.profile.preferredLanguage}
                value={languageLabel}
                fallback={p2.profile.notProvided}
              />
              <ProfileFieldRow
                label={p2.profile.accountRoleLabel}
                value={roleLabel}
                fallback={p2.profile.notProvided}
              />
            </dl>
          </section>

          {/* Location & Address */}
          <section
            aria-labelledby="profile-location-heading"
            className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-soft text-teal">
                <MapPin className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2 id="profile-location-heading" className="text-lg font-semibold text-ink">
                {p2.profile.locationHeading}
              </h2>
            </div>
            <dl className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <ProfileFieldRow
                label={p2.profile.province}
                value={profile?.province}
                fallback={p2.profile.notProvided}
              />
              <ProfileFieldRow
                label={p2.profile.district}
                value={profile?.district}
                fallback={p2.profile.notProvided}
              />
              <ProfileFieldRow
                label={p2.profile.municipality}
                value={profile?.municipality}
                fallback={p2.profile.notProvided}
              />
              <ProfileFieldRow
                label={p2.profile.address}
                value={profile?.address}
                fallback={p2.profile.notProvided}
              />
            </dl>
          </section>

          {/* Emergency Contact */}
          <section
            aria-labelledby="profile-emergency-heading"
            className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emergency-soft text-emergency">
                <PhoneCall className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2 id="profile-emergency-heading" className="text-lg font-semibold text-ink">
                {p2.profile.emergencyHeading}
              </h2>
            </div>
            <dl className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <ProfileFieldRow
                label={p2.profile.emergencyName}
                value={profile?.emergency_contact_name}
                fallback={p2.profile.notProvided}
              />
              <ProfileFieldRow
                label={p2.profile.emergencyPhone}
                value={profile?.emergency_contact_phone}
                fallback={p2.profile.notProvided}
                mono
              />
            </dl>
          </section>

          {/* Doctor Professional Profile (read-only) */}
          {roles.includes('doctor') ? (
            <section
              aria-labelledby="profile-doctor-heading"
              className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand">
                    <Stethoscope className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 id="profile-doctor-heading" className="text-lg font-semibold text-ink">
                      {p2.profile.doctorSectionTitle}
                    </h2>
                    <p className="text-xs text-ink-muted">{p2.profile.doctorDetailsViewNote}</p>
                  </div>
                </div>
                <AppLink to="/dashboard/doctor" variant="outline" size="sm">
                  {p2.accountMenu.doctorDashboard}
                </AppLink>
              </div>

              <dl className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <ProfileFieldRow
                  label={p2.profile.doctorFullName}
                  value={doctor?.full_name}
                  fallback={p2.profile.notProvided}
                />
                <ProfileFieldRow
                  label={p2.profile.specialization}
                  value={doctor?.specialization}
                  fallback={p2.profile.notProvided}
                />
                <ProfileFieldRow
                  label={p2.profile.qualifications}
                  value={doctor?.qualifications}
                  fallback={p2.profile.notProvided}
                />
                <ProfileFieldRow
                  label={p2.profile.registrationNumber}
                  value={doctor?.registration_number}
                  fallback={p2.profile.notProvided}
                  mono
                />
                <ProfileFieldRow
                  label={p2.profile.hospitalAffiliation}
                  value={doctor?.hospital_affiliation}
                  fallback={p2.profile.notProvided}
                />
                <ProfileFieldRow
                  label={p2.profile.availabilityStatus}
                  value={availabilityLabel}
                  fallback={p2.profile.notProvided}
                />
                <ProfileFieldRow
                  label={p2.profile.verificationStatusLabel}
                  value={verificationLabel}
                  fallback={p2.profile.notProvided}
                />
                <div className="sm:col-span-2">
                  <ProfileFieldRow
                    label={p2.profile.consultationInfo}
                    value={doctor?.consultation_info}
                    fallback={p2.profile.notProvided}
                  />
                </div>
              </dl>
            </section>
          ) : null}
        </div>
      </div>
    </ProtectedRoute>
  );
}
