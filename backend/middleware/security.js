import crypto from 'crypto';
import path from 'path';

export const SESSION_COOKIE_NAME = 'acc_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const USERNAME_RE = /^[a-z0-9_-]{1,64}$/;

const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSecret() {
  if (process.env.SESSION_SECRET) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: SESSION_SECRET environment variable is required in production.');
  }
  return EPHEMERAL_DEV_SECRET;
}

export function sanitizeUsername(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (!USERNAME_RE.test(clean)) {
    const err = new Error('Invalid username format.');
    err.status = 400;
    throw err;
  }
  return clean;
}

export function resolveSafePath(baseDir, ...segments) {
  const base = path.resolve(baseDir);
  const target = path.resolve(base, ...segments);
  if (target !== base && !target.startsWith(base + path.sep)) {
    const err = new Error('Forbidden path.');
    err.status = 403;
    throw err;
  }
  return target;
}

export function createSessionToken(username, secret = getSessionSecret(), ttlMs = SESSION_TTL_MS, sessionVersion = 1) {
  const cleanUser = sanitizeUsername(username);
  const sv = Number.isInteger(sessionVersion) && sessionVersion > 0 ? sessionVersion : 1;
  const payload = Buffer.from(JSON.stringify({ u: cleanUser, sv, exp: Date.now() + ttlMs })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token, secret = getSessionSecret(), getExpectedVersion = null) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.u || !data?.exp || Date.now() > data.exp) return null;
    const cleanUser = sanitizeUsername(data.u);
    if (typeof getExpectedVersion === 'function') {
      const rawExpected = getExpectedVersion(cleanUser);
      const expectedSv = Number(rawExpected);
      if (rawExpected === null || rawExpected === undefined || !Number.isFinite(expectedSv) || expectedSv <= 0) {
        return null;
      }
      const tokenSv = Number(data.sv);
      if (!Number.isFinite(tokenSv) || tokenSv !== expectedSv) return null;
    }
    return cleanUser;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function setSessionCookie(res, username, secret = getSessionSecret(), sessionVersion = 1) {
  const token = createSessionToken(username, secret, SESSION_TTL_MS, sessionVersion);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_MS
  });
  return token;
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  });
}

export function requireAuth(secret = getSessionSecret(), { getSessionVersion, getUserRole } = {}) {
  return (req, res, next) => {
    const cookies = parseCookies(req);
    const bearer = req.headers?.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : null;
    const token = cookies[SESSION_COOKIE_NAME] || bearer;
    const sessionUser = verifySessionToken(token, secret, getSessionVersion);

    if (!sessionUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const requestedHeader = req.headers['x-user-username'];
    const requestedQuery = req.query?.username;
    const requestedBody = req.body && typeof req.body === 'object' ? req.body.username : undefined;
    const requested = requestedHeader || requestedQuery || requestedBody;
    if (requested) {
      try {
        const cleanReq = sanitizeUsername(requested);
        if (cleanReq !== sessionUser) {
          return res.status(403).json({ error: 'Forbidden: workspace mismatch.' });
        }
      } catch {
        return res.status(400).json({ error: 'Invalid username format.' });
      }
    }

    const resolvedRole = typeof getUserRole === 'function' ? getUserRole(sessionUser) : 'jdg';
    req.authUser = sessionUser;
    req.authRole = resolvedRole === 'accountant' ? 'accountant' : 'jdg';
    req.headers['x-user-username'] = sessionUser;
    next();
  };
}

export function requireRole(expectedRole) {
  return (req, res, next) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (req.authRole !== expectedRole) {
      return res.status(403).json({ error: `Forbidden: ${expectedRole} account required.` });
    }
    next();
  };
}

export function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 20, maxEntries = 10000 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    if (hits.size > maxEntries) {
      for (const [k, v] of hits) {
        if (now > v.resetAt) hits.delete(k);
      }
    }
    const entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({ error: 'Too many requests. Please try again later.', retryAfterSec: retrySec });
    }
    next();
  };
}

/**
 * Per-(IP + username) brute-force lockout guard for login & 2FA endpoints.
 */
export function createBruteForceGuard({ maxFailures = 5, windowMs = 15 * 60 * 1000, blockMs = 15 * 60 * 1000, maxEntries = 10000 } = {}) {
  const attempts = new Map();
  const extractUser = (req, explicitUser = '') =>
    String(explicitUser || req.body?.username || req.body?.identifier || '').trim().toLowerCase().slice(0, 64);
  const makeKeys = (req, explicitUser = '') => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const user = extractUser(req, explicitUser);
    const keys = [`${ip}|${user}`];
    if (user) keys.push(`acct|${user}`);
    return keys;
  };

  const rejectIfLocked = (res, keys) => {
    const now = Date.now();
    for (const key of keys) {
      const rec = attempts.get(key);
      if (rec?.blockedUntil && now < rec.blockedUntil) {
        const retrySec = Math.max(1, Math.ceil((rec.blockedUntil - now) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        res.status(429).json({
          error: `Account temporarily locked due to too many failed attempts. Try again in ${Math.ceil(retrySec / 60)} min.`,
          retryAfterSec: retrySec
        });
        return true;
      }
    }
    return false;
  };

  return {
    middleware(req, res, next) {
      if (!rejectIfLocked(res, makeKeys(req))) next();
    },
    /**
     * Call after the typed identifier (username OR e-mail) is resolved to the account:
     * the lock belongs to the account, whichever identifier the attacker types.
     * Returns true when it has already sent the 429 response.
     */
    rejectIfAccountLocked(req, res, resolvedUser) {
      return rejectIfLocked(res, makeKeys(req, resolvedUser));
    },
    recordFailure(req, explicitUser = '') {
      const now = Date.now();
      if (attempts.size > maxEntries) {
        for (const [k, v] of attempts) {
          if (now - v.firstAt > windowMs && (!v.blockedUntil || now >= v.blockedUntil)) {
            attempts.delete(k);
          }
        }
      }
      for (const key of makeKeys(req, explicitUser)) {
        const limit = key.startsWith('acct|') ? maxFailures * 2 : maxFailures;
        const rec = attempts.get(key);
        if (!rec || now - rec.firstAt > windowMs) {
          attempts.set(key, { count: 1, firstAt: now, blockedUntil: 0 });
          continue;
        }
        rec.count += 1;
        if (rec.count >= limit) {
          rec.blockedUntil = now + blockMs;
        }
      }
    },
    reset(req, explicitUser = '') {
      for (const key of makeKeys(req, explicitUser)) {
        attempts.delete(key);
      }
    }
  };
}

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // blob: lets the PDF.js preview read the locally generated PDF blob
  "connect-src 'self' blob:",
  "frame-src 'self' blob:",
  // blob: PDF previews (jsPDF → iframe) inherit this policy; browsers render PDFs via a plugin governed by object-src
  "object-src 'self' blob:",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

export function buildCorsOptions() {
  const configured = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  return {
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (configured.includes(origin)) return callback(null, true);
      if (process.env.NODE_ENV !== 'production' && /^https?:\/\/[^/]+:(5173|4173|3000)$/.test(origin)) {
        return callback(null, true);
      }
      callback(new Error('Not allowed by CORS'));
    },
    credentials: true
  };
}
