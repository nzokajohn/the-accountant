import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import { generateInvoicePdf, normalizePl } from './pdfGenerator.js';
import { generateJpkV7mXml, generateJpkIncomeLedgerXml, generateVatUeXml } from './jpkGenerator.js';
import { API_BASE_URL } from './config.js';
import { getWarsawDateParts } from './taxBaseline.js';
import { getZusScheme, calculateZusSocial, isUopExemptForMonth, isWakacjeSkladkoweForMonth, isBusinessActiveInMonth, getEffectiveExpenseTaxAmounts, getPitRevenueDateYmd, getPitExpenseDateYmd, isInvoiceRecognizedForPit, isExpenseRecognizedForPit, getMalyZusPlusBase } from './taxCalculator.js';

/**
 * Standardizes any date string (ISO, YYYY-MM-DD, DD-MM-YYYY) to strict YYYY-MM-DD
 */
export const normalizeDateToYmd = (dStr) => {
  if (!dStr) return '';
  const clean = String(dStr).trim().split('T')[0].split(' ')[0].replace(/[/.]/g, '-');
  const p = clean.split('-');
  if (p.length === 3) {
    if (p[0].length === 4) {
      return `${p[0]}-${p[1].padStart(2, '0')}-${p[2].padStart(2, '0')}`; // YYYY-MM-DD
    }
    if (p[2].length === 4) {
      return `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`; // DD-MM-YYYY -> YYYY-MM-DD
    }
  }
  return clean;
};

/**
 * Maps raw expense category keys to clean folder names and human-readable labels
 * strictly following the active account language ('en' or 'pl').
 */
export const getCategoryMeta = (rawCat, _lang = 'pl') => {
  const key = String(rawCat || 'other').toLowerCase().trim();
  const map = {
    software: {
      folderPl: '01_Oprogramowanie_i_IT',
      folderEn: '01_Software_and_IT',
      labelPl: 'Oprogramowanie i IT (SaaS / Chmura)',
      labelEn: 'Software & IT (SaaS / Cloud)'
    },
    car: {
      folderPl: '02_Samochod_i_Paliwo',
      folderEn: '02_Car_and_Fuel',
      labelPl: 'Samochód i Paliwo (Eksploatacja / Leasing)',
      labelEn: 'Car & Fuel (Operations / Leasing)'
    },
    equipment: {
      folderPl: '03_Sprzet_i_Wyposazenie',
      folderEn: '03_Equipment_and_Hardware',
      labelPl: 'Sprzęt i Wyposażenie',
      labelEn: 'Equipment & Hardware'
    },
    office: {
      folderPl: '04_Biuro_i_Najem',
      folderEn: '04_Office_and_Rent',
      labelPl: 'Biuro i Najem',
      labelEn: 'Office & Rent'
    },
    utilities: {
      folderPl: '05_Media_Internet_Telefon',
      folderEn: '05_Utilities_Internet_Phone',
      labelPl: 'Media, Internet i Telefon',
      labelEn: 'Utilities, Internet & Phone'
    },
    services: {
      folderPl: '06_Uslugi_Obce_i_Ksiegowosc',
      folderEn: '06_External_Services_Accounting',
      labelPl: 'Usługi obce i Księgowość',
      labelEn: 'External Services & Accounting'
    },
    marketing: {
      folderPl: '07_Marketing_i_Reklama',
      folderEn: '07_Marketing_and_Ads',
      labelPl: 'Marketing i Reklama',
      labelEn: 'Marketing & Advertising'
    }
  };

  if (key.startsWith('car') || key === 'vehicle' || key === 'samochod') {
    return map.car;
  }
  if (map[key]) return map[key];

  return {
    folderPl: '08_Pozostale_Koszty',
    folderEn: '08_Other_Costs',
    labelPl: 'Pozostałe koszty działalności',
    labelEn: 'Other Business Costs'
  };
};

/**
 * Generates a clean, standardized filename following the invoice-organizer pattern:
 * Format: YYYY-MM-DD_[Counterparty]_[InvoiceNumber]_[ProductOrCategory].pdf
 */
export const generateStandardInvoiceFilename = (inv, _settings) => {
  if (!inv) return 'Invoice.pdf';

  const rawDate = inv.issueDate || inv.date_issued || inv.saleDate || getWarsawDateParts(new Date()).ymd;
  const ymdDate = normalizeDateToYmd(rawDate) || '2026-01-01';

  const isCost = inv.type === 'expense' || inv.category === 'Cost' || inv.category === 'costs' || inv.direction === 'received' || Boolean(inv.sellerName || inv.vendor);
  let counterparty = '';
  if (isCost) {
    counterparty = inv.sellerName || (typeof inv.seller === 'object' ? inv.seller?.name : inv.seller) || inv.vendor || inv.counterparty || 'Vendor';
  } else {
    counterparty = typeof inv.buyer === 'object' ? inv.buyer?.name : (inv.buyer || inv.buyerName || 'Client');
  }

  const invNumber = inv.invoiceNumber || inv.invoice_num || inv.number || 'FV';
  const description = inv.items?.[0]?.name || inv.description || inv.category || 'Service';

  const cleanPart = (str, maxLen = 28) => {
    return normalizePl(String(str || ''))
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, maxLen);
  };

  const cleanParty = cleanPart(counterparty, 24);
  const cleanInvNum = cleanPart(invNumber, 20);
  const cleanDesc = cleanPart(description, 24);

  return `${ymdDate}_${cleanParty}_${cleanInvNum}${cleanDesc ? `_${cleanDesc}` : ''}.pdf`;
};

/**
 * Downloads a single invoice PDF directly with standardized clean naming
 */
