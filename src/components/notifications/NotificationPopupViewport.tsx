import { Bell, Calendar, MessageSquare, PhoneCall, ShieldCheck, Video, X } from 'lucide-react';
import { useNotifications } from '../../context/NotificationContext';
import { useCall } from '../../context/CallContext';
import type { UserNotificationRecord } from '../../types/database';
import { getCallNotificationType } from '../../utils/notificationUtils';

function PopupIcon({ notification }: { notification: UserNotificationRecord }) {
  const cls = 'h-4 w-4 shrink-0 text-brand';
  switch (notification.category) {
    case 'message':
      return <MessageSquare className={cls} aria-hidden="true" />;
    case 'call':
      return getCallNotificationType(notification) === 'video' ? (
        <Video className={cls} aria-hidden="true" />
      ) : (
        <PhoneCall className="h-4 w-4 shrink-0 text-emergency" aria-hidden="true" />
      );
    case 'appointment':
    case 'follow_up':
      return <Calendar className={cls} aria-hidden="true" />;
    case 'verification':
    case 'support':
      return <ShieldCheck className={cls} aria-hidden="true" />;
    default:
      return <Bell className={cls} aria-hidden="true" />;
  }
}

export function NotificationPopupViewport() {
  const { popups, openNotification, dismissPopup } = useNotifications();
  const { activeSession, incomingSession } = useCall();

  // Never cover active or incoming call controls with notification pop-ups
  if (activeSession || incomingSession || popups.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      aria-label="Real-time notifications"
      className="pointer-events-none fixed right-4 top-20 z-40 flex w-[min(calc(100vw-2rem),22rem)] flex-col gap-2"
    >
      {popups.map((item) => (
        <div
          key={item.id}
          role="status"
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-surface p-3.5 shadow-lg transition motion-reduce:transition-none"
        >
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft">
            <PopupIcon notification={item} />
          </div>
          <button
            type="button"
            onClick={() => void openNotification(item)}
            className="min-w-0 flex-1 text-left cursor-pointer"
          >
            <p className="truncate text-sm font-semibold text-ink">{item.title}</p>
            <p className="mt-0.5 line-clamp-2 text-xs text-ink-secondary">{item.body}</p>
            {item.sender_name && (
              <p className="mt-1 text-[11px] text-ink-muted">{item.sender_name}</p>
            )}
          </button>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => dismissPopup(item.id)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
