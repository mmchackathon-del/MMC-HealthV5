import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  deactivatePregnancyProfile,
  savePregnancyProfile,
} from '../../lib/maternalService';
import type {
  MaternalDocumentRecord,
  MaternalVisitRecord,
  PregnancyRecord,
  PregnancyStatus,
} from '../../types/database';
import {
  buildMaternalTimeline,
  calculateEstimatedPregnancyWeek,
} from '../../utils/maternalUtils';
import { Button } from '../ui/Button';
import {
  getTodayDateKey,
  MATERNAL_INPUT_CLASS,
  MaternalAuthorBadge,
} from './MaternalShared';

interface MaternalOverviewTabProps {
  userId: string;
  activePregnancy: PregnancyRecord | null;
  maternalVisits: MaternalVisitRecord[];
  maternalDocuments: MaternalDocumentRecord[];
  busy: boolean;
  schemaPending: boolean;
  setBusy: (busy: boolean) => void;
  onReload: () => Promise<void>;
}

export function MaternalOverviewTab({
  userId,
  activePregnancy,
  maternalVisits,
  maternalDocuments,
  busy,
  schemaPending,
  setBusy,
  onReload,
}: MaternalOverviewTabProps) {
  const { p6, pushToast } = useApp();

  const [showProfileForm, setShowProfileForm] = useState(false);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profileStatus, setProfileStatus] = useState<PregnancyStatus>('active');
  const [startDate, setStartDate] = useState('');
  const [estDueDate, setEstDueDate] = useState('');
  const [clinicianDueDate, setClinicianDueDate] = useState('');
  const [providerName, setProviderName] = useState('');
  const [facilityName, setFacilityName] = useState('');
  const [allergies, setAllergies] = useState('');
  const [relevantHistory, setRelevantHistory] = useState('');
  const [emergContactName, setEmergContactName] = useState('');
  const [emergContactPhone, setEmergContactPhone] = useState('');

  const [deactivateTargetId, setDeactivateTargetId] = useState<string | null>(null);
  const [deactivateReason, setDeactivateReason] = useState('');

  const weekEstimate = useMemo(() => {
    if (!activePregnancy || activePregnancy.status === 'deactivated') return null;
    return calculateEstimatedPregnancyWeek({
      pregnancyStartDate: activePregnancy.pregnancy_start_date,
      estimatedDueDate: activePregnancy.estimated_due_date,
      clinicianConfirmedDueDate: activePregnancy.clinician_confirmed_due_date,
      todayDateKey: getTodayDateKey(),
    });
  }, [activePregnancy]);

  const timelineEntries = useMemo(
    () =>
      buildMaternalTimeline({
        pregnancy: activePregnancy,
        visits: maternalVisits,
        documents: maternalDocuments,
        labels: {
          profileCreated: p6.timeline.profileCreated,
          estimatedDue: p6.timeline.estimatedDue,
          clinicianDue: p6.timeline.clinicianDue,
          antenatalVisit: p6.timeline.antenatalVisit,
          postnatalVisit: p6.timeline.postnatalVisit,
          appointment: p6.timeline.appointment,
          document: p6.timeline.document,
          followUp: p6.timeline.followUp,
        },
      }),
    [activePregnancy, maternalVisits, maternalDocuments, p6.timeline]
  );

  const statusLabel = (status: PregnancyStatus) => {
    switch (status) {
      case 'active':
        return p6.labels.statusActive;
      case 'postnatal':
        return p6.labels.statusPostnatal;
      case 'completed':
        return p6.labels.statusCompleted;
      default:
        return p6.labels.statusDeactivated;
    }
  };

  const openEditProfile = () => {
    if (activePregnancy) {
      setEditingProfileId(activePregnancy.id);
      setProfileStatus(activePregnancy.status);
      setStartDate(activePregnancy.pregnancy_start_date ?? '');
      setEstDueDate(activePregnancy.estimated_due_date ?? '');
      setClinicianDueDate(activePregnancy.clinician_confirmed_due_date ?? '');
      setProviderName(activePregnancy.provider_name ?? '');
      setFacilityName(activePregnancy.facility_name ?? '');
      setAllergies(activePregnancy.allergies ?? '');
      setRelevantHistory(activePregnancy.relevant_history ?? '');
      setEmergContactName(activePregnancy.emergency_contact_name ?? '');
      setEmergContactPhone(activePregnancy.emergency_contact_phone ?? '');
    } else {
      setEditingProfileId(null);
      setProfileStatus('active');
      setStartDate('');
      setEstDueDate('');
      setClinicianDueDate('');
      setProviderName('');
      setFacilityName('');
      setAllergies('');
      setRelevantHistory('');
      setEmergContactName('');
      setEmergContactPhone('');
    }
    setShowProfileForm(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await savePregnancyProfile({
      id: editingProfileId,
      patientId: userId,
      status: profileStatus,
      pregnancyStartDate: startDate || undefined,
      estimatedDueDate: estDueDate || undefined,
      clinicianConfirmedDueDate: clinicianDueDate || undefined,
      providerName: providerName || undefined,
      facilityName: facilityName || undefined,
      allergies: allergies || undefined,
      relevantHistory: relevantHistory || undefined,
      emergencyContactName: emergContactName || undefined,
      emergencyContactPhone: emergContactPhone || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    setShowProfileForm(false);
    pushToast({ title: p6.toasts.profileSaved, tone: 'success' });
    await onReload();
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTargetId) return;
    setBusy(true);
    const res = await deactivatePregnancyProfile({
      id: deactivateTargetId,
      patientId: userId,
      reason: deactivateReason || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    setDeactivateTargetId(null);
    setDeactivateReason('');
    pushToast({ title: p6.toasts.profileDeactivated, tone: 'info' });
    await onReload();
  };

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {/* Pregnancy Profile Card */}
      <div className="space-y-6 lg:col-span-2">
        <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-ink">{p6.profile.heading}</h2>
              <p className="mt-1 max-w-xl text-sm text-ink-muted">{p6.profile.optionalNotice}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={openEditProfile} disabled={schemaPending}>
                {activePregnancy ? p6.profile.editCta : p6.profile.createCta}
              </Button>
              {activePregnancy && activePregnancy.status !== 'deactivated' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDeactivateTargetId(activePregnancy.id)}
                  disabled={schemaPending}
                >
                  {p6.profile.deactivateCta}
                </Button>
              )}
            </div>
          </div>

          {weekEstimate && (
            <div className="mt-5 rounded-xl border border-teal/30 bg-teal-soft p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-teal">
                {p6.labels.estimatedWeekTitle}
              </p>
              <p className="mt-1 text-2xl font-bold text-ink">
                {p6.labels.weekPrefix} {weekEstimate.week}, {weekEstimate.day}{' '}
                {p6.labels.daySuffix}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                {weekEstimate.basis === 'clinician_due_date'
                  ? p6.labels.basisClinicianDueDate
                  : weekEstimate.basis === 'start_date'
                    ? p6.labels.basisStartDate
                    : p6.labels.basisDueDate}
                {' · '}
                <span className="font-medium">{p6.labels.estimateOnly}</span>
              </p>
            </div>
          )}

          {activePregnancy ? (
            <dl className="mt-5 grid gap-4 border-t border-border pt-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-ink-muted">{p6.profile.fields.status}</dt>
                <dd className="mt-0.5 font-medium text-ink">
                  {statusLabel(activePregnancy.status)}
                </dd>
              </div>
              {activePregnancy.pregnancy_start_date && (
                <div>
                  <dt className="text-ink-muted">{p6.profile.fields.startDate}</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {activePregnancy.pregnancy_start_date}
                  </dd>
                </div>
              )}
              {activePregnancy.estimated_due_date && (
                <div>
                  <dt className="text-ink-muted">{p6.profile.fields.estimatedDueDate}</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {activePregnancy.estimated_due_date}
                  </dd>
                </div>
              )}
              {activePregnancy.clinician_confirmed_due_date && (
                <div>
                  <dt className="text-ink-muted">{p6.profile.fields.clinicianDueDate}</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {activePregnancy.clinician_confirmed_due_date}
                  </dd>
                </div>
              )}
              {(activePregnancy.provider_name || activePregnancy.facility_name) && (
                <div>
                  <dt className="text-ink-muted">{p6.profile.fields.providerName}</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {[activePregnancy.provider_name, activePregnancy.facility_name]
                      .filter(Boolean)
                      .join(' · ')}
                  </dd>
                </div>
              )}
              {(activePregnancy.emergency_contact_name ||
                activePregnancy.emergency_contact_phone) && (
                <div>
                  <dt className="text-ink-muted">{p6.profile.fields.emergencyContactName}</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {[
                      activePregnancy.emergency_contact_name,
                      activePregnancy.emergency_contact_phone,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </dd>
                </div>
              )}
              {activePregnancy.allergies && (
                <div className="sm:col-span-2">
                  <dt className="text-ink-muted">{p6.profile.fields.allergies}</dt>
                  <dd className="mt-0.5 text-ink">{activePregnancy.allergies}</dd>
                </div>
              )}
              {activePregnancy.relevant_history && (
                <div className="sm:col-span-2">
                  <dt className="text-ink-muted">{p6.profile.fields.relevantHistory}</dt>
                  <dd className="mt-0.5 text-ink">{activePregnancy.relevant_history}</dd>
                </div>
              )}
            </dl>
          ) : (
            <div className="mt-5 rounded-lg border border-dashed border-border p-5 text-sm text-ink-muted">
              <p className="font-medium text-ink">{p6.profile.emptyTitle}</p>
              <p className="mt-1">{p6.profile.emptyBody}</p>
            </div>
          )}

          {showProfileForm && (
            <form
              onSubmit={(e) => void handleSaveProfile(e)}
              className="mt-6 space-y-4 border-t border-border pt-5"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium text-ink">
                  {p6.profile.fields.status}
                  <select
                    value={profileStatus}
                    onChange={(e) => setProfileStatus(e.target.value as PregnancyStatus)}
                    className={MATERNAL_INPUT_CLASS}
                  >
                    <option value="active">{p6.labels.statusActive}</option>
                    <option value="postnatal">{p6.labels.statusPostnatal}</option>
                    <option value="completed">{p6.labels.statusCompleted}</option>
                  </select>
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.profile.fields.startDate}
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.profile.fields.estimatedDueDate}
                  <input
                    type="date"
                    value={estDueDate}
                    onChange={(e) => setEstDueDate(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.profile.fields.clinicianDueDate}
                  <input
                    type="date"
                    value={clinicianDueDate}
                    onChange={(e) => setClinicianDueDate(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.profile.fields.providerName}
                  <input
                    type="text"
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.profile.fields.facilityName}
                  <input
                    type="text"
                    value={facilityName}
                    onChange={(e) => setFacilityName(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.profile.fields.emergencyContactName}
                  <input
                    type="text"
                    value={emergContactName}
                    onChange={(e) => setEmergContactName(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.profile.fields.emergencyContactPhone}
                  <input
                    type="tel"
                    value={emergContactPhone}
                    onChange={(e) => setEmergContactPhone(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
              </div>
              <label className="block text-sm font-medium text-ink">
                {p6.profile.fields.allergies}
                <textarea
                  rows={2}
                  value={allergies}
                  onChange={(e) => setAllergies(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <label className="block text-sm font-medium text-ink">
                {p6.profile.fields.relevantHistory}
                <textarea
                  rows={2}
                  value={relevantHistory}
                  onChange={(e) => setRelevantHistory(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy}>
                  {p6.profile.save}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowProfileForm(false)}
                >
                  {p6.profile.cancel}
                </Button>
              </div>
            </form>
          )}

          {deactivateTargetId && (
            <div className="mt-5 rounded-xl border border-emergency/30 bg-emergency-soft p-4">
              <h3 className="text-sm font-semibold text-emergency">
                {p6.profile.deactivateConfirmTitle}
              </h3>
              <p className="mt-1 text-sm text-ink">{p6.profile.deactivateConfirmBody}</p>
              <label className="mt-3 block text-sm font-medium text-ink">
                {p6.profile.deactivateReasonLabel}
                <input
                  type="text"
                  value={deactivateReason}
                  onChange={(e) => setDeactivateReason(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="emergency"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleConfirmDeactivate()}
                >
                  {p6.profile.confirmDeactivate}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDeactivateTargetId(null)}
                >
                  {p6.profile.cancel}
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Timeline Sidebar */}
      <aside className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-ink">{p6.timeline.heading}</h2>
        {timelineEntries.length === 0 ? (
          <p className="mt-3 text-sm text-ink-muted">{p6.timeline.empty}</p>
        ) : (
          <ol className="mt-4 space-y-4 border-l-2 border-border pl-4">
            {timelineEntries.map((item) => (
              <li key={item.id} className="relative">
                <span
                  className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-brand"
                  aria-hidden="true"
                />
                <p className="text-xs font-medium text-ink-muted">{item.date}</p>
                <p className="text-sm font-semibold text-ink">{item.title}</p>
                {item.subtitle && (
                  <p className="mt-0.5 text-xs text-ink-secondary">{item.subtitle}</p>
                )}
                <div className="mt-1">
                  <MaternalAuthorBadge role={item.authorRole} />
                </div>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}
