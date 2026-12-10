/**
 * ksef.js — KSeF Production API Integration
 * Handles token-based auth, invoice fetching, FA(2) XML parsing.
 *
 * KSeF RSA Public Key:
 *   The embedded key below is the MF production key (valid 2024-2026).
 *   If it expires, download the new certificate from:
 *   https://ksef.mf.gov.pl/repozytorium-certyfikatow
 *   and set KSEF_PUBLIC_KEY env variable with the PEM public key.
 */

import crypto from 'crypto';
import https from 'https';
import zlib from 'zlib';
import { XMLParser } from 'fast-xml-parser';
import { callAiJson } from './aiClient.js';
import { fetchNbpRateBeforeDate } from '../frontend/src/utils/nbpRates.js';

const KSEF_BASE_PATH = '/v2';
const KSEF_HOSTNAME_PROD = 'api.ksef.mf.gov.pl';
const KSEF_HOSTNAME_TEST = 'api-test.ksef.mf.gov.pl';
const KSEF_HOSTNAME_DEMO = 'api-demo.ksef.mf.gov.pl';

export function getKsefHostname(env = 'prod') {
  if (process.env.NODE_ENV === 'production') return KSEF_HOSTNAME_PROD;
  if (env === 'test') return KSEF_HOSTNAME_TEST;
  if (env === 'demo') return KSEF_HOSTNAME_DEMO;
  return KSEF_HOSTNAME_PROD;
}

export function setKsefEnvironment(env = 'prod') {
  return getKsefHostname(env);
}

function resolveHostname(env, headers = {}) {
  if (process.env.NODE_ENV === 'production') return KSEF_HOSTNAME_PROD;
  if (headers?.['x-ksef-hostname']) return headers['x-ksef-hostname'];
  return getKsefHostname(env || 'prod');
}

// ─── Sliding-Window Rate Limiter & Retry-After Backoff ────────────────────────

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const KSEF_BUCKET_LIMITS = {
  xml: { perMin: 14, perHour: 58 },          // KSeF 2.0 limit: 16/min, 64/h
  query: { perMin: 14, perHour: 18 },        // KSeF 2.0 limit: 16/min, 20/h
  export: { perMin: 12, perHour: 18 },       // KSeF 2.0 limit: 16/min, 20/h
  exportStatus: { perMin: 45, perHour: 540 } // KSeF 2.0 limit: 60/min, 600/h
};

const bucketTimestamps = {
  xml: [],
  query: [],
  export: [],
  exportStatus: []
};

export async function acquireRateLimitSlot(bucket = 'xml') {
  const limits = KSEF_BUCKET_LIMITS[bucket];
  if (!limits) return;
  const stamps = bucketTimestamps[bucket] || (bucketTimestamps[bucket] = []);

  while (true) {
    const now = Date.now();
    // Prune timestamps older than 1 hour
    while (stamps.length > 0 && now - stamps[0] >= 3600_000) {
      stamps.shift();
    }
    const minWindow = stamps.filter(t => now - t < 60_000);
    if (minWindow.length < limits.perMin && stamps.length < limits.perHour) {
      stamps.push(now);
      return;
    }
    let waitMs = 1000;
    if (minWindow.length >= limits.perMin) {
      waitMs = Math.max(waitMs, 60_200 - (now - minWindow[0]));
    }
    if (stamps.length >= limits.perHour) {
      waitMs = Math.max(waitMs, 3600_200 - (now - stamps[0]));
    }
    const cappedWait = Math.min(waitMs, 65_000);
    console.log(`[KSeF RateLimiter:${bucket}] Throttling ${Math.ceil(cappedWait / 1000)}s to stay under MF KSeF quota.`);
    await sleep(cappedWait);
  }
}

function parseRetryAfterSeconds(headers) {
  const raw = headers?.['retry-after'];
  if (!raw) return null;
  const num = Number(raw);
  if (Number.isFinite(num) && num >= 0) return num;
  const dateMs = Date.parse(raw);
  if (!Number.isNaN(dateMs)) return Math.max(0, Math.ceil((dateMs - Date.now()) / 1000));
  return null;
}

async function requestWithBackoff(requestFn, maxRetries = 5, initialDelay = 1000) {
  let delay = initialDelay;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await requestFn();
    } catch (error) {
      const is490 = error.statusCode === 490 || String(error.message).includes('490');
      if (is490) {
        console.warn('[KSeF] Rate limit (490) received from KSeF. Halting requests immediately to prevent 1-hour ban.');
        throw error;
      }
      const is429 = error.statusCode === 429 || String(error.message).includes('429');
      if (is429) {
        const retrySec = Number.isFinite(error.retryAfterSec) ? error.retryAfterSec : null;
        if (retrySec !== null && retrySec <= 120 && attempt < maxRetries - 1) {
          console.warn(`[KSeF] HTTP 429 received. Honoring Retry-After: waiting ${retrySec + 1}s...`);
          await sleep((retrySec + 1) * 1000);
          continue;
        }
        console.warn('[KSeF] Rate limit (429) received without short Retry-After. Halting batch to prevent 1-hour ban.');
        throw error;
      }
      // 4xx = MF rejected the request (validation/auth); retrying cannot succeed
      if (error.statusCode >= 400 && error.statusCode < 500) throw error;
      if (attempt < maxRetries - 1) {
        await sleep(delay);
        delay *= 2;
      } else {
        throw error;
      }
    }
  }
}

function ksefRequestRaw(method, path, body = null, headers = {}, env = null) {
  return new Promise((resolve, reject) => {
    const bodyStr = body ? JSON.stringify(body) : null;
    const cleanHeaders = { ...headers };
    delete cleanHeaders['x-ksef-hostname'];
    const options = {
      hostname: resolveHostname(env, headers),
      port: 443,
      path: KSEF_BASE_PATH + path,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...cleanHeaders,
        ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {})
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 400) {
            const err = new Error(`KSeF ${res.statusCode}: ${JSON.stringify(parsed)}`);
            err.statusCode = res.statusCode;
            err.retryAfterSec = parseRetryAfterSeconds(res.headers);
            reject(err);
          } else {
            resolve(parsed);
          }
        } catch {
          if (res.statusCode >= 400) {
            const err = new Error(`KSeF non-JSON (${res.statusCode}): ${data.slice(0, 300)}`);
            err.statusCode = res.statusCode;
            err.retryAfterSec = parseRetryAfterSeconds(res.headers);
            reject(err);
          } else {
            resolve(data);
          }
        }
      });
    });

    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function ksefRequest(method, path, body = null, headers = {}, env = null) {
  return requestWithBackoff(() => ksefRequestRaw(method, path, body, headers, env));
}

function ksefRequestXmlRaw(method, path, xmlString, headers = {}, env = null) {
  return new Promise((resolve, reject) => {
    const bodyBuf = Buffer.from(String(xmlString || ''), 'utf8');
    const cleanHeaders = { ...headers };
    delete cleanHeaders['x-ksef-hostname'];
    const options = {
      hostname: resolveHostname(env, headers),
      port: 443,
      path: KSEF_BASE_PATH + path,
      method,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Accept': 'application/json',
        ...cleanHeaders,
        'Content-Length': bodyBuf.length
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 400) {
            const err = new Error(`KSeF ${res.statusCode}: ${JSON.stringify(parsed)}`);
            err.statusCode = res.statusCode;
            err.retryAfterSec = parseRetryAfterSeconds(res.headers);
            reject(err);
          } else {
            resolve(parsed);
          }
        } catch {
          if (res.statusCode >= 400) {
            const err = new Error(`KSeF XML non-JSON (${res.statusCode}): ${data.slice(0, 300)}`);
            err.statusCode = res.statusCode;
            err.retryAfterSec = parseRetryAfterSeconds(res.headers);
            reject(err);
          } else {
            resolve(data);
          }
        }
      });
    });

    req.on('error', reject);
    req.write(bodyBuf);
    req.end();
  });
}

function ksefRequestXml(method, path, xmlString, headers = {}, env = null) {
  return requestWithBackoff(() => ksefRequestXmlRaw(method, path, xmlString, headers, env));
}

