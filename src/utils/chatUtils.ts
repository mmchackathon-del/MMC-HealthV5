import type {
  CallSignalType,
  CallStatus,
  CallType,
  ChatMessageRecord,
  ConnectionQuality,
  ConversationRecord,
  IceServerConfig,
  TurnCredentialsResponse,
} from '../types/database';

export const ALLOWED_CHAT_DOC_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const ALLOWED_VOICE_MIMES = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
] as const;

export const MAX_CHAT_DOC_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_VOICE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VOICE_SECONDS = 300; // 5 minutes
export const MAX_CHAT_MESSAGE_LENGTH = 4000;

export function validateChatMessageBody(raw: string): {
  valid: boolean;
  sanitized: string;
  error?: string;
} {
  const sanitized = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!sanitized) {
    return { valid: false, sanitized: '', error: 'Message cannot be empty.' };
  }
  if (sanitized.length > MAX_CHAT_MESSAGE_LENGTH) {
    return {
      valid: false,
      sanitized: sanitized.slice(0, MAX_CHAT_MESSAGE_LENGTH),
      error: `Message must be ${MAX_CHAT_MESSAGE_LENGTH} characters or fewer.`,
    };
  }
  return { valid: true, sanitized };
}

export function validateChatAttachment(file: {
  name: string;
  type: string;
  size: number;
}): { valid: boolean; error?: string } {
  const normalizedMime = file.type.split(';')[0].trim().toLowerCase();
  if (
    !ALLOWED_CHAT_DOC_MIMES.includes(normalizedMime as (typeof ALLOWED_CHAT_DOC_MIMES)[number])
  ) {
    return {
      valid: false,
      error: 'Only PDF, JPEG, PNG, and WebP files are allowed in chat attachments.',
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'Selected file is empty.' };
  }
  if (file.size > MAX_CHAT_DOC_BYTES) {
    return { valid: false, error: 'Attachment must be 15 MB or smaller.' };
  }
  return { valid: true };
}

export function validateVoiceFile(file: {
  name: string;
  type: string;
  size: number;
  durationSeconds?: number;
}): { valid: boolean; error?: string } {
  const normalizedMime = file.type.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_VOICE_MIMES.includes(normalizedMime as (typeof ALLOWED_VOICE_MIMES)[number])) {
    return {
      valid: false,
      error: 'Unsupported audio format. Please use WebM, OGG, MP4, MP3, or WAV audio.',
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'Recorded voice message is empty.' };
  }
  if (file.size > MAX_VOICE_BYTES) {
    return { valid: false, error: 'Voice message must be 10 MB or smaller.' };
  }
  if (
    typeof file.durationSeconds === 'number' &&
    (file.durationSeconds < 0 || file.durationSeconds > MAX_VOICE_SECONDS)
  ) {
    return {
      valid: false,
      error: `Voice message must be ${MAX_VOICE_SECONDS / 60} minutes or shorter.`,
    };
  }
  return { valid: true };
}

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatVoiceDuration(totalSeconds: number | null | undefined): string {
  return formatCallDuration(totalSeconds ?? 0);
}

/**
 * Merges incoming realtime/RPC messages into the existing list idempotently
 * by `id` or `client_temp_id`, sorted chronologically ascending.
 */
export function mergeMessagesIdempotently(
  existing: ChatMessageRecord[],
  incoming: ChatMessageRecord[]
): ChatMessageRecord[] {
  const byId = new Map<string, ChatMessageRecord>();
  const tempToId = new Map<string, string>();

  const upsert = (msg: ChatMessageRecord) => {
    if (msg.client_temp_id && tempToId.has(msg.client_temp_id)) {
      const oldId = tempToId.get(msg.client_temp_id)!;
      if (oldId !== msg.id) {
        byId.delete(oldId);
      }
    }
    byId.set(msg.id, msg);
    if (msg.client_temp_id) {
      tempToId.set(msg.client_temp_id, msg.id);
    }
  };

  for (const m of existing) upsert(m);
  for (const m of incoming) upsert(m);

  return Array.from(byId.values()).sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function filterConversations(
  conversations: ConversationRecord[],
  query: string
): ConversationRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return conversations;
  return conversations.filter((conv) => {
    const hay = `${conv.peer_name ?? ''} ${conv.last_message_preview ?? ''} ${conv.conversation_type}`.toLowerCase();
    return hay.includes(q);
  });
}

export function countUnreadMessages(
  messages: ChatMessageRecord[],
  currentUserId: string,
  lastReadAt: string | null | undefined
): number {
  const readMs = lastReadAt ? Date.parse(lastReadAt) : 0;
  return messages.filter((m) => {
    if (m.sender_id === currentUserId) return false;
    if (m.message_type === 'call_event') return false;
    if (m.delivery_status === 'read') return false;
    const msgMs = Date.parse(m.created_at);
    return Number.isNaN(readMs) ? true : msgMs > readMs;
  }).length;
}

const VALID_CALL_TRANSITIONS: Record<CallStatus, CallStatus[]> = {
  ringing: ['accepted', 'declined', 'missed', 'ended', 'failed'],
  accepted: ['connected', 'ended', 'failed'],
  connected: ['ended', 'failed'],
  declined: [],
  missed: [],
  ended: [],
  failed: [],
};

