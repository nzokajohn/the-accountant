import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import multer from 'multer';
import dotenv from 'dotenv';
import os from 'os';
import https from 'https';
import nodemailer from 'nodemailer';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  securityHeaders,
  buildCorsOptions,
  createRateLimiter,
  createBruteForceGuard,
  requireAuth,
  parseCookies,
  verifySessionToken,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  clearSessionCookie,
  sanitizeUsername,
  resolveSafePath
} from './middleware/security.js';
import { loadUsers as loadUsersFromStore, saveUsers as saveUsersToStore, patchUsers as patchUsersInStore } from './utils/userStore.js';
import { logger, requestIdMiddleware } from './utils/logger.js';
import {
  readEncryptedJsonFile,
  writeEncryptedJsonFile,
  readEncryptedJsonForUpdate,
  patchEncryptedJsonFile,
  isEncryptedEnvelope,
  setStrictEncryptedReads
} from './utils/cryptoVault.js';
import { normalizeBankAccounts, formatPolishIban } from './utils/polishBanks.js';
import { isObligationSettled, getWarsawDateParts } from './utils/taxBaseline.js';
import QRCode from 'qrcode';
import { isSellerPrepaid } from './utils/prepaidSellers.js';
import { getCanonicalPaymentKey, lookupPaymentStatusEntry, getInvoiceDirection } from './utils/paymentKeys.js';
import { resolvePinnedSmtpConfig } from './utils/smtpSafe.js';
import { listEurekaCategories, searchEureka, getEurekaInterpretation } from './utils/eurekaClient.js';
import { canonicalKsefRef, ksefRefKey } from './utils/ksefRef.js';
import { wlSearchNip, wlCheckAccount } from './utils/whiteList.js';
import { registerAccountantRoutes } from './routes/accountantRoutes.js';
import { registerAuthRoutes, dispatchVerificationEmail } from './routes/authRoutes.js';
import { registerBillingWebhookRoute, registerBillingRoutes } from './routes/billingRoutes.js';
import { parseEzlaBuffer, fetchPueZusEzlaReports, mergeSickLeavePeriods } from './utils/zusEzla.js';
import {
  recordPlatformEvent,
  anonymizeUserEventsOnDeletion,
  readPlatformEvents,
  resolveCurrentAppVersion,
  getMaintenanceBanner,
  setMaintenanceBanner
} from './utils/platformEvents.js';
import { acceptClientInvite, evaluateCeidgAutoHandoff, sanitizeClientSettingsForAccountant } from './utils/accountantStore.js';

// Only data read from CEIDG itself (v3 API or aplikacja.ceidg.gov.pl) may lock openingDate as 'ceidg'
const isOfficialCeidgSource = (info) => /^CEIDG (API v3|\(aplikacja)/.test(String(info?.source || ''));
import { fetchNbpRateBeforeDate } from '../frontend/src/utils/nbpRates.js';

const maskId = (val, prefix = 'id') => {
  const raw = String(val || '').trim();
  if (!raw) return `${prefix}#none`;
  return `${prefix}#${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8)}`;
};
const maskNip = (nip) => maskId(String(nip || '').replace(/\D/g, ''), 'nip');

function migratePlaintextVaultFiles() {
  const userJsonPattern = /^(users|settings_.*|parsed_data_.*|created_invoices_.*|custom_partners_.*|payment_status_.*|ksef_sync_.*|feedback_reports)\.json$/;
  let migrated = 0;
  try {
    for (const file of fs.readdirSync(__dirname)) {
      if (!userJsonPattern.test(file)) continue;
      const fullPath = path.join(__dirname, file);
      try {
        const raw = fs.readFileSync(fullPath, 'utf8');
        if (!raw.trim() || isEncryptedEnvelope(raw)) continue;
        const parsed = JSON.parse(raw);
        writeEncryptedJsonFile(fullPath, parsed);
        migrated++;
      } catch (err) {
        console.warn(`[cryptoVault] Skipped migrating ${file}:`, err.message);
      }
    }
    const nipVaultRoot = path.join(__dirname, 'data', '_nip_vault');
    if (fs.existsSync(nipVaultRoot)) {
      for (const entry of fs.readdirSync(nipVaultRoot)) {
        const stateFile = path.join(nipVaultRoot, entry, 'sync_state.json');
        if (!fs.existsSync(stateFile)) continue;
        try {
          const raw = fs.readFileSync(stateFile, 'utf8');
          if (!raw.trim() || isEncryptedEnvelope(raw)) continue;
          writeEncryptedJsonFile(stateFile, JSON.parse(raw));
          migrated++;
        } catch {}
      }
    }
    if (migrated > 0) {
      console.log(`[cryptoVault] Migrated ${migrated} plaintext user/vault JSON file(s) to AES-256-GCM.`);
    }
  } catch (err) {
    console.warn('[cryptoVault] Startup migration scan warning:', err.message);
  }
}
import {
  syncKsefInvoices,
  parseKsefXml,
  aiCategorizeExpense,
  verifyKsefTokenOwnership,
  sendInvoiceToKsef,
  checkKsefSessionInvoice,
  downloadKsefInvoiceForVerification,
  downloadKsefInvoiceUpo,
  getChallenge,
  buildAuthTokenRequestXml,
  authorizeXadesAndMintToken
} from './ksef.js';
import { callAiJson } from './aiClient.js';
import { lookupPkdByNip, enrichPkdCodes, hasCeidgApiToken } from './pkdHelper.js';
import { exportCredentials } from './export_credentials.js';
import { DEMO_USERNAME, isDemoEnabled, isBlockedDemoRequest, resetDemoAccountIfStale, recordDemoVisit, readDemoVisits } from './utils/demoAccount.js';
import { checkTaxAlertsForUser, checkCyclicInvoicesForUser, sendTestAlert, sendTestCyclicNotice, sendMail, runDailyCheck } from './taxScheduler.js';
import { generateSecret, generateRecoveryKey, verifyTOTPWithStep, generateQrCodeDataUrl, hashPassword, verifyPassword } from './totp.js';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from '@simplewebauthn/server';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();

const app = express();
const port = process.env.PORT || 3001;

// Production reverse-proxy & HTTP hardening
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Security headers + request correlation + CORS allowlist with credentials support
app.use(securityHeaders);
app.use(requestIdMiddleware);
app.use(cors(buildCorsOptions()));

const globalApiLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 120 });
const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 20 });
const registerLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: process.env.NODE_ENV === 'test' ? 50 : 5 });
const loginBruteForceGuard = createBruteForceGuard({ maxFailures: 5, windowMs: 15 * 60 * 1000, blockMs: 15 * 60 * 1000 });
app.use('/api', globalApiLimiter);
const getUserSessionVersion = (cleanUser) => {
  try {
    const uPath = path.join(__dirname, 'users.json');
    if (!fs.existsSync(uPath)) return null;
    const users = loadUsersFromStore(uPath);
    if (!users || !Object.prototype.hasOwnProperty.call(users, cleanUser)) return null;
    return Number(users[cleanUser]?.sessionVersion) || 1;
  } catch {
    return null;
  }
};

const getUserRole = (cleanUser) => {
  try {
    const uPath = path.join(__dirname, 'users.json');
    if (!fs.existsSync(uPath)) return 'jdg';
    const users = loadUsersFromStore(uPath);
    return users?.[cleanUser]?.role === 'accountant' ? 'accountant' : 'jdg';
  } catch {
    return 'jdg';
  }
};

const isDemoUser = (cleanUser) => {
  if (cleanUser !== DEMO_USERNAME) return false;
  try {
    return loadUsersFromStore(path.join(__dirname, 'users.json'))?.[cleanUser]?.isDemo === true;
  } catch {
    return false;
  }
};

const authMiddleware = requireAuth(undefined, { getSessionVersion: getUserSessionVersion, getUserRole });
const PUBLIC_API_ROUTES = new Set([
  'GET /api/health',
  'HEAD /api/health',
  'GET /api/legal-meta',
  'HEAD /api/legal-meta',
  'GET /api/platform-status',
  'HEAD /api/platform-status',
  'POST /api/register',
  'POST /api/login',
  'POST /api/demo/login',
  'POST /api/logout',
  'POST /api/recover-password',
  'POST /api/auth/verify-email',
  'POST /api/auth/forgot-password',
  'POST /api/auth/reset-password',
  'POST /api/passkeys/login/options',
  'POST /api/passkeys/login/verify'
]);

const publicJsonParser = express.json({ limit: '256kb' });
const authedJsonParser = express.json({ limit: '15mb' });

// Stripe webhook MUST mount BEFORE global `/api` JSON parser & cookie auth gate
registerBillingWebhookRoute(app, {
  baseDir: __dirname,
  patchUsers: (mutatorFn) => patchUsersInStore(path.join(__dirname, 'users.json'), mutatorFn)
});

app.use('/api', (req, res, next) => {
  const routeKey = `${req.method.toUpperCase()} /api${req.path}`;
  if (PUBLIC_API_ROUTES.has(routeKey) || (req.method.toUpperCase() === 'GET' && req.path.startsWith('/invites/preview/'))) {
    return publicJsonParser(req, res, next);
  }
  const cookies = parseCookies(req);
  const bearer = req.headers?.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : null;
  const sessionUser = verifySessionToken(cookies[SESSION_COOKIE_NAME] || bearer, undefined, getUserSessionVersion);
  if (!sessionUser) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  return authedJsonParser(req, res, (parseErr) => {
    if (parseErr) return next(parseErr);
    return authMiddleware(req, res, (authErr) => {
      if (authErr) return next(authErr);
      // Public demo workspace is read-only: no saving, sending to KSeF, e-mail, uploads or AI.
      if (isDemoUser(req.authUser) && isBlockedDemoRequest(req.method, `/api${req.path}`)) {
        return res.status(403).json({ error: 'Demo account is read-only. Create your own account to do this.', code: 'DEMO_READ_ONLY' });
      }
      return next();
    });
  });
});

// Sanitize x-user-username header by splitting on commas to handle duplicate headers safely
app.use((req, res, next) => {
  if (req.headers['x-user-username']) {
    let username = req.headers['x-user-username'];
    if (username.includes(',')) {
      username = username.split(',')[0].trim();
    }
    req.headers['x-user-username'] = username;
  }
  next();
});

// User credentials file path
const USERS_DB_PATH = path.join(__dirname, 'users.json');

const loadUsers = () => loadUsersFromStore(USERS_DB_PATH);
const saveUsers = (users) => saveUsersToStore(USERS_DB_PATH, users);
const patchUsers = (mutatorFn) => patchUsersInStore(USERS_DB_PATH, mutatorFn);

const getReqUsername = (req) => sanitizeUsername(req.authUser || req.headers['x-user-username'] || req.query.username || 'default');

const SECRET_SETTINGS_FIELDS = ['ksefToken', 'ksefRefreshToken', 'geminiApiKey', 'gusApiKey', 'smtpPass', 'zusEzlaServicePass', 'zusEzlaZipPass'];
const MASKED_SECRET = '••••••••';

const maskSettingsSecrets = (obj = {}) => {
  const safe = { ...obj };
  for (const field of SECRET_SETTINGS_FIELDS) {
    if (safe[field]) safe[field] = MASKED_SECRET;
  }
  return safe;
};

const feedbackLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });

function sanitizeFeedbackScreenshot(rawDataUrl) {
  if (!rawDataUrl || typeof rawDataUrl !== 'string') return '';
  const trimmed = rawDataUrl.trim();
  const match = trimmed.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Only sanitized JPEG, PNG, or WebP raster screenshots are allowed (SVG/HTML/executables blocked).');
  }
  const mime = match[1];
  const b64 = match[2];
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 16 || buf.length > 1.8 * 1024 * 1024) {
    throw new Error('Screenshot exceeds the 1.8 MB safety limit.');
  }
  const isJpeg = mime === 'jpeg' && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = mime === 'png' && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebp = mime === 'webp' && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) {
    throw new Error('Invalid image magic bytes — file header does not match a genuine raster image.');
  }
  return `data:image/${mime};base64,${buf.toString('base64')}`;
}

function isFeedbackAdminUser(username) {
  const clean = String(username || '').trim().toLowerCase();
  if (!clean) return false;
  try {
    const users = loadUsers() || {};
    return users?.[clean]?.role === 'admin';
  } catch {
    return false;
  }
}

app.get('/api/legal-meta', (_req, res) => {
  res.json({
    operatorName: process.env.OPERATOR_NAME || '',
    operatorEmail: process.env.OPERATOR_EMAIL || '',
    operatorMode: process.env.OPERATOR_MODE || 'private_beta',
    operatorNip: process.env.OPERATOR_NIP || '',
    operatorRegon: process.env.OPERATOR_REGON || '',
    operatorAddress: process.env.OPERATOR_ADDRESS || '',
    hostingRegion: 'AWS Europe (eu-north-1, Stockholm, EEA)',
    termsVersion: '2026-11-beta-v2'
  });
});

// Public maintenance / scheduled update banner status
app.get('/api/platform-status', (_req, res) => {
  res.json({
    maintenance: getMaintenanceBanner(__dirname),
    appVersion: resolveCurrentAppVersion(__dirname),
    demoEnabled: isDemoEnabled()
  });
});

