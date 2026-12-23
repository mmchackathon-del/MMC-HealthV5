import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './supabase';
import type { ServiceResult } from './authService';
import type {
  AuthorizedPeerProfile,
  CallSessionRecord,
  CallSignalRecord,
  CallSignalType,
  CallStatus,
  CallType,
  ChatMessageRecord,
  ChatMessageType,
  ConnectionQuality,
  ConversationRecord,
  TurnCredentialsResponse,
} from '../types/database';
import {
  buildDefaultStunIceServers,
  countUnreadMessages,
  isGenericDisplayName,
  isValidTypingBroadcast,
  normalizeTurnCredentialsResponse,
  resolvePeerDisplayName,
  validateChatAttachment,
  validateChatMessageBody,
  validateVoiceFile,
} from '../utils/chatUtils';
import { sanitizeSingleLine } from '../utils/validation';

const CHAT_BUCKET = 'chat-media';
const NOT_CONFIGURED_MSG =
  'Supabase database is not configured yet. Connect VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY and run migration 0006_phase7_realtime_chat_webrtc.sql.';
const SCHEMA_PENDING_MSG =
  'Database migration 0006_phase7_realtime_chat_webrtc.sql has not been applied to the connected Supabase project yet.';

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
  return { ok: false, code: 'network', error: error.message ?? 'Database request failed.', data: fallback };
}

function safeFileSegment(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9._-]/g, '_').slice(0, 80) || 'file';
}

/**
 * Resolves ONLY authorized display names, https avatars, and roles for peer IDs.
 * Uses the SECURITY DEFINER RPC `get_authorized_peer_profiles` (migration 0014)
 * and safely falls back to verified `doctor_profiles` if migration 0014 is pending.
 * Never queries the non-existent `user_profiles` table and never leaks PII.
 */
export async function fetchAuthorizedPeerProfiles(
  peerIds: string[]
): Promise<Map<string, AuthorizedPeerProfile>> {
  const result = new Map<string, AuthorizedPeerProfile>();
  if (!isSupabaseConfigured || !supabase) return result;
  const uniqueIds = Array.from(new Set(peerIds.filter((id) => Boolean(id && id.trim()))));
  if (uniqueIds.length === 0) return result;

  const knownMeta = new Map<string, { role: AuthorizedPeerProfile['role']; avatar_url: string | null }>();

  try {
    const rpcRes = await supabase.rpc('get_authorized_peer_profiles', {
      p_peer_ids: uniqueIds,
    });
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      for (const row of rpcRes.data as AuthorizedPeerProfile[]) {
        if (!row?.user_id) continue;
        const cleanName = typeof row.display_name === 'string' ? row.display_name.trim() : '';
        const safeAvatar =
          typeof row.avatar_url === 'string' && row.avatar_url.startsWith('https://')
            ? row.avatar_url
            : null;
        knownMeta.set(row.user_id, { role: row.role, avatar_url: safeAvatar });
        if (!isGenericDisplayName(cleanName)) {
          result.set(row.user_id, {
            user_id: row.user_id,
            display_name: resolvePeerDisplayName(cleanName, row.role),
            avatar_url: safeAvatar,
            role: row.role,
          });
        }
      }
      if (result.size >= uniqueIds.length) {
        return result;
      }
    } else if (rpcRes.error) {
      console.warn(
        '[SwasthyaSetu] get_authorized_peer_profiles failed — ensure migrations 0014–0017 are applied.',
        { code: rpcRes.error.code ?? 'unknown' }
      );
    }
  } catch {
    console.warn(
      '[SwasthyaSetu] get_authorized_peer_profiles threw unexpectedly — trying safe fallbacks.'
    );
  }

  // Fallback 1: check verified doctor_profiles first so doctors keep real names & 'doctor' role
  const unresolvedAfterRpc = uniqueIds.filter((id) => !result.has(id));
  if (unresolvedAfterRpc.length > 0) {
    try {
      const { data } = await supabase
        .from('doctor_profiles')
        .select('user_id, full_name, photo_url')
        .in('user_id', unresolvedAfterRpc);
      for (const row of (data ?? []) as Array<{
        user_id: string;
        full_name: string | null;
        photo_url: string | null;
      }>) {
        const cleanName = typeof row.full_name === 'string' ? row.full_name.trim() : '';
        if (row.user_id && !isGenericDisplayName(cleanName)) {
          result.set(row.user_id, {
            user_id: row.user_id,
            display_name: resolvePeerDisplayName(cleanName, 'doctor'),
            avatar_url:
              typeof row.photo_url === 'string' && row.photo_url.startsWith('https://')
                ? row.photo_url
                : knownMeta.get(row.user_id)?.avatar_url ?? null,
            role: 'doctor',
          });
        }
      }
    } catch {
      // Safe fallback
    }
  }

  // Fallback 2: authorized profiles SELECT (strictly display_name & avatar_url, never PII)
  const unresolvedAfterDoctors = uniqueIds.filter((id) => !result.has(id));
  if (unresolvedAfterDoctors.length > 0) {
    try {
      const { data: profileRows, error: profileErr } = await supabase
        .from('profiles')
        .select('id, display_name, avatar_url')
        .in('id', unresolvedAfterDoctors);
      if (!profileErr && Array.isArray(profileRows)) {
        for (const row of profileRows as Array<{
          id: string;
          display_name: string | null;
          avatar_url: string | null;
        }>) {
          const cleanName = typeof row.display_name === 'string' ? row.display_name.trim() : '';
          if (row.id && !isGenericDisplayName(cleanName)) {
            const meta = knownMeta.get(row.id);
            const role = meta?.role ?? 'patient';
            result.set(row.id, {
              user_id: row.id,
              display_name: resolvePeerDisplayName(cleanName, role),
              avatar_url:
                typeof row.avatar_url === 'string' && row.avatar_url.startsWith('https://')
                  ? row.avatar_url
                  : meta?.avatar_url ?? null,
              role,
            });
          }
        }
      }
    } catch {
      // Blocked by RLS if migrations 0014–0017 are not applied
    }
  }

  // Fill any still-unresolved known peers with their role fallback
  for (const id of uniqueIds) {
    if (!result.has(id) && knownMeta.has(id)) {
      const meta = knownMeta.get(id)!;
      result.set(id, {
        user_id: id,
        display_name: resolvePeerDisplayName(null, meta.role),
        avatar_url: meta.avatar_url,
        role: meta.role,
      });
    }
  }

  return result;
}

