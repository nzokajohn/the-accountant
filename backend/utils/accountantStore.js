import crypto from 'crypto';
import fs from 'fs';
import { readEncryptedJsonFile, patchEncryptedJsonFile } from './cryptoVault.js';
import { sanitizeUsername, resolveSafePath } from '../middleware/security.js';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const CLIENT_ID_RE = /^[a-z0-9_-]{4,64}$/;

const EMPTY_LINKS_DB = { links: {}, invites: {}, incomingRequests: {}, terminationHistory: {} };

const SENSITIVE_SETTINGS_KEYS = new Set([
  'ksefToken',
  'ksefCertPem',
  'ksefPrivateKeyPem',
  'ksefAuthToken',
  'ksefRefreshToken',
  'smtpPass',
  'smtpUser',
  'smtpHost',
  'smtpPort',
  'smtpSecure',
  'smtpFrom',
  'smtpBcc',
  'gusApiKey',
  'geminiApiKey',
  'ceidgApiToken',
  'zusEzlaLogin',
  'zusEzlaServicePass',
  'zusEzlaZipPass',
  'twoFactorSecret',
  'recoveryKey',
  'password',
  'passkeys'
]);

export function sanitizeClientSettingsForAccountant(rawSettings = {}) {
  if (!rawSettings || typeof rawSettings !== 'object') return {};
  const out = {};
  for (const [key, value] of Object.entries(rawSettings)) {
    if (SENSITIVE_SETTINGS_KEYS.has(key)) continue;
    if (/pass|secret|token|privatekey|apikey|api_key/i.test(key)) continue;
    out[key] = value;
  }
  return out;
}

export function cleanNip10(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length === 10 ? digits : '';
}

export function sanitizeClientId(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (!CLIENT_ID_RE.test(clean)) {
    const err = new Error('Invalid managed client ID.');
    err.status = 400;
    throw err;
  }
  return clean;
}

export function validateMonthStr(raw) {
  const s = String(raw || '').trim();
  if (!MONTH_RE.test(s)) {
    const err = new Error('Month must use YYYY-MM format.');
    err.status = 400;
    throw err;
  }
  return s;
}

function getLinksDbPath(baseDir) {
  return resolveSafePath(baseDir, 'accountant_links.json');
}

export function readAccountantLinks(baseDir) {
  const p = getLinksDbPath(baseDir);
  if (!fs.existsSync(p)) return { links: {}, invites: {}, incomingRequests: {}, terminationHistory: {} };
  const data = readEncryptedJsonFile(p, EMPTY_LINKS_DB);
  return {
    links: (data && typeof data.links === 'object' && !Array.isArray(data.links)) ? data.links : {},
    invites: (data && typeof data.invites === 'object' && !Array.isArray(data.invites)) ? data.invites : {},
    incomingRequests: (data && typeof data.incomingRequests === 'object' && !Array.isArray(data.incomingRequests)) ? data.incomingRequests : {},
    terminationHistory: (data && typeof data.terminationHistory === 'object' && !Array.isArray(data.terminationHistory)) ? data.terminationHistory : {}
  };
}

function normalizeLinksDb(db) {
  return {
    links: db?.links && typeof db.links === 'object' && !Array.isArray(db.links) ? { ...db.links } : {},
    invites: db?.invites && typeof db.invites === 'object' && !Array.isArray(db.invites) ? { ...db.invites } : {},
    incomingRequests: db?.incomingRequests && typeof db.incomingRequests === 'object' && !Array.isArray(db.incomingRequests) ? { ...db.incomingRequests } : {},
    terminationHistory: db?.terminationHistory && typeof db.terminationHistory === 'object' && !Array.isArray(db.terminationHistory) ? { ...db.terminationHistory } : {}
  };
}

