import QRCode from 'qrcode';
import { generateTaxMicroaccount, generateZusAccount } from './validation.js';

/**
 * Normalizes a Polish IBAN/NRB to 26 digits (no PL prefix, no spaces).
 *
 * @param {string} raw
 * @returns {string}
 */
export function normalizeNrb26(raw) {
  return String(raw || '').toUpperCase().replace(/^PL/, '').replace(/\D/g, '').slice(0, 26);
}

/**
 * Formats a 26-digit NRB for human display (XX XXXX XXXX XXXX XXXX XXXX XXXX).
 *
 * @param {string} nrb26
 * @returns {string}
 */
export function formatNrb26(nrb26) {
  const clean = normalizeNrb26(nrb26);
  if (clean.length !== 26) return clean;
  return `${clean.slice(0, 2)} ${clean.slice(2).replace(/(.{4})/g, '$1 ').trim()}`;
}

/**
 * Builds the official Polish Banking Association (ZBP) QR transfer string:
 * |PL|<NRB26>|<GROSZE>|<RECIPIENT>|<TITLE>|||
 *
 * @param {object} params
 * @returns {string}
 */
export function buildPolishBankQrPayload({ nrb26, amountPln, recipientName, title }) {
  const cleanNrb = normalizeNrb26(nrb26);
  const grosze = Math.max(0, Math.round((Number(amountPln) || 0) * 100));
  // ZBP field is 6 digits (max 9 999,99 zł). Larger amounts are left blank for the payer to type.
  const amountStr = grosze > 999999 ? '' : String(grosze).padStart(6, '0');
  const sanitize = (s, max) => String(s || '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

  return `|PL|${cleanNrb}|${amountStr}|${sanitize(recipientName, 20)}|${sanitize(title, 32)}|||`;
}

/**
 * Generates a PNG data URL for a Polish bank transfer QR code.
 *
 * @param {object} params
 * @returns {Promise<string>}
 */
export async function generatePolishBankQrDataUrl(params) {
  const payload = buildPolishBankQrPayload(params);
  return QRCode.toDataURL(payload, {
    width: 220,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#0f172a', light: '#ffffff' }
  });
}

/**
 * Builds ready-to-pay Polish fiscal transfer details for VAT, PIT, or ZUS.
 *
 * @param {object} params
 * @param {'vat'|'pit'|'zus'} params.type
 * @param {number} params.amountPln
 * @param {string} params.monthStr - YYYY-MM
 * @param {object} params.settings
 * @returns {{ type: string, label: string, recipientName: string, nrb26: string, formattedNrb: string, amountPln: number, symbol: string, title: string, dueDay: string, qrPayload: string }}
 */
export function buildFiscalTransferDetails({ type, amountPln, monthStr = '2026-01', settings = {} }) {
  const cleanNip = String(settings?.nip || '').replace(/\D/g, '');
  const [yStr = '2026', mStr = '01'] = String(monthStr).split('-');
  const periodYYMM = `${yStr.slice(-2)}M${mStr}`;
  // Tax-transfer period code: RR + M (month) / K (quarter) + number, e.g. 26M11, 26K04.
  const periodYYKQ = `${yStr.slice(-2)}K0${Math.ceil((Number(mStr) || 1) / 3)}`;
  const isQuarterly = settings?.vatFilingPeriod === 'quarterly';

  let nrb26 = '';
  let recipientName = '';
  let symbol = '';
  let title = '';
  let dueDay = '20';
  let label = '';

  if (type === 'zus') {
    nrb26 = normalizeNrb26(settings?.zusAccount || generateZusAccount(cleanNip));
    recipientName = 'ZUS';
    symbol = 'ZUS';
    title = `Skladki ZUS ${monthStr} NIP ${cleanNip}`.trim();
    dueDay = '20';
    label = 'ZUS (Społeczne + Zdrowotna)';
  } else if (type === 'vat') {
    nrb26 = normalizeNrb26(settings?.taxMicroaccount || generateTaxMicroaccount(cleanNip));
    recipientName = 'Urzad Skarbowy';
    symbol = isQuarterly ? 'VAT-7K' : 'VAT-7';
    title = `NIP ${cleanNip} ${symbol} ${isQuarterly ? periodYYKQ : periodYYMM}`.trim();
    dueDay = '25';
    label = `${symbol} (Mikrorachunek)`;
  } else {
    nrb26 = normalizeNrb26(settings?.taxMicroaccount || generateTaxMicroaccount(cleanNip));
    recipientName = 'Urzad Skarbowy';
    const scheme = settings?.taxScheme || 'ryczalt';
    symbol = scheme === 'ryczalt' ? 'PPE' : (scheme === 'flat' ? 'PIT36L' : 'PIT36');
    title = `NIP ${cleanNip} ${symbol} ${periodYYMM}`.trim();
    dueDay = '20';
    label = `${symbol} (Mikrorachunek)`;
  }

  const roundedAmount = type === 'zus'
    ? Math.round((Number(amountPln) || 0) * 100) / 100
    : Math.round(Number(amountPln) || 0);

  const qrPayload = buildPolishBankQrPayload({
    nrb26,
    amountPln: roundedAmount,
    recipientName,
    title
  });

  return {
    type,
    label,
    recipientName,
    nrb26,
    formattedNrb: formatNrb26(nrb26),
    amountPln: roundedAmount,
    symbol,
    title,
    dueDay,
    qrPayload
  };
}
