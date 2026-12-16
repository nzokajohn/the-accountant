/**
 * Official Ministry of Finance KSeF FA(3) XML Generator
 * Validated against http://crd.gov.pl/wzor/2025/06/25/13775/ (FA (3) 1-0E).
 */

import { escapeXml, normalizeVatRate, isValidKsefReferenceNumber } from './ksefUtils.js';
import { getWarsawDateParts } from './taxBaseline.js';

const EU_VAT_PREFIXES = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'ES', 'FI', 'FR', 'HR',
  'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'RO', 'SE', 'SI', 'SK', 'XI'
]);

const generateUuid = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

const formatAmount = (val, decimals = 2) => {
  const num = Number(val);
  if (Number.isNaN(num)) return (0).toFixed(decimals);
  const normalized = Object.is(num, -0) ? 0 : num;
  const factor = 10 ** decimals;
  const rounded = Math.round((normalized + Math.sign(normalized) * 1e-11) * factor) / factor;
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(decimals);
};

const COUNTRY_NAME_TO_ISO = {
  POLSKA: 'PL', POLAND: 'PL',
  NIEMCY: 'DE', GERMANY: 'DE', DEUTSCHLAND: 'DE',
  FRANCJA: 'FR', FRANCE: 'FR',
  HISZPANIA: 'ES', SPAIN: 'ES',
  WLOCHY: 'IT', 'WŁOCHY': 'IT', ITALY: 'IT',
  HOLANDIA: 'NL', NIDERLANDY: 'NL', NETHERLANDS: 'NL',
  BELGIA: 'BE', BELGIUM: 'BE',
  AUSTRIA: 'AT',
  CZECHY: 'CZ', 'CZECH REPUBLIC': 'CZ', CZECHIA: 'CZ',
  SLOWACJA: 'SK', 'SŁOWACJA': 'SK', SLOVAKIA: 'SK',
  IRLANDIA: 'IE', IRELAND: 'IE',
  SZWECJA: 'SE', SWEDEN: 'SE',
  DANIA: 'DK', DENMARK: 'DK',
  FINLANDIA: 'FI', FINLAND: 'FI',
  PORTUGALIA: 'PT', PORTUGAL: 'PT',
  GRECJA: 'EL', GREECE: 'EL',
  WEGRY: 'HU', 'WĘGRY': 'HU', HUNGARY: 'HU',
  RUMUNIA: 'RO', ROMANIA: 'RO',
  BULGARIA: 'BG', 'BUŁGARIA': 'BG',
  CHORWACJA: 'HR', CROATIA: 'HR',
  LITWA: 'LT', LITHUANIA: 'LT',
  LOTWA: 'LV', 'ŁOTWA': 'LV', LATVIA: 'LV',
  ESTONIA: 'EE',
  LUKSEMBURG: 'LU', LUXEMBOURG: 'LU',
  CYPR: 'CY', CYPRUS: 'CY',
  MALTA: 'MT',
  SLOWENIA: 'SI', 'SŁOWENIA': 'SI', SLOVENIA: 'SI',
  'WIELKA BRYTANIA': 'GB', 'UNITED KINGDOM': 'GB', UK: 'GB',
  USA: 'US', 'UNITED STATES': 'US', 'STANY ZJEDNOCZONE': 'US',
  SZWAJCARIA: 'CH', SWITZERLAND: 'CH',
  NORWEGIA: 'NO', NORWAY: 'NO',
  UKRAINA: 'UA', UKRAINE: 'UA',
  KANADA: 'CA', CANADA: 'CA',
  AUSTRALIA: 'AU',
  JAPONIA: 'JP', JAPAN: 'JP'
};