export function createClientInvite(baseDir, {
  accountantUsername,
  accountantFirmName = '',
  accountantNip = '',
  accountantEmail = '',
  targetNip = '',
  targetEmail = '',
  targetUsername = '',
  clientLabel = ''
}) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const cleanTargetNip = cleanNip10(targetNip);
  const cleanTargetEmail = String(targetEmail || '').trim().toLowerCase().slice(0, 160);
  let cleanTargetUser = '';
  if (targetUsername && String(targetUsername).trim()) {
    cleanTargetUser = sanitizeUsername(targetUsername);
  }

  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const invite = {
    token,
    accountantUsername: cleanAcc,
    accountantFirmName: String(accountantFirmName || cleanAcc).trim().slice(0, 160),
    accountantNip: cleanNip10(accountantNip),
    accountantEmail: String(accountantEmail || '').trim().toLowerCase().slice(0, 160),
    targetNip: cleanTargetNip,
    targetEmail: cleanTargetEmail,
    targetUsername: cleanTargetUser,
    clientLabel: String(clientLabel || '').trim().slice(0, 120),
    status: 'pending',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + INVITE_TTL_MS).toISOString()
  };

  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    next.invites[token] = invite;
    return next;
  });

  return invite;
}

export function getInvitePreview(baseDir, token) {
  const cleanToken = String(token || '').trim().toLowerCase();
  if (!/^[a-f0-9]{16,96}$/.test(cleanToken)) return { valid: false };
  const db = readAccountantLinks(baseDir);
  const inv = db.invites[cleanToken];
  if (!inv || inv.status !== 'pending') return { valid: false };
  if (Date.now() > Date.parse(inv.expiresAt || '')) return { valid: false, expired: true };
  return {
    valid: true,
    accountantFirmName: inv.accountantFirmName || inv.accountantUsername,
    accountantNip: inv.accountantNip || '',
    expiresAt: inv.expiresAt
  };
}

export function listInvitesForAccountant(baseDir, accountantUsername) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const db = readAccountantLinks(baseDir);
  const now = Date.now();
  return Object.values(db.invites)
    .filter(inv => inv && inv.accountantUsername === cleanAcc)
    .map(inv => ({
      ...inv,
      status: inv.status === 'pending' && now > Date.parse(inv.expiresAt || '') ? 'expired' : inv.status
    }))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export function listPendingInvitesForClient(baseDir, { username, email = '', nip = '' }) {
  const cleanUser = sanitizeUsername(username);
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanClientNip = cleanNip10(nip);
  const db = readAccountantLinks(baseDir);
  const now = Date.now();

  return Object.values(db.invites)
    .filter(inv => {
      if (!inv || inv.status !== 'pending') return false;
      if (now > Date.parse(inv.expiresAt || '')) return false;
      const matchesUser = inv.targetUsername && inv.targetUsername === cleanUser;
      const matchesEmail = inv.targetEmail && cleanEmail && inv.targetEmail === cleanEmail;
      const matchesNip = inv.targetNip && cleanClientNip && inv.targetNip === cleanClientNip;
      return Boolean(matchesUser || matchesEmail || matchesNip);
    })
    .map(inv => ({
      token: inv.token,
      accountantUsername: inv.accountantUsername,
      accountantFirmName: inv.accountantFirmName || inv.accountantUsername,
      accountantNip: inv.accountantNip || '',
      accountantEmail: inv.accountantEmail || '',
      createdAt: inv.createdAt,
      expiresAt: inv.expiresAt
    }))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export function acceptClientInvite(baseDir, { token, clientUsername, clientSettings = {} }) {
  const cleanClient = sanitizeUsername(clientUsername);
  const cleanToken = String(token || '').trim().toLowerCase();
  if (!/^[a-f0-9]{16,96}$/.test(cleanToken)) {
    const err = new Error('Invalid invitation token.');
    err.status = 400;
    throw err;
  }

  let acceptedLink = null;
  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    const { links, invites } = next;
    const inv = invites[cleanToken];
    if (!inv || inv.status !== 'pending') {
      const err = new Error('Invitation is invalid or no longer active.');
      err.status = 404;
      throw err;
    }
    if (Date.now() > Date.parse(inv.expiresAt || '')) {
      inv.status = 'expired';
      const err = new Error('Invitation has expired.');
      err.status = 410;
      throw err;
    }
    if (inv.accountantUsername === cleanClient) {
      const err = new Error('Cannot link an account to itself.');
      err.status = 400;
      throw err;
    }

    // Controlled handover: if JDG already has an active link with another accountant, require termination acceptance first
    const existing = links[cleanClient];
    if (existing && existing.status === 'active' && existing.accountantUsername !== inv.accountantUsername) {
      const err = new Error(`You are currently linked to ${existing.accountantFirmName || existing.accountantUsername}. Send a termination notice and wait for them to accept before switching accountants.`);
      err.status = 409;
      err.code = 'ACTIVE_ACCOUNTANT_EXISTS';
      throw err;
    }

    const clientProxyNip = cleanNip10(clientSettings?.accountantNip);
    const ceidgVerified = Boolean(inv.accountantNip && clientProxyNip && inv.accountantNip === clientProxyNip);
    const nowIso = new Date().toISOString();

    acceptedLink = {
      accountantUsername: inv.accountantUsername,
      accountantFirmName: inv.accountantFirmName || inv.accountantUsername,
      accountantNip: inv.accountantNip || '',
      accountantEmail: inv.accountantEmail || '',
      clientUsername: cleanClient,
      status: 'active',
      linkedVia: 'invite',
      linkedAt: nowIso,
      ceidgVerified
    };

    links[cleanClient] = acceptedLink;
    invites[cleanToken] = {
      ...inv,
      status: 'accepted',
      acceptedBy: cleanClient,
      acceptedAt: nowIso
    };
    return next;
  });

  return acceptedLink;
}

