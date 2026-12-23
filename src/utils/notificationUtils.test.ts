import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countUnreadNotifications,
  doesNotificationMatchCallSession,
  doesNotificationMatchConversation,
  filterNotificationsByTab,
  formatRelativeNotificationTime,
  getCallNotificationType,
  markCallSessionNotificationsReadInList,
  markConversationNotificationsReadInList,
  mergeNotificationsIdempotently,
  resolveNotificationRoute,
  sanitizeNotificationText,
  shouldShowNotificationPopup,
} from './notificationUtils';
import type { UserNotificationRecord } from '../types/database';

function makeNotice(overrides: Partial<UserNotificationRecord> = {}): UserNotificationRecord {
  return {
    id: 'n-1',
    user_id: 'user-a',
    sender_id: 'user-b',
    category: 'message',
    event_type: 'new_message',
    title: 'New message from Dr. Sharma',
    body: 'Please bring your lab report tomorrow.',
    related_appointment_id: null,
    related_conversation_id: 'conv-1',
    related_call_session_id: null,
    related_route: '/messages?c=conv-1',
    read_at: null,
    created_at: '2026-12-23T08:00:00Z',
    ...overrides,
  };
}

test('sanitizeNotificationText strips control characters and clamps length', () => {
  assert.equal(sanitizeNotificationText('  Hello\u0000   world  '), 'Hello world');
  assert.equal(sanitizeNotificationText('x'.repeat(250), 200).length, 200);
  assert.equal(sanitizeNotificationText(null), '');
});

test('resolveNotificationRoute blocks unsafe schemes/external URLs and falls back safely', () => {
  assert.equal(
    resolveNotificationRoute(makeNotice({ related_route: 'https://evil.example/phish' })),
    '/messages?c=conv-1'
  );
  assert.equal(
    resolveNotificationRoute(makeNotice({ related_route: 'javascript:alert(1)' })),
    '/messages?c=conv-1'
  );
  assert.equal(
    resolveNotificationRoute(makeNotice({ related_route: '//evil.example' })),
    '/messages?c=conv-1'
  );
  assert.equal(
    resolveNotificationRoute(
      makeNotice({
        category: 'appointment',
        event_type: 'appointment_updated',
        related_conversation_id: null,
        related_route: '/appointments/abc-123',
      })
    ),
    '/appointments/abc-123'
  );
  assert.equal(
    resolveNotificationRoute(
      makeNotice({
        related_route: null,
        related_conversation_id: null,
        related_appointment_id: null,
        category: 'support',
        event_type: 'contact_inquiry_submitted',
      })
    ),
    '/dashboard/admin'
  );
  // Legacy chat notification with related_appointment_id and no conversation ID must NEVER open /appointments
  assert.equal(
    resolveNotificationRoute(
      makeNotice({
        category: 'message',
        event_type: 'chat_message',
        related_route: null,
        related_conversation_id: null,
        related_appointment_id: 'appt-999',
      })
    ),
    '/messages'
  );
  // Even if a stale related_route points to /appointments, message_received must open Messages
  assert.equal(
    resolveNotificationRoute(
      makeNotice({
        category: 'message',
        event_type: 'message_received',
        related_route: '/appointments/appt-999',
        related_conversation_id: 'conv-42',
        related_appointment_id: 'appt-999',
      })
    ),
    '/messages?c=conv-42'
  );
  // Call notifications with appointment_id and no conversation_id stay in /messages
  assert.equal(
    resolveNotificationRoute(
      makeNotice({
        category: 'call',
        event_type: 'incoming_audio_call',
        related_route: null,
        related_conversation_id: null,
        related_appointment_id: 'appt-123',
      })
    ),
    '/messages'
  );
  // Genuine appointment notifications still route to /appointments/<id>
  assert.equal(
    resolveNotificationRoute(
      makeNotice({
        category: 'appointment',
        event_type: 'appointment_confirmed',
        related_route: null,
        related_conversation_id: null,
        related_appointment_id: 'appt-123',
      })
    ),
    '/appointments/appt-123'
  );
});

