import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { addNewbornVisit, createNewbornProfile } from '../../lib/maternalService';
import type {
  NewbornRecord,
  NewbornVisitRecord,
  NewbornVisitType,
  PregnancyRecord,
} from '../../types/database';
import { Button } from '../ui/Button';
import {
  getTodayDateKey,
  MATERNAL_INPUT_CLASS,
  MaternalAuthorBadge,
} from './MaternalShared';

interface MaternalNewbornTabProps {
  userId: string;
  activePregnancy: PregnancyRecord | null;
  newbornRecords: NewbornRecord[];
  newbornVisits: NewbornVisitRecord[];
  busy: boolean;
  schemaPending: boolean;
  setBusy: (busy: boolean) => void;
  onReload: () => Promise<void>;
}

export function MaternalNewbornTab({
  userId,
  activePregnancy,
  newbornRecords,
  newbornVisits,
  busy,
  schemaPending,
  setBusy,
  onReload,
}: MaternalNewbornTabProps) {
  const { p6, pushToast } = useApp();

  const [nbName, setNbName] = useState('');
  const [nbBirthDate, setNbBirthDate] = useState('');
  const [nbProvider, setNbProvider] = useState('');
  const [nbFacility, setNbFacility] = useState('');
  const [nbNotes, setNbNotes] = useState('');
  const [nbConsent, setNbConsent] = useState(false);

  const [nbVisitTargetId, setNbVisitTargetId] = useState('');
  const [nbVisitDate, setNbVisitDate] = useState(getTodayDateKey());
  const [nbVisitType, setNbVisitType] = useState<NewbornVisitType>('checkup');
  const [nbVisitProvider, setNbVisitProvider] = useState('');
  const [nbVisitSummary, setNbVisitSummary] = useState('');
  const [nbVisitMeas, setNbVisitMeas] = useState('');
  const [nbVisitInst, setNbVisitInst] = useState('');
  const [nbVisitNext, setNbVisitNext] = useState('');
  const [nbVisitRef, setNbVisitRef] = useState('');

  const handleCreateNewborn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await createNewbornProfile({
      patientId: userId,
      pregnancyId: activePregnancy?.id ?? null,
      displayName: nbName,
      birthDate: nbBirthDate,
      providerName: nbProvider || undefined,
      facilityName: nbFacility || undefined,
      birthNotes: nbNotes || undefined,
      guardianConsentConfirmed: nbConsent,
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    setNbName('');
    setNbBirthDate('');
    setNbProvider('');
    setNbFacility('');
    setNbNotes('');
    setNbConsent(false);
    pushToast({ title: p6.toasts.newbornSaved, tone: 'success' });
    await onReload();
  };

  const handleAddNewbornVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nbVisitTargetId) return;
    setBusy(true);
    const res = await addNewbornVisit({
      newbornId: nbVisitTargetId,
      patientId: userId,
      visitDate: nbVisitDate,
      visitType: nbVisitType,
      providerName: nbVisitProvider || undefined,
      authorId: userId,
      authorRole: 'patient',
      summary: nbVisitSummary || undefined,
      clinicianMeasurements: nbVisitMeas || undefined,
      clinicianInstructions: nbVisitInst || undefined,
      nextDueDate: nbVisitNext || undefined,
      referenceNote: nbVisitRef || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    setNbVisitSummary('');
    setNbVisitMeas('');
    setNbVisitInst('');
    setNbVisitNext('');
    setNbVisitRef('');
    pushToast({ title: p6.toasts.newbornVisitSaved, tone: 'success' });
    await onReload();
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-xl font-semibold text-ink">{p6.newborn.addProfileTitle}</h2>
        <p className="mt-1 text-sm text-ink-muted">{p6.newborn.subtitle}</p>
        <form onSubmit={(e) => void handleCreateNewborn(e)} className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-ink">
              {p6.newborn.fields.displayName}
              <input
                type="text"
                required
                value={nbName}
                onChange={(e) => setNbName(e.target.value)}
                className={MATERNAL_INPUT_CLASS}
              />
            </label>
            <label className="block text-sm font-medium text-ink">
              {p6.newborn.fields.birthDate}
              <input
                type="date"
                required
                value={nbBirthDate}
                onChange={(e) => setNbBirthDate(e.target.value)}
                className={MATERNAL_INPUT_CLASS}
              />
            </label>
            <label className="block text-sm font-medium text-ink">
              {p6.newborn.fields.providerName}
              <input
                type="text"
                value={nbProvider}
                onChange={(e) => setNbProvider(e.target.value)}
                className={MATERNAL_INPUT_CLASS}
              />
            </label>
            <label className="block text-sm font-medium text-ink">
              {p6.newborn.fields.facilityName}
              <input
                type="text"
                value={nbFacility}
                onChange={(e) => setNbFacility(e.target.value)}
                className={MATERNAL_INPUT_CLASS}
              />
            </label>
          </div>
          <label className="block text-sm font-medium text-ink">
            {p6.newborn.fields.birthNotes}
            <textarea
              rows={2}
              value={nbNotes}
              onChange={(e) => setNbNotes(e.target.value)}
              className={MATERNAL_INPUT_CLASS}
            />
          </label>
          <label className="flex items-start gap-2.5 text-sm text-ink">
            <input
              type="checkbox"
              checked={nbConsent}
              onChange={(e) => setNbConsent(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-border accent-brand"
            />
            <span>{p6.newborn.consentCheckbox}</span>
          </label>
          <Button type="submit" disabled={busy || schemaPending}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {p6.newborn.addProfileCta}
          </Button>
        </form>
      </section>

      <section className="space-y-4">
        <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">{p6.newborn.heading}</h2>
          {newbornRecords.length === 0 ? (
            <p className="mt-3 text-sm text-ink-muted">{p6.newborn.empty}</p>
          ) : (
            <div className="mt-4 space-y-4">
              {newbornRecords.map((nb) => {
                const nbVisits = newbornVisits.filter((v) => v.newborn_id === nb.id);
                return (
                  <article
                    key={nb.id}
                    className="rounded-lg border border-border bg-surface-subtle p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-ink">{nb.display_name}</h3>
                      <span className="text-xs text-ink-muted">{nb.birth_date}</span>
                    </div>
                    {(nb.provider_name || nb.facility_name) && (
                      <p className="mt-1 text-xs text-ink-muted">
                        {[nb.provider_name, nb.facility_name].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {nb.birth_notes && (
                      <p className="mt-2 text-sm text-ink-secondary">{nb.birth_notes}</p>
                    )}
                    <div className="mt-3 border-t border-border pt-3">
                      {nbVisits.length === 0 ? (
                        <p className="text-xs text-ink-muted">{p6.newborn.noVisits}</p>
                      ) : (
                        <ul className="space-y-2">
                          {nbVisits.map((v) => (
                            <li
                              key={v.id}
                              className="rounded border border-border bg-surface p-2.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-ink">
                                  {p6.newborn.visitTypes[v.visit_type]} · {v.visit_date}
                                </span>
                                <MaternalAuthorBadge role={v.author_role} />
                              </div>
                              {v.summary && <p className="mt-1 text-ink-secondary">{v.summary}</p>}
                              {v.clinician_measurements && (
                                <p className="mt-1 text-ink">{v.clinician_measurements}</p>
                              )}
                              {v.next_due_date && (
                                <p className="mt-1 text-brand">
                                  {p6.newborn.fields.nextDueDate}: {v.next_due_date}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {newbornRecords.length > 0 && (
          <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
            <h3 className="text-base font-semibold text-ink">{p6.newborn.logVisitTitle}</h3>
            <form onSubmit={(e) => void handleAddNewbornVisit(e)} className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium text-ink">
                  {p6.newborn.fields.displayName}
                  <select
                    required
                    value={nbVisitTargetId}
                    onChange={(e) => setNbVisitTargetId(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  >
                    <option value="">--</option>
                    {newbornRecords.map((nb) => (
                      <option key={nb.id} value={nb.id}>
                        {nb.display_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.newborn.fields.visitType}
                  <select
                    value={nbVisitType}
                    onChange={(e) => setNbVisitType(e.target.value as NewbornVisitType)}
                    className={MATERNAL_INPUT_CLASS}
                  >
                    {(Object.keys(p6.newborn.visitTypes) as NewbornVisitType[]).map((vt) => (
                      <option key={vt} value={vt}>
                        {p6.newborn.visitTypes[vt]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.newborn.fields.visitDate}
                  <input
                    type="date"
                    required
                    value={nbVisitDate}
                    onChange={(e) => setNbVisitDate(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.newborn.fields.nextDueDate}
                  <input
                    type="date"
                    value={nbVisitNext}
                    onChange={(e) => setNbVisitNext(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
              </div>
              <label className="block text-sm font-medium text-ink">
                {p6.newborn.fields.providerName}
                <input
                  type="text"
                  value={nbVisitProvider}
                  onChange={(e) => setNbVisitProvider(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <label className="block text-sm font-medium text-ink">
                {p6.newborn.fields.summary}
                <textarea
                  rows={2}
                  value={nbVisitSummary}
                  onChange={(e) => setNbVisitSummary(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <label className="block text-sm font-medium text-ink">
                {p6.newborn.fields.measurements}
                <input
                  type="text"
                  value={nbVisitMeas}
                  onChange={(e) => setNbVisitMeas(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <label className="block text-sm font-medium text-ink">
                {p6.newborn.fields.instructions}
                <input
                  type="text"
                  value={nbVisitInst}
                  onChange={(e) => setNbVisitInst(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <label className="block text-sm font-medium text-ink">
                {p6.newborn.fields.referenceNote}
                <input
                  type="text"
                  value={nbVisitRef}
                  onChange={(e) => setNbVisitRef(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <Button type="submit" disabled={busy || schemaPending || !nbVisitTargetId}>
                {p6.newborn.logVisitCta}
              </Button>
            </form>
          </div>
        )}
      </section>
    </div>
  );
}