export function declineClientInvite(baseDir, { token, clientUsername }) {
  const cleanClient = sanitizeUsername(clientUsername);
  const cleanToken = String(token || '').trim().toLowerCase();
  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    const inv = next.invites[cleanToken];
    if (!inv || inv.status !== 'pending') {
      const err = new Error('Invitation not found.');
      err.status = 404;
      throw err;
    }
    next.invites[cleanToken] = {
      ...inv,
      status: 'declined',
      declinedBy: cleanClient,
      declinedAt: new Date().toISOString()
    };
    return next;
  });
}

export function revokeInviteByAccountant(baseDir, { token, accountantUsername }) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const cleanToken = String(token || '').trim().toLowerCase();
  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    const inv = next.invites[cleanToken];
    if (!inv || inv.accountantUsername !== cleanAcc) {
      const err = new Error('Invitation not found.');
      err.status = 404;
      throw err;
    }
    next.invites[cleanToken] = { ...inv, status: 'revoked', revokedAt: new Date().toISOString() };
    return next;
  });
}

export function revokeClientLink(baseDir, { clientUsername, actorUsername, actorRole }) {
  const cleanClient = sanitizeUsername(clientUsername);
  const cleanActor = sanitizeUsername(actorUsername);
  let removed = false;
  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    const existing = next.links[cleanClient];
    if (!existing || existing.status !== 'active') return next;
    const allowed =
      (actorRole === 'jdg' && cleanActor === cleanClient) ||
      (actorRole === 'accountant' && existing.accountantUsername === cleanActor);
    if (!allowed) {
      const err = new Error('Forbidden: cannot disconnect this client link.');
      err.status = 403;
      throw err;
    }
    delete next.links[cleanClient];
    next.terminationHistory[cleanClient] = {
      previousAccountantUsername: existing.accountantUsername,
      previousAccountantFirmName: existing.accountantFirmName || existing.accountantUsername,
      terminatedAt: new Date().toISOString(),
      terminatedBy: cleanActor
    };
    removed = true;
    return next;
  });
  return removed;
}

// ---------- Two-Step Controlled Termination (JDG Notice -> Accountant A Accepts) ----------

export function requestTerminationByClient(baseDir, { clientUsername, message = '' }) {
  const cleanClient = sanitizeUsername(clientUsername);
  let updatedLink = null;
  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    const existing = next.links[cleanClient];
    if (!existing || existing.status !== 'active') {
      const err = new Error('No active accountant link found.');
      err.status = 404;
      throw err;
    }
    updatedLink = {
      ...existing,
      terminationRequested: true,
      terminationRequestedAt: new Date().toISOString(),
      terminationMessage: String(message || '').trim().slice(0, 600)
    };
    next.links[cleanClient] = updatedLink;
    return next;
  });
  return updatedLink;
}

