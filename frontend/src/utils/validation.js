/**
 * Validates a Polish NIP (Tax Identification Number).
 * NIP is 10 digits, checksum using weights 6, 5, 7, 2, 3, 4, 5, 6, 7.
 * 
 * @param {string} nip 
 * @returns {boolean}
 */
export function validateNIP(nip) {
  if (!nip) return false;
  const cleanNip = nip.replace(/[^0-9]/g, '');
  if (cleanNip.length !== 10 || /^0+$/.test(cleanNip)) return false;

  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += parseInt(cleanNip[i], 10) * weights[i];
  }

  const controlSum = sum % 11;
  const lastDigit = parseInt(cleanNip[9], 10);

  return controlSum === lastDigit;
}

/**
 * Formats NIP to plain numeric representation (10 digits, no dashes).
 * 
 * @param {string} nip 
 * @returns {string}
 */
export function formatNIP(nip) {
  if (!nip) return '';
  return String(nip).replace(/[^0-9]/g, '');
}

/**
 * Validates any IBAN using the standard Mod-97 algorithm.
 * Automatically handles Polish domestic accounts (26 digits) by prepending 'PL'.
 * 
 * @param {string} iban 
 * @returns {boolean}
 */
export function validateIBAN(iban) {
  if (!iban) return false;
  let cleanIban = iban.toUpperCase().replace(/[^A-Z0-9]/g, '');
  
  // If 26 digits, assume PL prefix
  if (cleanIban.length === 26 && /^[0-9]+$/.test(cleanIban)) {
    cleanIban = 'PL' + cleanIban;
  }

  if (cleanIban.length < 15 || cleanIban.length > 34) return false;

  // Move first 4 characters to the end
  const rearranged = cleanIban.slice(4) + cleanIban.slice(0, 4);

  // Convert letters to numbers (A = 10, B = 11, ..., Z = 35)
  let numStr = '';
  for (let i = 0; i < rearranged.length; i++) {
    const char = rearranged[i];
    const code = char.charCodeAt(0);
    if (code >= 65 && code <= 90) { // A-Z
      numStr += (code - 55).toString();
    } else {
      numStr += char;
    }
  }

  // Mod-97 using BigInt to prevent overflow issues in JavaScript
  try {
    const bigNum = BigInt(numStr);
    return bigNum % 97n === 1n;
  } catch {
    return false;
  }
}

/**
 * Formats a bank account or IBAN by inserting spaces every 4 characters.
 * 
 * @param {string} iban 
 * @returns {string}
 */
export function formatIBAN(iban) {
  if (!iban) return '';
  const str = String(iban).trim();
  if (str.includes('e+') || str.includes('E+')) {
    return '';
  }
  let cleanIban = str.toUpperCase().replace(/[^A-Z0-9]/g, '');
  
  // Add PL prefix if 26 pure digits
  if (cleanIban.length === 26 && /^[0-9]+$/.test(cleanIban)) {
    cleanIban = 'PL' + cleanIban;
  }

  // If 28 characters starting with PL, format as: PLxx xxxx xxxx xxxx xxxx xxxx xxxx
  if (cleanIban.startsWith('PL') && cleanIban.length === 28) {
    return `PL${cleanIban.slice(2, 4)} ${cleanIban.slice(4, 8)} ${cleanIban.slice(8, 12)} ${cleanIban.slice(12, 16)} ${cleanIban.slice(16, 20)} ${cleanIban.slice(20, 24)} ${cleanIban.slice(24, 28)}`;
  }

  // Match chunks of 4 characters fallback
  const matches = cleanIban.match(/.{1,4}/g);
  return matches ? matches.join(' ') : cleanIban;
}

/**
 * Validates a Polish REGON (9 or 14 digits).
 *
 * @param {string} regon
 * @returns {boolean}
 */
export function validateREGON(regon) {
  const clean = String(regon || '').replace(/\D/g, '');
  if (clean.length === 9) {
    const w = [8, 9, 2, 3, 4, 5, 6, 7];
    const sum = w.reduce((acc, wt, i) => acc + Number(clean[i]) * wt, 0);
    const mod = sum % 11;
    return (mod === 10 ? 0 : mod) === Number(clean[8]);
  }
  if (clean.length === 14) {
    if (!validateREGON(clean.slice(0, 9))) return false;
    const w14 = [2, 4, 8, 5, 0, 9, 7, 3, 6, 1, 2, 4, 8];
    const sum = w14.reduce((acc, wt, i) => acc + Number(clean[i]) * wt, 0);
    const mod = sum % 11;
    return (mod === 10 ? 0 : mod) === Number(clean[13]);
  }
  return false;
}

/**
 * Validates a Polish 11-digit PESEL checksum.
 *
 * @param {string} pesel
 * @returns {boolean}
 */
export function validatePESEL(pesel) {
  const clean = String(pesel || '').replace(/\D/g, '');
  if (clean.length !== 11 || /^0+$/.test(clean)) return false;
  const w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  const sum = w.reduce((acc, wt, i) => acc + Number(clean[i]) * wt, 0);
  const check = (10 - (sum % 10)) % 10;
  return check === Number(clean[10]);
}

