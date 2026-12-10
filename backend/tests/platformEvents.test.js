import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  recordPlatformEvent,
  anonymizeUserEventsOnDeletion,
  readPlatformEvents,
  hashDeletedUser,
  getMaintenanceBanner,
  setMaintenanceBanner
} from '../utils/platformEvents.js';

test('platformEvents records signups, bug reports, releases, and RODO-anonymizes user on deletion', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plat-evts-'));
  try {
    const joinedAt = new Date(Date.now() - 10 * 86400000).toISOString();
    recordPlatformEvent(tmpDir, {
      type: 'user_registered',
      username: 'jan_kowalski',
      role: 'jdg',
      appVersion: 'v1.0.0',
      meta: { language: 'pl' }
    });
    recordPlatformEvent(tmpDir, {
      type: 'release_deployed',
      username: 'admin',
      appVersion: 'v1.1.0',
      meta: { summary: 'Added column sorting & L4' }
    });
    recordPlatformEvent(tmpDir, {
      type: 'bug_report',
      username: 'jan_kowalski',
      role: 'jdg',
      appVersion: 'v1.1.0',
      meta: { feedbackId: 'FB-1', category: 'bug', tab: 'expense', summary: 'Sort button test' }
    });

    const delEvt = anonymizeUserEventsOnDeletion(tmpDir, 'jan_kowalski', {
      role: 'jdg',
      createdAt: joinedAt,
      appVersion: 'v1.1.0'
    });

    const events = readPlatformEvents(tmpDir);
    assert.equal(events.length, 4);
    assert.equal(delEvt.type, 'user_deleted');
    assert.equal(delEvt.meta.accountAgeDays, 10);

    const expectedHash = hashDeletedUser('jan_kowalski');
    assert.ok(expectedHash.startsWith('deleted#'));

    // Ensure personal username is completely scrubbed from all historical events after deletion
    for (const ev of events) {
      assert.notEqual(ev.userRef, 'jan_kowalski');
    }
    const scrubbedEvents = events.filter(ev => ev.userRef === expectedHash);
    assert.equal(scrubbedEvents.length, 3, 'Registration, bug report, and deletion should link via anonymized hash only');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('maintenance banner defaults to OFF with 03:00–04:00 CET window and persists encrypted toggles', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maint-banner-'));
  try {
    const initial = getMaintenanceBanner(tmpDir);
    assert.equal(initial.enabled, false);
    assert.equal(initial.windowText, '03:00–04:00 CET');

    const enabled = setMaintenanceBanner(tmpDir, {
      enabled: true,
      windowText: '03:00–04:00 CET',
      dateText: '2026-12-03'
    });
    assert.equal(enabled.enabled, true);
    assert.equal(enabled.dateText, '2026-12-03');

    const reloaded = getMaintenanceBanner(tmpDir);
    assert.equal(reloaded.enabled, true);
    assert.equal(reloaded.dateText, '2026-12-03');

    setMaintenanceBanner(tmpDir, { enabled: false });
    assert.equal(getMaintenanceBanner(tmpDir).enabled, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
