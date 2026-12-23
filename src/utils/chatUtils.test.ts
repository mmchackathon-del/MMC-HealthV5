import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrivacySafeCallNotification,
  canTransitionCallStatus,
  computeElapsedCallSeconds,
  countUnreadMessages,
  extractOnlineUserIdsFromPresenceState,
  filterConversations,
  formatCallDuration,
  getIceConnectionQuality,
  isGenericDisplayName,
  isValidCallSignalPayload,
  isValidTypingBroadcast,
  mergeMessagesIdempotently,
  normalizeTurnCredentialsResponse,
  resolvePeerDisplayName,
  shouldAutoMarkConversationRead,
  validateChatAttachment,
  validateChatMessageBody,
  validateVoiceFile,
} from './chatUtils';
import type { ChatMessageRecord, ConversationRecord } from '../types/database';

function makeMsg(overrides: Partial<ChatMessageRecord> = {}): ChatMessageRecord {
  return {
    id: 'msg-1',
    conversation_id: 'conv-1',
    sender_id: 'user-a',
    message_type: 'text',
    body: 'Hello',
    attachment_path: null,
    attachment_name: null,
    attachment_mime: null,
    attachment_size_bytes: null,
    voice_duration_seconds: null,
    delivery_status: 'sent',
    read_at: null,
    client_temp_id: null,
    created_at: '2026-12-22T10:00:00Z',
    ...overrides,
  };
}

test('validateChatMessageBody trims control chars and blocks empty or oversized input', () => {
  assert.equal(validateChatMessageBody('   ').valid, false);
  assert.equal(validateChatMessageBody('a'.repeat(4001)).valid, false);
  const ok = validateChatMessageBody('  Hello\u0000 doctor  ');
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized, 'Hello doctor');
});

test('validateChatAttachment allows safe docs/images and rejects SVG/HTML/oversized files', () => {
  assert.equal(validateChatAttachment({ name: 'report.pdf', type: 'application/pdf', size: 1000 }).valid, true);
  assert.equal(validateChatAttachment({ name: 'scan.png', type: 'image/png', size: 5000 }).valid, true);
  assert.equal(validateChatAttachment({ name: 'xss.svg', type: 'image/svg+xml', size: 500 }).valid, false);
  assert.equal(validateChatAttachment({ name: 'page.html', type: 'text/html', size: 500 }).valid, false);
  assert.equal(validateChatAttachment({ name: 'huge.pdf', type: 'application/pdf', size: 16 * 1024 * 1024 }).valid, false);
  assert.equal(validateChatAttachment({ name: 'empty.pdf', type: 'application/pdf', size: 0 }).valid, false);
});

test('validateVoiceFile enforces audio MIME types, 10MB limit, and 5min max duration', () => {
  assert.equal(validateVoiceFile({ name: 'v.webm', type: 'audio/webm;codecs=opus', size: 5000, durationSeconds: 12 }).valid, true);
  assert.equal(validateVoiceFile({ name: 'v.mp3', type: 'audio/mpeg', size: 5000, durationSeconds: 300 }).valid, true);
  assert.equal(validateVoiceFile({ name: 'bad.exe', type: 'application/octet-stream', size: 5000, durationSeconds: 5 }).valid, false);
  assert.equal(validateVoiceFile({ name: 'long.webm', type: 'audio/webm', size: 5000, durationSeconds: 301 }).valid, false);
  assert.equal(validateVoiceFile({ name: 'big.webm', type: 'audio/webm', size: 11 * 1024 * 1024, durationSeconds: 50 }).valid, false);
});

test('mergeMessagesIdempotently deduplicates by id and client_temp_id and sorts ascending', () => {
  const existing = [
    makeMsg({ id: 'tmp-1', client_temp_id: 'c1', created_at: '2026-12-22T10:02:00Z', body: 'second' }),
    makeMsg({ id: 'm0', created_at: '2026-12-22T10:01:00Z', body: 'first' }),
  ];
  const incoming = [
    makeMsg({ id: 'm-real', client_temp_id: 'c1', created_at: '2026-12-22T10:02:00Z', body: 'second', delivery_status: 'delivered' }),
    makeMsg({ id: 'm0', created_at: '2026-12-22T10:01:00Z', body: 'first', delivery_status: 'read' }),
  ];
  const merged = mergeMessagesIdempotently(existing, incoming);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'm0');
  assert.equal(merged[0].delivery_status, 'read');
  assert.equal(merged[1].id, 'm-real');
  assert.equal(merged[1].delivery_status, 'delivered');
});