function ksefDownloadRaw(urlPath, sessionToken, env = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: resolveHostname(env),
      port: 443,
      path: KSEF_BASE_PATH + urlPath,
      method: 'GET',
      headers: { 
        'Accept': 'application/xml, application/octet-stream;q=0.9, */*;q=0.5', // invoice XML + UPO are application/xml (openapi.json)
        'Authorization': `Bearer ${sessionToken}` 
      }
    };
    const req = https.request(options, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode >= 400) {
          const err = new Error(`KSeF download ${res.statusCode}`);
          err.statusCode = res.statusCode;
          err.retryAfterSec = parseRetryAfterSeconds(res.headers);
          reject(err);
        } else {
          resolve(Buffer.concat(chunks).toString('utf8'));
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function ksefDownload(urlPath, sessionToken, env = null) {
  return requestWithBackoff(() => ksefDownloadRaw(urlPath, sessionToken, env));
}

// ─── Auth Steps ───────────────────────────────────────────────────────────────

export async function getLatestCertificate(env = null) {
  const data = await ksefRequest('GET', '/security/public-key-certificates', null, {}, env);
  const certInfo = (data || []).find(c => c.usage && c.usage.includes('KsefTokenEncryption'));
  if (!certInfo) {
    throw new Error('KSeF token encryption certificate not found');
  }
  return certInfo;
}

export async function getChallenge(arg1, arg2) {
  const env = ['prod', 'test', 'demo'].includes(arg1) ? arg1 : (['prod', 'test', 'demo'].includes(arg2) ? arg2 : null);
  return ksefRequest('POST', '/auth/challenge', null, {}, env);
}

export function buildAuthTokenRequestXml({ challenge, nip }) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  const cleanChallenge = String(challenge || '').replace(/[<>&"']/g, '');
  if (!/^\d{10}$/.test(cleanNip) || !cleanChallenge) {
    throw new Error('Valid 10-digit NIP and KSeF challenge are required to build AuthTokenRequest XML.');
  }
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<AuthTokenRequest xmlns="http://ksef.mf.gov.pl/auth/token/2.0">',
    `  <Challenge>${cleanChallenge}</Challenge>`,
    '  <ContextIdentifier>',
    `    <Nip>${cleanNip}</Nip>`,
    '  </ContextIdentifier>',
    '  <SubjectIdentifierType>certificateSubject</SubjectIdentifierType>',
    '</AuthTokenRequest>'
  ].join('\n');
}

export function encryptToken(tokenValue, challenge, timestamp, certBase64, timestampMsOverride = null) {
  const timestampMs = Number.isFinite(timestampMsOverride) ? timestampMsOverride : Date.parse(timestamp);
  const plaintext = `${tokenValue}|${timestampMs}`;
  
  const certPem = `-----BEGIN CERTIFICATE-----\n${certBase64.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----`;
  const publicKey = crypto.createPublicKey(certPem);

  const encrypted = crypto.publicEncrypt(
    {
      key: publicKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
      mgf1Hash: 'sha256'
    },
    Buffer.from(plaintext, 'utf8')
  );
  return encrypted.toString('base64');
}

export async function initSession(nip, challenge, encryptedToken, publicKeyId, env = null) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  return ksefRequest('POST', '/auth/ksef-token', {
    challenge,
    contextIdentifier: { type: 'Nip', value: cleanNip },
    encryptedToken,
    ...(publicKeyId ? { publicKeyId } : {})
  }, {}, env);
}

export async function pollSession(referenceNumber, authenticationToken, maxRetries = 18, env = null) {
  for (let i = 0; i < maxRetries; i++) {
    await sleep(1500);
    try {
      const data = await ksefRequest('GET', `/auth/${referenceNumber}`, null, {
        Authorization: `Bearer ${authenticationToken}`
      }, env);
      const code = data?.status?.code;
      if (code === 200) return data;
      if (code && code >= 400) {
        const details = Array.isArray(data?.status?.details) ? data.status.details.join(' ') : '';
        throw new Error(`KSeF auth rejected (${code}): ${data?.status?.description || ''} ${details}`.trim());
      }
    } catch (e) {
      if (String(e.message || '').startsWith('KSeF auth rejected')) throw e;
      if (e.statusCode >= 400 && e.statusCode !== 429) {
        throw new Error(`KSeF auth status check failed: ${e.message}`);
      }
    }
  }
  throw new Error('KSeF authentication polling timeout');
}

export async function redeemAuthTokens(authenticationToken, env = null) {
  const data = await ksefRequest('POST', '/auth/token/redeem', null, {
    Authorization: `Bearer ${authenticationToken}`
  }, env);
  if (!data?.accessToken?.token) {
    throw new Error('KSeF token redeem did not return accessToken');
  }
  return {
    accessToken: data.accessToken.token,
    accessValidUntil: data.accessToken.validUntil || '',
    refreshToken: data.refreshToken?.token || '',
    refreshValidUntil: data.refreshToken?.validUntil || ''
  };
}

export async function redeemToken(authenticationToken, env = null) {
  const tokens = await redeemAuthTokens(authenticationToken, env);
  return tokens.accessToken;
}

export async function refreshAccessToken(refreshToken, env = null) {
  const data = await ksefRequest('POST', '/auth/token/refresh', null, {
    Authorization: `Bearer ${refreshToken}`
  }, env);
  if (!data?.accessToken?.token) {
    throw new Error('KSeF token refresh did not return accessToken');
  }
  return data.accessToken.token;
}

/**
 * Submits a Profil Zaufany / XAdES-signed AuthTokenRequest XML directly to live MF KSeF 2.0,
 * polls until authenticated, redeems JWT session + refreshToken, and automatically mints
 * a permanent InvoiceRead + InvoiceWrite KSeF token for seamless background sync.
 */
export function extractContextNipFromJwt(jwtToken) {
  if (!jwtToken || typeof jwtToken !== 'string') return '';
  const parts = jwtToken.split('.');
  if (parts.length < 2) return '';
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const cit = String(claims?.cit || claims?.contextIdentifierType || claims?.contextIdentifier?.type || claims?.context?.type || '').toLowerCase();
    const raw =
      (cit === 'nip' || !cit ? (claims?.civ ?? '') : '') ||
      claims?.contextIdentifier?.value ||
      claims?.context?.identifier ||
      claims?.context?.value ||
      claims?.contextNip ||
      claims?.ctxNip ||
      (claims?.contextIdentifierType === 'Nip' ? claims?.contextIdentifierValue : '') ||
      '';
    const digits = String(raw || '').replace(/\D/g, '');
    return /^\d{10}$/.test(digits) ? digits : '';
  } catch {
    return '';
  }
}

export async function authorizeXadesAndMintToken({ signedXml, env = 'prod' }) {
  const cleanXml = String(signedXml || '').replace(/^\uFEFF/, '');
  if (!cleanXml.trim()) {
    throw new Error('Signed XAdES XML content is empty.');
  }

  const xadesPath = env === 'test'
    ? '/auth/xades-signature?verifyCertificateChain=false'
    : '/auth/xades-signature';

  const initRes = await ksefRequestXml('POST', xadesPath, cleanXml, {}, env);
  const authRef = initRes?.referenceNumber;
  const authToken = initRes?.authenticationToken?.token || initRes?.authenticationToken;
  if (!authRef || !authToken) {
    throw new Error('KSeF XAdES authentication did not return a referenceNumber.');
  }

  const authStatus = await pollSession(authRef, authToken, 20, env);
  const tokens = await redeemAuthTokens(authToken, env);

  let mintedToken = '';
  let mintedTokenRef = '';
  let tokenStatusNip = '';
  try {
    const genRes = await ksefRequest(
      'POST',
      '/tokens',
      {
        permissions: ['InvoiceRead', 'InvoiceWrite'],
        description: 'The Accountant — Autoryzacja Profil Zaufany'
      },
      { Authorization: `Bearer ${tokens.accessToken}` },
      env
    );
    mintedToken = genRes?.token || '';
    mintedTokenRef = genRes?.referenceNumber || '';

    if (mintedTokenRef) {
      for (let i = 0; i < 6; i++) {
        await sleep(1200);
        try {
          const st = await ksefRequest('GET', `/tokens/${mintedTokenRef}`, null, {
            Authorization: `Bearer ${tokens.accessToken}`
          }, env);
          const ctxVal = String(st?.contextIdentifier?.value || '').replace(/\D/g, '');
          if (/^\d{10}$/.test(ctxVal)) tokenStatusNip = ctxVal;
          const statusStr = typeof st?.status === 'string' ? st.status : st?.status?.code;
          if (statusStr === 'Active') break;
          if (statusStr === 'Failed' || statusStr === 'Revoked') break;
        } catch {
          break;
        }
      }
    }
  } catch (mintErr) {
    console.warn('[KSeF XAdES] Token auto-mint skipped (refreshToken remains active):', mintErr.message);
  }

  const statusNip = String(
    authStatus?.contextIdentifier?.value ||
    authStatus?.context?.identifier ||
    ''
  ).replace(/\D/g, '');
  const authenticatedNip =
    (/^\d{10}$/.test(statusNip) ? statusNip : '') ||
    extractContextNipFromJwt(tokens.accessToken) ||
    extractContextNipFromJwt(tokens.refreshToken) ||
    tokenStatusNip;

  return {
    accessToken: tokens.accessToken,
    accessValidUntil: tokens.accessValidUntil,
    refreshToken: tokens.refreshToken,
    refreshValidUntil: tokens.refreshValidUntil,
    ksefToken: mintedToken,
    ksefTokenRef: mintedTokenRef,
    authReferenceNumber: authRef,
    authenticatedNip,
    authenticationMethodInfo: authStatus?.authenticationMethodInfo || null
  };
}

export async function terminateSession(sessionToken) {
  // KSeF v2 uses stateless JWT session tokens; explicit termination is not required.
}

// ─── Invoice Fetching ─────────────────────────────────────────────────────────

export async function getLimitsContext(sessionToken, env = null) {
  try {
    return await ksefRequest('GET', '/limits/context', null, { Authorization: `Bearer ${sessionToken}` }, env);
  } catch {
    return null;
  }
}

