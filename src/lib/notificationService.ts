import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './supabase';
import type { ServiceResult } from './authService';
import type { UserNotificationRecord } from '../types/database';
import { fetchAuthorizedPeerProfiles } from './chatService';

const NOT_CONFIGURED_MSG =
  'Supabase database is not configured yet. Connect VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.';
const SCHEMA_PENDING_MSG =
  'Database migration 0014_fix_realtime_comm_identity_notifications.sql has not been applied to the connected Supabase project yet.';

function isSchemaPendingError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (
    error.code === 'PGRST205' ||
    error.code === 'PGRST202' ||
    error.code === '42P01' ||
    error.code === '42703' ||
    error.code === '42883'
  ) {
    return true;
  }
  const msg = (error.message ?? '').toLowerCase();
  return msg.includes('schema cache') || msg.includes('does not exist');
}

function handleError<T>(error: { code?: string; message?: string }, fallback: T): ServiceResult<T> {
  if (isSchemaPendingError(error)) {
    return { ok: false, code: 'schema_pending', error: SCHEMA_PENDING_MSG, data: fallback };
  }
  return { ok: false, code: 'network', error: error.message ?? 'Notification request failed.', data: fallback };
}

async function hydrateNotificationSenders(
  rows: UserNotificationRecord[]
): Promise<UserNotificationRecord[]> {
  if (rows.length === 0) return rows;
  const senderIds = Array.from(
    new Set(rows.map((r) => r.sender_id).filter((id): id is string => Boolean(id)))
  );
  const callSessionIds = Array.from(
    new Set(
      rows
        .filter((r) => r.category === 'call' && Boolean(r.related_call_session_id))
        .map((r) => r.related_call_session_id!)
    )
  );

  const [peerMap, callTypesMap] = await Promise.all([
    senderIds.length > 0 ? fetchAuthorizedPeerProfiles(senderIds) : Promise.resolve(new Map()),
    callSessionIds.length > 0 && isSupabaseConfigured && supabase
      ? supabase
          .from('call_sessions')
          .select('id, call_type')
          .in('id', callSessionIds)
          .then(({ data, error }) => {
            const map = new Map<string, 'audio' | 'video'>();
            if (!error && Array.isArray(data)) {
              for (const cs of data as Array<{ id: string; call_type: 'audio' | 'video' }>) {
                if (cs.id && (cs.call_type === 'video' || cs.call_type === 'audio')) {
                  map.set(cs.id, cs.call_type);
                }
              }
            }
            return map;
          })
      : Promise.resolve(new Map<string, 'audio' | 'video'>()),
  ]);

  if (peerMap.size === 0 && callTypesMap.size === 0) return rows;

  return rows.map((row) => {
    const peer = row.sender_id ? peerMap.get(row.sender_id) : undefined;
    const resolvedCallType = row.related_call_session_id
      ? callTypesMap.get(row.related_call_session_id) ?? row.call_type ?? null
      : row.call_type ?? null;
    if (!peer && !resolvedCallType) return row;
    return {
      ...row,
      sender_name: peer ? peer.display_name : row.sender_name,
      sender_avatar_url: peer ? peer.avatar_url : row.sender_avatar_url,
      call_type: resolvedCallType,
    };
  });
}

export async function fetchNotifications(params?: {
  limit?: number;
  offset?: number;
  unreadOnly?: boolean;
}): Promise<ServiceResult<UserNotificationRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: [] };
  }

  const limit = Math.max(1, Math.min(100, params?.limit ?? 25));
  const offset = Math.max(0, params?.offset ?? 0);

  let query = supabase
    .from('user_notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (params?.unreadOnly) {
    query = query.is('read_at', null);
  }

  const { data, error } = await query;
  if (error) return handleError(error, []);

  const hydrated = await hydrateNotificationSenders((data ?? []) as UserNotificationRecord[]);
  return { ok: true, data: hydrated };
}

export async function fetchUnreadNotificationCount(
  userId: string
): Promise<ServiceResult<number>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: 0 };
  }

  const { count, error } = await supabase
    .from('user_notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('read_at', null);

  if (error) return handleError(error, 0);
  return { ok: true, data: count ?? 0 };
}

export async function markNotificationReadById(id: string): Promise<ServiceResult<null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: null };
  }

  const { error } = await supabase
    .from('user_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
    .is('read_at', null);

  if (error) return handleError(error, null);
  return { ok: true, data: null };
}