test('filterConversations and countUnreadMessages work accurately', () => {
  const convs: ConversationRecord[] = [
    {
      id: 'c1',
      conversation_type: 'appointment',
      patient_id: 'p1',
      doctor_id: 'd1',
      appointment_id: 'a1',
      last_message_at: '2026-12-22T10:00:00Z',
      last_message_preview: 'New message',
      created_at: '2026-12-22T09:00:00Z',
      updated_at: '2026-12-22T10:00:00Z',
      peer_name: 'Dr. Sharma',
    },
    {
      id: 'c2',
      conversation_type: 'direct_patient_doctor',
      patient_id: 'p1',
      doctor_id: 'd2',
      appointment_id: null,
      last_message_at: null,
      last_message_preview: null,
      created_at: '2026-12-22T08:00:00Z',
      updated_at: '2026-12-22T08:00:00Z',
      peer_name: 'Dr. Gurung',
    },
  ];
  assert.equal(filterConversations(convs, 'sharma').length, 1);
  assert.equal(filterConversations(convs, '').length, 2);

  const msgs = [
    makeMsg({ id: '1', sender_id: 'd1', created_at: '2026-12-22T10:00:00Z', delivery_status: 'sent' }),
    makeMsg({ id: '2', sender_id: 'p1', created_at: '2026-12-22T10:01:00Z', delivery_status: 'sent' }),
    makeMsg({ id: '3', sender_id: 'd1', created_at: '2026-12-22T10:02:00Z', message_type: 'call_event' }),
    makeMsg({ id: '4', sender_id: 'd1', created_at: '2026-12-22T10:05:00Z', delivery_status: 'delivered' }),
  ];
  assert.equal(countUnreadMessages(msgs, 'p1', '2026-12-22T10:01:00Z'), 1);
});

test('call lifecycle transitions, duration formatting, and ICE quality mapping work properly', () => {
  assert.equal(canTransitionCallStatus('ringing', 'accepted'), true);
  assert.equal(canTransitionCallStatus('ringing', 'declined'), true);
  assert.equal(canTransitionCallStatus('accepted', 'connected'), true);
  assert.equal(canTransitionCallStatus('ended', 'connected'), false);
  assert.equal(formatCallDuration(65), '01:05');
  assert.equal(formatCallDuration(3661), '01:01:01');
  assert.equal(getIceConnectionQuality('connected', 120), 'good');
  assert.equal(getIceConnectionQuality('connected', 300), 'fair');
  assert.equal(getIceConnectionQuality('connected', 700), 'poor');
  assert.equal(getIceConnectionQuality('disconnected'), 'reconnecting');
});

test('privacy-safe call notifications and TURN credential normalization protect sensitive data', () => {
  const notice = buildPrivacySafeCallNotification({
    callType: 'video',
    event: 'incoming',
    callSessionId: 'sess-123',
  });
  assert.equal(notice.url, '/messages');
  assert.equal(notice.title, 'Incoming SwasthyaSetu video call');
  assert.ok(!notice.body.toLowerCase().includes('diagnosis'));

  const unconfigured = normalizeTurnCredentialsResponse(null);
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.mode, 'stun_only');
  assert.equal(unconfigured.notice, undefined);
  const defaultUrls = unconfigured.iceServers.flatMap((s) =>
    Array.isArray(s.urls) ? s.urls : [s.urls]
  );
  assert.ok(defaultUrls.includes('stun:stun.cloudflare.com:3478'));
  assert.ok(defaultUrls.includes('stun:global.stun.twilio.com:3478'));
  assert.ok(defaultUrls.includes('stun:stun.nextcloud.com:443'));

  const invalid = normalizeTurnCredentialsResponse({
    configured: true,
    mode: 'ephemeral_hmac',
    iceServers: [{ urls: 'http://invalid.example.com' }],
  });
  assert.equal(invalid.configured, false);
  assert.equal(invalid.mode, 'stun_only');
  assert.ok(invalid.iceServers.length >= 1);

  const configured = normalizeTurnCredentialsResponse({
    configured: true,
    mode: 'ephemeral_hmac',
    ttlSeconds: 900,
    iceServers: [{ urls: 'turn:relay.example.org:3478', username: 'u', credential: 'c' }],
  });
  assert.equal(configured.configured, true);
  assert.equal(configured.mode, 'ephemeral_hmac');
});

test('computeElapsedCallSeconds uses authoritative timestamps and stays 0 before connect', () => {
  assert.equal(computeElapsedCallSeconds(null, Date.now()), 0);
  assert.equal(computeElapsedCallSeconds(undefined, Date.now()), 0);
  assert.equal(computeElapsedCallSeconds('invalid', Date.now()), 0);
  const start = '2026-12-23T10:00:00.000Z';
  const laterMs = Date.parse('2026-12-23T10:02:15.500Z');
  assert.equal(computeElapsedCallSeconds(start, laterMs), 135);
  assert.equal(computeElapsedCallSeconds(start, Date.parse('2026-12-23T09:59:00.000Z')), 0);
  assert.equal(computeElapsedCallSeconds(start, laterMs, '2026-12-23T10:00:42.000Z'), 42);
});

