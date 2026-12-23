import { useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCheck,
  FileText,
  Info,
  MessageSquare,
  PhoneCall,
  Pill,
  RefreshCw,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import type { UserNotificationRecord } from '../types/database';
import {
  filterNotificationsByTab,
  formatRelativeNotificationTime,
  getCallNotificationType,
  type NotificationFilterTab,
} from '../utils/notificationUtils';
import { AppLink, Button } from '../components/ui/Button';
import { PageHeader } from '../components/shared/PageHeader';

function CategoryBadgeIcon({ notification }: { notification: UserNotificationRecord }) {
  const cls = 'h-5 w-5 shrink-0';
  switch (notification.category) {
    case 'message':
      return <MessageSquare className={`${cls} text-brand`} aria-hidden="true" />;
    case 'call':
      return getCallNotificationType(notification) === 'video' ? (
        <Video className={`${cls} text-brand`} aria-hidden="true" />
      ) : (
        <PhoneCall className={`${cls} text-emergency`} aria-hidden="true" />
      );
    case 'appointment':
    case 'follow_up':
      return <Calendar className={`${cls} text-brand`} aria-hidden="true" />;
    case 'medication':
    case 'prescription':
      return <Pill className={`${cls} text-brand-strong`} aria-hidden="true" />;
    case 'record':
      return <FileText className={`${cls} text-ink-secondary`} aria-hidden="true" />;
    case 'verification':
    case 'support':
      return <ShieldCheck className={`${cls} text-brand-strong`} aria-hidden="true" />;
    default:
      return <Info className={`${cls} text-ink-muted`} aria-hidden="true" />;
  }
}

export function NotificationsPage() {
  const { language, p7 } = useApp();
  const { user, loading: authLoading } = useAuth();
  const {
    notifications,
    unreadCount,
    loading,
    hasMore,
    error,
    refresh,
    loadMore,
    markRead,
    markAllRead,
    openNotification,
  } = useNotifications();

  const [tab, setTab] = useState<NotificationFilterTab>('all');
  const filtered = useMemo(
    () => filterNotificationsByTab(notifications, tab),
    [notifications, tab]
  );

  if (!authLoading && !user) {
    return (
      <section className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft text-brand">
          <Bell className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-2xl font-bold text-ink">{p7.notifications.title}</h1>
        <p className="mt-2 text-sm text-ink-secondary">{p7.notifications.signInBody}</p>
        <div className="mt-6 flex justify-center gap-3">
          <AppLink to="/signin" variant="primary">
            {p7.signInCta}
          </AppLink>
          <AppLink to="/register" variant="outline">
            {p7.registerCta}
          </AppLink>
        </div>
      </section>
    );
  }

  return (
    <div className="bg-canvas pb-14">
      <PageHeader
        variant="crimson"
        maxWidth="max-w-4xl"
        icon={<Bell className="h-5 w-5" aria-hidden="true" />}
        kicker={language === 'ne' ? 'सूचना केन्द्र' : 'Alert Inbox'}
        title={p7.notifications.title}
        description={p7.notifications.subtitle}
        actions={
          <>
            <Button
              variant="glass"
              size="sm"
              onClick={() => void refresh()}
              disabled={loading}
            >
              <RefreshCw className={`h-4 w-4 shrink-0 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{language === 'ne' ? 'ताजा गर्नुहोस्' : 'Refresh'}</span>
            </Button>
            {unreadCount > 0 && (
              <Button
                variant="surface"
                size="sm"
                onClick={() => void markAllRead()}
              >
                <CheckCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{p7.notifications.markAllRead}</span>
              </Button>
            )}
          </>
        }
      />

      <section className="mx-auto max-w-4xl px-4 pt-6 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2">
          {(['all', 'unread'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`min-h-10 rounded-xl px-4 text-sm font-semibold cursor-pointer cc-transition ${
                tab === t
                  ? 'bg-brand text-white shadow-xs'
                  : 'border border-border-strong bg-white text-black hover:bg-surface-subtle'
              }`}
            >
              {t === 'all'
                ? `${p7.notifications.tabAll} (${notifications.length})`
                : `${p7.notifications.tabUnread} (${unreadCount})`}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-emergency/30 bg-emergency-soft px-4 py-3 text-sm text-emergency"
          >
            {error}
          </div>
        )}

        <div className="mt-5 overflow-hidden rounded-2xl border border-border bg-surface divide-y divide-border shadow-[var(--cc-shadow-sm)]">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Bell className="mx-auto h-9 w-9 text-ink-muted" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-ink-secondary">
              {loading
                ? '...'
                : tab === 'unread'
                  ? p7.notifications.emptyUnread
                  : p7.notifications.emptyAll}
            </p>
          </div>
        ) : (
          filtered.map((n) => {
            const isUnread = !n.read_at;
            return (
              <article
                key={n.id}
                className={`flex flex-wrap items-start gap-4 px-4 py-4 sm:px-6 ${
                  isUnread ? 'bg-brand-soft/35' : 'bg-surface'
                }`}
              >
                <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface-subtle">
                  <CategoryBadgeIcon notification={n} />
                </div>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => void openNotification(n)}
                    className="w-full text-left cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h2
                        className={`text-sm sm:text-base ${
                          isUnread ? 'font-semibold text-ink' : 'font-medium text-ink-secondary'
                        }`}
                      >
                        {n.title}
                      </h2>
                      {isUnread && (
                        <span
                          className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-brand"
                          aria-label="Unread"
                        />
                      )}
                    </div>
                    <p className="mt-1 text-sm text-ink-secondary">{n.body}</p>
                    <p className="mt-1.5 text-xs text-ink-muted">
                      {n.sender_name ? `${n.sender_name} · ` : ''}
                      {formatRelativeNotificationTime(n.created_at, language)}
                    </p>
                  </button>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {isUnread && (
                    <Button variant="outline" size="sm" onClick={() => void markRead(n.id)}>
                      {p7.notifications.markRead}
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={() => void openNotification(n)}>
                    {p7.notifications.openDestination}
                  </Button>
                </div>
              </article>
            );
          })
        )}
      </div>

        {hasMore && (
          <div className="mt-6 flex justify-center">
            <Button variant="outline" onClick={() => void loadMore()} disabled={loading}>
              {p7.notifications.loadMore}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