export async function markAllNotificationsRead(userId: string): Promise<ServiceResult<number>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: 0 };
  }

  const rpcRes = await supabase.rpc('mark_all_notifications_read');
  if (!rpcRes.error) {
    return { ok: true, data: typeof rpcRes.data === 'number' ? rpcRes.data : 0 };
  }

  // Fallback when migration 0014 RPC has not been applied yet
  if (isSchemaPendingError(rpcRes.error)) {
    const { error } = await supabase
      .from('user_notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', userId)
      .is('read_at', null);
    if (error) return handleError(error, 0);
    return { ok: true, data: 0 };
  }

  return handleError(rpcRes.error, 0);
}

export async function markCallSessionNotificationsRead(params: {
  callSessionId: string;
  currentUserId: string;
  eventPrefix?: 'incoming_' | 'all';
}): Promise<ServiceResult<number>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: 0 };
  }
  if (!params.callSessionId || !params.currentUserId) {
    return { ok: false, code: 'validation', error: 'Call session ID is required.', data: 0 };
  }

  const eventPrefix: 'incoming_' | 'all' =
    params.eventPrefix === 'all' ? 'all' : 'incoming_';

  const rpcRes = await supabase.rpc('mark_call_notifications_read', {
    p_call_session_id: params.callSessionId,
    p_event_prefix: eventPrefix,
  });

  if (!rpcRes.error) {
    return { ok: true, data: typeof rpcRes.data === 'number' ? rpcRes.data : 0 };
  }

  if (isSchemaPendingError(rpcRes.error)) {
    let query = supabase
      .from('user_notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', params.currentUserId)
      .is('read_at', null)
      .eq('related_call_session_id', params.callSessionId)
      .eq('category', 'call');

    if (eventPrefix === 'incoming_') {
      query = query.like('event_type', 'incoming_%');
    }

    const { data, error } = await query.select('id');
    if (error) return handleError(error, 0);
    return { ok: true, data: Array.isArray(data) ? data.length : 0 };
  }

  return handleError(rpcRes.error, 0);
}

let notificationChannelSeq = 0;

export function subscribeToUserNotifications(
  userId: string,
  handlers: {
    onInsert: (notification: UserNotificationRecord) => void;
    onUpdate: (notification: UserNotificationRecord) => void;
    onStatusChange?: (status: string) => void;
  },
  accessToken?: string | null
): RealtimeChannel | null {
  if (!isSupabaseConfigured || !supabase) return null;

  if (accessToken) {
    supabase.realtime.setAuth(accessToken);
  }

  // Unique topic prevents async removeChannel() of a previous channel from
  // colliding with or tearing down a newly created subscription (StrictMode/reconnects).
  notificationChannelSeq += 1;
  const topic = `user-notifications:${userId}:${notificationChannelSeq}`;

  return supabase
    .channel(topic)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'user_notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        const raw = payload.new as UserNotificationRecord | undefined;
        if (!raw || raw.user_id !== userId) return;
        // Dispatch immediately so badge, panel, and pop-up update without waiting on RPC hydration
        handlers.onInsert(raw);
        if (raw.sender_id || (raw.category === 'call' && raw.related_call_session_id)) {
          void hydrateNotificationSenders([raw]).then(([hydrated]) => {
            if (hydrated && (hydrated.sender_name || hydrated.call_type)) {
              handlers.onUpdate(hydrated);
            }
          });
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'user_notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        const raw = payload.new as UserNotificationRecord | undefined;
        if (!raw || raw.user_id !== userId) return;
        handlers.onUpdate(raw);
        if (
          (raw.sender_id && !raw.sender_name) ||
          (raw.category === 'call' && raw.related_call_session_id && !raw.call_type)
        ) {
          void hydrateNotificationSenders([raw]).then(([hydrated]) => {
            if (hydrated && (hydrated.sender_name || hydrated.call_type)) {
              handlers.onUpdate(hydrated);
            }
          });
        }
      }
    )
    .subscribe((status) => {
      handlers.onStatusChange?.(status);
    });
}

export function removeNotificationChannel(channel: RealtimeChannel | null): void {
  if (channel && supabase) {
    void supabase.removeChannel(channel);
  }
}