test('resolvePeerDisplayName prefers real names and falls back cleanly by role', () => {
  assert.equal(resolvePeerDisplayName('Dr. Aarti Thapa', 'doctor'), 'Dr. Aarti Thapa');
  assert.equal(resolvePeerDisplayName('  Sita Rai  ', 'patient'), 'Sita Rai');
  assert.equal(resolvePeerDisplayName('', 'doctor'), 'Doctor');
  assert.equal(resolvePeerDisplayName(null, 'patient'), 'Patient');
  assert.equal(resolvePeerDisplayName(' ', null), 'SwasthyaSetu Member');
});

test('isValidCallSignalPayload validates SDP, ICE candidate, and hangup signals', () => {
  assert.equal(isValidCallSignalPayload('offer', { type: 'offer', sdp: 'v=0...' }), true);
  assert.equal(isValidCallSignalPayload('renegotiate', { type: 'offer', sdp: 'v=0...' }), true);
  assert.equal(isValidCallSignalPayload('answer', { type: 'answer', sdp: '' }), false);
  assert.equal(isValidCallSignalPayload('ice_candidate', { candidate: 'candidate:1 1 udp' }), true);
  assert.equal(isValidCallSignalPayload('ice_candidate', { candidate: 123 }), false);
  assert.equal(isValidCallSignalPayload('hangup', {}), true);
  assert.equal(isValidCallSignalPayload('offer', null), false);
});

test('isGenericDisplayName and resolvePeerDisplayName ignore generic placeholders like User or Doctor', () => {
  assert.equal(isGenericDisplayName('User'), true);
  assert.equal(isGenericDisplayName('  patient '), true);
  assert.equal(isGenericDisplayName('Doctor'), true);
  assert.equal(isGenericDisplayName('SwasthyaSetu Member'), true);
  assert.equal(isGenericDisplayName('A'), true);
  assert.equal(isGenericDisplayName('Dr. Kiran Adhikari'), false);
  assert.equal(isGenericDisplayName('Sita'), false);

  assert.equal(resolvePeerDisplayName('User', 'doctor'), 'Doctor');
  assert.equal(resolvePeerDisplayName('User', 'patient'), 'Patient');
  assert.equal(resolvePeerDisplayName('Patient', null), 'SwasthyaSetu Member');
  assert.equal(resolvePeerDisplayName('Bikash Magar', 'patient'), 'Bikash Magar');
});

test('extractOnlineUserIdsFromPresenceState extracts active user IDs cleanly', () => {
  assert.deepEqual(extractOnlineUserIdsFromPresenceState(null), []);
  assert.deepEqual(
    extractOnlineUserIdsFromPresenceState({
      'user-b': [{ online_at: '2026-12-23T08:00:00Z' }],
      'user-a': [{ online_at: '2026-12-23T08:00:01Z' }],
      'user-empty': [],
      '   ': [{ online_at: '2026-12-23T08:00:02Z' }],
    }),
    ['user-a', 'user-b']
  );
});

test('shouldAutoMarkConversationRead only triggers when thread is open and tab is visible', () => {
  assert.equal(
    shouldAutoMarkConversationRead({
      selectedConvId: 'conv-1',
      targetConvId: 'conv-1',
      visibilityState: 'visible',
    }),
    true
  );
  assert.equal(
    shouldAutoMarkConversationRead({
      selectedConvId: 'conv-1',
      targetConvId: 'conv-1',
      visibilityState: 'hidden',
    }),
    false
  );
  assert.equal(
    shouldAutoMarkConversationRead({
      selectedConvId: 'conv-1',
      targetConvId: 'conv-2',
      visibilityState: 'visible',
    }),
    false
  );
  assert.equal(
    shouldAutoMarkConversationRead({
      selectedConvId: null,
      targetConvId: 'conv-1',
      visibilityState: 'visible',
    }),
    false
  );
});

test('isValidTypingBroadcast validates peer typing payloads and ignores self or wrong peer', () => {
  assert.deepEqual(
    isValidTypingBroadcast({
      payload: { userId: 'peer-1', isTyping: true },
      currentUserId: 'me-1',
      expectedPeerId: 'peer-1',
    }),
    { valid: true, userId: 'peer-1', isTyping: true }
  );
  assert.deepEqual(
    isValidTypingBroadcast({
      payload: { userId: 'me-1', isTyping: true },
      currentUserId: 'me-1',
      expectedPeerId: 'peer-1',
    }),
    { valid: false, userId: '', isTyping: false }
  );
  assert.deepEqual(
    isValidTypingBroadcast({
      payload: { userId: 'other-user', isTyping: true },
      currentUserId: 'me-1',
      expectedPeerId: 'peer-1',
    }),
    { valid: false, userId: '', isTyping: false }
  );
  assert.deepEqual(
    isValidTypingBroadcast({
      payload: null,
      currentUserId: 'me-1',
      expectedPeerId: 'peer-1',
    }),
    { valid: false, userId: '', isTyping: false }
  );
});