export async function queryInvoices(sessionToken, nip, dateFrom, dateTo, subjectType = 'Subject1', env = null) {
  // KSeF API Jackson parser might crash on ISO strings with milliseconds
  const fromClean = dateFrom.includes('.') ? dateFrom.split('.')[0] + 'Z' : dateFrom;
  const toClean   = dateTo.includes('.') ? dateTo.split('.')[0] + 'Z' : dateTo;

  // MF incremental scenario: filter by PermanentStorage date, sort Asc. Filtering by issue date misses invoices
  // issued earlier but stored in KSeF after the last sync (offline/late submissions).
  // On isTruncated (10 000 cap) move `from` to the last record's storage date and reset pageOffset.
  const allRefs = new Set();
  const pageSize = 100;
  let windowFrom = fromClean;
  let pageOffset = 0;
  for (let guard = 0; guard < 1000; guard++) {
    await acquireRateLimitSlot('query');
    const data = await ksefRequest(
      'POST', `/invoices/query/metadata?pageSize=${pageSize}&pageOffset=${pageOffset}&sortOrder=Asc`,
      {
        subjectType,
        dateRange: {
          dateType: 'PermanentStorage',
          from: windowFrom,
          to: toClean
        }
      },
      { Authorization: `Bearer ${sessionToken}` },
      env
    );
    const pageItems = Array.isArray(data?.invoices) ? data.invoices : [];
    for (const h of pageItems) {
      if (h?.ksefNumber) allRefs.add(h.ksefNumber);
    }
    if (!data?.hasMore) break;
    const lastStored = pageItems[pageItems.length - 1]?.permanentStorageDate;
    if (data?.isTruncated && lastStored) {
      windowFrom = String(lastStored);
      pageOffset = 0;
    } else {
      pageOffset++;
    }
  }
  return [...allRefs];
}

export async function downloadInvoiceXml(sessionToken, ksefRef, env = null) {
  await acquireRateLimitSlot('xml');
  return ksefDownload(`/invoices/ksef/${ksefRef}`, sessionToken, env);
}

function downloadExternalBuffer(urlStr) {
  return new Promise((resolve, reject) => {
    const req = https.get(urlStr, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return downloadExternalBuffer(res.headers.location).then(resolve, reject);
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode >= 400) {
          reject(new Error(`Package download HTTP ${res.statusCode}`));
        } else {
          resolve(Buffer.concat(chunks));
        }
      });
    });
    req.on('error', reject);
  });
}

/**
 * Pure Node stdlib PKZIP Central Directory extractor for KSeF export packages.
 */
export function extractXmlFilesFromZipBuffer(zipBuf) {
  const files = [];
  if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) return files;

  // Locate End of Central Directory (EOCD: 0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return files;

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < totalEntries && cdOffset + 46 <= zipBuf.length; i++) {
    if (zipBuf.readUInt32LE(cdOffset) !== 0x02014b50) break;
    const method = zipBuf.readUInt16LE(cdOffset + 10);
    const compSize = zipBuf.readUInt32LE(cdOffset + 20);
    const nameLen = zipBuf.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuf.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuf.readUInt16LE(cdOffset + 32);
    const localOffset = zipBuf.readUInt32LE(cdOffset + 42);
    const filename = zipBuf.slice(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (!filename.toLowerCase().endsWith('.xml') || localOffset + 30 > zipBuf.length) continue;
    if (zipBuf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const lNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compData = zipBuf.slice(dataStart, dataStart + compSize);

    let rawXml = '';
    if (method === 0) rawXml = compData.toString('utf8');
    else if (method === 8) rawXml = zlib.inflateRawSync(compData).toString('utf8');
    if (rawXml) files.push({ filename, xml: rawXml });
  }
  return files;
}

/**
 * KSeF 2.0 Async Bulk Package Export (POST /invoices/exports -> poll -> decrypt AES-256-CBC -> unzip XMLs).
 * Downloads hundreds of invoices in ~2-4 API calls without consuming the 64/h single-XML quota.
 */
export async function exportInvoicesBulk(sessionToken, { dateFrom, dateTo, subjectType = 'Subject1', certBase64, env = null }) {
  const fromClean = dateFrom.includes('.') ? dateFrom.split('.')[0] + 'Z' : dateFrom;
  const toClean = dateTo.includes('.') ? dateTo.split('.')[0] + 'Z' : dateTo;

  const aesKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(16);
  const pubPem = `-----BEGIN CERTIFICATE-----\n${certBase64.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----`;
  const encryptedSymmetricKey = crypto.publicEncrypt(
    { key: pubPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    aesKey
  ).toString('base64');

  await acquireRateLimitSlot('export');
  const exportInit = await ksefRequest(
    'POST',
    '/invoices/exports',
    {
      encryption: {
        encryptedSymmetricKey,
        initializationVector: iv.toString('base64')
      },
      filters: {
        subjectType,
        dateRange: { dateType: 'PermanentStorage', from: fromClean, to: toClean }
      }
    },
    { Authorization: `Bearer ${sessionToken}` },
    env
  );

  const exportRef = exportInit?.referenceNumber;
  if (!exportRef) throw new Error('KSeF bulk export did not return referenceNumber');

  const pollDelays = [4000, 5000, 7000, 10000, 12000, 15000, 15000, 15000, 15000, 15000];
  let exportResult = null;
  for (let p = 0; p < pollDelays.length; p++) {
    await sleep(pollDelays[p]);
    await acquireRateLimitSlot('exportStatus');
    const statusData = await ksefRequest('GET', `/invoices/exports/${exportRef}`, null, {
      Authorization: `Bearer ${sessionToken}`
    }, env);
    const code = statusData?.status?.code;
    if (code === 200) {
      exportResult = statusData;
      break;
    }
    if (code >= 400) {
      throw new Error(`KSeF bulk export failed (${code}): ${statusData?.status?.description || ''}`);
    }
  }

  if (!exportResult) throw new Error('KSeF bulk export timed out waiting for package');

  const parts = Array.isArray(exportResult?.package?.parts) ? exportResult.package.parts : [];
  const xmlEntries = [];
  for (const part of parts) {
    if (!part?.url) continue;
    const encryptedBuf = await downloadExternalBuffer(part.url);
    const decipher = crypto.createDecipheriv('aes-256-cbc', aesKey, iv);
    const zipBuf = Buffer.concat([decipher.update(encryptedBuf), decipher.final()]);
    const extracted = extractXmlFilesFromZipBuffer(zipBuf);
    xmlEntries.push(...extracted);
  }
  return xmlEntries;
}

// ─── FA(3) XML Parser ─────────────────────────────────────────────────────────

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: true,
  parseAttributeValue: true,
  trimValues: true,
  isArray: (name) => ['FaWiersz', 'Podmiot2', 'Zalacznik'].includes(name),
  removeNSPrefix: true,
  // Invoice numbers are text: "1.10" must not become 1.1, "0012" must keep its zeros.
  stopNodes: ['*.P_2', '*.NrFaKorygowanej', '*.NrFaZaliczkowej'],
  numberParseOptions: {
    hex: false,
    leadingZeros: false,
    eNotation: false,
    skipLike: /^\d{10,}$/
  }
});

function extractPartyTaxId(daneId = {}, fallbackPrefix = '') {
  if (!daneId) return '';
  if (daneId.NIP) return `${fallbackPrefix && fallbackPrefix !== 'PL' ? fallbackPrefix : ''}${String(daneId.NIP).trim()}`;
  if (daneId.KodUE && daneId.NrVatUE) return `${String(daneId.KodUE).trim()}${String(daneId.NrVatUE).trim()}`;
  if (daneId.NrID) return `${daneId.KodKraju ? String(daneId.KodKraju).trim() : ''}${String(daneId.NrID).trim()}`;
  return '';
}