/**
 * Safely resolves an exact conversation ID linked to an appointment ID for legacy
 * message/call notifications missing related_conversation_id.
 * Returns null if none or multiple conversations match (never guesses).
 */
export async function resolveConversationIdByAppointment(
  appointmentId: string
): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase || !appointmentId.trim()) return null;
  try {
    const { data, error } = await supabase
      .from('conversations')
      .select('id')
      .eq('appointment_id', appointmentId)
      .limit(2);
    if (error || !Array.isArray(data) || data.length !== 1) {
      return null;
    }
    const id = (data[0] as { id?: unknown }).id;
    return typeof id === 'string' && id.trim() ? id : null;
  } catch {
    return null;
  }
}

export async function fetchConversations(
  currentUserId: string
): Promise<ServiceResult<ConversationRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: [] };
  }

  const { data: convs, error } = await supabase
    .from('conversations')
    .select('*')
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false });

  if (error) return handleError(error, []);
  const list = (convs ?? []) as ConversationRecord[];
  if (list.length === 0) return { ok: true, data: [] };

  const convIds = list.map((c) => c.id);

  // Fetch conversation_members first so we can safely resolve peer_user_id even
  // on legacy schemas where conversations omit patient_id/doctor_id columns.
  const [membersRes, allMembersRes, unreadMsgsRes] = await Promise.all([
    supabase
      .from('conversation_members')
      .select('conversation_id, last_read_at')
      .eq('user_id', currentUserId),
    supabase
      .from('conversation_members')
      .select('conversation_id, user_id, member_role')
      .in('conversation_id', convIds)
      .neq('user_id', currentUserId),
    supabase
      .from('messages')
      .select('id, conversation_id, sender_id, message_type, delivery_status, created_at')
      .in('conversation_id', convIds)
      .neq('sender_id', currentUserId)
      .neq('delivery_status', 'read')
      .order('created_at', { ascending: false })
      .limit(500),
  ]);

  const memberPeerByConv = new Map<string, { user_id: string; role: 'patient' | 'doctor' }>();
  for (const m of (allMembersRes.data ?? []) as Array<{
    conversation_id: string;
    user_id: string;
    member_role?: string;
  }>) {
    if (m.conversation_id && m.user_id) {
      memberPeerByConv.set(m.conversation_id, {
        user_id: m.user_id,
        role: m.member_role === 'doctor' ? 'doctor' : 'patient',
      });
    }
  }

  const resolvePeerIdForConv = (c: ConversationRecord): string => {
    if (c.patient_id && c.doctor_id) {
      return c.patient_id === currentUserId ? c.doctor_id : c.patient_id;
    }
    return memberPeerByConv.get(c.id)?.user_id ?? c.patient_id ?? c.doctor_id ?? '';
  };

  const resolvePeerRoleForConv = (c: ConversationRecord): 'patient' | 'doctor' => {
    if (c.patient_id && c.doctor_id) {
      return c.patient_id === currentUserId ? 'doctor' : 'patient';
    }
    return memberPeerByConv.get(c.id)?.role ?? 'patient';
  };

  const peerIds = Array.from(
    new Set(list.map(resolvePeerIdForConv).filter((id) => Boolean(id)))
  );
  const peerMap = await fetchAuthorizedPeerProfiles(peerIds);

  const readMap = new Map<string, string | null>();
  for (const m of (membersRes.data ?? []) as Array<{ conversation_id: string; last_read_at: string | null }>) {
    readMap.set(m.conversation_id, m.last_read_at);
  }

  const msgsByConv = new Map<string, ChatMessageRecord[]>();
  for (const m of (unreadMsgsRes.data ?? []) as ChatMessageRecord[]) {
    const arr = msgsByConv.get(m.conversation_id) ?? [];
    arr.push(m);
    msgsByConv.set(m.conversation_id, arr);
  }

  return {
    ok: true,
    data: list.map((c) => {
      const peerId = resolvePeerIdForConv(c);
      const fallbackRole = resolvePeerRoleForConv(c);
      const peer = peerMap.get(peerId);
      const effectiveRole: 'patient' | 'doctor' =
        peer?.role === 'doctor' ? 'doctor' : peer?.role === 'patient' ? 'patient' : fallbackRole;
      const lastReadAt = readMap.get(c.id) ?? null;
      const unreadCount = countUnreadMessages(msgsByConv.get(c.id) ?? [], currentUserId, lastReadAt);
      return {
        ...c,
        peer_user_id: peerId,
        peer_role: effectiveRole,
        peer_name: resolvePeerDisplayName(peer?.display_name, effectiveRole),
        peer_avatar_url: peer?.avatar_url ?? null,
        last_read_at: lastReadAt,
        unread_count: unreadCount,
      };
    }),
  };
}