test('mergeNotificationsIdempotently deduplicates by id and dedupe_key and sorts newest first', () => {
  const existing = [
    makeNotice({ id: 'n-old', dedupe_key: 'dk-1', created_at: '2026-12-23T07:00:00Z' }),
    makeNotice({ id: 'n-2', created_at: '2026-12-23T08:00:00Z', read_at: null }),
  ];
  const incoming = [
    makeNotice({ id: 'n-new', dedupe_key: 'dk-1', created_at: '2026-12-23T09:00:00Z' }),
    makeNotice({ id: 'n-2', created_at: '2026-12-23T08:00:00Z', read_at: '2026-12-23T08:05:00Z' }),
  ];
  const merged = mergeNotificationsIdempotently(existing, incoming);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'n-new');
  assert.equal(merged[1].id, 'n-2');
  assert.equal(merged[1].read_at, '2026-12-23T08:05:00Z');
});

test('mergeNotificationsIdempotently preserves hydrated sender_name and avatar on bare UPDATE payloads', () => {
  const existing = [
    makeNotice({
      id: 'n-hydrated',
      sender_name: 'Asha Thapa',
      sender_avatar_url: 'https://example.com/asha.png',
      read_at: null,
    }),
  ];
  const bareUpdate = [
    makeNotice({
      id: 'n-hydrated',
      sender_name: undefined,
      sender_avatar_url: null,
      read_at: '2026-12-23T08:10:00Z',
    }),
  ];
  const merged = mergeNotificationsIdempotently(existing, bareUpdate);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].sender_name, 'Asha Thapa');
  assert.equal(merged[0].sender_avatar_url, 'https://example.com/asha.png');
  assert.equal(merged[0].read_at, '2026-12-23T08:10:00Z');
});

test('countUnreadNotifications and filterNotificationsByTab compute accurately', () => {
  const list = [
    makeNotice({ id: '1', read_at: null }),
    makeNotice({ id: '2', read_at: '2026-12-23T08:00:00Z' }),
    makeNotice({ id: '3', read_at: null }),
  ];
  assert.equal(countUnreadNotifications(list), 2);
  assert.equal(filterNotificationsByTab(list, 'all').length, 3);
  assert.equal(filterNotificationsByTab(list, 'unread').length, 2);
});

test('shouldShowNotificationPopup enforces self-sender, call-overlay, active-thread, and dedupe suppression', () => {
  const seen = new Set<string>();
  const base = makeNotice();

  // Normal case -> show
  assert.equal(
    shouldShowNotificationPopup({
      notification: base,
      currentUserId: 'user-a',
      currentPath: '/dashboard',
      hasActiveCallOverlay: false,
      seenIds: seen,
    }),
    true
  );

  // Wrong recipient -> suppress
  assert.equal(
    shouldShowNotificationPopup({
      notification: base,
      currentUserId: 'user-z',
      currentPath: '/dashboard',
      hasActiveCallOverlay: false,
      seenIds: seen,
    }),
    false
  );

  // Sender should never get notified for own action
  assert.equal(
    shouldShowNotificationPopup({
      notification: makeNotice({ sender_id: 'user-a' }),
      currentUserId: 'user-a',
      currentPath: '/dashboard',
      hasActiveCallOverlay: false,
      seenIds: seen,
    }),
    false
  );

  // Active call overlay -> never cover call controls
  assert.equal(
    shouldShowNotificationPopup({
      notification: base,
      currentUserId: 'user-a',
      currentPath: '/dashboard',
      hasActiveCallOverlay: true,
      seenIds: seen,
    }),
    false
  );

  // Incoming call notice -> CallOverlay handles it natively
  assert.equal(
    shouldShowNotificationPopup({
      notification: makeNotice({ category: 'call', event_type: 'incoming_video_call' }),
      currentUserId: 'user-a',
      currentPath: '/dashboard',
      hasActiveCallOverlay: false,
      seenIds: seen,
    }),
    false
  );

  // Already viewing that exact conversation -> suppress
  assert.equal(
    shouldShowNotificationPopup({
      notification: base,
      currentUserId: 'user-a',
      currentPath: '/messages',
      currentSearch: '?c=conv-1',
      hasActiveCallOverlay: false,
      seenIds: seen,
    }),
    false
  );

  // Already seen ID -> suppress duplicate pop-up
  seen.add(base.id);
  assert.equal(
    shouldShowNotificationPopup({
      notification: base,
      currentUserId: 'user-a',
      currentPath: '/dashboard',
      hasActiveCallOverlay: false,
      seenIds: seen,
    }),
    false
  );
});

