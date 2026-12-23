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
import { useAuth } from './AuthContext';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { extractOnlineUserIdsFromPresenceState } from '../utils/chatUtils';

const GLOBAL_PRESENCE_TOPIC = 'swasthyasetu:online-presence';
const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000];

interface PresenceContextValue {
  onlineUserIds: string[];
  isUserOnline: (userId: string | null | undefined) => boolean;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

let pendingPresenceRemoval: Promise<unknown> | null = null;

async function releasePresenceChannel(channel: RealtimeChannel | null): Promise<void> {
  if (!channel || !supabase) return;
  try {
    await channel.untrack();
  } catch {
    // Non-blocking untrack on teardown
  }
  const removal = supabase.removeChannel(channel).catch(() => undefined);
  pendingPresenceRemoval = removal;
  try {
    await removal;
  } finally {
    if (pendingPresenceRemoval === removal) {
      pendingPresenceRemoval = null;
    }
  }
}

export function PresenceProvider({ children }: { children: React.ReactNode }) {
  const { user, session, configured } = useAuth();
  const userId = user?.id ?? null;
  const accessToken = session?.access_token ?? null;

  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef<number>(0);
  const userIdRef = useRef<string | null>(userId);
  const accessTokenRef = useRef<string | null>(accessToken);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    accessTokenRef.current = accessToken;
    if (isSupabaseConfigured && supabase && accessToken) {
      supabase.realtime.setAuth(accessToken);
    }
  }, [accessToken]);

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
      const ch = channelRef.current;
      channelRef.current = null;
      if (ch) {
        void releasePresenceChannel(ch);
      }
    };

    detachChannel();
    retryAttemptRef.current = 0;

    if (!userId || !configured || !isSupabaseConfigured || !supabase) {
      setOnlineUserIds([]);
      return;
    }

    const syncFromChannel = (channel: RealtimeChannel) => {
      if (disposed || channelRef.current !== channel) return;
      const ids = extractOnlineUserIdsFromPresenceState(
        channel.presenceState() as Record<string, unknown>
      );
      setOnlineUserIds(ids);
    };

    const attachPresence = async () => {
      if (pendingPresenceRemoval) {
        await pendingPresenceRemoval.catch(() => undefined);
      }
      if (disposed || userIdRef.current !== userId || !supabase) return;

      if (accessTokenRef.current) {
        supabase.realtime.setAuth(accessTokenRef.current);
      }

      if (channelRef.current) {
        const previous = channelRef.current;
        channelRef.current = null;
        await releasePresenceChannel(previous);
        if (disposed || userIdRef.current !== userId || !supabase) return;
      }

      const channel = supabase.channel(GLOBAL_PRESENCE_TOPIC, {
        config: { presence: { key: userId } },
      });
      channelRef.current = channel;

      channel
        .on('presence', { event: 'sync' }, () => syncFromChannel(channel))
        .on('presence', { event: 'join' }, () => syncFromChannel(channel))
        .on('presence', { event: 'leave' }, () => syncFromChannel(channel))
        .subscribe(async (status) => {
          if (disposed || channelRef.current !== channel) return;
          if (status === 'SUBSCRIBED') {
            retryAttemptRef.current = 0;
            clearRetryTimer();
            try {
              await channel.track({ online_at: new Date().toISOString() });
            } catch {
              // Track retry handled by reconnect listeners
            }
            syncFromChannel(channel);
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
                if (!disposed && userIdRef.current === userId) {
                  void attachPresence();
                }
              }, delay);
            }
          }
        });
    };

    void attachPresence();

    const handleOnline = () => {
      if (disposed || userIdRef.current !== userId) return;
      retryAttemptRef.current = 0;
      void attachPresence();
    };

    const handleVisibility = () => {
      if (disposed || userIdRef.current !== userId) return;
      if (document.visibilityState === 'visible') {
        const ch = channelRef.current;
        if (ch) {
          void ch.track({ online_at: new Date().toISOString() }).catch(() => {
            void attachPresence();
          });
          syncFromChannel(ch);
        } else {
          void attachPresence();
        }
      }
    };

    const handleBeforeUnload = () => {
      const ch = channelRef.current;
      if (ch) {
        void ch.untrack();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibility);
      detachChannel();
    };
  }, [userId, configured]);

  const onlineSet = useMemo(() => new Set(onlineUserIds), [onlineUserIds]);
  const isUserOnline = useCallback(
    (targetId: string | null | undefined) => Boolean(targetId && onlineSet.has(targetId)),
    [onlineSet]
  );

  const value = useMemo<PresenceContextValue>(
    () => ({
      onlineUserIds,
      isUserOnline,
    }),
    [onlineUserIds, isUserOnline]
  );

  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
}

export function usePresence(): PresenceContextValue {
  const ctx = useContext(PresenceContext);
  if (!ctx) {
    throw new Error('usePresence must be used inside PresenceProvider');
  }
  return ctx;
}