export async function ensureConversation(params: {
  patientId: string;
  doctorId: string;
  appointmentId?: string | null;
}): Promise<ServiceResult<ConversationRecord | null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: null };
  }
  const { data, error } = await supabase.rpc('ensure_patient_doctor_conversation', {
    p_patient_id: params.patientId,
    p_doctor_id: params.doctorId,
    p_appointment_id: params.appointmentId ?? null,
  });
  if (error) return handleError(error, null);
  return { ok: true, data: data as ConversationRecord };
}

export async function fetchConversationMessages(
  conversationId: string,
  limit = 100
): Promise<ServiceResult<ChatMessageRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: [] };
  }
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error) return handleError(error, []);
  return { ok: true, data: (data ?? []) as ChatMessageRecord[] };
}

export async function sendChatMessage(params: {
  conversationId: string;
  messageType: ChatMessageType;
  body?: string | null;
  attachmentPath?: string | null;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  attachmentSizeBytes?: number | null;
  voiceDurationSeconds?: number | null;
  clientTempId?: string | null;
}): Promise<ServiceResult<ChatMessageRecord | null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: null };
  }

  let bodyToSend = params.body ?? null;
  if (params.messageType === 'text') {
    const check = validateChatMessageBody(params.body ?? '');
    if (!check.valid) {
      return { ok: false, code: 'validation', error: check.error, data: null };
    }
    bodyToSend = check.sanitized;
  }

  const { data, error } = await supabase.rpc('send_chat_message', {
    p_conversation_id: params.conversationId,
    p_message_type: params.messageType,
    p_body: bodyToSend,
    p_attachment_path: params.attachmentPath ?? null,
    p_attachment_name: params.attachmentName ?? null,
    p_attachment_mime: params.attachmentMime ?? null,
    p_attachment_size_bytes: params.attachmentSizeBytes ?? null,
    p_voice_duration_seconds: params.voiceDurationSeconds ?? null,
    p_client_temp_id: params.clientTempId ?? null,
  });

  if (error) return handleError(error, null);
  return { ok: true, data: data as ChatMessageRecord };
}