function parseBuyerIdentity(buyer = {}) {
  const rawTaxId = String(buyer?.nip || buyer?.vatId || buyer?.taxId || '').trim().replace(/[\s-]/g, '').toUpperCase();
  const explicitCountry = String(buyer?.countryCode || buyer?.country || '').trim().toUpperCase();
  const mappedCountry = COUNTRY_NAME_TO_ISO[explicitCountry] || (/^[A-Z]{2}$/.test(explicitCountry) ? explicitCountry : '');
  const countryIso = mappedCountry === 'GR' ? 'EL' : mappedCountry;

  if (!rawTaxId) {
    return { idXml: '<BrakID>1</BrakID>', countryCode: countryIso === 'EL' ? 'GR' : (countryIso || 'PL') };
  }

  const prefixMatch = rawTaxId.match(/^([A-Z]{2})([A-Z0-9]+)$/);
  if (prefixMatch) {
    const pfx = prefixMatch[1] === 'GR' ? 'EL' : prefixMatch[1];
    const rest = prefixMatch[2];
    if (pfx === 'PL' && /^\d{10}$/.test(rest)) {
      return { idXml: `<NIP>${escapeXml(rest)}</NIP>`, countryCode: 'PL', cleanPlNip: rest };
    }
    if (EU_VAT_PREFIXES.has(pfx)) {
      return {
        idXml: `<KodUE>${escapeXml(pfx)}</KodUE><NrVatUE>${escapeXml(rest)}</NrVatUE>`,
        countryCode: pfx === 'EL' ? 'GR' : (pfx === 'XI' ? 'GB' : pfx)
      };
    }
    return {
      idXml: `<KodKraju>${escapeXml(pfx === 'EL' ? 'GR' : pfx)}</KodKraju><NrID>${escapeXml(rest)}</NrID>`,
      countryCode: pfx === 'EL' ? 'GR' : pfx
    };
  }

  const digitsOnly = rawTaxId.replace(/\D/g, '');
  if ((!countryIso || countryIso === 'PL') && /^\d{10}$/.test(digitsOnly)) {
    return { idXml: `<NIP>${escapeXml(digitsOnly)}</NIP>`, countryCode: 'PL', cleanPlNip: digitsOnly };
  }

  if (countryIso && EU_VAT_PREFIXES.has(countryIso)) {
    return {
      idXml: `<KodUE>${escapeXml(countryIso)}</KodUE><NrVatUE>${escapeXml(rawTaxId)}</NrVatUE>`,
      countryCode: countryIso === 'EL' ? 'GR' : (countryIso === 'XI' ? 'GB' : countryIso)
    };
  }

  const nonEuCode = countryIso === 'EL' ? 'GR' : countryIso;
  return {
    idXml: `${nonEuCode ? `<KodKraju>${escapeXml(nonEuCode)}</KodKraju>` : ''}<NrID>${escapeXml(rawTaxId)}</NrID>`,
    countryCode: nonEuCode || 'PL'
  };
}

function normalizeBankNrRb(rawIban) {
  const clean = String(rawIban || '').replace(/[\s-]/g, '').toUpperCase();
  if (!clean) return '';
  // FA(3) TNrRB accepts 10..34 alphanumeric chars; preserve foreign IBAN prefixes (P2-14)
  if (/^[A-Z0-9]{10,34}$/.test(clean)) {
    return clean;
  }
  return '';
}