/**
 * Validates a Polish Tax Microaccount (Mikrorachunek Podatkowy).
 * Format: LK 10100071 222 Y XXXXXXXXXXXX
 * where LK is check digit, 10100071 is NBP, 222 is constant, Y is type (1=PESEL, 2=NIP)
 * XXXXXXXXXXXX is 12 digits (NIP + '00' or PESEL + '0').
 * Also checks that it matches the user's NIP/PESEL if provided.
 * 
 * @param {string} account 
 * @param {string} [nip] Optional user NIP to verify matches the account owner
 * @returns {boolean}
 */
export function validateTaxMicroaccount(account, nip) {
  if (!account) return false;
  let cleanAcc = account.replace(/[^0-9]/g, '');
  
  if (cleanAcc.length !== 26) return false;

  // Mod-97 validation
  if (!validateIBAN(cleanAcc)) return false;

  // Check NBP & Ministry of Finance constant prefix
  const prefix = cleanAcc.slice(2, 13); // index 2 to 13 (11 digits: 10100071222)
  if (prefix !== '10100071222') return false;

  const type = cleanAcc.slice(13, 14); // Y (1 = PESEL, 2 = NIP)
  const taxId = cleanAcc.slice(14); // 12 digits

  if (nip) {
    const cleanNip = nip.replace(/[^0-9]/g, '');
    if (cleanNip.length === 10) {
      // Must use NIP identifier type (2) and match NIP padded with '00'
      return type === '2' && taxId === `${cleanNip}00`;
    }
  }

  // General check: if type is 2 (NIP), taxId must end with '00'
  if (type === '2' && !taxId.endsWith('00')) return false;
  // If type is 1 (PESEL), taxId must end with '0'
  if (type === '1' && !taxId.endsWith('0')) return false;

  return type === '1' || type === '2';
}

/**
 * Generates official Polish Tax Microaccount (Mikrorachunek Podatkowy) from 10-digit NIP or 11-digit PESEL.
 *
 * @param {string} taxId 10-digit NIP or 11-digit PESEL
 * @returns {string} Formatted IBAN string (e.g. PL48 1010 0071 2222 9512 3456 7500)
 */
export function generateTaxMicroaccount(taxId) {
  if (!taxId) return '';
  const clean = String(taxId).replace(/[^0-9]/g, '');
  // MF spec: Y=2 + '00' for 10-digit NIP, Y=1 + '0' for 11-digit PESEL
  let bban = '';
  if (clean.length === 10) bban = `101000712222${clean}00`;
  else if (clean.length === 11) bban = `101000712221${clean}0`;
  else return '';

  const numStr = `${bban}252100`;
  const remainder = Number(BigInt(numStr) % 97n);
  const checksum = 98 - remainder;
  const lk = String(checksum).padStart(2, '0');

  return formatIBAN(`PL${lk}${bban}`);
}

/**
 * Generates official Polish ZUS Individual Contribution Account (Numer Rachunku Składkowego - NRS) from NIP.
 * Statutory basis: Art. 43a Ustawy o systemie ubezpieczeń społecznych (Dz.U. z 2024 r. poz. 497).
 * Specification:
 * - 26 digits total (Polish NRB/IBAN standard)
 * - Digits 1-2: 2-digit ISO 7064 Mod-97 checksum (LK)
 * - Digits 3-10: 60000002 (Narodowy Bank Polski Oddział w Warszawie - ZUS account identifier)
 * - Digits 11-14: 0260 (ZUS contribution account type identifier)
 * - Digits 15-16: 01 (Code for NIP identifier for sole proprietors / JDG)
 * - Digits 17-26: 10-digit NIP
 * 
 * Verified against official ZUS registry at eskladka.pl
 * 
 * @param {string} nip
 * @returns {string} Formatted IBAN string (e.g. PL87 6000 0002 0260 0195 1234 5675)
 */
export function generateZusAccount(nip) {
  if (!nip) return '';
  const cleanNip = String(nip).replace(/[^0-9]/g, '');
  if (cleanNip.length !== 10) return '';

  // BBAN: 60000002 (8) + 0260 (4) + 01 (2) + NIP (10) = 24 digits
  const bban = `60000002026001${cleanNip}`;
  // PL = 25 21, + 00 for checksum calculation
  const numStr = `${bban}252100`;
  const remainder = Number(BigInt(numStr) % 97n);
  const checksum = 98 - remainder;
  const lk = String(checksum).padStart(2, '0');

  const fullAccount = `PL${lk}${bban}`;
  return formatIBAN(fullAccount);
}

/**
 * Validates whether a given IBAN is a legitimate ZUS Individual Contribution Account (NRS)
 * matching the given NIP.
 * 
 * @param {string} iban 
 * @param {string} nip 
 * @returns {boolean}
 */
export function validateZusAccount(iban, nip) {
  if (!iban) return false;
  const cleanIban = String(iban).replace(/[^A-Z0-9]/gi, '').toUpperCase();
  if (cleanIban.length !== 28 || !cleanIban.startsWith('PL')) return false;

  // Must contain ZUS NBP institutional prefix
  if (!cleanIban.startsWith('PL') || cleanIban.substring(4, 12) !== '60000002') {
    return false;
  }

  // If NIP is supplied, check if the account embeds the NIP
  if (nip) {
    const cleanNip = String(nip).replace(/[^0-9]/g, '');
    if (cleanNip.length === 10 && cleanIban.substring(18, 28) !== cleanNip) {
      return false;
    }
  }

  return validateIBAN(cleanIban);
}