const markReadInFlight = new Map<
  string,
  Promise<{ ok: boolean; markedNotificationCount: number }>
>();

export async function markConversationRead(
  conversationId: string,
  currentUserId: string,
  appointmentId?: string | null
): Promise<{ ok: boolean; markedNotificationCount: number }> {
  if (!isSupabaseConfigured || !supabase || !conversationId || !currentUserId) {
    return { ok: false, markedNotificationCount: 0 };
  }

  const key = `${currentUserId}:${conversationId}`;
  const existing = markReadInFlight.get(key);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<{ ok: boolean; markedNotificationCount: number }> => {
    const rpcRes = await supabase!.rpc('mark_conversation_as_read', {
      p_conversation_id: conversationId,
    });

    if (!rpcRes.error) {
      const markedNotificationCount =
        typeof rpcRes.data === 'number' && Number.isFinite(rpcRes.data) ? rpcRes.data : 0;
      return { ok: true, markedNotificationCount };
    }

    if (!isSchemaPendingError(rpcRes.error)) {
      return { ok: false, markedNotificationCount: 0 };
    }

    // Graceful fallback when migration 0017/0018 has not been applied yet
    const nowIso = new Date().toISOString();
    const updates: PromiseLike<{ error?: { message?: string } | null }>[] = [
      supabase!
        .from('conversation_members')
        .update({ last_read_at: nowIso, last_delivered_at: nowIso })
        .eq('conversation_id', conversationId)
        .eq('user_id', currentUserId),
      supabase!
        .from('messages')
        .update({ delivery_status: 'read', read_at: nowIso })
        .eq('conversation_id', conversationId)
        .neq('sender_id', currentUserId)
        .neq('delivery_status', 'read'),
      supabase!
        .from('user_notifications')
        .update({ read_at: nowIso })
        .eq('user_id', currentUserId)
        .is('read_at', null)
        .eq('related_conversation_id', conversationId)
        .in('category', ['message', 'call']),
      supabase!
        .from('user_notifications')
        .update({ read_at: nowIso })
        .eq('user_id', currentUserId)
        .is('read_at', null)
        .eq('related_route', `/messages?c=${conversationId}`)
        .in('category', ['message', 'call']),
    ];

    if (appointmentId) {
      updates.push(
        supabase!
          .from('user_notifications')
          .update({ read_at: nowIso })
          .eq('user_id', currentUserId)
          .is('read_at', null)
          .is('related_conversation_id', null)
          .eq('related_appointment_id', appointmentId)
          .in('category', ['message', 'call'])
      );
    }

    const results = await Promise.all(updates);
    const hasError = results.some((r) => Boolean(r?.error));
    return { ok: !hasError, markedNotificationCount: 0 };
  })().finally(() => {
    if (markReadInFlight.get(key) === task) {
      markReadInFlight.delete(key);
    }
  });

  markReadInFlight.set(key, task);
  return task;
}

export async function uploadChatDocument(params: {
  conversationId: string;
  file: File;
  clientTempId?: string;
}): Promise<ServiceResult<ChatMessageRecord | null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: null };
  }
  const check = validateChatAttachment({
    name: params.file.name,
    type: params.file.type,
    size: params.file.size,
  });
  if (!check.valid) {
    return { ok: false, code: 'validation', error: check.error, data: null };
  }

  const normalizedMime = params.file.type.split(';')[0].trim().toLowerCase();
  const storagePath = `${params.conversationId}/docs/${Date.now()}-${safeFileSegment(params.file.name)}`;

  const uploadRes = await supabase.storage.from(CHAT_BUCKET).upload(storagePath, params.file, {
    cacheControl: '0',
    upsert: false,
    contentType: normalizedMime,
  });
  if (uploadRes.error) {
    return { ok: false, code: 'network', error: uploadRes.error.message, data: null };
  }

  const msgRes = await sendChatMessage({
    conversationId: params.conversationId,
    messageType: 'document',
    body: sanitizeSingleLine(params.file.name).slice(0, 180),
    attachmentPath: storagePath,
    attachmentName: sanitizeSingleLine(params.file.name).slice(0, 180),
    attachmentMime: normalizedMime,
    attachmentSizeBytes: params.file.size,
    clientTempId: params.clientTempId ?? null,
  });
  if (!msgRes.ok) {
    await supabase.storage.from(CHAT_BUCKET).remove([storagePath]);
  }
  return msgRes;
}

