import React, { useState } from 'react';
import { Calendar, ExternalLink, FileText, Lock, Plus, Upload } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  addMaternalMeasurement,
  addMaternalVisit,
  createPrivateMaternalDocUrl,
  uploadMaternalDocument,
} from '../../lib/maternalService';
import type {
  MaternalDocCategory,
  MaternalDocumentRecord,
  MaternalMeasurementRecord,
  MaternalVisitPhase,
  MaternalVisitRecord,
  PregnancyRecord,
} from '../../types/database';
import { AppLink, Button } from '../ui/Button';
import {
  getTodayDateKey,
  MATERNAL_INPUT_CLASS,
  MaternalAuthorBadge,
} from './MaternalShared';

interface MaternalVisitsTabProps {
  userId: string;
  phase: MaternalVisitPhase;
  activePregnancy: PregnancyRecord | null;
  visits: MaternalVisitRecord[];
  measurements: MaternalMeasurementRecord[];
  documents: MaternalDocumentRecord[];
  busy: boolean;
  schemaPending: boolean;
  setBusy: (busy: boolean) => void;
  onReload: () => Promise<void>;
}

export function MaternalVisitsTab({
  userId,
  phase,
  activePregnancy,
  visits,
  measurements,
  documents,
  busy,
  schemaPending,
  setBusy,
  onReload,
}: MaternalVisitsTabProps) {
  const { p6, pushToast } = useApp();

  const [visitDate, setVisitDate] = useState(getTodayDateKey());
  const [visitProvider, setVisitProvider] = useState('');
  const [visitFacility, setVisitFacility] = useState('');
  const [visitNotes, setVisitNotes] = useState('');
  const [visitInstructions, setVisitInstructions] = useState('');
  const [visitFollowUp, setVisitFollowUp] = useState('');

  const [measType, setMeasType] = useState('');
  const [measValue, setMeasValue] = useState('');
  const [measUnit, setMeasUnit] = useState('');
  const [measDate, setMeasDate] = useState(getTodayDateKey());

  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<MaternalDocCategory>('lab_report');
  const [docDate, setDocDate] = useState(getTodayDateKey());
  const [docFile, setDocFile] = useState<File | null>(null);
  const [readyDocLink, setReadyDocLink] = useState<{
    id: string;
    url: string;
    title: string;
  } | null>(null);

  const heading = phase === 'antenatal' ? p6.visits.antenatalHeading : p6.visits.postnatalHeading;
  const emptyText = phase === 'antenatal' ? p6.visits.emptyAntenatal : p6.visits.emptyPostnatal;

  const handleAddVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePregnancy) return;
    setBusy(true);
    const res = await addMaternalVisit({
      pregnancyId: activePregnancy.id,
      patientId: userId,
      visitPhase: phase,
      visitDate,
      providerName: visitProvider || undefined,
      facilityName: visitFacility || undefined,
      authorId: userId,
      authorRole: 'patient',
      notes: visitNotes || undefined,
      clinicianInstructions: visitInstructions || undefined,
      followUpDate: visitFollowUp || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    setVisitProvider('');
    setVisitFacility('');
    setVisitNotes('');
    setVisitInstructions('');
    setVisitFollowUp('');
    pushToast({ title: p6.toasts.visitSaved, tone: 'success' });
    await onReload();
  };

  const handleAddMeasurement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePregnancy) return;
    setBusy(true);
    const res = await addMaternalMeasurement({
      pregnancyId: activePregnancy.id,
      patientId: userId,
      measurementType: measType,
      measurementValue: measValue,
      unit: measUnit || undefined,
      recordedOn: measDate,
      authorId: userId,
      authorRole: 'patient',
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    setMeasType('');
    setMeasValue('');
    setMeasUnit('');
    pushToast({ title: p6.toasts.measurementSaved, tone: 'success' });
    await onReload();
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) return;
    setBusy(true);
    const res = await uploadMaternalDocument({
      patientId: userId,
      uploadedBy: userId,
      authorRole: 'patient',
      pregnancyId: activePregnancy?.id ?? null,
      docCategory,
      title: docTitle,
      documentDate: docDate,
      file: docFile,
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    setDocTitle('');
    setDocFile(null);
    pushToast({ title: p6.toasts.docUploaded, tone: 'success' });
    await onReload();
  };

  const handlePrepareSignedDoc = async (docId: string, storagePath: string, title: string) => {
    setBusy(true);
    const res = await createPrivateMaternalDocUrl({
      patientId: userId,
      documentId: docId,
      storagePath,
      action: 'viewed',
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    setReadyDocLink({ id: docId, url: res.data, title });
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-ink">{p6.visits.virtualHeading}</h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-muted">
              {p6.visits.virtualBody}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <AppLink to="/doctors" variant="primary" size="sm">
              {p6.visits.findDoctorsCta}
            </AppLink>
            <AppLink to="/appointments" variant="outline" size="sm">
              {p6.visits.appointmentsCta}
            </AppLink>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">{heading}</h2>
          {!activePregnancy ? (
            <p className="mt-3 text-sm text-ink-muted">{p6.visits.needProfileNotice}</p>
          ) : (
            <form onSubmit={(e) => void handleAddVisit(e)} className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium text-ink">
                  {p6.visits.fields.visitDate}
                  <input
                    type="date"
                    required
                    value={visitDate}
                    onChange={(e) => setVisitDate(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.visits.fields.followUpDate}
                  <input
                    type="date"
                    value={visitFollowUp}
                    onChange={(e) => setVisitFollowUp(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium text-ink">
                  {p6.visits.fields.providerName}
                  <input
                    type="text"
                    value={visitProvider}
                    onChange={(e) => setVisitProvider(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.visits.fields.facilityName}
                  <input
                    type="text"
                    value={visitFacility}
                    onChange={(e) => setVisitFacility(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
              </div>
              <label className="block text-sm font-medium text-ink">
                {p6.visits.fields.notes}
                <textarea
                  rows={2}
                  value={visitNotes}
                  onChange={(e) => setVisitNotes(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <label className="block text-sm font-medium text-ink">
                {p6.visits.fields.instructions}
                <textarea
                  rows={2}
                  value={visitInstructions}
                  onChange={(e) => setVisitInstructions(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <Button type="submit" disabled={busy || schemaPending}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {p6.visits.addVisitCta}
              </Button>
            </form>
          )}

          <div className="mt-6 space-y-3 border-t border-border pt-4">
            {visits.length === 0 ? (
              <p className="text-sm text-ink-muted">{emptyText}</p>
            ) : (
              visits.map((v) => (
                <article
                  key={v.id}
                  className="rounded-lg border border-border bg-surface-subtle p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{v.visit_date}</span>
                    <MaternalAuthorBadge role={v.author_role} />
                  </div>
                  {(v.provider_name || v.facility_name) && (
                    <p className="mt-1 text-xs text-ink-muted">
                      {[v.provider_name, v.facility_name].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  {v.notes && <p className="mt-2 text-sm text-ink-secondary">{v.notes}</p>}
                  {v.clinician_instructions && (
                    <p className="mt-2 text-sm font-medium text-ink">
                      {v.clinician_instructions}
                    </p>
                  )}
                  {v.follow_up_date && (
                    <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      {p6.timeline.followUp}: {v.follow_up_date}
                    </p>
                  )}
                </article>
              ))
            )}
          </div>
        </div>

        <div className="space-y-6">
          {phase === 'antenatal' && (
            <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
              <h2 className="text-lg font-semibold text-ink">{p6.visits.measurementsHeading}</h2>
              {!activePregnancy ? (
                <p className="mt-3 text-sm text-ink-muted">{p6.visits.needProfileNotice}</p>
              ) : (
                <form onSubmit={(e) => void handleAddMeasurement(e)} className="mt-4 space-y-3">
                  <label className="block text-sm font-medium text-ink">
                    {p6.visits.fields.measurementType}
                    <input
                      type="text"
                      required
                      value={measType}
                      onChange={(e) => setMeasType(e.target.value)}
                      className={MATERNAL_INPUT_CLASS}
                    />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block text-sm font-medium text-ink">
                      {p6.visits.fields.measurementValue}
                      <input
                        type="text"
                        required
                        value={measValue}
                        onChange={(e) => setMeasValue(e.target.value)}
                        className={MATERNAL_INPUT_CLASS}
                      />
                    </label>
                    <label className="block text-sm font-medium text-ink">
                      {p6.visits.fields.unit}
                      <input
                        type="text"
                        value={measUnit}
                        onChange={(e) => setMeasUnit(e.target.value)}
                        className={MATERNAL_INPUT_CLASS}
                      />
                    </label>
                    <label className="block text-sm font-medium text-ink">
                      {p6.visits.fields.recordedOn}
                      <input
                        type="date"
                        required
                        value={measDate}
                        onChange={(e) => setMeasDate(e.target.value)}
                        className={MATERNAL_INPUT_CLASS}
                      />
                    </label>
                  </div>
                  <Button type="submit" variant="secondary" disabled={busy || schemaPending}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {p6.visits.addMeasurementCta}
                  </Button>
                </form>
              )}

              <div className="mt-4 space-y-2 border-t border-border pt-4">
                {measurements.length === 0 ? (
                  <p className="text-sm text-ink-muted">{p6.visits.noMeasurements}</p>
                ) : (
                  measurements.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle px-3 py-2 text-sm"
                    >
                      <div>
                        <span className="font-medium text-ink">{m.measurement_type}:</span>{' '}
                        <span className="text-ink-secondary">
                          {m.measurement_value} {m.unit ?? ''}
                        </span>
                        <span className="ml-2 text-xs text-ink-muted">{m.recorded_on}</span>
                      </div>
                      <MaternalAuthorBadge role={m.author_role} />
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-ink">{p6.docs.heading}</h2>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
              <Lock className="h-3.5 w-3.5 shrink-0 text-teal" aria-hidden="true" />
              {p6.docs.privacyNote}
            </p>

            <form onSubmit={(e) => void handleUploadDoc(e)} className="mt-4 space-y-3">
              <label className="block text-sm font-medium text-ink">
                {p6.docs.titleLabel}
                <input
                  type="text"
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  className={MATERNAL_INPUT_CLASS}
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium text-ink">
                  {p6.docs.categoryLabel}
                  <select
                    value={docCategory}
                    onChange={(e) => setDocCategory(e.target.value as MaternalDocCategory)}
                    className={MATERNAL_INPUT_CLASS}
                  >
                    {(Object.keys(p6.docs.categories) as MaternalDocCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {p6.docs.categories[cat]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-medium text-ink">
                  {p6.docs.dateLabel}
                  <input
                    type="date"
                    required
                    value={docDate}
                    onChange={(e) => setDocDate(e.target.value)}
                    className={MATERNAL_INPUT_CLASS}
                  />
                </label>
              </div>
              <label className="block text-sm font-medium text-ink">
                {p6.docs.fileLabel}
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full text-sm text-ink-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand"
                />
              </label>
              <Button type="submit" disabled={busy || schemaPending || !docFile}>
                <Upload className="h-4 w-4" aria-hidden="true" />
                {busy ? p6.docs.uploading : p6.docs.uploadCta}
              </Button>
            </form>

            {readyDocLink && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal/30 bg-teal-soft p-3 text-sm">
                <span className="font-medium text-ink">{readyDocLink.title}</span>
                <div className="flex gap-2">
                  <a
                    href={readyDocLink.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-surface px-3 py-1.5 text-xs font-medium text-brand hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    {p6.docs.open}
                  </a>
                  <a
                    href={readyDocLink.url}
                    download
                    className="inline-flex items-center gap-1 rounded-lg bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:underline"
                  >
                    {p6.docs.download}
                  </a>
                </div>
              </div>
            )}

            <div className="mt-4 space-y-2 border-t border-border pt-4">
              {documents.length === 0 ? (
                <p className="text-sm text-ink-muted">{p6.docs.empty}</p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle p-3"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
                        <FileText className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                        <span className="truncate">{doc.title}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {p6.docs.categories[doc.doc_category]} · {doc.document_date} ·{' '}
                        {Math.max(1, Math.round(doc.file_size_bytes / 1024))} KB
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handlePrepareSignedDoc(doc.id, doc.storage_path, doc.title)}
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      {p6.docs.open}
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
