export const MASKED_SECRET = '••••••••';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ALLOWED_NAV_KEYS = new Set([
  'Backspace', 'Delete', 'Tab', 'Escape', 'Enter',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Home', 'End', 'Clear', 'Dead'
]);

let lastRejectToastAt = 0;

function fireThrottledReject(onReject, message) {
  if (typeof onReject !== 'function') return;
  const now = Date.now();
  if (now - lastRejectToastAt < 1800) return;
  lastRejectToastAt = now;
  onReject(message);
}

export function isValidEmail(val) {
  return EMAIL_RE.test(String(val || '').trim());
}

export function isSmtpConfigured(data) {
  const host = String(data?.smtpHost || '').trim();
  const user = String(data?.smtpUser || '').trim();
  const pass = String(data?.smtpPass || '').trim();
  return Boolean(host && user && pass);
}

export function validateAccountantAutoSendPrereqs(data, { lang = 'en' } = {}) {
  const isPl = lang === 'pl';
  const hasAccountantEmail = isValidEmail(data?.accountantEmail);
  const hasSmtp = isSmtpConfigured(data);
  const missing = [];
  if (!hasAccountantEmail) {
    missing.push(isPl ? 'adres e-mail księgowego (zakładka Firma)' : 'Accountant email (Company tab)');
  }
  if (!hasSmtp) {
    missing.push(isPl ? 'konfiguracja serwera SMTP (poniżej)' : 'Outgoing SMTP server setup (below)');
  }
  return {
    ok: hasAccountantEmail && hasSmtp,
    missingAccountantEmail: !hasAccountantEmail,
    missingSmtp: !hasSmtp,
    missing,
    message: missing.length === 0
      ? ''
      : (isPl
          ? `Nie można włączyć automatycznej wysyłki do księgowego — brakuje: ${missing.join(' oraz ')}.`
          : `Cannot enable automatic emails to accountant — missing: ${missing.join(' and ')}.`)
  };
}

export function parseStrictNumber(raw, { allowNegative = false } = {}) {
  if (raw === '' || raw === null || raw === undefined) {
    return { valid: false, empty: true, value: NaN };
  }
  const normalized = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  const pattern = allowNegative ? /^-?\d+(\.\d+)?$/ : /^\d+(\.\d+)?$/;
  if (!pattern.test(normalized)) {
    return { valid: false, empty: false, value: NaN };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { valid: false, empty: false, value: NaN };
  }
  return { valid: true, empty: false, value: num };
}

export function guardNumericKeyDown(e, { allowDecimal = true, allowNegative = false, lang = 'en', onReject } = {}) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key;
  if (!key || key.length > 1 || ALLOWED_NAV_KEYS.has(key)) return;
  if (/^\d$/.test(key)) return;
  if (allowDecimal && (key === '.' || key === ',')) {
    const cur = String(e.currentTarget?.value ?? '');
    if (!cur.includes('.') && !cur.includes(',')) return;
    e.preventDefault();
    return;
  }
  if (allowNegative && key === '-') {
    const cur = String(e.currentTarget?.value ?? '');
    const selStart = e.currentTarget?.selectionStart ?? 0;
    if (selStart === 0 && !cur.includes('-')) return;
    e.preventDefault();
    return;
  }
  e.preventDefault();
  const isPl = lang === 'pl';
  fireThrottledReject(
    onReject,
    isPl
      ? 'W tym polu dozwolone są wyłącznie cyfry (litery i znaki specjalne są zablokowane).'
      : 'Numbers only — letters are not allowed in numeric or amount fields.'
  );
}

export function sanitizeDecimalInput(raw, { allowNegative = false, maxDecimals = null, lang = 'en', onReject } = {}) {
  const str = String(raw ?? '');
  if (str === '') return '';
  let normalized = str.replace(/,/g, '.');
  const hadDisallowed = allowNegative
    ? /[^0-9.-]/.test(normalized)
    : /[^0-9.]/.test(normalized);

  if (hadDisallowed) {
    const isPl = lang === 'pl';
    fireThrottledReject(
      onReject,
      isPl
        ? 'Usunięto niedozwolone znaki — w polach kwotowych wpisuj wyłącznie cyfry.'
        : 'Invalid characters blocked — enter numbers only in amount fields.'
    );
  }

  let cleaned = normalized.replace(allowNegative ? /[^0-9.-]/g : /[^0-9.]/g, '');
  if (allowNegative) {
    const neg = cleaned.startsWith('-');
    cleaned = (neg ? '-' : '') + cleaned.replace(/-/g, '');
  }
  const firstDot = cleaned.indexOf('.');
  if (firstDot !== -1) {
    cleaned = cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, '');
    if (Number.isInteger(maxDecimals) && maxDecimals >= 0) {
      const [intPart, decPart] = cleaned.split('.');
      cleaned = `${intPart}.${decPart.slice(0, maxDecimals)}`;
    }
  }
  return cleaned;
}