export async function uploadVoiceMessage(params: {
  conversationId: string;
  blob: Blob;
  durationSeconds: number;
  clientTempId?: string;
}): Promise<ServiceResult<ChatMessageRecord | null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: null };
  }
  const mime = (params.blob.type || 'audio/webm').split(';')[0].trim().toLowerCase();
  const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : mime.includes('wav') ? 'wav' : 'webm';
  const fileName = `voice-${Date.now()}.${ext}`;

  const check = validateVoiceFile({
    name: fileName,
    type: mime,
    size: params.blob.size,
    durationSeconds: params.durationSeconds,
  });
  if (!check.valid) {
    return { ok: false, code: 'validation', error: check.error, data: null };
  }

  const storagePath = `${params.conversationId}/voice/${fileName}`;
  const uploadRes = await supabase.storage.from(CHAT_BUCKET).upload(storagePath, params.blob, {
    cacheControl: '0',
    upsert: false,
    contentType: mime,
  });
  if (uploadRes.error) {
    return { ok: false, code: 'network', error: uploadRes.error.message, data: null };
  }

  const msgRes = await sendChatMessage({
    conversationId: params.conversationId,
    messageType: 'voice',
    body: null,
    attachmentPath: storagePath,
    attachmentName: fileName,
    attachmentMime: mime,
    attachmentSizeBytes: params.blob.size,
    voiceDurationSeconds: Math.round(params.durationSeconds),
    clientTempId: params.clientTempId ?? null,
  });
  if (!msgRes.ok) {
    await supabase.storage.from(CHAT_BUCKET).remove([storagePath]);
  }
  return msgRes;
}

export async function createSignedChatMediaUrl(
  storagePath: string
): Promise<ServiceResult<string | null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: null };
  }
  const { data, error } = await supabase.storage.from(CHAT_BUCKET).createSignedUrl(storagePath, 120);
  if (error || !data?.signedUrl) {
    return {
      ok: false,
      code: 'network',
      error: error?.message ?? 'Could not create private media link.',
      data: null,
    };
  }
  return { ok: true, data: data.signedUrl };
}

export async function fetchCallHistory(
  currentUserId?: string | null
): Promise<ServiceResult<CallSessionRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: [] };
  }
  const { data, error } = await supabase
    .from('call_sessions')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(50);
  if (error) return handleError(error, []);
  const sessions = (data ?? []) as CallSessionRecord[];
  if (sessions.length === 0 || !currentUserId) return { ok: true, data: sessions };

  const peerIds = Array.from(
    new Set(sessions.map((s) => (s.initiated_by === currentUserId ? s.recipient_id : s.initiated_by)))
  );
  const peerMap = await fetchAuthorizedPeerProfiles(peerIds);

  return {
    ok: true,
    data: sessions.map((s) => {
      const peerId = s.initiated_by === currentUserId ? s.recipient_id : s.initiated_by;
      const peer = peerMap.get(peerId);
      const role = peer?.role === 'doctor' ? 'doctor' : peer?.role === 'patient' ? 'patient' : undefined;
      return {
        ...s,
        peer_user_id: peerId,
        peer_role: role,
        peer_name: resolvePeerDisplayName(peer?.display_name, role),
        peer_avatar_url: peer?.avatar_url ?? null,
      };
    }),
  };
}

/**
 * Fetches existing call signals written before the recipient subscribed
 * (prevents missed offers and early ICE candidates causing "Connecting..." hangs).
 */
export async function fetchCallSignals(
  callSessionId: string,
  currentUserId: string
): Promise<ServiceResult<CallSignalRecord[]>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: [] };
  }
  const { data, error } = await supabase
    .from('call_signals')
    .select('*')
    .eq('call_session_id', callSessionId)
    .eq('recipient_id', currentUserId)
    .order('created_at', { ascending: true });
  if (error) return handleError(error, []);
  return { ok: true, data: (data ?? []) as CallSignalRecord[] };
}