export function canTransitionCallStatus(from: CallStatus, to: CallStatus): boolean {
  return VALID_CALL_TRANSITIONS[from]?.includes(to) ?? false;
}

export function getIceConnectionQuality(
  iceState: string | null | undefined,
  rttMs?: number | null
): ConnectionQuality {
  if (iceState === 'disconnected' || iceState === 'checking') {
    return 'reconnecting';
  }
  if (iceState === 'failed' || iceState === 'closed') {
    return 'poor';
  }
  if (iceState === 'connected' || iceState === 'completed') {
    if (typeof rttMs === 'number' && Number.isFinite(rttMs)) {
      if (rttMs <= 180) return 'good';
      if (rttMs <= 450) return 'fair';
      return 'poor';
    }
    return 'good';
  }
  return 'unknown';
}

export function buildPrivacySafeCallNotification(params: {
  callType: CallType;
  event: 'incoming' | 'missed' | 'accepted' | 'declined' | 'ended';
  callSessionId: string;
}): { title: string; body: string; tag: string; url: string } {
  const kind = params.callType === 'video' ? 'video' : 'audio';
  const titles: Record<typeof params.event, string> = {
    incoming: `Incoming SwasthyaSetu ${kind} call`,
    missed: `Missed SwasthyaSetu ${kind} call`,
    accepted: `SwasthyaSetu ${kind} call accepted`,
    declined: `SwasthyaSetu ${kind} call declined`,
    ended: `SwasthyaSetu ${kind} call ended`,
  };
  const bodies: Record<typeof params.event, string> = {
    incoming: 'Open SwasthyaSetu to answer or decline privately.',
    missed: 'Open Messages to review your call history.',
    accepted: 'Your consultation call is connecting.',
    declined: 'Open Messages to send a message or try again later.',
    ended: 'Open Messages to view consultation history.',
  };
  return {
    title: titles[params.event],
    body: bodies[params.event],
    tag: `careconnect-call-${params.callSessionId}`,
    url: '/messages',
  };
}

export const DEFAULT_PUBLIC_STUN_URLS: readonly string[] = [
  'stun:stun.cloudflare.com:3478',
  'stun:global.stun.twilio.com:3478',
  'stun:stun.nextcloud.com:443',
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
];

const ALLOWED_ICE_SCHEMES = ['stun:', 'stuns:', 'turn:', 'turns:'] as const;

function sanitizeIceServerList(raw: unknown): IceServerConfig[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: IceServerConfig[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as { urls?: unknown; username?: unknown; credential?: unknown };
    const urls = (Array.isArray(candidate.urls) ? candidate.urls : [candidate.urls])
      .filter((u): u is string => typeof u === 'string')
      .map((u) => u.trim())
      .filter((u) => ALLOWED_ICE_SCHEMES.some((scheme) => u.startsWith(scheme)));
    if (urls.length === 0) continue;
    const isTurn = urls.some((u) => u.startsWith('turn:') || u.startsWith('turns:'));
    const normalized: IceServerConfig = { urls: urls.length === 1 ? urls[0] : urls };
    if (isTurn) {
      if (typeof candidate.username === 'string' && candidate.username.trim()) {
        normalized.username = candidate.username.trim();
      }
      if (typeof candidate.credential === 'string' && candidate.credential.trim()) {
        normalized.credential = candidate.credential.trim();
      }
    }
    cleaned.push(normalized);
  }
  return cleaned;
}

export function buildDefaultStunIceServers(): IceServerConfig[] {
  return [{ urls: [...DEFAULT_PUBLIC_STUN_URLS] }];
}

export function normalizeTurnCredentialsResponse(raw: unknown): TurnCredentialsResponse {
  if (!raw || typeof raw !== 'object') {
    return {
      configured: false,
      mode: 'stun_only',
      ttlSeconds: 0,
      iceServers: buildDefaultStunIceServers(),
    };
  }
  const obj = raw as Partial<TurnCredentialsResponse>;
  const sanitizedServers = sanitizeIceServerList(obj.iceServers);
  const iceServers = sanitizedServers.length > 0 ? sanitizedServers : buildDefaultStunIceServers();
  const hasTurnServer = iceServers.some((s) => {
    const list = Array.isArray(s.urls) ? s.urls : [s.urls];
    return list.some((u) => u.startsWith('turn:') || u.startsWith('turns:'));
  });
  return {
    configured: Boolean(obj.configured) && hasTurnServer,
    mode:
      hasTurnServer && (obj.mode === 'ephemeral_hmac' || obj.mode === 'static_env')
        ? obj.mode
        : 'stun_only',
    ttlSeconds: typeof obj.ttlSeconds === 'number' && obj.ttlSeconds > 0 ? obj.ttlSeconds : 0,
    iceServers,
    notice: typeof obj.notice === 'string' && obj.notice.trim() ? obj.notice : undefined,
  };
}