export function cancelTerminationRequestByClient(baseDir, { clientUsername }) {
  const cleanClient = sanitizeUsername(clientUsername);
  let updatedLink = null;
  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    const existing = next.links[cleanClient];
    if (!existing || existing.status !== 'active') {
      const err = new Error('No active accountant link found.');
      err.status = 404;
      throw err;
    }
    const cleaned = { ...existing };
    delete cleaned.terminationRequested;
    delete cleaned.terminationRequestedAt;
    delete cleaned.terminationMessage;
    updatedLink = cleaned;
    next.links[cleanClient] = cleaned;
    return next;
  });
  return updatedLink;
}

export function acceptTerminationByAccountant(baseDir, { clientUsername, accountantUsername, note = '' }) {
  const cleanClient = sanitizeUsername(clientUsername);
  const cleanAcc = sanitizeUsername(accountantUsername);
  let result = null;
  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    const existing = next.links[cleanClient];
    if (!existing || existing.status !== 'active' || existing.accountantUsername !== cleanAcc) {
      const err = new Error('Active client link not found for your practice.');
      err.status = 404;
      throw err;
    }
    const nowIso = new Date().toISOString();
    delete next.links[cleanClient];
    next.terminationHistory[cleanClient] = {
      previousAccountantUsername: cleanAcc,
      previousAccountantFirmName: existing.accountantFirmName || cleanAcc,
      terminatedAt: nowIso,
      terminatedBy: cleanAcc,
      terminationRequestedAt: existing.terminationRequestedAt || null,
      clientMessage: existing.terminationMessage || '',
      accountantNote: String(note || '').trim().slice(0, 500)
    };
    result = next.terminationHistory[cleanClient];
    return next;
  });
  return result;
}

// ---------- CEIDG Auto-Matching & Incoming Client Service Requests (Accountant B) ----------