export function parseKsefXml(xmlStr, ksefRef, subjectType) {
  let parsed;
  try { parsed = xmlParser.parse(xmlStr); } catch (e) {
    console.error('[KSeF] XML parse error:', e.message);
    return null;
  }

  // FA(2) or FA(3) root can have namespace prefix or not (prefix is removed by removeNSPrefix)
  const root = parsed?.Faktura || Object.values(parsed || {}).find(v => v?.Fa || v?.Podmiot1) || {};
  const fa = root?.Fa || {};
  const podmiot1 = root?.Podmiot1 || {};
  const podmiot2 = Array.isArray(root?.Podmiot2) ? root.Podmiot2[0] : (root?.Podmiot2 || {});

  const extractAddress = (adresObj) => {
    if (!adresObj) return '';
    if (adresObj.AdresL1) {
      return [adresObj.AdresL1, adresObj.AdresL2].filter(Boolean).join(', ');
    }
    const pol = adresObj.AdresPol;
    const zagr = adresObj.AdresZagraniczny;
    const target = pol || zagr;
    if (target) {
      const street = target.Ulica ? `${target.Ulica} ${target.NrDomu || ''}${target.NrLokalu ? '/' + target.NrLokalu : ''}`.trim() : '';
      const city = `${target.KodPocztowy || ''} ${target.Miejscowosc || ''}`.trim();
      const country = target.Kraj || (pol ? 'PL' : '');
      return [street, city, country].filter(Boolean).join(', ');
    }
    return '';
  };

  const sellerNip  = extractPartyTaxId(podmiot1?.DaneIdentyfikacyjne, String(podmiot1?.PrefiksPodatnika || '').trim());
  const sellerName = podmiot1?.DaneIdentyfikacyjne?.Nazwa || 
                     [podmiot1?.DaneIdentyfikacyjne?.ImiePierwsze, podmiot1?.DaneIdentyfikacyjne?.Nazwisko].filter(Boolean).join(' ') || 
                     podmiot1?.DaneIdentyfikacyjne?.Firma || '';
  const sellerAddress = extractAddress(podmiot1?.Adres);
  const sellerEmail = podmiot1?.DaneKontaktowe?.Email || '';

  const buyerNip   = extractPartyTaxId(podmiot2?.DaneIdentyfikacyjne);
  const buyerName  = podmiot2?.DaneIdentyfikacyjne?.Nazwa || 
                     [podmiot2?.DaneIdentyfikacyjne?.ImiePierwsze, podmiot2?.DaneIdentyfikacyjne?.Nazwisko].filter(Boolean).join(' ') || 
                     podmiot2?.DaneIdentyfikacyjne?.Firma || '';
  const buyerAddress = extractAddress(podmiot2?.Adres);
  const buyerEmail = podmiot2?.DaneKontaktowe?.Email || '';

  const invoiceNumber = String(fa?.P_2 || ksefRef);
  const issueDate = String(fa?.P_1 || '').split('T')[0];
  // Tax point (art. 19a VAT): P_6, else end of the billing period (OkresFa P_6_Do, periodic invoices),
  // else the latest per-line sale date P_6A; falls back to P_1 below.
  const lineSaleDates = (Array.isArray(fa?.FaWiersz) ? fa.FaWiersz : (fa?.FaWiersz ? [fa.FaWiersz] : []))
    .map(w => String(w?.P_6A || '').split('T')[0]).filter(Boolean).sort();
  const saleDate  = String(fa?.P_6 || fa?.OkresFa?.P_6_Do || lineSaleDates[lineSaleDates.length - 1] || '').split('T')[0];
  const currency  = String(fa?.KodWaluty || 'PLN').trim().toUpperCase();
  const grossTotal = parseFloat(fa?.P_15 || 0);
  
  let netTotal = 0;
  let hasHeaderNet = false;
  for (const key in fa) {
    if (key.startsWith('P_13_')) {
      const val = parseFloat(Array.isArray(fa[key]) ? fa[key][0] : (fa[key] || 0));
      if (!isNaN(val)) {
        netTotal += val;
        hasHeaderNet = true;
      }
    }
  }
  if (isNaN(netTotal)) netTotal = 0;

  let vatTotal = 0;
  for (const key in fa) {
    // P_14_5 = VAT under the EU OSS procedure, due in another member state, not Polish VAT.
    if (key.startsWith('P_14_') && !key.endsWith('W') && key !== 'P_14_5') {
      const val = parseFloat(Array.isArray(fa[key]) ? fa[key][0] : (fa[key] || 0));
      if (!isNaN(val)) vatTotal += val;
    }
  }
  if (isNaN(vatTotal)) vatTotal = 0;

  const invoiceType = String(fa?.RodzajFaktury || 'VAT').trim().toUpperCase();
  const isForeign = currency !== 'PLN';

  let vatTotalPlnFromXml = 0;
  let hasVatPln = false;
  for (const key in fa) {
    if (key.startsWith('P_14_') && key.endsWith('W')) {
      const val = parseFloat(Array.isArray(fa[key]) ? fa[key][0] : (fa[key] || 0));
      if (!isNaN(val)) {
        vatTotalPlnFromXml += val;
        hasVatPln = true;
      }
    }
  }

  // Foreign FX rate priority (P1-05): (1) explicit KursWaluty / KursWalutyZ, (2) implied |ΣP_14_xW / ΣP_14_x|, else fxMissing=true (resolved via NBP T-1 in processSyncedXml)
  const wierszeList = Array.isArray(fa?.FaWiersz) ? fa.FaWiersz : (fa?.FaWiersz ? [fa.FaWiersz] : []);
  const explicitKursRow = wierszeList.find(w => parseFloat(w?.KursWaluty || w?.KursWalutyZ) > 0);
  const explicitRate = parseFloat(fa?.KursWaluty || fa?.KursWalutyZ || explicitKursRow?.KursWaluty || explicitKursRow?.KursWalutyZ || 0);
  const impliedRate = (hasVatPln && Math.abs(vatTotal) > 0) ? Math.abs(vatTotalPlnFromXml / vatTotal) : 0;

  let rate = 1.0;
  let fxMissing = false;
  if (isForeign) {
    if (explicitRate > 0) {
      rate = explicitRate;
    } else if (impliedRate > 0) {
      rate = Math.round(impliedRate * 10000) / 10000;
    } else {
      rate = null;
      fxMissing = true;
    }
  }

  const grossTotalPln = !isForeign ? grossTotal : (fxMissing ? 0 : Math.round(grossTotal * rate * 100) / 100);
  let netTotalPln = !isForeign ? netTotal : (fxMissing ? 0 : Math.round(netTotal * rate * 100) / 100);
  let vatTotalPln = hasVatPln ? vatTotalPlnFromXml : (!isForeign ? vatTotal : (fxMissing ? 0 : Math.round(vatTotal * rate * 100) / 100));

  const naglowek = root?.Naglowek || {};
  const ksefCreationRaw = String(naglowek?.DataWytworzeniaFa || naglowek?.DataWytworzenia || '');
  let ksefCreationTimestamp = '';
  if (ksefCreationRaw) {
    ksefCreationTimestamp = ksefCreationRaw
      .replace('T', ' ')
      .replace(/\.\d+.*$/, '')
      .replace(/Z$/, '')
      .replace(/[+-]\d{2}:\d{2}$/, '');
  }

  // Extract payment details and status
  const platnoscArray = Array.isArray(fa?.Platnosc) ? fa.Platnosc : (fa?.Platnosc ? [fa.Platnosc] : []);
  let isPaidKsef = false;
  let paidAmountKsef = 0;
  let paymentDateKsef = null;
  let paymentTimestampKsef = null;
  let paymentSource = null;
  let dueDate = saleDate || issueDate;
  let bankAccount = '';
  let swift = '';
  let bankName = '';
  let paymentMethod = 'transfer';
  let paymentFormCode = null;

  for (const plat of platnoscArray) {
    if (plat.TerminPlatnosci?.Termin) {
      dueDate = String(plat.TerminPlatnosci.Termin).split('T')[0];
    }
    if (plat.FormaPlatnosci) {
      const formaCode = parseInt(plat.FormaPlatnosci, 10);
      paymentFormCode = formaCode;
      if (formaCode === 1) paymentMethod = 'cash';
      else if (formaCode === 2) paymentMethod = 'card';
      else if (formaCode === 6) paymentMethod = 'transfer';
      else if (formaCode === 7) paymentMethod = 'mobile';

      // Cash (1), Card (2), and Mobile/BLIK (7) point-of-sale transactions are settled at receipt unless explicitly unpaid
      if ((formaCode === 1 || formaCode === 2 || formaCode === 7) && plat.Zaplacono !== 0 && plat.Zaplacono !== '0') {
        isPaidKsef = true;
        paidAmountKsef = grossTotal;
        paymentDateKsef = plat.DataZaplaty ? String(plat.DataZaplaty).split('T')[0] : (saleDate || issueDate);
        paymentTimestampKsef = (plat.DataZaplaty && String(plat.DataZaplaty).includes('T'))
          ? String(plat.DataZaplaty).replace('T', ' ').replace('Z', '').slice(0, 19)
          : (ksefCreationTimestamp || (paymentDateKsef ? `${paymentDateKsef} 00:00:00` : null));
        paymentSource = 'ksef';
      }
    }
    if (plat.Zaplacono === 1 || plat.Zaplacono === '1' || plat.Zaplacono === true || plat.DataZaplaty) {
      isPaidKsef = true;
      paidAmountKsef = grossTotal;
      paymentDateKsef = plat.DataZaplaty ? String(plat.DataZaplaty).split('T')[0] : (saleDate || issueDate);
      paymentTimestampKsef = (plat.DataZaplaty && String(plat.DataZaplaty).includes('T'))
        ? String(plat.DataZaplaty).replace('T', ' ').replace('Z', '').slice(0, 19)
        : (ksefCreationTimestamp || (paymentDateKsef ? `${paymentDateKsef} 00:00:00` : null));
      paymentSource = 'ksef';
    }
    const rb = plat.RachunekBankowy || plat.NachunekBankowy;
    const nrRb = rb?.NrRB || rb?.NrRb;
    if (nrRb) {
      const cleanRb = String(nrRb).trim();
      if (!cleanRb.includes('e+') && !cleanRb.includes('E+')) {
        bankAccount = cleanRb;
      }
    }
    if (rb?.SWIFT) swift = String(rb.SWIFT).trim();
    if (rb?.NazwaBanku) bankName = String(rb.NazwaBanku).trim();
  }

  if (!bankAccount) {
    const rb = fa?.RachunekBankowy || fa?.NachunekBankowy;
    const nrRb = rb?.NrRB || rb?.NrRb;
    if (nrRb) {
      const cleanRb = String(nrRb).trim();
      if (!cleanRb.includes('e+') && !cleanRb.includes('E+')) {
        bankAccount = cleanRb;
      }
    }
    if (rb?.SWIFT) swift = String(rb.SWIFT).trim();
    if (rb?.NazwaBanku) bankName = String(rb.NazwaBanku).trim();
  }

  // Extract legal and procedural annotations
  const adnotacje = fa?.Adnotacje || {};
  const isSplitPayment = adnotacje.P_18A === 1 || adnotacje.P_18A === '1' || adnotacje.P_18A === true;
  const isCashAccounting = adnotacje.P_16 === 1 || adnotacje.P_16 === '1' || adnotacje.P_16 === true;
  const isSelfBilling = adnotacje.P_17 === 1 || adnotacje.P_17 === '1' || adnotacje.P_17 === true;
  const isReverseCharge = adnotacje.P_18 === 1 || adnotacje.P_18 === '1' || adnotacje.P_18 === true;
  const isVatExempt = adnotacje.Zwolnienie?.P_19N === 2 || adnotacje.Zwolnienie?.P_19N === '2' || !!adnotacje.Zwolnienie?.P_19;

  // Extract correction details (only true FA(3) KOR* types, never substring 'COR' which matches 'CORP': P1-06)
  const isCorrection = invoiceType.startsWith('KOR');
  const rawDaneFaKor = Array.isArray(fa?.DaneFaKorygowanej) ? fa.DaneFaKorygowanej[0] : (fa?.DaneFaKorygowanej || {});
  const daneFaKorygowanej = rawDaneFaKor || {};
  const correctedInvoiceNumber = String(daneFaKorygowanej.NrFaKorygowanej || fa?.NrFaKorygowanej || '');
  const correctedIssueDate = String(daneFaKorygowanej.DataWystFaKorygowanej || '').split('T')[0];
  const correctedKsefId = String(daneFaKorygowanej.NrKSeFFaKorygowanej || fa?.NrKSeFFaKorygowanej || '');
  const correctionReason = String(fa?.PrzyczynaKorekty || daneFaKorygowanej.PrzyczynaKorekty || (isCorrection ? 'Korekta pozycji faktury' : ''));

  // Extract Additional Description (DodatkowyOpis) / Footer Notes (StopkaFaktury) / Remarks (Uwagi)
  const notesList = [];
  const dodatkoweOpisy = Array.isArray(fa?.DodatkowyOpis) ? fa.DodatkowyOpis : (fa?.DodatkowyOpis ? [fa.DodatkowyOpis] : []);
  dodatkoweOpisy.forEach(d => {
    if (typeof d === 'string' && d.trim()) notesList.push(d.trim());
    else if (d?.Wartosc) {
      const key = d.Klucz ? `${d.Klucz}: ` : '';
      notesList.push(`${key}${d.Wartosc}`.trim());
    } else if (d?.Tekst) {
      notesList.push(String(d.Tekst).trim());
    }
  });

  const stopkaInfo = fa?.StopkaFaktury?.Informacje || fa?.StopkaFaktury?.Informacja;
  if (stopkaInfo) {
    const infos = Array.isArray(stopkaInfo) ? stopkaInfo : [stopkaInfo];
    infos.forEach(inf => {
      const txt = typeof inf === 'string' ? inf : (inf?.Tekst || inf?.Wartosc || '');
      if (txt && !notesList.includes(txt.trim())) notesList.push(txt.trim());
    });
  }

  const nrUmowy = fa?.WarunkiTransakcji?.Umowy?.NrUmowy || fa?.WarunkiTransakcji?.Umowa?.NrUmowy;
  if (nrUmowy) notesList.push(`Nr umowy: ${nrUmowy}`);
  const nrZamowienia = fa?.WarunkiTransakcji?.Zamowienia?.NrZamowienia || fa?.WarunkiTransakcji?.Zamowienie?.NrZamowienia;
  if (nrZamowienia) notesList.push(`Nr zamówienia: ${nrZamowienia}`);

  const remarks = notesList.join('\n');

  let computedNetFromLines = 0;
  let computedVatFromLines = 0;
  const lines = wierszeList.map(w => {
    const isBeforeState = w?.StanPrzed === 1 || w?.StanPrzed === '1' || w?.StanPrzed === true;
    const sign = isBeforeState ? -1 : 1;
    const qty = parseFloat(w?.P_8B ?? 1);
    const rawP12 = w?.P_12 !== undefined && w?.P_12 !== null && String(w.P_12).trim() !== ''
      ? String(w.P_12).trim()
      : (isVatExempt ? 'zw' : '23');
    let vatRateVal = parseFloat(rawP12);
    if (isNaN(vatRateVal)) {
      vatRateVal = 0;
    }
    const vatRateStr = rawP12;
    
    // Parse net and gross unit prices
    let netUnitPrice = parseFloat(w?.P_9A);
    let grossUnitPrice = parseFloat(w?.P_9B);
    
    // Parse net and gross line amounts
    let netAmount = parseFloat(w?.P_11);
    let grossAmount = parseFloat(w?.P_11A);
    
    // Calculate missing values
    if (isNaN(netAmount)) {
      if (!isNaN(grossAmount)) {
        netAmount = grossAmount / (1 + vatRateVal / 100);
      } else if (!isNaN(netUnitPrice)) {
        netAmount = netUnitPrice * qty;
      } else if (!isNaN(grossUnitPrice)) {
        netAmount = (grossUnitPrice / (1 + vatRateVal / 100)) * qty;
      } else {
        netAmount = 0;
      }
    }
    
    if (isNaN(grossAmount)) {
      if (!isNaN(netAmount)) {
        grossAmount = netAmount * (1 + vatRateVal / 100);
      } else if (!isNaN(grossUnitPrice)) {
        grossAmount = grossUnitPrice * qty;
      } else if (!isNaN(netUnitPrice)) {
        grossAmount = (netUnitPrice * (1 + vatRateVal / 100)) * qty;
      } else {
        grossAmount = 0;
      }
    }

    if (isNaN(netUnitPrice)) {
      if (!isNaN(grossUnitPrice)) {
        netUnitPrice = grossUnitPrice / (1 + vatRateVal / 100);
      } else {
        netUnitPrice = qty !== 0 ? netAmount / qty : 0;
      }
    }

    if (isNaN(grossUnitPrice)) {
      if (!isNaN(netUnitPrice)) {
        grossUnitPrice = netUnitPrice * (1 + vatRateVal / 100);
      } else {
        grossUnitPrice = qty !== 0 ? grossAmount / qty : 0;
      }
    }

    computedNetFromLines = Math.round((computedNetFromLines + sign * netAmount) * 100) / 100;
    computedVatFromLines = Math.round((computedVatFromLines + sign * (grossAmount - netAmount)) * 100) / 100;

    return {
      name: String(w?.P_7 || 'Service'),
      pkwiu: String(w?.PKWiU || w?.P_7A || '—'),
      cn: String(w?.CN || ''),
      gtu: w?.GTU ? String(w.GTU).trim() : '',
      zalacznik15: Boolean(w?.P_12_Zal_15 === 1 || w?.P_12_Zal_15 === '1'),
      stanPrzed: isBeforeState,
      isBeforeState,
      qty,
      unit: String(w?.P_8A || 'pcs'),
      unitPrice: Math.round(netUnitPrice * 100) / 100,      // Net Unit Price
      grossUnitPrice: Math.round(grossUnitPrice * 100) / 100, // Gross Unit Price
      netPrice: Math.round(netUnitPrice * 100) / 100,
      vatRate: vatRateStr,
      netAmount: Math.round(netAmount * 100) / 100,          // Net Amount
      grossAmount: Math.round(grossAmount * 100) / 100,      // Gross Amount
      net: Math.round(netAmount * 100) / 100,
      vat: Math.round((grossAmount - netAmount) * 100) / 100,
      gross: Math.round(grossAmount * 100) / 100
    };
  });

  if (!hasHeaderNet && lines.length > 0) {
    netTotal = computedNetFromLines;
    vatTotal = computedVatFromLines;
    netTotalPln = !isForeign ? netTotal : (fxMissing ? 0 : Math.round(netTotal * rate * 100) / 100);
    if (!hasVatPln) {
      vatTotalPln = !isForeign ? vatTotal : (fxMissing ? 0 : Math.round(vatTotal * rate * 100) / 100);
    }
  }

  const isIssued = subjectType.toLowerCase() === 'subject1';
  const category = isIssued ? 'Buyer Invoice' : 'Accountant Payment';
  const year  = issueDate.split('-')[0] || String(new Date().getFullYear());
  const month = issueDate.split('-')[1] || '01';

  // Derive automated expense category from line items, vendor name, GTU, and PKWiU
  let detectedExpenseCategory = 'Other';
  const allItemText = lines.map(l => `${l.name} ${l.pkwiu} ${l.cn} ${l.gtu || ''}`).join(' ').toLowerCase() + ' ' + sellerName.toLowerCase() + ' ' + String(fa?.P_7 || '').toLowerCase();
  const hasGtu06 = lines.some(l => (l.gtu || '').toUpperCase() === 'GTU_06') || /gtu_06/i.test(allItemText);
  
  if (/\b(paliwo|diesel|\bon\b|pb95|pb98|lpg|benzyna|orlen|shell|bp|circle k|moya|stacja paliw|autostrad|viatoll|e-toll|parking|myjnia|opon|wulkanizacja|warsztat samochodowy|serwis pojazdu)\b/i.test(allItemText)) {
    detectedExpenseCategory = 'Car';
  } else if (/\b(telecom|orange|play|plus|t-mobile|tmobile|p4|polkomtel|netia|upc|vectra|światłowód|abonament tel|gsm|energia|pge|tauron|energa|enea|gaz|pgnig|woda|ścieki|czynsz)\b/i.test(allItemText)) {
    detectedExpenseCategory = 'Utilities';
  } else if (/\b(software|cloud|hosting|google|aws|azure|github|jetbrains|adobe|domain|domena|serwer|subskrypcja|saas|licencja|chatgpt|openai|cursor|atlassian|slack|zoom|figma|canva|naffy|kis list|apple\.com\/bill|itunes)\b/i.test(allItemText)) {
    detectedExpenseCategory = 'Software';
  } else if (hasGtu06 || /\b(laptop|macbook|monitor|komputer|smartfon|telefon|hardware|elektronika|drukarka|klawiatura|mysz|dysk|hdd|ssd|sata|nvme|toshiba|seagate|kabel|przew[oó]d|rj45|lan|ethernet|hdmi|displayport|usb|hub|adapter|przej[sś]ci[oó]wka|sieciow|switch|router|nas|ups|ram|zasilacz|ugreen|iserwis|camcam|sprz[eę]t|filmow|kamera|aparat|obiektyw|mikrofon|oświetlenie)\b/i.test(allItemText)) {
    detectedExpenseCategory = 'Equipment';
  } else if (/\b(biur|papier|toner|artykuły biurowe|druk|segregator|leroy|castorama|ikea|decostreet|mood nook|materiały biurowe|uchwyt|panel|wykończeniowe|meble)\b/i.test(allItemText)) {
    detectedExpenseCategory = 'Office';
  } else if (/\b(szkoleni|kurs|zarabiaj więcej|biznes architekta|doradztwo|konsultacje|księgowość|prawn|tłumaczenie|podwykonawstwo|b2b|audyt|predom|naprawa ekspresu|serwis ekspresu|kurier|dpd|inpost|paczkomat|dhl|fedex|poczta polska|pkp|intercity|bilet kolejowy)\b/i.test(allItemText)) {
    detectedExpenseCategory = 'Services';
  } else if (/\b(reklama|marketing|google ads|facebook ads|meta ads|kampania|seo|pozycjonowanie|ulotki|wizytówki|grafika)\b/i.test(allItemText)) {
    detectedExpenseCategory = 'Marketing';
  }

  const cleanSellerNip = String(sellerNip || '').replace(/\D/g, '');
  const invoiceHash = crypto.createHash('sha256').update(xmlStr, 'utf8').digest('base64url');
  let formattedKsefDate = '';
  if (issueDate) {
    const parts = issueDate.split('-');
    if (parts.length === 3) {
      formattedKsefDate = parts[0].length === 4 ? `${parts[2]}-${parts[1]}-${parts[0]}` : issueDate;
    }
  }
  if (!formattedKsefDate) {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    formattedKsefDate = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`;
  }
  const ksefQrUrl = `https://qr.ksef.mf.gov.pl/invoice/${cleanSellerNip}/${formattedKsefDate}/${invoiceHash}`;

  return {
    filename:         `ksef_${ksefRef.replace(/[^a-zA-Z0-9]/g, '_')}.xml`,
    category,
    expense_category: detectedExpenseCategory,
    invoice_num:      invoiceNumber,
    date_issued:      issueDate,
    date_delivery:    saleDate || issueDate,
    due_date:         dueDate,
    bank_account:     bankAccount,
    swift,
    bank_name:        bankName,
    payment_method:   paymentMethod,
    payment_form_code: paymentFormCode,
    seller:           sellerName,
    seller_nip:       sellerNip,
    seller_address:   sellerAddress,
    seller_email:     sellerEmail,
    buyer:            buyerName,
    buyer_nip:        buyerNip,
    buyer_address:    buyerAddress,
    buyer_email:      buyerEmail,
    description:      lines[0]?.name || 'Services',
    items:            lines,
    currency,
    exchangeRate:     rate,
    fxMissing,
    gross_amount:     grossTotal,
    gross_amount_pln: grossTotalPln,
    net_val:          netTotal,
    vat_val:          vatTotal,
    net_pln:          netTotalPln,
    vat_pln:          vatTotalPln,
    year,
    month,
    month_key:        `${year}-${month}`,
    ksef_ref:         ksefRef,
    // P2-16: Use official KSeF assignment date (from KSeF ref YYYYMMDD / metadata), NOT issuer's DataWytworzeniaFa
    ksefAcquisitionDate: (() => {
      const refMatch = String(ksefRef || '').match(/^\d{10}-(\d{4})(\d{2})(\d{2})-/);
      if (refMatch) return `${refMatch[1]}-${refMatch[2]}-${refMatch[3]}`;
      return issueDate;
    })(),
    invoice_type:     invoiceType,
    isCorrection,
    correctedInvoiceNumber,
    correctedIssueDate,
    correctedKsefId,
    correctionReason,
    splitPayment:     isSplitPayment,
    cashAccounting:   isCashAccounting,
    selfBilling:      isSelfBilling,
    reverseCharge:    isReverseCharge,
    vatExempt:        isVatExempt,
    notes:            remarks,
    remarks:          remarks,
    uwagi:            remarks,
    source:           'ksef',
    isPaid:           isPaidKsef,
    paymentDate:      paymentDateKsef,
    paymentTimestamp: paymentTimestampKsef,
    paymentSource:    paymentSource,
    paidAmount:       paidAmountKsef,
    invoiceHash,
    ksefQrUrl,
    rawXml:           xmlStr,
    richData: {
      invoiceNumber,
      issueDate,
      saleDate:    saleDate || issueDate,
      dueDate,
      bankAccount,
      swift,
      bankName,
      paymentMethod,
      paymentFormCode,
      expenseCategory: detectedExpenseCategory,
      splitPayment: isSplitPayment,
      cashAccounting: isCashAccounting,
      selfBilling:  isSelfBilling,
      reverseCharge: isReverseCharge,
      vatExempt:    isVatExempt,
      notes:        remarks,
      remarks:      remarks,
      uwagi:        remarks,
      isPaid:      isPaidKsef,
      paymentDate: paymentDateKsef,
      paymentTimestamp: paymentTimestampKsef,
      paymentSource: paymentSource,
      paidAmount:  paidAmountKsef,
      buyer:       { name: buyerName,  nip: buyerNip, address: buyerAddress, email: buyerEmail },
      seller:      { name: sellerName, nip: sellerNip, address: sellerAddress, email: sellerEmail },
      currency,
      items:       lines,
      summary:     { net: netTotal, vat: vatTotal, gross: grossTotal },
      summaryPln:  { net: netTotalPln, vat: vatTotalPln, gross: grossTotalPln },
      exchangeRate: rate,
      fxMissing,
      exchangeDate: saleDate || issueDate,
      isCorrection,
      correctedInvoiceNumber,
      correctedIssueDate,
      correctedKsefId,
      correctionReason,
      ksefStatus:  'sent',
      ksefNumber:  ksefRef,
      isSendKsef:  isIssued,
      source:      'ksef',
      invoiceHash,
      ksefQrUrl,
      rawXml:      xmlStr,
      history: [{ action: `Synced from KSeF (${isIssued ? 'issued' : 'received'})`, date: new Date().toLocaleString() }]
    }
  };
}

// ─── Full sync orchestrator ────────────────────────────────────────────────────

async function authenticateKsefSession({ nip, token, refreshToken, env = 'prod' }) {
  const certInfo = await getLatestCertificate(env);
  const validStaticToken = token && !String(token).startsWith('ksef_session_') ? String(token).trim() : '';

  if (validStaticToken) {
    try {
      const { challenge, timestamp, timestampMs } = await getChallenge(env);
      const encryptedToken = encryptToken(validStaticToken, challenge, timestamp, certInfo.certificate, timestampMs);
      const publicKeyId = certInfo.publicKeyId || certInfo.keyId || certInfo.id;
      const initRes = await initSession(nip, challenge, encryptedToken, publicKeyId, env);
      const authRef = initRes?.referenceNumber;
      const authToken = initRes?.authenticationToken?.token || initRes?.authenticationToken;
      if (!authRef || !authToken) throw new Error('KSeF auth session init did not return referenceNumber');
      await pollSession(authRef, authToken, 18, env);
      const sessionToken = await redeemToken(authToken, env);
      return { sessionToken, certInfo };
    } catch (tokenErr) {
      if (!refreshToken) throw tokenErr;
      console.warn('[KSeF Auth] Static token auth failed, falling back to active XAdES refreshToken:', tokenErr.message);
    }
  }

  if (refreshToken) {
    const sessionToken = await refreshAccessToken(refreshToken, env);
    return { sessionToken, certInfo };
  }

  throw new Error('No valid KSeF token or Profil Zaufany session configured.');
}

/**
 * Verifies that a KSeF token is genuinely authorized for the given NIP against live MF KSeF API.
 */
export async function verifyKsefTokenOwnership({ nip, token, env = 'prod' }) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  if (!/^\d{10}$/.test(cleanNip)) throw new Error('Valid 10-digit NIP is required');
  if (!token || !String(token).trim()) throw new Error('KSeF token is required');
  const { sessionToken } = await authenticateKsefSession({ nip: cleanNip, token: String(token).trim(), env });
  if (!sessionToken) throw new Error('Failed to obtain KSeF session token');
  const limits = await getLimitsContext(sessionToken, env);
  return { verified: true, nip: cleanNip, limits };
}

