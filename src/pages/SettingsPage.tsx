import { Accessibility, ArrowRight, Compass, LogOut } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { upsertNotificationPreferences, upsertUserPreferences } from '../lib/authService';
import { AppLink, Button } from '../components/ui/Button';
import { SupabaseNotice } from '../components/shared/SupabaseNotice';
import { PageHeader } from '../components/shared/PageHeader';
import { getPhase2Copy } from '../i18n/phase2';

export function SettingsPage() {
  const {
    language,
    setLanguage,
    easyMode,
    setEasyMode,
    readAloudEnabled,
    setReadAloudEnabled,
    notificationPrefs,
    setNotificationPrefs,
    restartOnboarding,
    p2,
    t,
    navigate,
    pushToast,
  } = useApp();
  const { user, signOut } = useAuth();

  const syncPrefs = (overrides: {
    easy?: boolean;
    lang?: 'en' | 'ne';
    readAloud?: boolean;
  }) => {
    if (user) {
      void upsertUserPreferences({
        user_id: user.id,
        theme: 'light',
        accent_color: 'teal',
        easy_mode: overrides.easy ?? easyMode,
        preferred_language: overrides.lang ?? language,
        read_aloud_enabled: overrides.readAloud ?? readAloudEnabled,
      });
    }
    const nextLang = overrides.lang ?? language;
    pushToast({ title: getPhase2Copy(nextLang).settings.savedToast, tone: 'success' });
  };

  const toggleNotif = (key: keyof typeof notificationPrefs) => {
    const next = { ...notificationPrefs, [key]: !notificationPrefs[key] };
    setNotificationPrefs(next);
    if (user) {
      void upsertNotificationPreferences({
        user_id: user.id,
        email_updates: next.emailUpdates,
        appointment_reminders: next.appointmentReminders,
        medication_reminders: next.medicationReminders,
        maternal_updates: next.maternalUpdates,
        platform_announcements: next.platformAnnouncements,
      });
    }
  };

  return (
    <div className="bg-canvas pb-14">
      <PageHeader
        variant="crimson"
        maxWidth="max-w-4xl"
        kicker={p2.accountMenu.settings}
        title={p2.settings.title}
        description={p2.settings.subtitle}
      />

      <div className="mx-auto max-w-4xl px-4 pt-6 sm:px-6 lg:px-8">
        <div>
          <SupabaseNotice compact />
        </div>

        <p className="mt-4 text-xs text-ink-muted">{p2.settings.localPersistenceNote}</p>

        <div className="mt-6 space-y-6">
          {/* Easy Mode */}
          <section className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
                <Accessibility className="h-5 w-5 text-brand" aria-hidden="true" />
                <span>{p2.settings.easyModeSection}</span>
              </h2>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
                {p2.settings.easyModeDesc}
              </p>
            </div>
            <button
              type="button"
              aria-pressed={easyMode}
              onClick={() => {
                const next = !easyMode;
                setEasyMode(next);
                syncPrefs({ easy: next });
              }}
              className={`min-h-11 shrink-0 rounded-xl border px-4 text-sm font-semibold cursor-pointer cc-transition ${
                easyMode
                  ? 'border-brand bg-brand text-white'
                  : 'border-border-strong bg-white text-black hover:bg-surface-subtle'
              }`}
            >
              {easyMode ? p2.settings.easyModeOn : p2.settings.easyModeOff}
            </button>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={readAloudEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setReadAloudEnabled(next);
                  syncPrefs({ readAloud: next });
                }}
                className="h-4 w-4 accent-brand"
              />
              <span>{p2.settings.readAloudLabel}</span>
            </label>
            <AppLink to="/easy-mode" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
              <span>{p2.settings.openEasyModePage}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </AppLink>
          </div>
        </section>

        {/* Language */}
        <section className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
          <h2 className="text-lg font-semibold text-ink">{p2.settings.languageSection}</h2>
          <div className="mt-3 grid max-w-sm grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={language === 'en'}
              onClick={() => {
                setLanguage('en');
                syncPrefs({ lang: 'en' });
              }}
              className={`min-h-11 rounded-xl border px-3 text-sm font-semibold cursor-pointer cc-transition ${
                language === 'en'
                  ? 'border-brand bg-brand-soft text-brand-strong'
                  : 'border-border-strong bg-white text-black hover:bg-surface-subtle'
              }`}
            >
              {t.common.english}
            </button>
            <button
              type="button"
              aria-pressed={language === 'ne'}
              onClick={() => {
                setLanguage('ne');
                syncPrefs({ lang: 'ne' });
              }}
              className={`min-h-11 rounded-xl border px-3 text-sm font-semibold cursor-pointer cc-transition ${
                language === 'ne'
                  ? 'border-brand bg-brand-soft text-brand-strong'
                  : 'border-border-strong bg-white text-black hover:bg-surface-subtle'
              }`}
            >
              {t.common.nepali}
            </button>
          </div>
        </section>

        {/* Notifications */}
        <section className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
          <h2 className="text-lg font-semibold text-ink">{p2.settings.notificationsSection}</h2>
          <div className="mt-4 divide-y divide-border">
            {(
              [
                ['emailUpdates', p2.settings.notifEmail],
                ['appointmentReminders', p2.settings.notifAppointments],
                ['medicationReminders', p2.settings.notifMedications],
                ['maternalUpdates', p2.settings.notifMaternal],
                ['platformAnnouncements', p2.settings.notifAnnouncements],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex min-h-12 cursor-pointer items-center justify-between gap-4 py-2 text-sm text-ink">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={notificationPrefs[key]}
                  onChange={() => toggleNotif(key)}
                  className="h-5 w-5 accent-brand"
                />
              </label>
            ))}
          </div>
        </section>

        {/* Privacy, Security & Onboarding */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
            <h2 className="text-base font-semibold text-ink">{p2.settings.privacySection}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">{p2.settings.privacyBody}</p>
          </div>
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
            <h2 className="text-base font-semibold text-ink">{p2.settings.securitySection}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">{p2.settings.securityBody}</p>
          </div>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface p-6 shadow-[var(--cc-shadow-sm)]">
          <div className="flex items-center gap-2.5">
            <Compass className="h-5 w-5 text-brand" aria-hidden="true" />
            <span className="text-sm font-medium text-ink">{p2.settings.onboardingRow}</span>
          </div>
          <Button variant="outline" size="sm" onClick={restartOnboarding}>
            {p2.settings.restartOnboarding}
          </Button>
        </section>

        <section className="flex flex-wrap items-center gap-3 pt-2">
          <AppLink to="/profile/edit" variant="outline" size="md">
            {p2.accountMenu.editProfile}
          </AppLink>
          <AppLink to="/help" variant="outline" size="md">
            {t.nav.help}
          </AppLink>
          <AppLink to="/contact" variant="outline" size="md">
            {t.nav.contact}
          </AppLink>
          {user ? (
            <Button
              variant="emergency"
              size="md"
              onClick={async () => {
                await signOut();
                navigate('/');
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{p2.accountMenu.signOut}</span>
            </Button>
          ) : null}
        </section>
      </div>
      </div>
    </div>
  );
}
