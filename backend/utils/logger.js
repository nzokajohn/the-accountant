import crypto from 'crypto';

const SENSITIVE_KEY_RE = /pass|secret|token|cookie|authorization|privatekey|apikey|api_key|recoverykey|totp|signature/i;

export function redactPiiString(input) {
  if (typeof input !== 'string') return input;
  return input
    // Polish IBAN (PL + 26 digits, with or without spaces)
    .replace(/\bPL\s?\d{2}(?:\s?\d{4}){6}\b/gi, '[REDACTED_IBAN]')
    // 11-digit PESEL
    .replace(/(?<![\d-])\d{11}(?![\d-])/g, '[REDACTED_PESEL]')
    // 10-digit NIP
    .replace(/(?<![\d-])\d{10}(?![\d-])/g, '[REDACTED_NIP]')
    // Email addresses
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    // Bearer / Basic headers
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [REDACTED]');
}

export function sanitizeLogMeta(value, depth = 0) {
  if (depth > 4) return '[MAX_DEPTH]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactPiiString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactPiiString(value.message || ''),
      code: value.code || undefined
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map(item => sanitizeLogMeta(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeLogMeta(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

const LEVEL_WEIGHT = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

function getMinLevel() {
  if (process.env.NODE_ENV === 'test' && !process.env.LOG_LEVEL) return LEVEL_WEIGHT.error;
  const raw = String(process.env.LOG_LEVEL || 'info').toLowerCase();
  return LEVEL_WEIGHT[raw] ?? LEVEL_WEIGHT.info;
}

export function emitLog(level, msg, meta = {}) {
  const weight = LEVEL_WEIGHT[level] ?? LEVEL_WEIGHT.info;
  if (weight < getMinLevel()) return null;
  const entry = {
    ts: new Date().toISOString(),
    level,
    msg: redactPiiString(String(msg || '')),
    ...sanitizeLogMeta(meta)
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
  return entry;
}

export const logger = {
  debug: (msg, meta) => emitLog('debug', msg, meta),
  info: (msg, meta) => emitLog('info', msg, meta),
  warn: (msg, meta) => emitLog('warn', msg, meta),
  error: (msg, meta) => emitLog('error', msg, meta)
};

export function requestIdMiddleware(req, res, next) {
  const incoming = String(req.headers?.['x-request-id'] || '').trim();
  const requestId = /^[a-zA-Z0-9._-]{8,64}$/.test(incoming)
    ? incoming
    : crypto.randomBytes(8).toString('hex');
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