async function processSyncedXml({ xml, ref, subjectType, geminiApiKey, results, onRecordSynced }) {
  const record = parseKsefXml(xml, ref, subjectType);
  if (!record) {
    // Unparseable FA XML: keep the window open so it is retried rather than silently dropped.
    results.incomplete = true;
    console.warn(`[KSeF] Could not parse invoice XML ${ref}; will retry next sync.`);
    return;
  }

  // Enrich foreign KSeF invoices missing embedded KursWaluty with statutory NBP Table A T-1 rate (P1-05)
  if (record.currency && record.currency !== 'PLN' && record.fxMissing) {
    try {
      const fx = await fetchNbpRateBeforeDate(record.currency, record.date_delivery || record.date_issued);
      if (fx?.rate > 0) {
        const r = fx.rate;
        record.exchangeRate = r;
        record.fxMissing = false;
        record.gross_amount_pln = Math.round(record.gross_amount * r * 100) / 100;
        record.net_pln = Math.round(record.net_val * r * 100) / 100;
        record.vat_pln = Math.round(record.vat_val * r * 100) / 100;
        if (record.richData) {
          record.richData.exchangeRate = r;
          record.richData.fxMissing = false;
          record.richData.exchangeDate = fx.effectiveDate || record.richData.exchangeDate;
          record.richData.summaryPln = {
            net: record.net_pln,
            vat: record.vat_pln,
            gross: record.gross_amount_pln
          };
        }
      }
    } catch (fxErr) {
      console.warn(`[KSeF FX] NBP T-1 lookup unavailable for ${ref} (${record.currency}):`, fxErr.message);
    }
  }

  if (subjectType === 'Subject2' && record.expense_category === 'Other') {
    try {
      const aiCat = await aiCategorizeExpense({
        vendor: record.seller,
        description: record.description,
        items: record.items,
        apiKey: geminiApiKey
      });
      if (aiCat && aiCat !== 'Other') {
        record.expense_category = aiCat;
        record.category = aiCat;
      }
    } catch (catErr) {
      console.warn(`[KSeF] AI categorization skipped for ${ref}:`, catErr.message);
    }
  }
  const fullRecord = { ...record, rawXml: xml };
  results.push(fullRecord);
  if (onRecordSynced) {
    onRecordSynced(fullRecord);
  }
}