test('formatRelativeNotificationTime handles English and Nepali output', () => {
  const nowIso = new Date().toISOString();
  assert.equal(formatRelativeNotificationTime(nowIso, 'en'), 'Just now');
  assert.equal(formatRelativeNotificationTime(nowIso, 'ne'), 'भर्खरै');
  assert.equal(formatRelativeNotificationTime('not-a-date', 'en'), '');
});

test('doesNotificationMatchConversation matches conversation messages/calls without affecting appointments', () => {
  assert.equal(
    doesNotificationMatchConversation(
      makeNotice({ related_conversation_id: 'conv-1' }),
      'conv-1',
      'appt-1'
    ),
    true
  );
  assert.equal(
    doesNotificationMatchConversation(
      makeNotice({
        related_conversation_id: null,
        related_route: '/messages?c=conv-1',
      }),
      'conv-1'
    ),
    true
  );
  assert.equal(
    doesNotificationMatchConversation(
      makeNotice({
        category: 'call',
        event_type: 'call_missed_video',
        related_conversation_id: null,
        related_route: '/messages',
        related_appointment_id: 'appt-1',
      }),
      'conv-1',
      'appt-1'
    ),
    true
  );
  assert.equal(
    doesNotificationMatchConversation(
      makeNotice({
        category: 'appointment',
        event_type: 'appointment_confirmed',
        related_conversation_id: null,
        related_route: '/appointments/appt-1',
        related_appointment_id: 'appt-1',
      }),
      'conv-1',
      'appt-1'
    ),
    false
  );
  assert.equal(
    doesNotificationMatchConversation(
      makeNotice({ related_conversation_id: 'conv-2', related_route: '/messages?c=conv-2' }),
      'conv-1'
    ),
    false
  );
});

test('markConversationNotificationsReadInList marks only matching unread conversation notifications', () => {
  const list = [
    makeNotice({ id: 'm1', related_conversation_id: 'conv-1', read_at: null }),
    makeNotice({
      id: 'c1',
      category: 'call',
      event_type: 'call_missed_video',
      related_conversation_id: 'conv-1',
      read_at: null,
    }),
    makeNotice({
      id: 'm2',
      related_conversation_id: 'conv-2',
      related_route: '/messages?c=conv-2',
      read_at: null,
    }),
    makeNotice({
      id: 'm2-stale-route',
      related_conversation_id: 'conv-2',
      related_route: '/messages?c=conv-1',
      read_at: null,
    }),
    makeNotice({
      id: 'a1',
      category: 'appointment',
      event_type: 'appointment_confirmed',
      related_conversation_id: null,
      related_appointment_id: 'appt-1',
      related_route: '/appointments/appt-1',
      read_at: null,
    }),
    makeNotice({
      id: 'm0',
      related_conversation_id: 'conv-1',
      read_at: '2026-12-23T07:00:00Z',
    }),
  ];

  const readAt = '2026-12-23T08:30:00Z';
  const result = markConversationNotificationsReadInList(list, 'conv-1', readAt, 'appt-1');
  assert.deepEqual(result.markedIds, ['m1', 'c1']);
  assert.equal(result.next.find((n) => n.id === 'm1')?.read_at, readAt);
  assert.equal(result.next.find((n) => n.id === 'c1')?.read_at, readAt);
  assert.equal(result.next.find((n) => n.id === 'm2')?.read_at, null);
  assert.equal(result.next.find((n) => n.id === 'a1')?.read_at, null);
  assert.equal(result.next.find((n) => n.id === 'm0')?.read_at, '2026-12-23T07:00:00Z');

  const noOp = markConversationNotificationsReadInList(result.next, 'conv-1', readAt, 'appt-1');
  assert.deepEqual(noOp.markedIds, []);
  assert.equal(noOp.next, result.next);
});