function normalizePersonOrFirmName(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function namesMatchFlex(ceidgName, candidateFullName, candidateFirmName) {
  const normProxy = normalizePersonOrFirmName(ceidgName);
  if (!normProxy || normProxy.length < 4) return false;

  const normFirm = normalizePersonOrFirmName(candidateFirmName);
  if (normFirm && normFirm.length >= 4 && normProxy === normFirm) return true;

  const normPerson = normalizePersonOrFirmName(candidateFullName);
  if (normPerson) {
    const personTokens = normPerson.split(' ').filter(Boolean);
    const proxyTokens = normProxy.split(' ').filter(Boolean);
    if (personTokens.length >= 2 && proxyTokens.length >= 2) {
      const sortedPerson = [...personTokens].sort().join(' ');
      const sortedProxy = [...proxyTokens].sort().join(' ');
      if (sortedPerson === sortedProxy) return true;
      // Also match when every token of firstName+lastName appears in CEIDG proxy string (e.g. "Jan Kowalski - Biuro Rachunkowe")
      if (personTokens.every(t => t.length >= 2 && proxyTokens.includes(t))) return true;
    }
  }
  return false;
}

export function findMatchingAccountantForCeidgProxy(baseDir, users = {}, proxy = {}) {
  const proxyNip = cleanNip10(proxy.accountantNip);
  const proxyEmail = String(proxy.accountantEmail || '').trim().toLowerCase();
  const proxyName = String(proxy.accountantName || proxy.accountantContact || '').trim();
  if (!proxyNip && !proxyEmail && !proxyName) return null;

  let emailMatch = null;
  let nameMatch = null;

  for (const [accUsername, userRec] of Object.entries(users || {})) {
    if (!userRec || (userRec.role || 'jdg') !== 'accountant') continue;
    let accSettings = {};
    try {
      const cleanAcc = sanitizeUsername(accUsername);
      const sPath = resolveSafePath(baseDir, `settings_${cleanAcc}.json`);
      if (fs.existsSync(sPath)) {
        accSettings = readEncryptedJsonFile(sPath, {}) || {};
      }
    } catch {}

    const accNip = cleanNip10(accSettings.nip);
    const accEmails = [
      String(userRec.email || '').trim().toLowerCase(),
      String(accSettings.companyEmail || '').trim().toLowerCase()
    ].filter(Boolean);
    const accFullName = [accSettings.firstName, accSettings.lastName].filter(Boolean).join(' ').trim();
    const accFirmName = String(accSettings.companyName || userRec.practiceName || accUsername).trim();

    const candidate = {
      accountantUsername: accUsername,
      accountantFirmName: accFirmName,
      accountantNip: accNip,
      accountantEmail: accEmails[0] || ''
    };

    if (proxyNip && accNip && proxyNip === accNip) {
      return { ...candidate, matchedBy: 'nip' };
    }
    if (!emailMatch && proxyEmail && accEmails.includes(proxyEmail)) {
      emailMatch = { ...candidate, matchedBy: 'email' };
    }
    if (!nameMatch && proxyName && namesMatchFlex(proxyName, accFullName, accFirmName)) {
      nameMatch = { ...candidate, matchedBy: 'name' };
    }
  }

  return emailMatch || nameMatch || null;
}

export function evaluateCeidgAutoHandoff(baseDir, users = {}, { clientUsername, clientSettings = {} }) {
  const cleanClient = sanitizeUsername(clientUsername);
  const userRec = users?.[cleanClient];
  if (!userRec || (userRec.role || 'jdg') !== 'jdg') return null;

  // Only fire automatic CEIDG handoff from authoritative CEIDG-sourced proxy data (never unverified manual input)
  if (clientSettings?.accountantSource !== 'ceidg') return null;

  const db = readAccountantLinks(baseDir);
  // Never auto-handoff while JDG still has an active accountant link (must terminate with Accountant A first)
  if (db.links[cleanClient]?.status === 'active') return null;

  const proxy = {
    accountantNip: clientSettings?.accountantNip || '',
    accountantEmail: clientSettings?.accountantEmail || '',
    accountantName: clientSettings?.accountantName || clientSettings?.accountantContact || ''
  };
  const matched = findMatchingAccountantForCeidgProxy(baseDir, users, proxy);
  if (!matched) return null;

  // Do not re-send a request to the exact accountant who just accepted termination (until CEIDG switches to a new one)
  const prevTerm = db.terminationHistory?.[cleanClient];
  if (prevTerm && prevTerm.previousAccountantUsername === matched.accountantUsername) {
    return null;
  }

  const proxySig = `${cleanNip10(proxy.accountantNip)}|${String(proxy.accountantEmail || '').trim().toLowerCase()}|${normalizePersonOrFirmName(proxy.accountantName)}`;
  const existingReq = Object.values(db.incomingRequests || {}).find(r =>
    r &&
    r.clientUsername === cleanClient &&
    r.accountantUsername === matched.accountantUsername &&
    (r.status === 'pending' || (r.status === 'declined' && r.proxySignature === proxySig))
  );
  if (existingReq) return existingReq;

  const reqId = `creq_${crypto.randomBytes(8).toString('hex')}`;
  const nowIso = new Date().toISOString();
  const newRequest = {
    id: reqId,
    clientUsername: cleanClient,
    clientCompanyName: String(clientSettings?.companyName || cleanClient).trim().slice(0, 180),
    clientNip: cleanNip10(clientSettings?.nip),
    clientEmail: String(clientSettings?.companyEmail || userRec.email || '').trim().toLowerCase(),
    accountantUsername: matched.accountantUsername,
    accountantFirmName: matched.accountantFirmName,
    accountantNip: matched.accountantNip,
    accountantEmail: matched.accountantEmail,
    matchedBy: matched.matchedBy,
    ceidgProxyName: String(proxy.accountantName || '').trim(),
    ceidgProxyNip: cleanNip10(proxy.accountantNip),
    ceidgProxyEmail: String(proxy.accountantEmail || '').trim().toLowerCase(),
    proxySignature: proxySig,
    source: 'ceidg_auto',
    status: 'pending',
    createdAt: nowIso
  };

  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (latest) => {
    const next = normalizeLinksDb(latest);
    if (next.links[cleanClient]?.status === 'active') return next;
    next.incomingRequests[reqId] = newRequest;
    return next;
  });

  return newRequest;
}

