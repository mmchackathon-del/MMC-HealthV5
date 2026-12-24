import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Pencil } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import {
  evaluateProfileCompletionTransition,
  formatCompletionDate,
  getProfileCompletionDetails,
  readStoredProfileCompletion,
  writeStoredProfileCompletion,
  type ProfileCompletionField,
} from '../../utils/profileCompletion';
import { AppLink } from '../ui/Button';

const COMPLETION_EVENT = 'swasthyasetu:profile-completion-updated';

/**
 * Headless monitor mounted inside AppShell.
 * Watches the authenticated user's profile and triggers the congratulatory toast
 * strictly once when transitioning from incomplete (< 100%) to 100% complete.
 */
export function ProfileCompletionMonitor() {
  const { p2, pushToast } = useApp();
  const { user, account, accountStatus, configured } = useAuth();
  const toastCopyRef = useRef(p2.dashboards.profileCompleteToast);
  const lastHandledRef = useRef<string | null>(null);

  useEffect(() => {
    toastCopyRef.current = p2.dashboards.profileCompleteToast;
  }, [p2.dashboards.profileCompleteToast]);

  useEffect(() => {
    if (!configured || !user?.id || accountStatus !== 'ready' || !account?.profile) {
      if (!user?.id) {
        lastHandledRef.current = null;
      }
      return;
    }

    const { percent } = getProfileCompletionDetails(account.profile);
    const signature = `${user.id}:${percent}`;
    if (lastHandledRef.current === signature) {
      return;
    }
    lastHandledRef.current = signature;

    const previous = readStoredProfileCompletion(user.id);
    const { shouldNotify, nextState } = evaluateProfileCompletionTransition({
      previous,
      nextPercent: percent,
      nowIso: new Date().toISOString(),
    });

    // Persist synchronously before emitting toast so StrictMode/route transitions never double-fire
    writeStoredProfileCompletion(user.id, nextState);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(COMPLETION_EVENT, {
          detail: { userId: user.id, completedAt: nextState.completedAt },
        })
      );
    }

    if (shouldNotify) {
      pushToast({
        title: toastCopyRef.current,
        tone: 'success',
      });
    }
  }, [configured, user?.id, account?.profile, accountStatus, pushToast]);

  return null;
}

export function ProfileCompletionCard({ compact = false }: { compact?: boolean }) {
  const { language, p2 } = useApp();
  const { user, account } = useAuth();

  const details = useMemo(
    () => getProfileCompletionDetails(account?.profile ?? null),
    [account?.profile]
  );

  const [completedAt, setCompletedAt] = useState<string | null>(() =>
    readStoredProfileCompletion(user?.id)?.completedAt ?? null
  );

  useEffect(() => {
    setCompletedAt(readStoredProfileCompletion(user?.id)?.completedAt ?? null);
    if (typeof window === 'undefined') return;
    const handleUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; completedAt?: string | null }>).detail;
      if (detail?.userId === user?.id) {
        setCompletedAt(detail.completedAt ?? null);
      }
    };
    window.addEventListener(COMPLETION_EVENT, handleUpdate);
    return () => window.removeEventListener(COMPLETION_EVENT, handleUpdate);
  }, [user?.id]);

  const fieldLabels: Record<ProfileCompletionField, string> = useMemo(
    () => ({
      display_name: p2.profile.displayName,
      phone: p2.profile.phone,
      province: p2.profile.province,
      district: p2.profile.district,
      municipality: p2.profile.municipality,
      date_of_birth: p2.profile.dateOfBirth,
      emergency_contact_name: p2.profile.emergencyName,
      emergency_contact_phone: p2.profile.emergencyPhone,
    }),
    [p2.profile]
  );

  const formattedDate = formatCompletionDate(completedAt, language);
  const missingSummary = details.missingFields
    .slice(0, 3)
    .map((key) => fieldLabels[key])
    .join(', ');
  const extraMissingCount = Math.max(0, details.missingFields.length - 3);

  if (compact) {
    if (details.isComplete) {
      return (
        <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)]">
          <p className="text-xs font-medium text-ink-muted">{p2.dashboards.profileCompletion}</p>
          <div className="mt-2 flex items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-base font-semibold text-ink">
              {p2.dashboards.profileCompleteLabel}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            {p2.dashboards.profileCompleteSubtitle}
          </p>
        </div>
      );
    }

    return (
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)]">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-ink-muted">{p2.dashboards.profileCompletion}</p>
          <AppLink
            to="/profile/edit"
            className="text-xs font-semibold text-brand hover:underline"
          >
            {p2.profile.editAction}
          </AppLink>
        </div>
        <p className="mt-2 font-mono text-lg font-semibold text-brand tabular-nums">
          {details.percent}%
        </p>
        <div
          role="progressbar"
          aria-valuenow={details.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={p2.dashboards.profileCompletion}
          className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-surface-subtle"
        >
          <div
            className="h-full rounded-full bg-brand cc-transition"
            style={{ width: `${details.percent}%` }}
          />
        </div>
      </div>
    );
  }

  if (details.isComplete) {
    return (
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)] sm:flex-row sm:items-center lg:col-span-7 cc-transition">
        <div className="flex items-start gap-3.5">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success-soft text-success ring-1 ring-success/20"
            aria-hidden="true"
          >
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">
              {p2.dashboards.profileCompleteLabel}
            </h2>
            <p className="mt-0.5 text-sm text-ink-secondary">
              {p2.dashboards.profileCompleteSubtitle}
            </p>
            {formattedDate ? (
              <p className="mt-1 text-xs text-ink-muted tabular-nums">
                {p2.dashboards.profileCompletedOn} {formattedDate}
              </p>
            ) : null}
          </div>
        </div>
        <AppLink to="/profile" variant="outline" size="sm" className="w-fit shrink-0">
          <span>{p2.dashboards.viewProfileCta}</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </AppLink>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)] lg:col-span-7">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-ink">{p2.dashboards.profileCompletion}</span>
        <span className="font-mono text-sm font-semibold text-brand tabular-nums">
          {details.percent}%
        </span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={details.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={p2.dashboards.profileCompletion}
        className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle"
      >
        <div
          className="h-full rounded-full bg-brand cc-transition"
          style={{ width: `${details.percent}%` }}
        />
      </div>
      <div className="mt-3.5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 text-xs leading-relaxed text-ink-secondary">
          <p>{p2.dashboards.profileIncompleteHint}</p>
          {missingSummary ? (
            <p className="mt-0.5 text-ink-muted">
              <span className="font-medium text-ink-secondary">
                {p2.dashboards.profileMissingFieldsLabel}{' '}
              </span>
              {missingSummary}
              {extraMissingCount > 0 ? ` +${extraMissingCount}` : ''}
            </p>
          ) : null}
        </div>
        <AppLink to="/profile/edit" variant="outline" size="sm" className="w-fit shrink-0">
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{p2.dashboards.completeProfileCta}</span>
        </AppLink>
      </div>
    </div>
  );
}