// Admin-only platform lifecycle overview (active users, join/delete/bug/release timeline)
app.get('/api/admin/overview', (req, res) => {
  const username = getReqUsername(req);
  if (!isFeedbackAdminUser(username)) {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  try {
    const users = loadUsers() || {};
    const activeUsers = Object.entries(users).filter(([, u]) => !u?.isDemo).map(([uname, u]) => ({
      username: uname,
      role: u?.role || 'jdg',
      createdAt: u?.createdAt || null,
      emailVerified: Boolean(u?.emailVerified)
    }));
    const events = readPlatformEvents(__dirname);
    const feedbackPath = resolveSafePath(__dirname, 'feedback_reports.json');
    const feedbackReports = fs.existsSync(feedbackPath) ? (readEncryptedJsonFile(feedbackPath, []) || []) : [];

    res.json({
      summary: {
        activeUsers: activeUsers.length,
        activeJdg: activeUsers.filter(u => u.role === 'jdg').length,
        activeAccountants: activeUsers.filter(u => u.role === 'accountant').length,
        activeAdmins: activeUsers.filter(u => u.role === 'admin').length,
        totalSignupsLogged: events.filter(e => e.type === 'user_registered').length,
        totalDeletionsLogged: events.filter(e => e.type === 'user_deleted').length,
        totalBugReportsLogged: events.filter(e => e.type === 'bug_report').length,
        openBugReports: Array.isArray(feedbackReports) ? feedbackReports.filter(r => r.status !== 'resolved').length : 0,
        currentAppVersion: resolveCurrentAppVersion(__dirname)
      },
      demoVisits: readDemoVisits(__dirname),
      maintenance: getMaintenanceBanner(__dirname),
      activeUsers,
      events
    });
  } catch (err) {
    logger.error('Admin overview read failed', { requestId: req.requestId, err });
    res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

// Admin-only toggle for scheduled maintenance banner (default 03:00–04:00 CET)
app.post('/api/admin/maintenance', (req, res) => {
  const username = getReqUsername(req);
  if (!isFeedbackAdminUser(username)) {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  try {
    const updated = setMaintenanceBanner(__dirname, req.body || {});
    res.json({ success: true, maintenance: updated });
  } catch (err) {
    logger.error('Maintenance banner update failed', { requestId: req.requestId, err });
    res.status(500).json({ error: 'Failed to update maintenance banner.' });
  }
});

// Admin-only release marker so updates sit on the same timeline as bug reports & account deletions
app.post('/api/admin/releases', (req, res) => {
  const username = getReqUsername(req);
  if (!isFeedbackAdminUser(username)) {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  try {
    const version = String(req.body?.version || resolveCurrentAppVersion(__dirname)).trim().slice(0, 64);
    const summary = String(req.body?.summary || '').trim().slice(0, 300);
    if (!summary) {
      return res.status(400).json({ error: 'Please provide a short release summary.' });
    }
    const event = recordPlatformEvent(__dirname, {
      type: 'release_deployed',
      username,
      role: 'admin',
      appVersion: version,
      meta: { summary }
    });
    res.json({ success: true, event });
  } catch (err) {
    logger.error('Release log write failed', { requestId: req.requestId, err });
    res.status(500).json({ error: 'Failed to log release.' });
  }
});

app.get('/api/feedback', (req, res) => {
  const username = getReqUsername(req);
  const isAdmin = isFeedbackAdminUser(username);
  try {
    const feedbackPath = resolveSafePath(__dirname, 'feedback_reports.json');
    const allReports = readEncryptedJsonForUpdate(feedbackPath, []) || [];
    const visible = isAdmin ? allReports : allReports.filter(r => r.username === username);
    res.json({ isAdmin, reports: visible.slice(0, 200) });
  } catch {
    res.status(500).json({ error: 'Failed to load feedback reports.' });
  }
});

app.patch('/api/feedback/:id', (req, res) => {
  const username = getReqUsername(req);
  if (!isFeedbackAdminUser(username)) {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  const targetId = String(req.params.id || '');
  const nextStatus = req.body?.status === 'resolved' ? 'resolved' : 'open';
  try {
    const feedbackPath = resolveSafePath(__dirname, 'feedback_reports.json');
    patchEncryptedJsonFile(feedbackPath, [], (allReports) =>
      (Array.isArray(allReports) ? allReports : []).map(r =>
        r.id === targetId ? { ...r, status: nextStatus, updatedAt: new Date().toISOString() } : r
      )
    );
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Failed to update feedback status.' });
  }
});

app.delete('/api/feedback/:id', (req, res) => {
  const username = getReqUsername(req);
  if (!isFeedbackAdminUser(username)) {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  const targetId = String(req.params.id || '');
  try {
    const feedbackPath = resolveSafePath(__dirname, 'feedback_reports.json');
    patchEncryptedJsonFile(feedbackPath, [], (allReports) =>
      (Array.isArray(allReports) ? allReports : []).filter(r => r.id !== targetId)
    );
    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete feedback report.' });
  }
});

app.post('/api/feedback', feedbackLimiter, async (req, res) => {
  const username = getReqUsername(req);
  const body = req.body || {};
  const category = ['bug', 'calculation', 'suggestion', 'other'].includes(body.category) ? body.category : 'bug';
  const message = String(body.message || '').trim().slice(0, 4000);
  const contactEmail = String(body.contactEmail || '').trim().slice(0, 200);
  const currentTab = String(body.currentTab || '').trim().slice(0, 120);
  const pageTitle = String(body.pageTitle || '').trim().slice(0, 200);
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);

  if (message.length < 5) {
    return res.status(400).json({ error: 'Please describe the issue or feedback (at least 5 characters).' });
  }

  let safeScreenshot = '';
  try {
    if (body.screenshotDataUrl) {
      safeScreenshot = sanitizeFeedbackScreenshot(body.screenshotDataUrl);
    }
  } catch (imgErr) {
    return res.status(400).json({ error: imgErr.message });
  }

  try {
    const feedbackPath = resolveSafePath(__dirname, 'feedback_reports.json');
    const entry = {
      id: `FB-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      createdAt: new Date().toISOString(),
      status: 'open',
      username,
      category,
      currentTab,
      pageTitle,
      contactEmail,
      message,
      hasScreenshot: Boolean(safeScreenshot),
      screenshotDataUrl: safeScreenshot,
      userAgent
    };
    patchEncryptedJsonFile(feedbackPath, [], (existing) => [
      entry,
      ...(Array.isArray(existing) ? existing : [])
    ].slice(0, 500));
    try {
      recordPlatformEvent(__dirname, {
        type: 'bug_report',
        username,
        meta: {
          feedbackId: entry.id,
          category,
          tab: currentTab || 'unknown',
          summary: message.slice(0, 140),
          hasScreenshot: Boolean(safeScreenshot)
        }
      });
    } catch { /* non-fatal */ }
    console.log(`[Beta Feedback] ${entry.id} (${category}${safeScreenshot ? ' + screenshot' : ''}) submitted by ${maskId(username, 'user')} on tab "${currentTab || 'unknown'}"`);
    res.json({ success: true, id: entry.id });
  } catch (err) {
    console.error('[Beta Feedback] Failed to store report:', err.message);
    res.status(500).json({ error: 'Failed to save feedback report.' });
  }
});

const resolveUserSecret = (req, headerValue, settingsField, envFallback = '') => {
  if (headerValue && headerValue !== MASKED_SECRET) return headerValue;
  try {
    const username = getReqUsername(req);
    const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
    if (fs.existsSync(settingsPath)) {
      const stored = readEncryptedJsonFile(settingsPath, {});
      if (stored && stored[settingsField] && stored[settingsField] !== MASKED_SECRET) {
        return stored[settingsField];
      }
    }
  } catch {}
  return envFallback;
};

// Helper: resolve user specific invoices directory
const getUserInvoicesPath = (req) => {
  const username = getReqUsername(req);
  const p = resolveSafePath(path.join(__dirname, '..', 'invoices', 'users'), username);
  fs.mkdirSync(p, { recursive: true });
  return p;
};

// Helper: resolve user specific created invoices json path
const getUserCreatedInvoicesPath = (req) => {
  const username = getReqUsername(req);
  return resolveSafePath(__dirname, `created_invoices_${username}.json`);
};

// Helper: resolve user specific parsed data json path
const getUserParsedDataPath = (req) => {
  const username = getReqUsername(req);
  return resolveSafePath(__dirname, `parsed_data_${username}.json`);
};

// Helper: resolve user specific custom partners json path
const getUserCustomPartnersPath = (req) => {
  const username = getReqUsername(req);
  return resolveSafePath(__dirname, `custom_partners_${username}.json`);
};

// Helper: recursively find a file inside a directory
const findFileRecursively = (dir, name) => {
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) {
      const found = findFileRecursively(filePath, name);
      if (found) return found;
    } else if (file === name) {
      return filePath;
    }
  }
  return null;
};

// Helper to find user by username or email
const findUserByIdentifier = (identifier, users) => {
  if (!identifier) return null;
  const cleanId = String(identifier).trim().toLowerCase();
  if (users[cleanId]) {
    return { username: cleanId, user: users[cleanId] };
  }
  for (const [u, obj] of Object.entries(users)) {
    if (obj.email && String(obj.email).trim().toLowerCase() === cleanId) {
      return { username: u, user: obj };
    }
    const sPath = path.join(__dirname, `settings_${u}.json`);
    if (fs.existsSync(sPath)) {
      try {
        const s = readEncryptedJsonFile(sPath, {}) || {};
        if (s.companyEmail && String(s.companyEmail).trim().toLowerCase() === cleanId) {
          return { username: u, user: obj };
        }
      } catch {}
    }
  }
  return null;
};

// Helper to initialize folders and database files for a new user
function initializeUserEnvironment(username, email = '', extraSettings = {}) {
  const lowerUser = username.toLowerCase();
  const userDir = path.join(__dirname, '..', 'invoices', 'users', lowerUser);
  fs.mkdirSync(path.join(userDir, 'sales', 'buyer_invoices'), { recursive: true });
  fs.mkdirSync(path.join(userDir, 'costs', 'accountant_payments'), { recursive: true });
  fs.mkdirSync(path.join(userDir, 'Other'), { recursive: true });
  fs.mkdirSync(path.join(userDir, 'Office'), { recursive: true });
  fs.mkdirSync(path.join(userDir, 'Software'), { recursive: true });
  fs.mkdirSync(path.join(userDir, 'Car'), { recursive: true });
  fs.mkdirSync(path.join(userDir, 'Utilities'), { recursive: true });
  fs.mkdirSync(path.join(userDir, 'Marketing'), { recursive: true });

  const settingsPath = path.join(__dirname, `settings_${lowerUser}.json`);
  if (!fs.existsSync(settingsPath)) {
    const defaultSettings = {
      companyName: '',
      nip: '',
      street: '',
      postalCode: '',
      city: '',
      companyEmail: email || '',
      bankAccount: '',
      bankAccounts: [],
      bankName: '',
      swift: '',
      zusAccount: '',
      taxMicroaccount: '',
      openingDate: '',
      taxScheme: '',
      ryczaltRate: 0.085,
      sicknessOptIn: false,
      socialExempt: false,
      employmentStartDate: '',
      employmentEndDate: '',
      uopIncome: 0,
      geminiApiKey: '',
      gusApiKey: '',
      smtpHost: '',
      smtpPort: '587',
      smtpSecure: false,
      smtpUser: '',
      smtpPass: '',
      smtpFrom: '',
      smtpBcc: '',
      taxAlertsEnabled: true,
      ksefToken: '',
      language: 'en',
      pkd: '',
      ...extraSettings
    };
    writeEncryptedJsonFile(settingsPath, defaultSettings);
  }

  const parsedDataInitPath = path.join(__dirname, `parsed_data_${lowerUser}.json`);
  if (!fs.existsSync(parsedDataInitPath)) writeEncryptedJsonFile(parsedDataInitPath, []);

  const createdInvPath = path.join(__dirname, `created_invoices_${lowerUser}.json`);
  if (!fs.existsSync(createdInvPath)) writeEncryptedJsonFile(createdInvPath, []);

  const customPartnersPath = path.join(__dirname, `custom_partners_${lowerUser}.json`);
  if (!fs.existsSync(customPartnersPath)) writeEncryptedJsonFile(customPartnersPath, []);

  const paymentStatusPath = path.join(__dirname, `payment_status_${lowerUser}.json`);
  if (!fs.existsSync(paymentStatusPath)) writeEncryptedJsonFile(paymentStatusPath, {});
}

const MIN_PASSWORD_LENGTH = 12;

// Register Endpoint
app.post('/api/register', registerLimiter, (req, res) => {
  const { username, password, email } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
  }

  let cleanUsername;
  try {
    cleanUsername = sanitizeUsername(username);
  } catch {
    return res.status(400).json({ error: 'Username may only contain letters, numbers, underscores, and hyphens.' });
  }

  const users = loadUsers();
  if (users[cleanUsername] || cleanUsername === DEMO_USERNAME) {
    return res.status(400).json({ error: 'Username already exists.' });
  }

  const initialRecoveryKey = generateRecoveryKey();
  const registeredAtIso = new Date().toISOString();
  const initialSessionVersion = Date.now();
  const accountRole = req.body?.role === 'accountant' ? 'accountant' : 'jdg';
  const practiceName = accountRole === 'accountant' ? String(req.body?.practiceName || '').trim().slice(0, 160) : '';
  const normRegEmail = email ? String(email).trim().toLowerCase() : '';
  users[cleanUsername] = { 
    password: hashPassword(password), 
    email: normRegEmail,
    emailVerified: false,
    role: accountRole,
    ...(practiceName ? { practiceName } : {}),
    recoveryKey: initialRecoveryKey,
    twoFactorEnabled: false,
    sessionVersion: initialSessionVersion,
    acceptedRiskWaiverVersion: '2026.1',
    createdAt: registeredAtIso,
    consentedAt: registeredAtIso
  };
  saveUsers(users);

  // Initialize folders and databases for user
  const chosenLang = req.body?.language === 'pl' ? 'pl' : 'en';
  const chosenTheme = req.body?.theme === 'dark' ? 'dark' : 'light';
  initializeUserEnvironment(cleanUsername, email, {
    language: chosenLang,
    theme: chosenTheme,
    accountCreatedAt: registeredAtIso,
    ...(practiceName ? { companyName: practiceName } : {})
  });

  // If registering as JDG via an accountant invite link, auto-accept the invite cleanly
  let linkedAccountant = null;
  if (accountRole === 'jdg' && req.body?.inviteToken) {
    try {
      linkedAccountant = acceptClientInvite(__dirname, {
        token: String(req.body.inviteToken),
        clientUsername: cleanUsername,
        clientSettings: {}
      });
    } catch {}
  }

  exportCredentials();
  setSessionCookie(res, cleanUsername, undefined, initialSessionVersion);

  try {
    recordPlatformEvent(__dirname, {
      type: 'user_registered',
      username: cleanUsername,
      role: accountRole,
      meta: {
        language: chosenLang,
        viaInvite: Boolean(linkedAccountant)
      }
    });
  } catch { /* non-fatal */ }

  if (normRegEmail) {
    dispatchVerificationEmail({
      baseDir: __dirname,
      req,
      username: cleanUsername,
      email: normRegEmail,
      lang: chosenLang
    }).catch(() => {});
  }

  res.json({ 
    success: true, 
    message: 'User registered successfully.', 
    recoveryKey: initialRecoveryKey,
    username: cleanUsername,
    role: accountRole,
    emailVerified: false,
    linkedAccountant
  });
});

app.get('/api/session', (req, res) => {
  const users = loadUsers();
  const userRec = users[req.authUser] || {};
  res.json({
    authenticated: true,
    username: req.authUser,
    role: req.authRole || (userRec.role === 'accountant' ? 'accountant' : 'jdg'),
    practiceName: userRec.practiceName || '',
    email: userRec.email || '',
    emailVerified: Boolean(userRec.emailVerified),
    isDemo: userRec.isDemo === true
  });
});

app.get('/api/health', (_req, res) => {
  const checks = {
    vaultReadable: true,
    diskWritable: true,
    pythonParser: fs.existsSync(path.join(__dirname, '.venv', 'bin', 'python'))
  };

  try {
    if (fs.existsSync(USERS_DB_PATH)) {
      loadUsers();
    }
  } catch {
    checks.vaultReadable = false;
  }

  try {
    fs.accessSync(__dirname, fs.constants.W_OK);
  } catch {
    checks.diskWritable = false;
  }

  const healthy = checks.vaultReadable && checks.diskWritable;
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    checks
  });
});

app.post('/api/logout', (req, res) => {
  try {
    const cookies = parseCookies(req);
    const bearer = req.headers?.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : null;
    const sessionUser = verifySessionToken(cookies[SESSION_COOKIE_NAME] || bearer, undefined, getUserSessionVersion);
    if (sessionUser) {
      const users = loadUsers();
      if (users[sessionUser] && !users[sessionUser].isDemo) {
        users[sessionUser].sessionVersion = (Number(users[sessionUser].sessionVersion) || 1) + 1;
        saveUsers(users);
      }
    }
  } catch {}
  clearSessionCookie(res);
  res.json({ success: true });
});

// One-click sign-in to the shared read-only demo workspace (fictional data, reset daily)
app.post('/api/demo/login', authLimiter, (req, res) => {
  if (!isDemoEnabled()) return res.status(404).json({ error: 'Demo is not available.' });
  try {
    resetDemoAccountIfStale(__dirname);
    const demoUser = loadUsers()[DEMO_USERNAME];
    if (!demoUser?.isDemo) return res.status(503).json({ error: 'Demo is not available.' });
    setSessionCookie(res, DEMO_USERNAME, undefined, Number(demoUser.sessionVersion) || 1);
    try { recordDemoVisit(__dirname); } catch (err) { logger.warn('Demo visit count failed (non-fatal)', { err }); }
    return res.json({ success: true, username: DEMO_USERNAME, role: 'jdg', hasNip: true, isDemo: true });
  } catch (err) {
    logger.error('Demo login failed', { requestId: req.requestId, err });
    return res.status(500).json({ error: 'Demo is not available.' });
  }
});

// Login Endpoint with Email/Username + 2FA check (supports Passwordless TOTP login)
app.post('/api/login', authLimiter, loginBruteForceGuard.middleware, (req, res) => {
  const { username, password, code, recoveryKey, passwordless } = req.body;
  if (!username) {
    return res.status(400).json({ error: 'Username or email is required.' });
  }

  const users = loadUsers();
  const match = findUserByIdentifier(username, users);
  if (!match) {
    loginBruteForceGuard.recordFailure(req);
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  const { username: foundUsername, user } = match;
  const userRole = user.role === 'accountant' ? 'accountant' : 'jdg';
  const expectedRole = req.body?.expectedRole === 'accountant' ? 'accountant' : (req.body?.expectedRole === 'jdg' ? 'jdg' : '');

  // Passwordless TOTP Login path (requires active 2FA)
  if (passwordless || (!password && (code || recoveryKey))) {
    if (!user.twoFactorEnabled) {
      return res.status(400).json({ 
        error: 'Passwordless login requires an Authenticator app to be connected. Please sign in with your password first and enable 2FA in Settings.' 
      });
    }

    if (!code && !recoveryKey) {
      return res.json({
        success: false,
        require2FA: true,
        passwordless: true,
        username: foundUsername,
        message: 'Authenticator code required.'
      });
    }

    if (code) {
      const stepRes = verifyTOTPWithStep(code, user.twoFactorSecret, 1, user.lastUsedTotpStep);
      if (!stepRes.valid) {
        loginBruteForceGuard.recordFailure(req, foundUsername);
        return res.status(401).json({ error: 'Invalid or already-used 6-digit authenticator code.' });
      }
      user.lastUsedTotpStep = stepRes.step;
      saveUsers(users);
    } else if (recoveryKey) {
      const cleanInputKey = String(recoveryKey).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const cleanStoredKey = String(user.recoveryKey || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!cleanStoredKey || cleanInputKey !== cleanStoredKey) {
        loginBruteForceGuard.recordFailure(req, foundUsername);
        return res.status(401).json({ error: 'Invalid emergency recovery key.' });
      }
    }
    loginBruteForceGuard.reset(req, foundUsername);

    const sPath = path.join(__dirname, `settings_${foundUsername}.json`);
    let hasNip = false;
    if (fs.existsSync(sPath)) {
      try {
        const s = readEncryptedJsonFile(sPath, {}) || {};
        hasNip = Boolean(s.nip && String(s.nip).replace(/\D/g, '').length === 10);
      } catch {}
    }
    if (expectedRole && expectedRole !== userRole) {
      return res.status(403).json({
        error: userRole === 'accountant'
          ? 'This account is registered as an Accountant Portal. Switch to the Accountant login tab.'
          : 'This account is registered as a JDG Business Owner. Switch to the JDG login tab.',
        code: 'ROLE_MISMATCH',
        actualRole: userRole
      });
    }
    setSessionCookie(res, foundUsername, undefined, Number(user.sessionVersion) || 1);
    triggerUserBackgroundSync(foundUsername);
    return res.json({ success: true, username: foundUsername, role: userRole, hasNip });
  }

  // Standard password verification path
  if (!password) {
    return res.status(400).json({ error: 'Password is required.' });
  }

  if (!verifyPassword(password, user.password)) {
    loginBruteForceGuard.recordFailure(req, foundUsername);
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  // 2FA Verification
  if (user.twoFactorEnabled) {
    if (!code && !recoveryKey) {
      return res.json({
        success: false,
        require2FA: true,
        username: foundUsername,
        message: 'Two-factor authentication code required.'
      });
    }

    if (code) {
      const stepRes = verifyTOTPWithStep(code, user.twoFactorSecret, 1, user.lastUsedTotpStep);
      if (!stepRes.valid) {
        loginBruteForceGuard.recordFailure(req, foundUsername);
        return res.status(401).json({ error: 'Invalid or already-used 6-digit authenticator code.' });
      }
      user.lastUsedTotpStep = stepRes.step;
      saveUsers(users);
    } else if (recoveryKey) {
      const cleanInputKey = String(recoveryKey).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const cleanStoredKey = String(user.recoveryKey || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!cleanStoredKey || cleanInputKey !== cleanStoredKey) {
        loginBruteForceGuard.recordFailure(req, foundUsername);
        return res.status(401).json({ error: 'Invalid emergency recovery key.' });
      }
    }
  }
  loginBruteForceGuard.reset(req, foundUsername);

  const sPath = path.join(__dirname, `settings_${foundUsername}.json`);
  let hasNip = false;
  if (fs.existsSync(sPath)) {
    try {
      const s = readEncryptedJsonFile(sPath, {}) || {};
      hasNip = Boolean(s.nip && String(s.nip).replace(/\D/g, '').length === 10);
    } catch {}
  }

  if (expectedRole && expectedRole !== userRole) {
    return res.status(403).json({
      error: userRole === 'accountant'
        ? 'This account is registered as an Accountant Portal. Switch to the Accountant login tab.'
        : 'This account is registered as a JDG Business Owner. Switch to the JDG login tab.',
      code: 'ROLE_MISMATCH',
      actualRole: userRole
    });
  }

  setSessionCookie(res, foundUsername, undefined, Number(user.sessionVersion) || 1);
  triggerUserBackgroundSync(foundUsername);
  res.json({
    success: true,
    username: foundUsername,
    role: userRole,
    hasNip,
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    isOAuth: Boolean(user.oauthProvider)
  });
});

// 2FA Setup — Generate Secret & QR Code
app.post('/api/2fa/generate', async (req, res) => {
  const targetUser = getReqUsername(req);
  const users = loadUsers();
  const user = users[targetUser];
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const secret = generateSecret(16);
  const recoveryKey = generateRecoveryKey();
  const issuer = 'TheAccountant';
  const otpauthUrl = `otpauth://totp/${issuer}:${encodeURIComponent(targetUser)}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
  
  try {
    const qrCode = await generateQrCodeDataUrl(otpauthUrl);
    user.temp2faSecret = secret;
    user.tempRecoveryKey = recoveryKey;
    saveUsers(users);

    res.json({
      success: true,
      secret,
      qrCode,
      recoveryKey,
      otpauthUrl
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate 2FA QR code: ' + err.message });
  }
});

// 2FA Setup — Confirm 6-digit code and Enable
app.post('/api/2fa/enable', (req, res) => {
  const { code } = req.body;
  const targetUser = getReqUsername(req);
  const users = loadUsers();
  const user = users[targetUser];
  if (!user || !user.temp2faSecret) {
    return res.status(400).json({ error: '2FA setup has not been initiated. Please generate a code first.' });
  }

  const stepRes = verifyTOTPWithStep(code, user.temp2faSecret, 1, -1);
  if (!stepRes.valid) {
    return res.status(400).json({ error: 'Invalid 6-digit verification code. Please check your authenticator app.' });
  }

  user.twoFactorEnabled = true;
  user.twoFactorSecret = user.temp2faSecret;
  user.lastUsedTotpStep = stepRes.step;
  user.recoveryKey = user.tempRecoveryKey || user.recoveryKey || generateRecoveryKey();
  user.sessionVersion = (Number(user.sessionVersion) || 1) + 1;
  delete user.temp2faSecret;
  delete user.tempRecoveryKey;
  saveUsers(users);
  setSessionCookie(res, targetUser, undefined, user.sessionVersion);

  res.json({
    success: true,
    message: 'Two-factor authentication successfully activated.',
    recoveryKey: user.recoveryKey
  });
});

// 2FA — Disable (requires password AND current TOTP or recovery key when 2FA is active)
app.post('/api/2fa/disable', (req, res) => {
  const { password, code, recoveryKey } = req.body;
  const targetUser = getReqUsername(req);
  const users = loadUsers();
  const user = users[targetUser];
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  if (!password || !verifyPassword(password, user.password)) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }

  if (user.twoFactorEnabled && user.twoFactorSecret) {
    let secondFactorOk = false;
    if (code) {
      const stepRes = verifyTOTPWithStep(code, user.twoFactorSecret, 1, user.lastUsedTotpStep);
      if (stepRes.valid) {
        secondFactorOk = true;
        user.lastUsedTotpStep = stepRes.step;
      }
    } else if (recoveryKey) {
      const cleanInputKey = String(recoveryKey).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const cleanStoredKey = String(user.recoveryKey || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (cleanStoredKey && cleanInputKey === cleanStoredKey) {
        secondFactorOk = true;
      }
    }
    if (!secondFactorOk) {
      loginBruteForceGuard.recordFailure(req, targetUser);
      return res.status(401).json({ error: 'Current 6-digit authenticator code (or recovery key) is required to disable 2FA.' });
    }
  }

  user.twoFactorEnabled = false;
  user.sessionVersion = (Number(user.sessionVersion) || 1) + 1;
  delete user.twoFactorSecret;
  delete user.temp2faSecret;
  delete user.tempRecoveryKey;
  saveUsers(users);
  setSessionCookie(res, targetUser, undefined, user.sessionVersion);

  res.json({ success: true, message: 'Two-factor authentication disabled.' });
});

// Recovery key — regenerate (password-confirmed). Works without 2FA so users can
// reset a forgotten password via "Forgot password?" without any email/SMTP.
app.post('/api/account/recovery-key/regenerate', (req, res) => {
  const { password } = req.body || {};
  const targetUser = getReqUsername(req);
  const users = loadUsers();
  const user = users[targetUser];
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }
  if (!password || !verifyPassword(password, user.password)) {
    loginBruteForceGuard.recordFailure(req, targetUser);
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  user.recoveryKey = generateRecoveryKey();
  saveUsers(users);
  res.json({ success: true, recoveryKey: user.recoveryKey });
});

// 2FA — Check Status (never returns raw recoveryKey)
app.get('/api/2fa/status', (req, res) => {
  const targetUser = getReqUsername(req);
  const users = loadUsers();
  const user = users[targetUser];
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  res.json({
    enabled: Boolean(user.twoFactorEnabled),
    hasRecoveryKey: Boolean(user.recoveryKey),
    acceptedRiskWaiver: Boolean(user.acceptedRiskWaiverVersion === '2026.1'),
    consentedAt: user.consentedAt || null
  });
});

// ============================================================
// PASSKEYS / WEBAUTHN (Touch ID, Face ID, Cross-Device Phone QR)
// ============================================================
const passkeyChallenges = new Map(); // challengeId -> { challenge, username, rpID, expectedOrigin, expiresAt }

function getRpContext(req) {
  if (process.env.WEBAUTHN_RP_ID && process.env.WEBAUTHN_ORIGIN) {
    return {
      rpID: String(process.env.WEBAUTHN_RP_ID).trim(),
      expectedOrigin: String(process.env.WEBAUTHN_ORIGIN).trim()
    };
  }
  const configuredOrigins = String(process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const originHeader = req.headers.origin;
  if (originHeader && (configuredOrigins.includes(originHeader) || (process.env.NODE_ENV !== 'production' && /^https?:\/\/[^/]+:(5173|4173|3000|3001)$/.test(originHeader)))) {
    try {
      const parsed = new URL(originHeader);
      return { rpID: parsed.hostname, expectedOrigin: parsed.origin };
    } catch {}
  }
  if (configuredOrigins.length > 0) {
    try {
      const primary = new URL(configuredOrigins[0]);
      return { rpID: primary.hostname, expectedOrigin: primary.origin };
    } catch {}
  }
  return { rpID: 'localhost', expectedOrigin: 'http://localhost:5173' };
}

function storePasskeyChallenge(data) {
  const challengeId = crypto.randomBytes(16).toString('hex');
  passkeyChallenges.set(challengeId, { ...data, expiresAt: Date.now() + 5 * 60 * 1000 });
  if (passkeyChallenges.size > 500) {
    const now = Date.now();
    for (const [k, v] of passkeyChallenges.entries()) {
      if (v.expiresAt < now) passkeyChallenges.delete(k);
    }
  }
  return challengeId;
}

function consumePasskeyChallenge(challengeId) {
  const entry = passkeyChallenges.get(challengeId);
  passkeyChallenges.delete(challengeId);
  if (!entry || entry.expiresAt < Date.now()) return null;
  return entry;
}

app.get('/api/passkeys/list', (req, res) => {
  const targetUser = String(req.query.username || req.headers['x-user-username'] || '').toLowerCase();
  const users = loadUsers();
  const user = users[targetUser];
  if (!user) return res.status(404).json({ error: 'User not found.' });
  const list = (user.passkeys || []).map(p => ({
    id: p.id,
    name: p.name || 'Passkey',
    createdAt: p.createdAt || null
  }));
  res.json({ passkeys: list });
});

app.delete('/api/passkeys/:id', (req, res) => {
  const targetUser = String(req.query.username || req.headers['x-user-username'] || '').toLowerCase();
  const users = loadUsers();
  const user = users[targetUser];
  if (!user) return res.status(404).json({ error: 'User not found.' });
  user.passkeys = (user.passkeys || []).filter(p => p.id !== req.params.id);
  user.sessionVersion = (Number(user.sessionVersion) || 1) + 1;
  saveUsers(users);
  setSessionCookie(res, targetUser, undefined, user.sessionVersion);
  res.json({
    success: true,
    passkeys: user.passkeys.map(p => ({ id: p.id, name: p.name || 'Passkey', createdAt: p.createdAt || null }))
  });
});

app.post('/api/passkeys/register/options', async (req, res) => {
  try {
    const targetUser = getReqUsername(req);
    const users = loadUsers();
    const user = users[targetUser];
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const { rpID, expectedOrigin } = getRpContext(req);
    const excludeCredentials = (user.passkeys || []).map(p => ({
      id: p.id,
      transports: p.transports
    }));

    const options = await generateRegistrationOptions({
      rpName: 'The Accountant',
      rpID,
      userName: targetUser,
      userDisplayName: user.name || targetUser,
      attestationType: 'none',
      excludeCredentials,
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'preferred'
      }
    });

    const challengeId = storePasskeyChallenge({
      challenge: options.challenge,
      username: targetUser,
      rpID,
      expectedOrigin
    });

    res.json({ options, challengeId });
  } catch (err) {
    console.error('[Passkey Register Options Error]:', err);
    res.status(500).json({ error: 'Failed to initialize passkey registration.' });
  }
});

app.post('/api/passkeys/register/verify', async (req, res) => {
  try {
    const { username, challengeId, response, deviceName } = req.body;
    const entry = consumePasskeyChallenge(challengeId);
    if (!entry) return res.status(400).json({ error: 'Passkey challenge expired. Please try again.' });

    const targetUser = String(username || entry.username || '').toLowerCase();
    if (targetUser !== entry.username) return res.status(400).json({ error: 'Challenge user mismatch.' });

    const users = loadUsers();
    const user = users[targetUser];
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: entry.challenge,
      expectedOrigin: entry.expectedOrigin,
      expectedRPID: entry.rpID
    });

    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({ error: 'Passkey verification failed.' });
    }

    const { credential } = verification.registrationInfo;
    let updatedPasskeys = [];
    let nextSessionVersion = 1;
    patchUsers((latestUsers) => {
      const u = latestUsers[targetUser];
      if (!u) {
        const notFound = new Error('User not found.');
        notFound.status = 404;
        throw notFound;
      }
      u.passkeys = u.passkeys || [];
      u.passkeys.push({
        id: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString('base64'),
        counter: credential.counter,
        transports: credential.transports || response?.response?.transports || [],
        name: String(deviceName || '').trim() || 'Passkey',
        createdAt: new Date().toISOString()
      });
      u.sessionVersion = (Number(u.sessionVersion) || 1) + 1;
      nextSessionVersion = u.sessionVersion;
      updatedPasskeys = u.passkeys.map(p => ({ id: p.id, name: p.name || 'Passkey', createdAt: p.createdAt || null }));
      return latestUsers;
    });
    setSessionCookie(res, targetUser, undefined, nextSessionVersion);

    res.json({
      success: true,
      passkeys: updatedPasskeys
    });
  } catch (err) {
    console.error('[Passkey Register Verify Error]:', err);
    res.status(400).json({ error: err.message || 'Passkey verification error.' });
  }
});

app.post('/api/passkeys/login/options', authLimiter, loginBruteForceGuard.middleware, async (req, res) => {
  try {
    const { username } = req.body || {};
    const { rpID, expectedOrigin } = getRpContext(req);
    const users = loadUsers();

    let allowCredentials;
    let matchedUsername = null;
    if (username && String(username).trim()) {
      const match = findUserByIdentifier(String(username).trim(), users);
      if (match) {
        matchedUsername = match.username;
        const creds = match.user.passkeys || [];
        if (creds.length > 0) {
          allowCredentials = creds.map(p => ({ id: p.id, transports: p.transports }));
        }
      }
    }

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'preferred',
      ...(allowCredentials ? { allowCredentials } : {})
    });

    const challengeId = storePasskeyChallenge({
      challenge: options.challenge,
      username: matchedUsername,
      rpID,
      expectedOrigin
    });

    res.json({ options, challengeId });
  } catch (err) {
    console.error('[Passkey Login Options Error]:', err);
    res.status(500).json({ error: 'Failed to start passkey login.' });
  }
});

app.post('/api/passkeys/login/verify', authLimiter, loginBruteForceGuard.middleware, async (req, res) => {
  try {
    const { challengeId, response } = req.body;
    const entry = consumePasskeyChallenge(challengeId);
    if (!entry) return res.status(400).json({ error: 'Passkey challenge expired. Please try again.' });

    const users = loadUsers();
    const credId = response?.id;
    let foundUsername = null;
    let foundUser = null;
    let foundCred = null;

    if (entry.username && users[entry.username]) {
      const cred = (users[entry.username].passkeys || []).find(p => p.id === credId);
      if (cred) {
        foundUsername = entry.username;
        foundUser = users[entry.username];
        foundCred = cred;
      }
    } else {
      for (const [uname, uObj] of Object.entries(users)) {
        const cred = (uObj.passkeys || []).find(p => p.id === credId);
        if (cred) {
          foundUsername = uname;
          foundUser = uObj;
          foundCred = cred;
          break;
        }
      }
    }

    if (!foundCred || !foundUser) {
      return res.status(401).json({ error: 'Passkey not recognized. Please register it in Settings → Security first.' });
    }

    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: entry.challenge,
      expectedOrigin: entry.expectedOrigin,
      expectedRPID: entry.rpID,
      credential: {
        id: foundCred.id,
        publicKey: new Uint8Array(Buffer.from(foundCred.publicKey, 'base64')),
        counter: foundCred.counter || 0,
        transports: foundCred.transports
      }
    });

    if (!verification.verified) {
      return res.status(401).json({ error: 'Passkey verification failed.' });
    }

    patchUsers((latestUsers) => {
      const u = latestUsers[foundUsername];
      const cred = u && Array.isArray(u.passkeys) ? u.passkeys.find(p => p.id === foundCred.id) : null;
      if (cred) {
        cred.counter = verification.authenticationInfo.newCounter;
      }
      return latestUsers;
    });

    const sPath = path.join(__dirname, `settings_${foundUsername.toLowerCase()}.json`);
    let hasNip = false;
    if (fs.existsSync(sPath)) {
      try {
        const s = readEncryptedJsonFile(sPath, {}) || {};
        hasNip = Boolean(s.nip && String(s.nip).replace(/\D/g, '').length === 10);
      } catch {}
    }

    setSessionCookie(res, foundUsername.toLowerCase(), undefined, Number(foundUser.sessionVersion) || 1);
    res.json({
      success: true,
      username: foundUsername.toLowerCase(),
      role: foundUser.role === 'accountant' ? 'accountant' : 'jdg',
      hasNip
    });
  } catch (err) {
    console.error('[Passkey Login Verify Error]:', err);
    res.status(401).json({ error: err.message || 'Passkey authentication failed.' });
  }
});

// Legal Risk Waiver & Terms Acceptance Endpoints
app.get('/api/consent/status', (req, res) => {
  const targetUser = (req.query.username || req.headers['x-user-username'] || '').toLowerCase();
  const users = loadUsers();
  const user = users[targetUser];
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }
  res.json({
    accepted: Boolean(user.acceptedRiskWaiverVersion === '2026.1'),
    version: user.acceptedRiskWaiverVersion || null,
    consentedAt: user.consentedAt || null
  });
});

app.post('/api/consent/accept', (req, res) => {
  const targetUser = getReqUsername(req);
  const users = loadUsers();
  const user = users[targetUser];
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }
  user.acceptedRiskWaiverVersion = '2026.1';
  user.consentedAt = new Date().toISOString();
  saveUsers(users);
  res.json({
    success: true,
    accepted: true,
    version: '2026.1',
    consentedAt: user.consentedAt
  });
});

// Password Recovery Endpoint (Zero SMTP — via Authenticator Code OR Recovery Key)
app.post('/api/recover-password', authLimiter, loginBruteForceGuard.middleware, (req, res) => {
  const { identifier, code, recoveryKey, newPassword } = req.body;
  if (!identifier || !newPassword) {
    return res.status(400).json({ error: 'Username/email and new password are required.' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
  }
  if (!code && !recoveryKey) {
    return res.status(400).json({ error: 'Either an authenticator code or emergency recovery key is required.' });
  }

  const users = loadUsers();
  const match = findUserByIdentifier(identifier, users);
  if (!match) {
    loginBruteForceGuard.recordFailure(req);
    return res.status(404).json({ error: 'Account not found with this username or email.' });
  }

  const { username: foundUsername, user } = match;
  let verified = false;

  // 1. Verify via 6-digit TOTP code
  if (code && user.twoFactorEnabled && user.twoFactorSecret) {
    const stepRes = verifyTOTPWithStep(code, user.twoFactorSecret, 1, user.lastUsedTotpStep);
    if (stepRes.valid) {
      verified = true;
      user.lastUsedTotpStep = stepRes.step;
    }
  }

  // 2. Verify via Emergency Recovery Key
  if (!verified && recoveryKey) {
    const cleanInputKey = String(recoveryKey).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanStoredKey = String(user.recoveryKey || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanStoredKey && cleanInputKey === cleanStoredKey) {
      verified = true;
      user.recoveryKey = generateRecoveryKey();
    }
  }

  if (!verified) {
    loginBruteForceGuard.recordFailure(req, foundUsername);
    return res.status(401).json({ error: 'Invalid authenticator code or recovery key.' });
  }
  loginBruteForceGuard.reset(req, foundUsername);

  user.password = hashPassword(newPassword);
  user.sessionVersion = (Number(user.sessionVersion) || 1) + 1;
  users[foundUsername] = user;
  saveUsers(users);
  exportCredentials();

  res.json({
    success: true,
    username: foundUsername,
    message: 'Password successfully reset.',
    newRecoveryKey: user.recoveryKey
  });
});

// Change Password Endpoint
app.post('/api/change-password', authLimiter, (req, res) => {
  const { username, currentPassword, newPassword } = req.body;
  let targetUser;
  try {
    targetUser = sanitizeUsername(req.authUser || username);
  } catch {
    return res.status(400).json({ error: 'Valid username is required.' });
  }

  if (req.authUser && targetUser !== req.authUser) {
    return res.status(403).json({ error: 'Forbidden: cannot change another user password.' });
  }

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current password and new password are required.' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.` });
  }

  const users = loadUsers();
  const user = users[targetUser];
  
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  if (!verifyPassword(currentPassword, user.password)) {
    return res.status(401).json({ error: 'Incorrect current password.' });
  }

  user.password = hashPassword(newPassword);
  user.sessionVersion = (Number(user.sessionVersion) || 1) + 1;
  users[targetUser] = user;
  saveUsers(users);
  exportCredentials();
  setSessionCookie(res, targetUser, undefined, user.sessionVersion);

  res.json({ success: true, message: 'Password successfully updated.' });
});


// Delete Account Endpoint (GDPR Art. 17 Complete Erasure)
app.delete('/api/users/me', (req, res) => {
  const username = getReqUsername(req);
  if (!username || username === 'default') {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  const users = loadUsers();
  const lowerUser = username.toLowerCase();

  let deletedUserNip = '';
  const settingsPath = resolveSafePath(__dirname, `settings_${lowerUser}.json`);
  if (fs.existsSync(settingsPath)) {
    try {
      const s = readEncryptedJsonFile(settingsPath, {}) || {};
      deletedUserNip = String(s.ksefVerifiedNip || s.nip || '').replace(/\D/g, '');
    } catch {}
  }

  const deletedUserRole = users[lowerUser]?.role || 'jdg';
  const deletedUserCreatedAt = users[lowerUser]?.createdAt || null;

  if (users[lowerUser]) {
    delete users[lowerUser];
    saveUsers(users);
  }

  try {
    anonymizeUserEventsOnDeletion(__dirname, lowerUser, {
      role: deletedUserRole,
      createdAt: deletedUserCreatedAt
    });
  } catch { /* non-fatal */ }

  try {
    const invoicesPath = getUserInvoicesPath(req);
    const createdInvoicesPath = getUserCreatedInvoicesPath(req);
    const parsedDataPath = getUserParsedDataPath(req);
    const customPartnersPath = resolveSafePath(__dirname, `custom_partners_${lowerUser}.json`);
    const paymentStatusPath = resolveSafePath(__dirname, `payment_status_${lowerUser}.json`);
    const ksefSyncPath = resolveSafePath(__dirname, `ksef_sync_${lowerUser}.json`);
    const dataPath = resolveSafePath(__dirname, 'data', lowerUser);
    const feedbackPath = resolveSafePath(__dirname, 'feedback_reports.json');

    if (fs.existsSync(invoicesPath)) fs.rmSync(invoicesPath, { recursive: true, force: true });
    if (fs.existsSync(createdInvoicesPath)) fs.unlinkSync(createdInvoicesPath);
    if (fs.existsSync(parsedDataPath)) fs.unlinkSync(parsedDataPath);
    if (fs.existsSync(settingsPath)) fs.unlinkSync(settingsPath);
    if (fs.existsSync(customPartnersPath)) fs.unlinkSync(customPartnersPath);
    if (fs.existsSync(paymentStatusPath)) fs.unlinkSync(paymentStatusPath);
    if (fs.existsSync(ksefSyncPath)) fs.unlinkSync(ksefSyncPath);
    if (fs.existsSync(dataPath)) fs.rmSync(dataPath, { recursive: true, force: true });

    // Scrub user's feedback tickets
    if (fs.existsSync(feedbackPath)) {
      try {
        const reports = readEncryptedJsonFile(feedbackPath, []) || [];
        const remaining = reports.filter(r => String(r.username || '').toLowerCase() !== lowerUser);
        if (remaining.length !== reports.length) {
          writeEncryptedJsonFile(feedbackPath, remaining);
        }
      } catch {}
    }

    // Purge shared _nip_vault/<nip> if no remaining active user owns that NIP
    if (/^\d{10}$/.test(deletedUserNip)) {
      let otherOwnerExists = false;
      for (const otherUser of Object.keys(users)) {
        const otherSettingsPath = resolveSafePath(__dirname, `settings_${otherUser.toLowerCase()}.json`);
        if (!fs.existsSync(otherSettingsPath)) continue;
        try {
          const os = readEncryptedJsonFile(otherSettingsPath, {}) || {};
          const otherNip = String(os.ksefVerifiedNip || os.nip || '').replace(/\D/g, '');
          if (otherNip === deletedUserNip) {
            otherOwnerExists = true;
            break;
          }
        } catch {}
      }
      if (!otherOwnerExists) {
        const nipVaultDir = resolveSafePath(__dirname, 'data', '_nip_vault', deletedUserNip);
        if (fs.existsSync(nipVaultDir)) {
          fs.rmSync(nipVaultDir, { recursive: true, force: true });
        }
      }
    }
  } catch (err) {
    console.error('Failed to fully delete user data:', err);
  }

  try {
    exportCredentials();
  } catch (err) {
    console.error('Failed to export credentials after deletion:', err);
  }

  clearSessionCookie(res);
  res.json({ success: true, message: 'Account and all associated records permanently deleted.' });
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 10 }
});

// Helper: Unescape XML entities
function unescapeXml(safe) {
  if (!safe) return '';
  return safe
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"');
}

// GUS BIR lookups are served by /api/gus-lookup (gusBir1StartDate). The old /api/login-gus and /api/search-gus were broken and unused.

// 3. VIES REST Proxy Endpoint
app.get('/api/vies/:nip', async (req, res) => {
  const { nip } = req.params;
  const cleanNip = nip.replace(/[^0-9]/g, '');

  if (!cleanNip || cleanNip.length !== 10) {
    return res.status(400).json({ error: 'Invalid NIP format. Must be 10 digits.' });
  }

  // European Commission VIES REST API
  const url = `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/PL/vat/${cleanNip}`;

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) {
      throw new Error(`VIES API returned status ${response.status}`);
    }

    const data = await response.json();

    // A member-state outage (MS_UNAVAILABLE, TIMEOUT…) is not "not registered"
    if (!data.isValid && data.userError && !['VALID', 'INVALID'].includes(data.userError)) {
      return res.status(503).json({ error: `VIES temporarily unavailable (${data.userError}). Try again later.` });
    }
    if (!data.isValid) {
      return res.status(404).json({ error: 'Company not registered or inactive in VIES VAT registry.' });
    }

    // Standardize company details. Address is usually a single string.
    // Address format is typically "STREET HOUSE_NO \n POSTAL_CODE CITY"
    const rawAddress = data.address || '';
    const addressLines = rawAddress.split('\n').map(l => l.trim()).filter(Boolean);
    
    let streetAndNo = '';
    let postalCode = '';
    let city = '';

    if (addressLines.length >= 2) {
      streetAndNo = addressLines[0];
      const match = addressLines[1].match(/^(\d{2}-\d{3})\s+(.*)$/);
      if (match) {
        postalCode = match[1];
        city = match[2];
      } else {
        city = addressLines[1];
      }
    } else if (addressLines.length === 1) {
      streetAndNo = addressLines[0];
    }

    res.json({
      company: {
        name: data.name,
        nip: cleanNip,
        address: rawAddress,
        street: streetAndNo,
        postalCode,
        city,
        consultationNumber: data.requestIdentifier || '',
        requestDate: data.requestDate || new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('VIES Query Error:', error);
    res.status(500).json({ error: 'Failed to query VIES registry: ' + error.message });
  }
});

// 4. NBP Exchange Rates Proxy (Table A snapshot + statutory T-1 date lookup: P1-05)
app.get('/api/rates', async (req, res) => {
  const reqCurrency = req.query.currency ? String(req.query.currency).trim().toUpperCase() : '';
  const reqDate = req.query.date ? String(req.query.date).trim().slice(0, 10) : '';

  if (reqCurrency && reqCurrency !== 'PLN') {
    try {
      const fx = await fetchNbpRateBeforeDate(reqCurrency, reqDate || getWarsawDateParts(new Date()).ymd);
      return res.json(fx);
    } catch (err) {
      return res.status(503).json({ error: err.message, fxMissing: true, currency: reqCurrency });
    }
  }

  const cachePath = path.join(__dirname, 'data', 'nbp_rates_cache.json');
  try {
    const response = await fetch('https://api.nbp.pl/api/exchangerates/tables/A?format=json');
    if (!response.ok) {
      throw new Error(`NBP API returned status ${response.status}`);
    }
    const data = await response.json();
    const table = data[0];
    
    const ratesMap = {};
    table.rates.forEach(item => {
      if (['USD', 'EUR', 'GBP', 'CHF', 'CZK', 'SEK', 'NOK', 'DKK'].includes(item.code)) {
        ratesMap[item.code] = item.mid;
      }
    });

    const ratesData = {
      rates: ratesMap,
      effectiveDate: table.effectiveDate,
      tableNo: table.no,
      cachedAt: new Date().toISOString()
    };

    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(ratesData, null, 2), 'utf8');
    } catch (cacheWriteError) {
      console.error('Failed to write NBP rates cache:', cacheWriteError.message);
    }

    res.json(ratesData);
  } catch (error) {
    console.error('NBP Rates Error, checking cache:', error.message);
    
    if (fs.existsSync(cachePath)) {
      try {
        const cachedContent = fs.readFileSync(cachePath, 'utf8');
        const cachedData = JSON.parse(cachedContent);
        return res.json({
          ...cachedData,
          isFromCache: true
        });
      } catch (cacheReadError) {
        console.error('Failed to read NBP rates cache:', cacheReadError.message);
      }
    }

    res.status(503).json({
      error: 'NBP Table A exchange rates temporarily unavailable.',
      rates: {},
      fxMissing: true
    });
  }
});

// 5. AI OCR Invoice Parsing Endpoint
app.post('/api/ocr', upload.single('file'), async (req, res) => {
  const apiKey = resolveUserSecret(req, req.headers['x-gemini-api-key'], 'geminiApiKey', process.env.GEMINI_API_KEY);

  if (!req.file) {
    return res.status(400).json({ error: 'No invoice file uploaded.' });
  }

  const mimeType = req.file.mimetype;
  const base64Data = req.file.buffer.toString('base64');

  const prompt = `Analyze this Polish invoice (faktura) or receipt document in detail and extract all data corresponding to Polish KSeF FA(2) / FA(3) electronic invoice standards.
Return a clean, valid JSON object with the following fields:
{
  "sellerName": "Full name / company name of the seller.",
  "sellerNip": "Full Tax ID / NIP of the seller (preserve country code prefix like 'PL' if present on the document, e.g. 'PL5263243205').",
  "sellerAddress": "Full physical / registered address of the seller (street, postal code, city, country).",
  "buyerName": "Full name or company name of the buyer / customer (e.g. 'Jan Kowalski' or 'ACME Sp. z o.o.').",
  "buyerNip": "Tax ID / NIP of the buyer (preserve country code prefix like 'PL' if present, e.g. 'PL1234567890').",
  "buyerAddress": "Billing address of the buyer.",
  "deliveryAddress": "Delivery address or parcel locker if specified (e.g. InPost Paczkomat).",
  "invoiceNumber": "Invoice / document number (e.g. 'PL601T8YDXVSJI').",
  "orderNumber": "Order number / reference if mentioned.",
  "orderDate": "Order date if mentioned (format YYYY-MM-DD).",
  "paymentReference": "Payment reference number / transaction ID.",
  "issueDate": "Date of issuance (format YYYY-MM-DD).",
  "saleDate": "Date of delivery / supply / sale (format YYYY-MM-DD).",
  "dueDate": "Payment due date (format YYYY-MM-DD).",
  "isPaid": true (boolean: true if document states 'Zapłacono', 'Paid', or contains a completed payment transaction reference, else false),
  "paidAmount": 2549.99 (amount paid if indicated, else grossAmount),
  "paymentMethod": "Payment method (e.g. 'transfer', 'card', 'cash', 'blik').",
  "bankAccount": "Bank account IBAN number for payment if present.",
  "bankName": "Name of the bank if present.",
  "swift": "SWIFT / BIC code if present.",
  "splitPayment": false (boolean: true if document mentions 'mechanizm podzielonej płatności' / MPP),
  "cashAccounting": false (boolean: true if document mentions 'metoda kasowa'),
  "reverseCharge": false (boolean: true if document mentions 'odwrotne obciążenie'),
  "currency": "Currency code (e.g. 'PLN', 'EUR', 'USD', 'GBP'). Default 'PLN'.",
  "netAmount": 2073.16 (total invoice net amount as decimal number),
  "vatAmount": 476.83 (total invoice VAT tax amount as decimal number),
  "grossAmount": 2549.99 (total invoice gross amount as decimal number),
  "vatRate": 23 (dominant VAT rate as integer percentage, e.g. 23, 8, 5, 0),
  "category": "Recommend best match: 'Equipment' (hardware, computers, NAS, phones, electronics, servers), 'Software' (SaaS, cloud, IT licenses, hosting), 'Office' (supplies, furniture), 'Car' (fuel, repairs, parking), 'Utilities' (telecom, internet, electricity), 'Marketing' (advertising, ads), 'Services' (legal, consulting, accounting), 'Other'",
  "items": [
    {
      "name": "Full description and name of the item / product / service (include brand, model, specifications, ASIN if listed)",
      "qty": 1,
      "unit": "szt.",
      "netPrice": 2073.16,
      "vatRate": 23,
      "netAmount": 2073.16,
      "vatAmount": 476.83,
      "grossAmount": 2549.99,
      "pkwiu": "PKWiU code if present or null"
    }
  ]
}

Do not wrap the JSON output in markdown code blocks like \`\`\`json. Return ONLY the raw JSON string. If you cannot parse an optional field, return null for it.`;

  try {
    const parsedInvoice = await callAiJson({
      prompt,
      geminiApiKey: apiKey,
      inlineData: { mimeType, data: base64Data }
    });

    // Normalize vatRate
    let cleanVatRate = 23;
    if (parsedInvoice.vatRate !== undefined && parsedInvoice.vatRate !== null) {
      const match = String(parsedInvoice.vatRate).match(/(\d+(?:\.\d+)?)/);
      if (match) {
        cleanVatRate = parseFloat(match[1]);
      } else if (['zw', 'np', 'oo', '0', 'exempt', 'reverse charge'].includes(String(parsedInvoice.vatRate).toLowerCase())) {
        cleanVatRate = 0;
      }
    } else if (parsedInvoice.netAmount > 0 && parsedInvoice.vatAmount !== undefined) {
      cleanVatRate = Math.round((parsedInvoice.vatAmount / parsedInvoice.netAmount) * 100);
    }
    parsedInvoice.vatRate = cleanVatRate;
    
    // Automatically save cost invoice to the costs folder
    try {
      const invoicesPath = getUserInvoicesPath(req);
      const targetFolder = path.join(invoicesPath, 'costs', 'accountant_payments');
      fs.mkdirSync(targetFolder, { recursive: true });
      const targetPath = path.join(targetFolder, req.file.originalname);
      fs.writeFileSync(targetPath, req.file.buffer);
      console.log(`Successfully saved uploaded cost invoice to ${targetPath}`);
      parsedInvoice.filename = req.file.originalname;
    } catch (saveError) {
      console.error('Failed to save uploaded cost invoice:', saveError);
    }

    res.json(parsedInvoice);
  } catch (error) {
    console.error('Gemini OCR Error:', error);
    res.status(500).json({ error: 'Failed to parse invoice using Gemini: ' + error.message });
  }
});

// 5b. AI OCR PIT Parsing Endpoint
app.post('/api/ocr-pit', upload.single('file'), async (req, res) => {
  const apiKey = resolveUserSecret(req, req.headers['x-gemini-api-key'], 'geminiApiKey', process.env.GEMINI_API_KEY);

  if (!req.file) {
    return res.status(400).json({ error: 'No tax document file uploaded.' });
  }

  const mimeType = req.file.mimetype;
  const base64Data = req.file.buffer.toString('base64');

  const prompt = `Analyze this Polish tax declaration document (e.g., PIT-11, PIT-37, PIT-36) and extract key financial/taxpayer information.
Return a clean, valid JSON object with the following fields:
{
  "taxpayerName": "First and last name of the taxpayer (podatnik).",
  "documentType": "The type of document, e.g. 'PIT-11', 'PIT-37', 'PIT-36'.",
  "year": "The tax year, e.g., 2025 or 2026.",
  "grossRevenue": 123456.78 (total gross revenue / przychód from employment/activities as a decimal number),
  "operatingCosts": 1234.56 (total deductible operating costs / koszty uzyskania przychodów as a decimal number),
  "socialContributions": 12345.67 (total social contributions / składki na ubezpieczenia społeczne deducted as a decimal number),
  "taxPaid": 12345.00 (total income tax advance paid / zaliczka pobrana as a decimal number)
}

Do not wrap the JSON output in markdown code blocks like \`\`\`json. Return ONLY the raw JSON string. If a field is not present or cannot be parsed, return null for it. Try your best to locate and sum these fields across all tables in the document.`;

  try {
    const parsedPit = await callAiJson({
      prompt,
      geminiApiKey: apiKey,
      inlineData: { mimeType, data: base64Data }
    });
    res.json(parsedPit);
  } catch (error) {
    console.error('AI PIT OCR Error:', error);
    res.status(500).json({ error: 'Failed to parse PIT document: ' + error.message });
  }
});

// 5c. AI Service Wording Optimizer
app.post('/api/optimize-wording', async (req, res) => {
  const apiKey = resolveUserSecret(req, req.headers['x-gemini-api-key'], 'geminiApiKey', process.env.GEMINI_API_KEY);

  const { serviceName, taxScheme, ryczaltRate, pkd, pkdCodes, companyName } = req.body;

  if (!serviceName) {
    return res.status(400).json({ error: 'Service name/description is required.' });
  }

  let taxSchemeDescription = `Tax regime: ${taxScheme === 'flat' ? 'Podatek Liniowy (Flat Tax 19%)' : (taxScheme === 'scale' ? 'Skala Podatkowa (General Scale 12% / 32%)' : `Ryczałt at ${(Number(ryczaltRate) * 100).toFixed(1)}%`)}.`;

  let formattedPkdList = '';
  if (Array.isArray(pkdCodes) && pkdCodes.length > 0) {
    formattedPkdList = pkdCodes.map(p => `- ${p.code}: ${p.description || ''}${p.isMain ? ' [MAIN ACTIVITY]' : ''}`).join('\n');
  } else if (pkd) {
    formattedPkdList = `- ${pkd} [MAIN ACTIVITY]`;
  } else {
    formattedPkdList = 'None registered';
  }

  const prompt = `You are a certified Polish Tax Advisor (Doradca Podatkowy) assisting a sole proprietor (JDG) named "${companyName || 'N/A'}".
${taxSchemeDescription}

Registered CEIDG Business Activity PKD codes for this user:
${formattedPkdList}

Your task is to analyze the following draft invoice service description:
"${serviceName}"

1. Counter-check against the user's registered PKD codes above:
   - Identify which registered PKD code(s) this service belongs to.
   - If the service does NOT match ANY of the user's registered PKD codes, report a clear warning that the service is outside the user's registered scope of business activity.
   ${taxScheme === 'ryczalt'
     ? `- For Ryczałt:
        * If Video Production / Post-production (PKD 59.11.Z, 59.12.Z): statutory rate is 8.5%, GTU exempt (no GTU required).
        * If Software development / programming (PKD 62.10.B): statutory rate is 12%, GTU_12 required.
        * If IT consulting / systems administration (PKD 62.20.B): statutory rate is 8.5%, GTU_12 required.
        * If Graphic design (PKD 74.12.Z) or advertising (PKD 73.11.Z): statutory rate is 8.5%, GTU_12 required for advisory/marketing.
        * If user is on ${(Number(ryczaltRate) * 100).toFixed(1)}% Ryczałt, verify whether this service is compatible with their selected rate.`
     : `- For ${taxScheme === 'scale' ? 'Skala Podatkowa' : 'Podatek Liniowy'}: check compatibility with registered PKD activities.`
   }

2. Review and refine the service description while strictly preserving the original language(s) and fidelity of the user's text:
   - LANGUAGE PRESERVATION (CRITICAL):
     * If the user wrote in Polish only, respond with optimizedName in Polish ONLY (do NOT add an English translation).
     * If the user wrote in English only, respond with optimizedName in English ONLY (do NOT add a Polish translation).
     * If the user wrote in BOTH English and Polish (e.g. "ENG / PL" or "PL / ENG"), preserve BOTH languages in the same bilingual format and order.
   - FIDELITY & MINIMAL EDITS:
     * If the user's wording is already clear, professional, and compliant with the matched PKD code and tax regime, return changeType "none" and the exact original text in optimizedName.
     * If the user's wording is compliant with the matched PKD code and tax regime and ONLY has minor spelling typos or simple grammar mistakes (e.g. 'Tworzenia' -> 'Tworzenie'), fix only those typos/grammar in optimizedName and set changeType to "typo".
     * Only set changeType to "rewrite" if the service does NOT match registered PKD/tax rules (isCompatible: false) OR if the user's phrasing is vague/risky and needs a substantially different, PKD-compliant wording.
   - Keep optimizedName concise (under 150 characters total when single-language, or under 220 characters when bilingual ENG/PL) so it fits cleanly on invoice PDF tables.

3. Return a valid JSON object with the following fields:
{
  "optimizedName": "The refined service description preserving the user's exact language(s) and fidelity",
  "changeType": "none | typo | rewrite",
  "matchedPkd": "Code and brief name (e.g. '59.11.Z - Video production' or 'None')",
  "applicableRyczaltRate": "e.g. 8.5% or 12% or N/A",
  "gtuRequirement": "e.g. 'Exempt (No GTU)' or 'GTU_12'",
  "feedback": "Short explanation (1-2 sentences in English) noting any typo/grammar fix, confirming compatibility with the matched PKD code and tax regime, or warning if risky",
  "isCompatible": true/false (whether the user's input matches their registered PKD activity codes and tax rules without audit risk)
}

Do not wrap the JSON output in markdown blocks. Return ONLY the raw JSON string.`;

  try {
    const parsedResult = await callAiJson({ prompt, geminiApiKey: apiKey });
    res.json(parsedResult);
  } catch (error) {
    console.error('AI Wording Optimization Error:', error);
    res.status(500).json({ error: 'Failed to optimize wording: ' + error.message });
  }
});

// 6. Host IP Endpoint (For Local Network Sharing)
app.get('/api/ip', (req, res) => {
  const interfaces = os.networkInterfaces();
  let localIp = 'localhost';
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        localIp = iface.address;
        break;
      }
    }
  }
  res.json({ ip: process.env.NODE_ENV === 'production' ? null : localIp });
});

