import crypto from 'crypto';
import QRCode from 'qrcode';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Generates a random Base32 secret for TOTP (RFC 6238).
 * Uses 16 Base32 characters (80 bits / 10 bytes) — an exact multiple of 8 chars
 * requiring zero '=' padding, required by strict iOS Google Authenticator & Apple Passwords.
 */
export function generateSecret(length = 16) {
  const bytes = crypto.randomBytes(length);
  let res = '';
  for (let i = 0; i < bytes.length; i++) {
    res += B32[bytes[i] % 32];
  }
  return res;
}

/**
 * Generates an Emergency Recovery Key formatted as ACC-XXXX-XXXX-XXXX-XXXX
 */
export function generateRecoveryKey() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // base32 without easily confused 0, O, 1, I
  const parts = [];
  for (let p = 0; p < 4; p++) {
    const bytes = crypto.randomBytes(4);
    let chunk = '';
    for (let i = 0; i < 4; i++) {
      chunk += chars[bytes[i] % chars.length];
    }
    parts.push(chunk);
  }
  return `ACC-${parts.join('-')}`;
}

/**
 * Decodes a Base32 string to a Buffer
 */
export function base32Decode(str) {
  const clean = String(str || '').replace(/=+$/, '').toUpperCase().replace(/[\s-]/g, '');
  let bits = 0;
  let val = 0;
  const bytes = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = B32.indexOf(clean[i]);
    if (idx === -1) continue;
    val = (val << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((val >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/**
 * Generates a 6-digit TOTP code for a secret at a given timestamp
 */
export function generateTOTP(secret, step = 30, digits = 6, time = Date.now()) {
  const counter = Math.floor(time / 1000 / step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter), 0);
  const key = base32Decode(secret);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = ((hmac[offset] & 0x7f) << 24) |
                 ((hmac[offset + 1] & 0xff) << 16) |
                 ((hmac[offset + 2] & 0xff) << 8) |
                 (hmac[offset + 3] & 0xff);
  const otp = binary % Math.pow(10, digits);
  return String(otp).padStart(digits, '0');
}

/**
 * Verifies a 6-digit TOTP code with time drift window tolerance (+/- 1 step = +/- 30s)
 * and optional RFC 6238 replay prevention (rejects steps <= lastUsedStep).
 */
export function verifyTOTPWithStep(token, secret, window = 1, lastUsedStep = -1) {
  const cleanToken = String(token || '').trim().replace(/\s/g, '');
  if (!/^\d{6}$/.test(cleanToken) || !secret) return { valid: false, step: null };
  const now = Date.now();
  const baseStep = Math.floor(now / 1000 / 30);
  for (let w = -window; w <= window; w++) {
    const candidateStep = baseStep + w;
    if (lastUsedStep !== null && lastUsedStep !== undefined && candidateStep <= Number(lastUsedStep)) {
      continue;
    }
    const t = candidateStep * 30 * 1000;
    if (generateTOTP(secret, 30, 6, t) === cleanToken) {
      return { valid: true, step: candidateStep };
    }
  }
  return { valid: false, step: null };
}

export function verifyTOTP(token, secret, window = 1) {
  return verifyTOTPWithStep(token, secret, window, -1).valid;
}

/**
 * Renders an otpauth URL to a PNG Data URI QR code
 */
export async function generateQrCodeDataUrl(otpauthUrl) {
  return QRCode.toDataURL(otpauthUrl, {
    errorCorrectionLevel: 'M',
    margin: 4,
    width: 240,
    color: {
      dark: '#000000',
      light: '#ffffff'
    }
  });
}

/**
 * Checks whether a password string is already scrypt-hashed
 */
export function isHashedPassword(stored) {
  return typeof stored === 'string' && stored.startsWith('scrypt:');
}

/**
 * Hashes a plaintext password using salted crypto.scryptSync
 */
export function hashPassword(password) {
  if (isHashedPassword(password)) return password;
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Verifies a plaintext password strictly against a salted scrypt hash.
 * Legacy plaintext passwords are migrated on load in userStore.js and never accepted directly here.
 */
export function verifyPassword(inputPassword, storedPassword) {
  if (!inputPassword || !storedPassword || !isHashedPassword(storedPassword)) return false;
  const parts = storedPassword.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(String(inputPassword), salt, 64);
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}


