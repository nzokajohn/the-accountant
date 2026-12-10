/**
 * JPK_V7M(3) / JPK_V7K(3), JPK_EWP(4), JPK_PKPIR(3), VAT-UE(5), and PUE ZUS KEDU XML Generators
 * Validated against Ministerstwo Finansów official XSD schemas:
 *   - JPK_V7M (3) 1-0E: http://crd.gov.pl/wzor/2025/12/19/14090/
 *   - JPK_V7K (3) 1-0E: http://crd.gov.pl/wzor/2025/12/19/14089/
 */

import { escapeXml, isValidKsefReferenceNumber, normalizeVatRate, getSalesVatPeriodDate } from './ksefUtils.js';
import { getWarsawDateParts } from './taxBaseline.js';

const EU_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'ES', 'FI', 'FR', 'HR',
  'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'RO', 'SE', 'SI', 'SK'
]);

const VALID_SALES_PROCEDURES = [
  'WSTO_EE', 'IED', 'TP', 'TT_WNT', 'TT_D', 'MR_T', 'MR_UZ',
  'I_42', 'I_63', 'B_SPV', 'B_SPV_DOSTAWA', 'B_MPV_PROWIZJA'
];

const VALID_GTU_CODES = [
  'GTU_01', 'GTU_02', 'GTU_03', 'GTU_04', 'GTU_05', 'GTU_06', 'GTU_07',
  'GTU_08', 'GTU_09', 'GTU_10', 'GTU_11', 'GTU_12', 'GTU_13'
];

function formatAmount(val) {
  if (val === undefined || val === null || Number.isNaN(Number(val))) return '0.00';
  const num = Number(val);
  return (Object.is(num, -0) ? 0 : num).toFixed(2);
}

function formatInt(val) {
  if (val === undefined || val === null || Number.isNaN(Number(val))) return '0';
  const rounded = Math.round(Number(val));
  return (Object.is(rounded, -0) ? 0 : rounded).toString();
}

function normalizeDateToYmd(dStr) {
  if (!dStr || typeof dStr !== 'string') return '';
  const clean = dStr.trim().split('T')[0].split(' ')[0];
  const p = clean.split('-');
  if (p.length === 3) {
    if (p[0].length === 4) return clean;
    if (p[2].length === 4) return `${p[2]}-${p[1]}-${p[0]}`;
  }
  return clean;
}

const COUNTRY_TEXT_TO_ISO = [
  [/\b(united\s+arab\s+emirates|u\.?a\.?e\.?|zjednoczone\s+emiraty\s+arabskie|\bzea\b|dubai|dubaj|abu\s+dhabi|sharjah|ajman|ras\s+al\s+khaimah|f\.?z\.?c\.?o?|f\.?z\.?e\.?|free\s+zone)\b/i, 'AE'],
  [/\b(united\s+states|u\.?s\.?a\.?|stany\s+zjednoczone|delaware|california|new\s+york|san\s+francisco|texas)\b/i, 'US'],
  [/\b(united\s+kingdom|great\s+britain|wielka\s+brytania|\buk\b|london|londyn|england)\b/i, 'GB'],
  [/\b(germany|niemcy|deutschland|berlin|munich|münchen|frankfurt)\b/i, 'DE'],
  [/\b(ireland|irlandia|dublin)\b/i, 'IE'],
  [/\b(netherlands|holandia|niderlandy|amsterdam)\b/i, 'NL'],
  [/\b(france|francja|paris|paryż)\b/i, 'FR'],
  [/\b(spain|hiszpania|madrid|barcelona)\b/i, 'ES'],
  [/\b(italy|włochy|wlochy|milano|roma)\b/i, 'IT'],
  [/\b(czech\s+republic|czechia|czechy|prague|praga)\b/i, 'CZ'],
  [/\b(slovakia|słowacja|slowacja|bratislava)\b/i, 'SK'],
  [/\b(austria|vienna|wiedeń)\b/i, 'AT'],
  [/\b(belgium|belgia|brussels|bruksela)\b/i, 'BE'],
  [/\b(sweden|szwecja|stockholm)\b/i, 'SE'],
  [/\b(denmark|dania|copenhagen)\b/i, 'DK'],
  [/\b(finland|finlandia|helsinki)\b/i, 'FI'],
  [/\b(portugal|portugalia|lisbon)\b/i, 'PT'],
  [/\b(greece|grecja|athens)\b/i, 'EL'],
  [/\b(hungary|węgry|wegry|budapest)\b/i, 'HU'],
  [/\b(romania|rumunia|bucharest)\b/i, 'RO'],
  [/\b(bulgaria|bułgaria|sofia)\b/i, 'BG'],
  [/\b(croatia|chorwacja|zagreb)\b/i, 'HR'],
  [/\b(lithuania|litwa|vilnius)\b/i, 'LT'],
  [/\b(latvia|łotwa|lotwa|riga)\b/i, 'LV'],
  [/\b(estonia|tallinn)\b/i, 'EE'],
  [/\b(luxembourg|luksemburg)\b/i, 'LU'],
  [/\b(cyprus|cypr)\b/i, 'CY'],
  [/\b(malta)\b/i, 'MT'],
  [/\b(slovenia|słowenia|slowenia)\b/i, 'SI'],
  [/\b(switzerland|szwajcaria|zurich|zürich|geneva)\b/i, 'CH'],
  [/\b(norway|norwegia|oslo)\b/i, 'NO'],
  [/\b(ukraine|ukraina|kyiv|kiev)\b/i, 'UA'],
  [/\b(canada|kanada|toronto)\b/i, 'CA'],
  [/\b(singapore|singapur)\b/i, 'SG'],
  [/\b(australia|sydney|melbourne)\b/i, 'AU'],
  [/\b(japan|japonia|tokyo)\b/i, 'JP'],
  [/\b(polska|poland)\b/i, 'PL']
];

export function inferCountryCodeFromText(rawText = '') {
  const s = String(rawText || '').trim();
  if (!s) return '';
  for (const [rx, iso] of COUNTRY_TEXT_TO_ISO) {
    if (rx.test(s)) return iso;
  }
  return '';
}

function normalizeJpkCountryCode(rawCode) {
  const c = String(rawCode || '').trim().toUpperCase();
  if (!c || c === 'POLSKA' || c === 'POLAND') return 'PL';
  if (c === 'GR') return 'EL'; // TKodKrajuJPK forbids GR and requires EL
  if (c === 'XI' || c === 'UK') return 'GB';
  if (c === 'UE' || c === 'EU') return ''; // Never invent a country for 'UE'
  if (/^[A-Z]{2}$/.test(c)) return c;
  return inferCountryCodeFromText(c);
}

function parseCounterpartyTin(rawNip, explicitCountry = '') {
  const raw = String(rawNip || '').trim().toUpperCase().replace(/[\s-]/g, '');
  const expCountry = normalizeJpkCountryCode(explicitCountry);
  if (!raw) {
    return { country: expCountry || 'PL', tin: 'BRAK', isForeign: Boolean(expCountry && expCountry !== 'PL') };
  }
  const m = raw.match(/^([A-Z]{2})([A-Z0-9]+)$/);
  if (m) {
    const c = normalizeJpkCountryCode(m[1]) || 'PL';
    return { country: c, tin: m[2] || 'BRAK', isForeign: c !== 'PL' };
  }
  const digits = raw.replace(/\D/g, '');
  if ((!expCountry || expCountry === 'PL') && /^\d{10}$/.test(digits)) {
    return { country: 'PL', tin: digits, isForeign: false };
  }
  const finalCountry = expCountry || 'PL';
  return { country: finalCountry, tin: raw.slice(0, 50) || 'BRAK', isForeign: finalCountry !== 'PL' };
}