export async function syncKsefInvoices({ nip, token, refreshToken, dateFrom, dateTo, existingRefs = [], onRecordSynced, env = 'prod', geminiApiKey, syncCosts = true, syncSales = true }) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  const nipLabel = cleanNip ? `nip#${crypto.createHash('sha256').update(cleanNip).digest('hex').slice(0, 8)}` : 'nip#none';
  console.log(`[KSeF] Syncing ${nipLabel} (${getKsefHostname(env)}) | ${dateFrom} → ${dateTo} | Sales: ${syncSales}, Costs: ${syncCosts}`);

  const { sessionToken, certInfo } = await authenticateKsefSession({ nip, token, refreshToken, env });
  const limits = await getLimitsContext(sessionToken, env);
  if (limits) {
    console.log('[KSeF] Context limits snapshot:', JSON.stringify(limits).slice(0, 220));
  }

  const existingSet = new Set(existingRefs);
  const results = [];
  const startMs = new Date(dateFrom).getTime();
  const endMs = new Date(dateTo).getTime();
  const ms85Days = 85 * 24 * 60 * 60 * 1000;

  const subjectTypesToSync = [];
  if (syncSales !== false) subjectTypesToSync.push('Subject1'); // Issued / Sales
  if (syncCosts !== false) subjectTypesToSync.push('Subject2'); // Received / Costs

  for (const subjectType of subjectTypesToSync) {
    const label = subjectType === 'Subject1' ? 'issued' : 'received';
    let currentStart = startMs;

    while (currentStart < endMs) {
      let currentEnd = currentStart + ms85Days;
      if (currentEnd > endMs) currentEnd = endMs;

      const dFrom = new Date(currentStart).toISOString();
      const dTo = new Date(currentEnd).toISOString();

      const refs = await queryInvoices(sessionToken, nip, dFrom, dTo, subjectType, env);
      const missingRefs = refs.filter(r => !existingSet.has(r));
      console.log(`[KSeF] ${refs.length} ${label} invoices (${missingRefs.length} new) | ${dFrom.split('T')[0]} → ${dTo.split('T')[0]}`);

      if (missingRefs.length === 0) {
        currentStart = currentEnd;
        continue;
      }

      // Hybrid Strategy: use Async Bulk Package Export when > 10 invoices are missing
      if (missingRefs.length > 10 && certInfo?.certificate) {
        try {
          console.log(`[KSeF] Starting Async Bulk Export for ${missingRefs.length} ${label} invoices (avoids 64/h single-XML limit)...`);
          const xmlEntries = await exportInvoicesBulk(sessionToken, {
            dateFrom: dFrom,
            dateTo: dTo,
            subjectType,
            certBase64: certInfo.certificate,
            env
          });
          console.log(`[KSeF] Bulk export unpacked ${xmlEntries.length} XML files.`);
          for (const entry of xmlEntries) {
            const refMatch = entry.filename.match(/(\d{10}-\d{8}-[A-Za-z0-9]+-[A-Za-z0-9]+)/);
            const ref = refMatch ? refMatch[1] : entry.filename.replace(/\.xml$/i, '');
            if (existingSet.has(ref)) continue;
            existingSet.add(ref);
            await processSyncedXml({ xml: entry.xml, ref, subjectType, geminiApiKey, results, onRecordSynced });
          }
        } catch (bulkErr) {
          console.warn(`[KSeF] Bulk export unavailable (${bulkErr.message}). Falling back to rate-limited single-XML queue.`);
        }
      }

      // Single-XML pass always runs: refs already taken from the bulk package are skipped, and any the package
      // lacked (truncated export, unreadable part) are downloaded one by one instead of being dropped.
      {
        for (const ref of missingRefs) {
          if (existingSet.has(ref)) continue;
          try {
            const xml = await downloadInvoiceXml(sessionToken, ref, env);
            existingSet.add(ref);
            await processSyncedXml({ xml, ref, subjectType, geminiApiKey, results, onRecordSynced });
          } catch (dlErr) {
            const isRateLimit = dlErr.statusCode === 429 || dlErr.statusCode === 490 || String(dlErr.message).includes('429') || String(dlErr.message).includes('490');
            results.incomplete = true; // caller must not advance lastSync past undownloaded invoices
            if (isRateLimit) {
              console.warn(`[KSeF] Rate limit reached on download for ${ref}. Halting download batch cleanly.`);
              break;
            }
            console.error(`[KSeF] Failed to download invoice ${ref}:`, dlErr.message);
          }
        }
      }

      currentStart = currentEnd;
    }
  }

  return results;
}

