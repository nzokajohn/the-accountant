import test from 'node:test';
import assert from 'node:assert/strict';
import { getIdleCountdown, isAppTabActive, IDLE_GRACE_MS, IDLE_LIMIT_MS } from '../src/utils/idleSession.js';

test('countdown stays at 05:00 while active, starts after 1 min idle, expires after grace + 5 min', () => {
  assert.equal(IDLE_LIMIT_MS, 5 * 60 * 1000);
  assert.deepEqual(getIdleCountdown(0), { remainingSec: 300, expired: false });
  assert.deepEqual(getIdleCountdown(IDLE_GRACE_MS), { remainingSec: 300, expired: false });
  assert.equal(getIdleCountdown(IDLE_GRACE_MS + 60_000).remainingSec, 240);
  assert.equal(getIdleCountdown(IDLE_GRACE_MS + IDLE_LIMIT_MS - 1).expired, false);
  assert.deepEqual(getIdleCountdown(IDLE_GRACE_MS + IDLE_LIMIT_MS), { remainingSec: 0, expired: true });
});

test('only a visible, focused app tab counts as activity', () => {
  const doc = (visibilityState, focused) => ({ visibilityState, hasFocus: () => focused });
  assert.equal(isAppTabActive(doc('visible', true)), true);
  assert.equal(isAppTabActive(doc('visible', false)), false, 'mouse over an unfocused window');
  assert.equal(isAppTabActive(doc('hidden', false)), false, 'user in another tab');
  assert.equal(isAppTabActive(undefined), false);
});