export async function startCallSession(params: {
  conversationId: string;
  callType: CallType;
  appointmentId?: string | null;
}): Promise<ServiceResult<CallSessionRecord | null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: null };
  }
  const { data, error } = await supabase.rpc('start_call_session', {
    p_conversation_id: params.conversationId,
    p_call_type: params.callType,
    p_appointment_id: params.appointmentId ?? null,
  });
  if (error) return handleError(error, null);
  return { ok: true, data: data as CallSessionRecord };
}

export async function updateCallSessionStatus(params: {
  callSessionId: string;
  newStatus: CallStatus;
  connectionQuality?: ConnectionQuality;
  endReason?: string;
}): Promise<ServiceResult<CallSessionRecord | null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: null };
  }
  const { data, error } = await supabase.rpc('update_call_session_status', {
    p_call_session_id: params.callSessionId,
    p_new_status: params.newStatus,
    p_connection_quality: params.connectionQuality ?? null,
    p_end_reason: params.endReason ?? null,
  });
  if (error) return handleError(error, null);
  return { ok: true, data: data as CallSessionRecord };
}

export async function sendCallSignal(params: {
  callSessionId: string;
  senderId: string;
  recipientId: string;
  signalType: CallSignalType;
  payload: Record<string, unknown>;
}): Promise<ServiceResult<CallSignalRecord | null>> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'not_configured', error: NOT_CONFIGURED_MSG, data: null };
  }
  const { data, error } = await supabase
    .from('call_signals')
    .insert({
      call_session_id: params.callSessionId,
      sender_id: params.senderId,
      recipient_id: params.recipientId,
      signal_type: params.signalType,
      payload: params.payload,
    })
    .select('*')
    .single();
  if (error) return handleError(error, null);
  return { ok: true, data: data as CallSignalRecord };
}

export async function fetchTurnIceServers(
  accessToken: string | null | undefined
): Promise<TurnCredentialsResponse> {
  if (!accessToken) {
    return {
      configured: false,
      mode: 'stun_only',
      ttlSeconds: 0,
      iceServers: buildDefaultStunIceServers(),
    };
  }
  try {
    const res = await fetch('/api/turn-credentials', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        configured: false,
        mode: 'stun_only',
        ttlSeconds: 0,
        iceServers: buildDefaultStunIceServers(),
      };
    }
    const json = await res.json();
    return normalizeTurnCredentialsResponse(json);
  } catch {
    return {
      configured: false,
      mode: 'stun_only',
      ttlSeconds: 0,
      iceServers: buildDefaultStunIceServers(),
    };
  }
}

let chatChannelSeq = 0;
const pendingConvTopicRemovals = new Map<string, Promise<unknown>>();

export interface ConversationSubscriptionHandle {
  sendTyping: (isTyping: boolean) => void;
  close: () => void;
}

export function subscribeToConversation(
  conversationId: string,
  currentUserId: string,
  handlers: {
    expectedPeerId?: string | null;
    onMessage: (msg: ChatMessageRecord) => void;
    onMessageUpdate: (msg: ChatMessageRecord) => void;
    onTyping: (payload: { userId: string; isTyping: boolean }) => void;
  }
): ConversationSubscriptionHandle | null {
  if (!isSupabaseConfigured || !supabase) return null;

  // Deterministic topic shared by both participants so typing broadcasts reach the peer
  const topic = `conv-live:${conversationId}`;
  let disposed = false;
  let activeChannel: RealtimeChannel | null = null;
  let subscribed = false;

  const attach = async () => {
    const prevRemoval = pendingConvTopicRemovals.get(topic);
    if (prevRemoval) {
      await prevRemoval.catch(() => undefined);
    }
    if (disposed || !supabase) return;

    const channel = supabase.channel(topic, {
      config: {
        broadcast: { self: false },
      },
    });
    activeChannel = channel;

    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          if (disposed || activeChannel !== channel) return;
          if (payload.new) {
            handlers.onMessage(payload.new as ChatMessageRecord);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          if (disposed || activeChannel !== channel) return;
          if (payload.new) {
            handlers.onMessageUpdate(payload.new as ChatMessageRecord);
          }
        }
      )
      .on('broadcast', { event: 'typing' }, (event) => {
        if (disposed || activeChannel !== channel) return;
        const validated = isValidTypingBroadcast({
          payload: event.payload,
          currentUserId,
          expectedPeerId: handlers.expectedPeerId,
        });
        if (validated.valid) {
          handlers.onTyping({ userId: validated.userId, isTyping: validated.isTyping });
        }
      })
      .subscribe((status) => {
        if (disposed || activeChannel !== channel) return;
        subscribed = status === 'SUBSCRIBED';
      });
  };

  void attach();

  return {
    sendTyping: (isTyping: boolean) => {
      if (disposed || !activeChannel || !subscribed) return;
      void activeChannel.send({
        type: 'broadcast',
        event: 'typing',
        payload: { userId: currentUserId, isTyping: Boolean(isTyping) },
      });
    },
    close: () => {
      disposed = true;
      subscribed = false;
      const ch = activeChannel;
      activeChannel = null;
      if (ch && supabase) {
        const removal = supabase.removeChannel(ch).catch(() => undefined);
        pendingConvTopicRemovals.set(topic, removal);
        void removal.finally(() => {
          if (pendingConvTopicRemovals.get(topic) === removal) {
            pendingConvTopicRemovals.delete(topic);
          }
        });
      }
    },
  };
}

