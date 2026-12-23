import type { UserNotificationRecord } from '../types/database';

export type NotificationFilterTab = 'all' | 'unread';

const ALLOWED_ROUTE_PREFIXES = [
  '/',
  '/messages',
  '/appointments',
  '/medicines',
  '/records',
  '/maternal-care',
  '/dashboard',
  '/patient/dashboard',
  '/doctor/dashboard',
  '/admin/dashboard',
  '/notifications',
  '/settings',
  '/profile',
  '/apply-doctor',
  '/doctors',
  '/hospitals',
] as const;

export function sanitizeNotificationText(raw: string | null | undefined, maxLen = 200): string {
  if (!raw) return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function isConversationNotification(notification: UserNotificationRecord): boolean {
  const evt = (notification.event_type ?? '').toLowerCase();
  return (
    notification.category === 'message' ||
    notification.category === 'call' ||
    evt === 'chat_message' ||
    evt === 'message_received' ||
    evt === 'new_message' ||
    evt.startsWith('incoming_') ||
    evt.startsWith('call_')
  );
}

/**
 * Validates and resolves a safe internal navigation route for a notification.
 * Never returns external URLs or javascript:/data: schemes.
 * Message and call notifications ALWAYS route to /messages (never /appointments).
 */
export function resolveNotificationRoute(notification: UserNotificationRecord): string {
  const isConvNotice = isConversationNotification(notification);
  const candidate = notification.related_route?.trim();

  if (candidate && candidate.startsWith('/') && !candidate.startsWith('//')) {
    const lower = candidate.toLowerCase();
    const pathname = lower.split(/[?#]/)[0] ?? '/';
    const isSafe = ALLOWED_ROUTE_PREFIXES.some(
      (prefix) => pathname === prefix || (prefix !== '/' && pathname.startsWith(`${prefix}/`))
    );
    const blockedForChat = isConvNotice && pathname.startsWith('/appointments');
    if (isSafe && !blockedForChat && !lower.includes('javascript:') && !lower.includes('data:')) {
      return candidate;
    }
  }

  if (notification.related_conversation_id) {
    return `/messages?c=${encodeURIComponent(notification.related_conversation_id)}`;
  }

  // Legacy message/call notifications may carry related_appointment_id without
  // related_conversation_id. They must still open Messages, never Appointments.
  if (isConvNotice) {
    return '/messages';
  }

  if (notification.related_appointment_id) {
    return `/appointments/${encodeURIComponent(notification.related_appointment_id)}`;
  }

  switch (notification.category) {
    case 'message':
    case 'call':
      return '/messages';
    case 'appointment':
    case 'follow_up':
      return '/appointments';
    case 'medication':
    case 'prescription':
      return '/medicines';
    case 'record':
      return '/records';
    case 'verification':
    case 'support':
      return notification.event_type.includes('submitted') || notification.event_type.includes('inquiry')
        ? '/dashboard/admin'
        : '/dashboard/doctor';
    default:
      return '/notifications';
  }
}

export function mergeNotificationsIdempotently(
  existing: UserNotificationRecord[],
  incoming: UserNotificationRecord[]
): UserNotificationRecord[] {
  const byId = new Map<string, UserNotificationRecord>();
  const idByDedupeKey = new Map<string, string>();

  const upsert = (item: UserNotificationRecord) => {
    if (!item?.id) return;
    if (item.dedupe_key) {
      const existingId = idByDedupeKey.get(item.dedupe_key);
      if (existingId && existingId !== item.id) {
        byId.delete(existingId);
      }
      idByDedupeKey.set(item.dedupe_key, item.id);
    }
    const prev = byId.get(item.id);
    if (prev) {
      const merged: UserNotificationRecord = { ...prev, ...item };
      if (!item.sender_name && prev.sender_name) {
        merged.sender_name = prev.sender_name;
      }
      if (!item.sender_avatar_url && prev.sender_avatar_url) {
        merged.sender_avatar_url = prev.sender_avatar_url;
      }
      byId.set(item.id, merged);
    } else {
      byId.set(item.id, item);
    }
  };

  for (const item of existing) upsert(item);
  for (const item of incoming) upsert(item);

  return Array.from(byId.values()).sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
  );
}

export function countUnreadNotifications(list: UserNotificationRecord[]): number {
  let count = 0;
  for (const n of list) {
    if (!n.read_at) count += 1;
  }
  return count;
}

export function filterNotificationsByTab(
  list: UserNotificationRecord[],
  tab: NotificationFilterTab
): UserNotificationRecord[] {
  if (tab === 'unread') {
    return list.filter((n) => !n.read_at);
  }
  return list;
}

export function shouldShowNotificationPopup(params: {
  notification: UserNotificationRecord;
  currentUserId: string | null;
  currentPath: string;
  currentSearch?: string;
  hasActiveCallOverlay: boolean;
  seenIds: Set<string>;
}): boolean {
  const { notification, currentUserId, currentPath, currentSearch, hasActiveCallOverlay, seenIds } =
    params;

  if (!currentUserId || notification.user_id !== currentUserId) return false;
  if (notification.sender_id && notification.sender_id === currentUserId) return false;
  if (notification.read_at) return false;
  if (seenIds.has(notification.id)) return false;

  // Never cover active incoming/ongoing call controls with a pop-up banner
  if (hasActiveCallOverlay) return false;

  // Suppress incoming call pop-ups because CallOverlay handles incoming calls natively
  if (
    notification.category === 'call' &&
    notification.event_type.startsWith('incoming_')
  ) {
    return false;
  }

  // Suppress chat or call notification pop-up if user is already viewing that exact conversation
  if (isConversationNotification(notification) && currentPath === '/messages') {
    const activeConvId = currentSearch
      ? new URLSearchParams(currentSearch).get('c')
      : null;
    if (
      activeConvId &&
      (notification.related_conversation_id === activeConvId ||
        (!notification.related_conversation_id &&
          notification.related_route?.trim() === `/messages?c=${activeConvId}`))
    ) {
      return false;
    }
  }

  return true;
}

export function formatRelativeNotificationTime(iso: string, language: 'en' | 'ne' = 'en'): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) {
    return language === 'ne' ? 'भर्खरै' : 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return language === 'ne' ? `${diffMin} मिनेट अघि` : `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return language === 'ne' ? `${diffHr} घण्टा अघि` : `${diffHr}h ago`;
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) {
    return language === 'ne' ? `${diffDay} दिन अघि` : `${diffDay}d ago`;
  }
  return new Date(ms).toLocaleDateString();
}

export function doesNotificationMatchConversation(
  notification: Pick<
    UserNotificationRecord,
    'category' | 'event_type' | 'related_conversation_id' | 'related_appointment_id' | 'related_route'
  >,
  conversationId: string,
  appointmentId?: string | null
): boolean {
  if (!conversationId) return false;
  if (!isConversationNotification(notification as UserNotificationRecord)) return false;

  if (notification.related_conversation_id) {
    return notification.related_conversation_id === conversationId;
  }

  const route = notification.related_route?.trim();
  if (
    route === `/messages?c=${conversationId}` ||
    route === `/messages?c=${encodeURIComponent(conversationId)}`
  ) {
    return true;
  }

  if (
    appointmentId &&
    notification.related_appointment_id === appointmentId
  ) {
    return true;
  }

  return false;
}

export function markConversationNotificationsReadInList(
  list: UserNotificationRecord[],
  conversationId: string,
  readAtIso: string,
  appointmentId?: string | null
): { next: UserNotificationRecord[]; markedIds: string[] } {
  const markedIds: string[] = [];
  let changed = false;
  const next = list.map((item) => {
    if (
      !item.read_at &&
      doesNotificationMatchConversation(item, conversationId, appointmentId)
    ) {
      changed = true;
      markedIds.push(item.id);
      return { ...item, read_at: readAtIso };
    }
    return item;
  });
  return { next: changed ? next : list, markedIds };
}

export function getCallNotificationType(
  notification: Pick<UserNotificationRecord, 'category' | 'event_type' | 'title' | 'call_type'>
): 'video' | 'audio' | null {
  if (notification.call_type === 'video') return 'video';
  if (notification.call_type === 'audio') return 'audio';
  const evt = (notification.event_type ?? '').toLowerCase();
  const title = (notification.title ?? '').toLowerCase();
  if (
    notification.category !== 'call' &&
    !evt.startsWith('incoming_') &&
    !evt.startsWith('call_')
  ) {
    return null;
  }
  if (evt.includes('video') || title.includes('video call')) {
    return 'video';
  }
  return 'audio';
}

export function doesNotificationMatchCallSession(
  notification: Pick<
    UserNotificationRecord,
    'category' | 'event_type' | 'related_call_session_id' | 'dedupe_key'
  >,
  callSessionId: string,
  eventPrefix: 'incoming_' | 'all' = 'incoming_'
): boolean {
  if (!callSessionId) return false;
  const evt = (notification.event_type ?? '').toLowerCase();
  const isCallRow =
    notification.category === 'call' ||
    evt.startsWith('incoming_') ||
    evt.startsWith('call_');
  if (!isCallRow) return false;

  const matchesSession =
    notification.related_call_session_id === callSessionId ||
    notification.dedupe_key === `call-start:${callSessionId}` ||
    Boolean(notification.dedupe_key?.startsWith(`call-terminal:${callSessionId}:`));
  if (!matchesSession) return false;

  if (eventPrefix === 'incoming_') {
    return evt.startsWith('incoming_');
  }
  return true;
}

export function markCallSessionNotificationsReadInList(
  list: UserNotificationRecord[],
  callSessionId: string,
  readAtIso: string,
  eventPrefix: 'incoming_' | 'all' = 'incoming_'
): { next: UserNotificationRecord[]; markedIds: string[] } {
  const markedIds: string[] = [];
  let changed = false;
  const next = list.map((item) => {
    if (
      !item.read_at &&
      doesNotificationMatchCallSession(item, callSessionId, eventPrefix)
    ) {
      changed = true;
      markedIds.push(item.id);
      return { ...item, read_at: readAtIso };
    }
    return item;
  });
  return { next: changed ? next : list, markedIds };
}


