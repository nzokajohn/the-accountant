import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { readEncryptedJsonFile, patchEncryptedJsonFile } from './cryptoVault.js';
import { resolveSafePath } from '../middleware/security.js';

const MAX_PLATFORM_EVENTS = 5000;

function getEventsPath(baseDir) {
  return resolveSafePath(baseDir, 'platform_events.json');
}

export function hashDeletedUser(username) {
  const clean = String(username || '').trim().toLowerCase();
  const digest = crypto.createHash('sha256').update(`deleted-user:${clean}`).digest('hex').slice(0, 8);
  return `deleted#${digest}`;
}

export function resolveCurrentAppVersion(baseDir) {
  const envVer = String(process.env.APP_RELEASE_VERSION || '').trim();
  if (envVer) return envVer;
  try {
    const pkgPath = path.join(baseDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg?.version) return `v${pkg.version}`;
    }
  } catch { /* fallback */ }
  return 'v1.0.0';
}

export function readPlatformEvents(baseDir) {
  const filePath = getEventsPath(baseDir);
  if (!fs.existsSync(filePath)) return [];
  const data = readEncryptedJsonFile(filePath, []);
  return Array.isArray(data) ? data : [];
}

/**
 * Appends a structured platform lifecycle/ops event into encrypted backend/platform_events.json.
 * Fails closed on vault corruption via patchEncryptedJsonFile.
 */
export function recordPlatformEvent(baseDir, {
  type,
  username = '',
  role = '',
  appVersion = '',
  meta = {}
}) {
  const filePath = getEventsPath(baseDir);
  const nowIso = new Date().toISOString();
  const cleanUser = String(username || '').trim().toLowerCase();
  const entry = {
    id: `EVT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    type: String(type || 'info'),
    timestamp: nowIso,
    appVersion: String(appVersion || resolveCurrentAppVersion(baseDir)).slice(0, 64),
    userRef: cleanUser || null,
    role: role ? String(role) : null,
    meta: (meta && typeof meta === 'object') ? meta : {}
  };

  patchEncryptedJsonFile(filePath, [], (existing = []) => {
    const list = Array.isArray(existing) ? existing : [];
    return [entry, ...list].slice(0, MAX_PLATFORM_EVENTS);
  });

  return entry;
}

/**
 * RODO Art. 17 compliant deletion tracking:
 * - Anonymizes the deleted username across all historical events (replaced with irreversible `deleted#<hash>`).
 * - Appends a `user_deleted` event with exact timestamp, role, accountAgeDays, and appVersion so
 *   the operator can track churn and post-update impact without retaining personal data.
 */
export function anonymizeUserEventsOnDeletion(baseDir, username, {
  role = 'jdg',
  createdAt = null,
  appVersion = ''
} = {}) {
  const filePath = getEventsPath(baseDir);
  const cleanUser = String(username || '').trim().toLowerCase();
  const anonId = hashDeletedUser(cleanUser);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  let accountAgeDays = null;
  if (createdAt) {
    const createdMs = Date.parse(createdAt);
    if (Number.isFinite(createdMs) && createdMs <= nowMs) {
      accountAgeDays = Math.max(0, Math.round((nowMs - createdMs) / 86400000));
    }
  }

  const deletionEvent = {
    id: `EVT-${nowMs}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    type: 'user_deleted',
    timestamp: nowIso,
    appVersion: String(appVersion || resolveCurrentAppVersion(baseDir)).slice(0, 64),
    userRef: anonId,
    role: String(role || 'jdg'),
    meta: {
      accountAgeDays,
      joinedAt: createdAt || null
    }
  };

  patchEncryptedJsonFile(filePath, [], (existing = []) => {
    const list = Array.isArray(existing) ? existing : [];
    const scrubbed = list.map((ev) => {
      if (ev && String(ev.userRef || '').toLowerCase() === cleanUser) {
        return { ...ev, userRef: anonId, anonymized: true };
      }
      return ev;
    });
    return [deletionEvent, ...scrubbed].slice(0, MAX_PLATFORM_EVENTS);
  });

  return deletionEvent;
}

const DEFAULT_MAINTENANCE = {
  enabled: false,
  windowText: '03:00–04:00 CET',
  dateText: '',
  messageEn: '',
  messagePl: '',
  updatedAt: null
};

function getPlatformStatusPath(baseDir) {
  return resolveSafePath(baseDir, 'platform_status.json');
}

export function getMaintenanceBanner(baseDir) {
  const filePath = getPlatformStatusPath(baseDir);
  let stored = DEFAULT_MAINTENANCE;
  if (fs.existsSync(filePath)) {
    try {
      const data = readEncryptedJsonFile(filePath, DEFAULT_MAINTENANCE);
      if (data && typeof data === 'object') stored = { ...DEFAULT_MAINTENANCE, ...data };
    } catch {
      stored = DEFAULT_MAINTENANCE;
    }
  }
  const envEnabled = String(process.env.MAINTENANCE_BANNER_ENABLED || '').toLowerCase() === 'true';
  return {
    ...stored,
    enabled: Boolean(stored.enabled || envEnabled),
    windowText: stored.windowText || '03:00–04:00 CET'
  };
}

export function setMaintenanceBanner(baseDir, patch = {}) {
  const filePath = getPlatformStatusPath(baseDir);
  return patchEncryptedJsonFile(filePath, DEFAULT_MAINTENANCE, (current = DEFAULT_MAINTENANCE) => ({
    ...DEFAULT_MAINTENANCE,
    ...(current && typeof current === 'object' ? current : {}),
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : Boolean(current?.enabled),
    windowText: String(patch.windowText ?? current?.windowText ?? '03:00–04:00 CET').trim().slice(0, 80) || '03:00–04:00 CET',
    dateText: String(patch.dateText ?? current?.dateText ?? '').trim().slice(0, 60),
    messageEn: String(patch.messageEn ?? current?.messageEn ?? '').trim().slice(0, 300),
    messagePl: String(patch.messagePl ?? current?.messagePl ?? '').trim().slice(0, 300),
    updatedAt: new Date().toISOString()
  }));
}
