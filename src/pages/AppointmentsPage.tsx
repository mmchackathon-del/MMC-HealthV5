import { useEffect, useMemo, useState } from 'react';
import { Bell, Calendar, Check, Stethoscope, Video } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import {
  fetchMyAppointments,
  transitionAppointmentStatus,
} from '../lib/doctorAppointmentService';
import type {
  AppointmentRecord,
  AppointmentStatus,
} from '../types/database';
import { getAppointmentStatusBadgeTone } from '../utils/appointmentUtils';
import { formatKathmanduDateTime } from '../utils/kathmanduTime';
import { AppLink, Button } from '../components/ui/Button';
import { LoadingState } from '../components/ui/Feedback';
import { AccessibleModal } from '../components/ui/Overlay';
import { PageHeader } from '../components/shared/PageHeader';
import { ProtectedRoute } from '../components/shared/ProtectedRoute';

export function AppointmentsPage() {
  const { p4, p7, language, pushToast } = useApp();
  const { user } = useAuth();
  const { notifications, markRead, openNotification } = useNotifications();
  const [loading, setLoading] = useState(true);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [schemaPending, setSchemaPending] = useState(false);

  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [statusFilter, setStatusFilter] = useState<'' | AppointmentStatus>('');
  const [cancelTarget, setCancelTarget] = useState<AppointmentRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [acting, setActing] = useState(false);

  const loadData = async () => {
    setLoading(true);
    const apptRes = await fetchMyAppointments();
    if (apptRes.ok && apptRes.data) {
      setAppointments(apptRes.data);
      setSchemaPending(false);
    } else if (apptRes.code === 'schema_pending') {
      setAppointments([]);
      setSchemaPending(true);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!user) return;
    void loadData();
  }, [user]);

  const filtered = useMemo(() => {
    const nowMs = Date.now();
    return appointments.filter((appt) => {
      const isPast =
        Date.parse(appt.scheduled_end) < nowMs ||
        appt.status === 'completed' ||
        appt.status === 'cancelled' ||
        appt.status === 'rejected';
      if (tab === 'upcoming' && isPast) return false;
      if (tab === 'past' && !isPast) return false;
      if (statusFilter && appt.status !== statusFilter) return false;
      return true;
    });
  }, [appointments, tab, statusFilter]);

  const handleQuickAction = async (
    appt: AppointmentRecord,
    nextStatus: AppointmentStatus,
    note?: string
  ) => {
    setActing(true);
    const res = await transitionAppointmentStatus({
      appointmentId: appt.id,
      newStatus: nextStatus,
      note,
    });
    setActing(false);
    setCancelTarget(null);
    setCancelReason('');
    if (!res.ok) {
      pushToast({ title: res.error ?? 'Action failed.', tone: 'error' });
      return;
    }
    pushToast({ title: `Appointment ${nextStatus}.`, tone: 'success' });
    await loadData();
  };

  const handleMarkRead = async (id: string) => {
    await markRead(id);
  };

  return (
    <ProtectedRoute>
      <div className="bg-canvas pb-14">
        <PageHeader
          variant="crimson"
          maxWidth="max-w-6xl"
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          kicker={p4.appointments.eyebrow}
          title={p4.appointments.title}
          description={p4.appointments.subtitle}
          actions={
            <AppLink to="/doctors" variant="surface" size="md">
              <Stethoscope className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{p4.appointments.findDoctorsCta}</span>
            </AppLink>
          }
        />

        <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 lg:px-8">
          {schemaPending ? (
            <div role="status" className="mb-6 rounded-2xl border border-brand/30 bg-brand-soft p-4 text-sm text-ink shadow-[var(--cc-shadow-sm)]">
              {p4.directory.schemaPendingNotice}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <section className="lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-xl border border-border bg-surface p-1 shadow-[var(--cc-shadow-sm)]" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'upcoming'}
                    onClick={() => setTab('upcoming')}
                    className={`min-h-9 rounded-lg px-4 text-sm font-semibold cursor-pointer cc-transition ${
                      tab === 'upcoming' ? 'bg-brand text-white shadow-xs' : 'text-black hover:bg-surface-subtle'
                    }`}
                  >
                    {p4.appointments.upcomingTab}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'past'}
                    onClick={() => setTab('past')}
                    className={`min-h-9 rounded-lg px-4 text-sm font-semibold cursor-pointer cc-transition ${
                      tab === 'past' ? 'bg-brand text-white shadow-xs' : 'text-black hover:bg-surface-subtle'
                    }`}
                  >
                    {p4.appointments.pastTab}
                  </button>
                </div>

                <select
                  aria-label={p4.appointments.statusFilterLabel}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as '' | AppointmentStatus)}
                  className="min-h-10 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink"
                >
                  <option value="">{p4.appointments.allStatuses}</option>
                  {(['pending', 'confirmed', 'rescheduled', 'completed', 'cancelled', 'rejected'] as const).map(
                    (s) => (
                      <option key={s} value={s}>
                        {p4.appointments.statusLabels[s]}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="mt-5">
                {loading ? (
                  <LoadingState label="Loading appointments..." />
                ) : filtered.length === 0 ? (
                  <div className="rounded-2xl border border-border bg-surface p-8 text-center shadow-[var(--cc-shadow-sm)]">
                    <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-brand-soft text-brand">
                      <Calendar className="h-6 w-6" aria-hidden="true" />
                    </span>
                    <h2 className="mt-4 text-lg font-semibold text-ink">{p4.appointments.emptyTitle}</h2>
                    <p className="mt-1.5 text-sm text-ink-muted">{p4.appointments.emptyBody}</p>
                  </div>
                ) : (
                <div className="space-y-4">
                  {filtered.map((appt) => {
                    const isDoctorActor = user?.id === appt.doctor_id;
                    const canCancel =
                      appt.status === 'pending' ||
                      appt.status === 'confirmed' ||
                      appt.status === 'rescheduled';

                    return (
                      <article
                        key={appt.id}
                        className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)] hover:border-brand/35 hover:shadow-[var(--cc-shadow-md)] cc-transition"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="font-mono text-xs text-ink-muted">{appt.reference_code}</p>
                            <h2 className="mt-1 text-lg font-semibold text-ink">
                              {isDoctorActor
                                ? (appt.patient_profile?.display_name ?? 'Patient')
                                : (appt.doctor_profile?.full_name ?? 'Verified Clinician')}
                            </h2>
                            <p className="mt-1 text-sm font-medium text-brand tabular-nums">
                              {formatKathmanduDateTime(appt.scheduled_start, language)}
                            </p>
                          </div>
                          <span
                            className={`inline-flex rounded-md border px-2.5 py-1 text-xs font-semibold ${getAppointmentStatusBadgeTone(
                              appt.status
                            )}`}
                          >
                            {p4.appointments.statusLabels[appt.status]}
                          </span>
                        </div>

                        {appt.appointment_type === 'remote' ? (
                          <p className="mt-3 flex items-center gap-1.5 text-xs text-teal">
                            <Video className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{p4.appointments.remoteNotice}</span>
                          </p>
                        ) : null}

                        <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                          <AppLink to={`/appointments/${appt.id}`} variant="primary" size="sm">
                            {p4.appointments.viewDetails}
                          </AppLink>
                          {isDoctorActor && (appt.status === 'pending' || appt.status === 'rescheduled') ? (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={acting}
                                onClick={() => handleQuickAction(appt, 'confirmed', 'Accepted by doctor')}
                              >
                                {p4.appointments.acceptButton}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={acting}
                                onClick={() => handleQuickAction(appt, 'rejected', 'Slot unavailable')}
                              >
                                {p4.appointments.rejectButton}
                              </Button>
                            </>
                          ) : null}
                          {canCancel ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setCancelTarget(appt)}
                            >
                              {p4.appointments.cancelButton}
                            </Button>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Notifications Panel */}
          <aside className="lg:col-span-4">
            <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--cc-shadow-sm)]">
              <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
                <Bell className="h-4 w-4 text-brand" aria-hidden="true" />
                <span>{p4.appointments.notificationsHeading}</span>
              </h2>
              {notifications.length === 0 ? (
                <p className="mt-3 text-sm text-ink-muted">{p4.appointments.notificationsEmpty}</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {notifications.slice(0, 8).map((n) => (
                    <li
                      key={n.id}
                      className={`rounded-lg border p-3 text-xs ${
                        n.read_at ? 'border-border bg-canvas' : 'border-brand/35 bg-brand-soft/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void openNotification(n)}
                        className="w-full text-left cursor-pointer"
                      >
                        <p className="font-semibold text-ink">{n.title}</p>
                        <p className="mt-1 text-ink-secondary">{n.body}</p>
                      </button>
                      <div className="mt-2 flex items-center justify-between text-ink-muted">
                        <span>{formatKathmanduDateTime(n.created_at, language)}</span>
                        {!n.read_at ? (
                          <button
                            type="button"
                            onClick={() => void handleMarkRead(n.id)}
                            className="inline-flex items-center gap-1 font-medium text-brand hover:underline cursor-pointer"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>{p4.appointments.markRead}</span>
                          </button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4 border-t border-border pt-3">
                <AppLink to="/notifications" className="text-xs font-semibold text-brand hover:underline">
                  {p7.notifications.viewAll}
                </AppLink>
              </div>
            </div>
          </aside>
        </div>

        <AccessibleModal
          open={Boolean(cancelTarget)}
          onClose={() => setCancelTarget(null)}
          title={p4.appointments.cancelModalTitle}
        >
          <label htmlFor="cancel-reason" className="block text-sm font-medium text-ink">
            {p4.appointments.cancelReasonLabel}
          </label>
          <textarea
            id="cancel-reason"
            rows={3}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            maxLength={500}
            className="mt-2 w-full rounded-lg border border-border-strong bg-canvas p-3 text-sm text-ink"
          />
          <div className="mt-5 flex justify-end gap-3">
            <Button type="button" variant="outline" size="md" onClick={() => setCancelTarget(null)}>
              Close
            </Button>
            <Button
              type="button"
              variant="emergency"
              size="md"
              disabled={acting}
              onClick={() =>
                cancelTarget ? handleQuickAction(cancelTarget, 'cancelled', cancelReason) : undefined
              }
            >
              {p4.appointments.confirmCancel}
            </Button>
          </div>
        </AccessibleModal>
        </div>
      </div>
    </ProtectedRoute>
  );
}