/**
 * Live KSeF v2 FA(3) Online Session Invoice Transmitter.
 * Opens /sessions/online with AES-256-CBC + RSA-OAEP-SHA256, submits invoice XML,
 * closes session, and polls for the official KSeF reference number.
 */
export async function sendInvoiceToKsef({ nip, token, refreshToken, xml, env = 'prod' }) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  const hasCreds = (token && !String(token).startsWith('ksef_session_')) || Boolean(refreshToken);
  if (!cleanNip || !hasCreds || !xml) {
    throw new Error('NIP, KSeF authorization (Profil Zaufany or token), and XML payload are required for live KSeF submission.');
  }

  const certs = await ksefRequest('GET', '/security/public-key-certificates', null, {}, env);
  const tokenCert = (certs || []).find(c => c.usage && c.usage.includes('KsefTokenEncryption'));
  const symCert = (certs || []).find(c => c.usage && c.usage.includes('SymmetricKeyEncryption')) || tokenCert;
  if (!symCert) {
    throw new Error('Required KSeF v2 encryption certificates unavailable.');
  }

  const { sessionToken: accessToken } = await authenticateKsefSession({
    nip: cleanNip,
    token,
    refreshToken,
    env
  });

  const aesKey = crypto.randomBytes(32);
  const aesIv = crypto.randomBytes(16);
  const symCertPem = `-----BEGIN CERTIFICATE-----\n${symCert.certificate.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----`;
  const encryptedSymKey = crypto.publicEncrypt(
    {
      key: crypto.createPublicKey(symCertPem),
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
      mgf1Hash: 'sha256'
    },
    aesKey
  ).toString('base64');

  const sessionRes = await ksefRequest('POST', '/sessions/online', {
    formCode: { systemCode: 'FA (3)', schemaVersion: '1-0E', value: 'FA' },
    encryption: {
      encryptedSymmetricKey: encryptedSymKey,
      initializationVector: aesIv.toString('base64')
    }
  }, { Authorization: `Bearer ${accessToken}` }, env);

  const sessionRef = sessionRes?.referenceNumber;
  if (!sessionRef) throw new Error('KSeF online session did not return referenceNumber.');

  const plainBuf = Buffer.from(xml, 'utf8');
  const cipher = crypto.createCipheriv('aes-256-cbc', aesKey, aesIv);
  const encBuf = Buffer.concat([cipher.update(plainBuf), cipher.final()]);

  const invoiceHashB64Url = crypto.createHash('sha256').update(plainBuf).digest('base64url');
  const pendingError = (msg) => {
    const e = new Error(msg);
    e.code = 'KSEF_PENDING';
    e.sessionRef = sessionRef;
    e.invoiceHash = invoiceHashB64Url;
    return e;
  };

  // Non-idempotent: submit exactly once. A transport error leaves the outcome unknown → pending confirmation
  // (resolved later via /sessions/{ref}/invoices), never a blind re-send that would duplicate the invoice.
  try {
    await ksefRequestRaw('POST', `/sessions/online/${sessionRef}/invoices`, {
      invoiceHash: crypto.createHash('sha256').update(plainBuf).digest('base64'),
      invoiceSize: plainBuf.length,
      encryptedInvoiceHash: crypto.createHash('sha256').update(encBuf).digest('base64'),
      encryptedInvoiceSize: encBuf.length,
      encryptedInvoiceContent: encBuf.toString('base64'),
      offlineMode: false
    }, { Authorization: `Bearer ${accessToken}` }, env);
  } catch (submitErr) {
    if (submitErr.statusCode >= 400 && submitErr.statusCode < 500) throw submitErr;
    throw pendingError(`KSeF submit outcome unknown (${submitErr.message}); will confirm via session ${sessionRef}.`);
  }

  await ksefRequest('POST', `/sessions/online/${sessionRef}/close`, null, {
    Authorization: `Bearer ${accessToken}`
  }, env);

  let ksefNumber = '';
  for (let i = 0; i < 12; i++) {
    await new Promise(r => setTimeout(r, 1500));
    const statusList = await ksefRequest('GET', `/sessions/${sessionRef}/invoices`, null, {
      Authorization: `Bearer ${accessToken}`
    }, env);
    const invEntry = statusList?.invoices?.[0];
    if (invEntry?.ksefNumber) {
      ksefNumber = invEntry.ksefNumber;
      break;
    }
    if (invEntry?.status?.code >= 400) {
      throw new Error(`KSeF rejected invoice (${invEntry.status.code}): ${invEntry.status.description || ''}`);
    }
  }

  if (!ksefNumber) {
    throw pendingError('KSeF accepted the session but has not assigned a KSeF number yet; confirmation pending.');
  }

  return {
    ksefNumber,
    sessionRef,
    invoiceHash: invoiceHashB64Url
  };
}

