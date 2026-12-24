import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateProfileCompletionTransition,
  formatCompletionDate,
  getProfileCompletionDetails,
  PROFILE_COMPLETION_FIELDS,
} from './profileCompletion';

const FULL_PROFILE = {
  display_name: 'Sita Rai',
  phone: '+977 9800000000',
  province: 'Bagmati Province',
  district: 'Kathmandu',
  municipality: 'Kathmandu Metropolitan City',
  date_of_birth: '1992-05-14',
  emergency_contact_name: 'Ram Rai',
  emergency_contact_phone: '+977 9800000001',
};

test('getProfileCompletionDetails tracks all 8 fields and lists missing ones accurately', () => {
  const empty = getProfileCompletionDetails(null);
  assert.equal(empty.percent, 0);
  assert.equal(empty.filledCount, 0);
  assert.equal(empty.totalCount, PROFILE_COMPLETION_FIELDS.length);
  assert.equal(empty.isComplete, false);
  assert.deepEqual(empty.missingFields, [...PROFILE_COMPLETION_FIELDS]);

  const partial = getProfileCompletionDetails({
    display_name: 'Sita Rai',
    phone: '   ',
    province: 'Bagmati Province',
  });
  assert.equal(partial.filledCount, 2);
  assert.equal(partial.percent, 25);
  assert.equal(partial.isComplete, false);
  assert.ok(partial.missingFields.includes('phone'));
  assert.ok(!partial.missingFields.includes('display_name'));

  const complete = getProfileCompletionDetails(FULL_PROFILE);
  assert.equal(complete.filledCount, 8);
  assert.equal(complete.percent, 100);
  assert.equal(complete.isComplete, true);
  assert.deepEqual(complete.missingFields, []);
});

test('evaluateProfileCompletionTransition never notifies when user is already at 100% on initial load', () => {
  const res = evaluateProfileCompletionTransition({
    previous: null,
    nextPercent: 100,
    nowIso: '2026-12-23T12:00:00.000Z',
  });
  assert.equal(res.shouldNotify, false);
  assert.equal(res.nextState.lastPercent, 100);
  assert.equal(res.nextState.completedAt, null);
  assert.equal(res.nextState.notifiedAt, 'pre_existing');
});

test('evaluateProfileCompletionTransition notifies strictly once on genuine incomplete -> 100% transition', () => {
  const t0 = evaluateProfileCompletionTransition({
    previous: null,
    nextPercent: 75,
    nowIso: '2026-12-23T12:00:00.000Z',
  });
  assert.equal(t0.shouldNotify, false);
  assert.equal(t0.nextState.lastPercent, 75);
  assert.equal(t0.nextState.notifiedAt, null);

  // Transition 75% -> 100% -> SHOULD notify once and stamp completedAt
  const t1 = evaluateProfileCompletionTransition({
    previous: t0.nextState,
    nextPercent: 100,
    nowIso: '2026-12-23T12:05:00.000Z',
  });
  assert.equal(t1.shouldNotify, true);
  assert.equal(t1.nextState.lastPercent, 100);
  assert.equal(t1.nextState.completedAt, '2026-12-23T12:05:00.000Z');
  assert.equal(t1.nextState.notifiedAt, '2026-12-23T12:05:00.000Z');

  // Refresh / revisit dashboard at 100% -> must NOT notify again
  const t2 = evaluateProfileCompletionTransition({
    previous: t1.nextState,
    nextPercent: 100,
    nowIso: '2026-12-23T12:10:00.000Z',
  });
  assert.equal(t2.shouldNotify, false);
  assert.equal(t2.nextState.completedAt, '2026-12-23T12:05:00.000Z');

  // User clears a field (100% -> 88%) -> clears displayed completion date while preserving notifiedAt
  const t3 = evaluateProfileCompletionTransition({
    previous: t2.nextState,
    nextPercent: 88,
    nowIso: '2026-12-23T12:15:00.000Z',
  });
  assert.equal(t3.shouldNotify, false);
  assert.equal(t3.nextState.lastPercent, 88);
  assert.equal(t3.nextState.completedAt, null);
  assert.equal(t3.nextState.notifiedAt, '2026-12-23T12:05:00.000Z');

  // User re-completes later (88% -> 100%) -> does NOT spam the first-time toast
  const t4 = evaluateProfileCompletionTransition({
    previous: t3.nextState,
    nextPercent: 100,
    nowIso: '2026-12-23T12:20:00.000Z',
  });
  assert.equal(t4.shouldNotify, false);
  assert.equal(t4.nextState.lastPercent, 100);
});

test('formatCompletionDate returns null for missing/invalid timestamps and formatted date for valid ISO', () => {
  assert.equal(formatCompletionDate(null, 'en'), null);
  assert.equal(formatCompletionDate('not-a-date', 'en'), null);
  const en = formatCompletionDate('2026-12-23T12:00:00.000Z', 'en');
  assert.ok(en && en.includes('2026'));
  const ne = formatCompletionDate('2026-12-23T12:00:00.000Z', 'ne');
  assert.ok(ne && ne.length > 0);
});
