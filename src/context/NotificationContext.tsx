import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useApp } from './AppContext';
import { useAuth } from './AuthContext';
import { useCall } from './CallContext';
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  markAllNotificationsRead as markAllNotificationsReadService,
  markNotificationReadById,
  removeNotificationChannel,
  subscribeToUserNotifications,
} from '../lib/notificationService';
import { resolveConversationIdByAppointment } from '../lib/chatService';
import type { UserNotificationRecord } from '../types/database';
import {
  countUnreadNotifications,
  isConversationNotification,
  markConversationNotificationsReadInList,
  mergeNotificationsIdempotently,
  resolveNotificationRoute,
  shouldShowNotificationPopup,
} from '../utils/notificationUtils';

const PAGE_SIZE = 25;
const POPUP_TTL_MS = 6000;
const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000];

interface NotificationContextValue {
  notifications: UserNotificationRecord[];
  unreadCount: number;
  loading: boolean;
  hasMore: boolean;
  error: string | null;
  schemaPending: boolean;
  popups: UserNotificationRecord[];
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  markConversationNotificationsRead: (conversationId: string, appointmentId?: string | null) => void;
  openNotification: (notification: UserNotificationRecord) => Promise<void>;
  dismissPopup: (id: string) => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user, session, configured } = useAuth();
  const { currentPath, currentSearch, navigate } = useApp();
  const { activeSession, incomingSession } = useCall();

  const userId = user?.id ?? null;

  const [notifications, setNotifications] = useState<UserNotificationRecord[]>([]);
  const [serverUnreadCount, setServerUnreadCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [schemaPending, setSchemaPending] = useState<boolean>(false);
  const [popups, setPopups] = useState<UserNotificationRecord[]>([]);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef<number>(0);
  const seenPopupIdsRef = useRef<Set<string>>(new Set());
  const knownIdsRef = useRef<Set<string>>(new Set());
  const popupTimersRef = useRef<Map<string, number>>(new Map());
  const notificationsRef = useRef<UserNotificationRecord[]>([]);
  const currentPathRef = useRef<string>(currentPath);
  const currentSearchRef = useRef<string>(currentSearch);
  const hasCallOverlayRef = useRef<boolean>(false);
  const userIdRef = useRef<string | null>(userId);
  const accessTokenRef = useRef<string | null>(session?.access_token ?? null);

  useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);

  useEffect(() => {
    currentPathRef.current = currentPath;
    currentSearchRef.current = currentSearch;
  }, [currentPath, currentSearch]);

  useEffect(() => {
    hasCallOverlayRef.current = Boolean(activeSession || incomingSession);
  }, [activeSession, incomingSession]);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    accessTokenRef.current = session?.access_token ?? null;
  }, [session?.access_token]);

  const clearPopupTimers = useCallback(() => {
    if (typeof window === 'undefined') return;
    popupTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    popupTimersRef.current.clear();
  }, []);

  const dismissPopup = useCallback((id: string) => {
    setPopups((prev) => prev.filter((p) => p.id !== id));
    const timer = popupTimersRef.current.get(id);
    if (timer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(timer);
      popupTimersRef.current.delete(id);
    }
  }, []);

  const enqueuePopup = useCallback(
    (notification: UserNotificationRecord) => {
      const shouldShow = shouldShowNotificationPopup({
        notification,
        currentUserId: userIdRef.current,
        currentPath: currentPathRef.current,
        currentSearch: currentSearchRef.current,
        hasActiveCallOverlay: hasCallOverlayRef.current,
        seenIds: seenPopupIdsRef.current,
      });
      if (!shouldShow) return;

      seenPopupIdsRef.current.add(notification.id);
      setPopups((prev) => [notification, ...prev.filter((p) => p.id !== notification.id)].slice(0, 3));

      if (typeof window !== 'undefined') {
        const timer = window.setTimeout(() => {
          dismissPopup(notification.id);
        }, POPUP_TTL_MS);
        popupTimersRef.current.set(notification.id, timer);
      }
    },
    [dismissPopup]
  );

  const enqueuePopupRef = useRef(enqueuePopup);
  const dismissPopupRef = useRef(dismissPopup);
  useEffect(() => {
    enqueuePopupRef.current = enqueuePopup;
    dismissPopupRef.current = dismissPopup;
  }, [enqueuePopup, dismissPopup]);

  const refresh = useCallback(async () => {
    const activeUid = userIdRef.current;
    if (!activeUid || !configured) {
      setNotifications([]);
      setServerUnreadCount(0);
      setHasMore(false);
      setError(null);
      setSchemaPending(false);
      return;
    }
    setLoading(true);
    const [listRes, countRes] = await Promise.all([
      fetchNotifications({ limit: PAGE_SIZE, offset: 0 }),
      fetchUnreadNotificationCount(activeUid),
    ]);
    // Ignore stale responses if the user signed out or switched accounts mid-flight
    if (userIdRef.current !== activeUid) return;
    setLoading(false);

    if (listRes.ok && listRes.data) {
      const items = listRes.data;
      for (const item of items) {
        knownIdsRef.current.add(item.id);
      }
      const merged = mergeNotificationsIdempotently(notificationsRef.current, items);
      notificationsRef.current = merged;
      setNotifications(merged);
      setHasMore(items.length === PAGE_SIZE);
      setError(null);
      setSchemaPending(false);
    } else if (listRes.code === 'schema_pending') {
      setSchemaPending(true);
      setError(listRes.error ?? null);
    } else if (listRes.code !== 'not_configured') {
      setError(listRes.error ?? null);
    }

    if (countRes.ok && typeof countRes.data === 'number') {
      setServerUnreadCount(countRes.data);
    }
  }, [configured]);

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  const loadMore = useCallback(async () => {
    const activeUid = userIdRef.current;
    if (!activeUid || !configured || loading) return;
    setLoading(true);
    const res = await fetchNotifications({
      limit: PAGE_SIZE,
      offset: notificationsRef.current.length,
    });
    if (userIdRef.current !== activeUid) return;
    setLoading(false);
    if (res.ok && res.data) {
      const items = res.data;
      for (const item of items) {
        knownIdsRef.current.add(item.id);
      }
      const merged = mergeNotificationsIdempotently(notificationsRef.current, items);
      notificationsRef.current = merged;
      setNotifications(merged);
      setHasMore(items.length === PAGE_SIZE);
    }
  }, [configured, loading]);

  const markRead = useCallback(
    async (id: string) => {
      if (!userIdRef.current) return;
      const target = notificationsRef.current.find((n) => n.id === id);
      const wasUnread = Boolean(target && !target.read_at);
      const nowIso = new Date().toISOString();

      const next = notificationsRef.current.map((n) =>
        n.id === id && !n.read_at ? { ...n, read_at: nowIso } : n
      );
      notificationsRef.current = next;
      setNotifications(next);
      if (wasUnread) {
        setServerUnreadCount((c) => Math.max(0, c - 1));
      }
      dismissPopup(id);
      await markNotificationReadById(id);
    },
    [dismissPopup]
  );

  const markAllRead = useCallback(async () => {
    const activeUid = userIdRef.current;
    if (!activeUid) return;
    const nowIso = new Date().toISOString();
    const next = notificationsRef.current.map((n) => (n.read_at ? n : { ...n, read_at: nowIso }));
    notificationsRef.current = next;
    setNotifications(next);
    setServerUnreadCount(0);
    setPopups([]);
    clearPopupTimers();
    await markAllNotificationsReadService(activeUid);
  }, [clearPopupTimers]);

  const markConversationNotificationsRead = useCallback(
    (conversationId: string, appointmentId?: string | null) => {
      if (!userIdRef.current || !conversationId) return;
      const nowIso = new Date().toISOString();
      const { next, markedIds } = markConversationNotificationsReadInList(
        notificationsRef.current,
        conversationId,
        nowIso,
        appointmentId
      );
      if (markedIds.length > 0) {
        notificationsRef.current = next;
        setNotifications(next);
        setServerUnreadCount((c) => Math.max(0, c - markedIds.length));
        for (const id of markedIds) {
          dismissPopup(id);
        }
      }
    },
    [dismissPopup]
  );

  const openNotification = useCallback(
    async (notification: UserNotificationRecord) => {
      if (!notification.read_at) {
        void markRead(notification.id);
      } else {
        dismissPopup(notification.id);
      }

      if (
        isConversationNotification(notification) &&
        !notification.related_conversation_id &&
        notification.related_appointment_id
      ) {
        const resolvedConvId = await resolveConversationIdByAppointment(
          notification.related_appointment_id
        );
        if (resolvedConvId) {
          navigate(`/messages?c=${encodeURIComponent(resolvedConvId)}`);
          return;
        }
      }

      const route = resolveNotificationRoute(notification);
      navigate(route);
    },
    [markRead, dismissPopup, navigate]
  );

  // Initial load, resilient realtime subscription, and clean account-switch reset.
  // Keyed strictly on userId & configured so auth token refreshes never tear down Realtime.
  useEffect(() => {
    let disposed = false;

    const clearRetryTimer = () => {
      if (retryTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };

    const detachChannel = () => {
      clearRetryTimer();
      if (channelRef.current) {
        removeNotificationChannel(channelRef.current);
        channelRef.current = null;
      }
    };

    detachChannel();
    retryAttemptRef.current = 0;

    if (!userId || !configured) {
      clearPopupTimers();
      seenPopupIdsRef.current.clear();
      knownIdsRef.current.clear();
      notificationsRef.current = [];
      setPopups([]);
      setNotifications([]);
      setServerUnreadCount(0);
      setHasMore(false);
      setError(null);
      setSchemaPending(false);
      return;
    }

    seenPopupIdsRef.current.clear();
    knownIdsRef.current.clear();
    notificationsRef.current = [];
    void refreshRef.current();

    const attachChannel = () => {
      if (disposed || userIdRef.current !== userId) return;
      if (channelRef.current) {
        const previous = channelRef.current;
        channelRef.current = null;
        removeNotificationChannel(previous);
      }

      let activeChannel: RealtimeChannel | null = null;
      activeChannel = subscribeToUserNotifications(
        userId,
        {
          onInsert: (incoming) => {
            if (disposed || userIdRef.current !== userId) return;
            const isTabVisible =
              typeof document === 'undefined' || document.visibilityState === 'visible';
            const activeConvId =
              currentPathRef.current === '/messages' && currentSearchRef.current
                ? new URLSearchParams(currentSearchRef.current).get('c')
                : null;
            const isViewingThisMessageThread =
              isTabVisible &&
              incoming.category === 'message' &&
              Boolean(activeConvId && incoming.related_conversation_id === activeConvId);
            const normalizedIncoming =
              isViewingThisMessageThread && !incoming.read_at
                ? { ...incoming, read_at: new Date().toISOString() }
                : incoming;

            const alreadyExists =
              knownIdsRef.current.has(normalizedIncoming.id) ||
              notificationsRef.current.some((n) => n.id === normalizedIncoming.id);
            knownIdsRef.current.add(normalizedIncoming.id);
            const merged = mergeNotificationsIdempotently(notificationsRef.current, [
              normalizedIncoming,
            ]);
            notificationsRef.current = merged;
            setNotifications(merged);
            if (!alreadyExists && !normalizedIncoming.read_at) {
              setServerUnreadCount((c) => c + 1);
            }
            enqueuePopupRef.current(normalizedIncoming);
          },
          onUpdate: (updated) => {
            if (disposed || userIdRef.current !== userId) return;
            const prevItem = notificationsRef.current.find((n) => n.id === updated.id);
            knownIdsRef.current.add(updated.id);
            const merged = mergeNotificationsIdempotently(notificationsRef.current, [updated]);
            notificationsRef.current = merged;
            setNotifications(merged);
            if (prevItem && !prevItem.read_at && updated.read_at) {
              setServerUnreadCount((c) => Math.max(0, c - 1));
            } else if (prevItem && prevItem.read_at && !updated.read_at) {
              setServerUnreadCount((c) => c + 1);
            }
            if (updated.read_at) {
              dismissPopupRef.current(updated.id);
            } else {
              // Reflect asynchronously hydrated sender_name inside an already visible popup
              setPopups((prev) =>
                prev.map((p) => {
                  if (p.id !== updated.id) return p;
                  const next = { ...p, ...updated };
                  if (!updated.sender_name && p.sender_name) next.sender_name = p.sender_name;
                  if (!updated.sender_avatar_url && p.sender_avatar_url) {
                    next.sender_avatar_url = p.sender_avatar_url;
                  }
                  return next;
                })
              );
            }
          },
          onStatusChange: (status) => {
            if (disposed || userIdRef.current !== userId) return;
            if (activeChannel && channelRef.current !== activeChannel) return;
            if (status === 'SUBSCRIBED') {
              retryAttemptRef.current = 0;
              clearRetryTimer();
              void refreshRef.current();
            } else if (
              status === 'CHANNEL_ERROR' ||
              status === 'TIMED_OUT' ||
              status === 'CLOSED'
            ) {
              const attempt = retryAttemptRef.current;
              if (attempt < RETRY_DELAYS_MS.length && typeof window !== 'undefined') {
                const delay = RETRY_DELAYS_MS[attempt] ?? 20000;
                retryAttemptRef.current = attempt + 1;
                clearRetryTimer();
                retryTimerRef.current = window.setTimeout(() => {
                  if (!disposed && userIdRef.current === userId) attachChannel();
                }, delay);
              }
            }
          },
        },
        accessTokenRef.current
      );
      channelRef.current = activeChannel;
    };

    attachChannel();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshRef.current();
      }
    };
    const handleOnline = () => {
      retryAttemptRef.current = 0;
      attachChannel();
      void refreshRef.current();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      detachChannel();
      clearPopupTimers();
    };
  }, [userId, configured, clearPopupTimers]);

  // Clear visible pop-ups immediately if an incoming/active call starts
  useEffect(() => {
    if (activeSession || incomingSession) {
      setPopups([]);
      clearPopupTimers();
    }
  }, [activeSession, incomingSession, clearPopupTimers]);

  const localUnread = useMemo(() => countUnreadNotifications(notifications), [notifications]);
  const unreadCount = Math.max(serverUnreadCount, localUnread);

  const value = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      loading,
      hasMore,
      error,
      schemaPending,
      popups,
      refresh,
      loadMore,
      markRead,
      markAllRead,
      markConversationNotificationsRead,
      openNotification,
      dismissPopup,
    }),
    [
      notifications,
      unreadCount,
      loading,
      hasMore,
      error,
      schemaPending,
      popups,
      refresh,
      loadMore,
      markRead,
      markAllRead,
      markConversationNotificationsRead,
      openNotification,
      dismissPopup,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }
  return ctx;
}