export function sanitizeDigitsInput(raw, { maxLength = null, allowSeparators = false, lang = 'en', onReject } = {}) {
  const str = String(raw ?? '');
  const disallowedRe = allowSeparators ? /[^0-9\s-]/ : /[^0-9]/;
  if (disallowedRe.test(str)) {
    const isPl = lang === 'pl';
    fireThrottledReject(
      onReject,
      isPl
        ? 'W tym polu dozwolone są wyłącznie cyfry.'
        : 'Digits only — letters are not allowed in this field.'
    );
  }
  let cleaned = str.replace(allowSeparators ? /[^0-9\s-]/g : /\D/g, '');
  if (Number.isInteger(maxLength) && maxLength > 0) {
    cleaned = cleaned.slice(0, maxLength);
  }
  return cleaned;
}

export function validateInvoiceItems(items, { isCorrection = false, lang = 'en' } = {}) {
  const isPl = lang === 'pl';
  if (!Array.isArray(items) || items.length === 0) {
    return {
      valid: false,
      error: isPl ? 'Dodaj co najmniej jedną pozycję na fakturze.' : 'Add at least one line item to the invoice.'
    };
  }
  for (let i = 0; i < items.length; i++) {
    const item = items[i] || {};
    const rowNum = i + 1;
    if (!String(item.name || '').trim()) {
      return {
        valid: false,
        error: isPl ? `Pozycja #${rowNum}: podaj nazwę towaru lub usługi.` : `Line item #${rowNum}: description / service name is required.`
      };
    }
    const qtyCheck = parseStrictNumber(item.qty, { allowNegative: isCorrection });
    if (!qtyCheck.valid || (!isCorrection && qtyCheck.value <= 0)) {
      return {
        valid: false,
        error: isPl ? `Pozycja #${rowNum}: ilość musi być liczbą dodatnią.` : `Line item #${rowNum}: quantity must be a valid positive number.`
      };
    }
    const priceCheck = parseStrictNumber(item.netPrice, { allowNegative: isCorrection });
    if (!priceCheck.valid || (!isCorrection && priceCheck.value < 0)) {
      return {
        valid: false,
        error: isPl ? `Pozycja #${rowNum}: cena jednostkowa musi być poprawną liczbą.` : `Line item #${rowNum}: unit price must be a valid number.`
      };
    }
    const rawDiscount = item.discount === '' || item.discount === undefined || item.discount === null ? 0 : item.discount;
    const discCheck = parseStrictNumber(rawDiscount, { allowNegative: false });
    if (!discCheck.valid || discCheck.value < 0 || discCheck.value > 100) {
      return {
        valid: false,
        error: isPl ? `Pozycja #${rowNum}: rabat musi mieścić się w przedziale 0–100%.` : `Line item #${rowNum}: discount must be between 0% and 100%.`
      };
    }
  }
  return { valid: true, error: '' };
}

export function validateExpenseAmounts(data, { lang = 'en' } = {}) {
  const isPl = lang === 'pl';
  const isCorr = Boolean(data?.isCorrection || String(data?.invoiceType || '').toUpperCase().startsWith('KOR'));
  const net = parseStrictNumber(data?.netAmount ?? data?.originalNet, { allowNegative: isCorr });
  if (!net.valid) {
    return { valid: false, error: isPl ? 'Kwota netto musi być poprawną liczbą.' : 'Net amount must be a valid number.' };
  }
  const vatRaw = data?.vatAmount ?? data?.originalVat;
  if (vatRaw !== '' && vatRaw !== undefined && vatRaw !== null) {
    const vat = parseStrictNumber(vatRaw, { allowNegative: isCorr });
    if (!vat.valid) {
      return { valid: false, error: isPl ? 'Kwota VAT musi być poprawną liczbą.' : 'VAT amount must be a valid number.' };
    }
  }
  const grossRaw = data?.grossAmount ?? data?.originalGross;
  if (grossRaw !== '' && grossRaw !== undefined && grossRaw !== null) {
    const gross = parseStrictNumber(grossRaw, { allowNegative: isCorr });
    if (!gross.valid) {
      return { valid: false, error: isPl ? 'Kwota brutto musi być poprawną liczbą.' : 'Gross amount must be a valid number.' };
    }
  }
  if (data?.vatRate !== '' && data?.vatRate !== undefined && data?.vatRate !== null) {
    const rate = parseStrictNumber(data.vatRate, { allowNegative: false });
    if (!rate.valid || rate.value < 0 || rate.value > 100) {
      return { valid: false, error: isPl ? 'Stawka VAT musi mieścić się w przedziale 0–100%.' : 'VAT rate must be between 0% and 100%.' };
    }
  }
  if (data?.exchangeRate !== '' && data?.exchangeRate !== undefined && data?.exchangeRate !== null) {
    const fx = parseStrictNumber(data.exchangeRate, { allowNegative: false });
    if (!fx.valid || fx.value <= 0) {
      return { valid: false, error: isPl ? 'Kurs waluty musi być liczbą dodatnią.' : 'Exchange rate must be a positive number.' };
    }
  }
  return { valid: true, error: '' };
}
