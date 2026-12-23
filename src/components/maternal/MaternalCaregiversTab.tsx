import React, { useState } from 'react';
import { Lock, Trash2, UserPlus } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  inviteCaregiver,
  revokeCaregiverInvitation,
  revokeCaregiverPermission,
} from '../../lib/maternalService';
import type {
  CaregiverInvitationRecord,
  CaregiverPermissionRecord,
  CaregiverPermissionScope,
  MaternalDocumentRecord,
} from '../../types/database';
import { ALL_CAREGIVER_SCOPES } from '../../utils/maternalUtils';
import { Button } from '../ui/Button';
import { MATERNAL_INPUT_CLASS } from './MaternalShared';

interface MaternalCaregiversTabProps {
  userId: string;
  maternalDocuments: MaternalDocumentRecord[];
  caregiverPermissions: CaregiverPermissionRecord[];
  caregiverInvitations: CaregiverInvitationRecord[];
  busy: boolean;
  schemaPending: boolean;
  setBusy: (busy: boolean) => void;
  onReload: () => Promise<void>;
}

export function MaternalCaregiversTab({
  userId,
  maternalDocuments,
  caregiverPermissions,
  caregiverInvitations,
  busy,
  schemaPending,
  setBusy,
  onReload,
}: MaternalCaregiversTabProps) {
  const { p6, pushToast } = useApp();

  const [cgEmail, setCgEmail] = useState('');
  const [cgLabel, setCgLabel] = useState('');
  const [cgRelationship, setCgRelationship] = useState('');
  const [cgScopes, setCgScopes] = useState<CaregiverPermissionScope[]>(['view_pregnancy_overview']);
  const [cgDocIds, setCgDocIds] = useState<string[]>([]);
  const [cgConsent, setCgConsent] = useState(false);

  const toggleScope = (scope: CaregiverPermissionScope) => {
    setCgScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]
    );
  };

  const toggleDocShare = (docId: string) => {
    setCgDocIds((prev) =>
      prev.includes(docId) ? prev.filter((item) => item !== docId) : [...prev, docId]
    );
  };

  const handleInviteCaregiver = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await inviteCaregiver({
      patientId: userId,
      invitedEmail: cgEmail,
      caregiverLabel: cgLabel,
      relationship: cgRelationship,
      allowedScopes: cgScopes,
      selectedDocumentIds: cgDocIds,
      guardianConsentConfirmed: cgConsent,
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    setCgEmail('');
    setCgLabel('');
    setCgRelationship('');
    setCgScopes(['view_pregnancy_overview']);
    setCgDocIds([]);
    setCgConsent(false);
    pushToast({ title: p6.toasts.inviteCreated, tone: 'success' });
    await onReload();
  };

  const handleRevokePermission = async (id: string) => {
    setBusy(true);
    const res = await revokeCaregiverPermission({ id, patientId: userId });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    pushToast({ title: p6.toasts.permissionRevoked, tone: 'info' });
    await onReload();
  };

  const handleRevokeInvite = async (id: string) => {
    setBusy(true);
    const res = await revokeCaregiverInvitation({ id, patientId: userId });
    setBusy(false);
    if (!res.ok) {
      pushToast({ title: p6.toasts.errorPrefix, description: res.error, tone: 'error' });
      return;
    }
    pushToast({ title: p6.toasts.inviteRevoked, tone: 'info' });
    await onReload();
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-xl border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-xl font-semibold text-ink">{p6.caregivers.inviteTitle}</h2>
        <p className="mt-1 text-sm text-ink-muted">{p6.caregivers.subtitle}</p>
        <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-surface-subtle p-3 text-xs text-ink-secondary">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" aria-hidden="true" />
          <span>{p6.caregivers.tokenNotice}</span>
        </p>

        <form onSubmit={(e) => void handleInviteCaregiver(e)} className="mt-4 space-y-4">
          <label className="block text-sm font-medium text-ink">
            {p6.caregivers.fields.email}
            <input
              type="email"
              required
              value={cgEmail}
              onChange={(e) => setCgEmail(e.target.value)}
              className={MATERNAL_INPUT_CLASS}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-ink">
              {p6.caregivers.fields.label}
              <input
                type="text"
                required
                value={cgLabel}
                onChange={(e) => setCgLabel(e.target.value)}
                className={MATERNAL_INPUT_CLASS}
              />
            </label>
            <label className="block text-sm font-medium text-ink">
              {p6.caregivers.fields.relationship}
              <input
                type="text"
                required
                value={cgRelationship}
                onChange={(e) => setCgRelationship(e.target.value)}
                className={MATERNAL_INPUT_CLASS}
              />
            </label>
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-ink">
              {p6.caregivers.scopesLabel}
            </legend>
            <div className="mt-2 space-y-2">
              {ALL_CAREGIVER_SCOPES.map((scope) => (
                <label key={scope} className="flex items-center gap-2.5 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={cgScopes.includes(scope)}
                    onChange={() => toggleScope(scope)}
                    className="h-4 w-4 rounded border-border accent-brand"
                  />
                  <span>{p6.caregivers.scopes[scope]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {cgScopes.includes('view_selected_documents') && (
            <fieldset className="rounded-lg border border-border bg-surface-subtle p-3">
              <legend className="px-1 text-xs font-semibold text-ink">
                {p6.caregivers.docsPickerLabel}
              </legend>
              {maternalDocuments.length === 0 ? (
                <p className="mt-1 text-xs text-ink-muted">{p6.caregivers.noDocsAvailable}</p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {maternalDocuments.map((doc) => (
                    <label key={doc.id} className="flex items-center gap-2 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={cgDocIds.includes(doc.id)}
                        onChange={() => toggleDocShare(doc.id)}
                        className="h-4 w-4 rounded border-border accent-brand"
                      />
                      <span>
                        {doc.title} ({doc.document_date})
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          )}

          <label className="flex items-start gap-2.5 text-sm text-ink">
            <input
              type="checkbox"
              checked={cgConsent}
              onChange={(e) => setCgConsent(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-border accent-brand"
            />
            <span>{p6.caregivers.consentCheckbox}</span>
          </label>

          <Button type="submit" disabled={busy || schemaPending}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {p6.caregivers.inviteCta}
          </Button>
        </form>
      </section>

      <section className="space-y-6">
        <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">
            {p6.caregivers.activePermissionsHeading}
          </h2>
          {caregiverPermissions.length === 0 ? (
            <p className="mt-3 text-sm text-ink-muted">{p6.caregivers.noPermissions}</p>
          ) : (
            <div className="mt-4 space-y-3">
              {caregiverPermissions.map((perm) => (
                <div
                  key={perm.id}
                  className="rounded-lg border border-border bg-surface-subtle p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">{perm.caregiver_label}</p>
                      <p className="text-xs text-ink-muted">{perm.relationship}</p>
                    </div>
                    {perm.is_active && !perm.revoked_at ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void handleRevokePermission(perm.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {p6.caregivers.revokeCta}
                      </Button>
                    ) : (
                      <span className="text-xs font-medium text-emergency">
                        {p6.labels.statusRevoked}
                      </span>
                    )}
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {perm.allowed_scopes.map((sc) => (
                      <li
                        key={sc}
                        className="rounded bg-surface px-2 py-0.5 text-xs text-ink-secondary border border-border"
                      >
                        {p6.caregivers.scopes[sc]}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-border bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">{p6.caregivers.invitationsHeading}</h2>
          {caregiverInvitations.length === 0 ? (
            <p className="mt-3 text-sm text-ink-muted">{p6.caregivers.noInvitations}</p>
          ) : (
            <div className="mt-4 space-y-3">
              {caregiverInvitations.map((inv) => (
                <div
                  key={inv.id}
                  className="rounded-lg border border-border bg-surface-subtle p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">{inv.caregiver_label}</p>
                      <p className="text-xs text-ink-muted">
                        {inv.invited_email} · {inv.relationship}
                      </p>
                    </div>
                    {inv.status === 'pending' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void handleRevokeInvite(inv.id)}
                      >
                        {p6.caregivers.revokeInviteCta}
                      </Button>
                    ) : (
                      <span className="text-xs font-medium text-ink-muted">{inv.status}</span>
                    )}
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {inv.allowed_scopes.map((sc) => (
                      <li
                        key={sc}
                        className="rounded bg-surface px-2 py-0.5 text-xs text-ink-secondary border border-border"
                      >
                        {p6.caregivers.scopes[sc]}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