test('getCallNotificationType accurately distinguishes video, audio, and non-call notifications', () => {
  assert.equal(
    getCallNotificationType(
      makeNotice({
        category: 'call',
        event_type: 'incoming_video_call',
        title: 'Incoming video call',
      })
    ),
    'video'
  );
  assert.equal(
    getCallNotificationType(
      makeNotice({
        category: 'call',
        event_type: 'call_missed_video',
        title: 'Missed video call',
      })
    ),
    'video'
  );
  assert.equal(
    getCallNotificationType(
      makeNotice({
        category: 'call',
        event_type: 'call_missed',
        title: 'Missed call',
        call_type: 'video',
      })
    ),
    'video'
  );
  assert.equal(
    getCallNotificationType(
      makeNotice({
        category: 'call',
        event_type: 'incoming_audio_call',
        title: 'Incoming audio call',
      })
    ),
    'audio'
  );
  assert.equal(
    getCallNotificationType(
      makeNotice({
        category: 'call',
        event_type: 'call_ended',
        title: 'Call ended',
        call_type: 'audio',
      })
    ),
    'audio'
  );
  assert.equal(getCallNotificationType(makeNotice({ category: 'message' })), null);
});

test('shouldShowNotificationPopup suppresses missed/terminal call popups when viewing that exact conversation', () => {
  const seen = new Set<string>();
  const missedCallNotice = makeNotice({
    id: 'call-missed-1',
    category: 'call',
    event_type: 'call_missed_video',
    related_conversation_id: 'conv-1',
    related_call_session_id: 'session-1',
    related_route: '/messages?c=conv-1',
  });

  assert.equal(
    shouldShowNotificationPopup({
      notification: missedCallNotice,
      currentUserId: 'user-a',
      currentPath: '/messages',
      currentSearch: '?c=conv-1',
      hasActiveCallOverlay: false,
      seenIds: seen,
    }),
    false
  );

  assert.equal(
    shouldShowNotificationPopup({
      notification: missedCallNotice,
      currentUserId: 'user-a',
      currentPath: '/messages',
      currentSearch: '?c=conv-2',
      hasActiveCallOverlay: false,
      seenIds: seen,
    }),
    true
  );
});

test('doesNotificationMatchCallSession and markCallSessionNotificationsReadInList distinguish incoming alerts from missed calls and other sessions', () => {
  const incoming1 = makeNotice({
    id: 'in-1',
    category: 'call',
    event_type: 'incoming_video_call',
    related_call_session_id: 'call-1',
    dedupe_key: 'call-start:call-1',
    read_at: null,
  });
  const missed1 = makeNotice({
    id: 'missed-1',
    category: 'call',
    event_type: 'call_missed_video',
    related_call_session_id: 'call-1',
    dedupe_key: 'call-terminal:call-1:user-a',
    read_at: null,
  });
  const incoming2 = makeNotice({
    id: 'in-2',
    category: 'call',
    event_type: 'incoming_audio_call',
    related_call_session_id: 'call-2',
    dedupe_key: 'call-start:call-2',
    read_at: null,
  });

  assert.equal(doesNotificationMatchCallSession(incoming1, 'call-1', 'incoming_'), true);
  assert.equal(doesNotificationMatchCallSession(missed1, 'call-1', 'incoming_'), false);
  assert.equal(doesNotificationMatchCallSession(missed1, 'call-1', 'all'), true);

  const readAt = '2026-12-23T08:45:00Z';
  const incomingOnly = markCallSessionNotificationsReadInList(
    [incoming1, missed1, incoming2],
    'call-1',
    readAt,
    'incoming_'
  );
  assert.deepEqual(incomingOnly.markedIds, ['in-1']);
  assert.equal(incomingOnly.next.find((n) => n.id === 'in-1')?.read_at, readAt);
  assert.equal(incomingOnly.next.find((n) => n.id === 'missed-1')?.read_at, null);
  assert.equal(incomingOnly.next.find((n) => n.id === 'in-2')?.read_at, null);

  const markAllForSession = markCallSessionNotificationsReadInList(
    incomingOnly.next,
    'call-1',
    readAt,
    'all'
  );
  assert.deepEqual(markAllForSession.markedIds, ['missed-1']);
  assert.equal(markAllForSession.next.find((n) => n.id === 'missed-1')?.read_at, readAt);
  assert.equal(markAllForSession.next.find((n) => n.id === 'in-2')?.read_at, null);
});