// 7. Send Invoice Email Endpoint (strictly requires user's own atomic SMTP config; DNS-pinned against SSRF/rebinding)
app.post('/api/send-email', async (req, res) => {
  const { smtp, to, cc, bcc, subject, body, attachment } = req.body;

  if (!to || !subject || !body) {
    return res.status(400).json({ error: 'Recipient email, subject, and body are required.' });
  }

  const countRecipients = (val) =>
    !val ? 0 : (Array.isArray(val) ? val.length : String(val).split(',').map(s => s.trim()).filter(Boolean).length);
  if (countRecipients(to) + countRecipients(cc) + countRecipients(bcc) > 10) {
    return res.status(400).json({ error: 'Too many recipients (maximum 10 per invoice email).' });
  }

  const username = getReqUsername(req);
  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  let storedSettings = {};
  if (fs.existsSync(settingsPath)) {
    try { storedSettings = readEncryptedJsonFile(settingsPath, {}) || {}; } catch {}
  }

  const reqHost = smtp?.host !== undefined ? String(smtp.host).trim() : '';
  const storedHost = String(storedSettings.smtpHost || '').trim();
  const hostChanged = Boolean(reqHost && storedHost && reqHost.toLowerCase() !== storedHost.toLowerCase());
  const rawPass = smtp?.pass !== undefined ? String(smtp.pass) : (hostChanged ? '' : String(storedSettings.smtpPass || ''));
  const resolvedPass = rawPass === MASKED_SECRET
    ? (hostChanged ? '' : String(storedSettings.smtpPass || ''))
    : rawPass;

  let from;
  let transporter;
  try {
    const pinned = await resolvePinnedSmtpConfig({
      userSmtp: {
        host: smtp?.host ?? storedSettings.smtpHost,
        port: smtp?.port ?? storedSettings.smtpPort,
        secure: smtp?.secure !== undefined ? smtp.secure : storedSettings.smtpSecure,
        user: smtp?.user ?? storedSettings.smtpUser,
        pass: resolvedPass,
        from: smtp?.from ?? storedSettings.smtpFrom
      },
      allowEnvFallback: false
    });
    from = pinned.from;
    transporter = nodemailer.createTransport(pinned.transportOptions);
  } catch (smtpErr) {
    return res.status(smtpErr.status || 400).json({ error: smtpErr.message });
  }

  // Prepare attachments if present
  const attachments = [];
  if (attachment && attachment.filename && attachment.content) {
    attachments.push({
      filename: attachment.filename,
      content: Buffer.from(attachment.content, 'base64'),
      contentType: attachment.contentType || 'application/pdf'
    });
  }

  try {
    const mailOptions = {
      from,
      to,
      subject,
      text: body,
      attachments
    };

    // Add CC if configured
    if (cc) {
      mailOptions.cc = cc;
    }

    // Add BCC if configured
    const bccList = [];
    if (bcc) bccList.push(bcc);
    if (smtp?.bcc) bccList.push(smtp.bcc);

    // Flatten, split, and clean BCC emails
    const cleanBcc = [...new Set(
      bccList
        .flatMap(item => (typeof item === 'string' ? item.split(',') : []))
        .map(email => email.trim())
        .filter(Boolean)
    )];

    if (cleanBcc.length > 0) {
      mailOptions.bcc = cleanBcc.join(',');
    }

    const info = await transporter.sendMail(mailOptions);
    console.log('Email sent successfully:', info.messageId);
    res.json({ success: true, messageId: info.messageId });
  } catch (error) {
    console.error('Email Send Error:', error);
    res.status(500).json({ error: 'Failed to send email: ' + error.message });
  }
});

// 7a. Save Invoice Endpoint (Saves PDF file and persistent metadata)
function checkBusinessSuspendedForInvoice(userSettings, invoice) {
  if (!userSettings || !invoice) return { blocked: false };
  if (invoice.isFixedAssetSale) return { blocked: false };

  const targetDate = String(invoice.saleDate || invoice.issueDate || '').trim().slice(0, 10);
  const periods = [];
  if (Array.isArray(userSettings.suspensionPeriods)) {
    for (const p of userSettings.suspensionPeriods) {
      if (p?.start) periods.push({ start: String(p.start).slice(0, 10), end: p.end ? String(p.end).slice(0, 10) : '' });
    }
  }
  if (userSettings.suspensionDate) {
    const start = String(userSettings.suspensionDate).slice(0, 10);
    let end = userSettings.resumptionDate ? String(userSettings.resumptionDate).slice(0, 10) : '';
    if (end && end > start) {
      const ms = Date.parse(`${end}T00:00:00Z`);
      if (Number.isFinite(ms)) end = new Date(ms - 86400000).toISOString().slice(0, 10);
    }
    periods.push({ start, end });
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    for (const p of periods) {
      if (targetDate >= p.start && (!p.end || targetDate <= p.end)) {
        return {
          blocked: true,
          reason: `Business is suspended in CEIDG on ${targetDate} (${p.start} – ${p.end || 'ongoing'}). Regular B2B/B2C sales invoices are prohibited during suspension (Art. 25 Prawo przedsiębiorców). Only pre-suspension sale dates or fixed-asset sales are allowed.`
        };
      }
    }
  }

  const statusLower = String(userSettings.ceidgStatus || '').toLowerCase();
  if (statusLower.includes('zawiesz') && !userSettings.resumptionDate && periods.length === 0) {
    return {
      blocked: true,
      reason: 'Business status in CEIDG is Suspended (Zawieszony). Regular B2B/B2C sales invoices are prohibited during suspension (Art. 25 Prawo przedsiębiorców).'
    };
  }
  return { blocked: false };
}

app.post('/api/save-invoice', (req, res) => {
  const { invoice, pdfBase64 } = req.body;
  if (!invoice || !invoice.invoiceNumber) {
    return res.status(400).json({ error: 'Invoice metadata is required.' });
  }
  if (Array.isArray(invoice.items) && invoice.items.length > 0) {
    const isCorr = Boolean(invoice.isCorrection || String(invoice.invoiceType || '').toUpperCase().startsWith('KOR'));
    for (let i = 0; i < invoice.items.length; i++) {
      const it = invoice.items[i] || {};
      const qty = Number(it.qty);
      const netPrice = Number(it.netPrice ?? it.unitPrice ?? 0);
      const discount = Number(it.discount ?? 0);
      if (!Number.isFinite(qty) || (!isCorr && qty <= 0)) {
        return res.status(400).json({ error: `Invalid quantity on line item #${i + 1}. Numbers only.` });
      }
      if (!Number.isFinite(netPrice) || (!isCorr && netPrice < 0)) {
        return res.status(400).json({ error: `Invalid unit price on line item #${i + 1}. Numbers only.` });
      }
      if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
        return res.status(400).json({ error: `Invalid discount on line item #${i + 1} (must be 0–100%).` });
      }
    }
  }
  if (invoice.summary && typeof invoice.summary === 'object') {
    for (const k of ['net', 'vat', 'gross']) {
      if (invoice.summary[k] !== undefined && !Number.isFinite(Number(invoice.summary[k]))) {
        return res.status(400).json({ error: `Invalid invoice summary ${k} amount.` });
      }
    }
  }

  const invoicesPath = getUserInvoicesPath(req);
  const salesDir = path.join(invoicesPath, 'sales', 'buyer_invoices');
  fs.mkdirSync(salesDir, { recursive: true });

  const username = getReqUsername(req);
  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  let userSettings = {};
  if (fs.existsSync(settingsPath)) {
    try {
      userSettings = readEncryptedJsonFile(settingsPath, {}) || {};
    } catch {}
  }
  const suspCheck = checkBusinessSuspendedForInvoice(userSettings, invoice);
  if (suspCheck.blocked) {
    return res.status(403).json({ error: suspCheck.reason, code: 'BUSINESS_SUSPENDED' });
  }
  if (invoice.filename !== undefined && invoice.filename !== null && String(invoice.filename) !== '') {
    const rawSupplied = String(invoice.filename);
    if (rawSupplied !== path.basename(rawSupplied) || rawSupplied.includes('..') || /[\\/]/.test(rawSupplied)) {
      return res.status(400).json({ error: 'Invalid invoice filename.' });
    }
  }
  const websiteSuffix = userSettings?.website
    ? `_${String(userSettings.website).replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60)}`
    : '';
  const rawFilename = invoice.filename || `${String(invoice.invoiceNumber || 'inv').replace(/[^a-zA-Z0-9._-]/g, '_')}${websiteSuffix}.pdf`;
  const filename = path.basename(rawFilename).replace(/[^\w.\-]/g, '_');
  if (!filename || filename === '.' || filename === '..') {
    return res.status(400).json({ error: 'Invalid invoice filename.' });
  }
  const filePath = resolveSafePath(salesDir, filename);

  // 1. Save PDF file if provided
  if (pdfBase64) {
    try {
      fs.writeFileSync(filePath, Buffer.from(pdfBase64, 'base64'));
      console.log(`Saved PDF invoice to ${filePath}`);
    } catch (err) {
      console.error('Failed to save PDF:', err);
      return res.status(500).json({ error: 'Failed to write PDF file: ' + err.message });
    }
  }

  // 2. Save metadata to created_invoices.json (fail-closed on corrupt file: P0-06)
  const createdInvoicesPath = getUserCreatedInvoicesPath(req);
  try {
    patchEncryptedJsonFile(createdInvoicesPath, [], (currentList) => {
      const createdInvoices = Array.isArray(currentList) ? [...currentList] : [];
      const existingIdx = createdInvoices.findIndex(inv => inv.invoiceNumber === invoice.invoiceNumber);
      if (existingIdx !== -1) {
        createdInvoices[existingIdx] = { ...createdInvoices[existingIdx], ...invoice, filename, updatedAt: new Date().toISOString() };
      } else {
        createdInvoices.push({ ...invoice, filename, createdAt: new Date().toISOString() });
      }
      return createdInvoices;
    });
  } catch (err) {
    console.error('Failed to persist invoice metadata:', err.message);
    return res.status(500).json({ error: 'Failed to save invoice metadata.' });
  }

  res.json({ success: true, filename });
});

// Delete Draft Sales Invoice Endpoint (P1-20: server-authoritative delete; blocks deleting live KSeF-issued invoices)
app.delete('/api/invoices/:invoiceNumber', (req, res) => {
  const targetNum = decodeURIComponent(String(req.params.invoiceNumber || '')).trim();
  if (!targetNum) {
    return res.status(400).json({ error: 'Invoice number is required.' });
  }
  const createdInvoicesPath = getUserCreatedInvoicesPath(req);
  try {
    let blockedIssued = false;
    let targetFilename = '';
    patchEncryptedJsonFile(createdInvoicesPath, [], (currentList) => {
      const list = Array.isArray(currentList) ? currentList : [];
      const found = list.find(inv => inv.invoiceNumber === targetNum);
      if (found) {
        const ksefNo = String(found.ksefNumber || '').trim();
        if (found.ksefStatus === 'sent' && /^\d{10}-\d{8}-[0-9A-F]{12}-[0-9A-F]{2}$/i.test(ksefNo)) {
          blockedIssued = true;
          return list;
        }
        targetFilename = found.filename || '';
      }
      return list.filter(inv => inv.invoiceNumber !== targetNum);
    });
    if (blockedIssued) {
      return res.status(409).json({ error: 'Legally issued KSeF invoices cannot be deleted; issue a correction invoice (KOR) instead.' });
    }
    if (targetFilename) {
      try {
        const salesDir = path.join(getUserInvoicesPath(req), 'sales', 'buyer_invoices');
        const pdfPath = resolveSafePath(salesDir, path.basename(targetFilename));
        if (fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath);
      } catch {}
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete invoice: ' + err.message });
  }
});

const ALLOWED_EXPENSE_CATEGORIES = new Set([
  'Other', 'Office', 'Software', 'Car', 'Utilities', 'Marketing', 'Equipment', 'Services', 'Accountant Payment'
]);

// 7a-2. Save/Update Expense Endpoint (Moves PDF to category subfolder)
app.post('/api/save-expense', (req, res) => {
  const { filename, category } = req.body;
  if (!filename || typeof filename !== 'string') {
    return res.status(400).json({ error: 'Expense filename is required.' });
  }
  if (filename !== path.basename(filename) || filename.includes('..') || /[\\/]/.test(filename)) {
    return res.status(400).json({ error: 'Invalid expense filename.' });
  }
  const safeFilename = path.basename(filename).replace(/[^\w.\-]/g, '_');

  const targetCategory = category || 'Other';
  if (typeof targetCategory !== 'string' || !ALLOWED_EXPENSE_CATEGORIES.has(targetCategory)) {
    return res.status(400).json({ error: 'Invalid expense category.' });
  }
  const invoicesDir = getUserInvoicesPath(req);
  
  const findFileRecursively = (dir, name) => {
    if (!fs.existsSync(dir)) return null;
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const filePath = path.join(dir, file);
      if (fs.statSync(filePath).isDirectory()) {
        const found = findFileRecursively(filePath, name);
        if (found) return found;
      } else if (file === name) {
        return filePath;
      }
    }
    return null;
  };

  try {
    const currentPath = findFileRecursively(invoicesDir, safeFilename);
    const targetDir = resolveSafePath(invoicesDir, targetCategory);
    const targetPath = resolveSafePath(targetDir, safeFilename);

    if (currentPath) {
      fs.mkdirSync(targetDir, { recursive: true });
      if (currentPath !== targetPath) {
        fs.copyFileSync(currentPath, targetPath);
        fs.unlinkSync(currentPath);
        console.log(`Moved expense file from ${currentPath} to ${targetPath}`);
      }
    } else {
      console.log(`File ${filename} not found under invoices directory.`);
    }

    res.json({ success: true, path: targetPath });
  } catch (err) {
    console.error('Error saving/moving expense:', err);
    res.status(500).json({ error: 'Failed to organize expense folder: ' + err.message });
  }
});

// 7a-3. Transmit to KSeF Endpoint (Live KSeF v2 FA(3) ONLY — never fabricates KSeF IDs: P0-04, P2-18)
app.post('/api/send-to-ksef', async (req, res) => {
  const { invoiceNumber, xml, live = true } = req.body;
  if (!invoiceNumber || !xml || !String(xml).trim()) {
    return res.status(400).json({ success: false, error: 'Invoice number and FA(3) XML payload are required.' });
  }

  const username = sanitizeUsername(req.user?.username || req.headers['x-user-username'] || req.query.username || 'default') || 'default';
  const settingsPath = path.join(__dirname, `settings_${username}.json`);
  let nip = '';
  let ksefEnv = 'prod';
  let loadedSettings = {};
  try {
    if (fs.existsSync(settingsPath)) {
      loadedSettings = readEncryptedJsonFile(settingsPath, {}) || {};
      if (loadedSettings?.nip) nip = String(loadedSettings.nip).replace(/\D/g, '');
      if (process.env.NODE_ENV !== 'production' && loadedSettings?.ksefEnv) {
        ksefEnv = loadedSettings.ksefEnv;
      }
    }
  } catch (readErr) {
    return res.status(500).json({ success: false, error: 'Failed to read encrypted user settings: ' + readErr.message });
  }

  let targetInv = req.body?.invoice || {
    saleDate: req.body?.saleDate || req.body?.issueDate || '',
    issueDate: req.body?.issueDate || '',
    isFixedAssetSale: Boolean(req.body?.isFixedAssetSale)
  };
  const createdPath = getUserCreatedInvoicesPath(req);
  if (!targetInv.saleDate && !targetInv.issueDate) {
    try {
      if (fs.existsSync(createdPath)) {
        const list = readEncryptedJsonFile(createdPath, []) || [];
        const found = list.find(i => i.invoiceNumber === invoiceNumber);
        if (found) targetInv = found;
      }
    } catch {}
  }

  const ksefSuspCheck = checkBusinessSuspendedForInvoice(loadedSettings, targetInv);
  if (ksefSuspCheck.blocked) {
    return res.status(403).json({ success: false, error: ksefSuspCheck.reason, code: 'BUSINESS_SUSPENDED' });
  }

  const cleanNip = nip.replace(/\D/g, '');
  const xmlPayload = String(xml);

  // The XML is built in the browser: make sure it is the invoice being sent and is issued by this taxpayer
  const xmlP2 = unescapeXml((xmlPayload.match(/<P_2>([^<]*)<\/P_2>/) || [])[1] || '');
  const xmlSellerNip = ((xmlPayload.match(/<Podmiot1>[\s\S]*?<NIP>(\d{10})<\/NIP>/) || [])[1]) || '';
  if (xmlP2 !== String(invoiceNumber) || (cleanNip && xmlSellerNip !== cleanNip)) {
    return res.status(400).json({
      success: false,
      code: 'KSEF_XML_MISMATCH',
      error: 'FA(3) XML nie odpowiada wysyłanej fakturze (numer P_2 lub NIP sprzedawcy). Wysyłka wstrzymana.'
    });
  }

  const activeToken = loadedSettings?.ksefToken && !String(loadedSettings.ksefToken).startsWith('ksef_session_')
    ? loadedSettings.ksefToken
    : '';
  const activeRefreshToken = loadedSettings?.ksefRefreshToken || '';

  if (live === false || !cleanNip || (!activeToken && !activeRefreshToken)) {
    return res.status(400).json({
      success: false,
      code: 'KSEF_CREDENTIALS_MISSING',
      error: 'Brak aktywnej autoryzacji KSeF (Profil Zaufany lub token KSeF) albo NIP sprzedawcy. Faktura pozostaje szkicem.'
    });
  }

  // Extract official P_1 issue date from FA(3) XML for KOD I QR URL (P2-18)
  const p1Match = xmlPayload.match(/<P_1>(\d{4})-(\d{2})-(\d{2})<\/P_1>/);
  const invIssueParts = String(targetInv?.issueDate || '').split('-');
  const formattedP1Date = p1Match
    ? `${p1Match[3]}-${p1Match[2]}-${p1Match[1]}`
    : (invIssueParts.length === 3 && invIssueParts[0].length === 4
      ? `${invIssueParts[2]}-${invIssueParts[1]}-${invIssueParts[0]}`
      : '');
  const qrHost = ksefEnv === 'test' ? 'https://qr-test.ksef.mf.gov.pl' : 'https://qr.ksef.mf.gov.pl';

  try {
    const liveRes = await sendInvoiceToKsef({
      nip: cleanNip,
      token: activeToken,
      refreshToken: activeRefreshToken,
      xml: xmlPayload,
      env: ksefEnv
    });

    const ksefNumber = liveRes.ksefNumber;
    const invoiceHash = liveRes.invoiceHash;
    const ksefQrUrl = formattedP1Date ? `${qrHost}/invoice/${cleanNip}/${formattedP1Date}/${invoiceHash}` : '';

    try {
      const invoicesPath = getUserInvoicesPath(req);
      const ksefDir = path.join(invoicesPath, 'sales', 'ksef_xmls');
      fs.mkdirSync(ksefDir, { recursive: true });
      const safeInvStem = path.basename(String(invoiceNumber).replace(/[^a-zA-Z0-9._-]/g, '_')) || 'invoice';
      const xmlOutPath = resolveSafePath(ksefDir, `${safeInvStem}_ksef.xml`);
      fs.writeFileSync(xmlOutPath, xmlPayload, 'utf8');
    } catch (xmlSaveErr) {
      console.error('Failed to archive KSeF XML on backend:', xmlSaveErr.message);
    }

    try {
      patchEncryptedJsonFile(createdPath, [], (currentList) => {
        const list = Array.isArray(currentList) ? currentList : [];
        return list.map((item) => {
          if (item?.invoiceNumber !== invoiceNumber) return item;
          const history = Array.isArray(item.history) ? item.history : [];
          return {
            ...item,
            ksefStatus: 'sent',
            isSendKsef: true,
            ksefNumber,
            invoiceHash,
            ksefQrUrl,
            ksefSessionRef: liveRes.sessionRef || '',
            ksefError: null,
            history: [
              ...history,
              { action: `Transmitted to MF KSeF. ID: ${ksefNumber}`, date: new Date().toISOString() }
            ]
          };
        });
      });
    } catch (persistErr) {
      console.error('Failed to persist KSeF status to created_invoices vault:', persistErr.message);
    }

    return res.json({ success: true, mode: 'live_ksef', liveError: null, ksefNumber, invoiceHash, ksefQrUrl, ksefSessionRef: liveRes.sessionRef || '' });
  } catch (err) {
    // Submitted but no KSeF number yet (or transport outcome unknown): keep the exact sent XML and the
    // session reference; the next KSeF sync confirms it. Never mark as failed (a re-send would duplicate it).
    if (err.code === 'KSEF_PENDING') {
      try {
        const ksefDir = path.join(getUserInvoicesPath(req), 'sales', 'ksef_xmls');
        fs.mkdirSync(ksefDir, { recursive: true });
        const safeInvStem = path.basename(String(invoiceNumber).replace(/[^a-zA-Z0-9._-]/g, '_')) || 'invoice';
        fs.writeFileSync(resolveSafePath(ksefDir, `${safeInvStem}_ksef.xml`), xmlPayload, 'utf8');
        patchEncryptedJsonFile(createdPath, [], (currentList) => (Array.isArray(currentList) ? currentList : []).map((item) => (
          item?.invoiceNumber === invoiceNumber
            ? { ...item, ksefStatus: 'pending_confirmation', isSendKsef: true, ksefSessionRef: err.sessionRef, invoiceHash: err.invoiceHash, ksefP1Date: formattedP1Date || '', ksefError: null }
            : item
        )));
      } catch (pendErr) {
        console.error('Failed to persist pending KSeF confirmation:', pendErr.message);
      }
      return res.status(202).json({
        success: false,
        pending: true,
        mode: 'pending_confirmation',
        sessionRef: err.sessionRef,
        message: 'Faktura przesłana do KSeF — oczekuje na nadanie numeru KSeF. Status zostanie potwierdzony automatycznie przy następnej synchronizacji.'
      });
    }
    try {
      if (fs.existsSync(createdPath)) {
        patchEncryptedJsonFile(createdPath, [], (currentList) => {
          const list = Array.isArray(currentList) ? currentList : [];
          return list.map((item) => (
            item?.invoiceNumber === invoiceNumber
              ? { ...item, ksefStatus: 'failed', ksefError: err.message }
              : item
          ));
        });
      }
    } catch {}

    return res.status(502).json({
      success: false,
      mode: 'failed',
      liveError: err.message,
      error: `Wysyłka do KSeF nie powiodła się: ${err.message}`
    });
  }
});

// 7a-3b. Verify an invoice against KSeF: download it from MF by KSeF number and compare with the local record.
app.get('/api/ksef/verify/:ksefNumber', async (req, res) => {
  const ksefNumber = canonicalKsefRef(String(req.params.ksefNumber || ''));
  if (!/^\d{10}-\d{8}-[0-9A-F]{12}-[0-9A-F]{2}$/i.test(ksefNumber)) {
    return res.status(400).json({ error: 'Invalid KSeF number format.' });
  }
  const username = getReqUsername(req);
  let settings;
  try {
    settings = readEncryptedJsonFile(resolveSafePath(__dirname, `settings_${username}.json`), {}) || {};
  } catch (e) {
    return res.status(500).json({ error: 'Failed to read settings.' });
  }
  const nip = String(settings.nip || '').replace(/\D/g, '');
  const token = settings.ksefToken && !String(settings.ksefToken).startsWith('ksef_session_') ? settings.ksefToken : '';
  if (!nip || (!token && !settings.ksefRefreshToken)) {
    return res.status(400).json({ error: 'Brak aktywnej autoryzacji KSeF.' });
  }

  // Local record: issued invoice (created_invoices) or synced document (parsed_data)
  const key = ksefRefKey(ksefNumber);
  let local = null;
  try {
    const created = readEncryptedJsonFile(getUserCreatedInvoicesPath(req), []) || [];
    local = created.find(i => i?.ksefNumber && ksefRefKey(i.ksefNumber) === key) || null;
    if (!local) {
      const docs = readEncryptedJsonFile(getUserParsedDataPath(req), []) || [];
      local = docs.find(d => [d?.ksef_ref, d?.ksefNumber].filter(Boolean).some(r => ksefRefKey(r) === key)) || null;
    }
  } catch {}

  try {
    const env = process.env.NODE_ENV === 'production' ? 'prod' : (settings.ksefEnv || 'prod');
    const remoteXml = String(await downloadKsefInvoiceForVerification({ nip, token, refreshToken: settings.ksefRefreshToken, ksefNumber, env }) || '');
    const remoteHash = crypto.createHash('sha256').update(Buffer.from(remoteXml, 'utf8')).digest('base64url');
    const pick = (re) => unescapeXml((remoteXml.match(re) || [])[1] || '');
    const remote = {
      invoiceNumber: pick(/<P_2>([^<]*)<\/P_2>/),
      issueDate: pick(/<P_1>([^<]*)<\/P_1>/),
      gross: Number(pick(/<P_15>([^<]*)<\/P_15>/)) || 0,
      currency: pick(/<KodWaluty>([^<]*)<\/KodWaluty>/),
      sellerNip: pick(/<Podmiot1>[\s\S]*?<NIP>(\d{10})<\/NIP>/),
      buyerNip: pick(/<Podmiot2>[\s\S]*?<NIP>(\d{10})<\/NIP>/)
    };
    const storedHash = local?.invoiceHash || String(local?.ksefQrUrl || '').split('/').pop() || '';
    const localGross = Number(local?.summary?.gross ?? local?.gross_val ?? local?.grossAmount ?? NaN);
    const localNumber = String(local?.invoiceNumber || local?.invoice_num || '');
    const checks = {
      foundInKsef: Boolean(remoteXml),
      hashMatches: storedHash ? storedHash === remoteHash : null,
      invoiceNumberMatches: localNumber ? localNumber === remote.invoiceNumber : null,
      grossMatches: Number.isFinite(localGross) ? Math.abs(Math.abs(localGross) - Math.abs(remote.gross)) < 0.01 : null
    };
    const qrHost = env === 'test' ? 'https://qr-test.ksef.mf.gov.pl' : 'https://qr.ksef.mf.gov.pl';
    const [y, m, d] = remote.issueDate.split('-');
    res.json({
      ksefNumber,
      verified: checks.foundInKsef && checks.hashMatches !== false && checks.invoiceNumberMatches !== false && checks.grossMatches !== false,
      checks,
      remote,
      local: local ? { invoiceNumber: localNumber, gross: Number.isFinite(localGross) ? localGross : null, hasStoredHash: Boolean(storedHash) } : null,
      officialQrUrl: remote.sellerNip && d ? `${qrHost}/invoice/${remote.sellerNip}/${d}-${m}-${y}/${remoteHash}` : ''
    });
  } catch (err) {
    res.status(502).json({ error: `Nie udało się pobrać faktury z KSeF: ${err.message}` });
  }
});

