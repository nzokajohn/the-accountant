import fs from 'fs';
import path from 'path';
import { hashPassword, isHashedPassword } from '../totp.js';
import { exportCredentials } from '../export_credentials.js';
import { decryptJson, writeEncryptedJsonFile, patchEncryptedJsonFile } from './cryptoVault.js';
import { withPathLock } from './vaultLock.js';

// In-memory decrypted cache keyed by resolved path, invalidated on write-through AND (mtimeMs, size) stat mismatch
const usersCache = new Map();

export function invalidateUsersCache(usersDbPath) {
  if (!usersDbPath) {
    usersCache.clear();
    return;
  }
  usersCache.delete(path.resolve(usersDbPath));
}

export function loadUsers(usersDbPath) {
  const resolved = path.resolve(usersDbPath);
  if (!fs.existsSync(resolved)) {
    usersCache.delete(resolved);
    return {};
  }

  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch (err) {
    throw new Error(`Failed to stat users database: ${err.message}`);
  }

  const cached = usersCache.get(resolved);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return structuredClone(cached.data);
  }

  let raw = '';
  try {
    raw = fs.readFileSync(resolved, 'utf8');
  } catch (err) {
    throw new Error(`Failed to read users database: ${err.message}`);
  }

  let users;
  try {
    users = decryptJson(raw);
  } catch (err) {
    usersCache.delete(resolved);
    // Fail closed so a subsequent saveUsers() never overwrites a corrupted or tampered file with {}
    throw new Error(`Users database is corrupted: ${err.message}`);
  }

  let migrated = false;
  for (const [, obj] of Object.entries(users)) {
    if (obj && obj.password && !isHashedPassword(obj.password)) {
      obj.password = hashPassword(obj.password);
      migrated = true;
    }
  }
  if (migrated) {
    saveUsers(resolved, users);
    exportCredentials();
    return structuredClone(users);
  }

  usersCache.set(resolved, {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    data: structuredClone(users)
  });
  return users;
}

export function saveUsers(usersDbPath, users) {
  const resolved = path.resolve(usersDbPath);
  writeEncryptedJsonFile(resolved, users);
  try {
    const stat = fs.statSync(resolved);
    usersCache.set(resolved, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      data: structuredClone(users)
    });
  } catch {
    usersCache.delete(resolved);
  }
}

/**
 * Synchronous atomic read-modify-write on users.json (fails closed on corrupt vault).
 * Call after any `await` boundary so concurrent writes are never lost.
 */
export function patchUsers(usersDbPath, mutatorFn) {
  const resolved = path.resolve(usersDbPath);
  const next = patchEncryptedJsonFile(resolved, {}, (current) => {
    const res = mutatorFn(current);
    return res !== undefined ? res : current;
  });
  try {
    const stat = fs.statSync(resolved);
    usersCache.set(resolved, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      data: structuredClone(next)
    });
  } catch {
    usersCache.delete(resolved);
  }
  return next;
}

/**
 * Serialized async mutex wrapper around patchUsers for routes performing async work.
 */
export function patchUsersAsync(usersDbPath, asyncMutatorFn) {
  const resolved = path.resolve(usersDbPath);
  return withPathLock(resolved, async () => {
    const current = loadUsers(resolved);
    const res = await asyncMutatorFn(current);
    const toWrite = res !== undefined ? res : current;
    saveUsers(resolved, toWrite);
    return toWrite;
  });
}
