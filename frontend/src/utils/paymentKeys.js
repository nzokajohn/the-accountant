/**
 * Canonical payment-status key resolver shared between backend and frontend (P1-19).
 * Prevents collisions between sales and purchase invoices sharing numbers like "1/11/2026"
 * while supporting non-colliding fallback reads of pre-v1.0.4.2 keys.
 */

const REAL_KSEF_RE = /^\d{10}-\d{8}-[0-9A-F]{12}-[0-9A-F]{2}$/i;

export function normalizeNipDigits(raw) {
  return String(raw || '').replace(/\D/g, '');
}

export function getInvoiceDirection(doc = {}) {
  const dir = String(doc?.direction || '').toLowerCase();
  if (dir === 'sales' || dir === 'sale' || dir === 'issued' || doc?.isIssued === true) {
    return 'sales';
  }
  if (dir === 'purchase' || dir === 'purchases' || dir === 'received' || dir === 'expense' || dir === 'cost') {
    return 'purchase';
  }
  const cat = String(doc?.category || doc?.type || '').toLowerCase();
  if (cat === 'sales' || cat === 'sale' || cat === 'issued' || cat === 'buyer invoice') {
    return 'sales';
  }
  if (cat === 'purchase' || cat === 'purchases' || cat === 'expense' || cat === 'cost' || cat === 'accountant payment' || cat === 'received') {
    return 'purchase';
  }
  if ((doc?.seller_nip || doc?.sellerNip || doc?.vendor) && !doc?.buyer && !doc?.buyerName) {
    return 'purchase';
  }
  if (doc?.buyer || doc?.buyerName) {
    return 'sales';
  }
  return 'purchase';
}

export function getCanonicalPaymentKey(doc = {}) {
  if (!doc || typeof doc !== 'object') return '';
  if (doc.paymentKey && typeof doc.paymentKey === 'string' && (doc.paymentKey.includes('|') || doc.paymentKey.startsWith('ksef:'))) {
    return doc.paymentKey;
  }
  const ksefRef = String(
    doc.ksef_ref || doc.ksefNumber || doc.ksef_id || doc.nrKSeF || doc.ksefId || ''
  ).trim();
  if (ksefRef && REAL_KSEF_RE.test(ksefRef)) {
    return `ksef:${ksefRef}`;
  }

  const direction = getInvoiceDirection(doc);
  const counterpartyNip = direction === 'sales'
    ? normalizeNipDigits(doc?.buyer_nip || doc?.buyer?.nip || doc?.buyerNip || doc?.nip)
    : normalizeNipDigits(doc?.seller_nip || doc?.seller?.nip || doc?.sellerNip || doc?.vendorNip || doc?.nip);
  const fallbackParty = direction === 'sales'
    ? String(doc?.buyer?.name || doc?.buyerName || (typeof doc?.buyer === 'string' ? doc.buyer : '') || '')
    : String(doc?.seller?.name || doc?.sellerName || (typeof doc?.seller === 'string' ? doc.seller : '') || doc?.vendor || '');
  const partySlug = fallbackParty.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  const partyId = counterpartyNip || (partySlug ? `name:${partySlug}` : 'nonip');
  const invNum = String(
    doc?.invoiceNumber || doc?.invoice_num || doc?.number || doc?.filename || ''
  ).trim();

  if (!invNum) return '';
  return `${direction}|${partyId}|${invNum}`;
}

export function lookupPaymentStatusEntry(statuses = {}, doc = {}) {
  if (!statuses || typeof statuses !== 'object' || !doc) return null;
  const canonical = getCanonicalPaymentKey(doc);
  if (canonical && statuses[canonical] !== undefined) {
    return statuses[canonical];
  }
  const ksefRef = String(
    doc.ksef_ref || doc.ksefNumber || doc.ksef_id || doc.nrKSeF || doc.ksefId || ''
  ).trim();
  if (ksefRef && statuses[ksefRef] !== undefined) {
    return statuses[ksefRef];
  }
  if (doc.filename && statuses[doc.filename] !== undefined) {
    return statuses[doc.filename];
  }
  const invNum = String(doc.invoiceNumber || doc.invoice_num || '').trim();
  if (invNum && statuses[invNum] !== undefined) {
    const entry = statuses[invNum];
    const docDir = getInvoiceDirection(doc);
    if (!entry?.direction || entry.direction === docDir) {
      return entry;
    }
  }
  return null;
}