export function listIncomingRequestsForAccountant(baseDir, accountantUsername) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const db = readAccountantLinks(baseDir);
  return Object.values(db.incomingRequests || {})
    .filter(r => r && r.accountantUsername === cleanAcc && r.status === 'pending')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export function listIncomingRequestsForClient(baseDir, clientUsername) {
  const cleanClient = sanitizeUsername(clientUsername);
  const db = readAccountantLinks(baseDir);
  return Object.values(db.incomingRequests || {})
    .filter(r => r && r.clientUsername === cleanClient && r.status === 'pending')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export function acceptIncomingRequestByAccountant(baseDir, { requestId, accountantUsername }) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const cleanReqId = String(requestId || '').trim();
  let newLink = null;
  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    const reqRec = next.incomingRequests[cleanReqId];
    if (!reqRec || reqRec.accountantUsername !== cleanAcc || reqRec.status !== 'pending') {
      const err = new Error('Incoming client request not found or no longer pending.');
      err.status = 404;
      throw err;
    }
    const existing = next.links[reqRec.clientUsername];
    if (existing && existing.status === 'active' && existing.accountantUsername !== cleanAcc) {
      const err = new Error('Client is currently actively linked to another accountant.');
      err.status = 409;
      throw err;
    }
    // The client must approve: accepting a CEIDG match only sends the client an invitation.
    // (Accountant NIP/name/e-mail are self-declared, so they can never grant access on their own.)
    const nowIso = new Date().toISOString();
    const token = crypto.randomBytes(24).toString('hex');
    next.invites[token] = {
      token,
      accountantUsername: cleanAcc,
      accountantFirmName: reqRec.accountantFirmName || cleanAcc,
      accountantNip: reqRec.accountantNip || '',
      accountantEmail: reqRec.accountantEmail || '',
      targetNip: '',
      targetEmail: '',
      targetUsername: reqRec.clientUsername,
      clientLabel: '',
      status: 'pending',
      createdAt: nowIso,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString()
    };
    newLink = { clientUsername: reqRec.clientUsername, status: 'pending_client_approval', inviteToken: token };
    next.incomingRequests[cleanReqId] = {
      ...reqRec,
      status: 'accepted',
      acceptedAt: nowIso
    };
    return next;
  });
  return newLink;
}

export function declineIncomingRequestByAccountant(baseDir, { requestId, accountantUsername, reason = '' }) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const cleanReqId = String(requestId || '').trim();
  patchEncryptedJsonFile(getLinksDbPath(baseDir), EMPTY_LINKS_DB, (db) => {
    const next = normalizeLinksDb(db);
    const reqRec = next.incomingRequests[cleanReqId];
    if (!reqRec || reqRec.accountantUsername !== cleanAcc || reqRec.status !== 'pending') {
      const err = new Error('Incoming client request not found or no longer pending.');
      err.status = 404;
      throw err;
    }
    next.incomingRequests[cleanReqId] = {
      ...reqRec,
      status: 'declined',
      declinedAt: new Date().toISOString(),
      declineReason: String(reason || '').trim().slice(0, 400)
    };
    return next;
  });
}

// Clients who disconnected themselves from this accountant in the last `days` days (for the accountant's bell)
export function listRecentDisconnectsForAccountant(baseDir, accountantUsername, days = 30) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const db = readAccountantLinks(baseDir);
  return Object.entries(db.terminationHistory || {})
    .filter(([, h]) => h && h.previousAccountantUsername === cleanAcc && h.terminatedBy !== cleanAcc && Date.parse(h.terminatedAt || '') >= since)
    .map(([clientUsername, h]) => ({ clientUsername, terminatedAt: h.terminatedAt }));
}

export function getActiveLinkForClient(baseDir, clientUsername) {
  const cleanClient = sanitizeUsername(clientUsername);
  const db = readAccountantLinks(baseDir);
  const link = db.links[cleanClient];
  return (link && link.status === 'active') ? link : null;
}

export function listActiveClientsForAccountant(baseDir, accountantUsername) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const db = readAccountantLinks(baseDir);
  return Object.values(db.links).filter(
    l => l && l.status === 'active' && l.accountantUsername === cleanAcc
  );
}

export function isAccountantLinkedToClient(baseDir, accountantUsername, clientUsername) {
  try {
    const cleanAcc = sanitizeUsername(accountantUsername);
    const cleanClient = sanitizeUsername(clientUsername);
    const link = getActiveLinkForClient(baseDir, cleanClient);
    return Boolean(link && link.accountantUsername === cleanAcc);
  } catch {
    return false;
  }
}