export const generateKsefXml = (inv = {}, settings = {}) => {
  const warsawToday = getWarsawDateParts(new Date()).ymd;
  const invoiceNumber = String(inv.invoiceNumber || '').trim() || 'FV/1';
  const issueDate = inv.issueDate || warsawToday;
  const saleDate = inv.saleDate || issueDate;
  const dueDate = inv.dueDate || issueDate;
  const currency = String(inv.currency || 'PLN').trim().toUpperCase();
  const isGrossMode = inv.calculationMode === 'gross' || inv.calculationMode === 'brutto' || inv.priceMode === 'brutto';

  const cleanAddressL1 = (addr) => {
    if (!addr) return '';
    return String(addr)
      .replace(/,\s*(Poland|Polska)\s*$/i, '')
      .replace(/,\s*$/g, '')
      .trim()
      .slice(0, 512);
  };

  const sellerNip = String(settings?.nip || '').replace(/\D/g, '');
  const sellerName = (settings?.companyName || [settings?.firstName, settings?.lastName].filter(Boolean).join(' ') || 'Podatnik').slice(0, 512);
  // Polish address order as on paper invoices: "ul. Prosta 10, 00-850 Warszawa".
  const sellerAddressL1 = cleanAddressL1([settings?.street, [settings?.postalCode, settings?.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')) || 'Polska';

  const buyerObj = typeof inv.buyer === 'object' && inv.buyer !== null
    ? inv.buyer
    : { name: inv.buyer || inv.buyerName || '', nip: inv.buyerNip || '', address: inv.buyerAddress || '' };
  const buyerName = String(buyerObj.name || '').trim().slice(0, 512);
  const buyerIdentity = parseBuyerIdentity(buyerObj);

  if (sellerNip && buyerIdentity.cleanPlNip && sellerNip === buyerIdentity.cleanPlNip) {
    throw new Error('Walidacja KSeF: NIP nabywcy nie może być tożsamy z NIP sprzedawcy (KSeF zabrania samofakturowania na ten sam NIP).');
  }

  const buyerAddressL1 = cleanAddressL1(buyerObj.address || '') || 'Adres nieokreślony';
  const buyerCountryCode = buyerIdentity.countryCode || 'PL';

  const formattedNrRb = normalizeBankNrRb(inv.bankAccount || settings?.bankAccount || '');
  const swift = String(inv.swift || settings?.swift || '').trim().toUpperCase();
  const bankName = String(inv.bankName || settings?.bankName || '').trim().slice(0, 128);

  let paymentCode = '6';
  const methodLower = String(inv.paymentMethod || '').toLowerCase();
  if (methodLower.includes('cash') || methodLower.includes('gotów') || methodLower.includes('gotow')) {
    paymentCode = '1';
  } else if (methodLower.includes('card') || methodLower.includes('kart')) {
    paymentCode = '2';
  } else if (methodLower.includes('blik') || methodLower.includes('mobil')) {
    paymentCode = '7';
  }

  const isSellerExempt = settings?.vatStatus === 'exempt' || settings?.vatPayer === false || Boolean(inv.vatExempt);
  const isForeign = currency !== 'PLN';
  const rawRate = Number(inv.exchangeRate);
  const impliedPlnRatio = (inv.summaryPln?.gross && inv.summary?.gross && Number(inv.summary.gross) !== 0)
    ? Math.abs(Number(inv.summaryPln.gross) / Number(inv.summary.gross))
    : 0;
  const exchangeRate = isForeign
    ? (rawRate > 0 ? rawRate : (impliedPlnRatio > 0 && Math.abs(impliedPlnRatio - 1) > 0.0001 ? impliedPlnRatio : 0))
    : 1;

  if (isForeign && !(exchangeRate > 0)) {
    throw new Error(`Brak kursu waluty NBP (T-1) dla faktury walutowej (${currency}). Pobierz kurs NBP przed wysyłką do KSeF.`);
  }

  const baseItems = Array.isArray(inv.items) && inv.items.length > 0
    ? inv.items
    : [{ name: 'Usługa', qty: 1, unit: 'szt.', netPrice: inv.summary?.net || 0, vatRate: isSellerExempt ? 'zw' : '23%' }];

  const combinedItems = (inv.isCorrection && Array.isArray(inv.beforeItems) && inv.beforeItems.length > 0 && !baseItems.some(i => i?.isBeforeState || i?.stanPrzed))
    ? [
        ...inv.beforeItems.map(it => ({ ...it, isBeforeState: true })),
        ...baseItems
      ]
    : baseItems;

  const buckets = {
    P_13_1: 0, P_14_1: 0,
    P_13_2: 0, P_14_2: 0,
    P_13_3: 0, P_14_3: 0,
    P_13_4: 0, P_14_4: 0,
    P_13_6_1: 0,
    P_13_6_2: 0,
    P_13_6_3: 0,
    P_13_7: 0,
    P_13_8: 0,
    P_13_9: 0,
    P_13_10: 0
  };

  let hasAnyExemptLine = false;
  let hasAnyReverseChargeLine = Boolean(inv.reverseCharge);
  let hasAnyZal15OrMpp = Boolean(inv.splitPayment || inv.mpp || inv.zalacznik15);
  let computedGrossSum = 0;

  const itemsXml = combinedItems.map((item, idx) => {
    const isBefore = Boolean(item.isBeforeState || item.stanPrzed);
    const sign = isBefore ? -1 : 1;
    const qty = Number(item.qty ?? 1);
    const rateInfo = normalizeVatRate(item.vatRate ?? (isSellerExempt ? 'zw' : '23%'), {
      vatExempt: Boolean(item.vatExempt || (isSellerExempt && !item.vatRate)),
      reverseCharge: Boolean(item.reverseCharge)
    });

    if (rateInfo.isExempt) hasAnyExemptLine = true;
    // Art. 106e ust. 1 pkt 18: "odwrotne obciążenie" also when the buyer settles tax on an art. 28b service (np II)
    if (rateInfo.isReverseCharge || rateInfo.p12 === 'np II') hasAnyReverseChargeLine = true;
    const itemZal15 = Boolean(item.zalacznik15 || item.mpp || item.procedure === 'MPP');
    if (itemZal15) hasAnyZal15OrMpp = true;

    const rowGrossMode = isGrossMode || item.calculationMode === 'gross' || item.calculationMode === 'brutto';
    const rawEnteredPrice = Number(item.netPrice ?? item.unitPrice ?? 0);
    const rawUnitNet = rowGrossMode
      ? (rateInfo.numericRate > 0 ? rawEnteredPrice / (1 + rateInfo.numericRate) : rawEnteredPrice)
      : rawEnteredPrice;
    const rawUnitGross = Number(item.grossPrice ?? item.grossUnitPrice ?? (rowGrossMode ? rawEnteredPrice : rawUnitNet * (1 + rateInfo.numericRate)));

    const discountPct = Number(item.discount || 0);
    const explicitDiscountAmt = Number(item.discountAmount ?? item.rabat ?? 0);
    const discountAmount = explicitDiscountAmt > 0
      ? explicitDiscountAmt
      : (discountPct > 0
        ? Math.round(Math.abs(qty) * (rowGrossMode ? Math.abs(rawUnitGross) : Math.abs(rawUnitNet)) * (discountPct / 100) * 100) / 100
        : 0);

    let lineNet;
    let lineVat;
    let lineGross;

    if (item.values?.net !== undefined && item.values?.gross !== undefined) {
      lineNet = Number(item.values.net);
      lineVat = Number(item.values.vat ?? 0);
      lineGross = Number(item.values.gross);
    } else if (rowGrossMode) {
      lineGross = Math.round((qty * rawUnitGross - Math.sign(qty || 1) * discountAmount) * 100) / 100;
      lineNet = rateInfo.numericRate > 0 ? Math.round((lineGross / (1 + rateInfo.numericRate)) * 100) / 100 : lineGross;
      lineVat = Math.round((lineGross - lineNet) * 100) / 100;
    } else {
      lineNet = Math.round((qty * rawUnitNet - Math.sign(qty || 1) * discountAmount) * 100) / 100;
      lineVat = Math.round(lineNet * rateInfo.numericRate * 100) / 100;
      lineGross = Math.round((lineNet + lineVat) * 100) / 100;
    }

    buckets[rateInfo.faNetField] = Math.round(((buckets[rateInfo.faNetField] || 0) + sign * lineNet) * 100) / 100;
    if (rateInfo.faVatField) {
      buckets[rateInfo.faVatField] = Math.round(((buckets[rateInfo.faVatField] || 0) + sign * lineVat) * 100) / 100;
    }
    computedGrossSum = Math.round((computedGrossSum + sign * lineGross) * 100) / 100;

    const uuid = generateUuid();
    const unit = String(item.unit || 'szt.').slice(0, 50);

    const priceXml = rowGrossMode
      ? `<P_9B>${formatAmount(Math.abs(rawUnitGross), 4)}</P_9B>`
      : `<P_9A>${formatAmount(Math.abs(rawUnitNet), 4)}</P_9A>`;
    const discountXml = discountAmount > 0 ? `<P_10>${formatAmount(discountAmount, 2)}</P_10>` : '';
    const valueXml = rowGrossMode
      ? `<P_11A>${formatAmount(isBefore ? Math.abs(lineGross) : lineGross, 2)}</P_11A>`
      : `<P_11>${formatAmount(isBefore ? Math.abs(lineNet) : lineNet, 2)}</P_11>`;
    const zal15Xml = itemZal15 ? '<P_12_Zal_15>1</P_12_Zal_15>' : '';
    const gtuXml = item.gtu && /^GTU_(0[1-9]|1[0-3])$/.test(String(item.gtu)) ? `<GTU>${escapeXml(item.gtu)}</GTU>` : '';
    const kursXml = isForeign && exchangeRate > 0 ? `<KursWaluty>${formatAmount(exchangeRate, 4)}</KursWaluty>` : '';
    const stanPrzedXml = isBefore ? '<StanPrzed>1</StanPrzed>' : '';

    return (
      `<FaWiersz>` +
      `<NrWierszaFa>${idx + 1}</NrWierszaFa>` +
      `<UU_ID>${uuid}</UU_ID>` +
      `<P_7>${escapeXml((item.name || 'Usługa').slice(0, 512))}</P_7>` +
      `<P_8A>${escapeXml(unit)}</P_8A>` +
      `<P_8B>${formatAmount(isBefore ? Math.abs(qty) : qty, 6)}</P_8B>` +
      priceXml +
      discountXml +
      valueXml +
      `<P_12>${escapeXml(rateInfo.p12)}</P_12>` +
      zal15Xml +
      gtuXml +
      kursXml +
      stanPrzedXml +
      `</FaWiersz>`
    );
  }).join('');

  const totalGross = computedGrossSum;
  const totalGrossPln = isForeign ? Math.round(Math.abs(totalGross) * exchangeRate * 100) / 100 : Math.abs(totalGross);

  // MPP mandatory when gross exceeds 15,000 PLN and any Załącznik 15 / MPP item applies (Art. 106e ust. 1 pkt 18a VAT: P1-10)
  const p18aVal = (totalGrossPln > 15000 && hasAnyZal15OrMpp) || inv.forceSplitPayment ? '1' : '2';
  const p18Val = hasAnyReverseChargeLine ? '1' : '2';
  const pmMarzyXml = inv.isVatMargin
    ? '<PMarzy><P_PMarzy>1</P_PMarzy><P_PMarzy_3_1>1</P_PMarzy_3_1></PMarzy>'
    : '<PMarzy><P_PMarzyN>1</P_PMarzyN></PMarzy>';

  const exemptionBasis = String(
    inv.vatExemptionBasis ||
    settings?.vatExemptionBasis ||
    'Art. 113 ust. 1 i 9 ustawy z dnia 11 marca 2004 r. o podatku od towarów i usług'
  ).trim().slice(0, 256);
  const zwolnienieXml = hasAnyExemptLine
    ? `<Zwolnienie><P_19>1</P_19><P_19A>${escapeXml(exemptionBasis)}</P_19A></Zwolnienie>`
    : `<Zwolnienie><P_19N>1</P_19N></Zwolnienie>`;

  const emitTaxPair = (netKey, vatKey, vatWKey) => {
    const nVal = buckets[netKey] || 0;
    const vVal = buckets[vatKey] || 0;
    if (nVal === 0 && vVal === 0) return '';
    return (
      `<${netKey}>${formatAmount(nVal, 2)}</${netKey}>` +
      `<${vatKey}>${formatAmount(vVal, 2)}</${vatKey}>` +
      (isForeign && exchangeRate > 0 ? `<${vatWKey}>${formatAmount(vVal * exchangeRate, 2)}</${vatWKey}>` : '')
    );
  };
  const emitSingleNet = (netKey) => {
    const nVal = buckets[netKey] || 0;
    return nVal !== 0 ? `<${netKey}>${formatAmount(nVal, 2)}</${netKey}>` : '';
  };

  let taxSummaryXml =
    emitTaxPair('P_13_1', 'P_14_1', 'P_14_1W') +
    emitTaxPair('P_13_2', 'P_14_2', 'P_14_2W') +
    emitTaxPair('P_13_3', 'P_14_3', 'P_14_3W') +
    emitTaxPair('P_13_4', 'P_14_4', 'P_14_4W') +
    emitSingleNet('P_13_6_1') +
    emitSingleNet('P_13_6_2') +
    emitSingleNet('P_13_6_3') +
    emitSingleNet('P_13_7') +
    emitSingleNet('P_13_8') +
    emitSingleNet('P_13_9') +
    emitSingleNet('P_13_10');

  if (!taxSummaryXml && totalGross === 0) {
    taxSummaryXml = hasAnyExemptLine ? '<P_13_7>0.00</P_13_7>' : '<P_13_1>0.00</P_13_1><P_14_1>0.00</P_14_1>';
  }

  let correctionXml = '';
  if (inv.isCorrection) {
    const origIssueDate = inv.correctedIssueDate || inv.originalIssueDate || issueDate;
    const origNum = String(inv.correctedInvoiceNumber || inv.originalInvoiceNumber || 'FV/ORIG').trim().slice(0, 256);
    const origKsef = String(inv.correctedKsefNumber || inv.correctedKsefId || '').trim();
    const ksefChoiceXml = isValidKsefReferenceNumber(origKsef)
      ? `<NrKSeF>1</NrKSeF><NrKSeFFaKorygowanej>${escapeXml(origKsef)}</NrKSeFFaKorygowanej>`
      : `<NrKSeFN>1</NrKSeFN>`;
    correctionXml =
      `<PrzyczynaKorekty>${escapeXml(String(inv.correctionReason || 'Korekta faktury').slice(0, 256))}</PrzyczynaKorekty>` +
      `<DaneFaKorygowanej>` +
      `<DataWystFaKorygowanej>${escapeXml(origIssueDate)}</DataWystFaKorygowanej>` +
      `<NrFaKorygowanej>${escapeXml(origNum)}</NrFaKorygowanej>` +
      ksefChoiceXml +
      `</DaneFaKorygowanej>`;
  }

  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const swiftValid = /^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(swift) ? swift : '';

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">` +
    `<Naglowek>` +
    `<KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</KodFormularza>` +
    `<WariantFormularza>3</WariantFormularza>` +
    `<DataWytworzeniaFa>${nowIso}</DataWytworzeniaFa>` +
    `<SystemInfo>The Accountant</SystemInfo>` +
    `</Naglowek>` +
    `<Podmiot1>` +
    `<PrefiksPodatnika>PL</PrefiksPodatnika>` +
    `<DaneIdentyfikacyjne>` +
    `<NIP>${escapeXml(sellerNip)}</NIP>` +
    `<Nazwa>${escapeXml(sellerName)}</Nazwa>` +
    `</DaneIdentyfikacyjne>` +
    `<Adres>` +
    `<KodKraju>PL</KodKraju>` +
    `<AdresL1>${escapeXml(sellerAddressL1)}</AdresL1>` +
    `</Adres>` +
    `</Podmiot1>` +
    `<Podmiot2>` +
    `<DaneIdentyfikacyjne>` +
    buyerIdentity.idXml +
    (buyerName ? `<Nazwa>${escapeXml(buyerName)}</Nazwa>` : '') +
    `</DaneIdentyfikacyjne>` +
    `<Adres>` +
    `<KodKraju>${escapeXml(buyerCountryCode)}</KodKraju>` +
    `<AdresL1>${escapeXml(buyerAddressL1)}</AdresL1>` +
    `</Adres>` +
    `<JST>2</JST>` +
    `<GV>2</GV>` +
    `</Podmiot2>` +
    `<Fa>` +
    `<KodWaluty>${escapeXml(currency)}</KodWaluty>` +
    `<P_1>${escapeXml(issueDate)}</P_1>` +
    `<P_2>${escapeXml(invoiceNumber.slice(0, 256))}</P_2>` +
    // KOR without its own supply date: omit P_6 rather than stating the correction's issue date as the supply date
    ((inv.isCorrection && !inv.saleDate) ? '' : `<P_6>${escapeXml(saleDate)}</P_6>`) +
    taxSummaryXml +
    `<P_15>${formatAmount(totalGross, 2)}</P_15>` +
    `<Adnotacje>` +
    `<P_16>${inv.cashAccounting ? '1' : '2'}</P_16>` +
    `<P_17>${inv.selfBilling ? '1' : '2'}</P_17>` +
    `<P_18>${p18Val}</P_18>` +
    `<P_18A>${p18aVal}</P_18A>` +
    zwolnienieXml +
    `<NoweSrodkiTransportu><P_22N>1</P_22N></NoweSrodkiTransportu>` +
    `<P_23>2</P_23>` +
    pmMarzyXml +
    `</Adnotacje>` +
    `<RodzajFaktury>${inv.isCorrection ? 'KOR' : 'VAT'}</RodzajFaktury>` +
    correctionXml +
    itemsXml +
    `<Platnosc>` +
    `<TerminPlatnosci><Termin>${escapeXml(dueDate)}</Termin></TerminPlatnosci>` +
    `<FormaPlatnosci>${paymentCode}</FormaPlatnosci>` +
    (formattedNrRb
      ? `<RachunekBankowy><NrRB>${escapeXml(formattedNrRb)}</NrRB>${swiftValid ? `<SWIFT>${escapeXml(swiftValid)}</SWIFT>` : ''}${bankName ? `<NazwaBanku>${escapeXml(bankName)}</NazwaBanku>` : ''}</RachunekBankowy>`
      : '') +
    `</Platnosc>` +
    `</Fa>` +
    `</Faktura>`
  );
};
