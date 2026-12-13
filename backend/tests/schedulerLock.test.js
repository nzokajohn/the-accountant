import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { claimSchedulerLock, releaseSchedulerLock } from '../utils/schedulerLock.js';

test('scheduler lock: one live holder, stale or dead holders are taken over', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sched-lock-'));
  const lock = path.join(dir, 'data', '.scheduler.lock');

  assert.equal(claimSchedulerLock(lock), true, 'free lock is taken');
  assert.equal(claimSchedulerLock(lock), true, 'own lock is refreshed');

  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)']);
  try {
    fs.writeFileSync(lock, String(other.pid));
    assert.equal(claimSchedulerLock(lock), false, 'live other process keeps it');
    assert.equal(claimSchedulerLock(lock, Date.now() + 16 * 60 * 1000), true, 'stale heartbeat is taken over');
  } finally {
    other.kill();
  }

  fs.writeFileSync(lock, '999999999');
  assert.equal(claimSchedulerLock(lock), true, 'dead holder is taken over');

  releaseSchedulerLock(lock);
  assert.equal(fs.existsSync(lock), false, 'release removes own lock');
  fs.rmSync(dir, { recursive: true, force: true });
});