export function subscribeToCallSignals(
  callSessionId: string,
  currentUserId: string,
  onSignal: (signal: CallSignalRecord) => void,
  onStatusChange?: (status: string) => void
): RealtimeChannel | null {
  if (!isSupabaseConfigured || !supabase) return null;
  chatChannelSeq += 1;
  return supabase
    .channel(`call-sig:${callSessionId}:${currentUserId}:${chatChannelSeq}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'call_signals',
        filter: `call_session_id=eq.${callSessionId}`,
      },
      (payload) => {
        const sig = payload.new as CallSignalRecord | undefined;
        if (sig && sig.recipient_id === currentUserId) {
          onSignal(sig);
        }
      }
    )
    .subscribe((status) => {
      onStatusChange?.(status);
    });
}

export function subscribeToIncomingCalls(
  currentUserId: string,
  handlers: {
    onIncomingCall: (session: CallSessionRecord) => void;
    onCallUpdate: (session: CallSessionRecord) => void;
    onStatusChange?: (status: string) => void;
  }
): RealtimeChannel | null {
  if (!isSupabaseConfigured || !supabase) return null;
  chatChannelSeq += 1;
  return supabase
    .channel(`user-calls:${currentUserId}:${chatChannelSeq}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'call_sessions',
        filter: `recipient_id=eq.${currentUserId}`,
      },
      (payload) => {
        if (payload.new) {
          handlers.onIncomingCall(payload.new as CallSessionRecord);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'call_sessions',
      },
      (payload) => {
        const row = payload.new as CallSessionRecord | undefined;
        if (row && (row.initiated_by === currentUserId || row.recipient_id === currentUserId)) {
          handlers.onCallUpdate(row);
        }
      }
    )
    .subscribe((status) => {
      handlers.onStatusChange?.(status);
    });
}

/**
 * Listens for conversation updates and new messages across all threads the
 * current user participates in (RLS enforces membership server-side) so
 * sidebar previews and unread counts stay live without manual refresh.
 */
export function subscribeToUserConversations(
  currentUserId: string,
  handlers: {
    onConversationUpdate: (conversation: ConversationRecord) => void;
    onNewMessage: (message: ChatMessageRecord) => void;
  }
): RealtimeChannel | null {
  if (!isSupabaseConfigured || !supabase) return null;
  chatChannelSeq += 1;
  return supabase
    .channel(`user-convs:${currentUserId}:${chatChannelSeq}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'conversations',
      },
      (payload) => {
        const conv = payload.new as ConversationRecord | undefined;
        if (conv && (conv.patient_id === currentUserId || conv.doctor_id === currentUserId)) {
          handlers.onConversationUpdate(conv);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
      },
      (payload) => {
        const msg = payload.new as ChatMessageRecord | undefined;
        if (msg) {
          handlers.onNewMessage(msg);
        }
      }
    )
    .subscribe();
}

export function removeRealtimeChannel(channel: RealtimeChannel | null): void {
  if (channel && supabase) {
    void supabase.removeChannel(channel);
  }
}