// ---------- Per-Client Monthly Closing State ----------

function getClosingPath(baseDir, clientUsername) {
  const cleanClient = sanitizeUsername(clientUsername);
  return resolveSafePath(baseDir, `monthly_closing_${cleanClient}.json`);
}

export function readMonthlyClosing(baseDir, clientUsername) {
  const p = getClosingPath(baseDir, clientUsername);
  if (!fs.existsSync(p)) return {};
  const data = readEncryptedJsonFile(p, {});
  return (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
}

export function patchMonthlyClosing(baseDir, clientUsername, updater) {
  const p = getClosingPath(baseDir, clientUsername);
  return patchEncryptedJsonFile(p, {}, (latest) => {
    const safeLatest = (latest && typeof latest === 'object' && !Array.isArray(latest)) ? latest : {};
    return updater(safeLatest);
  });
}

// ---------- Managed (Off-App) Client Workspaces Owned by an Accountant ----------

function getManagedRootDir(baseDir, accountantUsername) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const dir = resolveSafePath(baseDir, 'data', 'accountant_managed', cleanAcc);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getManagedIndexPath(baseDir, accountantUsername) {
  return resolveSafePath(getManagedRootDir(baseDir, accountantUsername), 'clients.json');
}

function getManagedWorkspacePath(baseDir, accountantUsername, clientId) {
  const cleanId = sanitizeClientId(clientId);
  return resolveSafePath(getManagedRootDir(baseDir, accountantUsername), `workspace_${cleanId}.json`);
}

export function listManagedClients(baseDir, accountantUsername) {
  const idxPath = getManagedIndexPath(baseDir, accountantUsername);
  if (!fs.existsSync(idxPath)) return [];
  const data = readEncryptedJsonFile(idxPath, []);
  return Array.isArray(data) ? data : [];
}

export function createManagedClient(baseDir, accountantUsername, clientPayload = {}) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const nip = cleanNip10(clientPayload.nip);
  const companyName = String(clientPayload.companyName || '').trim().slice(0, 180);
  if (!companyName && !nip) {
    const err = new Error('Client company name or 10-digit NIP is required.');
    err.status = 400;
    throw err;
  }

  const clientId = `mc_${crypto.randomBytes(6).toString('hex')}`;
  const nowIso = new Date().toISOString();
  const initialSettings = {
    companyName: companyName || `JDG ${nip}`,
    nip,
    regon: String(clientPayload.regon || '').trim(),
    firstName: String(clientPayload.firstName || '').trim(),
    lastName: String(clientPayload.lastName || '').trim(),
    companyEmail: String(clientPayload.companyEmail || '').trim().toLowerCase(),
    phoneNumber: String(clientPayload.phoneNumber || '').trim(),
    street: String(clientPayload.street || '').trim(),
    postalCode: String(clientPayload.postalCode || '').trim(),
    city: String(clientPayload.city || '').trim(),
    openingDate: String(clientPayload.openingDate || '').trim(),
    taxScheme: ['scale', 'flat', 'ryczalt'].includes(clientPayload.taxScheme) ? clientPayload.taxScheme : 'ryczalt',
    ryczaltRate: Number(clientPayload.ryczaltRate) > 0 ? Number(clientPayload.ryczaltRate) : 0.085,
    vatStatus: clientPayload.vatStatus === 'exempt' ? 'exempt' : 'active',
    vatPeriod: clientPayload.vatPeriod === 'quarterly' ? 'quarterly' : 'monthly',
    sicknessOptIn: Boolean(clientPayload.sicknessOptIn),
    hasCompanyCar: clientPayload.hasCompanyCar !== false,
    carUsageDefault: ['mixed', 'private_20', 'business_100', 'none'].includes(clientPayload.carUsageDefault)
      ? clientPayload.carUsageDefault
      : 'mixed',
    ksefProxyAuthorized: Boolean(clientPayload.ksefProxyAuthorized),
    ceidgProxyVerified: Boolean(clientPayload.ceidgProxyVerified),
    upl1Signed: Boolean(clientPayload.upl1Signed),
    mainPkd: String(clientPayload.mainPkd || '').trim(),
    pkdCodes: Array.isArray(clientPayload.pkdCodes) ? clientPayload.pkdCodes : []
  };

  const summary = {
    clientId,
    accountantUsername: cleanAcc,
    companyName: initialSettings.companyName,
    nip: initialSettings.nip,
    companyEmail: initialSettings.companyEmail,
    taxScheme: initialSettings.taxScheme,
    vatStatus: initialSettings.vatStatus,
    ksefProxyAuthorized: initialSettings.ksefProxyAuthorized,
    ceidgProxyVerified: initialSettings.ceidgProxyVerified,
    upl1Signed: initialSettings.upl1Signed,
    createdAt: nowIso
  };

  patchEncryptedJsonFile(getManagedIndexPath(baseDir, cleanAcc), [], (list) => {
    const arr = Array.isArray(list) ? [...list] : [];
    if (nip && arr.some(c => cleanNip10(c.nip) === nip)) {
      const err = new Error('A managed client with this NIP already exists in your roster.');
      err.status = 409;
      throw err;
    }
    arr.push(summary);
    return arr;
  });

  const wsPath = getManagedWorkspacePath(baseDir, cleanAcc, clientId);
  patchEncryptedJsonFile(wsPath, {}, () => ({
    clientId,
    type: 'managed',
    createdAt: nowIso,
    settings: initialSettings,
    invoices: [],
    expenses: [],
    paymentStatus: {},
    closing: {}
  }));

  return { summary, workspace: readManagedWorkspace(baseDir, cleanAcc, clientId) };
}

