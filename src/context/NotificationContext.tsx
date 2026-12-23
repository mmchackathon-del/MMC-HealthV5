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
  markCallSessionNotificationsRead,
  markNotificationReadById,
  removeNotificationChannel,
  subscribeToUserNotifications,
} from '../lib/notificationService';
import { resolveConversationIdByAppointment } from '../lib/chatService';
import type { UserNotificationRecord } from '../types/database';
import {
  countUnreadNotifications,
  doesNotificationMatchCallSession,
  doesNotificationMatchConversation,
  isConversationNotification,
  markCallSessionNotificationsReadInList,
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
  setActiveVisibleConversation: (
    conversationId: string | null,
    appointmentId?: string | null
  ) => void;
  markConversationNotificationsRead: (
    conversationId: string,
    appointmentId?: string | null,
    syncPromise?: Promise<{ ok: boolean; markedNotificationCount: number }>
  ) => void;
  markCallNotificationsRead: (
    callSessionId: string,
    eventPrefix?: 'incoming_' | 'all'
  ) => Promise<void>;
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
  const activeCallSessionRef = useRef<{ id: string; status: string } | null>(null);
  const activeVisibleConvRef = useRef<{
    conversationId: string;
    appointmentId: string | null;
  } | null>(null);
  const refreshSeqRef = useRef<number>(0);
  const optimisticallyReadAtRef = useRef<Map<string, string>>(new Map());
  const autoClearedIncomingCallIdsRef = useRef<Set<string>>(new Set());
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
    activeCallSessionRef.current = activeSession
      ? { id: activeSession.id, status: activeSession.status }
      : null;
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

  const setActiveVisibleConversation = useCallback(
    (conversationId: string | null, appointmentId?: string | null) => {
      if (!conversationId) {
        activeVisibleConvRef.current = null;
        return;
      }
      activeVisibleConvRef.current = {
        conversationId,
        appointmentId: appointmentId ?? null,
      };
    },
    []
  );

  const refresh = useCallback(async () => {
    const activeUid = userIdRef.current;
    if (!activeUid || !configured) {
      refreshSeqRef.current += 1;
      setNotifications([]);
      setServerUnreadCount(0);
      setHasMore(false);
      setError(null);
      setSchemaPending(false);
      return;
    }
    const seq = ++refreshSeqRef.current;
    setLoading(true);
    const [listRes, countRes] = await Promise.all([
      fetchNotifications({ limit: PAGE_SIZE, offset: 0 }),
      fetchUnreadNotificationCount(activeUid),
    ]);
    // Ignore stale responses if the user signed out, switched accounts, or a newer refresh started
    if (userIdRef.current !== activeUid || refreshSeqRef.current !== seq) return;
    setLoading(false);

    let pendingOptimisticCount = 0;
    if (listRes.ok && listRes.data) {
      const items = listRes.data.map((item) => {
        knownIdsRef.current.add(item.id);
        if (item.read_at) {
          optimisticallyReadAtRef.current.delete(item.id);
          return item;
        }
        const optimisticReadAt = optimisticallyReadAtRef.current.get(item.id);
        if (optimisticReadAt) {
          pendingOptimisticCount += 1;
          return { ...item, read_at: optimisticReadAt };
        }
        return item;
      });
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
      setServerUnreadCount(Math.max(0, countRes.data - pendingOptimisticCount));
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
      const items = res.data.map((item) => {
        knownIdsRef.current.add(item.id);
        if (item.read_at) {
          optimisticallyReadAtRef.current.delete(item.id);
          return item;
        }
        const optimisticReadAt = optimisticallyReadAtRef.current.get(item.id);
        return optimisticReadAt ? { ...item, read_at: optimisticReadAt } : item;
      });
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

      optimisticallyReadAtRef.current.set(id, nowIso);
      const next = notificationsRef.current.map((n) =>
        n.id === id && !n.read_at ? { ...n, read_at: nowIso } : n
      );
      notificationsRef.current = next;
      setNotifications(next);
      if (wasUnread) {
        setServerUnreadCount((c) => Math.max(0, c - 1));
      }
      dismissPopup(id);

      const res = await markNotificationReadById(id);
      if (!res.ok && res.code !== 'not_configured') {
        optimisticallyReadAtRef.current.delete(id);
        void refreshRef.current();
      }
    },
    [dismissPopup]
  );

  const markAllRead = useCallback(async () => {
    const activeUid = userIdRef.current;
    if (!activeUid) return;
    const nowIso = new Date().toISOString();
    const markedIds: string[] = [];
    const next = notificationsRef.current.map((n) => {
      if (n.read_at) return n;
      markedIds.push(n.id);
      optimisticallyReadAtRef.current.set(n.id, nowIso);
      return { ...n, read_at: nowIso };
    });
    notificationsRef.current = next;
    setNotifications(next);
    setServerUnreadCount(0);
    setPopups([]);
    clearPopupTimers();

    const res = await markAllNotificationsReadService(activeUid);
    if (!res.ok && res.code !== 'not_configured') {
      for (const id of markedIds) {
        optimisticallyReadAtRef.current.delete(id);
      }
      void refreshRef.current();
    }
  }, [clearPopupTimers]);

  const markConversationNotificationsRead = useCallback(
    (
      conversationId: string,
      appointmentId?: string | null,
      syncPromise?: Promise<{ ok: boolean; markedNotificationCount: number }>
    ) => {
      if (!userIdRef.current || !conversationId) return;
      const nowIso = new Date().toISOString();
      const { next, markedIds } = markConversationNotificationsReadInList(
        notificationsRef.current,
        conversationId,
        nowIso,
        appointmentId
      );
      for (const id of markedIds) {
        optimisticallyReadAtRef.current.set(id, nowIso);
      }
      if (markedIds.length > 0) {
        notificationsRef.current = next;
        setNotifications(next);
        setServerUnreadCount((c) => Math.max(0, c - markedIds.length));
        for (const id of markedIds) {
          dismissPopup(id);
        }
      }
      // Also dismiss any active popup belonging to this conversation even if not in list
      setPopups((prev) =>
        prev.filter((p) => !doesNotificationMatchConversation(p, conversationId, appointmentId))
      );

      if (syncPromise) {
        void syncPromise.then((res) => {
          if (!res.ok) {
            for (const id of markedIds) {
              optimisticallyReadAtRef.current.delete(id);
            }
            void refreshRef.current();
            return;
          }
          if (res.markedNotificationCount > markedIds.length) {
            void refreshRef.current();
          }
        });
      }
    },
    [dismissPopup]
  );

  const markCallNotificationsRead = useCallback(
    async (callSessionId: string, eventPrefix: 'incoming_' | 'all' = 'incoming_') => {
      const activeUid = userIdRef.current;
      if (!activeUid || !callSessionId) return;
      const nowIso = new Date().toISOString();
      const { next, markedIds } = markCallSessionNotificationsReadInList(
        notificationsRef.current,
        callSessionId,
        nowIso,
        eventPrefix
      );
      for (const id of markedIds) {
        optimisticallyReadAtRef.current.set(id, nowIso);
      }
      if (markedIds.length > 0) {
        notificationsRef.current = next;
        setNotifications(next);
        setServerUnreadCount((c) => Math.max(0, c - markedIds.length));
        for (const id of markedIds) {
          dismissPopup(id);
        }
      }

      const res = await markCallSessionNotificationsRead({
        callSessionId,
        currentUserId: activeUid,
        eventPrefix,
      });
      if (!res.ok && res.code !== 'not_configured') {
        for (const id of markedIds) {
          optimisticallyReadAtRef.current.delete(id);
        }
        void refreshRef.current();
        return;
      }
      if (res.ok && (res.data ?? 0) > markedIds.length) {
        void refreshRef.current();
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
      refreshSeqRef.current += 1;
      clearPopupTimers();
      seenPopupIdsRef.current.clear();
      knownIdsRef.current.clear();
      optimisticallyReadAtRef.current.clear();
      autoClearedIncomingCallIdsRef.current.clear();
      activeVisibleConvRef.current = null;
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
    optimisticallyReadAtRef.current.clear();
    autoClearedIncomingCallIdsRef.current.clear();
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
            const activeConv = activeVisibleConvRef.current;
            const isViewingMatchingConversation =
              isTabVisible &&
              Boolean(activeConv) &&
              doesNotificationMatchConversation(
                incoming,
                activeConv!.conversationId,
                activeConv!.appointmentId
              );
            const currentCall = activeCallSessionRef.current;
            const isIncomingCallAlreadyAnswered =
              Boolean(currentCall) &&
              (currentCall!.status === 'accepted' || currentCall!.status === 'connected') &&
              doesNotificationMatchCallSession(incoming, currentCall!.id, 'incoming_');

            const shouldAutoMarkRead =
              !incoming.read_at &&
              (isViewingMatchingConversation || isIncomingCallAlreadyAnswered);

            const nowIso = new Date().toISOString();
            const normalizedIncoming = shouldAutoMarkRead
              ? { ...incoming, read_at: nowIso }
              : incoming;

            if (shouldAutoMarkRead) {
              optimisticallyReadAtRef.current.set(normalizedIncoming.id, nowIso);
              void markNotificationReadById(normalizedIncoming.id).then((res) => {
                if (!res.ok && res.code !== 'not_configured') {
                  optimisticallyReadAtRef.current.delete(normalizedIncoming.id);
                  void refreshRef.current();
                }
              });
            }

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
            const optimisticReadAt = optimisticallyReadAtRef.current.get(updated.id);
            const normalizedUpdated =
              !updated.read_at && optimisticReadAt
                ? { ...updated, read_at: optimisticReadAt }
                : updated;
            if (updated.read_at) {
              optimisticallyReadAtRef.current.delete(updated.id);
            }

            const prevItem = notificationsRef.current.find((n) => n.id === normalizedUpdated.id);
            knownIdsRef.current.add(normalizedUpdated.id);
            const merged = mergeNotificationsIdempotently(notificationsRef.current, [
              normalizedUpdated,
            ]);
            notificationsRef.current = merged;
            setNotifications(merged);
            if (prevItem && !prevItem.read_at && normalizedUpdated.read_at) {
              setServerUnreadCount((c) => Math.max(0, c - 1));
            } else if (prevItem && prevItem.read_at && !normalizedUpdated.read_at) {
              setServerUnreadCount((c) => c + 1);
            }
            if (normalizedUpdated.read_at) {
              dismissPopupRef.current(normalizedUpdated.id);
            } else {
              // Reflect asynchronously hydrated sender_name inside an already visible popup
              setPopups((prev) =>
                prev.map((p) => {
                  if (p.id !== normalizedUpdated.id) return p;
                  const next = { ...p, ...normalizedUpdated };
                  if (!normalizedUpdated.sender_name && p.sender_name) {
                    next.sender_name = p.sender_name;
                  }
                  if (!normalizedUpdated.sender_avatar_url && p.sender_avatar_url) {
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

  // Clear visible pop-ups immediately if an incoming/active call starts, and when the user
  // answers a call, immediately mark that session's incoming ring notification as read.
  useEffect(() => {
    if (activeSession || incomingSession) {
      setPopups([]);
      clearPopupTimers();
    }
    if (
      userId &&
      configured &&
      activeSession &&
      (activeSession.status === 'accepted' || activeSession.status === 'connected') &&
      !autoClearedIncomingCallIdsRef.current.has(activeSession.id)
    ) {
      autoClearedIncomingCallIdsRef.current.add(activeSession.id);
      void markCallNotificationsRead(activeSession.id, 'incoming_');
    }
  }, [
    userId,
    configured,
    activeSession,
    incomingSession,
    clearPopupTimers,
    markCallNotificationsRead,
  ]);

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
      setActiveVisibleConversation,
      markConversationNotificationsRead,
      markCallNotificationsRead,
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
      setActiveVisibleConversation,
      markConversationNotificationsRead,
      markCallNotificationsRead,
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
