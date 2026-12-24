/**
 * ksefUtils.js — Official MF KSeF 2.0 QR (KOD I), TNumerKSeF Validation,
 * XML 1.0 Control-Character Sanitization & Shared FA(3)/JPK_V7M(3) VAT Rate Mapper.
 */

// Official MF XSD TNumerKSeF pattern (crd.gov.pl/wzor/2025/12/19/14090/)
export const REAL_KSEF_NUMBER_RE = /^([1-9]((\d[1-9])|([1-9]\d))\d{7}|M\d{9}|[A-Z]{3}\d{7})-(20[2-9][0-9]|2[1-9][0-9]{2}|[3-9][0-9]{3})(0[1-9]|1[0-2])(0[1-9]|[1-2][0-9]|3[0-1])-([0-9A-F]{6})-?([0-9A-F]{6})-([0-9A-F]{2})$/i;

export function isValidKsefReferenceNumber(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return false;
  if (clean.toUpperCase().endsWith('-77A5E60000B0-5A') || clean.toUpperCase().startsWith('KSEF-MOCK')) {
    return false;
  }
  return REAL_KSEF_NUMBER_RE.test(clean);
}

/**
 * Strips XML 1.0 illegal control characters (P3-07) and escapes XML entities.
 */
export function sanitizeXmlText(unsafe) {
  if (unsafe === undefined || unsafe === null) return '';
  // Allow \x09, \x0A, \x0D, and valid Unicode scalar ranges [\x20-\uD7FF], [\uE000-\uFFFD]
  // eslint-disable-next-line no-control-regex
  return String(unsafe).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '');
}

