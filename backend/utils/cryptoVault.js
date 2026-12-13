import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const ENVELOPE_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';

/**
 * Resolves the 32-byte AES-256 key from environment only (never written to disk).
 * Fails closed in production if DATA_ENCRYPTION_KEY is missing.
 *
 * @param {string} [overrideKey]
 * @returns {Buffer}
 */
export function getEncryptionKey(overrideKey) {
  const raw = overrideKey || process.env.DATA_ENCRYPTION_KEY || '';
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: DATA_ENCRYPTION_KEY environment variable is required in production.');
    }
    const devSeed = process.env.SESSION_SECRET || 'local-dev-vault-key-change-in-prod';
    return crypto.scryptSync(devSeed, 'the-accountant-vault-salt-v1', 32);
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw.trim())) {
    return Buffer.from(raw.trim(), 'hex');
  }
  return crypto.scryptSync(raw.trim(), 'the-accountant-vault-salt-v1', 32);
}

/**
 * Encrypts UTF-8 plaintext using AES-256-GCM authenticated encryption.
 *
 * @param {string} plaintext
 * @param {Buffer} [key]
 * @returns {string}
 */
export function encryptText(plaintext, key = getEncryptionKey()) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENVELOPE_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts AES-256-GCM envelope text. Fails closed on invalid tag or tampered ciphertext.
 *
 * @param {string} payload
 * @param {Buffer} [key]
 * @returns {string}
 */
function makeVaultError(message) {
  const err = new Error(message);
  err.status = 500;
  err.code = 'VAULT_CORRUPT';
  return err;
}

export function decryptText(payload, key = getEncryptionKey()) {
  if (typeof payload !== 'string' || !payload.startsWith(ENVELOPE_PREFIX)) {
    throw makeVaultError('Invalid encrypted envelope format.');
  }
  const rest = payload.slice(ENVELOPE_PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 3) {
    throw makeVaultError('Malformed encrypted envelope.');
  }
  const [ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(cipherB64, 'base64');

  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch (err) {
    throw makeVaultError(err?.message || 'Vault decryption failed.');
  }
}

export function isEncryptedEnvelope(raw) {
  return typeof raw === 'string' && raw.trimStart().startsWith(ENVELOPE_PREFIX);
}

export function encryptJson(obj, key = getEncryptionKey()) {
  return encryptText(JSON.stringify(obj), key);
}

let strictEncryptedReads = false;

export function setStrictEncryptedReads(enabled = true) {
  strictEncryptedReads = Boolean(enabled);
}

/**
 * Decrypts either an encrypted envelope OR (only during startup migration) legacy plaintext JSON.
 * Once setStrictEncryptedReads(true) is active, any non-encrypted payload is rejected closed.
 */
export function decryptJson(rawText, key = getEncryptionKey()) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) throw makeVaultError('Empty JSON vault payload.');
  try {
    if (!isEncryptedEnvelope(trimmed)) {
      if (strictEncryptedReads) {
        throw makeVaultError('Unencrypted JSON payload rejected after vault migration.');
      }
      return JSON.parse(trimmed);
    }
    return JSON.parse(decryptText(trimmed, key));
  } catch (err) {
    if (err?.code === 'VAULT_CORRUPT') throw err;
    throw makeVaultError(err?.message || 'Corrupted vault JSON payload.');
  }
}

/**
 * Atomically writes an encrypted JSON file with restrictive 0600 permissions and fsync durability.
 */
export function writeEncryptedJsonFile(filePath, data, key = getEncryptionKey()) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.vault.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  const payload = encryptJson(data, key);
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

/**
 * Reads and decrypts a JSON file (supports legacy plaintext JSON transparently during startup migration).
 */
export function readEncryptedJsonFile(filePath, fallback = null, key = getEncryptionKey()) {
  if (!fs.existsSync(filePath)) return fallback;
  const raw = fs.readFileSync(filePath, 'utf8');
  return decryptJson(raw, key);
}

/**
 * Fail-closed reader for read-modify-write paths (P0-06):
 * returns a fresh clone of emptyValue ONLY when the file does not exist on disk;
 * rethrows any read/decrypt/JSON parse error so callers return 500 and never overwrite corrupt data.
 */