// 7a-3d. Official KSeF UPO for an invoice sent from this app (needs the stored online-session reference)
app.get('/api/ksef/upo/:invoiceNumber', async (req, res) => {
  const invoiceNumber = String(req.params.invoiceNumber || '');
  let settings;
  let inv;
  try {
    settings = readEncryptedJsonFile(resolveSafePath(__dirname, `settings_${getReqUsername(req)}.json`), {}) || {};
    inv = (readEncryptedJsonFile(getUserCreatedInvoicesPath(req), []) || []).find(i => i?.invoiceNumber === invoiceNumber);
  } catch {
    return res.status(500).json({ error: 'Failed to read invoice data.' });
  }
  if (!inv?.ksefNumber || !inv?.ksefSessionRef) {
    return res.status(404).json({ error: 'UPO dostępne tylko dla faktur wysłanych z tej aplikacji (brak numeru sesji KSeF).' });
  }
  const nip = String(settings.nip || '').replace(/\D/g, '');
  const token = settings.ksefToken && !String(settings.ksefToken).startsWith('ksef_session_') ? settings.ksefToken : '';
  try {
    const env = process.env.NODE_ENV === 'production' ? 'prod' : (settings.ksefEnv || 'prod');
    const upoXml = String(await downloadKsefInvoiceUpo({ nip, token, refreshToken: settings.ksefRefreshToken, sessionRef: inv.ksefSessionRef, ksefNumber: inv.ksefNumber, env }) || '');
    if (!upoXml.trim()) throw new Error('empty UPO');
    const stem = invoiceNumber.replace(/[^a-zA-Z0-9._-]/g, '_') || 'invoice';
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="UPO_${stem}.xml"`);
    res.send(upoXml);
  } catch (err) {
    res.status(502).json({ error: `Nie udało się pobrać UPO z KSeF: ${err.message}` });
  }
});

// 7a-3c. Exact FA(3) XML file that was transmitted to KSeF (regenerating would change DataWytworzeniaFa → hash mismatch)
app.get('/api/ksef/sent-xml/:invoiceNumber', (req, res) => {
  try {
    const safeInvStem = path.basename(String(req.params.invoiceNumber || '').replace(/[^a-zA-Z0-9._-]/g, '_')) || 'invoice';
    const ksefDir = path.join(getUserInvoicesPath(req), 'sales', 'ksef_xmls');
    const filePath = resolveSafePath(ksefDir, `${safeInvStem}_ksef.xml`);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Sent KSeF XML not archived for this invoice.' });
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.download(filePath, `${safeInvStem}_ksef.xml`);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 7a-4. UPO Receipt Vault (Store & Retrieve Official MF / PUE ZUS UPO Receipts per Period)
app.get('/api/filings/upo', (req, res) => {
  try {
    const upoDir = path.join(getUserInvoicesPath(req), 'filings_upo');
    const indexPath = path.join(upoDir, 'upo_index.json');
    if (!fs.existsSync(indexPath)) return res.json({ items: [] });
    const items = readEncryptedJsonFile(indexPath, []) || [];
    res.json({ items: Array.isArray(items) ? items : [] });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load UPO vault: ' + err.message });
  }
});

app.post('/api/filings/upo', (req, res) => {
  try {
    const { period, type = 'JPK_V7M', upoRef = '', filename, contentBase64 } = req.body || {};
    if (!period || !filename || !contentBase64) {
      return res.status(400).json({ error: 'period, filename, and contentBase64 are required.' });
    }
    const safeName = `${String(period).replace(/[^0-9A-Za-z_-]/g, '_')}_${String(type).replace(/[^0-9A-Za-z_-]/g, '_')}_${path.basename(filename).replace(/[^0-9A-Za-z._-]/g, '_')}`;
    const upoDir = path.join(getUserInvoicesPath(req), 'filings_upo');
    fs.mkdirSync(upoDir, { recursive: true });
    const targetPath = resolveSafePath(upoDir, safeName);
    const cleanB64 = String(contentBase64).replace(/^data:[^;]+;base64,/, '');
    fs.writeFileSync(targetPath, Buffer.from(cleanB64, 'base64'));

    const indexPath = path.join(upoDir, 'upo_index.json');
    const entry = {
      id: `${period}_${type}`,
      period,
      type,
      upoRef,
      filename: safeName,
      originalName: path.basename(filename),
      uploadedAt: new Date().toISOString()
    };
    const items = patchEncryptedJsonFile(indexPath, [], (existing) => [
      entry,
      ...(Array.isArray(existing) ? existing : []).filter(i => i.id !== entry.id)
    ]);
    res.json({ success: true, entry, items });
  } catch (err) {
    res.status(500).json({ error: 'Failed to store UPO receipt: ' + err.message });
  }
});

app.get('/api/filings/upo/:filename', (req, res) => {
  try {
    const upoDir = path.join(getUserInvoicesPath(req), 'filings_upo');
    const targetPath = resolveSafePath(upoDir, path.basename(req.params.filename || ''));
    if (!fs.existsSync(targetPath)) return res.status(404).json({ error: 'UPO file not found.' });
    res.download(targetPath);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

function syncCeidgProxyFields(target, pkdInfo) {
  let changed = false;

  // 1. Sync JDG owner identity & public business contact fields from official CEIDG (used in JPK_V7M OsobaFizyczna & ZUS DRA)
  if (pkdInfo.firstName && !target.firstName) {
    target.firstName = pkdInfo.firstName;
    changed = true;
  }
  if (pkdInfo.lastName && !target.lastName) {
    target.lastName = pkdInfo.lastName;
    changed = true;
  }
  if (!target.contactPerson && (pkdInfo.firstName || pkdInfo.lastName)) {
    const fullContact = [pkdInfo.firstName || target.firstName, pkdInfo.lastName || target.lastName].filter(Boolean).join(' ').trim();
    if (fullContact) {
      target.contactPerson = fullContact;
      changed = true;
    }
  }
  if (pkdInfo.email && !target.companyEmail) {
    target.companyEmail = pkdInfo.email;
    changed = true;
  }
  if (pkdInfo.phone && !target.phoneNumber) {
    target.phoneNumber = pkdInfo.phone;
    changed = true;
  }
  if (pkdInfo.website && !target.website) {
    target.website = pkdInfo.website;
    changed = true;
  }

  // 2. Sync Pełnomocnik / Accountant details from CEIDG (updates atomically on proxy change; clears on revocation)
  const strFields = [
    'accountantName', 'accountantNip', 'accountantCitizenship',
    'accountantEmail', 'accountantWebsite', 'accountantPhone',
    'accountantAddress', 'accountantGrantedAt', 'accountantGeneralScope'
  ];

  if (pkdInfo.accountantName) {
    const proxySwitched = Boolean(
      target.accountantName &&
      target.accountantName.toLowerCase() !== pkdInfo.accountantName.toLowerCase()
    );
    for (const key of strFields) {
      const nextVal = pkdInfo[key] || '';
      if (proxySwitched) {
        if (nextVal !== (target[key] || '')) {
          target[key] = nextVal;
          changed = true;
        }
      } else if (nextVal && nextVal !== target[key]) {
        target[key] = nextVal;
        changed = true;
      }
    }
    if (target.accountantContact !== target.accountantName) {
      target.accountantContact = target.accountantName;
      changed = true;
    }
    if (target.accountantSource !== 'ceidg') {
      target.accountantSource = 'ceidg';
      changed = true;
    }
    const nextScope = Array.isArray(pkdInfo.accountantScope) ? pkdInfo.accountantScope : [];
    if (proxySwitched || nextScope.length > 0) {
      const prevJson = JSON.stringify(target.accountantScope || []);
      const nextJson = JSON.stringify(nextScope);
      if (prevJson !== nextJson) {
        target.accountantScope = nextScope;
        changed = true;
      }
    }
  } else if (pkdInfo.ceidgProxiesAuthoritative && target.accountantSource === 'ceidg') {
    // Proxy was revoked in CEIDG: clear previously CEIDG-synced accountant fields
    for (const key of strFields) {
      if (target[key]) {
        target[key] = '';
        changed = true;
      }
    }
    if (target.accountantContact) {
      target.accountantContact = '';
      changed = true;
    }
    if (Array.isArray(target.accountantScope) && target.accountantScope.length > 0) {
      target.accountantScope = [];
      changed = true;
    }
    target.accountantSource = '';
    changed = true;
  }

  return changed;
}

// GET /api/settings
app.get('/api/settings', async (req, res) => {
  const username = getReqUsername(req);
  triggerUserBackgroundSync(username);
  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  let settings = {};
  if (fs.existsSync(settingsPath)) {
    try {
      settings = readEncryptedJsonFile(settingsPath, {}) || {};
    } catch (err) {
      return res.status(500).json({ error: 'Failed to read settings' });
    }
  }

  // Sync accountCreatedAt from users.json & normalize any raw-string Biała Lista bankAccounts
  let preSaveNeeded = false;
  if (username && username !== 'default' && !settings.accountCreatedAt) {
    try {
      const users = loadUsers();
      const userRec = users?.[username];
      const userSignupIso = userRec?.createdAt || userRec?.consentedAt || '';
      if (userSignupIso) {
        settings.accountCreatedAt = userSignupIso;
        preSaveNeeded = true;
      }
    } catch {}
  }
  if (Array.isArray(settings.bankAccounts) && settings.bankAccounts.length > 0) {
    const needsBankNormalization = settings.bankAccounts.some(
      acc => typeof acc === 'string' || !acc?.iban || !acc?.bankName || acc.bankName === 'mBank / Bank komercyjny'
    );
    if (needsBankNormalization) {
      settings.bankAccounts = normalizeBankAccounts(settings.bankAccounts, settings.companyName);
      if (settings.bankAccounts[0]) {
        settings.bankAccount = settings.bankAccounts[0].iban;
        settings.bankName = settings.bankAccounts[0].bankName || settings.bankName || '';
        settings.swift = settings.bankAccounts[0].swift || settings.swift || '';
      }
      preSaveNeeded = true;
    }
  }
  if (preSaveNeeded && username !== 'default') {
    try { writeEncryptedJsonFile(settingsPath, settings); } catch {}
  }

  // Automatically fetch & enrich user data from official registers (Biała Lista MF) if NIP is present
  const cleanNip = (settings.nip || '').replace(/[^0-9]/g, '');
  if (cleanNip.length === 10 && (!settings.companyName || !settings.street || !settings.openingDate || !settings.bankAccount || !settings.bankAccounts?.length)) {
    try {
      const today = getWarsawDateParts(new Date()).ymd;
      const wlRes = await wlSearchNip(cleanNip, today);
      if (wlRes.ok) {
        const wlData = await wlRes.json();
        const subject = wlData?.result?.subject;
        if (subject && subject.name) {
          let updated = false;
          if (!settings.companyName) { settings.companyName = subject.name; updated = true; }
          if (subject.registrationLegalDate && !settings.vatRegistrationDate) {
            settings.vatRegistrationDate = subject.registrationLegalDate;
            updated = true;
          }
          if (!settings.openingDate && subject.registrationLegalDate) {
            settings.openingDate = subject.registrationLegalDate;
            settings.openingDateSource = 'whitelist_vat';
            updated = true;
          }
          if (Array.isArray(subject.accountNumbers) && subject.accountNumbers.length > 0) {
            const normalizedWlBanks = normalizeBankAccounts(subject.accountNumbers, settings.companyName);
            if (normalizedWlBanks.length > 0 && (!settings.bankAccounts || settings.bankAccounts.length === 0)) {
              settings.bankAccounts = normalizedWlBanks;
              settings.bankAccount = normalizedWlBanks[0].iban;
              settings.bankName = normalizedWlBanks[0].bankName || settings.bankName || '';
              settings.swift = normalizedWlBanks[0].swift || settings.swift || '';
              updated = true;
            } else if (!settings.bankAccount && normalizedWlBanks[0]) {
              settings.bankAccount = normalizedWlBanks[0].iban;
              updated = true;
            }
          }
          const fullAddr = subject.workingAddress || subject.residenceAddress || '';
          if (fullAddr && (!settings.street || !settings.city)) {
            const parsedAddr = parseViesAddress(fullAddr);
            if (!settings.street && parsedAddr.street) { settings.street = parsedAddr.street; updated = true; }
            if (!settings.postalCode && parsedAddr.postalCode) { settings.postalCode = parsedAddr.postalCode; updated = true; }
            if (!settings.city && parsedAddr.city) { settings.city = parsedAddr.city; updated = true; }
          }
          if (updated && username !== 'default') {
            settings = patchEncryptedJsonFile(settingsPath, {}, (latest) => ({
              ...latest,
              companyName: latest.companyName || settings.companyName,
              vatRegistrationDate: latest.vatRegistrationDate || settings.vatRegistrationDate,
              openingDate: latest.openingDate || settings.openingDate,
              openingDateSource: latest.openingDate ? latest.openingDateSource : settings.openingDateSource,
              bankAccounts: (latest.bankAccounts && latest.bankAccounts.length > 0) ? latest.bankAccounts : settings.bankAccounts,
              bankAccount: latest.bankAccount || settings.bankAccount,
              bankName: latest.bankName || settings.bankName,
              swift: latest.swift || settings.swift,
              street: latest.street || settings.street,
              postalCode: latest.postalCode || settings.postalCode,
              city: latest.city || settings.city
            }));
            console.log(`[Auto-Fetch User Data] Enriched settings for ${maskId(username, 'user')} from Biała Lista MF.`);
          }
        }
      }
    } catch (enrichErr) {
      console.warn(`[Auto-Fetch User Data] Biała Lista enrichment skipped/timeout for ${maskNip(cleanNip)}:`, enrichErr.message);
    }
  }

  // Automatic daily live CEIDG status & full profile check (re-runs immediately if CEIDG_API_TOKEN becomes available in vault)
  const todayIso = new Date().toISOString().slice(0, 10);
  const ceidgReady = hasCeidgApiToken();
  const ceidgTokenFlag = ceidgReady ? 'ceidg_v3_owner_v2' : 'ceidg_v3_off';
  const needsCeidgProfileUpgrade = Boolean(
    ceidgReady && (
      !settings.mainPkd ||
      settings.openingDateSource !== 'ceidg' ||
      !settings.accountantName ||
      !settings.firstName ||
      !settings.lastName ||
      !settings.contactPerson ||
      !settings.phoneNumber
    )
  );
  if (
    cleanNip.length === 10 &&
    process.env.NODE_ENV !== 'test' &&
    !settings.isDemo &&
    (settings.lastCeidgLiveCheckDate !== todayIso || (needsCeidgProfileUpgrade && settings.lastCeidgTokenState !== ceidgTokenFlag))
  ) {
    try {
      const pkdInfo = await Promise.race([
        lookupPkdByNip(cleanNip, { companyName: settings.companyName, ownSettings: settings }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('CEIDG check timeout')), 5000))
      ]);
      if (pkdInfo) {
        let ceidgUpdated = false;
        if (pkdInfo.openingDate && isOfficialCeidgSource(pkdInfo) && (settings.openingDateSource !== 'ceidg' || settings.openingDate !== pkdInfo.openingDate)) {
          settings.openingDate = pkdInfo.openingDate;
          settings.openingDateSource = 'ceidg';
          ceidgUpdated = true;
        }
        if (pkdInfo.companyName && pkdInfo.companyName.length > (settings.companyName || '').length) {
          settings.companyName = pkdInfo.companyName;
          ceidgUpdated = true;
        }
        if (pkdInfo.shortName && !settings.shortName) {
          settings.shortName = pkdInfo.shortName;
          ceidgUpdated = true;
        }
        if (pkdInfo.regon && !settings.regon) {
          settings.regon = pkdInfo.regon;
          ceidgUpdated = true;
        }
        if (pkdInfo.eDeliveryAddress && !settings.eDeliveryAddress) {
          settings.eDeliveryAddress = pkdInfo.eDeliveryAddress;
          ceidgUpdated = true;
        }
        if (pkdInfo.citizenship && !settings.citizenship) {
          settings.citizenship = pkdInfo.citizenship;
          ceidgUpdated = true;
        }
        if (pkdInfo.voivodeship && !settings.voivodeship) { settings.voivodeship = pkdInfo.voivodeship; ceidgUpdated = true; }
        if (pkdInfo.county && !settings.county) { settings.county = pkdInfo.county; ceidgUpdated = true; }
        if (pkdInfo.commune && !settings.commune) { settings.commune = pkdInfo.commune; ceidgUpdated = true; }
        if (Array.isArray(pkdInfo.pkdCodes) && pkdInfo.pkdCodes.length > (settings.pkdCodes || []).length) {
          settings.pkdCodes = pkdInfo.pkdCodes;
          if (pkdInfo.mainPkd) {
            settings.mainPkd = pkdInfo.mainPkd;
            settings.pkd = pkdInfo.mainPkd;
          }
          ceidgUpdated = true;
        }
        if (pkdInfo.ceidgStatus && pkdInfo.ceidgStatus !== settings.ceidgStatus) {
          settings.ceidgStatus = pkdInfo.ceidgStatus;
          ceidgUpdated = true;
        }
        if (pkdInfo.suspensionDate && pkdInfo.suspensionDate !== settings.suspensionDate) {
          settings.suspensionDate = pkdInfo.suspensionDate;
          ceidgUpdated = true;
        }
        if (pkdInfo.resumptionDate !== undefined && pkdInfo.resumptionDate !== settings.resumptionDate) {
          settings.resumptionDate = pkdInfo.resumptionDate;
          ceidgUpdated = true;
        }
        if (Array.isArray(pkdInfo.suspensionPeriods) && pkdInfo.suspensionPeriods.length > 0) {
          const existing = Array.isArray(settings.suspensionPeriods) ? settings.suspensionPeriods : [];
          const merged = [...existing];
          for (const p of pkdInfo.suspensionPeriods) {
            if (p?.start && !merged.some(e => e.start === p.start && (e.end || '') === (p.end || ''))) {
              merged.push(p);
              ceidgUpdated = true;
            }
          }
          settings.suspensionPeriods = merged.sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
        }
        if (syncCeidgProxyFields(settings, pkdInfo)) {
          ceidgUpdated = true;
        }
        const needsCeidgStamp = settings.lastCeidgLiveCheckDate !== todayIso || settings.lastCeidgTokenState !== ceidgTokenFlag;
        settings.lastCeidgLiveCheckDate = todayIso;
        settings.lastCeidgTokenState = ceidgTokenFlag;
        if (username !== 'default' && (ceidgUpdated || needsCeidgStamp)) {
          settings = patchEncryptedJsonFile(settingsPath, {}, (latest) => {
            const next = { ...latest };
            if (pkdInfo.openingDate && isOfficialCeidgSource(pkdInfo)) {
              next.openingDate = pkdInfo.openingDate;
              next.openingDateSource = 'ceidg';
            }
            if (pkdInfo.companyName && pkdInfo.companyName.length > (next.companyName || '').length) next.companyName = pkdInfo.companyName;
            if (pkdInfo.shortName && !next.shortName) next.shortName = pkdInfo.shortName;
            if (pkdInfo.regon && !next.regon) next.regon = pkdInfo.regon;
            if (pkdInfo.eDeliveryAddress && !next.eDeliveryAddress) next.eDeliveryAddress = pkdInfo.eDeliveryAddress;
            if (pkdInfo.citizenship && !next.citizenship) next.citizenship = pkdInfo.citizenship;
            if (pkdInfo.voivodeship && !next.voivodeship) next.voivodeship = pkdInfo.voivodeship;
            if (pkdInfo.county && !next.county) next.county = pkdInfo.county;
            if (pkdInfo.commune && !next.commune) next.commune = pkdInfo.commune;
            if (Array.isArray(pkdInfo.pkdCodes) && pkdInfo.pkdCodes.length > (next.pkdCodes || []).length) {
              next.pkdCodes = pkdInfo.pkdCodes;
              if (pkdInfo.mainPkd) {
                next.mainPkd = pkdInfo.mainPkd;
                next.pkd = pkdInfo.mainPkd;
              }
            }
            if (pkdInfo.ceidgStatus) next.ceidgStatus = pkdInfo.ceidgStatus;
            if (pkdInfo.suspensionDate) next.suspensionDate = pkdInfo.suspensionDate;
            if (pkdInfo.resumptionDate !== undefined) next.resumptionDate = pkdInfo.resumptionDate;
            if (ceidgUpdated && Array.isArray(pkdInfo.suspensionPeriods) && pkdInfo.suspensionPeriods.length > 0) {
              next.suspensionPeriods = pkdInfo.suspensionPeriods;
            }
            syncCeidgProxyFields(next, pkdInfo);
            next.lastCeidgLiveCheckDate = todayIso;
            next.lastCeidgTokenState = ceidgTokenFlag;
            return next;
          });
        }
        if (username !== 'default') {
          try {
            evaluateCeidgAutoHandoff(__dirname, loadUsers(), { clientUsername: username, clientSettings: settings });
          } catch {}
        }
      }
    } catch (ceidgErr) {
      console.warn(`[Auto-Check CEIDG] Live status check skipped for ${maskNip(cleanNip)}:`, ceidgErr.message);
    }
  }

  // Ensure default JDG parameters are defined if missing so the system runs smoothly
  if (settings.taxScheme === undefined) settings.taxScheme = '';
  if (settings.ryczaltRate === undefined) settings.ryczaltRate = 0.085;
  if (settings.sicknessOptIn === undefined) settings.sicknessOptIn = false;
  if (settings.socialExempt === undefined) settings.socialExempt = false;
  if (!Array.isArray(settings.sickLeavePeriods)) settings.sickLeavePeriods = [];

  const safeSettings = { ...settings };
  for (const field of SECRET_SETTINGS_FIELDS) {
    if (safeSettings[field]) {
      safeSettings[field] = MASKED_SECRET;
    }
  }
  res.json(safeSettings);
});

const SERVER_OWNED_SETTINGS_KEYS = new Set([
  'ksefToken',
  'ksefRefreshToken',
  'ksefTokenRef',
  'ksefRefreshValidUntil',
  'ksefAuthRef',
  'ksefVerifiedNip',
  'ksefVerifiedMethod',
  'ksefVerifiedAt',
  'ksefConnected',
  'ksefSessionActive',
  'ksefAuthType',
  'ksefEnv',
  'ksefSignerName',
  'ksefSignerPesel',
  'ksefSignerEpuap',
  'ksefIdZaufanegoProfilu',
  'ksefSigningTime',
  'ksefValidUntil',
  'ksefCertificateType',
  'ksefPermissions',
  'ksefVaultGrant',
  'accountCreatedAt',
  'openingDateSource',
  'accountantSource',
  'sentAlerts',
  'lastCeidgLiveCheckDate',
  'lastCeidgTokenState',
  'lastCeidgSyncMonth',
  'lastCeidgSyncAt',
  'zusEzlaLastSyncAt',
  'zusEzlaLastSyncStatus',
  'zusEzlaLastSyncMessage',
  'zusEzlaLastSyncCount'
]);

// POST /api/settings
app.post('/api/settings', (req, res) => {
  const username = getReqUsername(req);
  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  try {
    const sanitizedBody = {};
    if (req.body && typeof req.body === 'object') {
      for (const [k, v] of Object.entries(req.body)) {
        if (SERVER_OWNED_SETTINGS_KEYS.has(k)) continue;
        if (v === MASKED_SECRET) continue;
        sanitizedBody[k] = v;
      }
    }

    if (sanitizedBody.smtpPort !== undefined && sanitizedBody.smtpPort !== '' && sanitizedBody.smtpPort !== null) {
      const portStr = String(sanitizedBody.smtpPort).trim();
      const portNum = Number(portStr);
      if (!/^\d+$/.test(portStr) || !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return res.status(400).json({ error: 'SMTP port must be a valid integer between 1 and 65535.' });
      }
      sanitizedBody.smtpPort = portStr;
    }
    if (sanitizedBody.priorYearIncome !== undefined && sanitizedBody.priorYearIncome !== '' && sanitizedBody.priorYearIncome !== null) {
      const incNum = Number(String(sanitizedBody.priorYearIncome).replace(',', '.').trim());
      if (!Number.isFinite(incNum) || incNum < 0) {
        return res.status(400).json({ error: 'Prior year income must be a valid non-negative number.' });
      }
    }
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (sanitizedBody.accountantEmail !== undefined && String(sanitizedBody.accountantEmail).trim() !== '' && !EMAIL_RE.test(String(sanitizedBody.accountantEmail).trim())) {
      return res.status(400).json({ error: 'Accountant email must be a valid email address.' });
    }
    if (sanitizedBody.autoSendAccountantPack === true) {
      const currentStored = fs.existsSync(settingsPath) ? (readEncryptedJsonFile(settingsPath, {}) || {}) : {};
      const effAcctEmail = String(sanitizedBody.accountantEmail !== undefined ? sanitizedBody.accountantEmail : (currentStored.accountantEmail || '')).trim();
      const effSmtpHost = String(sanitizedBody.smtpHost !== undefined ? sanitizedBody.smtpHost : (currentStored.smtpHost || '')).trim();
      const effSmtpUser = String(sanitizedBody.smtpUser !== undefined ? sanitizedBody.smtpUser : (currentStored.smtpUser || '')).trim();
      const effSmtpPass = String(sanitizedBody.smtpPass !== undefined ? sanitizedBody.smtpPass : (currentStored.smtpPass || '')).trim();
      const missing = [];
      if (!EMAIL_RE.test(effAcctEmail)) missing.push('Accountant email');
      if (!effSmtpHost || !effSmtpUser || !effSmtpPass || effSmtpPass === MASKED_SECRET) missing.push('Outgoing SMTP configuration (host, user, password)');
      const touchedAutoOrPrereqs =
        !currentStored.autoSendAccountantPack ||
        req.body?.accountantEmail !== undefined ||
        req.body?.smtpHost !== undefined ||
        req.body?.smtpUser !== undefined ||
        req.body?.smtpPass !== undefined;
      if (missing.length > 0 && touchedAutoOrPrereqs) {
        return res.status(400).json({
          error: `Cannot enable automatic monthly accountant emails — missing: ${missing.join(' and ')}.`
        });
      }
    }

    const mergedSettings = patchEncryptedJsonFile(settingsPath, {}, (existingSettings = {}) => {
      const isExistingCeidgLocked = Boolean(
        existingSettings.openingDate && existingSettings.openingDateSource === 'ceidg'
      );
      const resolvedOpeningDate = isExistingCeidgLocked
        ? existingSettings.openingDate
        : (sanitizedBody.openingDate || existingSettings.openingDate || '');
      const resolvedOpeningDateSource = isExistingCeidgLocked
        ? 'ceidg'
        : (sanitizedBody.openingDate && sanitizedBody.openingDate !== existingSettings.openingDate
            ? 'manual'
            : (existingSettings.openingDateSource || ''));

      const rawMergedCompanyName = sanitizedBody.companyName ?? existingSettings.companyName ?? '';
      const normalizedBanks = Array.isArray(sanitizedBody.bankAccounts)
        ? normalizeBankAccounts(sanitizedBody.bankAccounts, rawMergedCompanyName)
        : (Array.isArray(existingSettings.bankAccounts)
            ? normalizeBankAccounts(existingSettings.bankAccounts, rawMergedCompanyName)
            : []);

      // Deep-merge paidStatus per month while honoring un-mark tombstones (`*_explicitUnpaid: true` or `null`/`false`) (P1-18)
      const mergedPaidStatus = { ...existingSettings.paidStatus };
      if (sanitizedBody.paidStatus && typeof sanitizedBody.paidStatus === 'object') {
        for (const [mKey, mVal] of Object.entries(sanitizedBody.paidStatus)) {
          if (mVal && typeof mVal === 'object' && !Array.isArray(mVal)) {
            const nextMonth = { ...mergedPaidStatus[mKey], ...mVal };
            for (const [k, v] of Object.entries(mVal)) {
              if (k.endsWith('_explicitUnpaid') && v === true) {
                const base = k.slice(0, -'_explicitUnpaid'.length);
                delete nextMonth[base];
                delete nextMonth[`${base}_timestamp`];
                if (base === 'zus') {
                  delete nextMonth.zusSocial;
                  delete nextMonth.zusHealth;
                  delete nextMonth.zusSocial_timestamp;
                  delete nextMonth.zusHealth_timestamp;
                }
              } else if (v === null || v === false) {
                delete nextMonth[k];
              }
            }
            // Also clear stale explicitUnpaid flag if the caller re-marked the obligation as paid
            for (const [k, v] of Object.entries(mVal)) {
              if (!k.endsWith('_explicitUnpaid') && !k.endsWith('_timestamp') && v) {
                delete nextMonth[`${k}_explicitUnpaid`];
                if (k === 'zusSocial' || k === 'zusHealth') delete nextMonth.zus_explicitUnpaid;
              }
            }
            mergedPaidStatus[mKey] = nextMonth;
          } else if (mVal === null) {
            delete mergedPaidStatus[mKey];
          } else {
            mergedPaidStatus[mKey] = mVal;
          }
        }
      }

      return {
        ...existingSettings,
        ...sanitizedBody,
        openingDate: resolvedOpeningDate,
        openingDateSource: resolvedOpeningDateSource,
        bankAccounts: normalizedBanks,
        bankAccount: normalizedBanks[0]?.iban || (sanitizedBody.bankAccount ? formatPolishIban(sanitizedBody.bankAccount) : existingSettings.bankAccount || ''),
        accountCreatedAt: existingSettings.accountCreatedAt || '',
        paidStatus: mergedPaidStatus,
        sentAlerts: existingSettings.sentAlerts || {}
      };
    });
    if (username && username !== 'default') {
      try {
        evaluateCeidgAutoHandoff(__dirname, loadUsers(), { clientUsername: username, clientSettings: mergedSettings });
      } catch {}
    }
    const safeMerged = { ...mergedSettings };
    for (const field of SECRET_SETTINGS_FIELDS) {
      if (safeMerged[field]) safeMerged[field] = MASKED_SECRET;
    }
    res.json({ success: true, settings: safeMerged });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save settings' });
  }
});

// GET /api/custom-partners
app.get('/api/custom-partners', (req, res) => {
  const customPartnersPath = getUserCustomPartnersPath(req);
  if (fs.existsSync(customPartnersPath)) {
    try {
      return res.json(readEncryptedJsonFile(customPartnersPath, []) || []);
    } catch (err) {
      return res.status(500).json({ error: 'Failed to read custom partners' });
    }
  }
  res.json([]);
});

// POST /api/custom-partners
app.post('/api/custom-partners', (req, res) => {
  const customPartnersPath = getUserCustomPartnersPath(req);
  try {
    writeEncryptedJsonFile(customPartnersPath, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save custom partners' });
  }
});

// Helper: resolve user specific payment statuses json path
const getUserPaymentStatusPath = (req) => {
  const username = getReqUsername(req);
  return resolveSafePath(__dirname, `payment_status_${username}.json`);
};

// POST /api/payment-status (fail-closed P0-06 + canonical composite key P1-19)
app.post('/api/payment-status', (req, res) => {
  const {
    paymentKey,
    invoiceNumber,
    direction,
    category,
    counterpartyNip,
    buyerNip,
    sellerNip,
    ksefNumber,
    ksef_ref,
    isPaid,
    paymentDate,
    paymentTimestamp,
    paymentSource,
    paidAmount,
    emailSentDate,
    reminderSentDate,
    callSentDate,
    thankYouSentDate,
    history
  } = req.body || {};

  const resolvedKey = getCanonicalPaymentKey({
    paymentKey,
    invoiceNumber,
    direction,
    category,
    nip: counterpartyNip,
    buyerNip,
    sellerNip,
    ksefNumber,
    ksef_ref
  }) || String(invoiceNumber || '').trim();

  if (!resolvedKey) {
    return res.status(400).json({ error: 'Invoice identifier is required.' });
  }

  const statusPath = getUserPaymentStatusPath(req);
  try {
    patchEncryptedJsonFile(statusPath, {}, (statuses = {}) => {
      const prev = statuses[resolvedKey] || (invoiceNumber && statuses[invoiceNumber] && (!statuses[invoiceNumber].direction || statuses[invoiceNumber].direction === direction) ? statuses[invoiceNumber] : {}) || {};
      statuses[resolvedKey] = {
        ...prev,
        direction: direction || getInvoiceDirection({ direction, category, sellerNip, buyerNip }),
        invoiceNumber: invoiceNumber || prev.invoiceNumber || '',
        isPaid: isPaid !== undefined ? !!isPaid : prev.isPaid,
        paymentDate: paymentDate !== undefined ? paymentDate : prev.paymentDate,
        paymentTimestamp: paymentTimestamp !== undefined ? paymentTimestamp : prev.paymentTimestamp,
        paymentSource: paymentSource !== undefined ? paymentSource : (prev.paymentSource || 'manual'),
        paidAmount: paidAmount !== undefined ? paidAmount : prev.paidAmount,
        emailSentDate: emailSentDate !== undefined ? emailSentDate : prev.emailSentDate,
        reminderSentDate: reminderSentDate !== undefined ? reminderSentDate : prev.reminderSentDate,
        callSentDate: callSentDate !== undefined ? callSentDate : prev.callSentDate,
        thankYouSentDate: thankYouSentDate !== undefined ? thankYouSentDate : prev.thankYouSentDate,
        history: history || prev.history || [],
        updatedAt: new Date().toISOString()
      };
      return statuses;
    });
    res.json({ success: true, paymentKey: resolvedKey });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save payment status: ' + err.message });
  }
});

// 7b. Reset Application Endpoint (Wipes all transaction data, PDFs and created invoices DB for specific user)
app.post('/api/reset', (req, res) => {
  try {
    const settingsPath = path.join(__dirname, `settings_${(req.headers['x-user-username'] || req.query.username || 'default').toLowerCase()}.json`);
    if (fs.existsSync(settingsPath)) {
      fs.unlinkSync(settingsPath);
    }
    const invoicesPath = getUserInvoicesPath(req);
    const createdInvoicesPath = getUserCreatedInvoicesPath(req);
    const parsedDataPath = getUserParsedDataPath(req);
    const username = (req.headers['x-user-username'] || req.query.username || 'default').toLowerCase();
    const ksefSyncPath = path.join(__dirname, `ksef_sync_${username}.json`);
    const dataPath = path.join(__dirname, 'data', username);

    // Helper to delete all files/folders recursively
    const deleteRecursive = (dir) => {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          const filePath = path.join(dir, file);
          if (fs.statSync(filePath).isDirectory()) {
            deleteRecursive(filePath);
            fs.rmdirSync(filePath);
          } else {
            fs.unlinkSync(filePath);
          }
        }
      }
    };

    deleteRecursive(invoicesPath);

    // Recreate subfolders
    fs.mkdirSync(path.join(invoicesPath, 'sales', 'buyer_invoices'), { recursive: true });
    fs.mkdirSync(path.join(invoicesPath, 'costs', 'accountant_payments'), { recursive: true });
    fs.mkdirSync(path.join(invoicesPath, 'Other'), { recursive: true });
    fs.mkdirSync(path.join(invoicesPath, 'Office'), { recursive: true });
    fs.mkdirSync(path.join(invoicesPath, 'Software'), { recursive: true });
    fs.mkdirSync(path.join(invoicesPath, 'Car'), { recursive: true });
    fs.mkdirSync(path.join(invoicesPath, 'Utilities'), { recursive: true });
    fs.mkdirSync(path.join(invoicesPath, 'Marketing'), { recursive: true });

    // Reset databases
    writeEncryptedJsonFile(createdInvoicesPath, []);
    writeEncryptedJsonFile(parsedDataPath, []);

    // Clean up KSeF files
    if (fs.existsSync(ksefSyncPath)) {
      fs.unlinkSync(ksefSyncPath);
    }
    if (fs.existsSync(dataPath)) {
      fs.rmSync(dataPath, { recursive: true, force: true });
    }

    console.log('Application transaction data wiped successfully for user.');
    res.json({ success: true, message: 'All invoice files and parsed data have been wiped.' });
  } catch (error) {
    console.error('App Reset Error:', error);
    res.status(500).json({ error: 'Failed to reset application data: ' + error.message });
  }
});

function formatIBAN(iban) {
  if (!iban) return '';
  const str = String(iban).trim();
  if (str.includes('e+') || str.includes('E+')) {
    return '';
  }
  let cleanIban = str.toUpperCase().replace(/[^A-Z0-9]/g, '');
  
  if (cleanIban.length === 26 && /^[0-9]+$/.test(cleanIban)) {
    cleanIban = 'PL' + cleanIban;
  }

  if (cleanIban.startsWith('PL') && cleanIban.length === 28) {
    return `PL${cleanIban.slice(2, 4)} ${cleanIban.slice(4, 8)} ${cleanIban.slice(8, 12)} ${cleanIban.slice(12, 16)} ${cleanIban.slice(16, 20)} ${cleanIban.slice(20, 24)} ${cleanIban.slice(24, 28)}`;
  }
  const matches = cleanIban.match(/.{1,4}/g);
  return matches ? matches.join(' ') : cleanIban;
}

function getFullCountryName(countryCode, isEn) {
  if (!countryCode) return isEn ? 'Poland' : 'Polska';
  const code = String(countryCode).trim().toUpperCase();
  if (code === 'PL' || code === 'POL' || code === 'POLSKA' || code === 'POLAND') return isEn ? 'Poland' : 'Polska';
  if (code === 'DE' || code === 'DEU' || code === 'GERMANY' || code === 'NIEMCY') return isEn ? 'Germany' : 'Niemcy';
  if (code === 'US' || code === 'USA' || code === 'UNITED STATES') return isEn ? 'United States' : 'Stany Zjednoczone';
  if (code === 'GB' || code === 'GBR' || code === 'UK' || code === 'UNITED KINGDOM') return isEn ? 'United Kingdom' : 'Wielka Brytania';
  if (code === 'FR' || code === 'FRA' || code === 'FRANCE' || code === 'FRANCJA') return isEn ? 'France' : 'Francja';
  if (code === 'NL' || code === 'NLD' || code === 'NETHERLANDS' || code === 'HOLANDIA') return isEn ? 'Netherlands' : 'Holandia';
  if (code === 'IE' || code === 'IRL' || code === 'IRELAND' || code === 'IRLANDIA') return isEn ? 'Ireland' : 'Irlandia';
  if (code === 'ES' || code === 'ESP' || code === 'SPAIN' || code === 'HISZPANIA') return isEn ? 'Spain' : 'Hiszpania';
  if (code === 'IT' || code === 'ITA' || code === 'ITALY' || code === 'WŁOCHY') return isEn ? 'Italy' : 'Włochy';
  if (code === 'CZ' || code === 'CZE' || code === 'CZECH REPUBLIC' || code === 'CZECHIA') return isEn ? 'Czech Republic' : 'Czechy';
  return countryCode;
}

function buildCleanAddress(rawAddress, rawCity, rawPostal, countryCode, isEn) {
  const fullCountry = getFullCountryName(countryCode, isEn);
  let addr = String(rawAddress || '').trim().replace(/^(PL|POL|Polska|Poland)[,\s\-\/]+/i, '').trim();
  let city = String(rawCity || '').trim();
  let postal = String(rawPostal || '').trim();

  const postalMatch = (addr + ' ' + city).match(/(\d{2}-\d{3})/);
  const foundPostal = postal || (postalMatch ? postalMatch[1] : '');

  if (foundPostal && addr.includes(foundPostal)) {
    const parts = addr.split(foundPostal);
    const streetPart = parts[0].replace(/[,\s]+$/, '').trim();
    const restPart = parts.slice(1).join(foundPostal).replace(/^[,\s]+/, '').trim();
    const finalCity = restPart || city.replace(foundPostal, '').replace(/^[,\s]+/, '').trim();
    const streetClean = streetPart || addr;
    const cityClean = finalCity ? `${foundPostal} ${finalCity}` : foundPostal;
    return [streetClean, cityClean, fullCountry].filter(Boolean).join(', ');
  }

  let cityLine = city;
  if (foundPostal && !cityLine.includes(foundPostal)) {
    cityLine = `${foundPostal} ${cityLine}`.trim();
  }

  if (city && addr.toLowerCase().includes(city.toLowerCase()) && addr.length > city.length + 3) {
    return [addr, fullCountry].filter(Boolean).join(', ');
  }

  return [addr, cityLine, fullCountry].filter(Boolean).join(', ');
}

// Helper: Render record metadata to styled HTML
function renderRecordToHtml(record, isIssued, settings = {}) {
  const r = record.richData || record;
  let items = r.items || [];
  const isEn = (settings.language || '').toLowerCase() === 'en';
  
  const currency = record.currency || r.currency || 'PLN';
  const formatPLN = (val) => {
    return new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(val || 0) + ' ' + currency;
  };

  const invoiceNum = record.invoice_num || record.invoiceNumber || r.invoiceNumber || record.number || '';
  const dateIssued = record.date_issued || record.issueDate || r.issueDate || '';
  const dateDelivery = record.date_delivery || record.saleDate || r.saleDate || dateIssued;
  const dateDue = record.due_date || record.dueDate || r.dueDate || dateDelivery;
  const paymentMethod = record.payment_method || record.paymentMethod || r.paymentMethod || 'Przelew';
  
  const sellerName = record.seller || record.sellerName || r.seller?.name || (typeof r.seller === 'string' ? r.seller : '') || r.sellerName || (isIssued ? settings.companyName || (isEn ? 'Seller' : 'Sprzedawca') : 'Sprzedawca');
  const sellerNip = record.seller_nip || record.sellerNip || r.seller?.nip || r.sellerNip || (isIssued ? settings.nip || '' : '');
  const sellerCountry = record.seller_country || r.seller?.country || r.sellerCountry || 'PL';
  const rawSellerAddr = record.seller_address || record.sellerAddress || r.seller?.address || r.sellerAddress || (isIssued ? [settings.street].filter(Boolean).join(', ') : '');
  const rawSellerCity = (typeof r.seller === 'object' ? `${r.seller?.postalCode || ''} ${r.seller?.city || ''}` : '') || (isIssued ? [settings.postalCode, settings.city].filter(Boolean).join(' ') : '');
  const sellerAddress = buildCleanAddress(rawSellerAddr, rawSellerCity, '', sellerCountry, isEn);

  const buyerName = record.buyer || record.buyerName || r.buyer?.name || (typeof r.buyer === 'string' ? r.buyer : '') || r.buyerName || (!isIssued ? settings.companyName || (isEn ? 'Buyer' : 'Nabywca') : 'Nabywca');
  const buyerNip = record.buyer_nip || record.buyerNip || r.buyer?.nip || r.buyerNip || (!isIssued ? settings.nip || '' : '');
  const buyerCountry = record.buyer_country || r.buyer?.country || r.buyerCountry || 'PL';
  const rawBuyerAddr = record.buyer_address || record.buyerAddress || r.buyer?.address || r.buyerAddress || (!isIssued ? [settings.street].filter(Boolean).join(', ') : '');
  const rawBuyerCity = (typeof r.buyer === 'object' ? `${r.buyer?.postalCode || ''} ${r.buyer?.city || ''}` : '') || (!isIssued ? [settings.postalCode, settings.city].filter(Boolean).join(' ') : '');
  const buyerAddress = buildCleanAddress(rawBuyerAddr, rawBuyerCity, '', buyerCountry, isEn);

  const netVal = r.summary?.net !== undefined ? r.summary.net : (record.net_val !== undefined ? record.net_val : (record.netAmount !== undefined ? record.netAmount : 0));
  const vatVal = r.summary?.vat !== undefined ? r.summary.vat : (record.vat_val !== undefined ? record.vat_val : (record.vatAmount !== undefined ? record.vatAmount : 0));
  const grossVal = r.summary?.gross !== undefined ? r.summary.gross : (record.gross_amount !== undefined ? record.gross_amount : (record.grossAmount !== undefined ? record.grossAmount : 0));

  if (items.length === 0) {
    items = [{
      name: record.description || r.description || 'Usługa / Towar',
      qty: 1,
      unit: 'szt',
      netPrice: netVal || (grossVal / 1.23),
      netAmount: netVal || (grossVal / 1.23),
      vatRate: vatVal === 0 ? '0' : '23',
      vatAmount: vatVal || (grossVal - (grossVal / 1.23)),
      grossAmount: grossVal
    }];
  }

  const isPaid = record.isPaid !== undefined ? record.isPaid : true;
  const paidAmount = isPaid ? grossVal : (record.paidAmount || 0);
  const dueAmount = isPaid ? 0 : Math.max(0, grossVal - paidAmount);

  const ksefRef = record.ksef_ref || record.ksefNumber || r.ksefNumber || record.ksef_id || '';
  const isOfficialKsefRef = /^\d{10}-\d{8}-[0-9A-F]{12}-[0-9A-F]{2}$/i.test(String(ksefRef || '').trim());

  const cleanSellerNip = String(sellerNip || settings?.nip || '').replace(/\D/g, '');
  let formattedDate = '';
  if (dateIssued) {
    const parts = String(dateIssued).split('T')[0].split('-');
    if (parts.length === 3) {
      formattedDate = parts[0].length === 4 ? `${parts[2]}-${parts[1]}-${parts[0]}` : String(dateIssued);
    }
  }
  // P2-18: Never fabricate QR hashes from (nip|date|num) or today's date, and never call external qrserver.com
  const storedDigest = record.invoiceHash || r.invoiceHash || (record.rawXml ? crypto.createHash('sha256').update(record.rawXml, 'utf8').digest('base64url') : '');
  const qrUrl = isOfficialKsefRef && storedDigest && cleanSellerNip && formattedDate
    ? (record.ksefQrUrl || r.ksefQrUrl || `https://qr.ksef.mf.gov.pl/invoice/${cleanSellerNip}/${formattedDate}/${String(storedDigest).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`)
    : '';
  let inlineQrSvg = '';
  if (qrUrl) {
    try {
      const qr = QRCode.create(qrUrl, { errorCorrectionLevel: 'M' });
      const size = qr.modules.size;
      const margin = 2;
      const total = size + margin * 2;
      let paths = '';
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (qr.modules.get(x, y)) {
            paths += `M${x + margin},${y + margin}h1v1h-1z`;
          }
        }
      }
      inlineQrSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="180" height="180" class="ksef-qr" role="img" aria-label="KSeF KOD I QR"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths}" fill="#000000"/></svg>`;
    } catch {
      inlineQrSvg = '';
    }
  }

  const isCost = !isIssued;

  if (isCost) {
    // Determine annotations
    const isCashAcc = record.isCashAccounting || r.isCashAccounting || false;
    const isSelfBill = record.isSelfBilling || r.isSelfBilling || false;
    const isRevCharge = record.isReverseCharge || r.isReverseCharge || false;
    const isMpp = record.isSplitPayment || r.isSplitPayment || false;
    const yesNo = (flag) => isEn ? (flag ? 'Yes' : 'No') : (flag ? 'Tak' : 'Nie');

    // VAT Breakdown
    const vatBreakdown = {};
    items.forEach(it => {
      const rateKey = String(it.vatRate || '23').replace('%', '').trim();
      const rateLabel = (rateKey === '23' || rateKey === '22') ? '22% lub 23%' : `${rateKey}%`;
      if (!vatBreakdown[rateLabel]) {
        vatBreakdown[rateLabel] = { net: 0, vat: 0, gross: 0 };
      }
      const itNet = it.netAmount || it.net || (it.netPrice * it.qty) || 0;
      const itVat = it.vatAmount || it.vat || (itNet * 0.23) || 0;
      const itGross = it.grossAmount || it.gross || (itNet + itVat) || 0;
      vatBreakdown[rateLabel].net += itNet;
      vatBreakdown[rateLabel].vat += itVat;
      vatBreakdown[rateLabel].gross += itGross;
    });

    const paymentDateStr = dateIssued || dateDelivery;
    const paymentDesc = record.paymentDesc || r.paymentDesc || (paymentMethod.toLowerCase().includes('payu') ? 'PAYU' : '');

    return `
<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'pl'}">
<head>
  <meta charset="UTF-8">
  <title>KSeF - ${invoiceNum}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background-color: #f8fafc;
      color: #0f172a;
      margin: 0;
      padding: 20px 10px;
      font-size: 11px;
      line-height: 1.35;
      -webkit-font-smoothing: antialiased;
    }
    .ksef-container {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 2px;
      padding: 24px 30px;
      max-width: 800px;
      margin: 0 auto;
      box-shadow: 0 2px 10px rgba(0,0,0,0.03);
    }
    .top-header-note {
      text-align: center;
      font-size: 11.5px;
      color: #334155;
      margin-bottom: 8px;
    }
    .badge {
      color: #0f172a;
      display: inline-block;
    }
    .divider {
      height: 1px;
      background-color: #cbd5e1;
      margin: 10px 0;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 160px 1fr;
      row-gap: 4px;
      font-size: 11px;
      margin-bottom: 10px;
    }
    .meta-label {
      font-weight: 700;
      color: #0f172a;
    }
    .parties-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-bottom: 10px;
    }
    .party-title {
      font-weight: 700;
      font-size: 11.5px;
      margin-bottom: 4px;
    }
    .party-addr-label {
      text-decoration: underline;
      margin-top: 4px;
      font-weight: 600;
    }
    .table-section-title {
      font-weight: 700;
      font-size: 10.5px;
      margin: 10px 0 4px 0;
      text-transform: uppercase;
    }
    .ksef-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10px;
      margin-bottom: 12px;
    }
    .ksef-table th, .ksef-table td {
      border: 1px solid #cbd5e1;
      padding: 4px 6px;
    }
    .ksef-table th {
      background-color: #ffffff;
      font-weight: 700;
      color: #0f172a;
      text-align: left;
    }
    .total-due-row {
      font-size: 14px;
      font-weight: 700;
      margin: 14px 0 10px 0;
    }
    .annotations-block {
      margin-top: 8px;
      font-size: 10.5px;
      line-height: 1.5;
    }
    .annotations-title {
      font-weight: 700;
      margin-bottom: 2px;
    }
    .payments-header {
      font-size: 13px;
      font-weight: 700;
      margin-top: 14px;
      margin-bottom: 6px;
    }
  </style>
</head>
<body>
  <div class="ksef-container">
    <div class="top-header-note">
      ${isEn ? 'Preview generated based on data retrieved from KSeF' : 'Podgląd wygenerowany na podstawie danych pobranych z KSeF'}
    </div>
    <div class="divider"></div>

    <div class="meta-grid">
      <div class="meta-label">${isEn ? 'VAT INVOICE' : 'FAKTURA VAT'}</div>
      <div><span class="badge" style="font-weight: 700;">${invoiceNum}</span></div>

      <div class="meta-label">${isEn ? 'Date and place of issue:' : 'Data i miejsce wystawienia:'}</div>
      <div><span class="badge">${dateIssued}</span></div>

      <div class="meta-label">${isEn ? 'KSeF Number:' : 'Numer KSeF:'}</div>
      <div><span class="badge" style="font-family: monospace;">${isOfficialKsefRef ? ksefRef : '—'}</span></div>

      <div class="meta-label">${isEn ? 'KSeF acquisition date:' : 'Data nadania w KSeF:'}</div>
      <div><span class="badge">${isOfficialKsefRef ? (String(record.ksefAcquisitionDate || '').slice(0, 10) || '—') : '—'}</span></div>

      <div class="meta-label">${isEn ? 'Date of delivery:' : 'Data dostawy:'}</div>
      <div><span class="badge">${dateDelivery}</span></div>

      <div class="meta-label">${isEn ? 'Invoice currency:' : 'Waluta faktury:'}</div>
      <div><span class="badge" style="font-weight: 700;">${currency}</span></div>
    </div>

    <div class="divider"></div>

    <div class="parties-row">
      <div>
        <div class="party-title">${isEn ? 'Seller:' : 'Sprzedawca:'}</div>
        <div style="font-weight: 700; margin-bottom: 2px;"><span class="badge">${sellerName}</span></div>
        ${sellerNip ? `<div>NIP: <span class="badge">${sellerNip}</span></div>` : ''}
        ${(record.seller_email || r.sellerEmail) ? `<div>E-mail: ${record.seller_email || r.sellerEmail}</div>` : ''}
        ${(record.seller_phone || r.sellerPhone) ? `<div>Nr tel.: ${record.seller_phone || r.sellerPhone}</div>` : ''}
        <div class="party-addr-label">${isEn ? 'Address:' : 'Adres:'}</div>
        <div>${sellerAddress}</div>
      </div>

      <div>
        <div class="party-title">${isEn ? 'Buyer:' : 'Nabywca:'}</div>
        <div style="font-weight: 700; margin-bottom: 2px;">${buyerName}</div>
        ${buyerNip ? `<div>NIP: ${buyerNip}</div>` : ''}
        <div class="party-addr-label">${isEn ? 'Address:' : 'Adres:'}</div>
        <div>${buyerAddress}</div>
      </div>
    </div>

    <div class="divider"></div>

    <div style="margin: 8px 0; font-size: 11px;">
      <span>${isPaid ? (isEn ? 'Paid:' : 'Zapłacono:') : (isEn ? 'Amount due:' : 'Do zapłaty:')}</span>
      <span class="badge" style="font-weight: 700; margin-left: 4px;">${formatPLN(grossVal)}</span>
      <span style="margin-left: 8px;">${paymentDateStr}</span>
    </div>

    <div class="table-section-title">${isEn ? 'INVOICE ITEMS' : 'POZYCJE FAKTURY'}</div>
    <table class="ksef-table">
      <thead>
        <tr>
          <th style="width: 25px; text-align: center;">${isEn ? 'No.' : 'Lp.'}</th>
          <th>${isEn ? 'Description of goods/services' : 'Nazwa towaru/usługi'}</th>
          <th style="width: 45px; text-align: center;">${isEn ? 'Unit' : 'Jdn.'}</th>
          <th style="width: 45px; text-align: center;">${isEn ? 'Qty' : 'Ilość'}</th>
          <th style="width: 85px; text-align: right;">${isEn ? 'Unit net price' : 'Cena jdn. netto'}</th>
          <th style="width: 75px; text-align: right;">${isEn ? 'Discount [' + currency + ']' : 'Rabat [' + currency + ']'}</th>
          <th style="width: 45px; text-align: center;">VAT</th>
          <th style="width: 85px; text-align: right;">${isEn ? 'Net value' : 'Wartość netto'}</th>
        </tr>
      </thead>
      <tbody>
        ${items.map((it, idx) => {
          const qty = it.qty || 1;
          const unit = it.unit || 'szt';
          const netP = it.netPrice || (it.netAmount / qty) || 0;
          const netA = it.netAmount || it.net || (netP * qty);
          const vatR = it.vatRate || '23';
          return `
            <tr>
              <td style="text-align: center;">${idx + 1}</td>
              <td>${it.name || 'Usługa / Towar'}</td>
              <td style="text-align: center;">${unit}</td>
              <td style="text-align: center;">${qty}</td>
              <td style="text-align: right;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(netP)}</td>
              <td style="text-align: right;">0,00</td>
              <td style="text-align: center;">${vatR}</td>
              <td style="text-align: right;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(netA)}</td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>

    <div class="table-section-title">${isEn ? 'SUMMARY' : 'PODSUMOWANIE'}</div>
    <table class="ksef-table" style="max-width: 500px;">
      <thead>
        <tr>
          <th>VAT</th>
          <th style="text-align: right;">${isEn ? 'Net value' : 'Wartość netto'}</th>
          <th style="text-align: right;">${isEn ? 'VAT tax amount' : 'Kwota podatku VAT'}</th>
          <th style="text-align: right;">${isEn ? 'Gross value' : 'Wartość brutto'}</th>
        </tr>
      </thead>
      <tbody>
        ${Object.entries(vatBreakdown).map(([rateLabel, row]) => `
          <tr>
            <td><span class="badge">${rateLabel}</span></td>
            <td style="text-align: right;"><span class="badge">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(row.net)}</span></td>
            <td style="text-align: right;"><span class="badge">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(row.vat)}</span></td>
            <td style="text-align: right;"><span class="badge">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(row.gross)}</span></td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <div class="total-due-row">
      ${isEn ? 'Total amount due:' : 'Kwota należności ogółem:'} <span class="badge" style="font-size: 15px;">${formatPLN(grossVal)}</span>
    </div>

    <div style="font-size: 11px; line-height: 1.5; margin-bottom: 8px;">
      <div><strong>${isEn ? 'Payment method:' : 'Sposób zapłaty:'}</strong> ${paymentDesc || paymentMethod}</div>
      ${(record.bank_account || r.bankAccount || settings.bankAccount) ? `<div><strong>${isEn ? 'Account number:' : 'Nr konta:'}</strong> ${record.bank_account || r.bankAccount || settings.bankAccount}</div>` : ''}
      ${(record.bank_name || r.bankName) ? `<div><strong>Bank:</strong> ${record.bank_name || r.bankName}</div>` : ''}
      ${(record.swift || r.swift) ? `<div><strong>SWIFT:</strong> ${record.swift || r.swift}</div>` : ''}
    </div>

    <div class="annotations-block">
      <div class="annotations-title">${isEn ? 'Annotations:' : 'Adnotacje:'}</div>
      <div>${isEn ? 'Cash accounting:' : 'Metoda kasowa:'} ${yesNo(isCashAcc)}</div>
      <div>${isEn ? 'Self-billing:' : 'Samofakturowanie:'} ${yesNo(isSelfBill)}</div>
      <div>${isEn ? 'Reverse charge:' : 'Odwrotne obciążenie:'} ${yesNo(isRevCharge)}</div>
      <div>${isEn ? 'Split payment mechanism:' : 'Mechanizm podzielonej płatności:'} ${yesNo(isMpp)}</div>
    </div>

    <div class="divider"></div>

    <div class="payments-header">${isEn ? 'Payments' : 'Płatności'}</div>
    <div style="font-size: 11px; line-height: 1.5;">
      <div><strong>${isEn ? 'Payment status:' : 'Informacja o płatności:'}</strong> ${isPaid ? (isEn ? 'Paid' : 'Zapłacono') : (isEn ? 'Due' : 'Do zapłaty')}</div>
      <div><strong>${isEn ? 'Payment date:' : 'Data zapłaty:'}</strong> ${paymentDateStr}</div>
      <div><strong>${isEn ? 'Payment form:' : 'Forma płatności:'}</strong> ${paymentDesc ? (isEn ? 'Other payment' : 'Płatność inna') : paymentMethod}</div>
      ${paymentDesc ? `<div><strong>${isEn ? 'Description:' : 'Opis płatności innej:'}</strong> ${paymentDesc}</div>` : ''}
    </div>
    ${(record.notes || record.remarks || record.uwagi || r.notes || r.remarks || r.uwagi) ? `
    <div class="divider"></div>
    <div style="margin-top: 10px; font-size: 11px;">
      <div style="font-weight: 700; margin-bottom: 4px;">${isEn ? 'Remarks / Additional Information:' : 'Uwagi / Dodatkowe informacje:'}</div>
      <div style="white-space: pre-wrap; color: #334155;">${record.notes || record.remarks || record.uwagi || r.notes || r.remarks || r.uwagi}</div>
    </div>
    ` : ''}
  </div>
</body>
</html>
    `;
  }

  return `
<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8">
  <title>Faktura ${invoiceNum}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background-color: #f1f5f9;
      color: #0f172a;
      margin: 0;
      padding: 24px 16px;
      font-size: 13px;
      line-height: 1.4;
      -webkit-font-smoothing: antialiased;
    }
    .invoice-card {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 40px;
      max-width: 820px;
      margin: 0 auto;
      box-shadow: 0 4px 15px rgba(0, 0, 0, 0.04);
      position: relative;
      overflow: hidden;
    }
    .header-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .invoice-title {
      font-size: 15px;
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 8px;
    }
    .meta-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 12.5px;
    }
    .meta-item {
      display: flex;
      gap: 8px;
    }
    .meta-label {
      font-weight: 700;
      color: #1e293b;
      min-width: 125px;
    }
    .divider {
      height: 1px;
      background-color: #cbd5e1;
      margin: 20px 0;
    }
    .parties-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 30px;
      margin-bottom: 24px;
    }
    .party-col h4 {
      margin: 0 0 6px 0;
      font-size: 13px;
      font-weight: 700;
      color: #0f172a;
    }
    .party-name {
      font-weight: 600;
      margin-bottom: 3px;
    }
    .party-text {
      color: #334155;
      font-size: 12px;
      line-height: 1.45;
    }
    .items-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      margin-bottom: 12px;
    }
    .items-table th, .items-table td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
    }
    .items-table th {
      background-color: #f8fafc;
      font-weight: 700;
      color: #334155;
      font-size: 11px;
    }
    .summary-section {
      display: flex;
      justify-content: flex-end;
      margin-bottom: 24px;
    }
    .summary-table {
      font-size: 13px;
      border-collapse: collapse;
    }
    .summary-table td {
      padding: 3px 8px;
    }
    .summary-table .label {
      font-weight: 700;
      color: #334155;
      text-align: left;
    }
    .summary-table .val {
      text-align: right;
      font-weight: 600;
    }
    .summary-table .grand {
      font-weight: 700;
      font-size: 14px;
    }
    .payment-summary {
      font-size: 13px;
      margin-bottom: 20px;
    }
    .payment-row {
      display: flex;
      gap: 15px;
      margin-bottom: 5px;
    }
    .payment-label {
      font-weight: 700;
      min-width: 120px;
    }
    .payment-slownie {
      color: #475569;
      font-size: 12px;
      margin-top: 4px;
    }
    .ksef-block {
      margin-top: 20px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .ksef-title {
      font-size: 12px;
      color: #334155;
    }
    .ksef-qr {
      width: 90px;
      height: 90px;
      border: 1px solid #cbd5e1;
      padding: 2px;
      background: #fff;
    }
    .ksef-ref {
      font-family: monospace;
      font-size: 11px;
      color: #1e293b;
      word-break: break-all;
      max-width: 140px;
    }
    .stamp-watermark {
      position: absolute;
      right: 120px;
      bottom: 120px;
      font-size: 44px;
      font-weight: 900;
      color: #16a34a;
      opacity: 0.22;
      transform: rotate(-18deg);
      border: 4px solid #16a34a;
      padding: 6px 20px;
      border-radius: 8px;
      letter-spacing: 2px;
      pointer-events: none;
      user-select: none;
    }
    .stamp-watermark-unpaid {
      position: absolute;
      right: 120px;
      bottom: 120px;
      font-size: 44px;
      font-weight: 900;
      color: #e11d48;
      opacity: 0.22;
      transform: rotate(-18deg);
      border: 4px solid #e11d48;
      padding: 6px 20px;
      border-radius: 8px;
      letter-spacing: 2px;
      pointer-events: none;
      user-select: none;
    }
    .footer-row {
      display: flex;
      justify-content: space-between;
      margin-top: 40px;
      font-size: 11px;
      color: #94a3b8;
    }
  </style>
</head>
<body>
  <div class="invoice-card">
    ${isPaid ? '<div class="stamp-watermark">OPŁACONO</div>' : '<div class="stamp-watermark-unpaid">NIEOPŁACONO</div>'}
    
    <div class="header-row">
      <div>
        <div class="invoice-title">Faktura numer ${invoiceNum}</div>
        <div class="meta-list">
          <div class="meta-item">
            <span class="meta-label">Data wystawienia:</span>
            <span>${dateIssued}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Data sprzedaży:</span>
            <span>${dateDelivery}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Płatność:</span>
            <span>${paymentMethod}</span>
          </div>
          ${!isPaid && dateDue ? `
            <div class="meta-item">
              <span class="meta-label">Termin płatności:</span>
              <span>${dateDue}</span>
            </div>
          ` : ''}
        </div>
      </div>
      <div>
        ${(isIssued && settings?.companyLogo) ? `<img src="${settings.companyLogo}" alt="Logo" style="max-height: 50px; max-width: 140px; object-fit: contain;" />` : ''}
      </div>
    </div>

    <div class="divider"></div>

    <div class="parties-grid">
      <div class="party-col">
        <h4>Sprzedawca</h4>
        <div class="party-name">${sellerName}</div>
        <div class="party-text">
          <div>${sellerAddress}</div>
          ${sellerNip ? `<div>NIP ${sellerNip}</div>` : ''}
          ${(record.bank_account || r.bankAccount || settings?.bankAccount) ? `
            <div style="margin-top: 8px; font-weight: 700;">Rachunek bankowy:</div>
            <div>${record.bank_name || r.bankName || settings?.bankName || 'mBank Spółka Akcyjna'}</div>
            <div style="font-family: monospace; font-size: 11.5px;">${record.bank_account || r.bankAccount || settings?.bankAccount} | ${currency}</div>
          ` : ''}
        </div>
      </div>

      <div class="party-col">
        <h4>Nabywca</h4>
        <div class="party-name">${buyerName}</div>
        <div class="party-text">
          <div>${buyerAddress}</div>
          ${buyerNip ? `<div>NIP ${buyerNip}</div>` : ''}
        </div>
      </div>
    </div>

    <table class="items-table">
      <thead>
        <tr>
          <th style="width: 25px; text-align: center;">LP</th>
          <th style="text-align: left;">Nazwa towaru / usługi</th>
          <th style="width: 60px; text-align: center;">Ilość (j.m.)</th>
          <th style="width: 75px; text-align: right;">Cena netto</th>
          <th style="width: 75px; text-align: right;">Wartość netto</th>
          <th style="width: 45px; text-align: center;">VAT %</th>
          <th style="width: 70px; text-align: right;">Wartość VAT</th>
          <th style="width: 75px; text-align: right;">Wartość brutto</th>
        </tr>
      </thead>
      <tbody>
        ${items.map((item, idx) => {
          const qty = item.qty || 1;
          const unit = item.unit || 'szt';
          const netP = item.netPrice || (item.netAmount / qty) || 0;
          const netA = item.netAmount || (item.net) || (netP * qty);
          const vatR = item.vatRate || '23';
          const vatA = item.vatAmount || (item.vat) || (netA * 0.23);
          const grossA = item.grossAmount || (item.gross) || (netA + vatA);
          return `
            <tr>
              <td style="text-align: center;">${idx + 1}</td>
              <td>${item.name || 'Usługa'}</td>
              <td style="text-align: center;">${qty} (${unit})</td>
              <td style="text-align: right;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(netP)}</td>
              <td style="text-align: right;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(netA)}</td>
              <td style="text-align: center;">${vatR}</td>
              <td style="text-align: right;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(vatA)}</td>
              <td style="text-align: right;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(grossA)}</td>
            </tr>
          `;
        }).join('')}
        <tr>
          <td colspan="4" style="text-align: right; font-weight: 600;">W tym</td>
          <td style="text-align: right; font-weight: 600;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(netVal)}</td>
          <td style="text-align: center; font-weight: 600;">23</td>
          <td style="text-align: right; font-weight: 600;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(vatVal)}</td>
          <td style="text-align: right; font-weight: 600;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(grossVal)}</td>
        </tr>
        <tr style="background-color: #f8fafc; font-weight: 700;">
          <td colspan="4" style="text-align: right;">Razem</td>
          <td style="text-align: right;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(netVal)}</td>
          <td></td>
          <td style="text-align: right;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(vatVal)}</td>
          <td style="text-align: right;">${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(grossVal)}</td>
        </tr>
      </tbody>
    </table>

    <div class="summary-section">
      <table class="summary-table">
        <tr>
          <td class="label">Wartość netto</td>
          <td class="val">${formatPLN(netVal)}</td>
        </tr>
        <tr>
          <td class="label">Wartość VAT</td>
          <td class="val">${formatPLN(vatVal)}</td>
        </tr>
        <tr class="grand">
          <td class="label">Wartość brutto</td>
          <td class="val">${formatPLN(grossVal)}</td>
        </tr>
      </table>
    </div>

    <div class="payment-summary" style="border-top: 1px solid #cbd5e1; border-bottom: 1px solid #cbd5e1; padding: 8px 0; margin-bottom: 20px;">
      <div class="payment-row" style="margin-bottom: 8px;">
        <span class="payment-label">Kwota opłacona</span>
        <span style="font-weight: 700;">${formatPLN(paidAmount)}</span>
      </div>
      <div style="height: 1px; background-color: #cbd5e1; margin: 8px 0;"></div>
      <div class="payment-row">
        <span class="payment-label">Do zapłaty</span>
        <span style="font-weight: 700;">${formatPLN(dueAmount)}</span>
      </div>
      <div class="payment-slownie">
        Słownie: ${dueAmount === 0 ? 'zero ' + currency + ' zero gr' : formatPLN(dueAmount)}
      </div>
    </div>

    ${isOfficialKsefRef ? `<div class="ksef-block">
      <div class="ksef-title">Numer KSeF</div>
      ${inlineQrSvg}
      <div class="ksef-ref">${ksefRef}</div>
    </div>` : ''}

    <div class="footer-row">
      <span>Strona 1 z 1</span>
    </div>
  </div>
</body>
</html>
  `;
}

// Helper: Find record metadata by filename
function findRecordByFilename(username, filename, settings = {}) {
  const user = username.toLowerCase();
  const jsonPath = path.join(__dirname, `parsed_data_${user}.json`);
  const createdInvoicesPath = path.join(__dirname, `created_invoices_${user}.json`);

  let parsedDocs = [];
  let createdInvoices = [];

  try {
    if (fs.existsSync(jsonPath)) {
      parsedDocs = readEncryptedJsonFile(jsonPath, []) || [];
    }
  } catch (e) {}

  try {
    if (fs.existsSync(createdInvoicesPath)) {
      createdInvoices = readEncryptedJsonFile(createdInvoicesPath, []) || [];
    }
  } catch (e) {}

  const cleanFilename = String(filename || '').trim();
  const websiteSuffix = settings?.website ? `_${settings.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : '';

  const createdMatch = createdInvoices.find(c => {
    const fn = c.filename || `${c.invoiceNumber.replace(/\//g, '_')}${websiteSuffix}.pdf`;
    return fn === cleanFilename || 
           c.invoiceNumber === cleanFilename || 
           (c.invoiceNumber && cleanFilename.includes(c.invoiceNumber.replace(/\//g, '_')));
  });
  if (createdMatch) {
    return { ...createdMatch, isIssued: true };
  }

  const parsedMatch = parsedDocs.find(d => {
    return d.filename === cleanFilename || 
           d.invoice_num === cleanFilename || 
           (d.invoice_num && cleanFilename.includes(d.invoice_num)) ||
           (d.filename && (cleanFilename.includes(d.filename) || d.filename.includes(cleanFilename)));
  });
  if (parsedMatch) {
    const isIssued = parsedMatch.category === 'Buyer Invoice' || parsedMatch.filename?.includes('sales');
    return { ...parsedMatch, isIssued };
  }

  return null;
}

// Helper: Render KSeF XML invoice to styled HTML
function renderKsefXmlToHtml(xmlStr, ksefRef, subjectType, settings = {}) {
  const record = parseKsefXml(xmlStr, ksefRef, subjectType);
  if (!record) {
    return `<html><body style="font-family:sans-serif; background:#0b0f19; color:#f3f4f6; padding:2rem; text-align:center;"><h3>Error parsing KSeF XML invoice.</h3></body></html>`;
  }
  const isIssued = subjectType.toLowerCase() === 'subject1';
  return renderRecordToHtml(record, isIssued, settings);
}

// Serve buyer invoices PDFs dynamically from user folder
app.get('/api/pdf/invoices/:filename', (req, res) => {
  const filename = path.basename(req.params.filename || '');
  const username = getReqUsername(req);
  const invoicesPath = getUserInvoicesPath(req);
  const ksefInvoicesPath = resolveSafePath(path.join(__dirname, 'data'), username, 'invoices');
  const dataUserPath = resolveSafePath(path.join(__dirname, 'data'), username);

  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  let settings = {};
  try {
    if (fs.existsSync(settingsPath)) {
      settings = readEncryptedJsonFile(settingsPath, {}) || {};
    }
  } catch {}

  try {
    // 1. Try to serve HTML representation from metadata
    const record = findRecordByFilename(username, filename, settings);
    if (record) {
      const html = renderRecordToHtml(record, record.isIssued, settings);
      res.setHeader('Content-Type', 'text/html');
      return res.send(html);
    }

    // 2. Search on disk (strictly isolated to user's own directories)
    let filePath = resolveSafePath(invoicesPath, 'sales', 'buyer_invoices', filename);
    if (!fs.existsSync(filePath)) filePath = findFileRecursively(invoicesPath, filename);
    if (!filePath) filePath = findFileRecursively(ksefInvoicesPath, filename);
    if (!filePath) filePath = findFileRecursively(dataUserPath, filename);

    if (filePath && fs.existsSync(filePath)) {
      if (filename.endsWith('.xml') || filePath.endsWith('.xml')) {
        const xmlStr = fs.readFileSync(filePath, 'utf8');
        const ksefRef = filename.replace(/^ksef_/, '').replace('.xml', '').replace(/_/g, '-');
        const subjectType = (filePath.includes('sales') || filePath.includes('buyer_invoices')) ? 'Subject1' : 'Subject2';
        const html = renderKsefXmlToHtml(xmlStr, ksefRef, subjectType, settings);
        res.setHeader('Content-Type', 'text/html');
        return res.send(html);
      }
      return res.sendFile(filePath);
    }
    res.status(404).send('Invoice file not found.');
  } catch (err) {
    console.error('[PDF Invoice Lookup Error]:', err);
    res.status(500).send('Error searching for invoice file.');
  }
});

// Serve payments PDFs from any subfolder inside user invoices/
app.get('/api/pdf/payments/:filename', (req, res) => {
  const filename = path.basename(req.params.filename || '');
  const username = getReqUsername(req);
  const invoicesPath = getUserInvoicesPath(req);
  const ksefInvoicesPath = resolveSafePath(path.join(__dirname, 'data'), username, 'invoices');
  const dataUserPath = resolveSafePath(path.join(__dirname, 'data'), username);

  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  let settings = {};
  try {
    if (fs.existsSync(settingsPath)) {
      settings = readEncryptedJsonFile(settingsPath, {}) || {};
    }
  } catch {}

  try {
    // 1. Try to serve HTML representation from metadata
    const record = findRecordByFilename(username, filename, settings);
    if (record) {
      const html = renderRecordToHtml(record, record.isIssued, settings);
      res.setHeader('Content-Type', 'text/html');
      return res.send(html);
    }

    // 2. Search on disk (strictly isolated to user's own directories)
    let filePath = findFileRecursively(invoicesPath, filename);
    if (!filePath) filePath = findFileRecursively(ksefInvoicesPath, filename);
    if (!filePath) filePath = findFileRecursively(dataUserPath, filename);

    if (filePath && fs.existsSync(filePath)) {
      if (filename.endsWith('.xml') || filePath.endsWith('.xml')) {
        const xmlStr = fs.readFileSync(filePath, 'utf8');
        const ksefRef = filename.replace(/^ksef_/, '').replace('.xml', '').replace(/_/g, '-');
        const subjectType = (filePath.includes('sales') || filePath.includes('buyer_invoices')) ? 'Subject1' : 'Subject2';
        const html = renderKsefXmlToHtml(xmlStr, ksefRef, subjectType, settings);
        res.setHeader('Content-Type', 'text/html');
        return res.send(html);
      }
      return res.sendFile(filePath);
    }
    res.status(404).send('Payment file not found.');
  } catch (err) {
    console.error('[PDF Payment Lookup Error]:', err);
    res.status(500).send('Error searching for payment file.');
  }
});

// GET endpoint to retrieve all parsed documents data (merged with created invoices DB to handle missing PDFs)
app.get('/api/documents', (req, res) => {
  const jsonPath = getUserParsedDataPath(req);
  const createdInvoicesPath = getUserCreatedInvoicesPath(req);

  let parsedDocs = [];
  let createdInvoices = [];

  try {
    if (fs.existsSync(jsonPath)) {
      parsedDocs = readEncryptedJsonFile(jsonPath, []) || [];
    }
  } catch (e) {
    console.error('Error reading user parsed_data.json:', e);
  }

  try {
    if (fs.existsSync(createdInvoicesPath)) {
      createdInvoices = readEncryptedJsonFile(createdInvoicesPath, []) || [];
    }
  } catch (e) {
    console.error('Error reading user created_invoices.json:', e);
  }

  const invoicesPath = getUserInvoicesPath(req);
  const salesDir = path.join(invoicesPath, 'sales', 'buyer_invoices');

  const username = (req.headers['x-user-username'] || req.query.username || 'default').toLowerCase();
  const settingsPath = path.join(__dirname, `settings_${username}.json`);
  let settings = {};
  try {
    if (fs.existsSync(settingsPath)) {
      settings = readEncryptedJsonFile(settingsPath, {}) || {};
    }
    if (!settings.accountCreatedAt && username !== 'default') {
      const users = loadUsers();
      const uRec = users?.[username];
      if (uRec?.createdAt || uRec?.consentedAt) {
        settings.accountCreatedAt = uRec.createdAt || uRec.consentedAt;
      }
    }
  } catch (e) {
    console.error(`Error reading settings for ${maskId(username, 'user')}:`, e.message);
  }
  const ksefInvoicesPath = path.join(__dirname, 'data', username, 'invoices');
  let parsedDocsUpdated = false;

  const autoCategorizeExpense = (seller = '', description = '', items = []) => {
    const itemTexts = (items || []).map(i => `${i.name || ''} ${i.pkwiu || ''} ${i.cn || ''} ${i.gtu || ''}`).join(' ');
    const text = `${seller} ${description} ${itemTexts}`.toLowerCase();

    if (/\b(paliwo|diesel|\bon\b|pb95|pb98|lpg|benzyna|orlen|shell|bp|circle k|moya|stacja paliw|autostrad|viatoll|e-toll|parking|myjnia|opon|wulkanizacja|warsztat samochodowy|serwis pojazdu|serwis samochodowy|mechanik|naprawa pojazd|wymiana oleju|części samochodow|części używane|auto części|motoryzacj|klocki|tarcze|amortyzator|filtr oleju|filtr powietrza|akumulator|stacja kontroli pojazd|przegląd technicz|geometri)\b/i.test(text)) {
      return 'Car';
    }
    if (/\b(telecom|orange|play|plus|t-mobile|tmobile|p4|polkomtel|netia|upc|vectra|światłowód|abonament tel|gsm|energia|pge|tauron|energa|enea|gaz|pgnig|woda|ścieki|czynsz)\b/i.test(text)) {
      return 'Utilities';
    }
    if (/\b(software|cloud|hosting|google|aws|azure|github|jetbrains|adobe|domain|domena|serwer|subskrypcja|saas|licencja|chatgpt|openai|cursor|atlassian|slack|zoom|figma|canva|naffy|kis list|apple\.com\/bill|itunes)\b/i.test(text)) {
      return 'Software';
    }
    if (/gtu_06/i.test(text) || /\b(laptop|macbook|monitor|komputer|smartfon|telefon|hardware|elektronika|drukarka|klawiatura|mysz|dysk|hdd|ssd|sata|nvme|toshiba|seagate|kabel|przew[oó]d|rj45|lan|ethernet|hdmi|displayport|usb|hub|adapter|przej[sś]ci[oó]wka|sieciow|switch|router|nas|ups|ram|zasilacz|ugreen|iserwis|camcam|reagle|atmar|sprz[eę]t|filmow|kamera|aparat|obiektyw|mikrofon|oświetlenie)\b/i.test(text)) {
      return 'Equipment';
    }
    if (/\b(biur|papier|toner|artykuły biurowe|druk|segregator|leroy|castorama|ikea|decostreet|mood nook|materiały biurowe|uchwyt|panel|wykończeniowe|meble)\b/i.test(text)) {
      return 'Office';
    }
    if (/\b(szkoleni|kurs|zarabiaj więcej|biznes architekta|doradztwo|konsultacje|księgowość|prawn|tłumaczenie|podwykonawstwo|b2b|audyt|predom|naprawa ekspresu|serwis ekspresu|kurier|dpd|inpost|paczkomat|dhl|fedex|poczta polska|pkp|intercity|bilet kolejowy)\b/i.test(text)) {
      return 'Services';
    }
    if (/\b(reklama|marketing|google ads|facebook ads|meta ads|kampania|seo|pozycjonowanie|ulotki|wizytówki|grafika)\b/i.test(text)) {
      return 'Marketing';
    }
    return 'Other';
  };

  // Check PDF/XML existence and parse missing details for KSeF XMLs recursively
  const finalDocs = parsedDocs.map(d => {
    let pdfExists = false;
    if (d.filename) {
      if (d.filename.endsWith('.pdf')) {
        const filePath = findFileRecursively(invoicesPath, d.filename);
        pdfExists = filePath ? true : false;
      } else if (d.filename.endsWith('.xml')) {
        let filePath = findFileRecursively(invoicesPath, d.filename);
        if (!filePath) {
          filePath = findFileRecursively(ksefInvoicesPath, d.filename);
        }
        pdfExists = filePath ? true : false;

        // On-the-fly backfill of payment status & line item calculations for previously synced XML files
        const needsBackfill = d.isPaid === undefined || (d.isPaid && !d.paymentTimestamp) || !d.items || d.items.some(item => item.grossUnitPrice === undefined || item.netAmount === null || item.netAmount === undefined);
        if (filePath && fs.existsSync(filePath) && needsBackfill) {
          try {
            const xmlStr = fs.readFileSync(filePath, 'utf8');
            const ksefRef = d.filename.replace(/^ksef_/, '').replace('.xml', '').replace(/_/g, '-');
            const subjectType = (filePath.includes('sales') || filePath.includes('buyer_invoices')) ? 'Subject1' : 'Subject2';
            const parsed = parseKsefXml(xmlStr, ksefRef, subjectType);
            if (parsed) {
              Object.assign(d, parsed);
              parsedDocsUpdated = true;
            }
          } catch (e) {
            console.error(`Error on-the-fly parsing XML payment/item details for ${d.filename}:`, e);
          }
        }
      }
    }

    const isExpense = d.category === 'Accountant Payment' || d.category !== 'Buyer Invoice';
    if (isExpense) {
      // Auto-categorize unclassified expense
      if (!d.expense_category || d.expense_category === 'Other' || d.category === 'Accountant Payment') {
        const derivedCat = autoCategorizeExpense(d.seller, d.description, d.items || d.richData?.items);
        if (derivedCat && derivedCat !== 'Other') {
          d.expense_category = derivedCat;
          d.category = derivedCat;
          parsedDocsUpdated = true;
        }
      }
    }

    // Clear any legacy global 'auto_billing' flag so only strict KSeF XML, user-selected Prepaid Sellers, or pre-signup closed months apply
    if (d.paymentSource === 'auto_billing') {
      d.isPaid = false;
      d.paymentDate = null;
      d.paymentTimestamp = null;
      d.paymentSource = null;
      d.paidAmount = 0;
      if (d.richData && typeof d.richData === 'object') {
        d.richData.isPaid = false;
        d.richData.paymentDate = null;
        d.richData.paymentTimestamp = null;
        d.richData.paymentSource = null;
        d.richData.paidAmount = 0;
      }
      parsedDocsUpdated = true;
    }

    // Apply user-configured Prepaid Seller rules (Rule A) + pre-signup closed historical months (Rule B)
    if ((d.source === 'ksef' || d.ksef_ref) && !d.isPaid && !d.paymentSource) {
      const docDateStr = String(d.date_delivery || d.date_issued || '').slice(0, 10);
      const docMonthStr = docDateStr.slice(0, 7);
      const matchedPrepaidSeller = isExpense && isSellerPrepaid(d, settings.prepaidSellers);
      const isPreSignupClosedMonth = Boolean(
        settings.accountCreatedAt &&
        /^\d{4}-\d{2}$/.test(docMonthStr) &&
        isObligationSettled(docMonthStr, 'vat', settings)
      );
      if (matchedPrepaidSeller || isPreSignupClosedMonth) {
        d.isPaid = true;
        d.paymentDate = docDateStr;
        d.paymentTimestamp = docDateStr ? `${docDateStr} 00:00:00` : '';
        d.paymentSource = matchedPrepaidSeller ? 'prepaid_seller' : 'historical_baseline';
        d.paidAmount = d.gross_amount || 0;
        if (d.richData && typeof d.richData === 'object') {
          d.richData.isPaid = true;
          d.richData.paymentDate = d.paymentDate;
          d.richData.paymentTimestamp = d.paymentTimestamp;
          d.richData.paymentSource = d.paymentSource;
          d.richData.paidAmount = d.paidAmount;
        }
        parsedDocsUpdated = true;
      }
    }
    // If user later removed a seller from prepaidSellers, revert non-historical 'prepaid_seller' auto-marks cleanly
    if (d.paymentSource === 'prepaid_seller' && !isSellerPrepaid(d, settings.prepaidSellers)) {
      const docDateStr = String(d.date_delivery || d.date_issued || '').slice(0, 10);
      const docMonthStr = docDateStr.slice(0, 7);
      const stillClosedHistorical = Boolean(
        settings.accountCreatedAt &&
        /^\d{4}-\d{2}$/.test(docMonthStr) &&
        isObligationSettled(docMonthStr, 'vat', settings)
      );
      if (stillClosedHistorical) {
        d.paymentSource = 'historical_baseline';
      } else {
        d.isPaid = false;
        d.paymentDate = null;
        d.paymentTimestamp = null;
        d.paymentSource = null;
        d.paidAmount = 0;
        if (d.richData && typeof d.richData === 'object') {
          d.richData.isPaid = false;
          d.richData.paymentDate = null;
          d.richData.paymentTimestamp = null;
          d.richData.paymentSource = null;
          d.richData.paidAmount = 0;
        }
      }
      parsedDocsUpdated = true;
    }

    return {
      ...d,
      pdfExists
    };
  }).filter(d => {
    if (d.category === 'Buyer Invoice') return true;
    const invNumClean = String(d.invoice_num || '').trim();
    const hasSeller = Boolean(String(d.seller || '').trim());
    return hasSeller || (invNumClean && !/^nr:?$/i.test(invNumClean));
  });

  if (parsedDocsUpdated) {
    try {
      writeEncryptedJsonFile(jsonPath, parsedDocs);
      console.log(`[Backend] Saved backfilled KSeF XML payment status to parsed_data.json`);
    } catch (saveErr) {
      console.error('Failed to save backfilled parsed_data.json:', saveErr);
    }
  }

  const websiteSuffix = settings?.website ? `_${settings.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : '';
  createdInvoices.forEach(createdInv => {
    const filename = createdInv.filename || `${createdInv.invoiceNumber.replace(/\//g, '_')}${websiteSuffix}.pdf`;
    const pdfPath = path.join(salesDir, filename);
    const pdfExists = fs.existsSync(pdfPath);

    const parsedIdx = finalDocs.findIndex(d => d.invoice_num === createdInv.invoiceNumber && d.category === 'Buyer Invoice');

    if (parsedIdx !== -1) {
      // Prioritize local created invoice over KSeF raw records but keep KSeF metadata
      const ksefRecord = finalDocs[parsedIdx];
      finalDocs[parsedIdx] = {
        filename: (ksefRecord.filename && ksefRecord.filename.endsWith('.xml')) ? ksefRecord.filename : filename,
        category: 'Buyer Invoice',
        invoice_num: createdInv.invoiceNumber,
        date_issued: ksefRecord.date_issued || createdInv.issueDate,
        date_delivery: ksefRecord.date_delivery || createdInv.saleDate || createdInv.issueDate,
        seller: settings.companyName || 'Your Company',
        buyer: createdInv.buyer?.name || '',
        buyer_nip: createdInv.buyer?.nip || '',
        buyer_address: createdInv.buyer?.address || '',
        description: createdInv.items?.[0]?.name || 'Services',
        currency: createdInv.currency || 'PLN',
        gross_amount: createdInv.summary?.gross || 0.0,
        gross_amount_pln: createdInv.summaryPln?.gross || createdInv.summary?.gross || 0.0,
        net_val: createdInv.summary?.net || 0.0,
        vat_val: createdInv.summary?.net && createdInv.summary?.gross ? (createdInv.summary.gross - createdInv.summary.net) : 0.0,
        net_pln: createdInv.summaryPln?.net || createdInv.summary?.net || 0.0,
        vat_pln: createdInv.summaryPln?.net && createdInv.summaryPln?.gross ? (createdInv.summaryPln.gross - createdInv.summaryPln.net) : 0.0,
        year: createdInv.issueDate?.split('-')?.[0] || '2026',
        month: createdInv.issueDate?.split('-')?.[1] || '01',
        month_key: `${createdInv.issueDate?.split('-')?.[0] || '2026'}-${createdInv.issueDate?.split('-')?.[1] || '01'}`,
        ksef_ref: ksefRecord.ksef_ref,
        invoice_type: ksefRecord.invoice_type || createdInv.invoiceType || 'VAT',
        source: ksefRecord.source || 'created',
        isPaid: createdInv.isPaid !== undefined ? createdInv.isPaid : false,
        richData: {
          ...createdInv,
          ksefStatus: ksefRecord.richData?.ksefStatus || ksefRecord.ksefStatus || 'sent',
          ksefNumber: ksefRecord.ksef_ref || ksefRecord.richData?.ksefNumber,
          isSendKsef: true
        },
        pdfExists: pdfExists
      };
    } else {
      // PDF file is missing on disk. Construct fallback mapped document.
      const parseDate = (dStr) => {
        if (!dStr) return '';
        const clean = String(dStr).trim().split('T')[0].split(' ')[0].replace(/[/.]/g, '-');
        const p = clean.split('-');
        if (p.length === 3) {
          if (p[0].length === 4) return `${p[0]}-${p[1].padStart(2, '0')}-${p[2].padStart(2, '0')}`;
          if (p[2].length === 4) return `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
        }
        return clean;
      };

      const dateIssued = parseDate(createdInv.issueDate);
      const year = createdInv.issueDate?.split('-')?.[0] || '2026';
      const month = createdInv.issueDate?.split('-')?.[1] || '01';

      const mockDoc = {
        filename,
        category: 'Buyer Invoice',
        invoice_num: createdInv.invoiceNumber,
        date_issued: dateIssued,
        date_delivery: parseDate(createdInv.saleDate) || dateIssued,
        seller: settings.companyName || 'Your Company',
        buyer: createdInv.buyer?.name || '',
        buyer_nip: createdInv.buyer?.nip || '',
        buyer_address: createdInv.buyer?.address || '',
        description: createdInv.items?.[0]?.name || 'Services',
        currency: createdInv.currency || 'PLN',
        gross_amount: createdInv.summary?.gross || 0.0,
        gross_amount_pln: createdInv.summaryPln?.gross || createdInv.summary?.gross || 0.0,
        net_val: createdInv.summary?.net || 0.0,
        vat_val: createdInv.summary?.vat || 0.0,
        net_pln: createdInv.summaryPln?.net || createdInv.summary?.net || 0.0,
        vat_pln: createdInv.summaryPln?.vat || createdInv.summary?.vat || 0.0,
        year,
        month,
        month_key: `${year}-${month}`,
        isPaid: createdInv.isPaid !== undefined ? createdInv.isPaid : false,
        richData: createdInv,
        pdfExists: pdfExists
      };
      finalDocs.push(mockDoc);
    }
  });

  const statusPath = getUserPaymentStatusPath(req);
  let statuses = {};
  if (fs.existsSync(statusPath)) {
    try {
      statuses = readEncryptedJsonForUpdate(statusPath, {}) || {};
    } catch {
      return res.status(500).json({ error: 'Failed to read payment statuses.' });
    }
  }

  const mergedDocs = finalDocs.map(d => {
    const paymentKey = getCanonicalPaymentKey(d);
    const statusData = lookupPaymentStatusEntry(statuses, d) || {};
    const isPaid = statusData.isPaid !== undefined ? statusData.isPaid : (d.isPaid !== undefined ? d.isPaid : false);
    const paymentSource = (statusData.isPaid && statusData.paymentSource) 
      ? statusData.paymentSource 
      : (d.isPaid ? (d.paymentSource || 'ksef') : (statusData.isPaid ? 'manual' : null));

    return {
      ...d,
      paymentKey,
      isPaid,
      paymentDate: statusData.paymentDate || d.paymentDate || null,
      paymentTimestamp: statusData.paymentTimestamp || d.paymentTimestamp || d.richData?.paymentTimestamp || null,
      paymentSource,
      paidAmount: statusData.paidAmount || d.paidAmount || null,
      splitPayment: d.splitPayment || d.richData?.splitPayment || false,
      cashAccounting: d.cashAccounting || d.richData?.cashAccounting || false,
      selfBilling: d.selfBilling || d.richData?.selfBilling || false,
      reverseCharge: d.reverseCharge || d.richData?.reverseCharge || false,
      vatExempt: d.vatExempt || d.richData?.vatExempt || false,
      emailSentDate: statusData.emailSentDate || d.richData?.emailSentDate || null,
      reminderSentDate: statusData.reminderSentDate || d.richData?.reminderSentDate || null,
      callSentDate: statusData.callSentDate || d.richData?.callSentDate || null,
      thankYouSentDate: statusData.thankYouSentDate || d.richData?.thankYouSentDate || null,
      history: statusData.history || (d.richData?.history || [])
    };
  });

  // Automated counterparty CRM registration from KSeF XML metadata (fail-closed P0-06)
  try {
    const customPartnersPath = resolveSafePath(__dirname, `custom_partners_${username}.json`);
    const existingPartners = readEncryptedJsonForUpdate(customPartnersPath, []) || [];
    let partnersAdded = false;
    mergedDocs.forEach(d => {
      const isSales = d.category === 'Buyer Invoice';
      const pNip = (isSales ? d.buyer_nip : d.seller_nip || d.seller?.nip || '')?.replace(/\D/g, '');
      const pName = (isSales ? d.buyer : d.seller || d.sellerName || '')?.trim();
      const pAddress = isSales ? d.buyer_address : d.seller_address;
      const pEmail = isSales ? d.buyer_email : d.seller_email;
      const pBank = d.bank_account || d.richData?.bankAccount || '';
      const pSwift = d.swift || d.richData?.swift || '';

      if (pNip && pNip.length >= 10 && pName && pName !== 'Unknown Seller' && pName !== 'Unknown Buyer' && pName !== 'Your Company') {
        const alreadyExists = existingPartners.some(p => (p.nip || '').replace(/\D/g, '') === pNip || (p.name || '').trim().toLowerCase() === pName.toLowerCase());
        if (!alreadyExists) {
          existingPartners.push({
            name: pName,
            nip: pNip,
            address: pAddress || '',
            email: pEmail || '',
            bankAccount: pBank || '',
            swift: pSwift || '',
            source: 'ksef',
            addedAt: new Date().toISOString()
          });
          partnersAdded = true;
        }
      }
    });
    if (partnersAdded) {
      writeEncryptedJsonFile(customPartnersPath, existingPartners);
      console.log(`[AutoCRM] Automatically registered new counterparties from KSeF for ${maskId(username, 'user')}`);
    }
  } catch (crmErr) {
    console.error('[AutoCRM] Error auto-registering partners from KSeF:', crmErr);
  }

  res.json(mergedDocs);
});

// POST endpoint to trigger PDF parsing and reload data (P3-09: isolated 0700 temp directory + fail-closed merge)
app.post('/api/refresh', (req, res) => {
  const pythonExecutable = path.join(__dirname, '.venv', 'bin', 'python');
  const scriptPath = path.join(__dirname, 'parse_pdfs.py');
  const invoicesPath = getUserInvoicesPath(req);
  const parsedDataPath = getUserParsedDataPath(req);
  
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-parse-'));
  fs.chmodSync(tmpDir, 0o700);
  const tempParsedPath = path.join(tmpDir, 'parsed.json');
  execFile(pythonExecutable, [scriptPath, invoicesPath, tempParsedPath], (error) => {
    try {
      if (error) {
        console.error(`Error executing parser script: ${error.message}`);
        return res.status(500).json({ error: 'Failed to parse invoices and payments.' });
      }
      const pdfDocs = fs.existsSync(tempParsedPath) ? JSON.parse(fs.readFileSync(tempParsedPath, 'utf8')) : [];
      const mergedDocs = patchEncryptedJsonFile(parsedDataPath, [], (existing) => {
        const currentDocs = Array.isArray(existing) ? [...existing] : [];
        pdfDocs.forEach(p => {
          if (!p || !p.invoice_num) return;
          const matchIdx = currentDocs.findIndex(c => c.filename === p.filename || (c.invoice_num === p.invoice_num && c.category === p.category));
          if (matchIdx !== -1) {
            currentDocs[matchIdx] = { ...currentDocs[matchIdx], ...p };
          } else {
            currentDocs.push(p);
          }
        });
        return currentDocs;
      });
      res.json({ success: true, data: mergedDocs });
    } catch (mergeErr) {
      console.error('Error merging parsed docs:', mergeErr);
      res.status(500).json({ error: 'Failed to process newly parsed data.' });
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  });
});

// ─── KSeF Sync Endpoints ────────────────────────────────────────────────────

// ─── Shared NIP XML Vault (Zero-Quota Recovery After Account/Data Reset) ───────
// Security: ONLY accessed after strict NIP ownership verification via Profil Zaufany or live-verified KSeF Token.

function getNipVaultDir(nip, typeFolder) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  if (!/^\d{10}$/.test(cleanNip)) return null;
  if (typeFolder !== 'sales' && typeFolder !== 'expenses') return null;
  return resolveSafePath(__dirname, 'data', '_nip_vault', cleanNip, typeFolder);
}

function getNipSyncStatePath(nip) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  if (!/^\d{10}$/.test(cleanNip)) return null;
  return resolveSafePath(__dirname, 'data', '_nip_vault', cleanNip, 'sync_state.json');
}

function readNipSyncState(nip) {
  const statePath = getNipSyncStatePath(nip);
  if (!statePath || !fs.existsSync(statePath)) return {};
  try {
    return readEncryptedJsonFile(statePath, {}) || {};
  } catch {
    return {};
  }
}

function writeNipSyncState(nip, patch) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  const statePath = getNipSyncStatePath(cleanNip);
  if (!statePath) return;
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    patchEncryptedJsonFile(statePath, {}, (prev) => ({ ...(prev && typeof prev === 'object' ? prev : {}), nip: cleanNip, ...patch }));
  } catch (err) {
    console.warn(`[KSeF NIP SyncState] Write failed for ${maskNip(cleanNip)}:`, err.message);
  }
}

function archiveToNipVault(nip, typeFolder, filename, rawXml, env = 'prod') {
  if (env !== 'prod') return;
  if (!rawXml || !filename) return;
  const vaultDir = getNipVaultDir(nip, typeFolder);
  if (!vaultDir) return;
  try {
    fs.mkdirSync(vaultDir, { recursive: true });
    const safeName = path.basename(filename);
    fs.writeFileSync(path.join(vaultDir, safeName), rawXml, 'utf8');
  } catch (err) {
    console.warn(`[KSeF NIP Vault] Archive failed for ${maskNip(nip)}:`, err.message);
  }
}

function hasVerifiedNipVaultGrant(username, settings, cleanNip) {
  if (!username || !/^\d{10}$/.test(cleanNip) || !settings) return false;
  const grant = settings.ksefVaultGrant;
  if (
    grant &&
    typeof grant === 'object' &&
    String(grant.nip || '').replace(/\D/g, '') === cleanNip &&
    (grant.method === 'profil_zaufany' || grant.method === 'ksef_token') &&
    Boolean(grant.verifiedAt)
  ) {
    return true;
  }
  // Safe migration path for pre-hotfix Profil Zaufany users: require MF authRef + signed XAdES XML on disk matching NIP
  if (
    Boolean(settings.ksefAuthRef) &&
    settings.ksefVerifiedMethod === 'profil_zaufany' &&
    String(settings.ksefVerifiedNip || '').replace(/\D/g, '') === cleanNip
  ) {
    try {
      const signedXmlPath = resolveSafePath(path.join(__dirname, '..', 'invoices', 'users'), username, 'ksef_auth_signed.xml');
      if (fs.existsSync(signedXmlPath)) {
        const xmlText = fs.readFileSync(signedXmlPath, 'utf8');
        if (xmlText.includes(`<Nip>${cleanNip}</Nip>`)) return true;
      }
    } catch {}
  }
  return false;
}

function restoreFromNipVault(username, nip, env = 'prod') {
  if (env !== 'prod') return 0;
  const cleanNip = String(nip || '').replace(/\D/g, '');
  if (!/^\d{10}$/.test(cleanNip) || !username) return 0;

  const parsedDataPath = resolveSafePath(__dirname, `parsed_data_${username}.json`);
  const docs = readEncryptedJsonForUpdate(parsedDataPath, []) || [];
  // Compare canonical refs: vault files are named ksef_<nip>_<date>_<hash>_<cc>.xml, records hold the dashed MF number
  const existingRefs = new Set();
  for (const d of docs) {
    if (d.ksef_ref) existingRefs.add(ksefRefKey(d.ksef_ref));
    if (d.ksefNumber) existingRefs.add(ksefRefKey(d.ksefNumber));
  }

  let restoredCount = 0;
  const restoredDocs = [];
  for (const [typeFolder, subjectType] of [['sales', 'Subject1'], ['expenses', 'Subject2']]) {
    const vaultDir = getNipVaultDir(cleanNip, typeFolder);
    if (!vaultDir || !fs.existsSync(vaultDir)) continue;
    const userXmlDir = resolveSafePath(__dirname, 'data', username, 'invoices', typeFolder, 'ksef_xmls');
    fs.mkdirSync(userXmlDir, { recursive: true });

    const files = fs.readdirSync(vaultDir).filter(f => f.endsWith('.xml'));
    for (const file of files) {
      const ref = canonicalKsefRef(file);
      if (existingRefs.has(ksefRefKey(ref))) continue;

      try {
        const xmlStr = fs.readFileSync(path.join(vaultDir, file), 'utf8');
        const userXmlPath = path.join(userXmlDir, file);
        if (!fs.existsSync(userXmlPath)) fs.writeFileSync(userXmlPath, xmlStr, 'utf8');
        const parsed = parseKsefXml(xmlStr, ref, subjectType);
        if (parsed) {
          const cleanRecord = { ...parsed };
          delete cleanRecord.rawXml;
          restoredDocs.push(cleanRecord);
          existingRefs.add(ksefRefKey(ref));
          restoredCount++;
        }
      } catch (e) {
        console.warn(`[KSeF NIP Vault] Restore skipped ${file}:`, e.message);
      }
    }
  }

  if (restoredCount > 0) {
    patchEncryptedJsonFile(parsedDataPath, [], (latest) => {
      const base = Array.isArray(latest) ? [...latest] : [];
      const seen = new Set(base.map(d => d.ksef_ref || d.ksefNumber).filter(Boolean).map(ksefRefKey));
      for (const rec of restoredDocs) {
        if (!seen.has(ksefRefKey(rec.ksef_ref))) base.push(rec);
      }
      return base;
    });
    console.log(`[KSeF NIP Vault] Restored ${restoredCount} verified ${maskNip(cleanNip)} documents to ${maskId(username, 'user')} (0 KSeF API calls).`);
  }
  return restoredCount;
}

// ─── KSeF Profil Zaufany / XAdES Authorization Endpoints ──────────────────────
app.get('/api/ksef/challenge-xml', async (req, res) => {
  const username = getReqUsername(req);
  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  const requestedNip = String(req.query.nip || '').replace(/[^0-9]/g, '');
  let userNip = requestedNip;
  let ksefEnv = process.env.NODE_ENV === 'test' ? String(req.query.env || 'prod').trim() : 'prod';

  if (fs.existsSync(settingsPath)) {
    try {
      const s = readEncryptedJsonFile(settingsPath, {}) || {};
      const savedNip = String(s.nip || '').replace(/[^0-9]/g, '');
      // The signed-XML upload is checked against the saved NIP, so build the challenge for that NIP too.
      // A different NIP from the browser would produce a file that is rejected only after the user has signed it.
      if (/^\d{10}$/.test(savedNip)) {
        if (requestedNip && requestedNip !== savedNip) {
          console.warn(`[KSeF Challenge] NIP mismatch user=${maskId(username)} requested=${maskNip(requestedNip)} saved=${maskNip(savedNip)}`);
          return res.status(409).json({
            code: 'KSEF_NIP_MISMATCH',
            error: `NIP ${requestedNip} differs from the NIP saved in Settings (${savedNip}). Save the correct company NIP in Settings, then download the challenge again.`
          });
        }
        userNip = savedNip;
      }
      if (!ksefEnv) ksefEnv = s.ksefEnv || 'prod';
    } catch {}
  }
  if (!['prod', 'test', 'demo'].includes(ksefEnv)) ksefEnv = 'prod';

  if (!userNip || userNip.length !== 10) {
    return res.status(400).json({ error: 'Valid 10-digit NIP is required to generate KSeF challenge.' });
  }

  try {
    const challengeRes = await getChallenge(ksefEnv);
    const challenge = challengeRes?.challenge;
    if (!challenge) {
      throw new Error('Ministry of Finance KSeF API did not return a challenge string.');
    }

    const xmlContent = buildAuthTokenRequestXml({ challenge, nip: userNip });
    const timestamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
    const filename = `wyzwanie_autoryzacyjne_ksef_${userNip}_${timestamp}.xml`;

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(xmlContent);
  } catch (err) {
    console.error('[KSeF Challenge Error]:', err.message);
    res.status(502).json({
      error: `Failed to obtain live KSeF challenge from Ministry of Finance (${ksefEnv}): ${err.message}`
    });
  }
});

app.post('/api/ksef/upload-signed', async (req, res) => {
  const username = getReqUsername(req);
  const rawXml = req.body?.xmlContent || req.body?.xml;

  if (!rawXml || typeof rawXml !== 'string') {
    return res.status(400).json({ error: 'Signed XML content is required.' });
  }

  const xmlContent = rawXml.replace(/^\uFEFF/, '');

  try {
    const { XMLParser } = await import('fast-xml-parser');
    const parser = new XMLParser({
      ignoreAttributes: false,
      removeNSPrefix: true,
      parseTagValue: false
    });
    const parsed = parser.parse(xmlContent);

    // Support both enveloped (<AuthTokenRequest><Signature/></AuthTokenRequest>) and enveloping (<Signature><Object><AuthTokenRequest/></Object></Signature>)
    const authObj = parsed.AuthTokenRequest
      || parsed.Signature?.Object?.AuthTokenRequest
      || (Array.isArray(parsed.Signature?.Object) ? parsed.Signature.Object.find(o => o?.AuthTokenRequest)?.AuthTokenRequest : null)
      || {};
    const sigObj = parsed.AuthTokenRequest?.Signature || parsed.Signature || {};

    const challenge = String(authObj.Challenge || '');
    const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
    const currentSettings = readEncryptedJsonForUpdate(settingsPath, {}) || {};

    const signedNip = String(authObj.ContextIdentifier?.Nip || '').replace(/\D/g, '');
    const cleanExistingNip = String(currentSettings.nip || '').replace(/\D/g, '');
    const hasSignature = Boolean(sigObj.SignatureValue);
    if (!hasSignature || !/^\d{10}$/.test(signedNip)) {
      console.warn(`[KSeF Signed XML] rejected: missing signature or NIP user=${maskId(username)} hasSignature=${hasSignature}`);
      return res.status(400).json({ error: 'Valid Profil Zaufany XAdES signature with embedded 10-digit ContextIdentifier NIP is required.' });
    }
    if (/^\d{10}$/.test(cleanExistingNip) && cleanExistingNip !== signedNip) {
      console.warn(`[KSeF Signed XML] rejected: NIP mismatch user=${maskId(username)} signed=${maskNip(signedNip)} saved=${maskNip(cleanExistingNip)}`);
      return res.status(403).json({
        error: `Signed XML NIP (${signedNip}) does not match configured company NIP (${cleanExistingNip}).`
      });
    }
    const nip = signedNip;

    const ksefEnv = process.env.NODE_ENV === 'test' && ['prod', 'test', 'demo'].includes(req.body?.env)
      ? req.body.env
      : 'prod';

    // Submit directly to live Ministry of Finance KSeF 2.0 XAdES endpoint & auto-mint permanent encrypted token
    const mfAuth = await authorizeXadesAndMintToken({
      signedXml: xmlContent,
      env: ksefEnv
    });
    if (!mfAuth.authenticatedNip || mfAuth.authenticatedNip !== nip) {
      console.warn(
        `[KSeF Signed XML Vault Denied] user=${maskId(username)} xmlNip=${maskNip(nip)} mfNip=${maskNip(mfAuth.authenticatedNip)} authRef=${mfAuth.authReferenceNumber || ''}`
      );
      return res.status(403).json({
        error: mfAuth.authenticatedNip
          ? `Authenticated MF context NIP (${mfAuth.authenticatedNip}) does not match signed XML NIP (${nip}).`
          : 'Ministry of Finance response did not verify authenticated NIP context; vault access denied.'
      });
    }

    const qualifyingProps = sigObj.Object?.QualifyingProperties
      || (Array.isArray(sigObj.Object) ? sigObj.Object.find(o => o?.QualifyingProperties)?.QualifyingProperties : null)
      || {};
    const signedSigProps = qualifyingProps.SignedProperties?.SignedSignatureProperties || {};
    const daneOsoby = signedSigProps.SignerRole?.ClaimedRoles?.ClaimedRole?.PodpisZP?.DaneZP?.DaneZPOsobyFizycznej || {};

    let nazwisko = '';
    if (typeof daneOsoby.Nazwisko === 'object' && daneOsoby.Nazwisko !== null) {
      nazwisko = daneOsoby.Nazwisko['#text'] || '';
    } else {
      nazwisko = daneOsoby.Nazwisko || '';
    }

    const imie = daneOsoby.Imie || '';
    const pesel = String(daneOsoby.PESEL || '');
    const epuap = daneOsoby.IdKontaUzytkownikaEpuap || '';
    const idZaufanegoProfilu = String(daneOsoby.IdZaufanegoProfilu || '');
    const signingTime = signedSigProps.SigningTime || new Date().toISOString();

    let validUntil = '';
    const certBase64 = sigObj.KeyInfo?.X509Data?.X509Certificate;
    if (certBase64) {
      try {
        const firstCert = Array.isArray(certBase64) ? certBase64[0] : certBase64;
        const certDer = Buffer.from(String(firstCert).replace(/\s+/g, ''), 'base64');
        const x509 = new crypto.X509Certificate(certDer);
        if (x509.validTo) {
          validUntil = new Date(x509.validTo).toISOString().slice(0, 10);
        }
      } catch (certErr) {
        console.warn('[X509 Cert Parse Warn]:', certErr.message);
      }
    }
    if (!validUntil && mfAuth.refreshValidUntil) {
      validUntil = String(mfAuth.refreshValidUntil).slice(0, 10);
    }

    const signerFullName = [imie, nazwisko].filter(Boolean).join(' ') || '';
    const existingValidToken = currentSettings.ksefToken && !String(currentSettings.ksefToken).startsWith('ksef_session_')
      ? currentSettings.ksefToken
      : '';
    const activeKsefToken = mfAuth.ksefToken || existingValidToken;

    const verifiedAtIso = new Date().toISOString();
    const updatedSettings = patchEncryptedJsonFile(settingsPath, {}, (latest = {}) => ({
      ...latest,
      nip: nip || latest.nip,
      ksefEnv,
      ksefToken: mfAuth.ksefToken || (latest.ksefToken && !String(latest.ksefToken).startsWith('ksef_session_') ? latest.ksefToken : activeKsefToken),
      ksefTokenRef: mfAuth.ksefTokenRef || latest.ksefTokenRef || '',
      ksefRefreshToken: mfAuth.refreshToken || '',
      ksefRefreshValidUntil: mfAuth.refreshValidUntil || '',
      ksefAuthRef: mfAuth.authReferenceNumber || '',
      ksefConnected: true,
      ksefAuthType: 'profil_zaufany',
      ksefVerifiedMethod: 'profil_zaufany',
      ksefVerifiedNip: nip,
      ksefVerifiedAt: verifiedAtIso,
      ksefVaultGrant: {
        nip,
        method: 'profil_zaufany',
        mfAuthRef: mfAuth.authReferenceNumber || '',
        verifiedAt: verifiedAtIso
      },
      ksefSessionActive: true,
      autoKsefSync: true,
      ksefSignerName: signerFullName || latest.companyName || username,
      ksefSignerPesel: pesel || latest.pesel || '',
      ksefSignerEpuap: epuap || '',
      ksefIdZaufanegoProfilu: idZaufanegoProfilu || '',
      ksefSigningTime: signingTime,
      ksefValidUntil: validUntil,
      ksefCertificateType: mfAuth.authenticationMethodInfo?.displayName || 'Profil Zaufany / XAdES (Ministerstwo Finansów KSeF 2.0)',
      ksefPermissions: [
        'InvoiceRead (przeglądanie faktur)',
        'InvoiceWrite (wystawianie faktur)'
      ],
      ...(signerFullName ? { ownerName: signerFullName } : {}),
      ...(pesel ? { pesel } : {})
    }));

    const userDir = getUserInvoicesPath(req);
    fs.writeFileSync(path.join(userDir, 'ksef_auth_signed.xml'), xmlContent, 'utf8');

    const restoredCount = restoreFromNipVault(username, nip, ksefEnv);
    const safeSettings = maskSettingsSecrets(updatedSettings);

    res.json({
      success: true,
      restoredCount,
      tokenMinted: Boolean(mfAuth.ksefToken),
      message: restoredCount > 0
        ? `KSeF 2.0 verified with Ministry of Finance via Profil Zaufany and restored ${restoredCount} archived documents!`
        : 'KSeF 2.0 verified with Ministry of Finance via Profil Zaufany!',
      ksefStatus: {
        sessionActive: true,
        authType: 'profil_zaufany',
        verifiedMethod: 'profil_zaufany',
        verifiedNip: nip,
        signerName: updatedSettings.ksefSignerName,
        pesel: updatedSettings.ksefSignerPesel ? `${updatedSettings.ksefSignerPesel.slice(0, 4)}•••••••` : '',
        epuap: updatedSettings.ksefSignerEpuap,
        nip,
        challenge,
        signingTime,
        validUntil: updatedSettings.ksefValidUntil,
        tokenMinted: Boolean(mfAuth.ksefToken),
        permissions: updatedSettings.ksefPermissions
      },
      settings: safeSettings
    });
  } catch (err) {
    console.error('[KSeF Signed XML Upload Error]:', err.message);
    // 21111 = challenge expired (>10 min), already used by an earlier upload, or not from the file that was signed
    if (/\b21111\b/.test(String(err.message))) {
      return res.status(400).json({
        code: 'KSEF_CHALLENGE_INVALID',
        error: 'KSeF 21111: authorization challenge expired (valid 10 minutes) or already used. Download a new challenge file (step 1), sign it on podpis.gov.pl and upload that file.'
      });
    }
    // 502: upstream (Ministry of Finance) failure; 401 is reserved for the app's own session expiry
    res.status(502).json({ error: `Ministry of Finance KSeF authorization failed: ${err.message}` });
  }
});

app.post('/api/ksef/disconnect', (req, res) => {
  const username = getReqUsername(req);
  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  try {
    const updatedSettings = patchEncryptedJsonFile(settingsPath, {}, (currentSettings = {}) => ({
      ...currentSettings,
      ksefToken: '',
      ksefTokenRef: '',
      ksefRefreshToken: '',
      ksefRefreshValidUntil: '',
      ksefConnected: false,
      ksefSessionActive: false,
      ksefVerifiedMethod: '',
      ksefAuthType: '',
      ksefVaultGrant: null
    }));
    res.json({ success: true, settings: maskSettingsSecrets(updatedSettings) });
  } catch {
    res.status(500).json({ error: 'Failed to disconnect KSeF session.' });
  }
});

// Secondary fallback: Verify KSeF Token directly against live MF KSeF API before unlocking NIP vault
app.post('/api/ksef/verify-token', async (req, res) => {
  const username = getReqUsername(req);
  const body = req.body || {};
  const cleanNip = String(body.nip || '').replace(/\D/g, '');
  const rawTokenInput = String(body.token || '').trim();
  const token = rawTokenInput === MASKED_SECRET
    ? resolveUserSecret(req, '', 'ksefToken', '')
    : rawTokenInput;
  const env = process.env.NODE_ENV === 'test' && ['prod', 'test', 'demo'].includes(body.env) ? body.env : 'prod';

  if (!/^\d{10}$/.test(cleanNip) || !token) {
    return res.status(400).json({ error: 'Valid 10-digit NIP and KSeF token are required.' });
  }

  try {
    await verifyKsefTokenOwnership({ nip: cleanNip, token, env });
    const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
    const verifiedAtIso = new Date().toISOString();
    const updatedSettings = patchEncryptedJsonFile(settingsPath, {}, (currentSettings = {}) => ({
      ...currentSettings,
      nip: cleanNip,
      ksefToken: token,
      ksefEnv: env,
      ksefConnected: true,
      ksefAuthType: 'ksef_token',
      ksefVerifiedMethod: 'ksef_token',
      ksefVerifiedNip: cleanNip,
      ksefVerifiedAt: verifiedAtIso,
      ksefVaultGrant: {
        nip: cleanNip,
        method: 'ksef_token',
        verifiedAt: verifiedAtIso
      },
      ksefSessionActive: true,
      autoKsefSync: true
    }));
    const restoredCount = restoreFromNipVault(username, cleanNip, env);
    res.json({ success: true, verified: true, restoredCount, settings: maskSettingsSecrets(updatedSettings) });
  } catch (err) {
    res.status(401).json({ error: `KSeF token verification failed for NIP ${cleanNip}: ${err.message}` });
  }
});

const inflightKsefSyncs = new Map();

// POST /api/ksef-sync
// Headers: X-User-Username, X-KSeF-Token, X-User-Nip
// Authenticates with KSeF, fetches issued+received invoices, merges into user's parsed_data.
app.post('/api/ksef-sync', async (req, res) => {
  const username  = getReqUsername(req);
  let ksefToken = resolveUserSecret(req, req.headers['x-ksef-token'], 'ksefToken', '');
  let ksefRefreshToken = '';
  let userNip   = req.headers['x-user-nip']      || '';

  // Automatically resolve token, refreshToken, and NIP from stored user settings (stored NIP always overrides X-User-Nip)
  if (username) {
    const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
    if (fs.existsSync(settingsPath)) {
      try {
        const storedSettings = readEncryptedJsonFile(settingsPath, {}) || {};
        if (!ksefToken && storedSettings.ksefToken) ksefToken = storedSettings.ksefToken;
        if (storedSettings.ksefRefreshToken) ksefRefreshToken = storedSettings.ksefRefreshToken;
        if (storedSettings.nip) userNip = storedSettings.nip;
      } catch (e) {}
    }
  }
  if (ksefToken && String(ksefToken).startsWith('ksef_session_')) {
    ksefToken = '';
  }

  if ((!ksefToken && !ksefRefreshToken) || !userNip || !username) {
    return res.json({ skipped: true, reason: 'No KSeF authorization or NIP configured' });
  }

  // Resolve user paths
  const parsedDataPath = path.join(__dirname, `parsed_data_${username}.json`);
  const syncMetaPath   = path.join(__dirname, `ksef_sync_${username}.json`);

  // Load all existing KSeF references from parsed data, created invoices, and physical XML files on disk
  const existingKsefRefsSet = new Set();

  // 1. From parsed_data
  let existingDocs = [];
  if (fs.existsSync(parsedDataPath)) {
    try {
      existingDocs = readEncryptedJsonFile(parsedDataPath, []) || [];
      for (const d of existingDocs) {
        if (d.ksef_ref) existingKsefRefsSet.add(d.ksef_ref);
        if (d.ksefNumber) existingKsefRefsSet.add(d.ksefNumber);
        if (d.richData?.ksefNumber) existingKsefRefsSet.add(d.richData.ksefNumber);
        if (d.richData?.ksef_ref) existingKsefRefsSet.add(d.richData.ksef_ref);
      }
    } catch {}
  }

  // 2. From created invoices
  const createdInvoicesPath = getUserCreatedInvoicesPath(req);
  if (fs.existsSync(createdInvoicesPath)) {
    try {
      const createdInvoices = readEncryptedJsonFile(createdInvoicesPath, []) || [];
      for (const inv of createdInvoices) {
        if (inv.ksefNumber) existingKsefRefsSet.add(inv.ksefNumber);
      }
    } catch {}
  }

  // 3. From physical XML files on disk (sales & expenses)
  const xmlDirs = [
    path.join(__dirname, 'data', username, 'invoices', 'sales', 'ksef_xmls'),
    path.join(__dirname, 'data', username, 'invoices', 'expenses', 'ksef_xmls')
  ];
  for (const dir of xmlDirs) {
    if (fs.existsSync(dir)) {
      try {
        const files = fs.readdirSync(dir).filter(f => f.endsWith('.xml'));
        for (const file of files) {
          const m = file.match(/ksef_([0-9]+)_([0-9]+)_([A-Za-z0-9_]+)\.xml/);
          if (m) {
            existingKsefRefsSet.add(`${m[1]}-${m[2]}-${m[3].replace(/_/g, '-')}`);
          }
          const baseName = file.replace(/\.xml$/i, '');
          if (/^\d{10}-\d{8}-[A-Za-z0-9]+-[A-Za-z0-9]+$/.test(baseName)) {
            existingKsefRefsSet.add(baseName);
          }
        }
      } catch (dirErr) {
        console.warn(`[KSeF] Error scanning XML directory ${dir}:`, dirErr.message);
      }
    }
  }

  const cleanUserNip = String(userNip || '').replace(/[^0-9]/g, '');

  // Load settings to find company openingDate as the fallback dateFrom
  const settingsPath = path.join(__dirname, `settings_${username}.json`);
  let settings = {};
  let openingDate = '';
  if (fs.existsSync(settingsPath)) {
    try {
      settings = readEncryptedJsonFile(settingsPath, {}) || {};
      if (settings.openingDate) {
        openingDate = new Date(settings.openingDate).toISOString();
      }
    } catch {}
  }

  // Only restore from shared NIP vault if user holds a server-verified ksefVaultGrant (or verified pre-hotfix XAdES proof) in prod
  const activeKsefEnv = process.env.NODE_ENV === 'test' ? (settings.ksefEnv || 'prod') : 'prod';
  let vaultRestoredCount = 0;
  if (activeKsefEnv === 'prod' && /^\d{10}$/.test(cleanUserNip) && hasVerifiedNipVaultGrant(username, settings, cleanUserNip)) {
    vaultRestoredCount = restoreFromNipVault(username, cleanUserNip, activeKsefEnv);
    if (vaultRestoredCount > 0 && fs.existsSync(parsedDataPath)) {
      try {
        const refreshed = readEncryptedJsonFile(parsedDataPath, []) || [];
        for (const d of refreshed) {
          if (d.ksef_ref) existingKsefRefsSet.add(d.ksef_ref);
          if (d.ksefNumber) existingKsefRefsSet.add(d.ksefNumber);
        }
      } catch {}
    }
  }

  // Canonical MF form so legacy/underscore refs match what the metadata query returns
  const existingKsefRefs = [...new Set(Array.from(existingKsefRefsSet, canonicalKsefRef))];
  console.log(`[KSeF] Indexed ${existingKsefRefs.length} already-downloaded KSeF references on disk/ledger. These will NEVER be fetched again.`);

  // Determine date range & enforce per-NIP persistent sync_state.json cooldown across logins/reloads
  const forceManual = req.query.force === 'true' || req.body?.force === true;
  const KSEF_COOLDOWN_MS = 15 * 60 * 1000;
  const customSyncFromDate = req.body?.ksefSyncFromDate || req.query?.fromDate || settings.ksefSyncFromDate || '';
  const syncCosts = req.body?.ksefSyncCosts !== undefined ? Boolean(req.body.ksefSyncCosts) : (settings.ksefSyncCosts !== false);
  const syncSales = req.body?.ksefSyncSales !== undefined ? Boolean(req.body.ksefSyncSales) : (settings.ksefSyncSales !== false);

  const nipState = readNipSyncState(cleanUserNip);
  let existingMeta = null;
  if (fs.existsSync(syncMetaPath)) {
    try { existingMeta = readEncryptedJsonFile(syncMetaPath, null); } catch {}
  }

  // 1. Respect active 429/490 rate-limit cooldown stored per NIP
  if (nipState.cooldownUntil) {
    const cooldownMs = new Date(nipState.cooldownUntil).getTime();
    if (!isNaN(cooldownMs) && Date.now() < cooldownMs) {
      return res.json({
        success: true,
        cached: true,
        rateLimited: true,
        synced: existingMeta?.count || nipState.count || 0,
        newSales: existingMeta?.newSales || nipState.newSales || 0,
        newCosts: existingMeta?.newCosts || nipState.newCosts || 0,
        total: existingMeta?.count || nipState.count || 0,
        lastSync: nipState.lastSync || existingMeta?.lastSync || null
      });
    }
  }

  // 2. Enforce 15-minute per-NIP auto-sync cooldown on login/reload (even when ksefSyncFromDate is configured)
  const latestSyncIso = nipState.lastSync || existingMeta?.lastSync || null;
  if (!forceManual && latestSyncIso) {
    const lastMs = new Date(latestSyncIso).getTime();
    if (!isNaN(lastMs) && (Date.now() - lastMs < KSEF_COOLDOWN_MS)) {
      return res.json({
        success: true,
        cached: true,
        synced: existingMeta?.count || nipState.count || 0,
        newSales: existingMeta?.newSales || nipState.newSales || 0,
        newCosts: existingMeta?.newCosts || nipState.newCosts || 0,
        total: existingMeta?.count || nipState.count || 0,
        lastSync: latestSyncIso
      });
    }
  }

  // 3. Smart incremental dateFrom: never re-scan already-synced 2025/historical windows on subsequent syncs
  const defaultDateFrom = customSyncFromDate
    ? new Date(customSyncFromDate).toISOString()
    : (openingDate || new Date(Date.now() - 365 * 86400000).toISOString());

  // Resume only from the per-NIP watermark, which advances solely after a complete sync. The meta lastSync
  // (also written by incomplete / rate-limited runs) drives the cooldown only, never the query window.
  const resumeWatermarkIso = nipState.lastSync || null;
  let dateFrom = defaultDateFrom;
  if (resumeWatermarkIso) {
    const alreadyCoveredFromMs = nipState.syncedFromDate ? new Date(nipState.syncedFromDate).getTime() : NaN;
    const requestedFromMs = new Date(defaultDateFrom).getTime();
    if (!customSyncFromDate || (!isNaN(alreadyCoveredFromMs) && requestedFromMs >= alreadyCoveredFromMs)) {
      // Resume incrementally from lastSync minus 1h overlap instead of re-scanning from openingDate/customSyncFromDate
      const resumeMs = Math.max(0, new Date(resumeWatermarkIso).getTime() - 3600_000);
      dateFrom = new Date(resumeMs).toISOString();
    }
  }
  const dateTo = new Date().toISOString();

  const inflightKey = `${username}:${cleanUserNip}`;
  if (inflightKsefSyncs.has(inflightKey)) {
    try {
      const sharedRes = await inflightKsefSyncs.get(inflightKey);
      return res.json({ ...sharedRes, deduplicatedInflight: true });
    } catch (inflightErr) {
      return res.status(500).json({ error: inflightErr.message });
    }
  }

  const runSyncPromise = (async () => {
    const newRecords = [];
    let saveFailed = false; // a downloaded invoice that could not be stored must be fetched again
    const ksefRecords = await syncKsefInvoices({
      nip: userNip.replace(/[^0-9]/g, ''),
      token: ksefToken,
      refreshToken: ksefRefreshToken,
      dateFrom,
      dateTo,
      existingRefs: existingKsefRefs,
      env: activeKsefEnv,
      geminiApiKey: settings.geminiApiKey || process.env.GEMINI_API_KEY,
      syncCosts,
      syncSales,
      onRecordSynced: (record) => {
        try {
          const r = { ...record };
          delete r.rawXml;
          if (!r.isPaid && r.category !== 'Buyer Invoice' && isSellerPrepaid(r, settings.prepaidSellers)) {
            const docDateStr = String(r.date_delivery || r.date_issued || '').slice(0, 10);
            r.isPaid = true;
            r.paymentDate = docDateStr;
            r.paymentTimestamp = docDateStr ? `${docDateStr} 00:00:00` : '';
            r.paymentSource = 'prepaid_seller';
            r.paidAmount = r.gross_amount || 0;
            if (r.richData && typeof r.richData === 'object') {
              r.richData.isPaid = true;
              r.richData.paymentDate = r.paymentDate;
              r.richData.paymentTimestamp = r.paymentTimestamp;
              r.richData.paymentSource = 'prepaid_seller';
              r.richData.paidAmount = r.paidAmount;
            }
          }

          if (record.rawXml) {
            const typeFolder = r.category === 'Buyer Invoice' ? 'sales' : 'expenses';
            const ksefDir = path.join(__dirname, 'data', username, 'invoices', typeFolder, 'ksef_xmls');
            fs.mkdirSync(ksefDir, { recursive: true });
            const filename = path.basename(r.filename || `${r.ksef_ref}.xml`);
            fs.writeFileSync(resolveSafePath(ksefDir, filename), record.rawXml, 'utf8');
            archiveToNipVault(cleanUserNip, typeFolder, filename, record.rawXml, activeKsefEnv);
          }

          patchEncryptedJsonFile(parsedDataPath, [], (currentDocs) => {
            const docs = Array.isArray(currentDocs) ? [...currentDocs] : [];
            const rSellerNip = String(r.seller_nip || '').replace(/\D/g, '');
            const existingIdx = docs.findIndex(d => {
              if (d.ksef_ref && r.ksef_ref && d.ksef_ref === r.ksef_ref) return true;
              if (d.invoice_num === r.invoice_num && d.category === r.category) {
                const dSellerNip = String(d.seller_nip || '').replace(/\D/g, '');
                if (dSellerNip && rSellerNip && dSellerNip !== rSellerNip) return false;
                return true;
              }
              return false;
            });

            if (existingIdx !== -1) {
              const existing = docs[existingIdx];
              const isCorrection = String(r.invoice_type || '').startsWith('KOR');
              const isExistingBroken = !existing.seller || (!isCorrection && existing.gross_amount === 0);
              const isNewValid = r.seller && (isCorrection || r.gross_amount !== 0);
              if (isExistingBroken || isNewValid) {
                const keepUserCat = existing.expense_category && existing.expense_category !== 'Other' && existing.expense_category !== 'Accountant Payment';
                docs[existingIdx] = {
                  ...existing,
                  ...r,
                  ...(keepUserCat ? { expense_category: existing.expense_category, category: existing.category } : {}),
                  ...(existing.notes !== undefined ? { notes: existing.notes } : {}),
                  ...(existing.vehicleUsage !== undefined ? { vehicleUsage: existing.vehicleUsage } : {}),
                  ...(existing.isCarLeaseOrPurchase !== undefined ? { isCarLeaseOrPurchase: existing.isCarLeaseOrPurchase } : {}),
                  ...(existing.carValuePln !== undefined ? { carValuePln: existing.carValuePln } : {}),
                  ...(existing.isPaid && existing.paymentSource === 'manual' ? {
                    isPaid: existing.isPaid,
                    paymentDate: existing.paymentDate,
                    paymentTimestamp: existing.paymentTimestamp,
                    paymentSource: existing.paymentSource,
                    paidAmount: existing.paidAmount
                  } : {})
                };
                newRecords.push(docs[existingIdx]);
              }
            } else {
              docs.push(r);
              newRecords.push(r);
            }
            return docs;
          });
          console.log(`[KSeF] Incrementally saved and merged: ${r.invoice_num}`);
        } catch (saveErr) {
          saveFailed = true;
          console.error('[KSeF] Incremental save error:', saveErr.message);
        }
      }
    });

    if (/^\d{10}$/.test(cleanUserNip) && !hasVerifiedNipVaultGrant(username, settings, cleanUserNip)) {
      try {
        const verifiedAtIso = new Date().toISOString();
        patchEncryptedJsonFile(settingsPath, {}, (latest = {}) => ({
          ...latest,
          ksefVerifiedNip: cleanUserNip,
          ksefVerifiedMethod: latest.ksefVerifiedMethod || 'ksef_token',
          ksefVerifiedAt: verifiedAtIso,
          ksefVaultGrant: {
            nip: cleanUserNip,
            method: latest.ksefVerifiedMethod || 'ksef_token',
            verifiedAt: verifiedAtIso
          }
        }));
        vaultRestoredCount += restoreFromNipVault(username, cleanUserNip, activeKsefEnv);
      } catch {}
    }

    // Confirm invoices whose send ended "pending_confirmation" (KSeF number not yet assigned at send time)
    try {
      const createdList = fs.existsSync(createdInvoicesPath) ? (readEncryptedJsonForUpdate(createdInvoicesPath, []) || []) : [];
      const pendingInvs = createdList.filter(i => i?.ksefStatus === 'pending_confirmation' && i?.ksefSessionRef);
      for (const pinv of pendingInvs) {
        const chk = await checkKsefSessionInvoice({
          nip: cleanUserNip, token: ksefToken, refreshToken: ksefRefreshToken, sessionRef: pinv.ksefSessionRef, env: activeKsefEnv
        });
        if (!chk.ksefNumber && !chk.rejected) continue;
        const qrHost = activeKsefEnv === 'test' ? 'https://qr-test.ksef.mf.gov.pl' : 'https://qr.ksef.mf.gov.pl';
        patchEncryptedJsonFile(createdInvoicesPath, [], (cur) => (Array.isArray(cur) ? cur : []).map((item) => {
          if (item?.invoiceNumber !== pinv.invoiceNumber || item?.ksefStatus !== 'pending_confirmation') return item;
          if (chk.rejected) return { ...item, ksefStatus: 'failed', ksefError: `KSeF rejected invoice (${chk.rejected.code}): ${chk.rejected.description}` };
          return {
            ...item,
            ksefStatus: 'sent',
            ksefNumber: chk.ksefNumber,
            ksefQrUrl: item.ksefP1Date && item.invoiceHash ? `${qrHost}/invoice/${cleanUserNip}/${item.ksefP1Date}/${item.invoiceHash}` : '',
            ksefError: null,
            history: [...(Array.isArray(item.history) ? item.history : []), { action: `Confirmed by MF KSeF. ID: ${chk.ksefNumber}`, date: new Date().toISOString() }]
          };
        }));
        console.log(`[KSeF] Pending invoice ${chk.ksefNumber ? 'confirmed' : 'rejected'} for ${maskId(username, 'user')}`);
      }
    } catch (confirmErr) {
      console.warn('[KSeF] Pending confirmation check failed:', confirmErr.message);
    }

    const newSales = newRecords.filter(r => r.category === 'Buyer Invoice').length;
    const newCosts = newRecords.filter(r => r.category !== 'Buyer Invoice').length;

    const completedIso = new Date().toISOString();
    const earliestSyncedFrom = (nipState.syncedFromDate && new Date(nipState.syncedFromDate) < new Date(dateFrom))
      ? nipState.syncedFromDate
      : dateFrom;

    writeEncryptedJsonFile(syncMetaPath, {
      lastSync: completedIso,
      count: newRecords.length + vaultRestoredCount,
      newSales,
      newCosts,
      vaultRestoredCount
    });
    // Advance the incremental watermark only when every listed invoice was downloaded; otherwise the next
    // sync re-scans the same window (already-downloaded refs are skipped, so nothing is fetched twice).
    const syncComplete = !ksefRecords?.incomplete && !saveFailed;
    if (!syncComplete) console.warn('[KSeF] Some invoices could not be downloaded; lastSync not advanced, will retry next sync.');
    writeNipSyncState(cleanUserNip, {
      // Watermark = end of the queried window (dateTo), not the finish time: invoices stored while a slow,
      // rate-limited sync was running fall after dateTo and are picked up next time.
      ...(syncComplete ? { lastSync: dateTo } : {}),
      lastAttemptAt: completedIso,
      cooldownUntil: null,
      syncedFromDate: earliestSyncedFrom,
      count: newRecords.length + vaultRestoredCount,
      newSales,
      newCosts
    });

    console.log(`[KSeF] Sync complete for ${maskId(username, 'user')}: ${newRecords.length} new records (${newSales} sales, ${newCosts} costs), ${vaultRestoredCount} restored from NIP vault`);
    return {
      success: true,
      synced: newRecords.length + vaultRestoredCount,
      newSales,
      newCosts,
      vaultRestoredCount,
      total: ksefRecords.length + vaultRestoredCount,
      lastSync: completedIso
    };
  })();

  inflightKsefSyncs.set(inflightKey, runSyncPromise);
  try {
    const syncPayload = await runSyncPromise;
    res.json(syncPayload);
  } catch (err) {
    console.error('[KSeF] Sync Error:', err.message);
    if (String(err.message || '').includes('429') || String(err.message || '').includes('490')) {
      const rateLimitIso = new Date().toISOString();
      const cooldownUntil = new Date(Date.now() + KSEF_COOLDOWN_MS).toISOString();
      try {
        writeEncryptedJsonFile(syncMetaPath, {
          lastSync: rateLimitIso,
          count: existingMeta?.count || 0,
          newSales: existingMeta?.newSales || 0,
          newCosts: existingMeta?.newCosts || 0
        });
      } catch (_) {}
      writeNipSyncState(cleanUserNip, {
        lastAttemptAt: rateLimitIso,
        cooldownUntil
      });
      return res.json({
        success: true,
        cached: true,
        rateLimited: true,
        synced: existingMeta?.count || 0,
        newSales: existingMeta?.newSales || 0,
        newCosts: existingMeta?.newCosts || 0,
        lastSync: rateLimitIso
      });
    }
    res.status(500).json({ error: err.message });
  } finally {
    inflightKsefSyncs.delete(inflightKey);
  }
});

// GET /api/ksef-sync - Returns latest sync metadata (count, newSales, newCosts, lastSync)
app.get('/api/ksef-sync', (req, res) => {
  const username = (req.headers['x-user-username'] || req.query.username || 'default').toLowerCase();
  const syncMetaPath = path.join(__dirname, `ksef_sync_${username}.json`);
  if (fs.existsSync(syncMetaPath)) {
    try {
      const meta = readEncryptedJsonFile(syncMetaPath, {}) || {};
      return res.json({ success: true, ...meta });
    } catch (e) {}
  }
  res.json({ success: true, count: 0, newSales: 0, newCosts: 0, lastSync: null });
});

// GET /api/ksef-last-sync
app.get('/api/ksef-last-sync', (req, res) => {
  const username = req.headers['x-user-username'] || '';
  const syncMetaPath = path.join(__dirname, `ksef_sync_${username}.json`);
  if (fs.existsSync(syncMetaPath)) {
    try {
      return res.json(readEncryptedJsonFile(syncMetaPath, {}) || {});
    } catch {}
  }
  res.json({ lastSync: null, count: 0 });
});

// ─── NIP / VAT Lookup: VIES primary + GUS for start date ─────────────────────

const GUS_TEST_KEY = 'abcde12345abcde12345';

// Generic HTTPS GET helper → returns body string
function httpsGet(hostname, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const options = { hostname, port: 443, path, method: 'GET', headers, timeout: 10000 };
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', c => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('timeout', () => req.destroy(new Error(`${hostname} timed out after 10s`)));
    req.on('error', reject);
    req.end();
  });
}

// Generic HTTPS POST helper → returns body string + response headers
function httpsPost(hostname, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const buf = Buffer.from(body, 'utf8');
    const options = {
      hostname, port: 443, path, method: 'POST',
      headers: { 'Content-Length': buf.length, ...headers },
      timeout: 10000
    };
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', c => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
    });
    req.on('timeout', () => req.destroy(new Error(`${hostname} timed out after 10s`)));
    req.on('error', reject);
    req.write(buf);
    req.end();
  });
}

// ── VIES lookup (EU VAT Information Exchange System) ──────────────────────────
// Returns { name, address } for any EU VAT number. No API key needed.
async function viesLookup(nip) {
  try {
    const { status, body } = await httpsGet(
      'ec.europa.eu',
      `/taxation_customs/vies/rest-api/ms/PL/vat/${nip}`
    );
    if (status !== 200) throw new Error(`VIES ${status}`);
    const data = JSON.parse(body);
    // VIES REST returns `isValid` (not `valid`); MS_UNAVAILABLE etc. come as userError
    if (data.userError && data.userError !== 'VALID') console.warn('[VIES]', data.userError);
    if (!data.isValid) return null;
    return { name: data.name || '', address: data.address || '' };
  } catch (e) {
    console.warn('[VIES]', e.message);
    return null;
  }
}

// Parse VIES multi-line address into structured fields
// Format examples:
//   "UL. MINSKA 62/54\n03-828 WARSZAWA"
//   "UL. MINSKA 62/54, 03-828 WARSZAWA"
function parseViesAddress(raw) {
  if (!raw) return {};
  const cleaned = raw.replace(/\r/g, '').trim();
  const parts = cleaned.split(/\n|,\s*/).map(p => p.trim()).filter(Boolean);

  let street = '';
  let postalCode = '';
  let city = '';

  for (const part of parts) {
    const pcMatch = part.match(/(\d{2}-\d{3})\s+(.*)/);
    if (pcMatch) {
      postalCode = pcMatch[1];
      city = pcMatch[2].trim();
    } else if (!street) {
      // Normalise: strip "UL.", "AL.", "PL." prefixes
      street = part.replace(/^(UL\.|AL\.|PL\.|OS\.)\s*/i, '').trim();
    }
  }

  return { street, postalCode, city };
}

// ── GUS BIR 1.1 SOAP 1.2 WS-Addressing lookup ────────────────────────────────
async function gusBir1StartDate(nip, apiKey) {
  if (!apiKey || apiKey === GUS_TEST_KEY) {
    // Production GUS BIR 1.1 requires a personal production GUS_API_KEY
    const envGusKey = process.env.GUS_API_KEY || '';
    if (!envGusKey) return null;
    apiKey = envGusKey;
  }
  const GUS_HOST = 'wyszukiwarkaregon.stat.gov.pl';
  const GUS_PATH = '/wsBIR/UslugaBIRzewnPubl.svc';
  const GUS_URL = `https://${GUS_HOST}${GUS_PATH}`;

  const soap = (action, bodyXml, sid = null) => {
    const envelope = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07" xmlns:dat="http://CIS/BIR/PUBL/2014/07/DataContract">
  <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
    <wsa:Action>${action}</wsa:Action>
    <wsa:To>${GUS_URL}</wsa:To>
  </soap:Header>
  <soap:Body>${bodyXml}</soap:Body>
</soap:Envelope>`;
    const hdrs = {
      'Content-Type': 'application/soap+xml; charset=utf-8'
    };
    if (sid) hdrs['sid'] = sid;
    return httpsPost(GUS_HOST, GUS_PATH, envelope, hdrs);
  };

  // Login
  const loginRes = await soap(
    'http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/Zaloguj',
    `<ns:Zaloguj><ns:pKluczUzytkownika>${apiKey}</ns:pKluczUzytkownika></ns:Zaloguj>`
  );
  const sidMatch = loginRes.body.match(/<ZalogujResult>([^<]+)<\/ZalogujResult>/);
  if (!sidMatch || !sidMatch[1].trim()) throw new Error('GUS login failed');
  const sid = sidMatch[1].trim();

  try {
    const searchRes = await soap(
      'http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/DaneSzukajPodmioty',
      `<ns:DaneSzukajPodmioty><ns:pParametryWyszukiwania><dat:Nip>${nip}</dat:Nip></ns:pParametryWyszukiwania></ns:DaneSzukajPodmioty>`,
      sid
    );

    const decodedSearch = unescapeXml(searchRes.body);
    const get = (xml, tag) => { const m = xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)); return m ? m[1].trim() : ''; };
    const regon = get(decodedSearch, 'Regon');
    const typ = get(decodedSearch, 'Typ');
    if (!regon) return null;

    const reportType = typ === 'P' ? 'BIR11OsPrawna' : 'BIR11OsFizycznaDzialalnoscCeidg';
    const reportRes = await soap(
      'http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/DanePobierzPelnyRaport',
      `<ns:DanePobierzPelnyRaport><ns:pRegon>${regon}</ns:pRegon><ns:pNazwaRaportu>${reportType}</ns:pNazwaRaportu></ns:DanePobierzPelnyRaport>`,
      sid
    );
    const decodedReport = unescapeXml(reportRes.body);

    // Fetch full PKD list report
    const pkdReportType = typ === 'P' ? 'BIR11OsPrawnaPkd' : 'BIR11OsFizycznaPkd';
    const pkdRes = await soap(
      'http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/DanePobierzPelnyRaport',
      `<ns:DanePobierzPelnyRaport><ns:pRegon>${regon}</ns:pRegon><ns:pNazwaRaportu>${pkdReportType}</ns:pNazwaRaportu></ns:DanePobierzPelnyRaport>`,
      sid
    );
    const decodedPkd = unescapeXml(pkdRes.body);

    const rawPkdCodes = [];
    const pkdNames = {}; // official GUS names (fiz_pkd_Nazwa / praw_pkdNazwa)
    let mainPkd = '';
    const daneBlocks = decodedPkd.match(/<dane>[\s\S]*?<\/dane>/g) || [];
    for (const block of daneBlocks) {
      const rawKod = get(block, 'fiz_pkd_Kod') || get(block, 'praw_pkdKod');
      const isMainFlag = (get(block, 'fiz_pkd_Przewazajace') || get(block, 'praw_pkdPrzewazajace')) === '1';
      if (rawKod) {
        const formatted = rawKod.length === 5 && !rawKod.includes('.')
          ? `${rawKod.slice(0, 2)}.${rawKod.slice(2, 4)}.${rawKod.slice(4)}`
          : rawKod;
        rawPkdCodes.push(formatted);
        const officialName = (get(block, 'fiz_pkd_Nazwa') || get(block, 'praw_pkdNazwa') || '').trim();
        if (officialName) pkdNames[formatted.toUpperCase()] = officialName;
        if (isMainFlag && !mainPkd) mainPkd = formatted;
      }
    }
    if (!mainPkd && rawPkdCodes[0]) mainPkd = rawPkdCodes[0];

    const dateMatch =
      decodedReport.match(/<fiz_dataRozpoczeciaDzialalnosci>([^<]+)<\/fiz_dataRozpoczeciaDzialalnosci>/) ||
      decodedReport.match(/<fiz_dziLubDzialCeidg_dataRozpoczeciaDzialalnosci>([^<]+)<\/fiz_dziLubDzialCeidg_dataRozpoczeciaDzialalnosci>/) ||
      decodedReport.match(/<praw_dataRozpoczeciaDzialalnosci>([^<]+)<\/praw_dataRozpoczeciaDzialalnosci>/);

    const nameMatch =
      decodedReport.match(/<fiz_nazwa>([^<]+)<\/fiz_nazwa>/) ||
      decodedReport.match(/<praw_nazwa>([^<]+)<\/praw_nazwa>/) ||
      decodedSearch.match(/<Nazwa>([^<]+)<\/Nazwa>/);

    const wojMatch =
      decodedReport.match(/<fiz_adSiedzWojewodztwo_Nazwa>([^<]+)<\/fiz_adSiedzWojewodztwo_Nazwa>/) ||
      decodedSearch.match(/<Wojewodztwo>([^<]+)<\/Wojewodztwo>/);
    const powMatch =
      decodedReport.match(/<fiz_adSiedzPowiat_Nazwa>([^<]+)<\/fiz_adSiedzPowiat_Nazwa>/) ||
      decodedSearch.match(/<Powiat>([^<]+)<\/Powiat>/);
    const gmiMatch =
      decodedReport.match(/<fiz_adSiedzGmina_Nazwa>([^<]+)<\/fiz_adSiedzGmina_Nazwa>/) ||
      decodedSearch.match(/<Gmina>([^<]+)<\/Gmina>/);

    return {
      name: nameMatch ? nameMatch[1].trim() : '',
      regon,
      voivodeship: wojMatch ? wojMatch[1].trim() : '',
      county: powMatch ? powMatch[1].trim() : '',
      commune: gmiMatch ? gmiMatch[1].trim() : '',
      startDate: dateMatch ? dateMatch[1].trim() : null,
      pkd: mainPkd,
      pkdCodes: rawPkdCodes.length > 0
        ? enrichPkdCodes(rawPkdCodes, mainPkd).map((p) => (pkdNames[p.code] ? { ...p, description: pkdNames[p.code] } : p))
        : []
    };
  } finally {
    soap(
      'http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/Wyloguj',
      `<ns:Wyloguj><ns:pIdentyfikatorSesji>${sid}</ns:pIdentyfikatorSesji></ns:Wyloguj>`,
      sid
    ).catch(() => {});
  }
}

/**
 * Generates official Polish Tax Microaccount (Mikrorachunek Podatkowy) from NIP.
 * Statutory basis: Art. 61b Ordynacja podatkowa.
 */
function generateTaxMicroaccount(nip) {
  if (!nip) return '';
  const cleanNip = String(nip).replace(/[^0-9]/g, '');
  if (cleanNip.length !== 10) return '';
  const bban = `101000712222${cleanNip}00`;
  const numStr = `${bban}252100`;
  const remainder = Number(BigInt(numStr) % 97n);
  const checksum = 98 - remainder;
  const lk = String(checksum).padStart(2, '0');
  const full = `PL${lk}${bban}`;
  return full.match(/.{1,4}/g).join(' ');
}

/**
 * Generates official Polish ZUS Individual Contribution Account (NRS) from NIP.
 * Statutory basis: Art. 43a Ustawy o systemie ubezpieczeń społecznych.
 */
function generateZusAccount(nip) {
  if (!nip) return '';
  const cleanNip = String(nip).replace(/[^0-9]/g, '');
  if (cleanNip.length !== 10) return '';
  const bban = `60000002026001${cleanNip}`;
  const numStr = `${bban}252100`;
  const remainder = Number(BigInt(numStr) % 97n);
  const checksum = 98 - remainder;
  const lk = String(checksum).padStart(2, '0');
  const full = `PL${lk}${bban}`;
  return full.match(/.{1,4}/g).join(' ');
}

// ── Main lookup endpoint ───────────────────────────────────────────────────────
app.get('/api/gus-lookup', async (req, res) => {
  const nip    = (req.query.nip || '').replace(/[^0-9]/g, '');
  const gusKey = req.headers['x-gus-key'] || GUS_TEST_KEY;

  if (!/^\d{10}$/.test(nip)) {
    return res.status(400).json({ error: 'NIP must be exactly 10 digits' });
  }

  const result = { 
    nip, 
    companyName: '', 
    street: '', 
    postalCode: '', 
    city: '', 
    openingDate: '', 
    pkd: '', 
    pkdCodes: [],
    mainPkd: '',
    taxMicroaccount: generateTaxMicroaccount(nip),
    zusAccount: generateZusAccount(nip),
    bankAccounts: [], 
    source: '' 
  };

  // 1. Biała Lista (Ministry of Finance official Polish registry — free, fast, complete)
  try {
    const today = getWarsawDateParts(new Date()).ymd;
    const wlRes = await wlSearchNip(nip, today);

    if (wlRes.ok) {
      const wlData = await wlRes.json();
      const subject = wlData?.result?.subject;
      if (subject && subject.name) {
        result.companyName = subject.name;
        result.vatRegistrationDate = subject.registrationLegalDate || '';
        result.openingDate = subject.registrationLegalDate || '';
        result.openingDateSource = subject.registrationLegalDate ? 'whitelist_vat' : '';
        result.bankAccounts = normalizeBankAccounts(subject.accountNumbers || [], subject.name);
        result.statusVat = subject.statusVat || '';
        result.vatStatus = subject.statusVat === 'Czynny' ? 'active' : (subject.statusVat ? 'exempt' : '');
        result.regon = subject.regon || '';
        result.source = 'Biała Lista (MF)';

        const fullAddr = subject.workingAddress || subject.residenceAddress || '';
        const parsedAddr = parseViesAddress(fullAddr);
        result.street = parsedAddr.street || '';
        result.postalCode = parsedAddr.postalCode || '';
        result.city = parsedAddr.city || '';
      }
    }
  } catch (e) {
    console.warn('[Biała Lista Lookup Failed]:', e.message);
  }

  // 2. VIES — name + address fallback (EU-wide)
  if (!result.companyName) {
    const vies = await viesLookup(nip);
    if (vies) {
      result.companyName = vies.name;
      const addr = parseViesAddress(vies.address);
      result.street     = addr.street     || '';
      result.postalCode = addr.postalCode || '';
      result.city       = addr.city       || '';
      result.source     = 'VIES';
    }
  }

  // 3. GUS BIR1 — start date, full GUS/CEIDG name, and PKD enrichment (if key available or missing fields)
  try {
    const gusData = await gusBir1StartDate(nip, gusKey);
    if (gusData) {
      if (gusData.name && gusData.name.length >= (result.companyName || '').length) {
        result.companyName = gusData.name;
      }
      if (gusData.regon && !result.regon) result.regon = gusData.regon;
      if (gusData.voivodeship) result.voivodeship = gusData.voivodeship;
      if (gusData.county) result.county = gusData.county;
      if (gusData.commune) result.commune = gusData.commune;
      if (gusData.startDate) {
        result.openingDate = gusData.startDate;
        result.openingDateSource = 'ceidg';
      }
      if (gusData.pkd) {
        result.pkd = gusData.pkd;
        result.mainPkd = gusData.pkd;
      }
      if (Array.isArray(gusData.pkdCodes) && gusData.pkdCodes.length > 0) {
        result.pkdCodes = gusData.pkdCodes;
      }
      result.source += result.source ? '+GUS' : 'GUS';
    }
  } catch (e) {
    // Non-fatal
  }

  // 4. Enrich with official CEIDG Firma przedsiębiorcy (full trade name with quotes), PKD codes, e-Doręczenia, and CEIDG opening date
  try {
    const pkdInfo = await lookupPkdByNip(nip, { companyName: result.companyName });
    if (pkdInfo) {
      if (pkdInfo.companyName && pkdInfo.companyName.length >= (result.companyName || '').length) {
        result.companyName = pkdInfo.companyName;
      }
      if (pkdInfo.shortName) result.shortName = pkdInfo.shortName;
      if (pkdInfo.openingDate && isOfficialCeidgSource(pkdInfo)) {
        // CEIDG openingDate is the true JDG start date (whereas Biała Lista registrationLegalDate is the VAT-R registration date)
        result.openingDate = pkdInfo.openingDate;
        result.openingDateSource = 'ceidg';
      }
      if (pkdInfo.regon && !result.regon) {
        result.regon = pkdInfo.regon;
      }
      if (pkdInfo.eDeliveryAddress) result.eDeliveryAddress = pkdInfo.eDeliveryAddress;
      if (pkdInfo.voivodeship && !result.voivodeship) result.voivodeship = pkdInfo.voivodeship;
      if (pkdInfo.county && !result.county) result.county = pkdInfo.county;
      if (pkdInfo.commune && !result.commune) result.commune = pkdInfo.commune;
      if (pkdInfo.citizenship) result.citizenship = pkdInfo.citizenship;
      if (pkdInfo.ceidgStatus) result.ceidgStatus = pkdInfo.ceidgStatus;
      if (pkdInfo.firstName) result.firstName = pkdInfo.firstName;
      if (pkdInfo.lastName) result.lastName = pkdInfo.lastName;
      if (pkdInfo.email) result.email = pkdInfo.email;
      if (pkdInfo.phone) result.phone = pkdInfo.phone;
      if (pkdInfo.website) result.website = pkdInfo.website;
      if (pkdInfo.ceidgProxiesAuthoritative) result.ceidgProxiesAuthoritative = true;
      if (pkdInfo.suspensionDate) result.suspensionDate = pkdInfo.suspensionDate;
      if (pkdInfo.resumptionDate) result.resumptionDate = pkdInfo.resumptionDate;
      if (Array.isArray(pkdInfo.suspensionPeriods) && pkdInfo.suspensionPeriods.length > 0) {
        result.suspensionPeriods = pkdInfo.suspensionPeriods;
      }
      syncCeidgProxyFields(result, pkdInfo);
      if (Array.isArray(pkdInfo.pkdCodes) && pkdInfo.pkdCodes.length > 0) {
        result.pkdCodes = pkdInfo.pkdCodes;
        result.mainPkd = pkdInfo.mainPkd;
        if (!result.pkd) result.pkd = pkdInfo.mainPkd;
      }
      if (pkdInfo.source && !result.source.includes('CEIDG')) {
        result.source = result.source ? `CEIDG + ${result.source}` : pkdInfo.source;
      }
    }
  } catch (e) {
    console.warn('[PKD lookup error in gus-lookup]:', e.message);
  }

  if (!result.companyName && !result.source) {
    return res.status(404).json({ error: 'No data found for this NIP in official registries (Biała Lista / GUS / VIES).' });
  }

  res.json(result);
});

// GET /api/registry/pkd-lookup
app.get('/api/registry/pkd-lookup', async (req, res) => {
  const nip = (req.query.nip || '').replace(/[^0-9]/g, '');
  if (!/^\d{10}$/.test(nip)) {
    return res.status(400).json({ error: 'NIP must be exactly 10 digits' });
  }
  const result = await lookupPkdByNip(nip, { companyName: req.query.companyName || '' });
  res.json(result);
});

// POST /api/registry/enrich-pkd
app.post('/api/registry/enrich-pkd', (req, res) => {
  const { codes, mainCode } = req.body || {};
  const enriched = enrichPkdCodes(codes || [], mainCode);
  res.json({ pkdCodes: enriched });
});

function hydrateTestSmtpSettings(username, rawBody = {}) {
  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  const stored = fs.existsSync(settingsPath) ? (readEncryptedJsonFile(settingsPath, {}) || {}) : {};
  const body = (rawBody && typeof rawBody === 'object') ? rawBody : {};
  const reqHost = String(body.smtpHost || '').trim();
  const storedHost = String(stored.smtpHost || '').trim();
  const hostChanged = Boolean(reqHost && storedHost && reqHost.toLowerCase() !== storedHost.toLowerCase());
  const rawPass = body.smtpPass !== undefined ? String(body.smtpPass) : '';
  const resolvedPass = (!rawPass || rawPass === MASKED_SECRET)
    ? (hostChanged ? '' : String(stored.smtpPass || ''))
    : rawPass;
  return {
    ...stored,
    ...body,
    smtpHost: reqHost || storedHost,
    smtpUser: String(body.smtpUser || stored.smtpUser || '').trim(),
    smtpPass: resolvedPass
  };
}

// POST /api/test-tax-alert
app.post('/api/test-tax-alert', async (req, res) => {
  const username = getReqUsername(req);
  try {
    const testSettings = hydrateTestSmtpSettings(username, req.body);
    await sendTestAlert(username, testSettings);
    res.json({ success: true });
  } catch (err) {
    console.error('[test-tax-alert] Test email failed:', err);
    res.status(err?.status || 500).json({ error: err.message });
  }
});

// POST /api/email-accountant-zip
// Sends the generated monthly Accountant Pack (.zip) directly to the user's accountant / CEIDG representative via SMTP
app.post('/api/email-accountant-zip', async (req, res) => {
  const username = getReqUsername(req);
  const {
    monthStr,
    zipBase64,
    zipName,
    recipientEmail,
    accountantName,
    saveEmailToSettings = true,
    summary = {}
  } = req.body || {};

  if (!zipBase64 || !recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(recipientEmail).trim())) {
    return res.status(400).json({ error: 'Valid recipientEmail and zipBase64 are required.' });
  }

  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  let storedSettings = {};
  if (fs.existsSync(settingsPath)) {
    try {
      storedSettings = readEncryptedJsonFile(settingsPath, {}) || {};
    } catch (readErr) {
      console.error(`[email-accountant-zip] Failed to read settings for ${maskId(username)}:`, readErr.message);
      return res.status(500).json({ error: 'Failed to read user settings.' });
    }
  }

  // Optionally persist the accountant email & name atomically via patchEncryptedJsonFile (P0-06)
  if (saveEmailToSettings && recipientEmail.includes('@')) {
    try {
      storedSettings = patchEncryptedJsonFile(settingsPath, {}, (latest) => ({
        ...(latest && typeof latest === 'object' ? latest : {}),
        accountantEmail: recipientEmail.trim(),
        ...(accountantName && !latest?.accountantName ? { accountantName: accountantName.trim() } : {})
      }));
    } catch (patchErr) {
      console.error(`[email-accountant-zip] Failed to update accountant email:`, patchErr.message);
      return res.status(500).json({ error: 'Failed to save accountant email.' });
    }
  }

  const companyName = storedSettings.companyName || 'Podatnik';
  const nip = storedSettings.nip || '';
  const resolvedAccountantName = accountantName || storedSettings.accountantName || storedSettings.accountantContact || 'Biuro Rachunkowe / Księgowość';
  const lang = storedSettings.language || 'pl';
  const isPl = lang === 'pl';

  const isAnnual = String(monthStr || '').startsWith('ANNUAL_');
  const displayPeriod = isAnnual
    ? (isPl ? `Rozliczenie Roczne PIT ${String(monthStr).replace('ANNUAL_', '')}` : `Annual PIT Return ${String(monthStr).replace('ANNUAL_', '')}`)
    : monthStr;

  const subject = isPl
    ? `[Paczka Księgowa ZIP] ${companyName} (NIP: ${nip}) — Dokumenty za ${displayPeriod}`
    : `[Accountant Pack ZIP] ${companyName} (NIP: ${nip}) — Tax Documents for ${displayPeriod}`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 620px; margin: 0 auto; padding: 24px; background: #0f172a; color: #f8fafc; border-radius: 12px; border: 1px solid #1e293b;">
      <div style="border-bottom: 1px solid #1e293b; padding-bottom: 14px; margin-bottom: 18px;">
        <div style="font-size: 12px; color: #38bdf8; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;">
          The Accountant • ${isPl ? 'Automatyczna Paczka Dokumentów Księgowych' : 'Automated Monthly Accounting Package'}
        </div>
        <h2 style="margin: 6px 0 0; font-size: 20px; color: #ffffff;">
          ${companyName} ${nip ? `<span style="color: #94a3b8; font-size: 14px; font-weight: 500;">(NIP: ${nip})</span>` : ''}
        </h2>
      </div>

      <p style="font-size: 14px; line-height: 1.6; color: #e2e8f0; margin: 0 0 14px;">
        ${isPl ? `Dzień dobry <strong>${resolvedAccountantName}</strong>,` : `Dear <strong>${resolvedAccountantName}</strong>,`}
      </p>

      <p style="font-size: 14px; line-height: 1.6; color: #cbd5e1; margin: 0 0 18px;">
        ${isPl
          ? `W załączniku przesyłam kompletną, skategoryzowaną paczkę dokumentów księgowych (<strong>${zipName || `Paczka_${monthStr}.zip`}</strong>) za okres rozliczeniowy <strong>${displayPeriod}</strong>.`
          : `Please find attached the complete, categorized accounting document package (<strong>${zipName || `Accountant_Pack_${monthStr}.zip`}</strong>) for the tax period <strong>${displayPeriod}</strong>.`}
      </p>

      <div style="background: #1e293b; border-radius: 10px; padding: 14px 16px; margin-bottom: 18px; font-size: 13px; color: #e2e8f0;">
        <div style="font-weight: 700; color: #38bdf8; margin-bottom: 8px;">
          ${isPl ? `Zawartość załączonego archiwum ZIP (${displayPeriod}):` : `Contents of Attached ZIP Archive (${displayPeriod}):`}
        </div>
        <ul style="margin: 0; padding-left: 18px; line-height: 1.7; color: #cbd5e1;">
          <li><strong>00_Karta_Informacyjna_Dla_Ksiegowej</strong> — ${isPl ? 'Profil podatkowy firmy, forma opodatkowania, ZUS i podsumowanie miesiąca (PDF + HTML + TXT)' : 'Company tax profile, tax scheme, ZUS status & monthly brief (PDF + HTML + TXT)'}</li>
          <li><strong>01_Faktury_Sprzedazy</strong> — ${isPl ? `Faktury przychodowe PDF (${summary.salesCount ?? 0} dok.)` : `Sales invoices PDF (${summary.salesCount ?? 0} docs)`}</li>
          <li><strong>02_Faktury_Kosztowe_Wg_Kategorii</strong> — ${isPl ? `Faktury kosztowe PDF pogrupowane w podfolderach wg kategorii (${summary.costsCount ?? 0} dok.)` : `Cost invoices PDF organized by category subfolders (${summary.costsCount ?? 0} docs)`}</li>
          <li><strong>03_Pliki_KSeF_XML</strong> — ${isPl ? 'Ustrukturyzowane pliki XML FA(2)/FA(3) z KSeF' : 'Structured KSeF FA(2)/FA(3) XML files'}</li>
          <li><strong>04_Deklaracje_JPK_XML</strong> — ${isPl ? 'Pliki JPK_V7M oraz JPK_EWP / JPK_PKPIR (XML + czytelny podgląd PDF)' : 'Official JPK_V7M and JPK_EWP / JPK_PKPIR files (XML + human-readable PDF)'}</li>
        </ul>
      </div>

      <p style="font-size: 12px; color: #94a3b8; margin: 16px 0 0; border-top: 1px solid #1e293b; padding-top: 12px;">
        ${isPl ? 'Wiadomość wygenerowana bezpośrednio z systemu' : 'Sent directly from'} <strong>The Accountant</strong> • ${companyName}
      </p>
    </div>
  `;

  try {
    const zipBuffer = Buffer.from(zipBase64, 'base64');
    await sendMail({
      smtp: storedSettings,
      to: recipientEmail.trim(),
      subject,
      html,
      attachments: [
        {
          filename: zipName || `Accountant_Pack_${monthStr}.zip`,
          content: zipBuffer,
          contentType: 'application/zip'
        }
      ]
    });
    res.json({
      success: true,
      recipientEmail: recipientEmail.trim(),
      accountantName: resolvedAccountantName,
      zipName: zipName || `Accountant_Pack_${monthStr}.zip`
    });
  } catch (err) {
    console.error('[email-accountant-zip] Failed to send ZIP email:', err);
    res.status(500).json({ error: err.message || 'Failed to send email via SMTP.' });
  }
});

// POST /api/test-cyclic-notice
app.post('/api/test-cyclic-notice', async (req, res) => {
  const username = getReqUsername(req);
  try {
    const testSettings = hydrateTestSmtpSettings(username, req.body);
    await sendTestCyclicNotice(username, testSettings);
    res.json({ success: true });
  } catch (err) {
    console.error('[test-cyclic-notice] Test notice email failed:', err);
    res.status(err?.status || 500).json({ error: err.message });
  }
});

// POST /api/toggle-recurring-invoice
app.post('/api/toggle-recurring-invoice', (req, res) => {
  const username = (req.headers['x-user-username'] || req.query.username || 'default').toLowerCase();
  const { invoiceNumber, active } = req.body;

  const createdInvoicesPath = path.join(__dirname, `created_invoices_${username}.json`);
  if (!fs.existsSync(createdInvoicesPath)) {
    return res.status(404).json({ error: 'Created invoices file not found' });
  }

  try {
    const createdInvoices = readEncryptedJsonFile(createdInvoicesPath, []) || [];
    const invoice = createdInvoices.find(inv => inv.invoiceNumber === invoiceNumber);

    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    if (!invoice.recurringConfig) {
      invoice.recurringConfig = {
        frequency: 'monthly',
        dayOfMonth: 1,
        autoEmail: true,
        autoKsef: false,
        active: true
      };
    }

    invoice.isRecurring = active !== undefined ? active : !invoice.isRecurring;
    invoice.recurringConfig.active = invoice.isRecurring;

    writeEncryptedJsonFile(createdInvoicesPath, createdInvoices);
    res.json({ success: true, isRecurring: invoice.isRecurring, recurringConfig: invoice.recurringConfig });
  } catch (err) {
    console.error('[toggle-recurring-invoice] Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/whitelist/:nip - Ministry of Finance Biała Lista
app.get('/api/whitelist/:nip', async (req, res) => {
  const rawNip = req.params.nip.replace(/\D/g, '');
  if (rawNip.length !== 10) {
    return res.status(400).json({ error: 'NIP must be exactly 10 digits.' });
  }

  const queryDate = req.query.date || getWarsawDateParts(new Date()).ymd;
  const queryAccount = (req.query.account || '').replace(/[\s-]/g, '').toUpperCase();

  try {
    const response = await wlSearchNip(rawNip, queryDate);

    if (!response.ok) {
      if (response.status === 404) {
        return res.status(404).json({ error: 'Subject not found on White List for this date.' });
      }
      const errText = await response.text();
      return res.status(response.status).json({ error: `White List API error: ${errText}` });
    }

    const data = await response.json();
    const subject = data?.result?.subject;

    if (!subject) {
      return res.status(404).json({ error: 'Subject not found in Ministry of Finance White List registry.' });
    }

    let accountStatus = null;
    let accountCheck = null;
    if (queryAccount && /^\d{26}$/.test(queryAccount.replace(/^PL/, ''))) {
      try {
        accountCheck = await wlCheckAccount(rawNip, queryAccount, queryDate);
        accountStatus = accountCheck.assigned ? 'verified' : 'not_found';
      } catch (chkErr) {
        console.warn('[whitelist] Official account check failed, using local comparison:', chkErr.message);
      }
    }
    if (queryAccount && !accountStatus) {
      const cleanTarget = queryAccount.replace(/^PL/, '');
      const matched = (subject.accountNumbers || []).some(acc => {
        const cleanAcc = acc.replace(/^PL/, '').replace(/[\s-]/g, '');
        return cleanAcc === cleanTarget;
      });

      if (matched) {
        accountStatus = 'verified';
      } else if (subject.hasVirtualAccounts) {
        accountStatus = 'virtual_possible';
      } else {
        accountStatus = 'not_found';
      }
    }

    res.json({
      nip: subject.nip,
      name: subject.name,
      statusVat: subject.statusVat, // 'Czynny', 'Zwolniony', 'Niezarejestrowany'
      regon: subject.regon,
      krs: subject.krs,
      workingAddress: subject.workingAddress || subject.residenceAddress,
      registrationLegalDate: subject.registrationLegalDate,
      accountNumbers: subject.accountNumbers || [],
      hasVirtualAccounts: subject.hasVirtualAccounts,
      accountStatus,
      accountCheckSource: accountCheck ? 'mf_check_endpoint' : (queryAccount ? 'local_list_compare' : null),
      // Proof of the account verification (from the official check endpoint when used)
      requestId: accountCheck?.requestId || data?.result?.requestId,
      requestDateTime: data?.result?.requestDateTime,
      checkedDate: queryDate
    });
  } catch (err) {
    console.error('[whitelist] Error querying White List API:', err);
    res.status(500).json({ error: `Failed to query White List: ${err.message}` });
  }
});

// Helper to validate Polish NIP via Modulo 11 algorithm
function isValidPolishNip(nip) {
  if (!nip) return false;
  const clean = String(nip).replace(/[^0-9]/g, '');
  if (clean.length !== 10) return false;
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += parseInt(clean[i], 10) * weights[i];
  }
  return (sum % 11) === parseInt(clean[9], 10);
}
// -------------------------------------------------------------
// AI Expense Auto-Categorization Batch Endpoint (Tier 2 AI Fallback)
// -------------------------------------------------------------
app.post('/api/expenses/ai-categorize-batch', async (req, res) => {
  const username = (req.headers['x-user-username'] || req.query.username || 'default').toLowerCase();
  const apiKey = resolveUserSecret(req, req.headers['x-gemini-api-key'], 'geminiApiKey', process.env.GEMINI_API_KEY);

  const parsedDataPath = getUserParsedDataPath(req);
  if (!fs.existsSync(parsedDataPath)) {
    return res.json({ success: true, updatedCount: 0, expenses: [] });
  }

  let docs = [];
  try {
    docs = readEncryptedJsonForUpdate(parsedDataPath, []) || [];
  } catch (e) {
    return res.status(500).json({ error: 'Could not read expense records: ' + e.message });
  }

  const categoryPatches = new Map();
  for (const doc of docs) {
    const isExpense = doc.category === 'Accountant Payment' || (doc.category !== 'Buyer Invoice');
    const isUnclassified = !doc.expense_category || doc.expense_category === 'Other';

    if (isExpense && isUnclassified) {
      const detected = await aiCategorizeExpense({
        vendor: doc.seller,
        description: doc.description,
        items: doc.items || [],
        apiKey
      });

      if (detected && detected !== 'Other') {
        const docKey = doc.ksef_ref || doc.filename || `${doc.invoice_num}|${doc.seller_nip || doc.seller || ''}`;
        categoryPatches.set(docKey, detected);
      }
    }
  }

  let updatedCount = 0;
  let totalLen = docs.length;
  if (categoryPatches.size > 0) {
    try {
      const nextDocs = patchEncryptedJsonFile(parsedDataPath, [], (latest) => {
        const arr = Array.isArray(latest) ? [...latest] : [];
        return arr.map((d) => {
          const docKey = d.ksef_ref || d.filename || `${d.invoice_num}|${d.seller_nip || d.seller || ''}`;
          const detected = categoryPatches.get(docKey);
          if (detected && (!d.expense_category || d.expense_category === 'Other')) {
            updatedCount++;
            return { ...d, expense_category: detected, category: detected };
          }
          return d;
        });
      });
      totalLen = nextDocs.length;
    } catch (saveErr) {
      console.error('Failed to save AI categorized expenses:', saveErr);
      return res.status(500).json({ error: 'Failed to persist categorized expenses.' });
    }
  }

  res.json({ success: true, updatedCount, totalExpenses: totalLen });
});

/**
 * Automatically categorizes unclassified expenses in a parsed_data JSON file in the background.
 */
async function autoCategorizeExpensesForFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  try {
    const docs = readEncryptedJsonFile(filePath, []) || [];
    let updated = false;

    for (const doc of docs) {
      const isExpense = doc.category === 'Accountant Payment' || (doc.category !== 'Buyer Invoice');
      const isUnclassified = !doc.expense_category || doc.expense_category === 'Other' || doc.category === 'Accountant Payment' || doc.category === 'Other';

      if (isExpense && isUnclassified) {
        const allText = ((doc.items || []).map(i => `${i.name || ''} ${i.gtu || ''}`).join(' ') + ' ' + (doc.seller || '') + ' ' + (doc.description || '')).toLowerCase();
        let cat = 'Other';

        if (/\b(paliwo|diesel|\bon\b|pb95|pb98|lpg|benzyna|orlen|shell|bp|circle k|moya|stacja paliw|autostrad|viatoll|e-toll|parking|myjnia|opon|wulkanizacja|warsztat samochodowy|serwis pojazdu|serwis samochodowy|mechanik|naprawa pojazd|wymiana oleju|części samochodow|części używane|auto części|motoryzacj|klocki|tarcze|amortyzator|filtr oleju|filtr powietrza|akumulator|stacja kontroli pojazd|przegląd technicz|geometri)\b/i.test(allText)) {
          cat = 'Car';
        } else if (/\b(telecom|orange|play|plus|t-mobile|tmobile|p4|polkomtel|netia|upc|vectra|światłowód|abonament tel|gsm|energia|pge|tauron|energa|enea|gaz|pgnig|woda|ścieki|czynsz)\b/i.test(allText)) {
          cat = 'Utilities';
        } else if (/\b(software|cloud|hosting|google|aws|azure|github|jetbrains|adobe|domain|domena|serwer|subskrypcja|saas|licencja|chatgpt|openai|cursor|atlassian|slack|zoom|figma|canva|naffy|kis list|apple\.com\/bill|itunes)\b/i.test(allText)) {
          cat = 'Software';
        } else if (/gtu_06/i.test(allText) || /\b(laptop|macbook|monitor|komputer|smartfon|telefon|hardware|elektronika|drukarka|klawiatura|mysz|dysk|hdd|ssd|sata|nvme|toshiba|seagate|kabel|przew[oó]d|rj45|lan|ethernet|hdmi|displayport|usb|hub|adapter|przej[sś]ci[oó]wka|sieciow|switch|router|nas|ups|ram|zasilacz|ugreen|iserwis|camcam|reagle|atmar|sprz[eę]t|filmow|kamera|aparat|obiektyw|mikrofon|oświetlenie)\b/i.test(allText)) {
          cat = 'Equipment';
        } else if (/\b(biur|papier|toner|artykuły biurowe|druk|segregator|leroy|castorama|ikea|decostreet|mood nook|materiały biurowe|uchwyt|panel|wykończeniowe|meble)\b/i.test(allText)) {
          cat = 'Office';
        } else if (/\b(szkoleni|kurs|zarabiaj więcej|biznes architekta|doradztwo|konsultacje|księgowość|prawn|tłumaczenie|podwykonawstwo|b2b|audyt|predom|naprawa ekspresu|serwis ekspresu|kurier|dpd|inpost|paczkomat|dhl|fedex|poczta polska|pkp|intercity|bilet kolejowy)\b/i.test(allText)) {
          cat = 'Services';
        } else if (/\b(reklama|marketing|google ads|facebook ads|meta ads|kampania|seo|pozycjonowanie|ulotki|wizytówki|grafika)\b/i.test(allText)) {
          cat = 'Marketing';
        }

        if (cat && cat !== 'Other') {
          doc.category = cat;
          doc.expense_category = cat;
          updated = true;
        }
      }
    }

    if (updated) {
      writeEncryptedJsonFile(filePath, docs);
      console.log(`[Auto-Categorize] Automatically categorized expenses in background for ${path.basename(filePath)}`);
    }
  } catch (err) {
    console.error('[Auto-Categorize Error]:', err.message);
  }
}

export default app;

// Daily CEIDG auto-sync: keeps each user's PKD codes, company info, and Pełnomocnik/Accountant proxy fresh and triggers auto-handoff
async function syncMonthlyCeidgForAllUsers() {
  const { monthStr: currentMonth, dateStr: todayIso } = getWarsawDateParts(new Date());
  let settingsFiles = [];
  try {
    settingsFiles = fs.readdirSync(__dirname).filter(f => f.startsWith('settings_') && f.endsWith('.json') && f !== 'settings_default.json');
  } catch {
    return;
  }

  for (const file of settingsFiles) {
    const filePath = path.join(__dirname, file);
    try {
      const settings = readEncryptedJsonFile(filePath, {}) || {};
      if (settings.isDemo) continue;
      const cleanNip = String(settings?.nip || '').replace(/\D/g, '');
      if (!/^\d{10}$/.test(cleanNip)) continue;
      if (settings.lastCeidgLiveCheckDate === todayIso && settings.lastCeidgSyncMonth === currentMonth) continue;

      const pkdInfo = await lookupPkdByNip(cleanNip, { companyName: settings.companyName, ownSettings: settings });
      if (!pkdInfo) continue;

      const updated = patchEncryptedJsonFile(filePath, {}, (latest = {}) => {
        const next = { ...latest };
        if (pkdInfo.companyName && pkdInfo.companyName.length >= (next.companyName || '').length) {
          next.companyName = pkdInfo.companyName;
        }
        if (pkdInfo.shortName) next.shortName = pkdInfo.shortName;
        if (pkdInfo.openingDate && isOfficialCeidgSource(pkdInfo)) {
          next.openingDate = pkdInfo.openingDate;
          next.openingDateSource = 'ceidg';
        }
        if (pkdInfo.regon && !next.regon) next.regon = pkdInfo.regon;
        if (pkdInfo.eDeliveryAddress) next.eDeliveryAddress = pkdInfo.eDeliveryAddress;
        if (pkdInfo.voivodeship) next.voivodeship = pkdInfo.voivodeship;
        if (pkdInfo.county) next.county = pkdInfo.county;
        if (pkdInfo.commune) next.commune = pkdInfo.commune;
        if (pkdInfo.ceidgStatus) next.ceidgStatus = pkdInfo.ceidgStatus;
        if (pkdInfo.suspensionDate) next.suspensionDate = pkdInfo.suspensionDate;
        if (pkdInfo.resumptionDate) next.resumptionDate = pkdInfo.resumptionDate;
        if (Array.isArray(pkdInfo.suspensionPeriods) && pkdInfo.suspensionPeriods.length > 0) {
          const existing = Array.isArray(next.suspensionPeriods) ? next.suspensionPeriods : [];
          const merged = [...existing];
          for (const p of pkdInfo.suspensionPeriods) {
            if (p?.start && !merged.some(e => e.start === p.start && (e.end || '') === (p.end || ''))) {
              merged.push(p);
            }
          }
          next.suspensionPeriods = merged.sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
        }
        syncCeidgProxyFields(next, pkdInfo);
        if (Array.isArray(pkdInfo.pkdCodes) && pkdInfo.pkdCodes.length > 0) {
          next.pkdCodes = pkdInfo.pkdCodes;
        }
        if (pkdInfo.mainPkd) {
          next.pkd = pkdInfo.mainPkd;
        }
        next.lastCeidgLiveCheckDate = todayIso;
        next.lastCeidgSyncMonth = currentMonth;
        next.lastCeidgSyncAt = new Date().toISOString();
        return next;
      });
      const targetUsername = file.slice('settings_'.length, -'.json'.length);
      if (targetUsername && targetUsername !== 'default') {
        try {
          evaluateCeidgAutoHandoff(__dirname, loadUsers(), { clientUsername: targetUsername, clientSettings: updated });
        } catch {}
      }
      console.log(`[ceidgDailySync] Synced CEIDG data for ${file} (${todayIso})`);
    } catch (err) {
      console.warn(`[ceidgDailySync] Failed for ${file}:`, err.message);
    }
  }
}

// Daily background PUE ZUS e-ZLA B2B SOAP sync for users who explicitly enabled it
async function syncDailyPueEzlaForAllUsers() {
  const todayIso = getWarsawDateParts(new Date()).ymd;
  let settingsFiles = [];
  try {
    settingsFiles = fs.readdirSync(__dirname).filter(f => /^settings_[a-z0-9_-]+\.json$/i.test(f));
  } catch {
    return;
  }

  for (const file of settingsFiles) {
    const filePath = path.join(__dirname, file);
    try {
      const settings = readEncryptedJsonFile(filePath, {}) || {};
      const cleanNip = String(settings?.nip || '').replace(/\D/g, '');
      if (!settings.zusEzlaEnabled || !settings.zusEzlaLogin || !settings.zusEzlaServicePass || !/^\d{10}$/.test(cleanNip)) {
        continue;
      }
      if (String(settings.zusEzlaLastSyncAt || '').slice(0, 10) === todayIso && settings.zusEzlaLastSyncStatus === 'ok') {
        continue;
      }

      const result = await fetchPueZusEzlaReports({
        login: settings.zusEzlaLogin,
        servicePass: settings.zusEzlaServicePass,
        nip: cleanNip,
        zipPass: settings.zusEzlaZipPass || '',
        backendDir: __dirname
      });

      patchEncryptedJsonFile(filePath, {}, (latest = {}) => {
        const merged = mergeSickLeavePeriods(latest.sickLeavePeriods || [], result.periods);
        return {
          ...latest,
          sickLeavePeriods: merged.periods,
          zusEzlaLastSyncAt: new Date().toISOString(),
          zusEzlaLastSyncStatus: 'ok',
          zusEzlaLastSyncMessage: result.zusMessage || 'SUKCES',
          zusEzlaLastSyncCount: result.periods.length
        };
      });
      console.log(`[zusEzlaDailySync] Synced PUE ZUS e-ZLA for ${file}: ${result.periods.length} certificate(s)`);
    } catch (err) {
      try {
        patchEncryptedJsonFile(filePath, {}, (latest = {}) => ({
          ...latest,
          zusEzlaLastSyncAt: new Date().toISOString(),
          zusEzlaLastSyncStatus: 'error',
          zusEzlaLastSyncMessage: String(err?.message || 'PUE ZUS sync failed').slice(0, 240)
        }));
      } catch {}
      console.warn(`[zusEzlaDailySync] Failed for ${file}:`, err?.message || err);
    }
  }
}

// Per-user on-login / active-session background sync (throttled to avoid server-wide boot storms)
const USER_SYNC_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const userSyncLastRunAt = new Map();

function triggerUserBackgroundSync(rawUsername) {
  if (process.env.NODE_ENV === 'test') return;
  let cleanUser;
  try {
    cleanUser = sanitizeUsername(rawUsername);
  } catch {
    return;
  }
  if (!cleanUser || cleanUser === 'default' || isDemoUser(cleanUser)) return;

  const now = Date.now();
  const lastRun = userSyncLastRunAt.get(cleanUser) || 0;
  if (now - lastRun < USER_SYNC_COOLDOWN_MS) return;

  if (userSyncLastRunAt.size > 5000) {
    for (const [k, ts] of userSyncLastRunAt) {
      if (now - ts >= USER_SYNC_COOLDOWN_MS) userSyncLastRunAt.delete(k);
    }
  }
  userSyncLastRunAt.set(cleanUser, now);

  setImmediate(async () => {
    try {
      const parsedPath = resolveSafePath(__dirname, `parsed_data_${cleanUser}.json`);
      if (fs.existsSync(parsedPath)) {
        await autoCategorizeExpensesForFile(parsedPath);
      }
    } catch (_) {}
    try {
      await checkTaxAlertsForUser(cleanUser);
    } catch (_) {}
    try {
      await checkCyclicInvoicesForUser(cleanUser);
    } catch (_) {}
  });
}

// ==========================================
// EUREKA (MF / KIS) Tax Interpretations Proxy
// ==========================================
app.get('/api/eureka/categories', async (_req, res) => {
  try {
    const categories = await listEurekaCategories();
    res.json({ categories });
  } catch (err) {
    res.status(502).json({ error: err.message || 'EUREKA categories fetch failed' });
  }
});

app.post('/api/eureka/search', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const query = String(body.query || '').trim().slice(0, 200);
    const signature = String(body.signature || '').trim().slice(0, 80);
    const categoryIds = Array.isArray(body.categoryIds)
      ? body.categoryIds.slice(0, 10).map((id) => String(id).replace(/[^0-9A-Za-z_-]/g, '')).filter(Boolean)
      : [];
    const dateFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(body.dateFrom || '')) ? body.dateFrom : '';
    const dateTo = /^\d{4}-\d{2}-\d{2}$/.test(String(body.dateTo || '')) ? body.dateTo : '';
    const page = Math.max(0, Math.min(100, Number(body.page) || 0));
    const pageSize = Math.max(1, Math.min(25, Number(body.pageSize) || 10));
    const result = await searchEureka({ query, signature, categoryIds, dateFrom, dateTo, page, pageSize });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err.message || 'EUREKA search failed' });
  }
});

app.get('/api/eureka/interpretation/:id', async (req, res) => {
  try {
    const doc = await getEurekaInterpretation(req.params.id);
    res.json(doc);
  } catch (err) {
    res.status(502).json({ error: err.message || 'EUREKA interpretation fetch failed' });
  }
});

app.post('/api/eureka/ask', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const q = String(body.question || '').trim().slice(0, 300);
    if (!q) return res.status(400).json({ error: 'Question is required' });
    const lang = body.lang === 'en' ? 'en' : 'pl';
    const allowedSchemes = new Set(['ryczalt', 'flat', 'scale']);
    const taxScheme = allowedSchemes.has(body.taxScheme) ? body.taxScheme : 'ryczalt';

    const searchResult = await searchEureka({ query: q, page: 0, pageSize: 5 });
    const citationsText = searchResult.items.map((it, idx) =>
      `[${idx + 1}] Sygnatura: ${it.signature || 'N/A'} | Data: ${it.issueDate || 'N/A'} | Teza: ${it.thesis}`
    ).join('\n');

    const prompt = lang === 'en'
      ? `You are a Polish JDG tax assistant. Answer the user's question (${taxScheme} tax regime) based ONLY on the official KIS interpretations from MF EUREKA below. Cite exact signatures (e.g. [0112-KDIL3...]). Respond in strict JSON: {"summary":"...","keyTakeaways":["..."]}.\n\nQuestion: ${q}\n\nEUREKA KIS hits:\n${citationsText || 'No direct hits found.'}`
      : `Jesteś asystentem podatkowym JDG w Polsce (forma opodatkowania: ${taxScheme}). Odpowiedz na pytanie wyłącznie na podstawie poniższych interpretacji KIS z systemu EUREKA MF, podając dokładne sygnatury. Odpowiedz w ścisłym JSON: {"summary":"...","keyTakeaways":["..."]}.\n\nPytanie: ${q}\n\nWyniki EUREKA KIS:\n${citationsText || 'Brak bezpośrednich wyników.'}`;

    let answer = null;
    let aiError = null;
    try {
      answer = await callAiJson({
        prompt,
        geminiApiKey: process.env.GEMINI_API_KEY || '',
        temperature: 0.2
      });
    } catch (aiErr) {
      aiError = aiErr.message || 'AI synthesis unavailable';
    }

    res.json({ answer, aiError, ...searchResult });
  } catch (err) {
    res.status(502).json({ error: err.message || 'EUREKA AI synthesis failed' });
  }
});

const zusEzlaLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 });
const ezlaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

// POST /api/zus/ezla/import — Parse & merge L4 e-ZLA certificates from PDF, CSV, XML, or encrypted ZIP
app.post('/api/zus/ezla/import', zusEzlaLimiter, ezlaUpload.single('file'), async (req, res) => {
  const username = getReqUsername(req);
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ error: 'Please attach an e-ZLA file (PDF, CSV, XML, or ZIP).' });
  }
  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  try {
    const existingSettings = readEncryptedJsonFile(settingsPath, {}) || {};
    const zipPassword = (req.body?.zipPassword && req.body.zipPassword !== MASKED_SECRET)
      ? String(req.body.zipPassword)
      : (existingSettings.zusEzlaZipPass || '');

    const parsed = await parseEzlaBuffer({
      buffer: req.file.buffer,
      filename: req.file.originalname || '',
      mimeType: req.file.mimetype || '',
      zipPassword,
      backendDir: __dirname
    });

    if (!parsed.periods || parsed.periods.length === 0) {
      return res.status(422).json({
        error: 'No L4 / e-ZLA sick-leave dates were recognized in this file. Check that it is an official PUE ZUS e-ZLA PDF, CSV, XML, or ZIP export.',
        warnings: parsed.warnings || []
      });
    }

    let mergeStats = { periods: [], added: 0, updated: 0, cancelled: 0 };
    patchEncryptedJsonFile(settingsPath, {}, (latest = {}) => {
      mergeStats = mergeSickLeavePeriods(latest.sickLeavePeriods || [], parsed.periods);
      return {
        ...latest,
        sickLeavePeriods: mergeStats.periods
      };
    });

    return res.json({
      success: true,
      parsedCount: parsed.periods.length,
      added: mergeStats.added,
      updated: mergeStats.updated,
      cancelled: mergeStats.cancelled,
      total: mergeStats.periods.length,
      periods: mergeStats.periods,
      warnings: parsed.warnings || []
    });
  } catch (err) {
    const status = Number.isInteger(err?.status) ? err.status : 400;
    return res.status(status).json({ error: err?.message || 'Failed to parse e-ZLA file.', code: err?.code || 'EZLA_PARSE_ERROR' });
  }
});