export const downloadInvoicePdf = (invoice, settings, lang = 'pl') => {
  const resolvedLang = lang || settings?.language || 'pl';
  const b64 = generateInvoicePdf(invoice, settings, resolvedLang);
  if (!b64) return;
  const byteCharacters = atob(b64);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNumbers);
  const blob = new Blob([byteArray], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = generateStandardInvoiceFilename(invoice, settings);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

/**
 * Determines whether a cost invoice is a foreign reverse-charge (Import usług / WNT) document
 */
const isForeignReverseChargeExpense = (exp) => {
  if (!exp) return false;
  const rawNip = String(exp.sellerNip || exp.seller?.nip || '').trim().toUpperCase();
  const currency = String(exp.currency || 'PLN').toUpperCase();
  const hasKsef = Boolean(exp.ksefId || exp.ksefNumber || exp.ksef_ref || String(exp.source || '').toUpperCase().includes('KSEF'));
  const rawNet = Number(exp.netAmount ?? exp.summary?.net ?? 0) || 0;
  const rawVat = Number(exp.vatAmount ?? exp.summary?.vat ?? 0) || 0;
  return Boolean(
    exp.reverseCharge ||
    exp.isReverseCharge ||
    exp.isImportUslug ||
    (rawNip && /^[A-Z]{2}/.test(rawNip) && !rawNip.startsWith('PL')) ||
    (!hasKsef && currency !== 'PLN' && rawVat === 0 && rawNet > 0)
  );
};

/**
 * Safely extracts clean PKD code strings from settings.pkdCodes (which may be an array of objects or strings)
 */
const extractCleanPkdList = (pkdCodes, mainPkd) => {
  if (Array.isArray(pkdCodes) && pkdCodes.length > 0) {
    const cleaned = pkdCodes
      .map(item => {
        if (!item) return '';
        if (typeof item === 'string') return item.trim();
        if (typeof item === 'object') {
          return String(item.code || item.symbol || item.pkd || item.id || '').trim();
        }
        return '';
      })
      .filter(Boolean);
    if (cleaned.length > 0) {
      return [...new Set(cleaned)].join(', ');
    }
  }
  if (typeof pkdCodes === 'string' && pkdCodes.trim()) {
    return pkdCodes.trim();
  }
  return mainPkd || '—';
};

/**
 * Generates an accountant-ready CSV spreadsheet containing all invoices & expenses
 * with unified ISO YYYY-MM-DD date formatting AND effective tax deductibility columns
 */
export const generateAccountantCsv = (monthInvoices = [], monthExpenses = [], lang = 'pl', settings = {}, targetMonth = '') => {
  const resolvedLang = lang || settings?.language || 'pl';
  const isEn = resolvedLang === 'en';

  const headers = isEn
    ? [
        'Date',
        'Type',
        'Category Folder',
        'Invoice Number',
        'Counterparty',
        'NIP / VAT ID',
        'Raw Net PLN',
        'Raw VAT PLN',
        'Gross PLN',
        'Deductible Net (KUP PLN)',
        'Deductible VAT (PLN)',
        'Currency',
        'Payment Status',
        'KSeF / JPK Channel',
        'Tax Qualification & Rules Applied'
      ]
    : [
        'Data wystawienia',
        'Typ dokumentu',
        'Kategoria kosztowa',
        'Numer faktury',
        'Kontrahent',
        'NIP / VAT UE',
        'Netto z faktury PLN',
        'VAT z faktury PLN',
        'Brutto PLN',
        'Koszt uzyskania (KUP Netto PLN)',
        'VAT do odliczenia (JPK PLN)',
        'Waluta',
        'Status płatności',
        'Kanał KSeF / JPK',
        'Kwalifikacja podatkowa i zastosowane reguły'
      ];

  const rows = [];

  // 1. Sales Invoices (Przychody)
  monthInvoices.forEach(inv => {
    const grossVal = Number(inv.summaryPln?.gross ?? inv.summary?.gross ?? inv.grossAmount ?? 0) || 0;
    const netVal = Number(inv.summaryPln?.net ?? inv.summary?.net ?? (grossVal / 1.23)) || 0;
    const vatVal = Number(inv.summaryPln?.vat ?? inv.summary?.vat ?? (grossVal - netVal)) || 0;
    const buyerName = typeof inv.buyer === 'object' ? inv.buyer?.name : (inv.buyer || inv.buyerName || '');
    const buyerNip = typeof inv.buyer === 'object' ? inv.buyer?.nip : (inv.buyerNip || '');
    const ksefId = inv.ksefNumber || inv.ksef_ref || inv.ksefId || '';
    const isPaidStr = inv.isPaid ? (isEn ? 'Paid' : 'Opłacono') : (isEn ? 'Unpaid' : 'Nieopłacono');
    const formattedDate = normalizeDateToYmd(inv.issueDate || inv.date_issued || inv.saleDate);
    const periodEndRef = targetMonth && /^\d{4}-\d{2}$/.test(targetMonth) ? `${targetMonth}-31` : `${String(targetMonth || '').replace('ANNUAL_', '').slice(0, 4) || getWarsawDateParts(new Date()).year}-12-31`;
    const pitRevDate = getPitRevenueDateYmd(inv, settings, periodEndRef);
    const recognizedPit = Boolean(pitRevDate);

    const ruleNotes = [];
    if (settings?.kasowyPit) {
      ruleNotes.push(
        recognizedPit
          ? (isEn ? 'Cash-Basis PIT (Kasowy PIT): Paid (Included in PIT)' : 'Kasowy PIT: Opłacona (Ujęta w PIT)')
          : (isEn ? 'Cash-Basis PIT (Kasowy PIT): Unpaid (Deferred for PIT)' : 'Kasowy PIT: Nieopłacona (Odroczenie PIT)')
      );
    } else {
      ruleNotes.push(isEn ? 'Standard Revenue (100%)' : 'Przychód podstawowy (100%)');
    }

    rows.push([
      formattedDate,
      isEn ? 'Sales Invoice' : 'Faktura Sprzedaży',
      isEn ? '01_Sales_Invoices' : '01_Faktury_Sprzedazy',
      inv.invoiceNumber || inv.invoice_num || '',
      `"${String(buyerName).replace(/"/g, '""')}"`,
      buyerNip || '',
      netVal.toFixed(2),
      vatVal.toFixed(2),
      grossVal.toFixed(2),
      (recognizedPit ? netVal : 0).toFixed(2),
      vatVal.toFixed(2),
      inv.currency || 'PLN',
      isPaidStr,
      ksefId ? `KSeF (${ksefId})` : (isEn ? 'Local / JPK_V7M' : 'Lokalna / JPK_V7M'),
      `"${ruleNotes.join(' | ')}"`
    ]);
  });

  // 2. Cost Invoices (Koszty)
  monthExpenses.forEach(exp => {
    const grossVal = Number(exp.grossAmount ?? exp.summary?.gross ?? 0) || 0;
    const rawNet = Number(exp.netAmount ?? exp.summary?.net ?? (grossVal / 1.23)) || 0;
    const rawVat = Number(exp.vatAmount ?? exp.summary?.vat ?? (grossVal - rawNet)) || 0;
    const eff = getEffectiveExpenseTaxAmounts(exp, settings);
    const recognizedPit = isExpenseRecognizedForPit(exp, settings);
    const isRevCharge = isForeignReverseChargeExpense(exp);
    const rcVat23 = isRevCharge && rawVat === 0 ? Math.round(eff.netPln * 0.23 * 100) / 100 : 0;

    const sellerName = exp.sellerName || (typeof exp.seller === 'object' ? exp.seller?.name : exp.seller) || exp.vendor || (isEn ? 'Vendor' : 'Sprzedawca');
    const sellerNip = exp.sellerNip || (typeof exp.seller === 'object' ? exp.seller?.nip : '') || '';
    const ksefId = exp.ksefNumber || exp.ksef_ref || exp.ksefId || '';
    const isPaidStr = exp.isPaid ? (isEn ? 'Paid' : 'Opłacono') : (isEn ? 'Unpaid' : 'Nieopłacono');
    const catMeta = getCategoryMeta(exp.category || exp.expenseCategory, resolvedLang);
    const formattedDate = normalizeDateToYmd(exp.issueDate || exp.date_issued || exp.saleDate);

    const ruleNotes = [];
    if (eff.isCarAdjusted) {
      const modeLabel = eff.usageMode === 'business_100'
        ? (isEn ? 'Car 100% Business (VAT-26)' : 'Samochód 100% firmowy (VAT-26)')
        : (isEn ? 'Car Mixed Use (50% VAT / 75% KUP)' : 'Samochód użytek mieszany (50% VAT / 75% KUP)');
      ruleNotes.push(`${modeLabel} [CO2 Limit: ${(eff.carLimit || 100000).toLocaleString('pl-PL')} PLN]`);
    } else {
      ruleNotes.push(isEn ? 'Standard Business Expense' : 'Koszt firmowy podstawowy');
    }

    if (isRevCharge) {
      ruleNotes.push(
        isEn
          ? `Import of Services / Reverse Charge (JPK K_27/K_29 + K_42/K_43, 23% VAT = ${rcVat23.toFixed(2)} PLN)`
          : `Import usług / Odwrotne obciążenie (JPK K_27/K_29 + K_42/K_43, 23% VAT = ${rcVat23.toFixed(2)} PLN)`
      );
    }

    if (settings?.kasowyPit && !recognizedPit) {
      ruleNotes.push(isEn ? 'Cash-Basis PIT: Unpaid (Deferred in KPiR)' : 'Kasowy PIT: Nieopłacona (Odroczenie w KPiR)');
    }

    const deductibleKup = settings?.taxScheme === 'ryczalt' ? 0 : (recognizedPit ? eff.netPln : 0);
    const deductibleVat = isRevCharge && rawVat === 0 ? rcVat23 : eff.vatPln;

    rows.push([
      formattedDate,
      isEn ? 'Cost Invoice' : 'Faktura Kosztowa',
      isEn ? catMeta.folderEn : catMeta.folderPl,
      exp.invoiceNumber || exp.invoice_num || '',
      `"${String(sellerName).replace(/"/g, '""')}"`,
      sellerNip || '',
      rawNet.toFixed(2),
      rawVat.toFixed(2),
      grossVal.toFixed(2),
      deductibleKup.toFixed(2),
      deductibleVat.toFixed(2),
      exp.currency || 'PLN',
      isPaidStr,
      ksefId
        ? `KSeF (${ksefId})`
        : (isRevCharge
          ? (isEn ? 'JPK_V7M Reverse Charge (Manual)' : 'JPK_V7M Import usług (Ręcznie)')
          : (isEn ? 'JPK_V7M Purchase Record (Manual)' : 'JPK_V7M Ewidencja Zakupów (Ręcznie)')),
      `"${ruleNotes.join(' | ')}"`
    ]);
  });

  // Sort rows chronologically by Date
  rows.sort((a, b) => a[0].localeCompare(b[0]));

  // UTF-8 BOM + semicolon-delimited CSV
  const csvContent = '\uFEFF' + [
    headers.join(';'),
    ...rows.map(r => r.join(';'))
  ].join('\r\n');

  return csvContent;
};

/**
 * Generates the concise, clutter-free Accountant Tax Profile & Monthly Brief (HTML + TXT)
 * strictly localized to the account language ('en' or 'pl').
 * Only includes optional checkboxes/settings when the user has actually enabled or selected them.
 */
export const generateAccountantBriefDocs = ({
  monthStr,
  monthInvs = [],
  monthExps = [],
  settings = {},
  jpkV7mSummary = null,
  lang = 'pl'
}) => {
  const resolvedLang = lang || settings?.language || 'pl';
  const isEn = resolvedLang === 'en';
  const [yearStr] = String(monthStr || '2026-11').split('-');
  const calcDateStr = `${monthStr}-01`;

  // 1. Company & Opening Date metadata (omit empty optional fields)
  const notProvided = isEn ? 'Not provided' : 'Nie podano';
  const companyName = settings?.companyName || notProvided;
  const nip = settings?.nip || notProvided;
  const regon = String(settings?.regon || '').trim();
  const openingDate = settings?.openingDate || notProvided;
  const addressParts = [
    settings?.street && `${settings.street} ${settings.buildingNumber || ''}${settings.apartmentNumber ? '/' + settings.apartmentNumber : ''}`.trim(),
    settings?.postalCode && settings?.city ? `${settings.postalCode} ${settings.city}` : (settings?.city || '')
  ].filter(Boolean);
  const fullAddress = addressParts.join(', ') || settings?.address || notProvided;
  const taxOffice = settings?.taxOfficeName
    ? `${settings.taxOfficeName} (${isEn ? 'Office Code' : 'Kod US'}: ${settings.taxOfficeCode || (isEn ? 'MISSING' : 'BRAK')})`
    : `${isEn ? 'Tax Office Code' : 'Kod US'}: ${settings?.taxOfficeCode || (isEn ? 'MISSING — set in Settings' : 'BRAK — uzupełnij w Ustawieniach')}`;
  const mainPkd = settings?.mainPkd || '—';
  const allPkd = extractCleanPkdList(settings?.pkdCodes, mainPkd);

  // 2. ZUS & Tax Regime elections for this month
  const activeInMonth = isBusinessActiveInMonth(settings?.openingDate, calcDateStr);
  const zusScheme = getZusScheme(settings?.openingDate, calcDateStr, settings);
  const uopExempt = isUopExemptForMonth(settings, calcDateStr);
  const rwsActiveThisMonth = isWakacjeSkladkoweForMonth(settings, calcDateStr);
  const hasRwsConfigured = Boolean(settings?.wakacjeSkladkoweMonth && String(settings.wakacjeSkladkoweMonth).trim());
  const sicknessOptIn = Boolean(settings?.sicknessOptIn);
  const cashPitEnabled = Boolean(settings?.kasowyPit);
  const malyZusEnabled = Boolean(settings?.malyZusPlus || zusScheme === 'maly_zus_plus');
  const zusCalc = calculateZusSocial(zusScheme, sicknessOptIn, settings);
  const malyZusBaseVal = getMalyZusPlusBase(settings, Number(yearStr)).toFixed(2);
  const isRyczalt = settings?.taxScheme === 'ryczalt';

  const zusCodeMap = isEn
    ? {
        start: '05 40 00 (Ulga na Start — 6 full months exempt from social ZUS)',
        preferential: rwsActiveThisMonth
          ? '05 74 00 (ZUS Contribution Holiday RWS — Preferential ZUS financed by state budget)'
          : '05 70 00 (Preferential ZUS — base = 30% of minimum wage)',
        maly_zus_plus: rwsActiveThisMonth
          ? '05 94 00 (ZUS Contribution Holiday RWS — Mały ZUS Plus financed by state budget)'
          : `05 90 00 (Mały ZUS Plus — assessment base from prior-year income: ${malyZusBaseVal} PLN)`,
        standard: rwsActiveThisMonth
          ? '05 14 00 (ZUS Contribution Holiday RWS — Standard ZUS financed by state budget)'
          : '05 10 00 (Full Standard ZUS — base = 60% of projected average wage)',
        inactive: 'Not subject to ZUS (period prior to JDG opening date)'
      }
    : {
        start: '05 40 00 (Ulga na Start — 6 pełnych miesięcy bez składek społecznych)',
        preferential: rwsActiveThisMonth
          ? '05 74 00 (Wakacje Składkowe RWS — ZUS Preferencyjny finansowany z budżetu państwa)'
          : '05 70 00 (ZUS Preferencyjny — podstawa 30% minimalnego wynagrodzenia)',
        maly_zus_plus: rwsActiveThisMonth
          ? '05 94 00 (Wakacje Składkowe RWS — Mały ZUS Plus finansowany z budżetu państwa)'
          : `05 90 00 (Mały ZUS Plus — podstawa z dochodu z roku poprzedniego: ${malyZusBaseVal} PLN)`,
        standard: rwsActiveThisMonth
          ? '05 14 00 (Wakacje Składkowe RWS — Duży ZUS finansowany z budżetu państwa)'
          : '05 10 00 (Pełny Duży ZUS — podstawa 60% prognozowanego przeciętnego wynagrodzenia)',
        inactive: 'Brak podlegania (data przed otwarciem działalności gospodarczej)'
      };

  const taxSchemeLabel = isEn
    ? (isRyczalt
        ? `Lump-Sum Recorded Revenue Tax (Ryczałt — default rate: ${((Number(settings?.ryczaltRate) || 0.085) * 100).toFixed(1)}%) — Ledger: JPK_EWP (4)`
        : (settings?.taxScheme === 'flat'
          ? 'Flat Tax 19% (Podatek liniowy PIT-36L) — Ledger: JPK_PKPIR (3)'
          : 'Progressive Tax Scale 12% / 32% (Skala podatkowa PIT-36, 30,000 PLN tax-free allowance) — Ledger: JPK_PKPIR (3)'))
    : (isRyczalt
        ? `Ryczałt od przychodów ewidencjonowanych (stawka domyślna: ${((Number(settings?.ryczaltRate) || 0.085) * 100).toFixed(1)}%) — Księga: JPK_EWP (4)`
        : (settings?.taxScheme === 'flat'
          ? 'Podatek liniowy 19% (PIT-36L) — Księga: JPK_PKPIR (3)'
          : 'Skala podatkowa 12% / 32% (PIT-36, kwota wolna 30 000 zł) — Księga: JPK_PKPIR (3)'));

  const isVatPayer = settings?.vatStatus !== 'exempt' && settings?.isVatPayer !== false;
  const carEnabled = Boolean(settings?.hasCompanyCar && settings?.carUsageDefault && settings?.carUsageDefault !== 'none');
  const carModeLabel = settings?.carUsageDefault === 'business_100'
    ? (isEn
        ? '100% Exclusive Business Use (VAT-26 filing + mileage logbook: 100% VAT / 100% KPiR cost)'
        : '100% Użytek wyłącznie firmowy (zgłoszenie VAT-26 + kilometrówka: 100% VAT / 100% KUP)')
    : (isEn
        ? 'Mixed Private & Business Use (50% VAT / 75% KPiR cost of Net + unrecovered VAT)'
        : 'Użytek mieszany prywatno-firmowy (50% VAT / 75% KUP z kwoty netto + nieodliczony VAT)');

  const co2LimitMap = isEn
    ? {
        ice_100k: '100,000 PLN (ICE / Standard Hybrid ≥ 50 g/km CO₂ — statutory cap from 01.01.2026)',
        phev_150k: '150,000 PLN (Low-Emission PHEV < 50 g/km CO₂)',
        ev_225k: '225,000 PLN (Zero-Emission EV / Hydrogen 0 g/km CO₂)'
      }
    : {
        ice_100k: '100 000 PLN (Spalinowy ICE / Hybryda ≥ 50 g/km CO₂ — limit od 01.01.2026)',
        phev_150k: '150 000 PLN (Niskoemisyjny PHEV < 50 g/km CO₂)',
        ev_225k: '225 000 PLN (Zeroemisyjny EV Elektryczny / Wodorowy 0 g/km CO₂)'
      };
  const carCo2Label = co2LimitMap[settings?.carCo2Tier || 'ice_100k'] || co2LimitMap.ice_100k;

  // Build dynamic list of ONLY active special elections/checkboxes
  const activeOptionLinesTxt = [];
  const activeOptionRowsHtml = [];

  const badgeHtml = (text) =>
    `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#dcfce7;color:#166534;font-weight:700;font-size:12px;">✓ ${text}</span>`;

  if (cashPitEnabled) {
    activeOptionLinesTxt.push(
      isEn
        ? `Cash-Basis PIT (2026)   : [✓ ENABLED] Revenue & costs recognized upon payment (Art. 14c PIT, 2M PLN limit)`
        : `Metoda Kasowa (Kasowy PIT 2026): [✓ WŁĄCZONA] Przychód i koszt rozpoznawany po opłaceniu faktury (Art. 14c PIT)`
    );
    activeOptionRowsHtml.push(
      `<tr><th>${isEn ? 'Cash-Basis PIT (Kasowy PIT 2026)' : 'Metoda Kasowa (Kasowy PIT 2026)'}</th><td>${badgeHtml(isEn ? 'ENABLED (Art. 14c PIT — revenue & cost upon payment)' : 'WŁĄCZONA (Art. 14c PIT — przychód i koszt po opłaceniu)')}</td></tr>`
    );
  }

  if (sicknessOptIn) {
    activeOptionLinesTxt.push(
      isEn
        ? `Optional Sickness (2.45%): [✓ OPTED IN] Taxpayer pays optional sickness insurance (2.45%)`
        : `Dobrowolne Chorobowe    : [✓ WŁĄCZONE] Podatnik opłaca dobrowolną składkę chorobową (2,45%)`
    );
    activeOptionRowsHtml.push(
      `<tr><th>${isEn ? 'Optional Sickness Insurance (2.45%)' : 'Dobrowolne ubezpieczenie chorobowe (2,45%)'}</th><td>${badgeHtml(isEn ? 'OPTED IN (2.45% sickness contribution active)' : 'WŁĄCZONE (Podatnik opłaca chorobowe 2,45%)')}</td></tr>`
    );
  }

  if (uopExempt) {
    activeOptionLinesTxt.push(
      isEn
        ? `Concurrent Employment   : [✓ EXEMPT FROM SOCIAL ZUS] Full-time UoP employment ≥ minimum wage (only health ZUS payable)`
        : `Zbieg z etatem (UoP)    : [✓ ZWOLNIONY ZE SPOŁECZNYCH] Zatrudnienie na etacie ≥ minimalne wynagrodzenie (tylko zdrowotna)`
    );
    activeOptionRowsHtml.push(
      `<tr><th>${isEn ? 'Concurrent Employment (UoP ≥ min. wage)' : 'Zbieg tytułów (Etat UoP ≥ min. wynagrodzenie)'}</th><td>${badgeHtml(isEn ? 'ACTIVE — Exempt from JDG social ZUS contributions' : 'AKTYWNE — Zwolnienie ze składek społecznych ZUS z JDG')}</td></tr>`
    );
  }

  if (malyZusEnabled) {
    activeOptionLinesTxt.push(
      isEn
        ? `Mały ZUS Plus (05 90 00): [✓ ACTIVE] Prior-year income: ${Number(settings?.priorYearIncome || 0).toFixed(2)} PLN | Assessment base: ${malyZusBaseVal} PLN`
        : `Mały ZUS Plus (05 90 00): [✓ AKTYWNY] Dochód z poprzedniego roku: ${Number(settings?.priorYearIncome || 0).toFixed(2)} PLN | Podstawa: ${malyZusBaseVal} PLN`
    );
    activeOptionRowsHtml.push(
      `<tr><th>${isEn ? 'Mały ZUS Plus (code 05 90 00)' : 'Mały ZUS Plus (kod 05 90 00)'}</th><td>${badgeHtml(isEn ? `ACTIVE (Prior-year income: ${Number(settings?.priorYearIncome || 0).toFixed(2)} PLN, base: ${malyZusBaseVal} PLN)` : `AKTYWNY (Dochód za rok ubiegły: ${Number(settings?.priorYearIncome || 0).toFixed(2)} PLN, podstawa: ${malyZusBaseVal} PLN)`)}</td></tr>`
    );
  }

  if (hasRwsConfigured) {
    activeOptionLinesTxt.push(
      isEn
        ? `ZUS Holiday (RWS)       : Selected month: ${settings.wakacjeSkladkoweMonth}${rwsActiveThisMonth ? ` [✓ ACTIVE IN ${monthStr} — ZUS RCA code 05 14 / 05 74 / 05 94]` : ''}`
        : `Wakacje Składkowe (RWS) : Wybrany miesiąc: ${settings.wakacjeSkladkoweMonth}${rwsActiveThisMonth ? ` [✓ AKTYWNE W ${monthStr} — kod ZUS RCA 05 14 / 05 74 / 05 94]` : ''}`
    );
    activeOptionRowsHtml.push(
      `<tr><th>${isEn ? 'ZUS Contribution Holiday (RWS)' : 'Wakacje Składkowe ZUS (RWS)'}</th><td>${rwsActiveThisMonth ? badgeHtml(isEn ? `ACTIVE IN THIS MONTH (${monthStr}) — social ZUS exemption` : `AKTYWNE W TYM MIESIĄCU (${monthStr}) — zwolnienie ze składek społecznych`) : `<strong>${isEn ? `Scheduled for: ${settings.wakacjeSkladkoweMonth}` : `Zaplanowano na miesiąc: ${settings.wakacjeSkladkoweMonth}`}</strong>`}</td></tr>`
    );
  }

  if (carEnabled) {
    activeOptionLinesTxt.push(
      isEn
        ? `Company Car in Business : [✓ ACTIVE] ${carModeLabel}`
        : `Samochód w działalności : [✓ AKTYWNY] ${carModeLabel}`,
      isEn
        ? `2026 Car CO₂ Cap        : ${carCo2Label}`
        : `Limit CO₂ samochodu 2026: ${carCo2Label}`
    );
    activeOptionRowsHtml.push(
      `<tr><th>${isEn ? 'Company Car in Business (2026)' : 'Samochód osobowy w działalności (2026)'}</th><td>${badgeHtml(carModeLabel)}</td></tr>`,
      `<tr><th>${isEn ? '2026 Vehicle CO₂ Limit' : 'Limit emisji CO₂ pojazdu (od 01.01.2026)'}</th><td>${carCo2Label}</td></tr>`
    );
  }

  // 3. Categorized Cost Breakdown
  const catTotals = {};
  let totalSalesNet = 0;
  let totalSalesVat = 0;
  let totalSalesGross = 0;
  let totalCostsRawNet = 0;
  let totalCostsRawVat = 0;
  let totalCostsGross = 0;
  let totalCostsKupNet = 0;
  let totalCostsDeductibleVat = 0;
  let reverseChargeCount = 0;
  let reverseChargeVatTotal = 0;

  monthInvs.forEach(inv => {
    const gross = Number(inv.summaryPln?.gross ?? inv.summary?.gross ?? inv.grossAmount ?? 0) || 0;
    const net = Number(inv.summaryPln?.net ?? inv.summary?.net ?? (gross / 1.23)) || 0;
    const vat = Number(inv.summaryPln?.vat ?? inv.summary?.vat ?? (gross - net)) || 0;
    totalSalesNet += net;
    totalSalesVat += vat;
    totalSalesGross += gross;
  });

  monthExps.forEach(exp => {
    const gross = Number(exp.grossAmount ?? exp.summary?.gross ?? 0) || 0;
    const rawNet = Number(exp.netAmount ?? exp.summary?.net ?? (gross / 1.23)) || 0;
    const rawVat = Number(exp.vatAmount ?? exp.summary?.vat ?? (gross - rawNet)) || 0;
    const eff = getEffectiveExpenseTaxAmounts(exp, settings);
    const isRevCharge = isForeignReverseChargeExpense(exp);
    const rcVat = isRevCharge && rawVat === 0 ? Math.round(eff.netPln * 0.23 * 100) / 100 : 0;
    const deductibleVat = isRevCharge && rawVat === 0 ? rcVat : eff.vatPln;
    const deductibleKup = isRyczalt ? 0 : eff.netPln;

    if (isRevCharge) {
      reverseChargeCount++;
      reverseChargeVatTotal += rcVat;
    }

    totalCostsRawNet += rawNet;
    totalCostsRawVat += rawVat;
    totalCostsGross += gross;
    totalCostsKupNet += deductibleKup;
    totalCostsDeductibleVat += deductibleVat;

    const meta = getCategoryMeta(exp.category || exp.expenseCategory, resolvedLang);
    const key = isEn ? meta.folderEn : meta.folderPl;
    if (!catTotals[key]) {
      catTotals[key] = {
        folder: isEn ? meta.folderEn : meta.folderPl,
        label: isEn ? meta.labelEn : meta.labelPl,
        count: 0,
        rawNet: 0,
        rawVat: 0,
        gross: 0,
        kupNet: 0,
        deductibleVat: 0
      };
    }
    catTotals[key].count += 1;
    catTotals[key].rawNet += rawNet;
    catTotals[key].rawVat += rawVat;
    catTotals[key].gross += gross;
    catTotals[key].kupNet += deductibleKup;
    catTotals[key].deductibleVat += deductibleVat;
  });

  const sortedCategories = Object.values(catTotals).sort((a, b) => a.folder.localeCompare(b.folder));

  // Build plain-text version localized to resolvedLang (clutter-free)
  const txtLines = isEn
    ? [
        `================================================================================`,
        `ACCOUNTANT TAX PROFILE & MONTHLY BRIEF — PERIOD: ${monthStr}`,
        `Generated automatically: ${new Date().toISOString().replace('T', ' ').slice(0, 19)}`,
        `================================================================================`,
        ``,
        `1. COMPANY IDENTITY & JDG OPENING DATE`,
        `--------------------------------------------------------------------------------`,
        `Legal Company Name      : ${companyName}`,
        `NIP (Tax ID)            : ${nip}`,
        ...(regon ? [`REGON                   : ${regon}`] : []),
        `JDG OPENING DATE        : ${openingDate} (${activeInMonth ? 'Business active in this month' : 'Period prior to JDG opening date'})`,
        `Registered Address      : ${fullAddress}`,
        `Tax Office (Urząd Skarb): ${taxOffice}`,
        ...(settings?.eDeliveryAddress ? [`e-Delivery (AE:PL)      : ${settings.eDeliveryAddress}`] : []),
        ...(settings?.accountantName || settings?.accountantContact
          ? [`Accountant / CEIDG Rep. : ${settings.accountantName || settings.accountantContact}${settings?.accountantEmail ? ` <${settings.accountantEmail}>` : ''}${settings?.accountantAddress ? ` | ${settings.accountantAddress}` : ''}`]
          : []),
        ...(settings?.taxMicroaccount ? [`Tax Microaccount (IRP)  : ${settings.taxMicroaccount}`] : []),
        ...(settings?.zusAccount ? [`ZUS NRS Account         : ${settings.zusAccount}`] : []),
        `Main PKD Code (CEIDG)   : ${mainPkd}`,
        ...(allPkd && allPkd !== mainPkd ? [`Registered PKD Codes    : ${allPkd}`] : []),
        ``,
        `2. TAX REGIME & ACTIVE ELECTIONS FOR ${monthStr}`,
        `--------------------------------------------------------------------------------`,
        `Income Tax Regime (PIT) : ${taxSchemeLabel}`,
        `VAT Payer Status        : ${isVatPayer ? '[✓ ACTIVE] Active VAT Payer (Files JPK_V7M)' : '[EXEMPT] VAT-Exempt Taxpayer (Art. 113 ust. 1)'}`,
        `ZUS Scheme for ${monthStr}: ${zusCodeMap[zusScheme] || zusScheme}`,
        ...activeOptionLinesTxt,
        ``,
        `3. DOCUMENT & TAX SUMMARY FOR ${monthStr}`,
        `--------------------------------------------------------------------------------`,
        `Sales Invoices Count    : ${monthInvs.length}`,
        `Net Revenue (PLN)       : ${totalSalesNet.toFixed(2)} PLN`,
        `Output VAT (Sales)      : ${totalSalesVat.toFixed(2)} PLN`,
        `Gross Revenue (PLN)     : ${totalSalesGross.toFixed(2)} PLN`,
        ``,
        `Cost Invoices Count     : ${monthExps.length}${reverseChargeCount > 0 ? ` (including ${reverseChargeCount} foreign Reverse-Charge / Import of Services)` : ''}`,
        `Raw Invoice Net Costs   : ${totalCostsRawNet.toFixed(2)} PLN`,
        ...(!isRyczalt ? [`Deductible KUP Net (PIT): ${totalCostsKupNet.toFixed(2)} PLN`] : []),
        `Deductible Input VAT    : ${totalCostsDeductibleVat.toFixed(2)} PLN`,
        `Estimated Social ZUS Due: ${(uopExempt || rwsActiveThisMonth ? 0 : zusCalc.total).toFixed(2)} PLN`,
        ``,
        `4. COST BREAKDOWN BY CATEGORY (MATCHES SUBFOLDERS IN ZIP)`,
        `--------------------------------------------------------------------------------`,
        ...(sortedCategories.length === 0
          ? [`No cost invoices recorded in ${monthStr}.`]
          : sortedCategories.map(c =>
              `- [${c.folder}] ${c.label}: ${c.count} doc(s) | Net: ${c.rawNet.toFixed(2)} PLN${!isRyczalt ? ` | KUP: ${c.kupNet.toFixed(2)} PLN` : ''} | Deductible VAT: ${c.deductibleVat.toFixed(2)} PLN`
            ))
      ]
    : [
        `================================================================================`,
        `KARTA INFORMACYJNA DLA KSIĘGOWEJ / BIURA RACHUNKOWEGO — OKRES: ${monthStr}`,
        `Wygenerowano automatycznie: ${new Date().toISOString().replace('T', ' ').slice(0, 19)}`,
        `================================================================================`,
        ``,
        `1. DANE IDENTYFIKACYJNE FIRMY (JDG) I DATA OTWARCIA`,
        `--------------------------------------------------------------------------------`,
        `Pełna nazwa firmy       : ${companyName}`,
        `NIP                     : ${nip}`,
        ...(regon ? [`REGON                   : ${regon}`] : []),
        `DATA OTWARCIA JDG       : ${openingDate} (${activeInMonth ? 'Działalność aktywna w tym miesiącu' : 'Miesiąc przed otwarciem JDG'})`,
        `Adres siedziby          : ${fullAddress}`,
        `Urząd Skarbowy          : ${taxOffice}`,
        ...(settings?.eDeliveryAddress ? [`Adres e-Doręczeń (AE:PL): ${settings.eDeliveryAddress}`] : []),
        ...(settings?.accountantName || settings?.accountantContact
          ? [`Księgowy / Pełnomocnik  : ${settings.accountantName || settings.accountantContact}${settings?.accountantEmail ? ` <${settings.accountantEmail}>` : ''}${settings?.accountantAddress ? ` | ${settings.accountantAddress}` : ''}`]
          : []),
        ...(settings?.taxMicroaccount ? [`Mikrorachunek podatkowy : ${settings.taxMicroaccount}`] : []),
        ...(settings?.zusAccount ? [`Rachunek ZUS (NRS)      : ${settings.zusAccount}`] : []),
        `Główny kod PKD (CEIDG)  : ${mainPkd}`,
        ...(allPkd && allPkd !== mainPkd ? [`Pozostałe kody PKD      : ${allPkd}`] : []),
        ``,
        `2. FORMA OPODATKOWANIA I AKTYWNE OPCJE NA ${monthStr}`,
        `--------------------------------------------------------------------------------`,
        `Forma opodatkowania     : ${taxSchemeLabel}`,
        `Status podatnika VAT    : ${isVatPayer ? '[✓ AKTYWNY] Czynny podatnik VAT (Rozlicza JPK_V7M)' : '[ZWOLNIONY] Podatnik zwolniony z VAT (Art. 113 ust. 1)'}`,
        `Schemat ZUS na ${monthStr} : ${zusCodeMap[zusScheme] || zusScheme}`,
        ...activeOptionLinesTxt,
        ``,
        `3. PODSUMOWANIE DOKUMENTÓW I PODATKÓW ZA MIESIĄC ${monthStr}`,
        `--------------------------------------------------------------------------------`,
        `Liczba faktur sprzedaży : ${monthInvs.length} szt.`,
        `Przychody Netto (PLN)   : ${totalSalesNet.toFixed(2)} PLN`,
        `VAT Należny (Sprzedaż)  : ${totalSalesVat.toFixed(2)} PLN`,
        `Przychody Brutto (PLN)  : ${totalSalesGross.toFixed(2)} PLN`,
        ``,
        `Liczba faktur kosztowych: ${monthExps.length} szt.${reverseChargeCount > 0 ? ` (w tym Import usług / Reverse Charge: ${reverseChargeCount} szt.)` : ''}`,
        `Koszty Netto z faktur   : ${totalCostsRawNet.toFixed(2)} PLN`,
        ...(!isRyczalt ? [`Koszty KUP (do PIT/KPiR): ${totalCostsKupNet.toFixed(2)} PLN`] : []),
        `VAT Naliczony do odlicz.: ${totalCostsDeductibleVat.toFixed(2)} PLN`,
        `Składki ZUS Społeczne   : ${(uopExempt || rwsActiveThisMonth ? 0 : zusCalc.total).toFixed(2)} PLN`,
        ``,
        `4. ZESTAWIENIE KOSZTÓW WG KATEGORII (ODPOWIADA PODFOLDEROM W PACZCE ZIP)`,
        `--------------------------------------------------------------------------------`,
        ...(sortedCategories.length === 0
          ? [`Brak faktur kosztowych w miesiącu ${monthStr}.`]
          : sortedCategories.map(c =>
              `- [${c.folder}] ${c.label}: ${c.count} dok. | Netto: ${c.rawNet.toFixed(2)} PLN${!isRyczalt ? ` | KUP: ${c.kupNet.toFixed(2)} PLN` : ''} | VAT do odlicz.: ${c.deductibleVat.toFixed(2)} PLN`
            ))
      ];

  const htmlContent = `<!DOCTYPE html>
<html lang="${resolvedLang}">
<head>
  <meta charset="UTF-8" />
  <title>${isEn ? `Accountant Tax Profile & Monthly Brief — ${monthStr}` : `Karta Informacyjna dla Księgowej — ${monthStr}`} — ${companyName}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 24px; line-height: 1.5; }
    .container { max-width: 960px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; box-shadow: 0 4px 12px rgba(15, 23, 42, 0.05); }
    h1 { margin: 0 0 6px 0; font-size: 22px; color: #0f172a; }
    .subtitle { color: #64748b; font-size: 13px; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 2px solid #e2e8f0; }
    h2 { font-size: 15px; text-transform: uppercase; letter-spacing: 0.04em; color: #1e40af; margin: 24px 0 12px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px; }
    th, td { text-align: left; padding: 8px 12px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    th { background: #f8fafc; color: #475569; font-weight: 600; width: 34%; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .highlight-row { background: #eff6ff; font-weight: 700; }
    @media print { body { background: #fff; padding: 0; } .container { border: none; box-shadow: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="container">
    <h1>${isEn ? `Accountant Tax Profile & Monthly Brief — Period ${monthStr}` : `Karta Informacyjna dla Księgowej — Okres ${monthStr}`}</h1>
    <div class="subtitle">
      ${isEn
        ? 'Summary of company tax configuration, JDG opening date, active tax/ZUS elections, and categorized accounting documents.'
        : 'Wyciąg z konfiguracji podatkowej firmy, daty otwarcia działalności (JDG), aktywnych ulg ZUS/PIT/VAT oraz posegregowanych dokumentów księgowych.'}
    </div>

    <h2>${isEn ? '1. Company Identification & JDG Opening Date' : '1. Dane Identyfikacyjne Podatnika i Data Otwarcia JDG'}</h2>
    <table>
      <tr><th>${isEn ? 'Legal Company Name' : 'Pełna nazwa firmy'}</th><td><strong>${companyName}</strong></td></tr>
      <tr><th>${regon ? 'NIP / REGON' : 'NIP'}</th><td>NIP: <strong>${nip}</strong>${regon ? ` &nbsp;|&nbsp; REGON: <strong>${regon}</strong>` : ''}</td></tr>
      <tr class="highlight-row"><th>${isEn ? 'JDG Opening Date' : 'Data rozpoczęcia działalności (JDG)'}</th><td><strong>${openingDate}</strong> (${activeInMonth ? (isEn ? 'Business active in settled month' : 'Działalność aktywna w rozliczanym miesiącu') : (isEn ? 'Period prior to JDG opening date' : 'Miesiąc przed datą otwarcia JDG')})</td></tr>
      <tr><th>${isEn ? 'Registered Address' : 'Adres rejestrowy'}</th><td>${fullAddress}</td></tr>
      <tr><th>${isEn ? 'Tax Office (Urząd Skarbowy)' : 'Urząd Skarbowy'}</th><td>${taxOffice}</td></tr>
      ${settings?.eDeliveryAddress ? `<tr><th>${isEn ? 'e-Delivery Address (AE:PL)' : 'Adres do doręczeń elektronicznych'}</th><td style="font-family:monospace;">${settings.eDeliveryAddress}</td></tr>` : ''}
      ${(settings?.accountantName || settings?.accountantContact) ? `<tr><th>${isEn ? 'Accountant / CEIDG Representative' : 'Księgowy / Pełnomocnik w CEIDG'}</th><td><strong>${settings.accountantName || settings.accountantContact}</strong>${settings?.accountantEmail ? ` &nbsp;|&nbsp; ${settings.accountantEmail}` : ''}${settings?.accountantAddress ? `<br/><span style="color:#64748b;font-size:12px;">${settings.accountantAddress}</span>` : ''}</td></tr>` : ''}
      ${settings?.taxMicroaccount ? `<tr><th>${isEn ? 'Tax Microaccount (PIT/VAT)' : 'Mikrorachunek podatkowy (PIT/VAT)'}</th><td style="font-family:monospace;">${settings.taxMicroaccount}</td></tr>` : ''}
      ${settings?.zusAccount ? `<tr><th>${isEn ? 'Individual ZUS Account (NRS)' : 'Indywidualny Rachunek ZUS (NRS)'}</th><td style="font-family:monospace;">${settings.zusAccount}</td></tr>` : ''}
      <tr><th>${isEn ? 'CEIDG PKD Codes' : 'Kody PKD w CEIDG'}</th><td>${isEn ? 'Primary' : 'Główny'}: <strong>${mainPkd}</strong>${allPkd && allPkd !== mainPkd ? ` &nbsp;|&nbsp; ${isEn ? 'Registered' : 'Pozostałe'}: ${allPkd}` : ''}</td></tr>
    </table>

    <h2>${isEn ? `2. Tax Regime & Active Settings (${monthStr})` : `2. Forma Opodatkowania i Aktywne Ustawienia (${monthStr})`}</h2>
    <table>
      <tr><th>${isEn ? 'Income Tax Regime (PIT)' : 'Forma opodatkowania PIT'}</th><td><strong>${taxSchemeLabel}</strong></td></tr>
      <tr><th>${isEn ? 'VAT Payer Status' : 'Status podatnika VAT'}</th><td>${isVatPayer ? badgeHtml(isEn ? 'Active VAT Payer (JPK_V7M)' : 'Czynny podatnik VAT (JPK_V7M)') : `<strong>${isEn ? 'VAT-Exempt Taxpayer (Art. 113)' : 'Podatnik zwolniony z VAT (Art. 113)'}</strong>`}</td></tr>
      <tr class="highlight-row"><th>${isEn ? `ZUS Code & Scheme for ${monthStr}` : `Kod i schemat ZUS na ${monthStr}`}</th><td><strong>${zusCodeMap[zusScheme] || zusScheme}</strong></td></tr>
      ${activeOptionRowsHtml.join('\n      ')}
    </table>

    <h2>${isEn ? `3. Revenue & Categorized Cost Breakdown (${monthStr})` : `3. Zestawienie Przychodów i Kosztów wg Kategorii (${monthStr})`}</h2>
    <table>
      <thead>
        <tr>
          <th style="width:42%;">${isEn ? 'Category / Subfolder in ZIP' : 'Kategoria / Podfolder w ZIP'}</th>
          <th class="num" style="width:12%;">${isEn ? 'Docs' : 'Liczba dok.'}</th>
          <th class="num" style="width:16%;">${isEn ? 'Raw Net' : 'Netto z faktur'}</th>
          ${!isRyczalt ? `<th class="num" style="width:15%;">${isEn ? 'Deductible KUP' : 'Koszt KUP'}</th>` : ''}
          <th class="num" style="width:15%;">VAT (JPK_V7M)</th>
        </tr>
      </thead>
      <tbody>
        <tr class="highlight-row">
          <td>${isEn ? '01_Sales_Invoices (Revenue)' : '01_Faktury_Sprzedazy (Przychody)'}</td>
          <td class="num">${monthInvs.length}</td>
          <td class="num">${totalSalesNet.toFixed(2)} PLN</td>
          ${!isRyczalt ? `<td class="num">${totalSalesNet.toFixed(2)} PLN</td>` : ''}
          <td class="num">${totalSalesVat.toFixed(2)} PLN</td>
        </tr>
        ${sortedCategories.map(c => `
        <tr>
          <td><strong>${c.folder}</strong><br/><span style="color:#64748b;font-size:11px;">${c.label}</span></td>
          <td class="num">${c.count}</td>
          <td class="num">${c.rawNet.toFixed(2)} PLN</td>
          ${!isRyczalt ? `<td class="num">${c.kupNet.toFixed(2)} PLN</td>` : ''}
          <td class="num">${c.deductibleVat.toFixed(2)} PLN</td>
        </tr>`).join('')}
        <tr style="background:#f8fafc;font-weight:700;">
          <td>${isEn ? `TOTAL COSTS (${monthStr})` : `RAZEM KOSZTY (${monthStr})`}</td>
          <td class="num">${monthExps.length}</td>
          <td class="num">${totalCostsRawNet.toFixed(2)} PLN</td>
          ${!isRyczalt ? `<td class="num">${totalCostsKupNet.toFixed(2)} PLN</td>` : ''}
          <td class="num">${totalCostsDeductibleVat.toFixed(2)} PLN</td>
        </tr>
      </tbody>
    </table>
    ${reverseChargeCount > 0 ? `<p style="font-size:12px;color:#1e40af;background:#eff6ff;padding:8px 12px;border-radius:6px;">ℹ️ <strong>${isEn ? 'Accountant Note (Import of Services / Reverse Charge):' : 'Uwaga dla księgowej (Import usług / Reverse Charge):'}</strong> ${isEn ? `This package includes <strong>${reverseChargeCount}</strong> foreign reverse-charge cost invoice(s). They are automatically accounted for in the enclosed <code>JPK_V7M</code> file under both output VAT (<code>K_27..K_30</code>) and input VAT (<code>K_42..K_43</code>) totaling <strong>${reverseChargeVatTotal.toFixed(2)} PLN</strong>.` : `W paczce znajduje się <strong>${reverseChargeCount}</strong> faktur zagranicznych rozliczanych na zasadzie odwrotnego obciążenia. Zostały one automatycznie ujęte w załączonym pliku <code>JPK_V7M</code> jednocześnie po stronie podatku należnego (<code>K_27..K_30</code>) oraz naliczonego (<code>K_42..K_43</code>) w kwocie VAT <strong>${reverseChargeVatTotal.toFixed(2)} PLN</strong>.`}</p>` : ''}
    ${jpkV7mSummary ? `<p style="font-size:12px;color:#0f172a;background:#f1f5f9;padding:8px 12px;border-radius:6px;"><strong>${isEn ? 'Official JPK XML Files Included in' : 'Załączone pliki urzędowe JPK w folderze'} <code>${isEn ? '04_Official_JPK_Declarations_XML/' : '04_Deklaracje_JPK_XML/'}</code>:</strong> <code>JPK_V7M</code> (${isEn ? 'Output VAT' : 'VAT należny'}: ${jpkV7mSummary.vatNalezny.toFixed(2)} PLN, ${isEn ? 'Input VAT' : 'VAT naliczony'}: ${jpkV7mSummary.vatNaliczony.toFixed(2)} PLN, ${isEn ? 'Due P_51' : 'Do zapłaty P_51'}: ${jpkV7mSummary.vatToPay} PLN) + <code>${isRyczalt ? 'JPK_EWP (4)' : 'JPK_PKPIR (3)'}</code>.</p>` : ''}
  </div>
</body>
</html>`;

  // Build clean PDF version of the Accountant Tax Profile Brief (for accountants whose systems don't open HTML)
  let pdfBase64 = '';
  try {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    let y = 16;
    const ensureSpace = (need = 12) => {
      if (y + need > 280) {
        doc.addPage();
        y = 16;
      }
    };

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text(
      normalizePl(isEn ? `ACCOUNTANT TAX PROFILE & MONTHLY BRIEF — ${monthStr}` : `KARTA INFORMACYJNA DLA KSIEGOWEJ — OKRES ${monthStr}`),
      14,
      y
    );
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      normalizePl(
        isEn
          ? `Generated: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} | Company: ${companyName} (NIP: ${nip})`
          : `Wygenerowano: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} | Firma: ${companyName} (NIP: ${nip})`
      ),
      14,
      y
    );
    y += 4;
    doc.setDrawColor(203, 213, 225);
    doc.line(14, y, 196, y);
    y += 7;

    const drawSectionHeader = (title) => {
      ensureSpace(14);
      doc.setFillColor(241, 245, 249);
      doc.rect(14, y - 4.5, 182, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 64, 175);
      doc.text(normalizePl(title), 16, y);
      y += 6.5;
    };

    const drawKvRow = (label, value, highlight = false) => {
      const wrappedVal = doc.splitTextToSize(normalizePl(String(value || '—')), 120);
      const rowH = Math.max(5.5, wrappedVal.length * 4.5 + 1);
      ensureSpace(rowH + 2);
      if (highlight) {
        doc.setFillColor(239, 246, 255);
        doc.rect(14, y - 4, 182, rowH, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(normalizePl(label), 16, y);
      doc.setFont('helvetica', highlight ? 'bold' : 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(wrappedVal, 74, y);
      y += rowH;
    };

    // Section 1: Company Identity
    drawSectionHeader(isEn ? '1. COMPANY IDENTIFICATION & JDG OPENING DATE' : '1. DANE IDENTYFIKACYJNE FIRMY I DATA OTWARCIA JDG');
    drawKvRow(isEn ? 'Legal Company Name' : 'Pelna nazwa firmy', companyName);
    drawKvRow(regon ? 'NIP / REGON' : 'NIP', regon ? `NIP: ${nip} | REGON: ${regon}` : nip);
    drawKvRow(
      isEn ? 'JDG Opening Date' : 'Data otwarcia JDG',
      `${openingDate} (${activeInMonth ? (isEn ? 'Business active in this month' : 'Dzialalnosc aktywna w tym miesiacu') : (isEn ? 'Prior to opening date' : 'Przed otwarciem JDG')})`,
      true
    );
    drawKvRow(isEn ? 'Registered Address' : 'Adres rejestrowy', fullAddress);
    drawKvRow(isEn ? 'Tax Office' : 'Urzad Skarbowy', taxOffice);
    if (settings?.eDeliveryAddress) drawKvRow(isEn ? 'e-Delivery (AE:PL)' : 'Adres e-Doreczen', settings.eDeliveryAddress);
    if (settings?.accountantName || settings?.accountantContact) {
      drawKvRow(
        isEn ? 'Accountant / CEIDG Rep.' : 'Ksiegowy / Pelnomocnik',
        `${settings.accountantName || settings.accountantContact}${settings?.accountantEmail ? ` (${settings.accountantEmail})` : ''}${settings?.accountantAddress ? ` | ${settings.accountantAddress}` : ''}`
      );
    }
    if (settings?.taxMicroaccount) drawKvRow(isEn ? 'Tax Microaccount' : 'Mikrorachunek PIT/VAT', settings.taxMicroaccount);
    if (settings?.zusAccount) drawKvRow(isEn ? 'ZUS NRS Account' : 'Rachunek ZUS (NRS)', settings.zusAccount);
    drawKvRow(isEn ? 'Primary PKD Code' : 'Glowny kod PKD', mainPkd);
    if (allPkd && allPkd !== mainPkd) drawKvRow(isEn ? 'Registered PKDs' : 'Pozostale kody PKD', allPkd);
    y += 3;

    // Section 2: Tax Regime & Active Settings
    drawSectionHeader(isEn ? `2. TAX REGIME & ACTIVE ELECTIONS (${monthStr})` : `2. FORMA OPODATKOWANIA I AKTYWNE OPCJE (${monthStr})`);
    drawKvRow(isEn ? 'Income Tax Regime (PIT)' : 'Forma opodatkowania PIT', taxSchemeLabel);
    drawKvRow(
      isEn ? 'VAT Payer Status' : 'Status podatnika VAT',
      isVatPayer
        ? (isEn ? 'Active VAT Payer (Files JPK_V7M)' : 'Czynny podatnik VAT (Rozlicza JPK_V7M)')
        : (isEn ? 'VAT-Exempt Taxpayer (Art. 113)' : 'Podatnik zwolniony z VAT (Art. 113)')
    );
    drawKvRow(isEn ? `ZUS Scheme (${monthStr})` : `Schemat ZUS (${monthStr})`, zusCodeMap[zusScheme] || zusScheme, true);
    for (const line of activeOptionLinesTxt) {
      const [k, ...rest] = line.split(':');
      drawKvRow(k.trim(), rest.join(':').trim());
    }
    y += 3;

    // Section 3: Summary & Category Breakdown
    drawSectionHeader(isEn ? `3. REVENUE & CATEGORIZED COST SUMMARY (${monthStr})` : `3. PODSUMOWANIE PRZYCHODOW I KOSZTOW (${monthStr})`);
    drawKvRow(
      isEn ? 'Sales Invoices (Revenue)' : 'Faktury sprzedazy (Przychody)',
      `${monthInvs.length} doc(s) | Net: ${totalSalesNet.toFixed(2)} PLN | VAT: ${totalSalesVat.toFixed(2)} PLN | Gross: ${totalSalesGross.toFixed(2)} PLN`,
      true
    );
    drawKvRow(
      isEn ? 'Cost Invoices (Expenses)' : 'Faktury kosztowe (Wydatki)',
      `${monthExps.length} doc(s) | Raw Net: ${totalCostsRawNet.toFixed(2)} PLN${!isRyczalt ? ` | KUP: ${totalCostsKupNet.toFixed(2)} PLN` : ''} | Deductible VAT: ${totalCostsDeductibleVat.toFixed(2)} PLN`
    );
    drawKvRow(
      isEn ? 'Estimated Social ZUS' : 'Skladki ZUS Spoleczne',
      `${(uopExempt || rwsActiveThisMonth ? 0 : zusCalc.total).toFixed(2)} PLN`
    );
    if (reverseChargeCount > 0) {
      drawKvRow(
        isEn ? 'Reverse-Charge (Import)' : 'Import uslug (Reverse Charge)',
        `${reverseChargeCount} foreign invoice(s) accounted in JPK_V7M (Output & Input VAT: ${reverseChargeVatTotal.toFixed(2)} PLN)`
      );
    }
    y += 3;

    if (sortedCategories.length > 0) {
      drawSectionHeader(isEn ? '4. COST BREAKDOWN BY CATEGORY SUBFOLDER' : '4. ZESTAWIENIE KOSZTOW WG PODFOLDEROW KATEGORII');
      for (const c of sortedCategories) {
        drawKvRow(
          c.folder,
          `${c.label} — ${c.count} doc(s) | Net: ${c.rawNet.toFixed(2)} PLN${!isRyczalt ? ` | KUP: ${c.kupNet.toFixed(2)} PLN` : ''} | VAT: ${c.deductibleVat.toFixed(2)} PLN`
        );
      }
    }

    const dataUri = doc.output('datauristring');
    pdfBase64 = dataUri.split(',')[1] || '';
  } catch (pdfErr) {
    console.warn('Failed to generate Accountant Brief PDF:', pdfErr);
  }

  return {
    txt: txtLines.join('\r\n'),
    html: htmlContent,
    pdfBase64
  };
};

/**
 * Generates human-readable PDF companions for JPK_V7M and JPK_EWP / JPK_PKPIR XML files
 * so accountants whose software/computers don't open raw XML can inspect and print the full JPK declaration & ledger rows.
 */
export const generateJpkCompanionPdf = ({
  monthStr,
  year,
  monthInvs = [],
  monthExps = [],
  allYearInvs = [],
  allYearExps = [],
  settings = {},
  jpkV7mSummary = null,
  jpkLedgerSummary = null,
  lang = 'pl'
}) => {
  const isEn = lang === 'en';
  const isRyczalt = settings?.taxScheme === 'ryczalt';
  const companyName = settings?.companyName || 'JDG';
  const nip = String(settings?.nip || '').replace(/\D/g, '') || '—';

  let v7mPdfBase64 = '';
  let ledgerPdfBase64 = '';

  // 1. JPK_V7M Human-Readable PDF Companion
  try {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    let y = 16;
    const ensureSpace = (need = 10) => {
      if (y + need > 280) {
        doc.addPage();
        y = 16;
      }
    };

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      normalizePl(isEn ? `OFFICIAL JPK_V7M (3) VAT DECLARATION & REGISTRY — ${monthStr}` : `DEKLARACJA I EWIDENCJA JPK_V7M (3) — OKRES ${monthStr}`),
      14,
      y
    );
    y += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      normalizePl(`${companyName} | NIP: ${nip} | Schema: JPK_V7M (3) v1-0E | ${isEn ? 'Human-readable PDF mirror of XML' : 'Wizualizacja PDF pliku XML JPK_V7M'}`),
      14,
      y
    );
    y += 4;
    doc.setDrawColor(203, 213, 225);
    doc.line(14, y, 196, y);
    y += 7;

    if (jpkV7mSummary) {
      doc.setFillColor(241, 245, 249);
      doc.rect(14, y - 4.5, 182, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 64, 175);
      doc.text(normalizePl(isEn ? '1. VAT DECLARATION SUMMARY (POZYCJE DEKLARACJI)' : '1. PODSUMOWANIE DEKLARACJI VAT-7 (POZYCJE JPK_V7M)'), 16, y);
      y += 6.5;

      const summaryRows = [
        [isEn ? 'Sales Invoices Count (LiczbaWierszySprzedazy)' : 'Liczba wierszy sprzedazy (LiczbaWierszySprzedazy)', `${jpkV7mSummary.salesCount || 0}`],
        [isEn ? 'Purchase/Cost Invoices Count (LiczbaWierszyZakupow)' : 'Liczba wierszy zakupow (LiczbaWierszyZakupow)', `${jpkV7mSummary.purchaseCount || 0}`],
        [isEn ? 'Reverse-Charge / Import of Services (K_27..K_30)' : 'Import uslug / Odwrotne obciazenie (K_27..K_30)', `${jpkV7mSummary.reverseChargeCount || 0} doc(s)`],
        [isEn ? 'Total Output VAT Due (PodatekNalezny P_38)' : 'Razem podatek nalezny (PodatekNalezny P_38)', `${Number(jpkV7mSummary.vatNalezny || 0).toFixed(2)} PLN`],
        [isEn ? 'Total Deductible Input VAT (PodatekNaliczony P_48)' : 'Razem podatek naliczony (PodatekNaliczony P_48)', `${Number(jpkV7mSummary.vatNaliczony || 0).toFixed(2)} PLN`],
        [isEn ? 'VAT Payable to Tax Office (P_51)' : 'Kwota podatku podlegajaca wplacie do US (P_51)', `${jpkV7mSummary.vatToPay || 0} PLN`],
        [isEn ? 'Excess Input VAT Carry-Forward (P_62)' : 'Nadwyzka podatku naliczonego do przeniesienia (P_62)', `${jpkV7mSummary.vatExcess || 0} PLN`]
      ];
      for (const [k, v] of summaryRows) {
        ensureSpace(6);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(51, 65, 85);
        doc.text(normalizePl(k), 16, y);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        doc.text(normalizePl(v), 125, y);
        y += 5.2;
      }
      y += 3;
    }

    // Sales rows table
    ensureSpace(14);
    doc.setFillColor(241, 245, 249);
    doc.rect(14, y - 4.5, 182, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 64, 175);
    doc.text(normalizePl(isEn ? `2. SALES REGISTRY (SprzedazWiersz — ${monthInvs.length})` : `2. EWIDENCJA SPRZEDAZY VAT (SprzedazWiersz — ${monthInvs.length})`), 16, y);
    y += 6.5;

    doc.setFontSize(7.8);
    for (let i = 0; i < monthInvs.length; i++) {
      const inv = monthInvs[i];
      ensureSpace(6);
      const net = Number(inv.summaryPln?.net ?? inv.summary?.net ?? inv.netAmount ?? 0).toFixed(2);
      const vat = Number(inv.summaryPln?.vat ?? inv.summary?.vat ?? inv.vatAmount ?? 0).toFixed(2);
      const buyer = inv.buyer?.name || inv.buyerName || 'Contrahent';
      const line = `${i + 1}. [${normalizeDateToYmd(inv.issueDate)}] ${inv.invoiceNumber || 'FV'} | ${buyer.slice(0, 36)} | Net: ${net} PLN | VAT: ${vat} PLN`;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(normalizePl(line), 16, y);
      y += 4.8;
    }
    if (monthInvs.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.text(normalizePl(isEn ? 'No sales entries in this period.' : 'Brak wpisow sprzedazy w tym okresie.'), 16, y);
      y += 5;
    }
    y += 3;

    // Purchase rows table
    ensureSpace(14);
    doc.setFillColor(241, 245, 249);
    doc.rect(14, y - 4.5, 182, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 64, 175);
    doc.text(normalizePl(isEn ? `3. PURCHASE & REVERSE-CHARGE REGISTRY (ZakupWiersz — ${monthExps.length})` : `3. EWIDENCJA ZAKUPOW VAT I IMPORTU USLUG (ZakupWiersz — ${monthExps.length})`), 16, y);
    y += 6.5;

    doc.setFontSize(7.8);
    for (let i = 0; i < monthExps.length; i++) {
      const exp = monthExps[i];
      ensureSpace(6);
      const eff = getEffectiveExpenseTaxAmounts(exp, settings);
      const seller = exp.seller?.name || exp.sellerName || exp.vendor || 'Supplier';
      const num = exp.invoiceNumber || exp.invoice_num || `COST-${i + 1}`;
      const rcTag = eff.isReverseCharge ? ' [Reverse-Charge K_28/K_43]' : '';
      const line = `${i + 1}. [${normalizeDateToYmd(exp.issueDate || exp.date_issued)}] ${num} | ${seller.slice(0, 32)} | Net: ${Number(eff.rawNetPln || 0).toFixed(2)} | Ded.VAT: ${Number(eff.vatPln || 0).toFixed(2)} PLN${rcTag}`;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(normalizePl(line), 16, y);
      y += 4.8;
    }

    v7mPdfBase64 = (doc.output('datauristring').split(',')[1]) || '';
  } catch (e) {
    console.warn('Failed to build JPK_V7M PDF companion:', e);
  }

  // 2. JPK_EWP (4) or JPK_PKPIR (3) Human-Readable PDF Companion
  try {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    let y = 16;
    const ensureSpace = (need = 10) => {
      if (y + need > 280) {
        doc.addPage();
        y = 16;
      }
    };

    const title = isRyczalt
      ? (isEn ? `OFFICIAL JPK_EWP (4) RYCZALT REVENUE LEDGER — YEAR ${year}` : `EWIDENCJA PRZYCHODOW RYCZALTU JPK_EWP (4) — ROK ${year}`)
      : (isEn ? `OFFICIAL JPK_PKPIR (3) TAX REVENUE & EXPENSE LEDGER — YEAR ${year}` : `PODATKOWA KSIEGA PRZYCHODOW I ROZCHODOW JPK_PKPIR (3) — ROK ${year}`);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(normalizePl(title), 14, y);
    y += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      normalizePl(`${companyName} | NIP: ${nip} | ${isEn ? 'Human-readable PDF mirror of XML ledger' : 'Wizualizacja PDF urzedowego pliku XML'}`),
      14,
      y
    );
    y += 4;
    doc.setDrawColor(203, 213, 225);
    doc.line(14, y, 196, y);
    y += 7;

    if (jpkLedgerSummary) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(30, 64, 175);
      doc.text(
        normalizePl(
          isRyczalt
            ? `Schema: ${jpkLedgerSummary.schema} | Rows: ${jpkLedgerSummary.rowsCount} | Total Revenue: ${Number(jpkLedgerSummary.totalRevenue || 0).toFixed(2)} PLN`
            : `Schema: ${jpkLedgerSummary.schema} | Rows: ${jpkLedgerSummary.rowsCount} | Revenue: ${Number(jpkLedgerSummary.totalRevenue || 0).toFixed(2)} PLN | KUP Costs: ${Number(jpkLedgerSummary.totalCostsKup || 0).toFixed(2)} PLN | Profit: ${Number(jpkLedgerSummary.taxableIncome || 0).toFixed(2)} PLN`
        ),
        14,
        y
      );
      y += 7;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(15, 23, 42);
    const yearRefEnd = `${year}-12-31`;
    for (let i = 0; i < allYearInvs.length; i++) {
      const inv = allYearInvs[i];
      const pitDate = getPitRevenueDateYmd(inv, settings, yearRefEnd);
      if (!pitDate || !pitDate.startsWith(`${year}-`)) continue;
      ensureSpace(5.5);
      const net = Number(inv.summaryPln?.net ?? inv.summary?.net ?? inv.netAmount ?? 0).toFixed(2);
      const buyer = inv.buyer?.name || inv.buyerName || 'Contrahent';
      doc.text(normalizePl(`[REVENUE] ${pitDate} | ${inv.invoiceNumber || 'FV'} | ${buyer.slice(0, 38)} | +${net} PLN`), 14, y);
      y += 4.6;
    }

    if (!isRyczalt) {
      for (let i = 0; i < allYearExps.length; i++) {
        const exp = allYearExps[i];
        const pitExpDate = getPitExpenseDateYmd(exp, settings);
        if (!pitExpDate || !pitExpDate.startsWith(`${year}-`)) continue;
        ensureSpace(5.5);
        const eff = getEffectiveExpenseTaxAmounts(exp, settings);
        const seller = exp.seller?.name || exp.sellerName || exp.vendor || 'Supplier';
        const num = exp.invoiceNumber || exp.invoice_num || `COST-${i + 1}`;
        doc.text(normalizePl(`[KUP COST] ${pitExpDate} | ${num} | ${seller.slice(0, 38)} | -${Number(eff.netPln || 0).toFixed(2)} PLN`), 14, y);
        y += 4.6;
      }
    }

    ledgerPdfBase64 = (doc.output('datauristring').split(',')[1]) || '';
  } catch (e) {
    console.warn('Failed to build JPK Ledger PDF companion:', e);
  }

  return { v7mPdfBase64, ledgerPdfBase64 };
};

