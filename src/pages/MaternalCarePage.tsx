import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Baby,
  BookOpen,
  HeartHandshake,
  HeartPulse,
  Lock,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  EMPTY_MATERNAL_WORKSPACE,
  fetchMaternalWorkspace,
  type MaternalWorkspaceData,
} from '../lib/maternalService';
import { AppLink, Button } from '../components/ui/Button';
import { EmptyState, LoadingState } from '../components/ui/Feedback';
import { MaternalSupportGraphic } from '../components/brand/HealthcareIllustrations';
import { MaternalCaregiversTab } from '../components/maternal/MaternalCaregiversTab';
import { MaternalEducationTab } from '../components/maternal/MaternalEducationTab';
import { MaternalNewbornTab } from '../components/maternal/MaternalNewbornTab';
import { MaternalOverviewTab } from '../components/maternal/MaternalOverviewTab';
import { MaternalVisitsTab } from '../components/maternal/MaternalVisitsTab';

type MaternalTab =
  | 'overview'
  | 'antenatal'
  | 'postnatal'
  | 'newborn'
  | 'caregivers'
  | 'education';

export function MaternalCarePage() {
  const { language, p6 } = useApp();
  const { user, configured } = useAuth();

  const [activeTab, setActiveTab] = useState<MaternalTab>(() => (user ? 'overview' : 'education'));
  const [workspace, setWorkspace] = useState<MaternalWorkspaceData>(EMPTY_MATERNAL_WORKSPACE);
  const [loading, setLoading] = useState(false);
  const [schemaPending, setSchemaPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadWorkspace = useCallback(async () => {
    if (!user || !configured) return;
    setLoading(true);
    setErrorMsg(null);
    const res = await fetchMaternalWorkspace(user.id);
    if (res.ok && res.data) {
      setWorkspace(res.data);
      setSchemaPending(false);
    } else if (res.code === 'schema_pending') {
      setSchemaPending(true);
      setWorkspace(EMPTY_MATERNAL_WORKSPACE);
    } else if (res.code !== 'not_configured') {
      setErrorMsg(res.error ?? 'Failed to load maternal care data.');
    }
    setLoading(false);
  }, [user, configured]);

  useEffect(() => {
    if (user) {
      setActiveTab('overview');
      void loadWorkspace();
    } else {
      setActiveTab('education');
      setWorkspace(EMPTY_MATERNAL_WORKSPACE);
    }
  }, [user, loadWorkspace]);

  const activePregnancy = useMemo(
    () =>
      workspace.pregnancyRecords.find((p) => p.status === 'active' || p.status === 'postnatal') ??
      workspace.pregnancyRecords[0] ??
      null,
    [workspace.pregnancyRecords]
  );

  const antenatalVisits = useMemo(
    () => workspace.maternalVisits.filter((v) => v.visit_phase === 'antenatal'),
    [workspace.maternalVisits]
  );
  const postnatalVisits = useMemo(
    () => workspace.maternalVisits.filter((v) => v.visit_phase === 'postnatal'),
    [workspace.maternalVisits]
  );

  const tabs: Array<{ id: MaternalTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: p6.tabs.overview, icon: <HeartPulse className="h-4 w-4" aria-hidden="true" /> },
    { id: 'antenatal', label: p6.tabs.antenatal, icon: <Stethoscope className="h-4 w-4" aria-hidden="true" /> },
    { id: 'postnatal', label: p6.tabs.postnatal, icon: <HeartHandshake className="h-4 w-4" aria-hidden="true" /> },
    { id: 'newborn', label: p6.tabs.newborn, icon: <Baby className="h-4 w-4" aria-hidden="true" /> },
    { id: 'caregivers', label: p6.tabs.caregivers, icon: <Users className="h-4 w-4" aria-hidden="true" /> },
    { id: 'education', label: p6.tabs.education, icon: <BookOpen className="h-4 w-4" aria-hidden="true" /> },
  ];

  return (
    <div className="bg-canvas pb-14">
      {/* Page Header */}
      <section className="border-b border-brand-strong/20 bg-gradient-to-br from-brand-strong via-brand to-emergency text-on-brand">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-lg bg-white/15 px-3 py-1 text-xs font-semibold text-white">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{p6.privacyBadge}</span>
              </div>
              <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-on-brand sm:text-4xl">
                {p6.pageTitle}
              </h1>
              <p className="mt-2.5 text-base leading-relaxed text-on-brand/90">
                {p6.pageSubtitle}
              </p>
            </div>
            <div className="hidden rounded-2xl bg-surface p-3 shadow-[var(--cc-shadow-md)] sm:block">
              <MaternalSupportGraphic className="shrink-0" />
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
        {/* Non-diagnostic & Emergency Safety Banner */}
        <section
          aria-label={p6.safetyBannerTitle}
          className="mb-6 flex flex-col gap-4 rounded-2xl border border-emergency/30 bg-emergency-soft p-4 shadow-[var(--cc-shadow-sm)] sm:flex-row sm:items-center sm:justify-between sm:p-5"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-emergency" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-emergency">{p6.safetyBannerTitle}</h2>
              <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink">{p6.safetyBannerBody}</p>
            </div>
          </div>
          <AppLink to="/emergency" variant="emergency" size="sm">
            <PhoneCall className="h-4 w-4" aria-hidden="true" />
            {p6.emergencyCta}
          </AppLink>
        </section>

        {/* Database Setup Status Notice (if applicable to signed-in users) */}
        {user && !configured && (
          <div className="mb-6 rounded-2xl border border-border bg-surface p-4 text-sm text-ink-secondary shadow-[var(--cc-shadow-sm)]">
            {p6.notConfiguredBody}
          </div>
        )}
        {user && schemaPending && (
          <div className="mb-6 rounded-2xl border border-warning/40 bg-warning-soft p-4 shadow-[var(--cc-shadow-sm)]">
            <h2 className="text-sm font-semibold text-ink">{p6.schemaPendingTitle}</h2>
            <p className="mt-1 text-sm text-ink-secondary">{p6.schemaPendingBody}</p>
          </div>
        )}
        {errorMsg && (
          <div className="mb-6 rounded-2xl border border-emergency/30 bg-emergency-soft p-4 text-sm text-emergency">
            {errorMsg}
          </div>
        )}

        {/* Accessible Scrollable Tab Bar */}
        <nav
          aria-label={p6.pageTitle}
          className="mb-6 flex gap-2 overflow-x-auto rounded-2xl border border-border bg-surface p-2 shadow-[var(--cc-shadow-sm)]"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold cursor-pointer cc-transition ${
                  active
                    ? 'bg-brand text-white shadow-xs'
                    : 'text-black hover:bg-surface-subtle'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

      {/* Tab Content */}
      {activeTab === 'education' ? (
        <MaternalEducationTab />
      ) : !user ? (
        <EmptyState
          icon={<Lock className="h-5 w-5" aria-hidden="true" />}
          title={p6.signInPromptTitle}
          description={p6.signInPromptBody}
          action={
            <div className="flex flex-wrap gap-3">
              <AppLink to="/signin" variant="primary" size="md">
                {p6.signInCta}
              </AppLink>
              <AppLink to="/register" variant="outline" size="md">
                {p6.registerCta}
              </AppLink>
              <Button variant="ghost" size="md" onClick={() => setActiveTab('education')}>
                {p6.tabs.education}
              </Button>
            </div>
          }
        />
      ) : loading ? (
        <LoadingState label={language === 'ne' ? 'लोड हुँदैछ...' : 'Loading private care space...'} />
      ) : activeTab === 'overview' ? (
        <MaternalOverviewTab
          userId={user.id}
          activePregnancy={activePregnancy}
          maternalVisits={workspace.maternalVisits}
          maternalDocuments={workspace.maternalDocuments}
          busy={busy}
          schemaPending={schemaPending}
          setBusy={setBusy}
          onReload={loadWorkspace}
        />
      ) : activeTab === 'antenatal' || activeTab === 'postnatal' ? (
        <MaternalVisitsTab
          userId={user.id}
          phase={activeTab}
          activePregnancy={activePregnancy}
          visits={activeTab === 'antenatal' ? antenatalVisits : postnatalVisits}
          measurements={workspace.maternalMeasurements}
          documents={workspace.maternalDocuments}
          busy={busy}
          schemaPending={schemaPending}
          setBusy={setBusy}
          onReload={loadWorkspace}
        />
      ) : activeTab === 'newborn' ? (
        <MaternalNewbornTab
          userId={user.id}
          activePregnancy={activePregnancy}
          newbornRecords={workspace.newbornRecords}
          newbornVisits={workspace.newbornVisits}
          busy={busy}
          schemaPending={schemaPending}
          setBusy={setBusy}
          onReload={loadWorkspace}
        />
      ) : (
        <MaternalCaregiversTab
          userId={user.id}
          maternalDocuments={workspace.maternalDocuments}
          caregiverPermissions={workspace.caregiverPermissions}
          caregiverInvitations={workspace.caregiverInvitations}
          busy={busy}
          schemaPending={schemaPending}
          setBusy={setBusy}
          onReload={loadWorkspace}
        />
      )}
      </div>
    </div>
  );
}