export function readManagedWorkspace(baseDir, accountantUsername, clientId) {
  const wsPath = getManagedWorkspacePath(baseDir, accountantUsername, clientId);
  if (!fs.existsSync(wsPath)) {
    const err = new Error('Managed client not found.');
    err.status = 404;
    throw err;
  }
  const ws = readEncryptedJsonFile(wsPath, null);
  if (!ws || typeof ws !== 'object') {
    const err = new Error('Managed client workspace corrupted.');
    err.status = 500;
    throw err;
  }
  return ws;
}

export function patchManagedWorkspace(baseDir, accountantUsername, clientId, updater) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const wsPath = getManagedWorkspacePath(baseDir, cleanAcc, clientId);
  if (!fs.existsSync(wsPath)) {
    const err = new Error('Managed client not found.');
    err.status = 404;
    throw err;
  }
  const updated = patchEncryptedJsonFile(wsPath, {}, (latest) => updater(latest));
  // Sync summary metadata back into clients.json index
  if (updated?.settings) {
    patchEncryptedJsonFile(getManagedIndexPath(baseDir, cleanAcc), [], (list) => {
      const arr = Array.isArray(list) ? [...list] : [];
      return arr.map(item => item.clientId === clientId ? {
        ...item,
        companyName: updated.settings.companyName || item.companyName,
        nip: cleanNip10(updated.settings.nip) || item.nip,
        companyEmail: updated.settings.companyEmail ?? item.companyEmail,
        taxScheme: updated.settings.taxScheme || item.taxScheme,
        vatStatus: updated.settings.vatStatus || item.vatStatus,
        ksefProxyAuthorized: Boolean(updated.settings.ksefProxyAuthorized),
        ceidgProxyVerified: Boolean(updated.settings.ceidgProxyVerified),
        upl1Signed: Boolean(updated.settings.upl1Signed)
      } : item);
    });
  }
  return updated;
}

export function deleteManagedClient(baseDir, accountantUsername, clientId) {
  const cleanAcc = sanitizeUsername(accountantUsername);
  const cleanId = sanitizeClientId(clientId);
  const wsPath = getManagedWorkspacePath(baseDir, cleanAcc, cleanId);
  patchEncryptedJsonFile(getManagedIndexPath(baseDir, cleanAcc), [], (list) => {
    const arr = Array.isArray(list) ? list : [];
    return arr.filter(item => item.clientId !== cleanId);
  });
  if (fs.existsSync(wsPath)) {
    fs.unlinkSync(wsPath);
  }
}