export function decodeBirthDateFromPesel(rawPesel) {
  const p = String(rawPesel || '').replace(/\D/g, '');
  if (!/^\d{11}$/.test(p)) return '';
  let yy = Number(p.slice(0, 2));
  let mm = Number(p.slice(2, 4));
  const dd = Number(p.slice(4, 6));
  let century = 1900;
  if (mm > 80 && mm <= 92) { century = 1800; mm -= 80; }
  else if (mm > 0 && mm <= 12) { century = 1900; }
  else if (mm > 20 && mm <= 32) { century = 2000; mm -= 20; }
  else if (mm > 40 && mm <= 52) { century = 2100; mm -= 40; }
  else if (mm > 60 && mm <= 72) { century = 2200; mm -= 60; }
  else return '';
  if (dd < 1 || dd > 31) return '';
  const yyyy = century + yy;
  return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function resolveJpkKsefStatusTag(doc, { isImportService = false } = {}) {
  const rawKsef = String(doc?.ksefNumber || doc?.ksef_ref || doc?.nrKSeF || doc?.ksefId || doc?.ksef_id || '').trim();
  if (isValidKsefReferenceNumber(rawKsef)) {
    return `<NrKSeF>${escapeXml(rawKsef)}</NrKSeF>`;
  }
  if (doc?.ksefOffline || doc?.isOffline || doc?.ksefStatus === 'OFF') {
    return '<OFF>1</OFF>';
  }
  if (isImportService) {
    return '<BFK>1</BFK>';
  }
  const docType = String(doc?.documentType || doc?.typDokumentu || '').toUpperCase();
  if (doc?.isInternal || doc?.receiptOnly || docType === 'RO' || docType === 'WEW' || docType === 'DI') {
    return '<DI>1</DI>';
  }
  return '<BFK>1</BFK>';
}

function computeSalesInvoiceBuckets(inv, settings = {}) {
  const isForeign = Boolean(inv?.currency && inv.currency !== 'PLN');
  const rawRate = Number(inv?.exchangeRate);
  const impliedRate = (inv?.summaryPln?.gross && inv?.summary?.gross && Number(inv.summary.gross) !== 0)
    ? Math.abs(Number(inv.summaryPln.gross) / Number(inv.summary.gross))
    : 0;
  const rateMultiplier = isForeign ? (rawRate > 0 ? rawRate : (impliedRate > 0 ? impliedRate : 0)) : 1;
  const isSellerExempt = settings?.vatStatus === 'exempt' || settings?.vatPayer === false || Boolean(inv?.vatExempt);

  const rowK = {
    K_10: 0, K_11: 0, K_12: 0, K_13: 0,
    K_15: 0, K_16: 0, K_17: 0, K_18: 0,
    K_19: 0, K_20: 0, K_21: 0, K_22: 0,
    K_31: 0, K_32: 0
  };

  const baseItems = Array.isArray(inv?.items) ? inv.items : [];
  const combinedItems = (inv?.isCorrection && Array.isArray(inv?.beforeItems) && inv.beforeItems.length > 0 && !baseItems.some(i => i?.isBeforeState || i?.stanPrzed))
    ? [...inv.beforeItems.map(it => ({ ...it, isBeforeState: true })), ...baseItems]
    : baseItems;

  if (combinedItems.length > 0) {
    combinedItems.forEach((it) => {
      if (!it) return;
      const sign = (it.isBeforeState || it.stanPrzed) ? -1 : 1;
      const rateInfo = normalizeVatRate(it.vatRate ?? (isSellerExempt ? 'zw' : '23%'), {
        vatExempt: Boolean(it.vatExempt || (isSellerExempt && !it.vatRate)),
        reverseCharge: Boolean(it.reverseCharge || inv?.reverseCharge)
      });

      const qty = Number(it.qty ?? 1);
      const unitPrice = Number(it.netPrice ?? it.unitPrice ?? 0);
      const discountPct = Number(it.discount || 0);
      const discountedUnit = discountPct > 0 ? unitPrice * (1 - discountPct / 100) : unitPrice;
      const rawLineNet = it.values?.net !== undefined
        ? Number(it.values.net)
        : (it.net !== undefined ? Number(it.net) : qty * discountedUnit);
      const lineNet = Math.round(rawLineNet * rateMultiplier * 100) / 100;
      const rawLineVat = it.values?.vat !== undefined
        ? Number(it.values.vat)
        : (it.vat !== undefined ? Number(it.vat) : rawLineNet * rateInfo.numericRate);
      const lineVat = rateInfo.jpkVatField
        ? Math.round(rawLineVat * rateMultiplier * 100) / 100
        : 0;

      rowK[rateInfo.jpkNetField] = Math.round(((rowK[rateInfo.jpkNetField] || 0) + sign * lineNet) * 100) / 100;
      if (rateInfo.jpkExtraNetField) {
        rowK[rateInfo.jpkExtraNetField] = Math.round(((rowK[rateInfo.jpkExtraNetField] || 0) + sign * lineNet) * 100) / 100;
      }
      if (rateInfo.jpkVatField) {
        rowK[rateInfo.jpkVatField] = Math.round(((rowK[rateInfo.jpkVatField] || 0) + sign * lineVat) * 100) / 100;
      }
    });
  } else {
    const invNet = inv?.summaryPln?.net !== undefined
      ? Number(inv.summaryPln.net)
      : Number(inv?.summary?.net ?? inv?.netAmount ?? 0) * rateMultiplier;
    const invVat = inv?.summaryPln?.vat !== undefined
      ? Number(inv.summaryPln.vat)
      : Number(inv?.summary?.vat ?? inv?.vatAmount ?? 0) * rateMultiplier;
    const rateInfo = normalizeVatRate(inv?.vatRate ?? (isSellerExempt ? 'zw' : '23%'), {
      vatExempt: isSellerExempt,
      reverseCharge: Boolean(inv?.reverseCharge)
    });
    rowK[rateInfo.jpkNetField] = Math.round(invNet * 100) / 100;
    if (rateInfo.jpkExtraNetField) rowK[rateInfo.jpkExtraNetField] = Math.round(invNet * 100) / 100;
    if (rateInfo.jpkVatField) rowK[rateInfo.jpkVatField] = Math.round(invVat * 100) / 100;
  }

  return rowK;
}

function resolveExpenseReceiptDate(exp, docDate) {
  // P2-16: For KSeF-received purchase invoices, prioritize KSeF assignment date (Art. 86 ust. 10b pkt 1 VAT)
  const isKsefDoc = Boolean(exp?.ksef_ref || exp?.ksefNumber || exp?.source === 'ksef');
  const refMatch = String(exp?.ksef_ref || exp?.ksefNumber || '').match(/^\d{10}-(\d{4})(\d{2})(\d{2})-/);
  const ksefRefDate = refMatch ? `${refMatch[1]}-${refMatch[2]}-${refMatch[3]}` : '';
  const ksefAssignedDate = normalizeDateToYmd(exp?.ksefAcquisitionDate || ksefRefDate || exp?.ksefDate || '');
  const manualReceiptDate = normalizeDateToYmd(exp?.date_received || exp?.receiptDate || '');
  const rawReceipt = isKsefDoc
    ? (ksefAssignedDate || manualReceiptDate || docDate)
    : (manualReceiptDate || ksefAssignedDate || docDate);
  if (!rawReceipt) return docDate;
  return rawReceipt < docDate ? docDate : rawReceipt;
}

function computePurchaseBucket(exp, settings = {}) {
  const sellerObj = typeof exp?.seller === 'object' && exp?.seller !== null ? exp.seller : null;
  const rawTaxId = exp?.sellerNip || sellerObj?.nip || exp?.seller_nip || exp?.nip || '';
  const sellerAddrText = [
    exp?.sellerAddress,
    sellerObj?.address,
    exp?.sellerName,
    sellerObj?.name,
    typeof exp?.seller === 'string' ? exp.seller : ''
  ].filter(Boolean).join(' ');
  const explicitSellerCountry = exp?.sellerCountry || sellerObj?.country || sellerObj?.countryCode || inferCountryCodeFromText(sellerAddrText) || '';
  const tinInfo = parseCounterpartyTin(rawTaxId, explicitSellerCountry);

  const isForeignCurrency = Boolean(exp?.currency && String(exp.currency).toUpperCase() !== 'PLN');
  if (isForeignCurrency && exp?.fxMissing) {
    return { skipFxMissing: true, tinInfo };
  }

  const rawNet = Number(
    exp?.netAmount !== undefined ? exp.netAmount
      : (exp?.net_pln !== undefined ? exp.net_pln
        : (exp?.summaryPln?.net !== undefined ? exp.summaryPln.net
          : (exp?.summary?.net !== undefined ? exp.summary.net : (exp?.net_val || 0))))
  ) || 0;
  const rawVat = Number(
    exp?.vatAmount !== undefined ? exp.vatAmount
      : (exp?.vat_pln !== undefined ? exp.vat_pln
        : (exp?.summaryPln?.vat !== undefined ? exp.summaryPln.vat
          : (exp?.summary?.vat !== undefined ? exp.summary.vat : (exp?.vat_val || 0))))
  ) || 0;
  const gross = Number(
    exp?.grossAmount !== undefined ? exp.grossAmount
      : (exp?.gross_pln !== undefined ? exp.gross_pln
        : (exp?.summaryPln?.gross !== undefined ? exp.summaryPln.gross
          : (exp?.summary?.gross !== undefined ? exp.summary.gross : (exp?.gross_val || (rawNet + rawVat)))))
  ) || (rawNet + rawVat);

  // Never infer foreign supplier solely from currency !== 'PLN' (Polish vendors legally bill in EUR/USD: P1-08)
  const isForeignSupplier = tinInfo.isForeign || Boolean(exp?.isForeignSupplier && explicitSellerCountry);
  const isReverseChargeImport = Boolean(exp?.reverseCharge || (isForeignSupplier && rawVat === 0 && rawNet !== 0));
  const outputImportVat = isReverseChargeImport ? Math.round(rawNet * 0.23 * 100) / 100 : 0;
  const isEuImport = isReverseChargeImport && EU_COUNTRIES.has(tinInfo.country);

  const isTaxpayerVatExempt = settings?.vatStatus === 'exempt' || settings?.vatPayer === false;
  let candidateInputVat = isReverseChargeImport ? outputImportVat : rawVat;

  const carRulesEnabled = settings?.hasCompanyCar !== false && settings?.carUsageDefault !== 'none';
  const isCar = carRulesEnabled && (
    exp?.category === 'Car' ||
    exp?.expense_category === 'Car' ||
    Boolean(exp?.vehicleDeduction) ||
    /\bpaliwo\b/i.test(String(exp?.description || ''))
  );
  const defaultCarMode = settings?.carUsageDefault === 'business_100' ? 'business_100' : 'company_mixed';
  const vehicleDeduction = exp?.carUsageMode === 'business_100'
    ? 'business_100'
    : (exp?.vehicleDeduction || (isCar ? defaultCarMode : null));

  let deductibleVat = isTaxpayerVatExempt ? 0 : candidateInputVat;
  if (!isTaxpayerVatExempt && (vehicleDeduction === 'company_mixed' || vehicleDeduction === 'private_mixed')) {
    deductibleVat = Math.round(candidateInputVat * 0.5 * 100) / 100;
  }

  const isFixedAsset = Boolean(exp?.isFixedAsset || exp?.assetType === 'fixed');
  return {
    skipFxMissing: false,
    tinInfo,
    rawNet: Math.round(rawNet * 100) / 100,
    rawVat: Math.round(rawVat * 100) / 100,
    gross: Math.round(gross * 100) / 100,
    isReverseChargeImport,
    isEuImport,
    outputImportVat,
    deductibleVat: Math.round(deductibleVat * 100) / 100,
    isFixedAsset
  };
}

export function generateJpkV7mXml({
  monthStr = '2026-08',
  invoices = [],
  expenses = [],
  settings = {},
  vatCarryoverPrev = null,
  taxOfficeCode = '',
  filingPeriod = null,
  celZlozenia = 1,
  strict = true
}) {
  // P_39 must equal the previous declaration's P_62; derive it from the ledger when the caller doesn't supply it
  if (vatCarryoverPrev === null || vatCarryoverPrev === undefined) {
    vatCarryoverPrev = computeVatCarryoverPrev({ monthStr, invoices, expenses, settings, filingPeriod });
  }
  try {
    const [yearStr, monthNumStr] = (monthStr || '2026-08').split('-');
    const parsedYear = parseInt(yearStr, 10) || 2026;
    const year = parsedYear;
    const month = Math.min(12, Math.max(1, parseInt(monthNumStr, 10) || 8));

    const isQuarterly = (filingPeriod || settings?.vatFilingPeriod) === 'quarterly';
    const monthInQuarter = ((month - 1) % 3) + 1;
    const quarterNumber = Math.ceil(month / 3);
    const isQuarterEndMonth = monthInQuarter === 3;

    const cleanNip = String(settings?.nip || '').replace(/\D/g, '');
    const companyName = String(settings?.companyName || [settings?.firstName, settings?.lastName].filter(Boolean).join(' ') || '').trim();
    const rawEmail = String(
      settings?.email || settings?.companyEmail || settings?.smtpFrom || settings?.smtpUser || ''
    ).trim();
    const resolvedTaxOffice = String(settings?.taxOfficeCode || taxOfficeCode || '').trim();

    const firstName = String(settings?.firstName || '').trim().slice(0, 30);
    const lastName = String(settings?.lastName || '').trim().slice(0, 81);
    const resolvedPesel = String(settings?.pesel || settings?.ksefSignerPesel || '').replace(/\D/g, '');
    const birthDate = normalizeDateToYmd(settings?.birthDate || decodeBirthDateFromPesel(resolvedPesel));
    const isCompanyEntity = settings?.entityType === 'company' || /\b(sp\.\s*z\s*o\.o\.|spółka\s+z\s+ograniczoną|s\.a\.|sp\.\s*k\.|spółka\s+komandytowa|sp\.\s*j\.|p\.s\.a\.|fundacja|stowarzyszenie)(?=\s|$|[,;])/i.test(companyName);

    const preflightWarnings = [];
    if (!/^[1-9]((\d[1-9])|([1-9]\d))\d{7}$/.test(cleanNip)) preflightWarnings.push('MISSING_OR_INVALID_NIP');
    if (!/^\d{4}$/.test(resolvedTaxOffice)) preflightWarnings.push('MISSING_TAX_OFFICE_CODE');
    if (!/^.+@.+$/.test(rawEmail)) preflightWarnings.push('MISSING_EMAIL');
    // Polish JDG (sole proprietor) MUST file as <OsobaFizyczna> with First Name, Last Name, and Birth Date (or PESEL)
    if (!isCompanyEntity) {
      if (!firstName) preflightWarnings.push('MISSING_FIRST_NAME');
      if (!lastName) preflightWarnings.push('MISSING_LAST_NAME');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) preflightWarnings.push('MISSING_BIRTH_DATE_OR_PESEL');
    }

    if (strict && preflightWarnings.length > 0) {
      throw new Error(`Brak wymaganych danych podatnika do wysyłki JPK_VAT: ${preflightWarnings.join(', ')}`);
    }

    const identityBlocked = preflightWarnings.length > 0;
    const effectiveNip = cleanNip;
    const effectiveEmail = rawEmail;
    const effectiveTaxOffice = resolvedTaxOffice;
    const useOsobaFizyczna = !isCompanyEntity && Boolean(firstName && lastName && /^\d{4}-\d{2}-\d{2}$/.test(birthDate));

    const podmiot1InnerXml = useOsobaFizyczna
      ? `    <OsobaFizyczna>
      <etd:NIP>${escapeXml(effectiveNip)}</etd:NIP>
      <etd:ImiePierwsze>${escapeXml(firstName)}</etd:ImiePierwsze>
      <etd:Nazwisko>${escapeXml(lastName)}</etd:Nazwisko>
      <etd:DataUrodzenia>${escapeXml(birthDate)}</etd:DataUrodzenia>
      <Email>${escapeXml(effectiveEmail)}</Email>
    </OsobaFizyczna>`
      : `    <OsobaNiefizyczna>
      <NIP>${escapeXml(effectiveNip)}</NIP>
      <PelnaNazwa>${escapeXml((companyName || 'Podatnik JDG').slice(0, 240))}</PelnaNazwa>
      <Email>${escapeXml(effectiveEmail)}</Email>
    </OsobaNiefizyczna>`;

    const safeInvoices = (Array.isArray(invoices) ? invoices : []).filter(
      (inv) => inv && !inv.isDraft && !inv.isAutoDraft && inv.invoiceNumber !== 'DRAFT-TEMP'
    );
    const safeExpenses = (Array.isArray(expenses) ? expenses : []).filter(Boolean);

    const filterInvoicesForMonth = (mStr) => safeInvoices.filter((inv) => {
      const d = normalizeDateToYmd(getSalesVatPeriodDate(inv));
      return d.startsWith(mStr);
    });

    // Reverse-charge imports (import usług / art. 28b): input VAT goes in the same period as the output VAT
    // (art. 86 ust. 10 + 10b pkt 3 VAT); receipt date doesn't matter. Other purchases: not before receipt (P2-16).
    const resolveDeductionDate = (exp, docDate) => (computePurchaseBucket(exp, settings)?.isReverseChargeImport
      ? normalizeDateToYmd(exp.saleDate || exp.date_delivery || docDate)
      : resolveExpenseReceiptDate(exp, docDate));

    // Art. 86 ust. 10 & 10b pkt 1 VAT: deduct input VAT no earlier than invoice receipt (DataWplywu) (P2-16)
    const filterExpensesForMonth = (mStr, { forImportOutput = false } = {}) => safeExpenses.filter((exp) => {
      const docDate = normalizeDateToYmd(exp.date_issued || exp.issueDate || '');
      if (!docDate) return false;
      if (forImportOutput) {
        const taxPoint = normalizeDateToYmd(exp.saleDate || exp.date_delivery || docDate);
        return taxPoint.startsWith(mStr);
      }
      const deductionDate = resolveDeductionDate(exp, docDate);
      return deductionDate.startsWith(mStr);
    });

    const monthInvoices = filterInvoicesForMonth(monthStr);
    const monthImportExpenses = filterExpensesForMonth(monthStr, { forImportOutput: true });
    const monthPurchaseExpenses = filterExpensesForMonth(monthStr, { forImportOutput: false });

    const sumLedger = {
      K_10: 0, K_11: 0, K_12: 0, K_13: 0,
      K_15: 0, K_16: 0, K_17: 0, K_18: 0,
      K_19: 0, K_20: 0, K_21: 0, K_22: 0,
      K_27: 0, K_28: 0, K_29: 0, K_30: 0,
      K_31: 0, K_32: 0,
      K_40: 0, K_41: 0, K_42: 0, K_43: 0
    };
    let podatekNaleznyCtrl = 0;

    const detailedSalesItems = [];
    const salesRows = [];

    monthInvoices.forEach((inv, idx) => {
      if (inv?.currency && inv.currency !== 'PLN' && !(Number(inv?.exchangeRate) > 0) && !(inv?.summaryPln?.gross)) {
        preflightWarnings.push(`FX_MISSING:${inv.invoiceNumber || idx}`);
        if (strict) throw new Error(`Brak kursu NBP (T-1) dla faktury sprzedaży ${inv.invoiceNumber}`);
        return;
      }

      const buyerObj = typeof inv?.buyer === 'object' && inv.buyer !== null ? inv.buyer : null;
      const buyerName = String(buyerObj?.name || inv?.buyer || inv?.buyerName || 'Kontrahent').trim().slice(0, 512);
      const tinInfo = parseCounterpartyTin(buyerObj?.nip || buyerObj?.vatId || inv?.buyerNip || '', buyerObj?.country || buyerObj?.countryCode || '');
      const invNumber = String(inv?.invoiceNumber || `FV/${monthStr}/${idx + 1}`).trim().slice(0, 256);
      const issueDate = normalizeDateToYmd(inv?.issueDate || `${monthStr}-01`);
      const saleDate = normalizeDateToYmd(inv?.saleDate || issueDate);

      const rowK = computeSalesInvoiceBuckets(inv, settings);
      const rawDocType = String(inv?.documentType || inv?.typDokumentu || '').trim().toUpperCase();
      const validTypDokumentu = ['RO', 'WEW', 'FP'].includes(rawDocType) ? rawDocType : '';
      const isFpReceiptInvoice = validTypDokumentu === 'FP';

      if (!isFpReceiptInvoice) {
        Object.keys(rowK).forEach((k) => {
          sumLedger[k] = Math.round(((sumLedger[k] || 0) + rowK[k]) * 100) / 100;
        });
        podatekNaleznyCtrl = Math.round((podatekNaleznyCtrl + rowK.K_16 + rowK.K_18 + rowK.K_20 + rowK.K_32) * 100) / 100;
      }

      const activeGtus = new Set();
      const activeProcedures = new Set();
      (Array.isArray(inv?.items) ? inv.items : []).forEach((it) => {
        if (it?.gtu && VALID_GTU_CODES.includes(String(it.gtu))) activeGtus.add(String(it.gtu));
        if (it?.procedure && VALID_SALES_PROCEDURES.includes(String(it.procedure))) activeProcedures.add(String(it.procedure));
      });
      if (inv?.gtu && VALID_GTU_CODES.includes(String(inv.gtu))) activeGtus.add(String(inv.gtu));
      if (inv?.procedure && VALID_SALES_PROCEDURES.includes(String(inv.procedure))) activeProcedures.add(String(inv.procedure));

      const gtuXml = VALID_GTU_CODES.filter((g) => activeGtus.has(g)).map((g) => `<${g}>1</${g}>`).join('');
      const procXml = VALID_SALES_PROCEDURES.filter((p) => activeProcedures.has(p)).map((p) => `<${p}>1</${p}>`).join('');
      const ksefStatusTag = resolveJpkKsefStatusTag(inv);

      const emitPair = (kNet, kVat) => (rowK[kNet] !== 0 || rowK[kVat] !== 0)
        ? `<${kNet}>${formatAmount(rowK[kNet])}</${kNet}><${kVat}>${formatAmount(rowK[kVat])}</${kVat}>`
        : '';
      const emitSingle = (kNet) => rowK[kNet] !== 0 ? `<${kNet}>${formatAmount(rowK[kNet])}</${kNet}>` : '';

      let kFieldsXml =
        emitSingle('K_10') +
        emitSingle('K_11') +
        emitSingle('K_12') +
        emitSingle('K_13') +
        emitPair('K_15', 'K_16') +
        emitPair('K_17', 'K_18') +
        emitPair('K_19', 'K_20') +
        emitSingle('K_21') +
        emitSingle('K_22') +
        emitPair('K_31', 'K_32');

      const invTotalNet = Math.round((rowK.K_10 + rowK.K_11 + rowK.K_13 + rowK.K_15 + rowK.K_17 + rowK.K_19 + rowK.K_21 + rowK.K_22 + rowK.K_31) * 100) / 100;
      const invTotalVat = Math.round((rowK.K_16 + rowK.K_18 + rowK.K_20 + rowK.K_32) * 100) / 100;

      detailedSalesItems.push({
        num: invNumber,
        party: buyerName,
        net: invTotalNet,
        vat: invTotalVat,
        gross: Math.round((invTotalNet + invTotalVat) * 100) / 100,
        date: saleDate || issueDate
      });

      const lp = salesRows.length + 1;
      const salesRowParts = [
        `<LpSprzedazy>${lp}</LpSprzedazy>`,
        `<KodKrajuNadaniaTIN>${escapeXml(tinInfo.country)}</KodKrajuNadaniaTIN>`,
        `<NrKontrahenta>${escapeXml(tinInfo.tin)}</NrKontrahenta>`,
        `<NazwaKontrahenta>${escapeXml(buyerName)}</NazwaKontrahenta>`,
        `<DowodSprzedazy>${escapeXml(invNumber)}</DowodSprzedazy>`,
        `<DataWystawienia>${escapeXml(issueDate)}</DataWystawienia>`,
        saleDate && saleDate !== issueDate ? `<DataSprzedazy>${escapeXml(saleDate)}</DataSprzedazy>` : '',
        ksefStatusTag,
        validTypDokumentu ? `<TypDokumentu>${validTypDokumentu}</TypDokumentu>` : '',
        gtuXml,
        procXml,
        kFieldsXml,
        inv?.isVatMargin ? `<SprzedazVAT_Marza>${formatAmount(inv?.summaryPln?.gross ?? inv?.summary?.gross ?? 0)}</SprzedazVAT_Marza>` : ''
      ].filter(Boolean);
      salesRows.push(`    <SprzedazWiersz>\n      ${salesRowParts.join('\n      ')}\n    </SprzedazWiersz>`);
    });

    // Import of services output VAT rows (Art. 28b EU -> K_29/K_30 ONLY; non-EU -> K_27/K_28 ONLY: P1-08)
    const importServicesSalesRows = [];
    monthImportExpenses.forEach((exp, idx) => {
      const b = computePurchaseBucket(exp, settings);
      if (b.skipFxMissing || !b.isReverseChargeImport) return;
      const sellerName = String(
        exp?.sellerName || (typeof exp?.seller === 'object' ? exp.seller?.name : exp?.seller) || exp?.vendor || exp?.description || 'Dostawca'
      ).trim().slice(0, 512);
      const docNumber = String(exp?.invoiceNumber || exp?.invoice_num || exp?.docNumber || `FZ/${monthStr}/${idx + 1}`).trim().slice(0, 256);
      const docDate = normalizeDateToYmd(exp?.date_issued || exp?.issueDate || `${monthStr}-01`);
      const saleDate = normalizeDateToYmd(exp?.saleDate || exp?.date_delivery || docDate);

      if (b.isEuImport) {
        sumLedger.K_29 = Math.round((sumLedger.K_29 + b.rawNet) * 100) / 100;
        sumLedger.K_30 = Math.round((sumLedger.K_30 + b.outputImportVat) * 100) / 100;
      } else {
        sumLedger.K_27 = Math.round((sumLedger.K_27 + b.rawNet) * 100) / 100;
        sumLedger.K_28 = Math.round((sumLedger.K_28 + b.outputImportVat) * 100) / 100;
      }
      podatekNaleznyCtrl = Math.round((podatekNaleznyCtrl + b.outputImportVat) * 100) / 100;

      detailedSalesItems.push({
        num: docNumber,
        party: sellerName,
        net: b.rawNet,
        vat: b.outputImportVat,
        gross: Math.round((b.rawNet + b.outputImportVat) * 100) / 100,
        date: saleDate || docDate,
        reverseChargeImport: true
      });

      const lp = salesRows.length + importServicesSalesRows.length + 1;
      const kImportParts = b.isEuImport
        ? [`<K_29>${formatAmount(b.rawNet)}</K_29>`, `<K_30>${formatAmount(b.outputImportVat)}</K_30>`]
        : [`<K_27>${formatAmount(b.rawNet)}</K_27>`, `<K_28>${formatAmount(b.outputImportVat)}</K_28>`];

      const importRowParts = [
        `<LpSprzedazy>${lp}</LpSprzedazy>`,
        `<KodKrajuNadaniaTIN>${escapeXml(b.tinInfo.country)}</KodKrajuNadaniaTIN>`,
        `<NrKontrahenta>${escapeXml(b.tinInfo.tin)}</NrKontrahenta>`,
        `<NazwaKontrahenta>${escapeXml(sellerName)}</NazwaKontrahenta>`,
        `<DowodSprzedazy>${escapeXml(docNumber)}</DowodSprzedazy>`,
        `<DataWystawienia>${escapeXml(docDate)}</DataWystawienia>`,
        saleDate && saleDate !== docDate ? `<DataSprzedazy>${escapeXml(saleDate)}</DataSprzedazy>` : '',
        resolveJpkKsefStatusTag(exp, { isImportService: true }),
        ...kImportParts
      ].filter(Boolean);
      importServicesSalesRows.push(`    <SprzedazWiersz>\n      ${importRowParts.join('\n      ')}\n    </SprzedazWiersz>`);
    });

    // Purchase rows (ZakupWiersz)
    const detailedPurchaseItems = [];
    const purchaseRows = [];
    monthPurchaseExpenses.forEach((exp, idx) => {
      const b = computePurchaseBucket(exp, settings);
      if (b.skipFxMissing) {
        preflightWarnings.push(`FX_MISSING_EXP:${exp?.invoiceNumber || exp?.invoice_num || idx}`);
        if (strict) throw new Error(`Brak kursu NBP (T-1) dla faktury kosztowej ${exp?.invoiceNumber || exp?.invoice_num}`);
        return;
      }
      if (b.deductibleVat === 0 && (settings?.vatStatus === 'exempt' || settings?.vatPayer === false)) {
        return;
      }

      const sellerName = String(
        exp?.sellerName || (typeof exp?.seller === 'object' ? exp.seller?.name : exp?.seller) || exp?.vendor || exp?.description || 'Dostawca'
      ).trim().slice(0, 512);
      const docNumber = String(exp?.invoiceNumber || exp?.invoice_num || exp?.docNumber || `FZ/${monthStr}/${idx + 1}`).trim().slice(0, 256);
      const docDate = normalizeDateToYmd(exp?.date_issued || exp?.issueDate || `${monthStr}-01`);
      const receiptDate = resolveDeductionDate(exp, docDate);
      const rawPurchaseDocType = String(exp?.purchaseDocumentType || exp?.dokumentZakupu || '').trim().toUpperCase();
      const validDokZakupu = ['MK', 'VAT_RR', 'WEW'].includes(rawPurchaseDocType) ? rawPurchaseDocType : '';

      if (b.isFixedAsset) {
        sumLedger.K_40 = Math.round((sumLedger.K_40 + b.rawNet) * 100) / 100;
        sumLedger.K_41 = Math.round((sumLedger.K_41 + b.deductibleVat) * 100) / 100;
      } else {
        sumLedger.K_42 = Math.round((sumLedger.K_42 + b.rawNet) * 100) / 100;
        sumLedger.K_43 = Math.round((sumLedger.K_43 + b.deductibleVat) * 100) / 100;
      }

      detailedPurchaseItems.push({
        num: docNumber,
        party: sellerName,
        net: b.rawNet,
        vat: b.deductibleVat,
        gross: b.gross,
        date: receiptDate,
        reverseCharge: b.isReverseChargeImport
      });

      const lp = purchaseRows.length + 1;
      const kPurchaseParts = b.isFixedAsset
        ? ((b.rawNet !== 0 || b.deductibleVat !== 0) ? [`<K_40>${formatAmount(b.rawNet)}</K_40>`, `<K_41>${formatAmount(b.deductibleVat)}</K_41>`] : [])
        : ((b.rawNet !== 0 || b.deductibleVat !== 0) ? [`<K_42>${formatAmount(b.rawNet)}</K_42>`, `<K_43>${formatAmount(b.deductibleVat)}</K_43>`] : []);

      const purchaseRowParts = [
        `<LpZakupu>${lp}</LpZakupu>`,
        `<KodKrajuNadaniaTIN>${escapeXml(b.tinInfo.country)}</KodKrajuNadaniaTIN>`,
        `<NrDostawcy>${escapeXml(b.tinInfo.tin)}</NrDostawcy>`,
        `<NazwaDostawcy>${escapeXml(sellerName)}</NazwaDostawcy>`,
        `<DowodZakupu>${escapeXml(docNumber)}</DowodZakupu>`,
        `<DataZakupu>${escapeXml(docDate)}</DataZakupu>`,
        receiptDate && receiptDate !== docDate ? `<DataWplywu>${escapeXml(receiptDate)}</DataWplywu>` : '',
        resolveJpkKsefStatusTag(exp, { isImportService: b.isReverseChargeImport }),
        validDokZakupu ? `<DokumentZakupu>${validDokZakupu}</DokumentZakupu>` : '',
        ...kPurchaseParts
      ].filter(Boolean);
      purchaseRows.push(`    <ZakupWiersz>\n      ${purchaseRowParts.join('\n      ')}\n    </ZakupWiersz>`);
    });

    const allSalesRows = [...salesRows, ...importServicesSalesRows];
    const totalVatNaliczonyCtrl = Math.round((sumLedger.K_41 + sumLedger.K_43) * 100) / 100;

    // Declaration totals (for V7M every month; for V7K cumulative across months 1..3 of the quarter)
    const declSums = { ...sumLedger };
    if (isQuarterly && isQuarterEndMonth) {
      const qStart = (quarterNumber - 1) * 3 + 1;
      const priorMonths = [
        `${year}-${String(qStart).padStart(2, '0')}`,
        `${year}-${String(qStart + 1).padStart(2, '0')}`
      ];
      priorMonths.forEach((mStr) => {
        filterInvoicesForMonth(mStr).forEach((inv) => {
          const rawDocType = String(inv?.documentType || inv?.typDokumentu || '').trim().toUpperCase();
          if (rawDocType === 'FP') return;
          const rk = computeSalesInvoiceBuckets(inv, settings);
          Object.keys(rk).forEach((k) => {
            declSums[k] = Math.round(((declSums[k] || 0) + rk[k]) * 100) / 100;
          });
        });
        filterExpensesForMonth(mStr, { forImportOutput: true }).forEach((exp) => {
          const b = computePurchaseBucket(exp, settings);
          if (b.skipFxMissing || !b.isReverseChargeImport) return;
          if (b.isEuImport) {
            declSums.K_29 = Math.round((declSums.K_29 + b.rawNet) * 100) / 100;
            declSums.K_30 = Math.round((declSums.K_30 + b.outputImportVat) * 100) / 100;
          } else {
            declSums.K_27 = Math.round((declSums.K_27 + b.rawNet) * 100) / 100;
            declSums.K_28 = Math.round((declSums.K_28 + b.outputImportVat) * 100) / 100;
          }
        });
        filterExpensesForMonth(mStr, { forImportOutput: false }).forEach((exp) => {
          const b = computePurchaseBucket(exp, settings);
          if (b.skipFxMissing) return;
          if (b.deductibleVat === 0 && (settings?.vatStatus === 'exempt' || settings?.vatPayer === false)) return;
          if (b.isFixedAsset) {
            declSums.K_40 = Math.round((declSums.K_40 + b.rawNet) * 100) / 100;
            declSums.K_41 = Math.round((declSums.K_41 + b.deductibleVat) * 100) / 100;
          } else {
            declSums.K_42 = Math.round((declSums.K_42 + b.rawNet) * 100) / 100;
            declSums.K_43 = Math.round((declSums.K_43 + b.deductibleVat) * 100) / 100;
          }
        });
      });
    }

    // Integer rounding per Polish Ordynacja podatkowa Art. 63 § 1 — sum rounded P_* integers so P_37/P_38/P_48/P_51/P_53 never mismatch! (P1-07)
    const p10 = Math.round(declSums.K_10);
    const p11 = Math.round(declSums.K_11);
    const p12 = Math.round(declSums.K_12);
    const p13 = Math.round(declSums.K_13);
    const p15 = Math.round(declSums.K_15);
    const p16 = Math.round(declSums.K_16);
    const p17 = Math.round(declSums.K_17);
    const p18 = Math.round(declSums.K_18);
    const p19 = Math.round(declSums.K_19);
    const p20 = Math.round(declSums.K_20);
    const p21 = Math.round(declSums.K_21);
    const p22 = Math.round(declSums.K_22);
    const p27 = Math.round(declSums.K_27);
    const p28 = Math.round(declSums.K_28);
    const p29 = Math.round(declSums.K_29);
    const p30 = Math.round(declSums.K_30);
    const p31 = Math.round(declSums.K_31);
    const p32 = Math.round(declSums.K_32);

    const p37 = p10 + p11 + p13 + p15 + p17 + p19 + p21 + p22 + p27 + p29 + p31;
    const p38 = p16 + p18 + p20 + p28 + p30 + p32;
    const p39 = Math.max(0, Math.round(Number(vatCarryoverPrev) || 0));
    const p40 = Math.round(declSums.K_40);
    const p41 = Math.round(declSums.K_41);
    const p42 = Math.round(declSums.K_42);
    const p43 = Math.round(declSums.K_43);
    const p48 = p39 + p41 + p43;

    const shouldIncludeDeklaracja = !isQuarterly || isQuarterEndMonth;
    let p51VatToPay = 0;
    let p53VatCarryoverNext = 0;
    let p62CarryoverNext = 0;

    if (shouldIncludeDeklaracja) {
      const diff = p38 - p48;
      if (diff > 0) {
        p51VatToPay = diff;
      } else if (diff < 0) {
        p53VatCarryoverNext = Math.abs(diff);
        p62CarryoverNext = p53VatCarryoverNext;
      }
    }

    const rawIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const nowIso = rawIso < '2026-02-01T00:00:00Z' ? '2026-02-01T00:00:00Z' : rawIso;
    const formCode = isQuarterly ? 'JPK_V7K (3)' : 'JPK_V7M (3)';
    const jpkNamespace = isQuarterly
      ? 'http://crd.gov.pl/wzor/2025/12/19/14089/'
      : 'http://crd.gov.pl/wzor/2025/12/19/14090/';
    const celVal = Number(celZlozenia) === 2 ? '2' : '1';

    const emitDeclPair = (nTag, nVal, vTag, vVal) =>
      (nVal !== 0 || vVal !== 0) ? `      <${nTag}>${formatInt(nVal)}</${nTag}>\n      <${vTag}>${formatInt(vVal)}</${vTag}>\n` : '';
    const emitDeclSingle = (tag, val) =>
      val !== 0 ? `      <${tag}>${formatInt(val)}</${tag}>\n` : '';

    const pozycjeXml =
      emitDeclSingle('P_10', p10) +
      (p11 !== 0 || p12 !== 0
        ? `      <P_11>${formatInt(p11)}</P_11>\n${p12 !== 0 ? `      <P_12>${formatInt(p12)}</P_12>\n` : ''}`
        : '') +
      emitDeclSingle('P_13', p13) +
      emitDeclPair('P_15', p15, 'P_16', p16) +
      emitDeclPair('P_17', p17, 'P_18', p18) +
      emitDeclPair('P_19', p19, 'P_20', p20) +
      emitDeclSingle('P_21', p21) +
      emitDeclSingle('P_22', p22) +
      emitDeclPair('P_27', p27, 'P_28', p28) +
      emitDeclPair('P_29', p29, 'P_30', p30) +
      emitDeclPair('P_31', p31, 'P_32', p32) +
      `      <P_37>${formatInt(p37)}</P_37>\n` +
      `      <P_38>${formatInt(p38)}</P_38>\n` +
      (p39 > 0 ? `      <P_39>${formatInt(p39)}</P_39>\n` : '') +
      emitDeclPair('P_40', p40, 'P_41', p41) +
      emitDeclPair('P_42', p42, 'P_43', p43) +
      `      <P_48>${formatInt(p48)}</P_48>\n` +
      `      <P_51>${formatInt(p51VatToPay)}</P_51>\n` +
      (p53VatCarryoverNext > 0 ? `      <P_53>${formatInt(p53VatCarryoverNext)}</P_53>\n` : '') +
      (p62CarryoverNext > 0 ? `      <P_62>${formatInt(p62CarryoverNext)}</P_62>\n` : '');

    const deklaracjaNaglowekXml = isQuarterly
      ? `      <KodFormularzaDekl kodSystemowy="VAT-7K (17)" kodPodatku="VAT" rodzajZobowiazania="Z" wersjaSchemy="1-0E">VAT-7K</KodFormularzaDekl>\n      <WariantFormularzaDekl>17</WariantFormularzaDekl>\n      <Kwartal>${quarterNumber}</Kwartal>`
      : `      <KodFormularzaDekl kodSystemowy="VAT-7 (23)" kodPodatku="VAT" rodzajZobowiazania="Z" wersjaSchemy="1-0E">VAT-7</KodFormularzaDekl>\n      <WariantFormularzaDekl>23</WariantFormularzaDekl>`;

    const deklaracjaXml = shouldIncludeDeklaracja
      ? `  <Deklaracja>\n    <Naglowek>\n${deklaracjaNaglowekXml}\n    </Naglowek>\n    <PozycjeSzczegolowe>\n${pozycjeXml}    </PozycjeSzczegolowe>\n    <Pouczenia>1</Pouczenia>\n  </Deklaracja>\n`
      : '';

    const salesRowsBlock = allSalesRows.length > 0 ? `${allSalesRows.join('\n')}\n` : '';
    const purchaseRowsBlock = purchaseRows.length > 0 ? `${purchaseRows.join('\n')}\n` : '';

    // Official MF XSD element order: Naglowek -> Podmiot1 -> Deklaracja -> Ewidencja
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<JPK xmlns="${jpkNamespace}" xmlns:etd="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/09/13/eD/DefinicjeTypy/">
  <Naglowek>
    <KodFormularza kodSystemowy="${formCode}" wersjaSchemy="1-0E">JPK_VAT</KodFormularza>
    <WariantFormularza>3</WariantFormularza>
    <DataWytworzeniaJPK>${nowIso}</DataWytworzeniaJPK>
    <NazwaSystemu>The Accountant</NazwaSystemu>
    <CelZlozenia poz="P_7">${celVal}</CelZlozenia>
    <KodUrzedu>${escapeXml(effectiveTaxOffice)}</KodUrzedu>
    <Rok>${year}</Rok>
    <Miesiac>${month}</Miesiac>
  </Naglowek>
  <Podmiot1 rola="Podatnik">
${podmiot1InnerXml}
  </Podmiot1>
${deklaracjaXml}  <Ewidencja>
${salesRowsBlock}    <SprzedazCtrl>
      <LiczbaWierszySprzedazy>${allSalesRows.length}</LiczbaWierszySprzedazy>
      <PodatekNalezny>${formatAmount(podatekNaleznyCtrl)}</PodatekNalezny>
    </SprzedazCtrl>
${purchaseRowsBlock}    <ZakupCtrl>
      <LiczbaWierszyZakupow>${purchaseRows.length}</LiczbaWierszyZakupow>
      <PodatekNaliczony>${formatAmount(totalVatNaliczonyCtrl)}</PodatekNaliczony>
    </ZakupCtrl>
  </Ewidencja>
</JPK>`;

    const filePrefix = isQuarterly ? 'JPK_V7K' : 'JPK_V7M';
    const netSalesTotal = Math.round((
      sumLedger.K_10 + sumLedger.K_11 + sumLedger.K_13 + sumLedger.K_15 +
      sumLedger.K_17 + sumLedger.K_19 + sumLedger.K_21 + sumLedger.K_22 + sumLedger.K_31
    ) * 100) / 100;

    // Art. 113 / zwolniony podatnik: no JPK_V7 obligation. Imports of services / WNT go on VAT-9M (art. 99 ust. 8a) instead.
    const isVatExemptTaxpayer = settings?.vatStatus === 'exempt' || settings?.vatPayer === false;
    if (isVatExemptTaxpayer) {
      preflightWarnings.push('VAT_EXEMPT_NO_JPK_V7');
      if ((sumLedger.K_27 || 0) !== 0 || (sumLedger.K_29 || 0) !== 0) preflightWarnings.push('VAT_9M_REQUIRED_FOR_IMPORT_OF_SERVICES');
    }
    return {
      xml: (identityBlocked || isVatExemptTaxpayer) ? '' : xml,
      isBlocked: identityBlocked || isVatExemptTaxpayer,
      notApplicable: isVatExemptTaxpayer,
      filename: `${filePrefix}_${year}_${String(month).padStart(2, '0')}_${cleanNip || 'MISSING_NIP'}.xml`,
      filingPeriod: isQuarterly ? 'quarterly' : 'monthly',
      formCode,
      isQuarterly,
      isQuarterEndMonth,
      quarterNumber,
      preflightWarnings,
      declarationFields: {
        year,
        month,
        quarterNumber,
        celZlozenia: Number(celVal),
        nip: effectiveNip,
        taxOfficeCode: effectiveTaxOffice,
        taxOfficeName: String(settings?.taxOffice || '').trim(),
        taxpayerName: useOsobaFizyczna ? `${lastName} ${firstName}`.trim() : companyName,
        shouldIncludeDeklaracja,
        P_10: p10, P_11: p11, P_12: p12, P_13: p13, P_14: 0,
        P_15: p15, P_16: p16, P_17: p17, P_18: p18,
        P_19: p19, P_20: p20, P_21: p21, P_22: p22,
        P_23: 0, P_24: 0, P_25: 0, P_26: 0,
        P_27: p27, P_28: p28, P_29: p29, P_30: p30,
        P_31: p31, P_32: p32, P_33: 0, P_34: 0, P_35: 0, P_36: 0, P_360: 0,
        P_37: p37, P_38: p38,
        P_39: p39,
        P_40: p40, P_41: p41, P_42: p42, P_43: p43,
        P_44: 0, P_45: 0, P_46: 0, P_47: 0,
        P_48: p48,
        P_49: 0, P_50: 0,
        P_51: p51VatToPay,
        P_52: 0,
        P_53: p53VatCarryoverNext,
        P_54: 0,
        P_62: p62CarryoverNext
      },
      summary: {
        salesCount: salesRows.length,
        netSales: netSalesTotal,
        vatNalezny: podatekNaleznyCtrl,
        purchasesCount: purchaseRows.length,
        netPurchases: Math.round((sumLedger.K_40 + sumLedger.K_42) * 100) / 100,
        vatNaliczony: totalVatNaliczonyCtrl,
        vatCarryoverPrev: p39,
        vatToPay: p51VatToPay,
        vatCarryoverNext: p53VatCarryoverNext,
        isDeferred: isQuarterly && !isQuarterEndMonth,
        isQuarterEnd: isQuarterly && isQuarterEndMonth,
        quarterNumber
      },
      salesItems: detailedSalesItems,
      purchaseItems: detailedPurchaseItems
    };
  } catch (err) {
    if (strict) throw err;
    console.error('[jpkGenerator] Generation error:', err);
    return {
      xml: '<?xml version="1.0" encoding="UTF-8"?><JPK><Error>' + escapeXml(err.message) + '</Error></JPK>',
      filename: 'JPK_V7M_error.xml',
      preflightWarnings: [err.message],
      summary: {
        salesCount: 0,
        netSales: 0,
        vatNalezny: 0,
        purchasesCount: 0,
        netPurchases: 0,
        vatNaliczony: 0,
        vatCarryoverPrev: 0,
        vatToPay: 0,
        vatCarryoverNext: 0
      },
      salesItems: [],
      purchaseItems: []
    };
  }
}

/**
 * Previous declaration's P_62 (surplus carried forward) for monthStr, rebuilt by replaying declarations from the
 * first month with documents (not earlier than 2026-01, max 36 months back). Quarterly filers carry only between quarter ends.
 * ponytail: assumes the surplus was always carried forward (no P_54 refund requests); add a stored per-period override if refunds are used.
 */
export function computeVatCarryoverPrev({ monthStr, invoices = [], expenses = [], settings = {}, filingPeriod = null }) {
  const [ty, tm] = String(monthStr || '').split('-').map(Number);
  if (!ty || !tm) return 0;
  const isQuarterly = (filingPeriod || settings?.vatFilingPeriod) === 'quarterly';
  const toIdx = (y, m) => y * 12 + (m - 1);
  const targetIdx = toIdx(ty, tm);

  let earliest = targetIdx;
  const consider = (d) => {
    const m = String(normalizeDateToYmd(d) || '').match(/^(\d{4})-(\d{2})/);
    if (m) earliest = Math.min(earliest, toIdx(Number(m[1]), Number(m[2])));
  };
  (Array.isArray(invoices) ? invoices : []).forEach((inv) => consider(getSalesVatPeriodDate(inv)));
  (Array.isArray(expenses) ? expenses : []).forEach((exp) => consider(exp?.date_issued || exp?.issueDate));
  const startIdx = Math.max(earliest, toIdx(2026, 1), targetIdx - 36);
  let carry = 0;
  for (let idx = startIdx; idx < targetIdx; idx++) {
    const y = Math.floor(idx / 12);
    const m = (idx % 12) + 1;
    if (isQuarterly && m % 3 !== 0) continue;
    const res = generateJpkV7mXml({
      monthStr: `${y}-${String(m).padStart(2, '0')}`,
      invoices, expenses, settings, filingPeriod,
      vatCarryoverPrev: carry,
      strict: false
    });
    carry = Math.max(0, Math.round(Number(res?.summary?.vatCarryoverNext) || 0));
  }
  return carry;
}

/**
 * 2026 Mandatory Electronic Income Ledger XML Generator:
 * - JPK_EWP (Ewidencja Przychodów) for Ryczałt (Lump-sum tax)
 * - JPK_PKPIR (Podatkowa Księga Przychodów i Rozchodów) for Skala Podatkowa & Podatek Liniowy
 */
export function generateJpkIncomeLedgerXml({
  year = 2026,
  invoices = [],
  expenses = [],
  settings = {},
  taxOfficeCode = ''
}) {
  const taxScheme = settings?.taxScheme || 'ryczalt';
  const isRyczalt = taxScheme === 'ryczalt';
  const cleanNip = String(settings?.nip || '').replace(/\D/g, '');
  const companyName = settings?.companyName || [settings?.firstName, settings?.lastName].filter(Boolean).join(' ') || '';
  const taxOffice = String(settings?.taxOfficeCode || taxOfficeCode || '').trim();
  if (!/^[1-9]((\d[1-9])|([1-9]\d))\d{7}$/.test(cleanNip)) {
    throw new Error('Brak poprawnego NIP podatnika do generacji JPK_EWP / JPK_PKPIR.');
  }
  if (!/^\d{4}$/.test(taxOffice)) {
    throw new Error('Brak 4-cyfrowego kodu Urzędu Skarbowego (taxOfficeCode) w Ustawieniach.');
  }
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const yearPrefix = `${year}-`;

  const yearInvoices = (Array.isArray(invoices) ? invoices : []).filter((inv) => {
    if (!inv || inv.isDraft || inv.isAutoDraft) return false;
    const d = normalizeDateToYmd(getSalesVatPeriodDate(inv));
    return d.startsWith(yearPrefix);
  });

  const yearExpenses = (Array.isArray(expenses) ? expenses : []).filter((exp) => {
    const d = normalizeDateToYmd(exp?.date_issued || exp?.issueDate || '');
    return d.startsWith(yearPrefix);
  });

  if (isRyczalt) {
    const ratePct = Math.round((Number(settings?.ryczaltRate) || 0.085) * 1000) / 10;
    const rateTag = ratePct === 17 ? 'K_5' : (ratePct === 15 ? 'K_6' : (ratePct === 12 ? 'K_8' : (ratePct === 8.5 ? 'K_10' : (ratePct === 5.5 ? 'K_11' : 'K_12'))));
    let totalRev = 0;

    const ewpRows = yearInvoices.map((inv, idx) => {
      const dIssue = normalizeDateToYmd(inv?.issueDate || `${year}-01-01`);
      const dSale = normalizeDateToYmd(inv?.saleDate || dIssue);
      const docNum = inv?.invoiceNumber || `FV/${year}/${idx + 1}`;
      const netVal = Number(inv?.summaryPln?.net ?? inv?.summary?.net ?? inv?.netAmount ?? 0) || 0;
      totalRev += netVal;
      return `  <EWPWiersz>
    <K_1>${idx + 1}</K_1>
    <K_2>${escapeXml(dIssue)}</K_2>
    <K_3>${escapeXml(dSale)}</K_3>
    <K_4>${escapeXml(docNum)}</K_4>
    <${rateTag}>${formatAmount(netVal)}</${rateTag}>
    <K_14>${formatAmount(netVal)}</K_14>
  </EWPWiersz>`;
    });

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<JPK xmlns="http://jpk.mf.gov.pl/wzor/2026/01/01/JPK_EWP/">
  <Naglowek>
    <KodFormularza kodSystemowy="JPK_EWP (4)" wersjaSchemy="1-0">JPK_EWP</KodFormularza>
    <WariantFormularza>4</WariantFormularza>
    <CelZlozenia>1</CelZlozenia>
    <DataWytworzeniaJPK>${nowIso}</DataWytworzeniaJPK>
    <DataOd>${year}-01-01</DataOd>
    <DataDo>${year}-12-31</DataDo>
    <KodUrzedu>${escapeXml(taxOffice)}</KodUrzedu>
  </Naglowek>
  <Podmiot1>
    <IdentyfikatorPodmiotu>
      <NIP>${escapeXml(cleanNip)}</NIP>
      <PelnaNazwa>${escapeXml(companyName)}</PelnaNazwa>
    </IdentyfikatorPodmiotu>
  </Podmiot1>
${ewpRows.join('\n')}
  <EWPCtrl>
    <LiczbaWierszy>${yearInvoices.length}</LiczbaWierszy>
    <SumaPrzychodow>${formatAmount(totalRev)}</SumaPrzychodow>
  </EWPCtrl>
</JPK>`;

    return {
      xml,
      filename: `JPK_EWP_${year}_${cleanNip || '0000000000'}.xml`,
      formCode: 'JPK_EWP'
    };
  }

  let totalRev = 0;
  let totalCost = 0;
  const combinedEntries = [
    ...yearInvoices.map((inv) => ({
      type: 'rev',
      date: normalizeDateToYmd(getSalesVatPeriodDate(inv) || `${year}-01-01`),
      docNum: inv?.invoiceNumber || 'FV',
      partyName: typeof inv?.buyer === 'object' ? (inv?.buyer?.name || 'Kontrahent') : (inv?.buyer || 'Kontrahent'),
      partyAddr: typeof inv?.buyer === 'object' ? (inv?.buyer?.address || 'Polska') : (inv?.buyer_address || 'Polska'),
      desc: inv?.items?.[0]?.name || 'Sprzedaż usług / towarów',
      rev: Number(inv?.summaryPln?.net ?? inv?.summary?.net ?? inv?.netAmount ?? 0) || 0,
      cost: 0
    })),
    // Fixed assets > 10,000 PLN go through ewidencja ŚT (depreciation), not KPiR col. 13 (art. 22a/22d PIT)
    ...yearExpenses.filter((exp) => !((exp?.isFixedAsset || exp?.assetType === 'fixed')
      && Number(exp?.netAmount ?? exp?.net_pln ?? exp?.net_val ?? 0) > 10000)).map((exp) => {
      const rawNet = Number(exp?.netAmount ?? exp?.net_pln ?? exp?.net_val ?? 0) || 0;
      const rawVat = Number(exp?.vatAmount ?? exp?.vat_pln ?? exp?.vat_val ?? 0) || 0;
      const isExemptVat = settings?.vatStatus === 'exempt' || settings?.vatPayer === false;
      const baseCost = isExemptVat ? (rawNet + rawVat) : rawNet;
      const isCar = String(exp?.category || exp?.expense_category || '').toLowerCase() === 'car';
      const isMixedCar = isCar && (exp?.carUsageMode || settings?.carUsageDefault || 'mixed') !== 'business_100';
      const effCost = isMixedCar
        ? Math.round((isExemptVat ? baseCost : (rawNet + rawVat * 0.5)) * 0.75 * 100) / 100
        : Math.round(baseCost * 100) / 100;
      return {
        type: 'cost',
        date: normalizeDateToYmd(exp?.date_issued || exp?.issueDate || `${year}-01-01`),
        docNum: exp?.invoiceNumber || exp?.invoice_num || 'FZ',
        partyName: exp?.sellerName || (typeof exp?.seller === 'object' ? exp?.seller?.name : exp?.seller) || 'Dostawca',
        partyAddr: exp?.sellerAddress || exp?.seller_address || 'Polska',
        desc: exp?.description || 'Koszty pozostałe działalności',
        rev: 0,
        cost: effCost
      };
    })
  ].sort((a, b) => a.date.localeCompare(b.date));

  const pkpirRows = combinedEntries.map((row, idx) => {
    totalRev += row.rev;
    totalCost += row.cost;
    return `  <PKPIRWiersz>
    <K_1>${idx + 1}</K_1>
    <K_2>${escapeXml(row.date)}</K_2>
    <K_3>${escapeXml(row.docNum)}</K_3>
    <K_4>${escapeXml(row.partyName)}</K_4>
    <K_5>${escapeXml(row.partyAddr)}</K_5>
    <K_6>${escapeXml(row.desc)}</K_6>
    <K_7>${formatAmount(row.rev)}</K_7>
    <K_9>${formatAmount(row.rev)}</K_9>
    <K_13>${formatAmount(row.cost)}</K_13>
    <K_14>${formatAmount(row.cost)}</K_14>
  </PKPIRWiersz>`;
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<JPK xmlns="http://jpk.mf.gov.pl/wzor/2026/01/01/JPK_PKPIR/">
  <Naglowek>
    <KodFormularza kodSystemowy="JPK_PKPIR (3)" wersjaSchemy="1-0">JPK_PKPIR</KodFormularza>
    <WariantFormularza>3</WariantFormularza>
    <CelZlozenia>1</CelZlozenia>
    <DataWytworzeniaJPK>${nowIso}</DataWytworzeniaJPK>
    <DataOd>${year}-01-01</DataOd>
    <DataDo>${year}-12-31</DataDo>
    <KodUrzedu>${escapeXml(taxOffice)}</KodUrzedu>
  </Naglowek>
  <Podmiot1>
    <IdentyfikatorPodmiotu>
      <NIP>${escapeXml(cleanNip)}</NIP>
      <PelnaNazwa>${escapeXml(companyName)}</PelnaNazwa>
    </IdentyfikatorPodmiotu>
  </Podmiot1>
  <PKPIRInfo>
    <P_1>0.00</P_1>
    <P_2>0.00</P_2>
    <P_3>${formatAmount(totalCost)}</P_3>
    <P_4>${formatAmount(totalRev - totalCost)}</P_4>
  </PKPIRInfo>
${pkpirRows.join('\n')}
  <PKPIRCtrl>
    <LiczbaWierszy>${combinedEntries.length}</LiczbaWierszy>
    <WartoscDochodu>${formatAmount(Math.max(0, totalRev - totalCost))}</WartoscDochodu>
  </PKPIRCtrl>
</JPK>`;

  return {
    xml,
    filename: `JPK_PKPIR_${year}_${cleanNip || '0000000000'}.xml`,
    formCode: 'JPK_PKPIR'
  };
}

/**
 * Generates VAT-UE (5) XML for intra-EU B2B services/goods and Art. 28b EU service imports.
 */
export function generateVatUeXml({
  monthStr = '2026-01',
  invoices = [],
  expenses = [],
  settings = {},
  taxOfficeCode = ''
}) {
  const [yearStr, monthNumStr] = String(monthStr).split('-');
  const year = parseInt(yearStr, 10) || 2026;
  const month = parseInt(monthNumStr, 10) || 1;
  const cleanNip = String(settings?.nip || '').replace(/\D/g, '');
  const taxOffice = String(settings?.taxOfficeCode || taxOfficeCode || '').trim();
  if (!/^[1-9]((\d[1-9])|([1-9]\d))\d{7}$/.test(cleanNip)) {
    throw new Error('Brak poprawnego NIP podatnika do generacji VAT-UE.');
  }
  if (!/^\d{4}$/.test(taxOffice)) {
    throw new Error('Brak 4-cyfrowego kodu Urzędu Skarbowego (taxOfficeCode) w Ustawieniach.');
  }

  const salesGrouped = {};
  (Array.isArray(invoices) ? invoices : []).forEach((inv) => {
    if (!inv || inv.isDraft || inv.isAutoDraft) return;
    const d = normalizeDateToYmd(inv?.saleDate || inv?.issueDate || '');
    if (!d.startsWith(monthStr)) return;
    const rawId = String(inv?.buyer?.nip || inv?.buyer?.vatId || '').trim().toUpperCase().replace(/[\s-]/g, '');
    const m = rawId.match(/^([A-Z]{2})([A-Z0-9]+)$/);
    const country = m ? (m[1] === 'GR' ? 'EL' : m[1]) : '';
    if (!m || !EU_COUNTRIES.has(country)) return;
    const netPln = Math.round(Number(inv?.summaryPln?.net ?? inv?.summary?.net ?? 0));
    if (netPln === 0) return;
    const key = `${country}|${m[2]}`;
    salesGrouped[key] = (salesGrouped[key] || 0) + netPln;
  });

  const purchasesGrouped = {};
  (Array.isArray(expenses) ? expenses : []).forEach((exp) => {
    const d = normalizeDateToYmd(exp?.date_issued || exp?.issueDate || '');
    if (!d.startsWith(monthStr)) return;
    const rawId = String(exp?.sellerNip || exp?.seller?.nip || '').trim().toUpperCase().replace(/[\s-]/g, '');
    const m = rawId.match(/^([A-Z]{2})([A-Z0-9]+)$/);
    const country = m ? (m[1] === 'GR' ? 'EL' : m[1]) : '';
    if (!m || !EU_COUNTRIES.has(country)) return;
    const netPln = Math.round(Number(exp?.netAmount ?? exp?.net_pln ?? exp?.net_val ?? 0));
    if (netPln === 0) return;
    const key = `${country}|${m[2]}`;
    purchasesGrouped[key] = (purchasesGrouped[key] || 0) + netPln;
  });

  const euSalesRows = Object.entries(salesGrouped).map(([k, val]) => {
    const [country, tin] = k.split('|');
    return `    <Grupa3><P_Ua>${escapeXml(country)}</P_Ua><P_Ub>${escapeXml(tin)}</P_Ub><P_Uc>${val}</P_Uc><P_Ud>2</P_Ud></Grupa3>`;
  });
  const euPurchaseRows = Object.entries(purchasesGrouped).map(([k, val]) => {
    const [country, tin] = k.split('|');
    return `    <Grupa2><P_Na>${escapeXml(country)}</P_Na><P_Nb>${escapeXml(tin)}</P_Nb><P_Nc>${val}</P_Nc><P_Nd>2</P_Nd></Grupa2>`;
  });

  const hasEuTransactions = euSalesRows.length > 0 || euPurchaseRows.length > 0;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Deklaracja xmlns="http://crd.gov.pl/wzor/2020/07/03/9690/" xmlns:etd="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2020/03/11/eD/DefinicjeTypy/">
  <Naglowek>
    <KodFormularza kodSystemowy="VAT-UE (5)" wersjaSchemy="1-0E">VAT-UE</KodFormularza>
    <WariantFormularza>5</WariantFormularza>
    <CelZlozenia>1</CelZlozenia>
    <Rok>${year}</Rok>
    <Miesiac>${month}</Miesiac>
    <KodUrzedu>${escapeXml(taxOffice)}</KodUrzedu>
  </Naglowek>
  <Podmiot1 rola="Podatnik">
    <etd:OsobaNiefizyczna>
      <etd:NIP>${escapeXml(cleanNip)}</etd:NIP>
      <etd:PelnaNazwa>${escapeXml(settings?.companyName || 'Podatnik')}</etd:PelnaNazwa>
    </etd:OsobaNiefizyczna>
  </Podmiot1>
  <PozycjeSzczegolowe>
${euPurchaseRows.join('\n')}
${euSalesRows.join('\n')}
  </PozycjeSzczegolowe>
  <Pouczenie>1</Pouczenie>
</Deklaracja>`;

  return {
    xml,
    filename: `VAT_UE_${year}_${String(month).padStart(2, '0')}_${cleanNip || '0000000000'}.xml`,
    formCode: 'VAT-UE (5)',
    hasEuTransactions,
    euServicesCount: euSalesRows.length,
    euPurchasesCount: euPurchaseRows.length,
    totalValuePln: Object.values(salesGrouped).reduce((a, b) => a + b, 0) + Object.values(purchasesGrouped).reduce((a, b) => a + b, 0)
  };
}

/**
 * Generates PUE ZUS KEDU XML (ZUSDRA) for 1-click import into eZUS / PUE ZUS.
 */
export function generateZusKeduXml({
  monthStr = '2026-01',
  settings = {},
  socialComps = { base: 0, pension: 0, disability: 0, sickness: 0, accident: 0, fp_fs: 0, total: 0 },
  healthAmount = 0,
  activeScheme = 'standard'
}) {
  const [yearStr, monthNumStr] = String(monthStr).split('-');
  const cleanNip = String(settings?.nip || '').replace(/\D/g, '');
  const cleanRegon = String(settings?.regon || '').replace(/\D/g, '');
  const codeMap = {
    start: '054000',
    preferential: '057000',
    maly_zus_plus: '059000',
    standard: '051000',
    inactive: '051000'
  };
  const insuranceCode = codeMap[activeScheme] || '051000';
  const totalDue = Math.round(((Number(socialComps?.total) || 0) + (Number(healthAmount) || 0)) * 100) / 100;

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<KEDU xmlns="http://www.zus.pl/2024/KEDU_5_6">
  <Naglowek>
    <Program><Nazwa>The Accountant</Nazwa><Wersja>2026.1</Wersja></Program>
  </Naglowek>
  <ZUSDRA>
    <I>
      <p1>${escapeXml(monthNumStr)}${escapeXml(yearStr)}</p1>
      <p2>01</p2>
    </I>
    <II>
      <p1>${escapeXml(cleanNip)}</p1>
      ${cleanRegon ? `<p2>${escapeXml(cleanRegon)}</p2>` : ''}
      <p6>${escapeXml(settings?.companyName || 'Podatnik')}</p6>
    </II>
    <III>
      <p1>${insuranceCode}</p1>
    </III>
    <IV>
      <p1>${formatAmount(socialComps?.base || 0)}</p1>
      <p2>${formatAmount(socialComps?.pension || 0)}</p2>
      <p3>${formatAmount(socialComps?.disability || 0)}</p3>
      <p4>${formatAmount(socialComps?.sickness || 0)}</p4>
      <p5>${formatAmount(socialComps?.accident || 0)}</p5>
      <p37>${formatAmount(socialComps?.total || 0)}</p37>
    </IV>
    <VI>
      <p2>${formatAmount(healthAmount)}</p2>
    </VI>
    <VII>
      <p1>${formatAmount(socialComps?.fp_fs || 0)}</p1>
    </VII>
    <IX>
      <p2>${formatAmount(totalDue)}</p2>
    </IX>
  </ZUSDRA>
</KEDU>`;

  return {
    xml,
    filename: `ZUS_DRA_KEDU_${yearStr}_${monthNumStr}_${cleanNip || '0000000000'}.xml`,
    insuranceCode,
    totalDue
  };
}

/**
 * Legacy helper retained for module export compatibility (UI button hidden per P3-08).
 */
export function generateJpkFaXml({ invoices = [], settings = {}, dateFrom, dateTo }) {
  const cleanNip = String(settings?.nip || '').replace(/\D/g, '') || '0000000000';
  const warsawNow = getWarsawDateParts(new Date());
  const from = dateFrom || `${warsawNow.year}-01-01`;
  const to = dateTo || warsawNow.ymd;
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  return {
    xml: `<?xml version="1.0" encoding="UTF-8"?><JPK><Naglowek><DataWytworzeniaJPK>${nowIso}</DataWytworzeniaJPK></Naglowek></JPK>`,
    filename: `JPK_FA_4_${from}_${to}_${cleanNip}.xml`,
    count: Array.isArray(invoices) ? invoices.length : 0,
    totalGross: 0
  };
}

/**
 * Per-month VAT for a calendar year, taken from the same JPK_V7 declaration logic that is filed
 * (receipt-date deduction art. 86 ust. 10b, KOR dates art. 29a ust. 13, quarterly V7K sums, P_39 carry-over).
 * Single source for Dashboard / Accountant Portal / email scheduler so they never disagree with the filed JPK.
 * vatDiff = that month's own output − input VAT. Quarterly filers pay only in the quarter-end month
 * (vatToPay 0 + isDeferred in the other months).
 * @returns {Array<{ monthStr: string, vatToPay: number, vatRefund: number, vatDiff: number, isDeferred: boolean }>}
 */
export function computeYearVatSchedule({ year, invoices = [], expenses = [], settings = {} }) {
  const isQuarterly = settings?.vatFilingPeriod === 'quarterly';
  const gen = (monthStr, filingPeriod, carry) => {
    const s = generateJpkV7mXml({ monthStr, invoices, expenses, settings, filingPeriod, vatCarryoverPrev: carry, strict: false })?.summary || {};
    return {
      toPay: Math.max(0, Math.round(Number(s.vatToPay) || 0)),
      next: Math.max(0, Math.round(Number(s.vatCarryoverNext) || 0)),
      diff: Math.round((Number(s.vatNalezny) || 0) - (Number(s.vatNaliczony) || 0))
    };
  };
  let monthlyCarry = computeVatCarryoverPrev({ monthStr: `${year}-01`, invoices, expenses, settings, filingPeriod: 'monthly' });
  let quarterCarry = isQuarterly ? computeVatCarryoverPrev({ monthStr: `${year}-01`, invoices, expenses, settings, filingPeriod: 'quarterly' }) : 0;
  const out = [];
  for (let m = 1; m <= 12; m++) {
    const monthStr = `${year}-${String(m).padStart(2, '0')}`;
    const mon = gen(monthStr, 'monthly', monthlyCarry);
    monthlyCarry = mon.next;
    if (!isQuarterly) {
      out.push({ monthStr, vatToPay: mon.toPay, vatRefund: mon.next, vatDiff: mon.diff, isDeferred: false });
    } else if (m % 3 !== 0) {
      out.push({ monthStr, vatToPay: 0, vatRefund: 0, vatDiff: mon.diff, isDeferred: true });
    } else {
      const q = gen(monthStr, 'quarterly', quarterCarry);
      quarterCarry = q.next;
      out.push({ monthStr, vatToPay: q.toPay, vatRefund: q.next, vatDiff: mon.diff, isDeferred: false });
    }
  }
  return out;
}