/**
 * 1-Click "Accountant Pack" ZIP Exporter
 * Respects account language (lang || settings.language) across all filenames, folders, PDFs, HTML/TXT brief, and CSV.
 */
export const exportMonthAccountantZip = async ({
  monthStr, // e.g. "2026-11" or "ANNUAL_2026"
  invoices = [],
  expenses = [],
  settings = {},
  lang = null,
  toast = null,
  returnBase64Only = false
}) => {
  const resolvedLang = lang || settings?.language || 'pl';
  const isEn = resolvedLang === 'en';
  try {
    const targetMonth = monthStr || getWarsawDateParts(new Date()).monthStr;
    const isAnnualPack = String(targetMonth).startsWith('ANNUAL_');
    const yearStr = isAnnualPack ? String(targetMonth).replace('ANNUAL_', '') : targetMonth.split('-')[0];
    const displayPeriod = isAnnualPack
      ? (isEn ? `Annual PIT Full Year ${yearStr}` : `Rozliczenie Roczne PIT ${yearStr}`)
      : targetMonth;

    if (toast && !returnBase64Only) {
      toast.loading(
        isEn
          ? `Preparing categorized accountant package for ${displayPeriod}...`
          : `Przygotowywanie skategoryzowanej paczki dla księgowej za ${displayPeriod}...`
      );
    }

    const zip = new JSZip();
    const filterPrefix = isAnnualPack ? `${yearStr}-` : targetMonth;

    const monthInvs = (Array.isArray(invoices) ? invoices : []).filter(inv =>
      normalizeDateToYmd(inv.saleDate || inv.issueDate).startsWith(filterPrefix)
    );
    const monthExps = (Array.isArray(expenses) ? expenses : []).filter(exp =>
      normalizeDateToYmd(exp.issueDate || exp.date_issued).startsWith(filterPrefix)
    );

    const salesFolder = zip.folder(isEn ? '01_Sales_Invoices' : '01_Faktury_Sprzedazy');
    const costsRootFolder = zip.folder(isEn ? '02_Cost_Invoices_By_Category' : '02_Faktury_Kosztowe_Wg_Kategorii');
    const ksefXmlFolder = zip.folder(isEn ? '03_KSeF_Structured_XML' : '03_Pliki_KSeF_XML');
    const jpkXmlFolder = zip.folder(isEn ? '04_Official_JPK_Declarations_XML' : '04_Deklaracje_JPK_XML');

    // 1. Add Sales PDFs + optional raw KSeF XMLs
    for (const inv of monthInvs) {
      try {
        const b64 = generateInvoicePdf(inv, settings, resolvedLang);
        if (b64) {
          const fname = generateStandardInvoiceFilename(inv, settings);
          salesFolder.file(fname, b64, { base64: true });
        }
        const rawXml = inv.rawXml || inv.ksefXml || inv.xml;
        if (rawXml && typeof rawXml === 'string') {
          const xmlName = generateStandardInvoiceFilename(inv, settings).replace(/\.pdf$/i, '.xml');
          ksefXmlFolder.file(`Sales_${xmlName}`, rawXml);
        }
      } catch (err) {
        console.error('Error adding sales invoice to zip:', err);
      }
    }

    // 2. Add Cost PDFs organized into Category Subfolders + optional raw KSeF XMLs
    for (const exp of monthExps) {
      try {
        const b64 = generateInvoicePdf(exp, settings, resolvedLang);
        if (b64) {
          const fname = generateStandardInvoiceFilename(exp, settings);
          const catMeta = getCategoryMeta(exp.category || exp.expenseCategory, resolvedLang);
          const subFolderName = isEn ? catMeta.folderEn : catMeta.folderPl;
          costsRootFolder.folder(subFolderName).file(fname, b64, { base64: true });
        }
        const rawXml = exp.rawXml || exp.ksefXml || exp.xml;
        if (rawXml && typeof rawXml === 'string') {
          const xmlName = generateStandardInvoiceFilename(exp, settings).replace(/\.pdf$/i, '.xml');
          ksefXmlFolder.file(`Cost_${xmlName}`, rawXml);
        }
      } catch (err) {
        console.error('Error adding cost invoice to zip:', err);
      }
    }

    // 3. Generate Official JPK_V7M and JPK_EWP / JPK_PKPIR XML files + Human-Readable PDF Companions
    let jpkV7mSummary = null;
    let jpkLedgerSummary = null;
    try {
      const refMonthForV7m = isAnnualPack ? `${yearStr}-12` : targetMonth;
      if (isAnnualPack) {
        // Include all 12 months' JPK_V7M XMLs that have sales or cost activity
        for (let m = 1; m <= 12; m++) {
          const mStr = `${yearStr}-${String(m).padStart(2, '0')}`;
          const mHasDocs = monthInvs.some(inv => normalizeDateToYmd(inv.saleDate || inv.issueDate).startsWith(mStr))
            || monthExps.some(exp => normalizeDateToYmd(exp.issueDate || exp.date_issued).startsWith(mStr));
          if (mHasDocs || m === 12) {
            const mV7m = generateJpkV7mXml({
              monthStr: mStr,
              invoices,
              expenses,
              settings,
              taxOfficeCode: settings?.taxOfficeCode || ''
            });
            if (mV7m?.xml) {
              jpkXmlFolder.file(mV7m.filename, mV7m.xml);
              if (m === 12 || !jpkV7mSummary) jpkV7mSummary = mV7m.summary;
            }
          }
        }
      } else {
        const jpkV7m = generateJpkV7mXml({
          monthStr: targetMonth,
          invoices,
          expenses,
          settings,
          taxOfficeCode: settings?.taxOfficeCode || ''
        });
        if (jpkV7m?.xml) {
          jpkXmlFolder.file(jpkV7m.filename, jpkV7m.xml);
          jpkV7mSummary = jpkV7m.summary;
        }
      }

      const jpkLedger = generateJpkIncomeLedgerXml({
        year: Number(yearStr) || new Date().getFullYear(),
        invoices,
        expenses,
        settings,
        taxOfficeCode: settings?.taxOfficeCode || ''
      });
      if (jpkLedger?.xml) {
        jpkXmlFolder.file(jpkLedger.filename, jpkLedger.xml);
        jpkLedgerSummary = jpkLedger.summary;
      }

      if (!isAnnualPack) {
        const vatUe = generateVatUeXml({
          monthStr: refMonthForV7m,
          invoices,
          expenses,
          settings,
          taxOfficeCode: settings?.taxOfficeCode || ''
        });
        if (vatUe?.hasEuTransactions && vatUe?.xml) {
          jpkXmlFolder.file(vatUe.filename, vatUe.xml);
        }
        // ZUS KEDU omitted: generator is a stub, not valid for PUE ZUS import (re-add once schema-valid)
      }

      // Generate PDF versions of JPK XMLs for accountants whose computers cannot open XML files
      const yearPrefix = String(Number(yearStr) || getWarsawDateParts(new Date()).year);
      const yearRefEnd = `${yearPrefix}-12-31`;
      const allYearInvs = (Array.isArray(invoices) ? invoices : []).filter(inv => {
        const d = getPitRevenueDateYmd(inv, settings, yearRefEnd);
        return d && d.startsWith(`${yearPrefix}-`);
      });
      const allYearExps = (Array.isArray(expenses) ? expenses : []).filter(exp => {
        const d = getPitExpenseDateYmd(exp, settings);
        return d && d.startsWith(`${yearPrefix}-`);
      });
      const jpkPdfs = generateJpkCompanionPdf({
        monthStr: refMonthForV7m,
        year: Number(yearStr) || new Date().getFullYear(),
        monthInvs,
        monthExps,
        allYearInvs,
        allYearExps,
        settings,
        jpkV7mSummary,
        jpkLedgerSummary,
        lang: resolvedLang
      });
      if (!isAnnualPack && jpkPdfs.v7mPdfBase64) {
        jpkXmlFolder.file(`JPK_V7M_${refMonthForV7m.replace('-', '_')}_Readable.pdf`, jpkPdfs.v7mPdfBase64, { base64: true });
      }
      if (jpkPdfs.ledgerPdfBase64 && jpkLedger?.filename) {
        jpkXmlFolder.file(jpkLedger.filename.replace(/\.xml$/i, '_Readable.pdf'), jpkPdfs.ledgerPdfBase64, { base64: true });
      }
    } catch (jpkErr) {
      console.error('Error generating JPK XMLs/PDFs for accountant pack:', jpkErr);
    }

    // 4. Add Accountant Brief & Tax Configuration Sheet (PDF + HTML + TXT) at the root of the ZIP
    const briefDocs = generateAccountantBriefDocs({
      monthStr: isAnnualPack ? `${yearStr}-12` : targetMonth,
      monthInvs,
      monthExps,
      settings,
      jpkV7mSummary,
      lang: resolvedLang
    });
    const cleanMonth = isAnnualPack ? `Annual_PIT_${yearStr}` : targetMonth.replace('-', '_');
    if (briefDocs.pdfBase64) {
      zip.file(
        isEn ? `00_Accountant_Tax_Profile_Brief_${cleanMonth}.pdf` : `00_Karta_Informacyjna_Dla_Ksiegowej_${cleanMonth}.pdf`,
        briefDocs.pdfBase64,
        { base64: true }
      );
    }
    zip.file(
      isEn ? `00_Accountant_Tax_Profile_Brief_${cleanMonth}.html` : `00_Karta_Informacyjna_Dla_Ksiegowej_${cleanMonth}.html`,
      briefDocs.html
    );
    zip.file(
      isEn ? `00_Accountant_Tax_Profile_Brief_${cleanMonth}.txt` : `00_Informacja_Dla_Ksiegowej_${cleanMonth}.txt`,
      briefDocs.txt
    );

    // 5. Add Enhanced Summary CSV
    const csvData = generateAccountantCsv(monthInvs, monthExps, resolvedLang, settings, isAnnualPack ? `ANNUAL_${yearStr}` : targetMonth);
    const csvFilename = isEn
      ? `01_Invoice_and_Tax_Summary_${cleanMonth}.csv`
      : `01_Zestawienie_Faktur_i_Kosztow_${cleanMonth}.csv`;
    zip.file(csvFilename, csvData);

    const zipName = isAnnualPack
      ? (isEn ? `Annual_PIT_Accountant_Pack_${yearStr}.zip` : `Paczka_Roczna_PIT_Dla_Ksiegowej_${yearStr}.zip`)
      : (isEn ? `Accountant_Pack_${cleanMonth}.zip` : `Paczka_Dla_Ksiegowej_${cleanMonth}.zip`);

    if (returnBase64Only) {
      const zipBase64 = await zip.generateAsync({ type: 'base64' });
      return {
        zipBase64,
        zipName,
        targetMonth,
        salesCount: monthInvs.length,
        costsCount: monthExps.length
      };
    }

    // Generate ZIP blob & trigger download
    const content = await zip.generateAsync({ type: 'blob' });

    const url = URL.createObjectURL(content);
    const link = document.createElement('a');
    link.href = url;
    link.download = zipName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    if (toast) {
      toast.dismiss();
      toast.success(
        isEn
          ? `Downloaded accountant package for ${displayPeriod} (${monthInvs.length + monthExps.length} categorized docs + Tax Brief + JPK + CSV)`
          : `Pobrano paczkę dla księgowej za ${displayPeriod} (${monthInvs.length + monthExps.length} dok. w kategoriach + Karta Podatkowa + JPK + CSV)`
      );
    }
  } catch (err) {
    console.error('Accountant pack export failed:', err);
    if (toast && !returnBase64Only) {
      toast.dismiss();
      toast.error(isEn ? 'Failed to generate ZIP pack' : 'Błąd podczas generowania paczki ZIP');
    }
    if (returnBase64Only) throw err;
  }
};

