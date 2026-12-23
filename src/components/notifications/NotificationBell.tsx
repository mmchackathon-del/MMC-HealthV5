import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCheck,
  FileText,
  Info,
  MessageSquare,
  PhoneCall,
  Pill,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useNotifications } from '../../context/NotificationContext';
import type { UserNotificationRecord } from '../../types/database';
import {
  filterNotificationsByTab,
  formatRelativeNotificationTime,
  getCallNotificationType,
  type NotificationFilterTab,
} from '../../utils/notificationUtils';

function CategoryIcon({ notification }: { notification: UserNotificationRecord }) {
  const cls = 'h-4 w-4 shrink-0';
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

export function NotificationBell() {
  const { language, p7, navigate } = useApp();
  const {
    notifications,
    unreadCount,
    loading,
    hasMore,
    loadMore,
    markRead,
    markAllRead,
    openNotification,
  } = useNotifications();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<NotificationFilterTab>('all');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    if (open) {
      document.addEventListener('mousedown', onOutside);
      document.addEventListener('keydown', onEsc);
    }
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const visibleItems = useMemo(
    () => filterNotificationsByTab(notifications, tab).slice(0, 12),
    [notifications, tab]
  );

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={
          unreadCount > 0
            ? `${p7.notifications.bellLabel} (${unreadCount} ${p7.notifications.unreadBadgeSuffix})`
            : p7.notifications.bellLabel
        }
        onClick={() => setOpen((prev) => !prev)}
        className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-strong bg-white text-black [&_svg]:text-black hover:bg-surface-subtle cursor-pointer cc-transition"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-emergency px-1 text-[11px] font-bold leading-5 text-white tabular-nums"
          >
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={p7.notifications.title}
          className="fixed inset-x-3 top-[4.25rem] z-50 flex max-h-[min(78svh,32rem)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-ink">{p7.notifications.title}</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-brand hover:bg-brand-soft cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {p7.notifications.markAllRead}
              </button>
            )}
          </div>

          <div className="flex gap-1 border-b border-border px-3 py-2">
            {(['all', 'unread'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`min-h-8 rounded-lg px-3 text-xs font-medium cursor-pointer transition ${
                  tab === t
                    ? 'bg-brand-soft text-brand-strong'
                    : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                }`}
              >
                {t === 'all'
                  ? p7.notifications.tabAll
                  : `${p7.notifications.tabUnread}${unreadCount > 0 ? ` (${badgeText})` : ''}`}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border">
            {visibleItems.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-ink-muted">
                {loading
                  ? '...'
                  : tab === 'unread'
                    ? p7.notifications.emptyUnread
                    : p7.notifications.emptyAll}
              </div>
            ) : (
              visibleItems.map((n) => {
                const isUnread = !n.read_at;
                return (
                  <div
                    key={n.id}
                    className={`flex items-start gap-3 px-4 py-3 transition ${
                      isUnread ? 'bg-brand-soft/40' : 'bg-surface hover:bg-surface-subtle/60'
                    }`}
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-subtle border border-border">
                      <CategoryIcon notification={n} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          void openNotification(n);
                        }}
                        className="w-full text-left cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={`text-sm leading-snug ${
                              isUnread ? 'font-semibold text-ink' : 'font-medium text-ink-secondary'
                            }`}
                          >
                            {n.title}
                          </p>
                          {isUnread && (
                            <span
                              className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand"
                              aria-label="Unread"
                            />
                          )}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-xs text-ink-secondary">{n.body}</p>
                        <p className="mt-1 text-[11px] text-ink-muted">
                          {n.sender_name ? `${n.sender_name} · ` : ''}
                          {formatRelativeNotificationTime(n.created_at, language)}
                        </p>
                      </button>
                      {isUnread && (
                        <button
                          type="button"
                          onClick={() => void markRead(n.id)}
                          className="mt-1 text-[11px] font-medium text-brand hover:underline cursor-pointer"
                        >
                          {p7.notifications.markRead}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border bg-surface-subtle/40 px-4 py-2.5">
            {hasMore ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadMore()}
                className="text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer disabled:opacity-50"
              >
                {p7.notifications.loadMore}
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/notifications');
              }}
              className="text-xs font-semibold text-brand hover:underline cursor-pointer"
            >
              {p7.notifications.viewAll}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