// POST /api/zus/ezla/sync — Live PUE ZUS / eZUS B2B SOAP sync (PobierzRaporty)
app.post('/api/zus/ezla/sync', zusEzlaLimiter, async (req, res) => {
  const username = getReqUsername(req);
  const settingsPath = resolveSafePath(__dirname, `settings_${username}.json`);
  try {
    const existing = readEncryptedJsonFile(settingsPath, {}) || {};
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const login = String(body.zusEzlaLogin ?? existing.zusEzlaLogin ?? '').trim();
    const servicePass = (body.zusEzlaServicePass && body.zusEzlaServicePass !== MASKED_SECRET)
      ? String(body.zusEzlaServicePass)
      : String(existing.zusEzlaServicePass || '');
    const zipPass = (body.zusEzlaZipPass && body.zusEzlaZipPass !== MASKED_SECRET)
      ? String(body.zusEzlaZipPass)
      : String(existing.zusEzlaZipPass || '');
    const nip = String(body.nip ?? existing.nip ?? '').replace(/\D/g, '');
    const dataOd = String(body.dataOd || '').trim();

    if (!login || !servicePass) {
      return res.status(400).json({ error: 'Enter your PUE ZUS B2B e-ZLA login email and service password first.' });
    }
    if (nip.length !== 10) {
      return res.status(400).json({ error: 'Valid 10-digit company NIP is required before syncing with PUE ZUS.' });
    }

    const result = await fetchPueZusEzlaReports({
      login,
      servicePass,
      nip,
      zipPass,
      dataOd,
      backendDir: __dirname
    });

    let mergeStats = { periods: [], added: 0, updated: 0, cancelled: 0 };
    const syncIso = new Date().toISOString();
    patchEncryptedJsonFile(settingsPath, {}, (latest = {}) => {
      mergeStats = mergeSickLeavePeriods(latest.sickLeavePeriods || [], result.periods);
      const next = {
        ...latest,
        sickLeavePeriods: mergeStats.periods,
        zusEzlaLastSyncAt: syncIso,
        zusEzlaLastSyncStatus: 'ok',
        zusEzlaLastSyncMessage: result.zusMessage || 'SUKCES',
        zusEzlaLastSyncCount: result.periods.length
      };
      if (body.saveCredentials !== false) {
        next.zusEzlaLogin = login;
        if (servicePass) next.zusEzlaServicePass = servicePass;
        if (zipPass) next.zusEzlaZipPass = zipPass;
        if (body.zusEzlaEnabled !== undefined) next.zusEzlaEnabled = Boolean(body.zusEzlaEnabled);
      }
      return next;
    });

    return res.json({
      success: true,
      zusCode: result.zusCode,
      zusMessage: result.zusMessage,
      dataOd: result.dataOd,
      reportCount: result.reportCount,
      parsedCount: result.periods.length,
      added: mergeStats.added,
      updated: mergeStats.updated,
      cancelled: mergeStats.cancelled,
      total: mergeStats.periods.length,
      periods: mergeStats.periods,
      lastSyncAt: syncIso,
      warnings: result.warnings || []
    });
  } catch (err) {
    const syncIso = new Date().toISOString();
    const errMsg = String(err?.message || 'PUE ZUS e-ZLA sync failed.');
    try {
      patchEncryptedJsonFile(settingsPath, {}, (latest = {}) => ({
        ...latest,
        zusEzlaLastSyncAt: syncIso,
        zusEzlaLastSyncStatus: 'error',
        zusEzlaLastSyncMessage: errMsg.slice(0, 240)
      }));
    } catch {}
    const status = Number.isInteger(err?.status) ? err.status : 502;
    return res.status(status).json({ error: errMsg, code: err?.code || 'ZUS_SYNC_ERROR', lastSyncAt: syncIso });
  }
});