/**
 * 1-Click Email Accountant Pack (ZIP) directly from inside the app
 */
export const emailMonthAccountantZip = async ({
  monthStr,
  invoices = [],
  expenses = [],
  settings = {},
  lang = null,
  toast = null,
  recipientEmail = '',
  onSaveAccountantEmail = null
}) => {
  const resolvedLang = lang || settings?.language || 'pl';
  const isEn = resolvedLang === 'en';
  const targetMonth = monthStr || getWarsawDateParts(new Date()).monthStr;
  const accName = settings?.accountantName || settings?.accountantContact || (isEn ? 'Accountant' : 'Księgowy');

  let finalEmail = String(recipientEmail || settings?.accountantEmail || '').trim();
  if (!finalEmail) {
    if (toast) {
      toast.error(isEn ? 'Please specify an accountant email address.' : 'Podaj adres e-mail księgowego.');
    }
    return false;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalEmail)) {
    if (toast) {
      toast.error(isEn ? 'Please enter a valid email address.' : 'Podaj prawidłowy adres e-mail.');
    }
    return false;
  }

  try {
    if (toast) {
      toast.loading(
        isEn
          ? `Building & emailing ${targetMonth} Accountant Pack (.zip) to ${accName} (${finalEmail})...`
          : `Generowanie i wysyłanie paczki (.zip) za ${targetMonth} do: ${accName} (${finalEmail})...`
      );
    }

    const pack = await exportMonthAccountantZip({
      monthStr: targetMonth,
      invoices,
      expenses,
      settings: { ...settings, accountantEmail: finalEmail },
      lang: resolvedLang,
      returnBase64Only: true
    });

    // Session cookie identifies the user; a stale/default X-User-Username would be rejected as a workspace mismatch
    const res = await fetch(`${API_BASE_URL}/api/email-accountant-zip`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        monthStr: targetMonth,
        zipBase64: pack.zipBase64,
        zipName: pack.zipName,
        recipientEmail: finalEmail,
        accountantName: accName,
        saveEmailToSettings: true,
        summary: {
          salesCount: pack.salesCount,
          costsCount: pack.costsCount
        }
      })
    });

    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.error || 'Failed to send email');
    }

    if (typeof onSaveAccountantEmail === 'function' && finalEmail !== settings?.accountantEmail) {
      onSaveAccountantEmail(finalEmail);
    }

    if (toast) {
      toast.dismiss();
      toast.success(
        isEn
          ? `Emailed ${pack.zipName} directly to ${accName} (${finalEmail})!`
          : `Wysłano ${pack.zipName} bezpośrednio do: ${accName} (${finalEmail})!`
      );
    }
    return true;
  } catch (err) {
    console.error('Failed to email accountant ZIP:', err);
    if (toast) {
      toast.dismiss();
      toast.error(
        isEn
          ? `Failed to email ZIP: ${err.message}`
          : `Nie udało się wysłać paczki ZIP: ${err.message}`
      );
    }
    return false;
  }
};