/**
 * Re-checks a previously submitted online session for the assigned KSeF number (pending confirmations).
 * Returns { ksefNumber } | { rejected: { code, description } } | { pending: true }.
 */
export async function checkKsefSessionInvoice({ nip, token, refreshToken, sessionRef, env = 'prod' }) {
  const { sessionToken } = await authenticateKsefSession({ nip, token, refreshToken, env });
  const statusList = await ksefRequest('GET', `/sessions/${sessionRef}/invoices`, null, {
    Authorization: `Bearer ${sessionToken}`
  }, env);
  const invEntry = statusList?.invoices?.[0];
  if (invEntry?.ksefNumber) return { ksefNumber: invEntry.ksefNumber };
  if (invEntry?.status?.code >= 400) return { rejected: { code: invEntry.status.code, description: invEntry.status.description || '' } };
  return { pending: true };
}

/** Downloads the official UPO (Urzędowe Poświadczenie Odbioru) for an invoice sent in an online session. */
export async function downloadKsefInvoiceUpo({ nip, token, refreshToken, sessionRef, ksefNumber, env = 'prod' }) {
  const { sessionToken } = await authenticateKsefSession({ nip, token, refreshToken, env });
  return ksefDownload(`/sessions/${encodeURIComponent(sessionRef)}/invoices/ksef/${encodeURIComponent(ksefNumber)}/upo`, sessionToken, env);
}

/** Downloads the invoice XML exactly as stored in KSeF (for hash/content verification against the local copy). */
export async function downloadKsefInvoiceForVerification({ nip, token, refreshToken, ksefNumber, env = 'prod' }) {
  const { sessionToken } = await authenticateKsefSession({ nip, token, refreshToken, env });
  return downloadInvoiceXml(sessionToken, ksefNumber, env);
}

const AUTO_BILLED_CLOUD_VENDOR_RE = /\b(google\s*cloud|google\s*ireland|google\s*commerce|amazon\s*web\s*services|aws\s*emea|microsoft|adobe|openai|anthropic|cloudflare|meta\s*platforms|facebook\s*ireland|apple\s*distribution|stripe|github|hostinger|ovh|vercel|digitalocean|jetbrains|figma|canva|zoom\s*video|atlassian|notion|slack|hetzner)\b/i;

export function isAutoBilledCloudVendor(vendorName = '') {
  return AUTO_BILLED_CLOUD_VENDOR_RE.test(String(vendorName || ''));
}

const vendorCategoryCache = new Map();

function matchDeterministicExpenseCategory(vendor = '', description = '', items = []) {
  const v = String(vendor || '');
  const combined = `${v} ${description || ''} ${(items || []).map(i => i?.name || i?.description || '').join(' ')}`;
  if (/\b(google\s*ads|meta\s*ads|facebook\s*ads|kampani[ae]\s*reklam|reklam[ay]|wizytówk)\b/i.test(combined)) return 'Marketing';
  if (AUTO_BILLED_CLOUD_VENDOR_RE.test(v) || /\b(saas|hosting|domena|cloud|serwer|licencj[ae]|subskrypcj[ae]|api\b)\b/i.test(combined)) return 'Software';
  if (/\b(orlen|shell|circle\s*k|bp\s*europa|moya|amic|lotos|paliw|benzyn|olej\s*napęd|myjni|opony|wulkanizac|autostrad|parking)\b/i.test(combined)) return 'Car';
  if (/\b(orange|p4\s*sp|play\b|polkomtel|t-mobile|upc|vectra|netia|tauron|pge\b|enea|energa|e\.on|innogy|telekomunikac|abonament\s*tel|światłowód)\b/i.test(combined)) return 'Utilities';
  if (/\b(inpost|dpd|dhl|ups\b|fedex|poczta\s*polska|księgow|rachunkow|kancelaria|notariusz|doradztw|tłumacz)\b/i.test(combined)) return 'Services';
  if (/\b(x-kom|media\s*expert|rtv\s*euro|komputronik|macbook|iphone|obiektyw|aparat|kamera|mikrofon|monitor|dysk\s*ssd)\b/i.test(combined)) return 'Equipment';
  if (/\b(ikea|castorama|leroy\s*merlin|art\.\s*biurow|papier\s*ksero|toner)\b/i.test(combined)) return 'Office';
  return '';
}

/**
 * Tier 2: AI Expense Categorizer (deterministic rules + per-vendor cache first -> zero unnecessary Gemini calls)
 */
export async function aiCategorizeExpense({ vendor, description, items = [], apiKey }) {
  const deterministic = matchDeterministicExpenseCategory(vendor, description, items);
  if (deterministic) return deterministic;

  const cacheKey = String(vendor || '').trim().toLowerCase();
  if (cacheKey && vendorCategoryCache.has(cacheKey)) {
    return vendorCategoryCache.get(cacheKey);
  }

  const effectiveKey = apiKey || process.env.GEMINI_API_KEY || '';

  try {
    const linesSummary = (items || []).slice(0, 10).map(i => `${i.name || i.description || ''} ${i.pkwiu ? `(PKWiU: ${i.pkwiu})` : ''} ${i.gtu ? `(GTU: ${i.gtu})` : ''}`).join('; ');
    const prompt = `You are an expert Polish accountant classifying an incoming purchase expense for a Polish JDG (sole proprietorship) into exactly ONE of these 7 tax accounting categories:
- "Software" (IT subscriptions, cloud hosting, SaaS, domains, dev licenses, software tools)
- "Equipment" (electronics, computers, hardware, drives, storage, cables, networking, cameras, studio gear, phones)
- "Office" (office supplies, paper, stationery, furnishings, interior fixtures)
- "Car" (fuel, vehicle repair, car wash, parking, tolls, tires, maintenance)
- "Utilities" (telecommunications, internet, phone subscriptions, electricity, heating, water)
- "Services" (consulting, legal, courier, training, accounting, translation, maintenance, subcontractors)
- "Marketing" (advertising, Google Ads, Meta Ads, SEO, business cards, promotional material)
- "Other" (only if it cannot fit any category above)

Invoice details:
Vendor/Seller: ${vendor || 'N/A'}
Description: ${description || 'N/A'}
Line Items: ${linesSummary || 'N/A'}

Return ONLY a valid JSON object matching this schema:
{"category": "Software|Equipment|Office|Car|Utilities|Services|Marketing|Other", "reason": "brief explanation"}`;

    const parsed = await callAiJson({ prompt, geminiApiKey: effectiveKey, temperature: 0.1 });
    const valid = ['Software', 'Equipment', 'Office', 'Car', 'Utilities', 'Services', 'Marketing', 'Other'];
    if (parsed?.category && valid.includes(parsed.category)) {
      if (cacheKey) vendorCategoryCache.set(cacheKey, parsed.category);
      return parsed.category;
    }
    return 'Other';
  } catch (err) {
    console.warn('[aiCategorizeExpense] Error categorizing expense:', err.message);
    return 'Other';
  }
}

