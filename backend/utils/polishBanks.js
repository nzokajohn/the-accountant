// Official Polish NBP 4-digit bank institution sort codes (digits 3..6 of 26-digit NRB / digits 5..8 of PL IBAN)
export const POLISH_BANKS_BY_SORT_CODE = {
  '1010': { bankName: 'Narodowy Bank Polski', swift: 'NBPLPLPW' },
  '1020': { bankName: 'PKO Bank Polski S.A.', swift: 'BPKOPLPW' },
  '1030': { bankName: 'Bank Handlowy w Warszawie S.A. (Citi)', swift: 'CITIPLPX' },
  '1050': { bankName: 'ING Bank Śląski S.A.', swift: 'INGBPLPW' },
  '1090': { bankName: 'Santander Bank Polska S.A.', swift: 'WBKPPLPP' },
  '1130': { bankName: 'Bank Gospodarstwa Krajowego', swift: 'GOSKPLPW' },
  '1140': { bankName: 'mBank Spółka Akcyjna', swift: 'BREXPLPWMBK' },
  '1160': { bankName: 'Bank Millennium S.A.', swift: 'BIGBPLPW' },
  '1240': { bankName: 'Bank Pekao S.A.', swift: 'PKOPPLPW' },
  '1320': { bankName: 'Bank Pocztowy S.A.', swift: 'POCZPLP4' },
  '1540': { bankName: 'Bank Ochrony Środowiska S.A.', swift: 'EBOSPLPW' },
  '1580': { bankName: 'Mercedes-Benz Bank Polska S.A.', swift: 'MEBLPLPW' },
  '1600': { bankName: 'BNP Paribas Bank Polska S.A.', swift: 'PPABPLPK' },
  '1610': { bankName: 'SGB-Bank S.A.', swift: 'GBWCPLPP' },
  '1680': { bankName: 'Plus Bank S.A.', swift: 'IVSEPLPP' },
  '1870': { bankName: 'Nest Bank S.A.', swift: 'NESBPLPW' },
  '1930': { bankName: 'Bank Polskiej Spółdzielczości S.A.', swift: 'POLUPLPR' },
  '1940': { bankName: 'Credit Agricole Bank Polska S.A.', swift: 'AGRIPLPR' },
  '2120': { bankName: 'Santander Consumer Bank S.A.', swift: 'SCFBPLPW' },
  '2490': { bankName: 'Alior Bank S.A.', swift: 'ALBPPLPW' },
  '2800': { bankName: 'HSBC Continental Europe (Polska)', swift: 'HSBCPLPW' },
  '2910': { bankName: 'UniCredit / Aion Bank', swift: 'AIONPLPW' }
};

const PLACEHOLDER_BANK_NAMES = new Set([
  '',
  'mbank / bank komercyjny',
  'bank komercyjny',
  'unknown'
]);

export function extractPolishNrbDigits(raw) {
  const cleaned = String(raw || '').replace(/[\s-]+/g, '').toUpperCase();
  if (/^PL\d{26}$/.test(cleaned)) return cleaned.slice(2);
  if (/^\d{26}$/.test(cleaned)) return cleaned;
  return '';
}

export function formatPolishIban(raw) {
  const cleaned = String(raw || '').replace(/[\s-]+/g, '').toUpperCase();
  if (!cleaned) return '';
  const nrb = extractPolishNrbDigits(cleaned);
  if (nrb) {
    const full = `PL${nrb}`;
    return full.match(/.{1,4}/g).join(' ');
  }
  if (/^[A-Z]{2}\d{10,32}$/.test(cleaned)) {
    return cleaned.match(/.{1,4}/g).join(' ');
  }
  return String(raw || '').trim();
}

export function resolvePolishBankInfo(ibanOrNrb) {
  const nrb = extractPolishNrbDigits(ibanOrNrb);
  if (!nrb) {
    return { sortCode: '', bankName: '', swift: '' };
  }
  const sortCode = nrb.slice(2, 6);
  const entry = POLISH_BANKS_BY_SORT_CODE[sortCode];
  if (entry) {
    return { sortCode, bankName: entry.bankName, swift: entry.swift };
  }
  return {
    sortCode,
    bankName: `Bank krajowy (kod NBP: ${sortCode})`,
    swift: ''
  };
}

export function normalizeBankAccounts(accounts, companyName = '') {
  if (!Array.isArray(accounts)) return [];
  const seen = new Set();
  const normalized = [];

  for (let idx = 0; idx < accounts.length; idx++) {
    const item = accounts[idx];
    const rawIban = typeof item === 'string'
      ? item
      : (item?.iban || item?.accountNumber || item?.number || '');

    const compact = String(rawIban || '').replace(/[\s-]+/g, '').toUpperCase();
    // Skip empty or masked virtual account templates from Biała Lista (e.g. "121140...XXXX...")
    if (!compact || /[X*]/.test(compact)) continue;

    const formattedIban = formatPolishIban(compact);
    const dedupeKey = formattedIban.replace(/\s+/g, '');
    if (!dedupeKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const detected = resolvePolishBankInfo(compact);
    const existingObj = (item && typeof item === 'object') ? item : {};
    const rawBankName = String(existingObj.bankName || '').trim();
    const useDetectedBank = PLACEHOLDER_BANK_NAMES.has(rawBankName.toLowerCase());

    normalized.push({
      ...existingObj,
      iban: formattedIban,
      nickname: existingObj.nickname || `Bank account ${normalized.length + 1}`,
      accountHolder: existingObj.accountHolder || companyName || '',
      bankName: useDetectedBank ? detected.bankName : rawBankName,
      swift: existingObj.swift || detected.swift || '',
      currency: existingObj.currency || 'PLN',
      source: existingObj.source || 'biala_lista',
      autoSettle: existingObj.autoSettle !== false
    });
  }

  return normalized;
}