// GET /api/account/export-bundle — GDPR / RODO Art. 15 & Art. 20 self-serve machine-readable export (redacted of secrets)
app.get('/api/account/export-bundle', (req, res) => {
  const username = req.authUser;
  try {
    const readOwn = (filename, fallback) => {
      const p = resolveSafePath(__dirname, filename);
      if (!fs.existsSync(p)) return fallback;
      return readEncryptedJsonFile(p, fallback);
    };
    const users = loadUsers();
    const u = users[username] || {};
    const rawSettings = readOwn(`settings_${username}.json`, {}) || {};
    const bundle = {
      exportedAt: new Date().toISOString(),
      legalBasis: 'GDPR / RODO Art. 15 & Art. 20 Data Portability Export',
      account: {
        username,
        role: u.role || 'jdg',
        email: u.email || '',
        emailVerified: Boolean(u.emailVerified),
        createdAt: u.createdAt || null,
        consentedAt: u.consentedAt || null,
        acceptedRiskWaiverVersion: u.acceptedRiskWaiverVersion || null
      },
      settings: sanitizeClientSettingsForAccountant(rawSettings),
      createdInvoices: readOwn(`created_invoices_${username}.json`, []),
      parsedDocuments: readOwn(`parsed_data_${username}.json`, []),
      customPartners: readOwn(`custom_partners_${username}.json`, []),
      paymentStatus: readOwn(`payment_status_${username}.json`, {})
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="the-accountant-rodo-export-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(bundle, null, 2));
  } catch (err) {
    logger.error('RODO export-bundle failed', { requestId: req.requestId, err });
    res.status(500).json({ error: 'Failed to export account data.' });
  }
});

// Mount Auth Lifecycle & Billing Routes
registerAuthRoutes(app, {
  baseDir: __dirname,
  loadUsers,
  patchUsers,
  authLimiter
});
registerBillingRoutes(app, {
  loadUsers,
  patchUsers
});

// Mount Accountant Portal & JDG Client-Accountant Delegation Routes
registerAccountantRoutes(app, {
  baseDir: __dirname,
  invoicesBaseDir: path.resolve(__dirname, '..', 'invoices'),
  loadUsers,
  lookupPkdByNip,
  authLimiter
});

// Structured JSON 404 & 500 catch-all middleware (prevents raw Express HTML error pages)
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err, req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload too large.' });
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'Malformed JSON request payload.' });
  }
  if (String(err?.message || '').includes('Not allowed by CORS')) {
    return res.status(403).json({ error: 'Origin not permitted by CORS policy.' });
  }
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) {
    logger.error('Unhandled API error', { requestId: req?.requestId, method: req?.method, path: req?.path, err });
  }
  res.status(status).json({
    error: status >= 500 ? 'Internal server error.' : (err?.message || 'Request failed.'),
    requestId: req?.requestId
  });
});

// Start Server
if (process.env.NODE_ENV !== 'test') {
  migratePlaintextVaultFiles();
  setStrictEncryptedReads(true);
  try { resetDemoAccountIfStale(__dirname); } catch (err) { console.error('[demo] reset failed:', err?.message || err); }

  // Non-reentrant background tax & cyclic invoice scheduler (P2-19)
  // Defaults to log-only mode unless SCHEDULER_LIVE_SEND=true so first boot cannot spam users.
  let schedulerRunning = false;
  const runSchedulerSafely = async () => {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
      resetDemoAccountIfStale(__dirname);
      await runDailyCheck();
      await syncMonthlyCeidgForAllUsers();
      await syncDailyPueEzlaForAllUsers();
    } catch (err) {
      console.error('[taxScheduler] Scheduled run failed:', err?.message || err);
    } finally {
      schedulerRunning = false;
    }
  };
  const SCHEDULER_INTERVAL_MS = 6 * 60 * 60 * 1000;
  setTimeout(runSchedulerSafely, 60 * 1000).unref();
  setInterval(runSchedulerSafely, SCHEDULER_INTERVAL_MS).unref();

  app.listen(port, () => {
    console.log('Backend server running at http://localhost:3001');
  });
}
