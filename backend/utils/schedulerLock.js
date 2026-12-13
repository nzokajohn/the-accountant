import fs from 'fs';
import path from 'path';

// One background scheduler per data folder: a second backend on the same files (local preview, stray copy)
// skips the jobs instead of running CEIDG / PUE syncs and alerts twice.
// A lock is stale when its process is gone or its heartbeat is older than STALE_MS.
// ponytail: pid + mtime heuristic, not an OS lock; fine for one host, use a DB/advisory lock if it ever scales out.
const STALE_MS = 15 * 60 * 1000;

const isAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
};

/** Takes or refreshes the lock; false while another live process holds it. */
export function claimSchedulerLock(lockPath, now = Date.now()) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  try {
    const holder = Number(fs.readFileSync(lockPath, 'utf8'));
    const fresh = now - fs.statSync(lockPath).mtimeMs < STALE_MS;
    if (holder && holder !== process.pid && fresh && isAlive(holder)) return false;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  fs.writeFileSync(lockPath, String(process.pid), { mode: 0o600 });
  return true;
}

export function releaseSchedulerLock(lockPath) {
  try {
    if (Number(fs.readFileSync(lockPath, 'utf8')) === process.pid) fs.unlinkSync(lockPath);
  } catch { /* already gone */ }
}
