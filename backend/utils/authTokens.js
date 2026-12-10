import crypto from 'crypto';
import { patchEncryptedJsonFile } from './cryptoVault.js';
import { resolveSafePath } from '../middleware/security.js';

const EMPTY_STORE = { tokens: {} };

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function getStorePath(baseDir) {
  return resolveSafePath(baseDir, 'auth_ephemeral.json');
}

function pruneExpired(tokensObj, nowMs) {
  const out = {};
  for (const [h, rec] of Object.entries(tokensObj || {})) {
    if (rec && Number(rec.expiresAt) > nowMs && !rec.usedAt) {
      out[h] = rec;
    }
  }
  return out;
}

/**
 * Issues a cryptographically random 32-byte token whose SHA-256 hash is persisted
 * in the encrypted auth_ephemeral.json vault with strict TTL.
 */
export function issueAuthToken(baseDir, { purpose, username, email = '', ttlMs = 15 * 60 * 1000 }) {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const storePath = getStorePath(baseDir);

  patchEncryptedJsonFile(storePath, EMPTY_STORE, (current = EMPTY_STORE) => {
    const cleaned = pruneExpired(current.tokens, now);
    // Invalidate prior unused tokens of the same purpose for the same user
    for (const [h, rec] of Object.entries(cleaned)) {
      if (rec.purpose === purpose && rec.username === username) {
        delete cleaned[h];
      }
    }
    cleaned[tokenHash] = {
      purpose,
      username,
      email: String(email || '').trim().toLowerCase(),
      createdAt: now,
      expiresAt: now + ttlMs
    };
    return { tokens: cleaned };
  });

  return { token: rawToken, expiresAt: new Date(now + ttlMs).toISOString() };
}

/**
 * Atomically consumes a single-use token if valid, matching purpose, and unexpired.
 * Returns the token payload or null.
 */
export function consumeAuthToken(baseDir, rawToken, expectedPurpose) {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 16) return null;
  const tokenHash = hashToken(rawToken.trim());
  const now = Date.now();
  const storePath = getStorePath(baseDir);
  let matched = null;

  patchEncryptedJsonFile(storePath, EMPTY_STORE, (current = EMPTY_STORE) => {
    const cleaned = pruneExpired(current.tokens, now);
    const rec = cleaned[tokenHash];
    if (rec && rec.purpose === expectedPurpose && Number(rec.expiresAt) > now) {
      matched = { ...rec };
      delete cleaned[tokenHash];
    }
    return { tokens: cleaned };
  });

  return matched;
}