export function detectMediaCapabilities(): {
  hasWebRTC: boolean;
  hasGetUserMedia: boolean;
  hasMediaRecorder: boolean;
  hasSetSinkId: boolean;
} {
  const hasWindow = typeof window !== 'undefined';
  const hasNav = typeof navigator !== 'undefined';
  return {
    hasWebRTC: hasWindow && typeof window.RTCPeerConnection === 'function',
    hasGetUserMedia:
      hasNav && Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'),
    hasMediaRecorder: hasWindow && typeof window.MediaRecorder === 'function',
    hasSetSinkId:
      hasWindow &&
      typeof HTMLMediaElement !== 'undefined' &&
      'setSinkId' in HTMLMediaElement.prototype,
  };
}

export type CallDisplayState =
  | 'idle'
  | 'calling'
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'rejected'
  | 'missed'
  | 'ended';

/**
 * Computes elapsed call seconds strictly from authoritative timestamps.
 * Returns 0 while calling, ringing, connecting, or before connectedAtIso exists.
 */
export function computeElapsedCallSeconds(
  connectedAtIso: string | null | undefined,
  nowMs: number = Date.now(),
  endedAtIso?: string | null
): number {
  if (!connectedAtIso) return 0;
  const startMs = Date.parse(connectedAtIso);
  if (!Number.isFinite(startMs)) return 0;
  const endMs = endedAtIso ? Date.parse(endedAtIso) : nowMs;
  if (!Number.isFinite(endMs) || endMs <= startMs) return 0;
  return Math.floor((endMs - startMs) / 1000);
}

const GENERIC_PLACEHOLDER_NAMES = new Set([
  'user',
  'patient',
  'doctor',
  'member',
  'swasthyasetu user',
  'swasthyasetu member',
]);

export function isGenericDisplayName(name: string | null | undefined): boolean {
  const cleaned = (name ?? '').trim().toLowerCase();
  return !cleaned || cleaned.length < 2 || GENERIC_PLACEHOLDER_NAMES.has(cleaned);
}

/**
 * Resolves a human-readable peer display name without showing generic
 * placeholder strings when a real authorized name is available.
 */
export function resolvePeerDisplayName(
  name: string | null | undefined,
  role?: 'patient' | 'doctor' | 'admin' | null
): string {
  const cleaned = (name ?? '').trim();
  if (cleaned && !isGenericDisplayName(cleaned)) {
    return cleaned.slice(0, 120);
  }
  if (role === 'doctor') return 'Doctor';
  if (role === 'patient') return 'Patient';
  return 'SwasthyaSetu Member';
}

export function extractOnlineUserIdsFromPresenceState(
  state: Record<string, unknown> | null | undefined
): string[] {
  if (!state || typeof state !== 'object') return [];
  const ids: string[] = [];
  for (const [key, value] of Object.entries(state)) {
    const trimmed = key.trim();
    if (!trimmed) continue;
    if (Array.isArray(value) && value.length > 0) {
      ids.push(trimmed);
    }
  }
  return Array.from(new Set(ids)).sort();
}

export function shouldAutoMarkConversationRead(params: {
  selectedConvId: string | null | undefined;
  targetConvId: string | null | undefined;
  visibilityState?: string | null;
}): boolean {
  if (!params.selectedConvId || !params.targetConvId) return false;
  if (params.selectedConvId !== params.targetConvId) return false;
  if (params.visibilityState && params.visibilityState !== 'visible') return false;
  return true;
}

export function isValidTypingBroadcast(params: {
  payload: unknown;
  currentUserId: string;
  expectedPeerId?: string | null;
}): { valid: boolean; userId: string; isTyping: boolean } {
  if (!params.payload || typeof params.payload !== 'object') {
    return { valid: false, userId: '', isTyping: false };
  }
  const obj = params.payload as { userId?: unknown; isTyping?: unknown };
  const userId = typeof obj.userId === 'string' ? obj.userId.trim() : '';
  if (!userId || userId === params.currentUserId) {
    return { valid: false, userId: '', isTyping: false };
  }
  if (params.expectedPeerId && userId !== params.expectedPeerId) {
    return { valid: false, userId: '', isTyping: false };
  }
  return { valid: true, userId, isTyping: Boolean(obj.isTyping) };
}

/**
 * Validates incoming WebRTC signaling payloads before applying to RTCPeerConnection.
 */
export function isValidCallSignalPayload(
  type: CallSignalType,
  payload: Record<string, unknown> | null | undefined
): boolean {
  if (!payload || typeof payload !== 'object') return false;
  if (type === 'offer' || type === 'answer' || type === 'renegotiate') {
    return typeof payload.sdp === 'string' && payload.sdp.length > 0;
  }
  if (type === 'ice_candidate') {
    return typeof payload.candidate === 'string';
  }
  if (type === 'hangup') {
    return true;
  }
  return false;
}

export function mapMediaErrorToFriendlyMessage(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera or microphone permission was denied. Please allow access in your browser settings and try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera or microphone was found on this device.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your camera or microphone is already being used by another app.';
    case 'OverconstrainedError':
      return 'The selected camera is unavailable. Try switching cameras or using audio only.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Unable to access your microphone or camera right now.';
  }
}
