import { useApp } from '../../context/AppContext';

export const MATERNAL_INPUT_CLASS =
  'mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function MaternalAuthorBadge({ role }: { role?: 'patient' | 'doctor' }) {
  const { p6 } = useApp();
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${
        role === 'doctor'
          ? 'bg-teal-soft text-teal'
          : 'bg-surface-subtle text-ink-secondary'
      }`}
    >
      {role === 'doctor' ? p6.labels.doctorEntered : p6.labels.patientEntered}
    </span>
  );
}