export function readEncryptedJsonForUpdate(filePath, emptyValue = {}, key = getEncryptionKey()) {
  if (!fs.existsSync(filePath)) {
    return structuredClone(emptyValue);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  return decryptJson(raw, key);
}

/**
 * Synchronously re-reads, mutates, and atomically writes an encrypted JSON file (P1-17).
 * Call after any `await` boundary so concurrent updates to other keys/items are never lost.
 */
export function patchEncryptedJsonFile(filePath, emptyValue, mutatorFn, key = getEncryptionKey()) {
  const current = readEncryptedJsonForUpdate(filePath, emptyValue, key);
  const next = mutatorFn(current);
  const toWrite = next !== undefined ? next : current;
  writeEncryptedJsonFile(filePath, toWrite, key);
  return toWrite;
}

/**
 * Resolves a backend-only API secret (e.g. CEIDG_API_TOKEN, GUS_API_KEY) from an
 * AES-256-GCM + random-IV encrypted vault file (system_secrets.json), falling back
 * to process.env and automatically migrating plaintext env secrets into the vault.
 */
export function getSystemSecret(secretName, vaultFilePath) {
  const envVal = String(process.env[secretName] || '').trim();
  try {
    const secrets = vaultFilePath && fs.existsSync(vaultFilePath)
      ? (readEncryptedJsonFile(vaultFilePath, {}) || {})
      : {};
    if (envVal && secrets[secretName] !== envVal && vaultFilePath) {
      secrets[secretName] = envVal;
      writeEncryptedJsonFile(vaultFilePath, secrets);
    }
    return String(secrets[secretName] || envVal || '').trim();
  } catch {
    return envVal;
  }
}

// ─── Encrypted binary files (invoice XML/PDF, UPO, uploads) ───────────────────
// Layout: "TAENCF1" magic | 12-byte IV | 16-byte GCM tag | ciphertext. AES-256-GCM, same key as the JSON vault.
const FILE_MAGIC = Buffer.from('TAENCF1');

export function isEncryptedFileBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length >= FILE_MAGIC.length + 28 && buf.subarray(0, FILE_MAGIC.length).equals(FILE_MAGIC);
}

export function encryptBuffer(data, key = getEncryptionKey()) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ct = Buffer.concat([cipher.update(Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8')), cipher.final()]);
  return Buffer.concat([FILE_MAGIC, iv, cipher.getAuthTag(), ct]);
}

export function decryptBuffer(buf, key = getEncryptionKey()) {
  if (!isEncryptedFileBuffer(buf)) return buf; // legacy plaintext file (encrypted by the boot migration)
  const o = FILE_MAGIC.length;
  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, buf.subarray(o, o + 12));
    decipher.setAuthTag(buf.subarray(o + 12, o + 28));
    return Buffer.concat([decipher.update(buf.subarray(o + 28)), decipher.final()]);
  } catch {
    throw makeVaultError('Encrypted file failed integrity check.');
  }
}

/** Atomically writes `data` (Buffer or string) encrypted, mode 0600. */
export function writeEncryptedFile(filePath, data, key = getEncryptionKey()) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.vault.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, encryptBuffer(data, key));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

/** Reads a file written by writeEncryptedFile (or a legacy plaintext one) and returns the plain Buffer. */
export function readEncryptedFile(filePath, key = getEncryptionKey()) {
  return decryptBuffer(fs.readFileSync(filePath), key);
}

/**
 * Encrypts every plaintext file under `rootDir` whose name matches `pattern` (idempotent), mode 0600.
 * Returns the number of files converted.
 */
export function encryptPlainFilesUnder(rootDir, pattern = /\.(xml|pdf|png|jpe?g|webp|heic|txt|zip)$/i, key = getEncryptionKey()) {
  if (!fs.existsSync(rootDir)) return 0;
  let count = 0;
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    const full = path.join(rootDir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) { count += encryptPlainFilesUnder(full, pattern, key); continue; }
    if (!entry.isFile() || !pattern.test(entry.name)) continue;
    const buf = fs.readFileSync(full);
    if (isEncryptedFileBuffer(buf)) continue;
    writeEncryptedFile(full, buf, key);
    count++;
  }
  return count;
}

const SAFE_DOWNLOAD_TYPES = { '.pdf': 'application/pdf', '.xml': 'application/xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/**
 * Sends a stored (encrypted) file to the browser as a download, never rendered inline:
 * a fixed safe content type, `attachment` disposition and a sandbox CSP, so a user-uploaded
 * .html/.js/.svg can never run as this site.
 */
export function sendStoredFileAsAttachment(res, filePath, downloadName = path.basename(filePath)) {
  const type = SAFE_DOWNLOAD_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  res.setHeader('Content-Type', type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.attachment(downloadName);
  return res.send(readEncryptedFile(filePath));
}