export function escapeXml(unsafe) {
  return sanitizeXmlText(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * True for a correction invoice (KOR) that lowers the taxable base. Such corrections are settled in the period
 * the KOR is issued (art. 29a ust. 13 ustawy o VAT; art. 14 ust. 1m ustawy o PIT), not in the original sale period.
 * ponytail: corrections fixing an original error should go back to the original period; we can't tell them apart yet.
 */
export function isReducingCorrection(inv) {
  if (!inv) return false;
  const isKor = Boolean(inv.isCorrection) || String(inv.RodzajFaktury || inv.invoiceType || '').toUpperCase().startsWith('KOR');
  if (!isKor) return false;
  const net = Number(inv.summaryPln?.net ?? inv.summary?.net ?? inv.net_pln ?? inv.netAmount ?? 0);
  return Number.isFinite(net) && net < 0;
}

/** VAT period date for a sales document: KOR reductions → issue date; otherwise sale date (art. 19a). */
export function getSalesVatPeriodDate(inv) {
  if (!inv) return '';
  return isReducingCorrection(inv)
    ? (inv.issueDate || inv.date_issued || inv.saleDate || '')
    : (inv.saleDate || inv.issueDate || '');
}

/**
 * Normalizes any UI/imported VAT rate into official FA(3) TStawkaPodatku + FA(3) summary fields + JPK_V7(3) K_* fields (P0-05, P1-09).
 */
export function normalizeVatRate(rawRate, { vatExempt = false, reverseCharge = false } = {}) {
  const raw = String(rawRate ?? '').trim().toLowerCase();
  if (reverseCharge || raw === 'oo' || raw === 'reverse charge' || raw.includes('odwrotne')) {
    return {
      p12: 'oo',
      numericRate: 0,
      faNetField: 'P_13_10',
      faVatField: null,
      faVatPlnField: null,
      jpkNetField: 'K_31',
      jpkVatField: null,
      isExempt: false,
      isReverseCharge: true
    };
  }
  if (vatExempt || raw === 'zw' || raw === 'exempt' || raw.includes('zwoln')) {
    return {
      p12: 'zw',
      numericRate: 0,
      faNetField: 'P_13_7',
      faVatField: null,
      faVatPlnField: null,
      jpkNetField: 'K_10',
      jpkVatField: null,
      isExempt: true,
      isReverseCharge: false
    };
  }
  if (raw === '0% wdt' || raw === '0 wdt' || raw === 'wdt') {
    return {
      p12: '0 WDT',
      numericRate: 0,
      faNetField: 'P_13_6_2',
      faVatField: null,
      faVatPlnField: null,
      jpkNetField: 'K_21',
      jpkVatField: null,
      isExempt: false,
      isReverseCharge: false
    };
  }
  if (raw === '0% ex' || raw === '0 ex' || raw === 'ex' || raw === 'export' || raw === 'eksport') {
    return {
      p12: '0 EX',
      numericRate: 0,
      faNetField: 'P_13_6_3',
      faVatField: null,
      faVatPlnField: null,
      jpkNetField: 'K_22',
      jpkVatField: null,
      isExempt: false,
      isReverseCharge: false
    };
  }
  if (raw === 'n/a ue' || raw === 'np ue' || raw === 'np ii' || raw.includes('28b') || raw.includes('art. 100')) {
    return {
      p12: 'np II',
      numericRate: 0,
      faNetField: 'P_13_9',
      faVatField: null,
      faVatPlnField: null,
      jpkNetField: 'K_11',
      jpkExtraNetField: 'K_12',
      jpkVatField: null,
      isExempt: false,
      isReverseCharge: false
    };
  }
  if (raw === 'np' || raw === 'n/a' || raw === 'np i') {
    return {
      p12: 'np I',
      numericRate: 0,
      faNetField: 'P_13_8',
      faVatField: null,
      faVatPlnField: null,
      jpkNetField: 'K_11',
      jpkVatField: null,
      isExempt: false,
      isReverseCharge: false
    };
  }

  const stripped = raw.replace('%', '').trim();
  if (stripped === '0' || stripped === '0 kr') {
    return {
      p12: '0 KR',
      numericRate: 0,
      faNetField: 'P_13_6_1',
      faVatField: null,
      faVatPlnField: null,
      jpkNetField: 'K_13',
      jpkVatField: null,
      isExempt: false,
      isReverseCharge: false
    };
  }
  if (stripped === '5') {
    return {
      p12: '5',
      numericRate: 0.05,
      faNetField: 'P_13_3',
      faVatField: 'P_14_3',
      faVatPlnField: 'P_14_3W',
      jpkNetField: 'K_15',
      jpkVatField: 'K_16',
      isExempt: false,
      isReverseCharge: false
    };
  }
  if (stripped === '8' || stripped === '7') {
    return {
      p12: stripped,
      numericRate: Number(stripped) / 100,
      faNetField: 'P_13_2',
      faVatField: 'P_14_2',
      faVatPlnField: 'P_14_2W',
      jpkNetField: 'K_17',
      jpkVatField: 'K_18',
      isExempt: false,
      isReverseCharge: false
    };
  }
  if (stripped === '4' || stripped === '3') {
    return {
      p12: stripped,
      numericRate: Number(stripped) / 100,
      faNetField: 'P_13_4',
      faVatField: 'P_14_4',
      faVatPlnField: 'P_14_4W',
      jpkNetField: 'K_19',
      jpkVatField: 'K_20',
      isExempt: false,
      isReverseCharge: false
    };
  }
  const p12 = stripped === '22' ? '22' : '23';
  return {
    p12,
    numericRate: Number(p12) / 100,
    faNetField: 'P_13_1',
    faVatField: 'P_14_1',
    faVatPlnField: 'P_14_1W',
    jpkNetField: 'K_19',
    jpkVatField: 'K_20',
    isExempt: false,
    isReverseCharge: false
  };
}

// Pure-JS synchronous SHA-256 implementation supporting full UTF-8 Unicode
export function sha256Bytes(str) {
  const s = encodeURIComponent(str || '').replace(/%([0-9A-F]{2})/g, (_, p1) => String.fromCharCode(parseInt(p1, 16)));
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  let H0 = 0x6a09e667, H1 = 0xbb67ae85, H2 = 0x3c6ef372, H3 = 0xa54ff53a;
  let H4 = 0x510e527f, H5 = 0x9b05688c, H6 = 0x1f83d9ab, H7 = 0x5be0cd19;

  const len = s.length;
  const bitLen = len * 8;
  const byteLen = len + 1 + ((56 - (len + 1) % 64 + 64) % 64) + 8;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < len; i++) bytes[i] = s.charCodeAt(i);
  bytes[len] = 0x80;

  const view = new DataView(bytes.buffer);
  view.setUint32(byteLen - 4, bitLen, false);

  const W = new Uint32Array(64);
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < byteLen; i += 64) {
    for (let t = 0; t < 16; t++) W[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(7, W[t - 15]) ^ rotr(18, W[t - 15]) ^ (W[t - 15] >>> 3);
      const s1 = rotr(17, W[t - 2]) ^ rotr(19, W[t - 2]) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }

    let a = H0, b = H1, c = H2, d = H3, e = H4, f = H5, g = H6, h = H7;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H0 = (H0 + a) >>> 0; H1 = (H1 + b) >>> 0; H2 = (H2 + c) >>> 0; H3 = (H3 + d) >>> 0;
    H4 = (H4 + e) >>> 0; H5 = (H5 + f) >>> 0; H6 = (H6 + g) >>> 0; H7 = (H7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, H0, false); outView.setUint32(4, H1, false);
  outView.setUint32(8, H2, false); outView.setUint32(12, H3, false);
  outView.setUint32(16, H4, false); outView.setUint32(20, H5, false);
  outView.setUint32(24, H6, false); outView.setUint32(28, H7, false);
  return out;
}

export function toBase64Url(input) {
  if (typeof input === 'string') {
    return input.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  let binary = '';
  for (let i = 0; i < input.length; i++) binary += String.fromCharCode(input[i]);
  const b64 = typeof btoa === 'function'
    ? btoa(binary)
    : globalThis.Buffer.from(binary, 'binary').toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function computeKsefInvoiceHash(content) {
  return toBase64Url(sha256Bytes(content || ''));
}

export function formatKsefDate(dateStr) {
  if (!dateStr) return '';
  const clean = String(dateStr).split('T')[0].trim();
  const parts = clean.split('-');
  if (parts.length === 3) {
    if (parts[0].length === 4) return `${parts[2]}-${parts[1]}-${parts[0]}`;
    return `${parts[0]}-${parts[1]}-${parts[2]}`;
  }
  return clean;
}

/**
 * Builds the official MF KSeF 2.0 KOD I QR URL ONLY when a stored hash/XML from an accepted KSeF document exists (P2-18).
 * Returns '' for unsent local drafts so drafts never carry fake verification QRs.
 */
export function buildKsefQrUrl({ sellerNip, issueDate, hash, rawXml, invoice, settings }) {
  const ksefNo = formatKsefReferenceNumber(invoice);
  if (!ksefNo) return '';

  const cleanNip = String(
    sellerNip || invoice?.seller?.nip || invoice?.seller_nip || settings?.nip || ''
  ).replace(/\D/g, '');
  if (!/^\d{10}$/.test(cleanNip)) return '';

  const p1Date = formatKsefDate(issueDate || invoice?.issueDate || invoice?.date_issued);
  if (!p1Date) return '';

  let digest = hash || invoice?.invoiceHash || invoice?.hash || invoice?.richData?.invoiceHash || '';
  if (!digest && (rawXml || invoice?.rawXml)) {
    digest = computeKsefInvoiceHash(rawXml || invoice.rawXml);
  }
  if (!digest) return '';

  return `https://qr.ksef.mf.gov.pl/invoice/${cleanNip}/${p1Date}/${toBase64Url(digest)}`;
}

/**
 * Returns ONLY a genuine MF-assigned KSeF reference number (P0-04).
 * Never fabricates deterministic or mock KSeF IDs.
 */
// Also the transfer title when paying the invoice: from 1 January 2027 an active VAT payer paying another
// active VAT payer by transfer for a KSeF invoice must give its KSeF number (MF, art. 108g ustawy o VAT).
export function formatKsefReferenceNumber(invoice) {
  const existing = String(
    invoice?.ksefNumber || invoice?.ksef_ref || invoice?.ksefReference || invoice?.nrKSeF || invoice?.richData?.ksefNumber || ''
  ).trim();
  return isValidKsefReferenceNumber(existing) ? existing : '';
}
