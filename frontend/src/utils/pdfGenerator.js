import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { parseAddressComponents } from './addressUtils.js';
import { formatIBAN } from './validation.js';
import { buildKsefQrUrl, formatKsefReferenceNumber } from './ksefUtils.js';

// Universal Polish diacritics normalizer to prevent any jsPDF font encoding artifacts
export const normalizePl = (str) => {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/ą/g, 'a').replace(/Ą/g, 'A')
    .replace(/ć/g, 'c').replace(/Ć/g, 'C')
    .replace(/ę/g, 'e').replace(/Ę/g, 'E')
    .replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .replace(/ń/g, 'n').replace(/Ń/g, 'N')
    .replace(/ó/g, 'o').replace(/Ó/g, 'O')
    .replace(/ś/g, 's').replace(/Ś/g, 'S')
    .replace(/ź/g, 'z').replace(/Ź/g, 'Z')
    .replace(/ż/g, 'z').replace(/Ż/g, 'Z')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '-');
};

export const mapCountryCode = (code) => {
  if (!code) return 'Polska';
  const c = String(code).trim().toUpperCase();
  const map = {
    'PL': 'Polska',
    'DE': 'Niemcy',
    'FR': 'Francja',
    'GB': 'Wielka Brytania',
    'UK': 'Wielka Brytania',
    'US': 'Stany Zjednoczone',
    'USA': 'Stany Zjednoczone',
    'IE': 'Irlandia',
    'ES': 'Hiszpania',
    'IT': 'Włochy',
    'NL': 'Holandia',
    'BE': 'Belgia',
    'CZ': 'Czechy',
    'SK': 'Słowacja',
    'AT': 'Austria',
    'SE': 'Szwecja',
    'NO': 'Norwegia',
    'DK': 'Dania',
    'FI': 'Finlandia',
    'CH': 'Szwajcaria',
    'UA': 'Ukraina',
    'LT': 'Litwa',
    'LV': 'Łotwa',
    'EE': 'Estonia'
  };
  return map[c] || code;
};

/**
 * Polish number to words converter (Słownie: ...)
 */
export function slowniePL(number, currency = 'PLN') {
  const units = ["", "jeden", "dwa", "trzy", "cztery", "piec", "szesc", "siedem", "osiem", "dziewiec"];
  const teens = ["dziesiec", "jedenascie", "dwanascie", "trzynascie", "czternascie", "pietnascie", "szesnascie", "siedemnascie", "osiemnascie", "dziewietnascie"];
  const tens = ["", "", "dwadziescia", "trzydziesci", "czterdziesci", "piecdziesiat", "szescdziesiat", "siedemdziesiat", "osiemdziesiat", "dziewiecdziesiat"];
  const hundreds = ["", "sto", "dwiescie", "trzysta", "czterysta", "piecset", "szescset", "siedemset", "osiemset", "dziewiecset"];

  // Polish long scale: 10^3 tysiąc, 10^6 milion, 10^9 miliard, 10^12 bilion, 10^15 biliard
  const groups = [
    ["", "", ""],
    ["tysiac", "tysiace", "tysiecy"],
    ["milion", "miliony", "milionow"],
    ["miliard", "miliardy", "miliardow"],
    ["bilion", "biliony", "bilionow"],
    ["biliard", "biliardy", "biliardow"]
  ];

  function parseGroup(n) {
    let h = Math.floor(n / 100);
    let d = Math.floor((n % 100) / 10);
    let u = n % 10;
    let res = [];
    if (h > 0) res.push(hundreds[h]);
    if (d === 1) {
      res.push(teens[u]);
    } else {
      if (d > 0) res.push(tens[d]);
      if (u > 0) res.push(units[u]);
    }
    return res.join(" ");
  }

  function getForm(n, forms) {
    if (n === 1) return forms[0];
    let d = Math.floor((n % 100) / 10);
    let u = n % 10;
    if (d !== 1 && u >= 2 && u <= 4) return forms[1];
    return forms[2];
  }

  // Work in whole grosze so 1.999 → 2,00 (never "1 ... 100/100")
  const cents = Math.round(Math.abs(parseFloat(number) || 0) * 100);
  const intPart = Math.floor(cents / 100);
  const decPart = cents % 100;

  if (intPart === 0) {
    return `zero ${currency} ${decPart} gr`;
  }

  let words = [];
  let temp = intPart;
  let groupIdx = 0;

  while (temp > 0 && groupIdx < groups.length) {
    let chunk = temp % 1000;
    if (chunk > 0) {
      let chunkWords = parseGroup(chunk);
      let form = getForm(chunk, groups[groupIdx]);
      if (groupIdx > 0 && chunk === 1) {
        words.unshift(form);
      } else {
        words.unshift((chunkWords + " " + form).trim());
      }
    }
    temp = Math.floor(temp / 1000);
    groupIdx++;
  }

  const decStr = decPart === 0 ? "zero gr" : `${decPart}/100`;
  return `${words.join(" ")} ${currency} ${decStr}`;
}

/**
 * English number to words converter (In words: ...)
 */
export function slownieEN(number, currency = 'PLN') {
  const units = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  const teens = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  const cents = Math.round(Math.abs(parseFloat(number) || 0) * 100);
  const intPart = Math.floor(cents / 100);
  const decPart = cents % 100;

  function convertHundreds(n) {
    let str = "";
    if (n >= 100) {
      str += units[Math.floor(n / 100)] + " hundred ";
      n %= 100;
    }
    if (n >= 10 && n <= 19) {
      str += teens[n - 10] + " ";
    } else if (n >= 20) {
      str += tens[Math.floor(n / 10)] + (n % 10 !== 0 ? "-" + units[n % 10] : "") + " ";
    } else if (n > 0) {
      str += units[n] + " ";
    }
    return str.trim();
  }

  if (intPart === 0) return `zero ${currency} ${decPart}/100`;

  // Short scale: thousand, million, billion, trillion, quadrillion
  const scales = ["", "thousand", "million", "billion", "trillion", "quadrillion"];
  let words = [];
  let temp = intPart;
  for (let i = 0; temp > 0 && i < scales.length; i++) {
    const chunk = temp % 1000;
    if (chunk > 0) words.unshift((convertHundreds(chunk) + (scales[i] ? " " + scales[i] : "")).trim());
    temp = Math.floor(temp / 1000);
  }

  return `${words.join(" ")} ${currency} ${decPart}/100`;
}

const drawQrCode = (doc, text, x, y, sizeMm) => {
  try {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const cellSize = sizeMm / count;
    
    // Draw white background
    doc.setFillColor(255, 255, 255);
    doc.rect(x - 0.5, y - 0.5, sizeMm + 1, sizeMm + 1, 'F');
    
    // Draw black QR cells
    doc.setFillColor(15, 23, 42);
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) {
          doc.rect(x + c * cellSize, y + r * cellSize, cellSize, cellSize, 'F');
        }
      }
    }
  } catch (err) {
    console.error('Failed to draw QR code in PDF:', err);
  }
};

const resolveLineItem = (item, invSummary = null) => {
  const qty = parseFloat(item.qty || item.quantity || 1) || 1;
  let rawUnit = item.unit || item.unitType || item.jm || 'szt';
  if (!isNaN(parseFloat(rawUnit)) && isFinite(rawUnit)) {
    rawUnit = 'szt';
  }
  const unit = String(rawUnit).trim() || 'szt';
  const name = item.name || item.description || item.service || 'Usługa / Towar';
  const pkwiu = item.pkwiu || item.pkwiuCode || '—';

  // 1. Resolve VAT rate percentage & string
  let vatRateStr = String(item.vatRate !== undefined && item.vatRate !== null ? item.vatRate : (item.vat || '23%')).trim();
  let vatPct = 0.23;
  const lowerVat = vatRateStr.toLowerCase();
  
  if (['np', 'oo', 'zw', 'exempt', '0%'].some(k => lowerVat === k || lowerVat.startsWith(k))) {
    vatPct = 0;
  } else {
    const numMatch = vatRateStr.match(/(\d+(?:\.\d+)?)/);
    if (numMatch) {
      const parsedNum = parseFloat(numMatch[1]);
      if (parsedNum <= 1 && parsedNum > 0) {
        vatPct = parsedNum;
        vatRateStr = `${Math.round(parsedNum * 100)}`;
      } else {
        vatPct = parsedNum / 100;
        vatRateStr = `${parsedNum}`;
      }
    } else {
      vatPct = 0.23;
      vatRateStr = '23';
    }
  }

  // 2. Resolve Net Price and Net Amount
  let netPrice = parseFloat(item.netPrice !== undefined ? item.netPrice : (item.unitPrice !== undefined ? item.unitPrice : (item.price !== undefined ? item.price : NaN)));
  let netAmount = parseFloat(item.netAmount !== undefined ? item.netAmount : (item.net !== undefined ? item.net : (item.net_val !== undefined ? item.net_val : NaN)));
  let grossAmount = parseFloat(item.grossAmount !== undefined ? item.grossAmount : (item.gross !== undefined ? item.gross : (item.gross_val !== undefined ? item.gross_val : (item.gross_amount !== undefined ? item.gross_amount : NaN))));
  let grossUnitPrice = parseFloat(item.grossUnitPrice !== undefined ? item.grossUnitPrice : NaN);

  if (isNaN(netPrice) || netPrice === 0) {
    if (!isNaN(netAmount) && netAmount > 0) {
      netPrice = netAmount / qty;
    } else if (!isNaN(grossUnitPrice) && grossUnitPrice > 0) {
      netPrice = grossUnitPrice / (1 + vatPct);
    } else if (!isNaN(grossAmount) && grossAmount > 0) {
      netPrice = (grossAmount / (1 + vatPct)) / qty;
    } else if (invSummary && (invSummary.net > 0 || invSummary.gross > 0)) {
      if (invSummary.net > 0) {
        netPrice = invSummary.net / qty;
      } else if (invSummary.gross > 0) {
        netPrice = (invSummary.gross / (1 + vatPct)) / qty;
      }
    } else {
      netPrice = 0;
    }
  }

  if (isNaN(netAmount) || netAmount === 0) {
    netAmount = Math.round(netPrice * qty * 100) / 100;
  }

  let vatAmount = parseFloat(item.vat !== undefined ? item.vat : (item.vatAmount !== undefined ? item.vatAmount : (item.vat_val !== undefined ? item.vat_val : NaN)));
  if (isNaN(vatAmount) || (vatPct > 0 && vatAmount === 0)) {
    vatAmount = Math.round(netAmount * vatPct * 100) / 100;
  }

  if (isNaN(grossAmount) || grossAmount === 0 || (vatAmount > 0 && grossAmount === netAmount)) {
    grossAmount = Math.round((netAmount + vatAmount) * 100) / 100;
  }

  return {
    name,
    qty,
    unit: unit.replace(/[()]/g, ''),
    pkwiu,
    netPrice,
    net: netAmount,
    vatRate: vatRateStr,
    vat: vatAmount,
    gross: grossAmount
  };
};

const formatCurrencyPdf = (val, curr) => {
  const formattedNum = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(val || 0);
  return `${formattedNum} ${curr}`;
};

// Map country code to full readable country name
export const getFullCountryName = (countryCode, isEn) => {
  if (!countryCode) return isEn ? 'Poland' : 'Polska';
  const code = String(countryCode).trim().toUpperCase();
  if (code === 'PL' || code === 'POL' || code === 'POLSKA' || code === 'POLAND') {
    return isEn ? 'Poland' : 'Polska';
  }
  if (code === 'DE' || code === 'DEU' || code === 'GERMANY' || code === 'NIEMCY') {
    return isEn ? 'Germany' : 'Niemcy';
  }
  if (code === 'US' || code === 'USA' || code === 'UNITED STATES') {
    return isEn ? 'United States' : 'Stany Zjednoczone';
  }
  if (code === 'GB' || code === 'GBR' || code === 'UK' || code === 'UNITED KINGDOM') {
    return isEn ? 'United Kingdom' : 'Wielka Brytania';
  }
  if (code === 'FR' || code === 'FRA' || code === 'FRANCE' || code === 'FRANCJA') {
    return isEn ? 'France' : 'Francja';
  }
  if (code === 'NL' || code === 'NLD' || code === 'NETHERLANDS' || code === 'HOLANDIA') {
    return isEn ? 'Netherlands' : 'Holandia';
  }
  if (code === 'IE' || code === 'IRL' || code === 'IRELAND' || code === 'IRLANDIA') {
    return isEn ? 'Ireland' : 'Irlandia';
  }
  if (code === 'ES' || code === 'ESP' || code === 'SPAIN' || code === 'HISZPANIA') {
    return isEn ? 'Spain' : 'Hiszpania';
  }
  if (code === 'IT' || code === 'ITA' || code === 'ITALY' || code === 'WŁOCHY') {
    return isEn ? 'Italy' : 'Włochy';
  }
  if (code === 'CZ' || code === 'CZE' || code === 'CZECH REPUBLIC' || code === 'CZECHIA') {
    return isEn ? 'Czech Republic' : 'Czechy';
  }
  return countryCode;
};

// Build clean normalized single-line address: "Street Name + Number, Postal-Code City, Full Country Name"
export const buildCleanAddress = (rawAddress, rawCity, rawPostal, countryCode, isEn) => {
  const fullCountry = getFullCountryName(countryCode, isEn);
  
  // Clean raw address string
  let addr = String(rawAddress || '').trim();
  // Strip leading country code prefixes like "PL, ", "PL-", "PL ", "Polska, ", "Poland, "
  addr = addr.replace(/^(PL|POL|Polska|Poland)[,\s\-/]+/i, '').trim();

  let city = String(rawCity || '').trim();
  let postal = String(rawPostal || '').trim();

  // If postal is found in address or city (e.g. "03-828")
  const postalMatch = (addr + ' ' + city).match(/(\d{2}-\d{3})/);
  const foundPostal = postal || (postalMatch ? postalMatch[1] : '');

  // If address already contains the postal code and city
  if (foundPostal && addr.includes(foundPostal)) {
    const parts = addr.split(foundPostal);
    const streetPart = parts[0].replace(/[,\s]+$/, '').trim();
    const restPart = parts.slice(1).join(foundPostal).replace(/^[,\s]+/, '').trim();
    
    const finalCity = restPart || city.replace(foundPostal, '').replace(/^[,\s]+/, '').trim();
    const streetClean = streetPart || addr;
    const cityClean = finalCity ? `${foundPostal} ${finalCity}` : foundPostal;
    
    return [streetClean, cityClean, fullCountry].filter(Boolean).join(', ');
  }

  // Address does not contain postal: build city line cleanly
  let cityLine = city;
  if (foundPostal && !cityLine.includes(foundPostal)) {
    cityLine = `${foundPostal} ${cityLine}`.trim();
  }

  // Check if city is already in address without postal
  if (city && addr.toLowerCase().includes(city.toLowerCase()) && addr.length > city.length + 3) {
    return [addr, fullCountry].filter(Boolean).join(', ');
  }

  return [addr, cityLine, fullCountry].filter(Boolean).join(', ');
};

// Text rendering helper for KSeF preview styling
const drawKsefBadge = (doc, text, x, y, options = {}) => {
  const {
    fillColor = null, // No green background highlight
    textColor = [15, 23, 42],
    isBold = false,
    fontSize = 7.5,
    align = 'left',
    paddingX = 1.0,
    paddingY = 0.6
  } = options;

  doc.setFont("Helvetica", isBold ? "bold" : "normal");
  doc.setFontSize(fontSize);
  const textStr = normalizePl(String(text !== undefined && text !== null ? text : ''));
  const textWidth = doc.getTextWidth(textStr);
  const textHeight = fontSize * 0.3527; // pt to mm approx

  let rectX = x;
  if (align === 'center') rectX = x - textWidth / 2;
  else if (align === 'right') rectX = x - textWidth;

  if (fillColor && textStr.trim() !== '') {
    doc.setFillColor(fillColor[0], fillColor[1], fillColor[2]);
    doc.rect(rectX - paddingX, y - textHeight + 0.3 - paddingY, textWidth + paddingX * 2, textHeight + paddingY * 2, 'F');
  }

  doc.setTextColor(textColor[0], textColor[1], textColor[2]);
  doc.text(textStr, x, y, { align });
  return textWidth;
};

/**
 * Render 1:1 Official KSeF Cost Invoice Visualization Layout
 * Matches official KSeF document visualization layout with clean typography,
 * VAT breakdown table, annotations, and detailed payment info (including FormaPlatnosci, OpisPlatnosci, PlatnoscInna).
 */
export const generateKsefCostInvoicePdf = (inv, settings, langOverride) => {
  if (!inv) return '';
  const lang = (langOverride || settings?.language || inv.language || 'en').toLowerCase();
  const isEn = lang === 'en';

  const currency = inv.currency || 'PLN';

  // Extract from rawXml if present
  let xmlP1 = '', xmlP2 = '', xmlP6 = '', xmlP1M = '', xmlKsefCreation = '';
  let xmlSellerName = '', xmlSellerNip = '', xmlSellerStreet = '', xmlSellerCity = '', xmlSellerCountry = 'PL', xmlSellerEmail = '', xmlSellerPhone = '';
  let xmlBuyerName = '', xmlBuyerNip = '', xmlBuyerStreet = '', xmlBuyerCity = '', xmlBuyerCountry = 'PL';
  let xmlPaymentForm = '', xmlPaymentDate = '', xmlPaymentPaid = null, xmlPaymentDesc = '', xmlPlatnoscInna = '';
  let xmlBank = '', xmlSwift = '', xmlBankName = '';
  let xmlP16 = '2', xmlP17 = '2', xmlP18 = '2', xmlP18A = '2';
  let xmlItems = [];
  let xmlRemarks = [];

  if (inv.rawXml) {
    const xml = inv.rawXml;

    const getTag = (tag, src = xml) => {
      const match = src.match(new RegExp(`<(?:[a-zA-Z0-9]+:)?${tag}>([^<]+)<\\/(?:[a-zA-Z0-9]+:)?${tag}>`, 'i'));
      return match ? match[1].trim() : '';
    };

    xmlP1 = getTag('P_1');
    xmlP2 = getTag('P_2');
    xmlP6 = getTag('P_6');
    xmlP1M = getTag('P_1M');
    xmlKsefCreation = getTag('DataWytworzeniaFa') || getTag('DataWytworzenia');

    // Service period (OkresFa) in FA(2)/FA(3)
    const okresBlock = xml.match(/<(?:[a-zA-Z0-9]+:)?OkresFa>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?OkresFa>/i);
    if (okresBlock) {
      const ok = okresBlock[1];
      const p6Od = getTag('P_6_Od', ok);
      const p6Do = getTag('P_6_Do', ok);
      if (p6Od && p6Do) {
        xmlP6 = `${p6Od} - ${p6Do}`;
      } else if (p6Od) {
        xmlP6 = p6Od;
      }
    }

    // Settlement (Rozliczenie)
    const rozlBlock = xml.match(/<(?:[a-zA-Z0-9]+:)?Rozliczenie>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Rozliczenie>/i);
    if (rozlBlock) {
      const rz = rozlBlock[1];
      const doZaplaty = getTag('DoZaplaty', rz);
      const zaplacono = getTag('Zaplacono', rz);
      if (doZaplaty && !zaplacono && !xmlPaymentDate) {
        xmlPaymentPaid = 0;
      }
    }

    // Seller (Podmiot1)
    const p1Block = xml.match(/<(?:[a-zA-Z0-9]+:)?Podmiot1>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Podmiot1>/i);
    if (p1Block) {
      const p1 = p1Block[1];
      xmlSellerNip = getTag('NIP', p1);
      xmlSellerName = getTag('Nazwa', p1) || [getTag('ImiePierwsze', p1), getTag('Nazwisko', p1)].filter(Boolean).join(' ');
      xmlSellerEmail = getTag('Email', p1);
      xmlSellerPhone = getTag('Telefon', p1) || getTag('NrTelefonu', p1);
      xmlSellerStreet = getTag('AdresL1', p1) || [getTag('Ulica', p1), getTag('NrDomu', p1)].filter(Boolean).join(' ');
      xmlSellerCity = getTag('AdresL2', p1) || [getTag('KodPocztowy', p1), getTag('Miejscowosc', p1)].filter(Boolean).join(' ');
      xmlSellerCountry = getTag('KodKraju', p1) || 'PL';
    }

    // Buyer (Podmiot2)
    const p2Block = xml.match(/<(?:[a-zA-Z0-9]+:)?Podmiot2>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Podmiot2>/i);
    if (p2Block) {
      const p2 = p2Block[1];
      xmlBuyerNip = getTag('NIP', p2);
      xmlBuyerName = getTag('Nazwa', p2) || [getTag('ImiePierwsze', p2), getTag('Nazwisko', p2)].filter(Boolean).join(' ');
      xmlBuyerStreet = getTag('AdresL1', p2) || [getTag('Ulica', p2), getTag('NrDomu', p2)].filter(Boolean).join(' ');
      xmlBuyerCity = getTag('AdresL2', p2) || [getTag('KodPocztowy', p2), getTag('Miejscowosc', p2)].filter(Boolean).join(' ');
      xmlBuyerCountry = getTag('KodKraju', p2) || 'PL';
    }

    // Payment (Platnosc) - FA(2)/FA(3) standard structure
    const platBlock = xml.match(/<(?:[a-zA-Z0-9]+:)?Platnosc>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Platnosc>/i);
    if (platBlock) {
      const pl = platBlock[1];
      xmlPaymentPaid = getTag('Zaplacono', pl);
      xmlPaymentDate = getTag('DataZaplaty', pl);
      xmlPaymentForm = getTag('FormaPlatnosci', pl);
      xmlPaymentDesc = getTag('OpisPlatnosci', pl);
      xmlPlatnoscInna = getTag('PlatnoscInna', pl);
      xmlBank = getTag('NrRB', pl);
      xmlSwift = getTag('SWIFT', pl);
      xmlBankName = getTag('NazwaBanku', pl);
    }
    if (!xmlPaymentDesc) xmlPaymentDesc = getTag('OpisPlatnosci');
    if (!xmlPlatnoscInna) xmlPlatnoscInna = getTag('PlatnoscInna');
    if (!xmlPaymentForm) xmlPaymentForm = getTag('FormaPlatnosci');
    if (!xmlBank) xmlBank = getTag('NrRB');
    if (!xmlSwift) xmlSwift = getTag('SWIFT');
    if (!xmlBankName) xmlBankName = getTag('NazwaBanku');

    // Annotations (Adnotacje)
    const adnotBlock = xml.match(/<(?:[a-zA-Z0-9]+:)?Adnotacje>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Adnotacje>/i);
    if (adnotBlock) {
      const ad = adnotBlock[1];
      xmlP16 = getTag('P_16', ad) || '2';
      xmlP17 = getTag('P_17', ad) || '2';
      xmlP18 = getTag('P_18', ad) || '2';
      xmlP18A = getTag('P_18A', ad) || '2';
    }

    // Additional Description (DodatkowyOpis) / Footer (StopkaFaktury) / Remarks (Uwagi)
    const descRegex = /<(?:[a-zA-Z0-9]+:)?DodatkowyOpis>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?DodatkowyOpis>/gi;
    let descMatch;
    while ((descMatch = descRegex.exec(xml)) !== null) {
      const dXml = descMatch[1];
      const klucz = getTag('Klucz', dXml);
      const wartosc = getTag('Wartosc', dXml) || getTag('Tekst', dXml) || dXml.replace(/<[^>]+>/g, '').trim();
      if (klucz && wartosc) {
        if (isEn) {
          xmlRemarks.push(`Parameter name:   ${klucz}`);
          xmlRemarks.push(`Parameter value:  ${wartosc}`);
        } else {
          xmlRemarks.push(`Nazwa parametru:   ${klucz}`);
          xmlRemarks.push(`Wartość parametru: ${wartosc}`);
        }
      } else if (wartosc) {
        xmlRemarks.push(wartosc);
      }
    }

    const stopkaBlock = xml.match(/<(?:[a-zA-Z0-9]+:)?StopkaFaktury>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?StopkaFaktury>/i);
    if (stopkaBlock) {
      const st = stopkaBlock[1];
      const infRegex = /<(?:[a-zA-Z0-9]+:)?Informacj[ae]>([^<]+)<\/(?:[a-zA-Z0-9]+:)?Informacj[ae]>/gi;
      let infMatch;
      while ((infMatch = infRegex.exec(st)) !== null) {
        if (infMatch[1] && infMatch[1].trim()) xmlRemarks.push(infMatch[1].trim());
      }
    }

    const nrUmowy = getTag('NrUmowy');
    if (nrUmowy) xmlRemarks.push(isEn ? `Contract No.: ${nrUmowy}` : `Nr umowy: ${nrUmowy}`);
    const nrZamowienia = getTag('NrZamowienia');
    if (nrZamowienia) xmlRemarks.push(isEn ? `Order No.: ${nrZamowienia}` : `Nr zamówienia: ${nrZamowienia}`);
    const przyczynaKorekty = getTag('PrzyczynaKorekty');
    if (przyczynaKorekty) xmlRemarks.push(isEn ? `Correction reason: ${przyczynaKorekty}` : `Przyczyna korekty: ${przyczynaKorekty}`);

    // Line items (FaWiersz)
    const itemRegex = /<(?:[a-zA-Z0-9]+:)?FaWiersz>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?FaWiersz>/gi;
    let itemMatch;
    while ((itemMatch = itemRegex.exec(xml)) !== null) {
      const rowXml = itemMatch[1];
      const name = getTag('P_7', rowXml) || 'Pozycja faktury';
      const unit = getTag('P_8A', rowXml) || 'szt';
      const qty = parseFloat(getTag('P_8B', rowXml) || 1) || 1;
      const netPrice = parseFloat(getTag('P_9A', rowXml) || 0) || 0;
      const discount = parseFloat(getTag('P_10', rowXml) || 0) || 0;
      const netAmount = parseFloat(getTag('P_11', rowXml) || getTag('P_11A', rowXml) || (netPrice * qty)) || 0;
      const vatRate = getTag('P_12', rowXml) || '23';
      
      let vatPct = 0.23;
      if (['np', 'oo', 'zw', '0'].includes(vatRate.toLowerCase())) vatPct = 0;
      else {
        const p = parseFloat(vatRate);
        if (!isNaN(p)) vatPct = p > 1 ? p / 100 : p;
      }
      const vatAmount = Math.round(netAmount * vatPct * 100) / 100;
      const grossAmount = Math.round((netAmount + vatAmount) * 100) / 100;

      xmlItems.push({
        name,
        unit,
        qty,
        netPrice,
        discount,
        net: netAmount,
        vatRate,
        vat: vatAmount,
        gross: grossAmount
      });
    }
  }

  // General resolved properties
  const invoiceNumber = inv.invoiceNumber || inv.invoice_num || inv.number || xmlP2 || 'INV-001';
  const issueDate = inv.issueDate || inv.date_issued || xmlP1 || '';
  const saleDate = inv.saleDate || inv.date_delivery || xmlP6 || issueDate;
  const placeOfIssue = inv.placeOfIssue || xmlP1M || '';
  const ksefReference = formatKsefReferenceNumber(inv, settings);
  const ksefAcquisitionDate = inv.ksefDate || inv.richData?.ksefCreationTimestamp || xmlKsefCreation || issueDate;

  // Format Dates helper (yyyy-mm-dd)
  const formatPdfDate = (dStr) => {
    if (!dStr) return '';
    const clean = String(dStr).split('T')[0];
    if (clean.includes('-')) {
      const parts = clean.split('-');
      if (parts.length === 3) {
        if (parts[0].length === 4) return clean; // YYYY-MM-DD
        if (parts[2].length === 4) return `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
    }
    return clean;
  };

  // Parties resolution
  const sellerName = inv.sellerName || (typeof inv.seller === 'object' ? inv.seller?.name : inv.seller) || inv.vendor || inv.counterparty || xmlSellerName || (isEn ? 'Seller' : 'Sprzedawca');
  const sellerNip = String(inv.sellerNip || inv.seller_nip || (typeof inv.seller === 'object' ? inv.seller?.nip : '') || xmlSellerNip || '').replace(/[^A-Za-z0-9]/g, '');
  const sellerEmail = (typeof inv.seller === 'object' ? inv.seller?.email : '') || inv.sellerEmail || inv.seller_email || xmlSellerEmail || '';
  const sellerPhone = (typeof inv.seller === 'object' ? inv.seller?.phone : '') || inv.sellerPhone || xmlSellerPhone || '';
  
  let rawSellerStreet = inv.sellerAddress || inv.seller_address || (typeof inv.seller === 'object' ? (inv.seller?.address || inv.seller?.street) : '') || xmlSellerStreet || '';
  let rawSellerCity = (typeof inv.seller === 'object' ? `${inv.seller?.postalCode || ''} ${inv.seller?.city || ''}` : '') || `${inv.sellerPostal || ''} ${inv.sellerCity || ''}`.trim() || xmlSellerCity || '';
  let sellerCountry = (typeof inv.seller === 'object' ? inv.seller?.country : '') || inv.sellerCountry || xmlSellerCountry || 'PL';

  const buyerName = inv.buyerName || (typeof inv.buyer === 'object' ? inv.buyer?.name : inv.buyer) || xmlBuyerName || settings?.companyName || (isEn ? 'Buyer' : 'Nabywca');
  const buyerNip = String(inv.buyerNip || inv.buyer_nip || (typeof inv.buyer === 'object' ? inv.buyer?.nip : '') || xmlBuyerNip || settings?.nip || '').replace(/[^A-Za-z0-9]/g, '');
  const buyerEmail = (typeof inv.buyer === 'object' ? inv.buyer?.email : '') || inv.buyerEmail || inv.buyer_email || '';
  const buyerPhone = (typeof inv.buyer === 'object' ? inv.buyer?.phone : '') || inv.buyerPhone || '';
  let rawBuyerStreet = inv.buyerAddress || inv.buyer_address || (typeof inv.buyer === 'object' ? (inv.buyer?.address || inv.buyer?.street) : '') || xmlBuyerStreet || [settings?.street].filter(Boolean).join(', ') || '';
  let rawBuyerCity = (typeof inv.buyer === 'object' ? `${inv.buyer?.postalCode || ''} ${inv.buyer?.city || ''}` : '') || [settings?.postalCode, settings?.city].filter(Boolean).join(' ') || xmlBuyerCity || '';
  let buyerCountry = (typeof inv.buyer === 'object' ? inv.buyer?.country : '') || inv.buyerCountry || xmlBuyerCountry || 'PL';

  // Bank & Payment resolution
  const rawBank = inv.bankAccount || inv.bank_account || xmlBank || '';
  const bankAccount = formatIBAN(rawBank) || rawBank;
  const bankName = inv.bankName || inv.bank_name || xmlBankName || '';
  const swift = inv.swift || xmlSwift || '';

  // Payment status & detailed method resolution
  const isPaid = inv.isPaid !== undefined 
    ? inv.isPaid 
    : (xmlPaymentPaid === '1' || xmlPaymentPaid === 1 || !!xmlPaymentDate);
  const paymentDate = formatPdfDate(inv.paymentDate || inv.paidDate || xmlPaymentDate || (isPaid ? saleDate || issueDate : ''));

  const isOtherPayment = xmlPlatnoscInna === '1' || 
                         xmlPlatnoscInna === 'true' || 
                         !!xmlPaymentDesc || 
                         !!inv.paymentDesc || 
                         (inv.paymentMethod && ['payu', 'paypal', 'przelewy24', 'stripe', 'blik', 'inna', 'other'].some(k => inv.paymentMethod.toLowerCase().includes(k)));

  let opisPlatnosciInnej = xmlPaymentDesc || inv.paymentDesc || '';
  if (!opisPlatnosciInnej && isOtherPayment) {
    opisPlatnosciInnej = inv.paymentMethod || 'PAYU';
  }

  let formaPlatnosciLabel = '';
  let sposobZaplatyLabel = '';

  if (isOtherPayment) {
    formaPlatnosciLabel = isEn ? 'Other payment' : 'Platnosc inna';
    sposobZaplatyLabel = opisPlatnosciInnej || formaPlatnosciLabel;
  } else if (xmlPaymentForm === '1' || inv.paymentMethod?.toLowerCase() === 'gotowka' || inv.paymentMethod?.toLowerCase() === 'cash') {
    formaPlatnosciLabel = isEn ? 'Cash' : 'Gotowka';
    sposobZaplatyLabel = formaPlatnosciLabel;
  } else if (xmlPaymentForm === '2' || inv.paymentMethod?.toLowerCase() === 'karta' || inv.paymentMethod?.toLowerCase() === 'card') {
    formaPlatnosciLabel = isEn ? 'Card' : 'Karta';
    sposobZaplatyLabel = formaPlatnosciLabel;
  } else if (xmlPaymentForm === '7' || inv.paymentMethod?.toLowerCase() === 'mobile') {
    formaPlatnosciLabel = isEn ? 'Mobile payment' : 'Platnosc mobilna';
    sposobZaplatyLabel = formaPlatnosciLabel;
  } else {
    formaPlatnosciLabel = isEn ? 'Bank transfer' : 'Przelew';
    sposobZaplatyLabel = formaPlatnosciLabel;
  }

  // Line items and summary
  let items = xmlItems.length > 0 ? xmlItems : (Array.isArray(inv.items) && inv.items.length > 0 ? inv.items.map(item => resolveLineItem(item)) : []);
  if (items.length === 0) {
    const grossVal = parseFloat(inv.gross_amount !== undefined ? inv.gross_amount : (inv.grossAmount !== undefined ? inv.grossAmount : (inv.summary?.gross || inv.gross || 0))) || 0;
    const netVal = parseFloat(inv.net_val !== undefined ? inv.net_val : (inv.netAmount !== undefined ? inv.netAmount : (inv.summary?.net || inv.net || 0))) || (grossVal / 1.23);
    const vatVal = parseFloat(inv.vat_val !== undefined ? inv.vat_val : (inv.vatAmount !== undefined ? inv.vatAmount : (inv.summary?.vat || inv.vat || (grossVal - netVal)))) || (grossVal - netVal);
    items = [{
      name: inv.description || (isEn ? 'Goods / Services' : 'Zakup towaru / usługi'),
      unit: 'szt',
      qty: 1,
      netPrice: Math.round(netVal * 100) / 100,
      discount: 0,
      net: Math.round(netVal * 100) / 100,
      vatRate: '23',
      vat: Math.round(vatVal * 100) / 100,
      gross: Math.round(grossVal * 100) / 100
    }];
  }

  // VAT breakdown grouping
  const vatBreakdown = {};
  let totalNet = 0, totalVat = 0, totalGross = 0;
  items.forEach(it => {
    const rateKey = String(it.vatRate || '23').replace('%', '').trim();
    const rateLabel = (rateKey === '23' || rateKey === '22') ? '22% lub 23%' : `${rateKey}%`;
    if (!vatBreakdown[rateLabel]) {
      vatBreakdown[rateLabel] = { net: 0, vat: 0, gross: 0 };
    }
    vatBreakdown[rateLabel].net += it.net;
    vatBreakdown[rateLabel].vat += it.vat;
    vatBreakdown[rateLabel].gross += it.gross;
    totalNet += it.net;
    totalVat += it.vat;
    totalGross += it.gross;
  });

  totalNet = Math.round(totalNet * 100) / 100;
  totalVat = Math.round(totalVat * 100) / 100;
  totalGross = Math.round(totalGross * 100) / 100;

  // Initialize jsPDF document (A4 Portrait)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    putOnlyUsedFonts: true,
    compress: true
  });

  const marginX = 14;
  const rightMarginX = 196;
  const contentWidth = rightMarginX - marginX; // 182mm

  // 1. TOP HEADER - KSeF Header Note
  let curY = 9;
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.0);
  doc.setTextColor(71, 85, 105);

  const topHeaderTitle = isEn 
    ? "Preview generated based on data retrieved from KSeF" 
    : "Podgląd wygenerowany na podstawie danych pobranych z KSeF";
  doc.text(normalizePl(topHeaderTitle), 105, curY, { align: 'center' });

  curY += 3.8;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(marginX, curY, rightMarginX, curY);

  // 2. UPPER METADATA SECTION
  curY += 4.5;
  const metaLabelX = marginX;
  const metaValueX = marginX + 48;

  // FAKTURA VAT / VAT INVOICE
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(normalizePl(isEn ? "VAT INVOICE" : "FAKTURA VAT"), metaLabelX, curY);
  drawKsefBadge(doc, invoiceNumber, metaValueX, curY, { isBold: true, fontSize: 9.5 });

  curY += 4.0;
  // Data i miejsce wystawienia
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  const issueDateFull = [formatPdfDate(issueDate), placeOfIssue].filter(Boolean).join(', ');
  doc.text(normalizePl(isEn ? "Date and place of issue:" : "Data i miejsce wystawienia:"), metaLabelX, curY);
  drawKsefBadge(doc, issueDateFull, metaValueX, curY, { fontSize: 7.2 });

  if (ksefReference) {
    curY += 3.5;
    // Numer KSeF
    doc.text(normalizePl(isEn ? "KSeF Number:" : "Numer KSeF:"), metaLabelX, curY);
    drawKsefBadge(doc, ksefReference, metaValueX, curY, { fontSize: 7.2 });

    curY += 3.5;
    // Data nadania w KSeF
    doc.text(normalizePl(isEn ? "KSeF acquisition date:" : "Data nadania w KSeF:"), metaLabelX, curY);
    drawKsefBadge(doc, formatPdfDate(ksefAcquisitionDate), metaValueX, curY, { fontSize: 7.2 });
  }

  curY += 3.5;
  // Data dostawy
  doc.text(normalizePl(isEn ? "Date of delivery:" : "Data dostawy:"), metaLabelX, curY);
  drawKsefBadge(doc, saleDate.includes('-') && saleDate.length <= 10 ? formatPdfDate(saleDate) : saleDate, metaValueX, curY, { fontSize: 7.2 });

  curY += 3.5;
  // Waluta faktury
  doc.text(normalizePl(isEn ? "Invoice currency:" : "Waluta faktury:"), metaLabelX, curY);
  drawKsefBadge(doc, currency, metaValueX, curY, { isBold: true, fontSize: 7.2 });

  curY += 3.5;
  doc.setDrawColor(203, 213, 225);
  doc.line(marginX, curY, rightMarginX, curY);

  // 3. PARTIES SECTION (Sprzedawca / Nabywca)
  curY += 4.5;
  const colSellerX = marginX;
  const colBuyerX = marginX + 94;
  const partyWidth = 85;

  let sellerY = curY;
  let buyerY = curY;

  // Left Column: Sprzedawca / Seller
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text(normalizePl(isEn ? "Seller:" : "Sprzedawca:"), colSellerX, sellerY);
  sellerY += 3.5;

  // Seller Name
  drawKsefBadge(doc, sellerName, colSellerX, sellerY, { isBold: true, fontSize: 7.5 });
  sellerY += 3.5;

  // Seller NIP
  if (sellerNip) {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.2);
    doc.text("NIP:", colSellerX, sellerY);
    drawKsefBadge(doc, sellerNip, colSellerX + 8, sellerY, { fontSize: 7.2 });
    sellerY += 3.2;
  }

  // Seller Email & Phone
  if (sellerEmail) {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.2);
    doc.text(`E-mail: ${sellerEmail}`, colSellerX, sellerY);
    sellerY += 3.2;
  }
  if (sellerPhone) {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.2);
    doc.text(`Nr tel.: ${sellerPhone}`, colSellerX, sellerY);
    sellerY += 3.2;
  }

  // Seller Address
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.2);
  doc.text(normalizePl(isEn ? "Address:" : "Adres:"), colSellerX, sellerY);
  const sellerAddrLabelW = doc.getTextWidth(normalizePl(isEn ? "Address:" : "Adres:"));
  doc.line(colSellerX, sellerY + 0.5, colSellerX + sellerAddrLabelW, sellerY + 0.5);
  sellerY += 3.2;

  const fullSellerAddr = buildCleanAddress(rawSellerStreet, rawSellerCity, '', sellerCountry, isEn);
  const splitSellerAddr = doc.splitTextToSize(normalizePl(fullSellerAddr), partyWidth);
  splitSellerAddr.forEach(line => {
    doc.text(line, colSellerX, sellerY);
    sellerY += 3.0;
  });

  // Right Column: Nabywca / Buyer
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text(normalizePl(isEn ? "Buyer:" : "Nabywca:"), colBuyerX, buyerY);
  buyerY += 3.5;

  // Buyer Name
  drawKsefBadge(doc, buyerName, colBuyerX, buyerY, { isBold: true, fontSize: 7.5 });
  buyerY += 3.5;

  // Buyer NIP
  if (buyerNip) {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.2);
    doc.text("NIP:", colBuyerX, buyerY);
    drawKsefBadge(doc, buyerNip, colBuyerX + 8, buyerY, { fontSize: 7.2 });
    buyerY += 3.2;
  }
  if (buyerEmail) {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.2);
    doc.text(normalizePl(`E-mail: ${buyerEmail}`), colBuyerX, buyerY);
    buyerY += 3.2;
  }
  if (buyerPhone) {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.2);
    doc.text(normalizePl(`Nr tel.: ${buyerPhone}`), colBuyerX, buyerY);
    buyerY += 3.2;
  }

  // Buyer Address
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.2);
  doc.text(normalizePl(isEn ? "Address:" : "Adres:"), colBuyerX, buyerY);
  const buyerAddrLabelW = doc.getTextWidth(normalizePl(isEn ? "Address:" : "Adres:"));
  doc.line(colBuyerX, buyerY + 0.5, colBuyerX + buyerAddrLabelW, buyerY + 0.5);
  buyerY += 3.2;

  const fullBuyerAddr = buildCleanAddress(rawBuyerStreet, rawBuyerCity, '', buyerCountry, isEn);
  const splitBuyerAddr = doc.splitTextToSize(normalizePl(fullBuyerAddr), partyWidth);
  splitBuyerAddr.forEach(line => {
    doc.text(line, colBuyerX, buyerY);
    buyerY += 3.0;
  });

  curY = Math.max(sellerY, buyerY) + 2.5;
  doc.setDrawColor(203, 213, 225);
  doc.line(marginX, curY, rightMarginX, curY);

  // 4. PAYMENT STATUS MINI-LINE
  curY += 4.0;
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);

  const paymentStatusLabel = isPaid 
    ? (isEn ? "Paid:" : "Zapłacono:") 
    : (isEn ? "Amount due:" : "Do zapłaty:");
  doc.text(normalizePl(paymentStatusLabel), marginX, curY);

  const paidAmountStr = `${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalGross)} ${currency}`;
  const badgeW = drawKsefBadge(doc, paidAmountStr, marginX + (isEn ? 14 : 20), curY, { isBold: true, fontSize: 7.2 });
  
  if (isPaid && paymentDate) {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.0);
    doc.text(normalizePl(paymentDate), marginX + (isEn ? 16 : 22) + badgeW + 3, curY);
  }

  // 5. POZYCJE FAKTURY / INVOICE ITEMS TABLE
  curY += 4.5;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text(normalizePl(isEn ? "INVOICE ITEMS" : "POZYCJE FAKTURY"), marginX, curY);

  curY += 2.0;
  // Table Column Widths (Sum = 182mm)
  const itemCols = {
    lp: 8,
    name: 64,
    unit: 11,
    qty: 11,
    price: 24,
    discount: 20,
    vatRate: 14,
    net: 30
  };

  const itemPos = {
    lp: marginX,
    name: marginX + 8,
    unit: marginX + 8 + 64,
    qty: marginX + 8 + 64 + 11,
    price: marginX + 8 + 64 + 11 + 11,
    discount: marginX + 8 + 64 + 11 + 11 + 24,
    vatRate: marginX + 8 + 64 + 11 + 11 + 24 + 20,
    net: marginX + 8 + 64 + 11 + 11 + 24 + 20 + 14
  };

  // Header row
  doc.setFillColor(241, 245, 249);
  doc.rect(marginX, curY, contentWidth, 5.5, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.rect(marginX, curY, contentWidth, 5.5, 'S');

  let xDiv = marginX;
  Object.values(itemCols).slice(0, -1).forEach(w => {
    xDiv += w;
    doc.line(xDiv, curY, xDiv, curY + 5.5);
  });

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(15, 23, 42);
  const headTextY = curY + 3.8;

  doc.text(isEn ? "No." : "Lp.", itemPos.lp + itemCols.lp / 2, headTextY, { align: 'center' });
  doc.text(normalizePl(isEn ? "Description of goods/services" : "Nazwa towaru/usługi"), itemPos.name + 1.5, headTextY);
  doc.text(normalizePl(isEn ? "Unit" : "Jdn."), itemPos.unit + itemCols.unit / 2, headTextY, { align: 'center' });
  doc.text(normalizePl(isEn ? "Qty" : "Ilość"), itemPos.qty + itemCols.qty / 2, headTextY, { align: 'center' });
  doc.text(normalizePl(isEn ? "Unit net" : "Cena netto"), itemPos.price + itemCols.price - 1.5, headTextY, { align: 'right' });
  doc.text(normalizePl(isEn ? `Discount` : `Rabat`), itemPos.discount + itemCols.discount - 1.5, headTextY, { align: 'right' });
  doc.text("VAT", itemPos.vatRate + itemCols.vatRate / 2, headTextY, { align: 'center' });
  doc.text(normalizePl(isEn ? "Net value" : "Wartość netto"), itemPos.net + itemCols.net - 1.5, headTextY, { align: 'right' });

  curY += 5.5;

  // Data rows
  items.forEach((item, index) => {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.0);
    doc.setTextColor(15, 23, 42);

    const splitName = doc.splitTextToSize(normalizePl(item.name), itemCols.name - 4);
    const rowH = Math.max(splitName.length * 3.0 + 2.0, 5.0);

    doc.rect(marginX, curY, contentWidth, rowH, 'S');

    let xRowDiv = marginX;
    Object.values(itemCols).slice(0, -1).forEach(w => {
      xRowDiv += w;
      doc.line(xRowDiv, curY, xRowDiv, curY + rowH);
    });

    const rowBaseline = curY + 3.5;
    doc.text(`${index + 1}`, itemPos.lp + itemCols.lp / 2, rowBaseline, { align: 'center' });
    doc.text(splitName, itemPos.name + 1.5, rowBaseline);
    doc.text(normalizePl(item.unit || 'szt'), itemPos.unit + itemCols.unit / 2, rowBaseline, { align: 'center' });
    doc.text(`${item.qty}`, itemPos.qty + itemCols.qty / 2, rowBaseline, { align: 'center' });
    doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(item.netPrice), itemPos.price + itemCols.price - 1.5, rowBaseline, { align: 'right' });
    doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(item.discount || 0), itemPos.discount + itemCols.discount - 1.5, rowBaseline, { align: 'right' });
    doc.text(String(item.vatRate || '23'), itemPos.vatRate + itemCols.vatRate / 2, rowBaseline, { align: 'center' });
    doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(item.net), itemPos.net + itemCols.net - 1.5, rowBaseline, { align: 'right' });

    curY += rowH;
  });

  // 6. PODSUMOWANIE / SUMMARY TABLE
  curY += 4.5;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text(normalizePl(isEn ? "SUMMARY" : "PODSUMOWANIE"), marginX, curY);

  curY += 2.0;
  const sumCols = {
    vatRate: 28,
    net: 45,
    vat: 45,
    gross: 64
  };

  const sumPos = {
    vatRate: marginX,
    net: marginX + 28,
    vat: marginX + 28 + 45,
    gross: marginX + 28 + 45 + 45
  };

  // Summary Table Header
  doc.setFillColor(241, 245, 249);
  doc.rect(marginX, curY, contentWidth, 5.0, 'F');
  doc.rect(marginX, curY, contentWidth, 5.0, 'S');
  let xSumDiv = marginX;
  Object.values(sumCols).slice(0, -1).forEach(w => {
    xSumDiv += w;
    doc.line(xSumDiv, curY, xSumDiv, curY + 5.0);
  });

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(6.8);
  doc.setTextColor(15, 23, 42);
  const sumHeadTextY = curY + 3.5;

  doc.text("VAT", sumPos.vatRate + 2.0, sumHeadTextY);
  doc.text(normalizePl(isEn ? "Net value" : "Wartość netto"), sumPos.net + 2.0, sumHeadTextY);
  doc.text(normalizePl(isEn ? "VAT tax amount" : "Kwota podatku VAT"), sumPos.vat + 2.0, sumHeadTextY);
  doc.text(normalizePl(isEn ? "Gross value" : "Wartość brutto"), sumPos.gross + 2.0, sumHeadTextY);

  curY += 5.0;

  // Summary Table Breakdown Rows
  Object.entries(vatBreakdown).forEach(([rateLabel, row]) => {
    const rowH = 4.5;
    doc.rect(marginX, curY, contentWidth, rowH, 'S');

    let xRowDiv = marginX;
    Object.values(sumCols).slice(0, -1).forEach(w => {
      xRowDiv += w;
      doc.line(xRowDiv, curY, xRowDiv, curY + rowH);
    });

    const sumBaseline = curY + 3.2;
    drawKsefBadge(doc, rateLabel, sumPos.vatRate + 2.0, sumBaseline, { fontSize: 7.0 });
    drawKsefBadge(doc, new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(row.net), sumPos.net + sumCols.net - 3.0, sumBaseline, { align: 'right', fontSize: 7.0 });
    drawKsefBadge(doc, new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(row.vat), sumPos.vat + sumCols.vat - 3.0, sumBaseline, { align: 'right', fontSize: 7.0 });
    drawKsefBadge(doc, new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(row.gross), sumPos.gross + sumCols.gross - 3.0, sumBaseline, { align: 'right', fontSize: 7.0 });

    curY += rowH;
  });

  // 7. TOTAL AMOUNT DUE (Kwota należności ogółem)
  curY += 5.5;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);

  const totalDueLabel = isEn ? "Total amount due:" : "Kwota należności ogółem:";
  doc.text(normalizePl(totalDueLabel), marginX, curY);
  const totalDueLabelW = doc.getTextWidth(normalizePl(totalDueLabel));

  const totalGrossStr = `${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(totalGross)} ${currency}`;
  drawKsefBadge(doc, totalGrossStr, marginX + totalDueLabelW + 4, curY, { isBold: true, fontSize: 9.5 });

  // 8. PAYMENT & BANK ACCOUNT DETAILS
  curY += 5.0;
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);

  doc.text(normalizePl(`${isEn ? 'Payment method:' : 'Sposób zapłaty:'}  ${sposobZaplatyLabel}`), marginX, curY);
  curY += 3.2;

  if (bankAccount) {
    doc.text(normalizePl(`${isEn ? 'Account number:' : 'Nr konta:'}  ${bankAccount}`), marginX, curY);
    curY += 3.2;
  }
  if (bankName) {
    doc.text(normalizePl(`Bank:  ${bankName}`), marginX, curY);
    curY += 3.2;
  }
  if (swift) {
    doc.text(normalizePl(`SWIFT:  ${swift}`), marginX, curY);
    curY += 3.2;
  }

  // 9. ANNOTATIONS (Adnotacje)
  curY += 3.5;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(7.5);
  doc.text(normalizePl(isEn ? "Annotations:" : "Adnotacje:"), marginX, curY);
  curY += 3.2;

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.0);
  const isCashAcc = xmlP16 === '1' || !!inv.isCashAccounting || !!inv.richData?.isCashAccounting;
  const isSelfBill = xmlP17 === '1' || !!inv.isSelfBilling || !!inv.richData?.isSelfBilling;
  const isRevCharge = xmlP18 === '1' || !!inv.isReverseCharge || !!inv.richData?.isReverseCharge;
  const isMpp = xmlP18A === '1' || !!inv.isSplitPayment || !!inv.richData?.isSplitPayment;

  const yesNo = (flag) => isEn ? (flag ? 'Yes' : 'No') : (flag ? 'Tak' : 'Nie');

  doc.text(normalizePl(`${isEn ? 'Cash accounting:' : 'Metoda kasowa:'}  ${yesNo(isCashAcc)}`), marginX, curY);
  curY += 3.0;
  doc.text(normalizePl(`${isEn ? 'Self-billing:' : 'Samofakturowanie:'}  ${yesNo(isSelfBill)}`), marginX, curY);
  curY += 3.0;
  doc.text(normalizePl(`${isEn ? 'Reverse charge:' : 'Odwrotne obciążenie:'}  ${yesNo(isRevCharge)}`), marginX, curY);
  curY += 3.0;
  doc.text(normalizePl(`${isEn ? 'Split payment mechanism:' : 'Mechanizm podzielonej płatności:'}  ${yesNo(isMpp)}`), marginX, curY);

  curY += 3.2;
  doc.setDrawColor(203, 213, 225);
  doc.line(marginX, curY, rightMarginX, curY);

  // 10. PAYMENTS SECTION (Płatności)
  curY += 4.0;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text(normalizePl(isEn ? "Payments" : "Platnosci"), marginX, curY);
  curY += 3.0;

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(5.8);
  doc.text(normalizePl(isEn ? "Payment information:" : "Informacja o platnosci:"), marginX, curY);
  doc.setFont("Helvetica", "normal");
  doc.text(normalizePl(isPaid ? (isEn ? "Paid" : "Zaplacono") : (isEn ? "Due" : "Brak zaplaty")), marginX + 34, curY);
  curY += 2.5;

  if (isPaid && paymentDate) {
    doc.setFont("Helvetica", "bold");
    doc.text(normalizePl(isEn ? "Payment date:" : "Data zaplaty:"), marginX, curY);
    doc.setFont("Helvetica", "normal");
    doc.text(normalizePl(paymentDate), marginX + 34, curY);
    curY += 2.5;
  }

  doc.setFont("Helvetica", "bold");
  doc.text(normalizePl(isEn ? "Payment method:" : "Forma platnosci:"), marginX, curY);
  doc.setFont("Helvetica", "normal");
  doc.text(normalizePl(formaPlatnosciLabel), marginX + 34, curY);
  curY += 2.5;

  if (opisPlatnosciInnej) {
    doc.setFont("Helvetica", "bold");
    doc.text(normalizePl(isEn ? "Other payment description:" : "Opis platnosci innej:"), marginX, curY);
    doc.setFont("Helvetica", "normal");
    doc.text(normalizePl(opisPlatnosciInnej), marginX + 34, curY);
    curY += 2.5;
  }

  // Combine all remarks (from XML DodatkowyOpis, StopkaFaktury, order/contract refs, or inv notes/remarks/uwagi)
  const allRemarks = [...xmlRemarks];
  const checkAdd = (val) => {
    if (!val || typeof val !== 'string') return;
    val.split('\n').map(s => s.trim()).filter(Boolean).forEach(r => {
      if (!allRemarks.includes(r)) allRemarks.push(r);
    });
  };
  checkAdd(inv.notes);
  checkAdd(inv.remarks);
  checkAdd(inv.uwagi);
  checkAdd(inv.richData?.remarks);
  checkAdd(inv.richData?.notes);

  // 11. REMARKS / UWAGI / ADDITIONAL INFORMATION
  if (allRemarks.length > 0) {
    curY += 2.8;
    doc.setDrawColor(203, 213, 225);
    doc.line(marginX, curY, rightMarginX, curY);
    curY += 3.0;

    doc.setFont("Helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(15, 23, 42);
    doc.text(normalizePl(isEn ? "Remarks:" : "Uwagi:"), marginX, curY);
    curY += 2.5;

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(5.8);
    allRemarks.forEach(rem => {
      const splitRem = doc.splitTextToSize(normalizePl(rem), contentWidth - 4);
      doc.text(splitRem, marginX, curY);
      curY += splitRem.length * 2.4 + 0.5;
    });
  }

  // Final document output base64
  return doc.output('datauristring').split(',')[1];
};

/**
 * Main Enterprise PDF Generator (1:1 Polish & English VAT Layout)
 * Used universally across the app for both Sales Invoices and Cost Invoices.
 */
export const generateInvoicePdf = (inv, settings, langOverride) => {
  if (!inv) return '';
  try {
    const lang = (langOverride || settings?.language || inv.language || 'en').toLowerCase();
    const isEn = lang === 'en';

    // Determine if this is a Cost/Expense invoice or a Sales invoice
    const isCost = inv.type === 'expense' || 
                   inv.type === 'payment' || 
                   inv.category === 'Cost' || 
                   inv.category === 'costs' || 
                   inv.isIssued === false || 
                   inv.direction === 'received' || 
                   (inv.category && inv.category !== 'Buyer Invoice' && inv.category !== 'sales');

    let currency = inv.currency || 'PLN';
    let paymentMethod = inv.paymentMethod || 'Przelew';

    // XML helper tags extractor
    let xmlP1 = '', xmlP2 = '', xmlP6 = '', xmlCurrency = '';
    let xmlSellerName = '', xmlSellerNip = '', xmlSellerStreet = '', xmlSellerCity = '', xmlSellerCountry = 'Polska', xmlSellerEmail = '', xmlSellerPhone = '';
    let xmlSellerBdo = '', xmlSellerKrs = '', xmlSellerRegon = '';
    let xmlBuyerName = '', xmlBuyerNip = '', xmlBuyerStreet = '', xmlBuyerCity = '', xmlBuyerCountry = 'Polska';
    let xmlPaymentForm = '', xmlPaymentDate = '', xmlPlatnoscInna = '', xmlPaymentDesc = '', xmlBank = '', xmlSwift = '', xmlBankName = '';
    let xmlDoZaplaty = '', xmlZaplacono = '';
    let xmlItems = [];
    let xmlRemarks = [];

    if (inv.rawXml) {
      const xml = inv.rawXml;
      const getTag = (tag, src = xml) => {
        const match = src.match(new RegExp(`<(?:[a-zA-Z0-9]+:)?${tag}>([^<]+)<\\/(?:[a-zA-Z0-9]+:)?${tag}>`, 'i'));
        return match ? match[1].trim() : '';
      };

      xmlP1 = getTag('P_1');
      xmlP2 = getTag('P_2');
      xmlP6 = getTag('P_6');
      xmlCurrency = getTag('KodWaluty') || getTag('P_10');
      if (xmlCurrency) currency = xmlCurrency;

      // Period OkresFa
      const okresBlock = xml.match(/<(?:[a-zA-Z0-9]+:)?OkresFa>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?OkresFa>/i);
      if (okresBlock) {
        const ok = okresBlock[1];
        const p6Od = getTag('P_6_Od', ok);
        const p6Do = getTag('P_6_Do', ok);
        if (p6Od && p6Do) {
          xmlP6 = `${p6Od} - ${p6Do}`;
        } else if (p6Od) {
          xmlP6 = p6Od;
        }
      }

      // Podmiot1 (Seller)
      const p1Block = xml.match(/<(?:[a-zA-Z0-9]+:)?Podmiot1>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Podmiot1>/i);
      if (p1Block) {
        const p1 = p1Block[1];
        xmlSellerNip = getTag('NIP', p1);
        xmlSellerName = getTag('Nazwa', p1) || [getTag('ImiePierwsze', p1), getTag('Nazwisko', p1)].filter(Boolean).join(' ');
        xmlSellerEmail = getTag('Email', p1);
        xmlSellerPhone = getTag('Telefon', p1) || getTag('NrTelefonu', p1);
        xmlSellerStreet = getTag('AdresL1', p1) || [getTag('Ulica', p1), getTag('NrDomu', p1)].filter(Boolean).join(' ');
        xmlSellerCity = getTag('AdresL2', p1) || [getTag('KodPocztowy', p1), getTag('Miejscowosc', p1)].filter(Boolean).join(' ');
        const countryCode = getTag('KodKraju', p1);
        if (countryCode) xmlSellerCountry = mapCountryCode(countryCode);
      }

      // Podmiot2 (Buyer)
      const p2Block = xml.match(/<(?:[a-zA-Z0-9]+:)?Podmiot2>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Podmiot2>/i);
      if (p2Block) {
        const p2 = p2Block[1];
        xmlBuyerNip = getTag('NIP', p2);
        xmlBuyerName = getTag('Nazwa', p2) || [getTag('ImiePierwsze', p2), getTag('Nazwisko', p2)].filter(Boolean).join(' ');
        xmlBuyerStreet = getTag('AdresL1', p2) || [getTag('Ulica', p2), getTag('NrDomu', p2)].filter(Boolean).join(' ');
        xmlBuyerCity = getTag('AdresL2', p2) || [getTag('KodPocztowy', p2), getTag('Miejscowosc', p2)].filter(Boolean).join(' ');
        const countryCode = getTag('KodKraju', p2);
        if (countryCode) xmlBuyerCountry = mapCountryCode(countryCode);
      }

      // Payment details
      const platBlock = xml.match(/<(?:[a-zA-Z0-9]+:)?Platnosc>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Platnosc>/i);
      if (platBlock) {
        const pl = platBlock[1];
        xmlZaplacono = getTag('Zaplacono', pl);
        xmlPaymentDate = getTag('DataZaplaty', pl) || getTag('TerminPlatnosci', pl);
        xmlPaymentForm = getTag('FormaPlatnosci', pl);
        xmlPaymentDesc = getTag('OpisPlatnosci', pl);
        xmlPlatnoscInna = getTag('PlatnoscInna', pl);
        xmlBank = getTag('NrRB', pl);
        xmlSwift = getTag('SWIFT', pl);
        xmlBankName = getTag('NazwaBanku', pl);
      }

      const rozlBlock = xml.match(/<(?:[a-zA-Z0-9]+:)?Rozliczenie>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Rozliczenie>/i);
      if (rozlBlock) {
        const rz = rozlBlock[1];
        xmlDoZaplaty = getTag('DoZaplaty', rz);
        if (getTag('Zaplacono', rz)) xmlZaplacono = getTag('Zaplacono', rz);
      }

      // Remarks & Additional descriptions
      const descRegex = /<(?:[a-zA-Z0-9]+:)?DodatkowyOpis>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?DodatkowyOpis>/gi;
      let match;
      while ((match = descRegex.exec(xml)) !== null) {
        const klucz = getTag('Klucz', match[1]);
        const wartosc = getTag('Wartosc', match[1]);
        if (klucz && wartosc) xmlRemarks.push(`${klucz}: ${wartosc}`);
        else if (wartosc) xmlRemarks.push(wartosc);
      }

      // Registry numbers from Stopka/Rejestry (only populated values)
      const regBlock = xml.match(/<(?:[a-zA-Z0-9]+:)?Rejestry>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?Rejestry>/i);
      if (regBlock) {
        xmlSellerBdo = getTag('BDO', regBlock[1]);
        xmlSellerKrs = getTag('KRS', regBlock[1]);
        xmlSellerRegon = getTag('REGON', regBlock[1]);
      }

      // Line items FaWiersz
      const itemRegex = /<(?:[a-zA-Z0-9]+:)?FaWiersz>([\s\S]*?)<\/(?:[a-zA-Z0-9]+:)?FaWiersz>/gi;
      let itemMatch;
      while ((itemMatch = itemRegex.exec(xml)) !== null) {
        const it = itemMatch[1];
        const name = getTag('P_7', it) || (isEn ? 'Service / Goods' : 'Usluga / Towar');
        const rawP8A = getTag('P_8A', it);
        const rawP8B = getTag('P_8B', it);
        
        let qty = 1;
        let unit = 'szt';

        const p8aIsNum = rawP8A !== '' && !isNaN(parseFloat(rawP8A)) && isFinite(rawP8A);
        const p8bIsNum = rawP8B !== '' && !isNaN(parseFloat(rawP8B)) && isFinite(rawP8B);

        if (p8aIsNum && !p8bIsNum) {
          qty = parseFloat(rawP8A) || 1;
          unit = rawP8B || 'szt';
        } else if (!p8aIsNum && p8bIsNum) {
          qty = parseFloat(rawP8B) || 1;
          unit = rawP8A || 'szt';
        } else if (p8aIsNum && p8bIsNum) {
          qty = parseFloat(rawP8A) || 1;
          unit = 'szt';
        } else {
          qty = 1;
          unit = rawP8A || rawP8B || 'szt';
        }

        if (!isNaN(parseFloat(unit)) && isFinite(unit)) {
          unit = 'szt';
        }

        const netPrice = parseFloat(getTag('P_9A', it)) || 0;
        const rawNet = parseFloat(getTag('P_11', it));
        const rawGross = parseFloat(getTag('P_11Gross', it) || getTag('P_11Brutto', it) || getTag('P_11A', it));
        const vatRate = getTag('P_12', it) || '23';

        let vatPct = 0.23;
        const lowerVat = String(vatRate).toLowerCase();
        if (['np', 'oo', 'zw', 'exempt', '0', '0%'].some(k => lowerVat === k || lowerVat.startsWith(k))) {
          vatPct = 0;
        } else {
          const parsedRate = parseFloat(vatRate);
          if (!isNaN(parsedRate)) {
            vatPct = parsedRate > 1 ? parsedRate / 100 : parsedRate;
          }
        }

        let net = 0;
        let vat = 0;
        let gross = 0;

        if (!isNaN(rawNet) && rawNet > 0) {
          net = rawNet;
          const rawVat = parseFloat(getTag('P_11Vat', it));
          vat = !isNaN(rawVat) && rawVat > 0 ? rawVat : Math.round(net * vatPct * 100) / 100;
          gross = !isNaN(rawGross) && rawGross > 0 ? rawGross : Math.round((net + vat) * 100) / 100;
        } else if (!isNaN(rawGross) && rawGross > 0) {
          gross = rawGross;
          net = Math.round((gross / (1 + vatPct)) * 100) / 100;
          vat = Math.round((gross - net) * 100) / 100;
        } else {
          net = Math.round(netPrice * qty * 100) / 100;
          vat = Math.round(net * vatPct * 100) / 100;
          gross = Math.round((net + vat) * 100) / 100;
        }

        xmlItems.push({
          name,
          qty,
          unit,
          netPrice: netPrice || (qty > 0 ? net / qty : net),
          net,
          vatRate,
          vat,
          gross
        });
      }
    }

    // Format invoice summary safely
    let invoiceSummary = {
      net: parseFloat(inv.summary?.net !== undefined ? inv.summary.net : (inv.net_val !== undefined ? inv.net_val : (inv.netAmount !== undefined ? inv.netAmount : (inv.net !== undefined ? inv.net : 0)))) || 0,
      vat: parseFloat(inv.summary?.vat !== undefined ? inv.summary.vat : (inv.vat_val !== undefined ? inv.vat_val : (inv.vatAmount !== undefined ? inv.vatAmount : (inv.vat !== undefined ? inv.vat : 0)))) || 0,
      gross: parseFloat(inv.summary?.gross !== undefined ? inv.summary.gross : (inv.gross_amount !== undefined ? inv.gross_amount : (inv.grossAmount !== undefined ? inv.grossAmount : (inv.gross !== undefined ? inv.gross : 0)))) || 0,
    };

    let rawItems = (xmlItems.length > 0) ? xmlItems : (inv.items || inv.richData?.items || []);
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      rawItems = [{
        name: inv.description || (isCost ? 'Zakup towaru / usługi' : 'Usługa programistyczna / doradztwo IT'),
        qty: 1,
        unit: 'szt',
        netPrice: invoiceSummary.net || (invoiceSummary.gross / 1.23),
        vatRate: invoiceSummary.vat === 0 ? '0%' : '23%',
        net: invoiceSummary.net || (invoiceSummary.gross / 1.23),
        vat: invoiceSummary.vat || (invoiceSummary.gross - invoiceSummary.gross / 1.23),
        gross: invoiceSummary.gross
      }];
    }

    const items = rawItems.map(item => resolveLineItem(item, invoiceSummary));

    if (invoiceSummary.net === 0 && invoiceSummary.gross === 0) {
      let sumNet = 0;
      let sumVat = 0;
      let sumGross = 0;
      items.forEach(it => {
        sumNet += it.net;
        sumVat += it.vat;
        sumGross += it.gross;
      });
      invoiceSummary = {
        net: Math.round(sumNet * 100) / 100,
        vat: Math.round(sumVat * 100) / 100,
        gross: Math.round(sumGross * 100) / 100
      };
    }

    const invoiceNumber = inv.invoiceNumber || inv.invoice_num || inv.number || xmlP2 || 'INV-001';
    const issueDate = inv.issueDate || inv.date_issued || xmlP1 || '';
    const saleDate = inv.saleDate || inv.date_delivery || xmlP6 || issueDate;
    const dueDate = inv.dueDate || inv.due_date || xmlPaymentDate || saleDate;
    
    let isPaid = inv.isPaid !== undefined ? inv.isPaid : true;
    if (xmlDoZaplaty && !xmlZaplacono && !xmlPaymentDate) {
      isPaid = false;
    }
    const paidAmount = isPaid ? invoiceSummary.gross : (inv.paidAmount || 0);
    const dueAmount = isPaid ? 0 : Math.max(0, invoiceSummary.gross - paidAmount);

    // Foreign currency and exchange rate variables (Art. 31a / 106e)
    const isForeign = currency && currency !== 'PLN';
    const exchangeRate = parseFloat(inv.exchangeRate || inv.kursWaluty || 1) || 1;
    const exchangeRateDate = inv.exchangeRateDate || inv.exchangeDate || inv.kursWalutyData || saleDate || issueDate || 'NBP';

    // Initialize jsPDF document (A4 Portrait)
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      putOnlyUsedFonts: true,
      compress: true
    });

    // Visual Template styling preset
    const templateType = settings?.invoiceTemplate || 'modern_blue';
    const theme = {
      accentColor: [37, 99, 235],       // modern_blue
      headerBg: [239, 246, 255],
      headerText: [30, 41, 59],
      tableBorder: [203, 213, 225],
      hasTopAccent: true
    };
    if (templateType === 'minimal_slate') {
      theme.accentColor = [71, 85, 105];
      theme.headerBg = [248, 250, 252];
      theme.headerText = [15, 23, 42];
      theme.tableBorder = [226, 232, 240];
      theme.hasTopAccent = false;
    } else if (templateType === 'classic_tabular') {
      theme.accentColor = [15, 23, 42];
      theme.headerBg = [241, 245, 249];
      theme.headerText = [15, 23, 42];
      theme.tableBorder = [148, 163, 184];
      theme.hasTopAccent = false;
    } else if (templateType === 'executive_dark') {
      theme.accentColor = [15, 23, 42];
      theme.headerBg = [15, 23, 42];
      theme.headerText = [255, 255, 255];
      theme.tableBorder = [203, 213, 225];
      theme.hasTopAccent = true;
    }

    if (theme.hasTopAccent) {
      doc.setFillColor(theme.accentColor[0], theme.accentColor[1], theme.accentColor[2]);
      doc.rect(0, 0, 210, 2.5, 'F');
    }

    const pageHeight = 297;
    const marginX = 15;
    const rightMarginX = 195;
    const contentWidth = rightMarginX - marginX; // 180mm

    // Format Dates helper (yyyy-mm-dd)
    const formatPdfDate = (dStr) => {
      if (!dStr) return '';
      const clean = String(dStr).split('T')[0];
      if (clean.includes('-')) {
        const parts = clean.split('-');
        if (parts.length === 3) {
          if (parts[0].length === 4) return clean; // YYYY-MM-DD
          if (parts[2].length === 4) return `${parts[2]}-${parts[1]}-${parts[0]}`;
        }
      }
      return clean;
    };

    // Helper for footer
    const drawPageFooter = (pageNum, totalPagesCount) => {
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(6.8);
      doc.setTextColor(148, 163, 184);
      const pageStr = isEn ? `Page ${pageNum} of ${totalPagesCount}` : `Strona ${pageNum} z ${totalPagesCount}`;
      doc.text(pageStr, marginX, pageHeight - 10);
    };

    // 1. TOP HEADER SECTION
    let topY = 12;

    // Header Left: Invoice Title & Metadata
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(11.5);
    doc.setTextColor(15, 23, 42);
    
    let invoiceTitle = '';
    if (inv.isCorrection) {
      invoiceTitle = isEn ? `Corrective Invoice No. ${invoiceNumber}` : `Faktura korygująca nr ${invoiceNumber}`;
    } else {
      invoiceTitle = isEn ? `Invoice No. ${invoiceNumber}` : `Faktura nr ${invoiceNumber}`;
    }
    doc.text(normalizePl(invoiceTitle), marginX, topY);

    doc.setFont("Helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);

    const metaLabelW = isEn ? 26 : 30;

    topY += 4.5;
    const lblIssue = isEn ? "Date of issue:" : "Data wystawienia:";
    doc.text(normalizePl(lblIssue), marginX, topY);
    doc.setFont("Helvetica", "normal");
    doc.text(normalizePl(formatPdfDate(issueDate)), marginX + metaLabelW, topY);

    topY += 3.8;
    doc.setFont("Helvetica", "bold");
    const lblSale = isEn ? "Date of sale:" : "Data sprzedaży:";
    doc.text(normalizePl(lblSale), marginX, topY);
    doc.setFont("Helvetica", "normal");
    doc.text(normalizePl(formatPdfDate(saleDate)), marginX + metaLabelW, topY);

    topY += 3.8;
    doc.setFont("Helvetica", "bold");
    const lblPay = isEn ? "Payment:" : "Płatność:";
    doc.text(normalizePl(lblPay), marginX, topY);
    doc.setFont("Helvetica", "normal");
    
    let paymentMethodName = xmlPlatnoscInna || xmlPaymentDesc || paymentMethod;
    if (xmlPaymentForm === '1') paymentMethodName = isEn ? 'Cash' : 'Gotówka';
    else if (xmlPaymentForm === '6') paymentMethodName = isEn ? 'Bank Transfer' : 'Przelew';
    else if (paymentMethod === 'transfer' || paymentMethod === 'Przelew') paymentMethodName = isEn ? 'Bank Transfer' : 'Przelew';
    else if (paymentMethod === 'card' || paymentMethod === 'Karta') paymentMethodName = isEn ? 'Card' : 'Karta';
    else if (paymentMethod === 'cash' || paymentMethod === 'Gotowka' || paymentMethod === 'Gotówka') paymentMethodName = isEn ? 'Cash' : 'Gotówka';
    doc.text(normalizePl(paymentMethodName), marginX + metaLabelW, topY);

    if (!isPaid && dueDate && dueDate !== issueDate) {
      topY += 3.8;
      doc.setFont("Helvetica", "bold");
      const lblDue = isEn ? "Due date:" : "Termin płatności:";
      doc.text(normalizePl(lblDue), marginX, topY);
      doc.setFont("Helvetica", "normal");
      doc.text(normalizePl(formatPdfDate(dueDate)), marginX + metaLabelW, topY);
    }

    // Header Right: Company Logo (Only for Sales invoices issued by user)
    const hasLogo = !isCost && !!settings?.companyLogo;
    if (hasLogo) {
      try {
        const imgProps = doc.getImageProperties(settings.companyLogo);
        const imgAspect = (imgProps.width && imgProps.height) ? (imgProps.width / imgProps.height) : (40 / 16);
        const maxLogoW = 40;
        const maxLogoH = 17;
        let logoW = maxLogoW;
        let logoH = logoW / imgAspect;
        if (logoH > maxLogoH) {
          logoH = maxLogoH;
          logoW = logoH * imgAspect;
        }
        const logoX = rightMarginX - logoW;
        const fileFormat = imgProps.fileType || 'PNG';
        doc.addImage(settings.companyLogo, fileFormat, logoX, 10, logoW, logoH, undefined, 'FAST');
      } catch (err) {
        console.error('Failed to add logo to PDF:', err);
      }
    }

    // Horizontal separator line
    let sectionY = Math.max(topY + 5.0, 30);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(marginX, sectionY, rightMarginX, sectionY);

    // 2. PARTIES SECTION (Seller / Buyer)
    sectionY += 4.5;
    const colFromX = marginX;
    const colToX = marginX + 92; // 50% split (90mm each)
    const partyColWidth = 84;

    let fromY = sectionY;
    let toY = sectionY;

    // Left Column: Sprzedawca / Seller
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    doc.text(normalizePl(isEn ? "Seller" : "Sprzedawca"), colFromX, fromY);
    fromY += 3.8;

    let sellerName = '';
    let rawSellerAddr = '';
    let sellerPostal = '';
    let sellerCity = '';
    let sellerCountry = 'Polska';
    let sellerNip = '';
    let sellerPhone = '';
    let sellerEmail = '';
    let rawBank = '';
    let bankNameVal = '';
    let swiftVal = '';

    if (isCost) {
      sellerName = xmlSellerName || 
                   inv.sellerName || 
                   (typeof inv.seller === 'object' ? inv.seller?.name : inv.seller) || 
                   inv.vendor || 
                   inv.counterparty || 
                   inv.richData?.seller || 
                   inv.richData?.sellerName || 
                   (isEn ? 'Seller' : 'Sprzedawca');

      rawSellerAddr = xmlSellerStreet || 
                      inv.sellerAddress || 
                      inv.seller_address || 
                      (typeof inv.seller === 'object' ? (inv.seller?.address || inv.seller?.street) : '') || 
                      inv.richData?.sellerAddress || 
                      '';

      sellerPostal = (typeof inv.seller === 'object' ? inv.seller?.postalCode : '') || inv.sellerPostal || '';
      sellerCity = xmlSellerCity || (typeof inv.seller === 'object' ? inv.seller?.city : '') || inv.sellerCity || '';
      sellerCountry = xmlSellerCountry || (typeof inv.seller === 'object' ? inv.seller?.country : '') || inv.sellerCountry || 'Polska';
      
      sellerNip = xmlSellerNip || 
                  inv.sellerNip || 
                  inv.seller_nip || 
                  (typeof inv.seller === 'object' ? inv.seller?.nip : '') || 
                  inv.richData?.sellerNip || 
                  '';

      sellerPhone = xmlSellerPhone || (typeof inv.seller === 'object' ? inv.seller?.phone : '') || inv.sellerPhone || '';
      sellerEmail = xmlSellerEmail || (typeof inv.seller === 'object' ? inv.seller?.email : '') || inv.sellerEmail || inv.seller_email || '';

      rawBank = xmlBank || inv.bankAccount || inv.bank_account || inv.richData?.bankAccount || '';
      bankNameVal = xmlBankName || inv.bankName || inv.bank_name || inv.richData?.bankName || '';
      swiftVal = xmlSwift || inv.swift || inv.richData?.swift || '';
    } else {
      sellerName = settings?.companyName || (isEn ? 'Seller' : 'Sprzedawca');
      rawSellerAddr = settings?.street || settings?.address || '';
      sellerPostal = settings?.postalCode || '';
      sellerCity = settings?.city || '';
      sellerCountry = settings?.country || 'Polska';
      sellerNip = settings?.nip || '';
      sellerPhone = settings?.phoneNumber || '';
      sellerEmail = settings?.companyEmail || '';
      rawBank = inv.bankAccount || settings?.bankAccount || '';
      bankNameVal = inv.bankName || settings?.bankName || '';
      swiftVal = inv.swift || settings?.swift || '';
    }

    const drawPartyBlock = ({ x, startY, name, nip, phone, email, rawAddr, postal, city, country }) => {
      let y = startY;
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(30, 41, 59);

      // 1. Company Name
      const splitName = doc.splitTextToSize(normalizePl(name), partyColWidth);
      doc.text(splitName, x, y);
      y += splitName.length * 3.2;

      // 2. NIP
      if (nip) {
        const cleanNipVal = String(nip).replace(/[^A-Za-z0-9]/g, '');
        if (cleanNipVal) {
          doc.text(`NIP: ${cleanNipVal}`, x, y);
          y += 3.0;
        }
      }

      // 3. Telephone number (+ optional email)
      if (phone) {
        doc.text(normalizePl(`tel. ${phone}`), x, y);
        y += 3.0;
      }
      if (email) {
        doc.text(normalizePl(email), x, y);
        y += 3.0;
      }

      // 4. Space + Address section
      const parsed = parseAddressComponents(rawAddr, postal, city, country || '');
      const rawCountry = (parsed.country || country || '').trim();
      const countryCode = /^(polska|poland|pl)$/i.test(rawCountry) ? 'PL' : rawCountry;
      const streetLine = [countryCode, parsed.street].filter(Boolean).join(', ');
      const postalCityLine = parsed.postalCode && parsed.city?.startsWith(parsed.postalCode)
        ? parsed.city
        : [parsed.postalCode, parsed.city].filter(Boolean).join(' ');

      if (streetLine || postalCityLine) {
        y += 2.0;
        doc.setFont("Helvetica", "bold");
        doc.text(normalizePl(isEn ? "Address" : "Adres"), x, y);
        y += 3.0;

        doc.setFont("Helvetica", "normal");
        if (streetLine) {
          const splitStreet = doc.splitTextToSize(normalizePl(streetLine), partyColWidth);
          doc.text(splitStreet, x, y);
          y += splitStreet.length * 3.0;
        }
        if (postalCityLine) {
          const splitCity = doc.splitTextToSize(normalizePl(postalCityLine), partyColWidth);
          doc.text(splitCity, x, y);
          y += splitCity.length * 3.0;
        }
      }
      return y;
    };

    fromY = drawPartyBlock({
      x: colFromX,
      startY: fromY,
      name: sellerName,
      nip: sellerNip,
      phone: sellerPhone,
      email: sellerEmail,
      rawAddr: rawSellerAddr,
      postal: sellerPostal,
      city: sellerCity,
      country: sellerCountry
    });

    // Bank account details under Seller
    if (rawBank || bankNameVal) {
      fromY += 1.5;
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(7.2);
      doc.text(normalizePl(isEn ? "Bank account:" : "Rachunek bankowy:"), colFromX, fromY);
      fromY += 3.0;

      doc.setFont("Helvetica", "normal");
      doc.setFontSize(6.8);
      const bankAccountVal = formatIBAN(rawBank) || rawBank;

      if (bankAccountVal) {
        const accountLine = `${bankAccountVal}${swiftVal ? ` ${swiftVal}` : ''}`;
        const splitBank = doc.splitTextToSize(normalizePl(accountLine), partyColWidth);
        doc.text(splitBank, colFromX, fromY);
        fromY += splitBank.length * 2.8;
      }
      if (currency || bankNameVal) {
        const currencyBankLine = [currency, bankNameVal].filter(Boolean).join(' | ');
        const splitMeta = doc.splitTextToSize(normalizePl(currencyBankLine), partyColWidth);
        doc.text(splitMeta, colFromX, fromY);
        fromY += splitMeta.length * 2.8;
      }
    }

    // Registry details under Seller (only populated values, no empty clutter)
    const sellerKrs = xmlSellerKrs || inv.sellerKrs || (!isCost ? settings?.krs : '') || '';
    const sellerRegon = xmlSellerRegon || inv.sellerRegon || (!isCost ? settings?.regon : '') || '';
    const sellerBdo = xmlSellerBdo || inv.sellerBdo || (!isCost ? settings?.bdo : '') || '';
    const registryParts = [
      sellerKrs ? `KRS: ${sellerKrs}` : '',
      sellerRegon ? `REGON: ${sellerRegon}` : '',
      sellerBdo ? `BDO: ${sellerBdo}` : ''
    ].filter(Boolean);
    if (registryParts.length > 0) {
      fromY += 1.2;
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      const splitReg = doc.splitTextToSize(normalizePl(registryParts.join(' | ')), partyColWidth);
      doc.text(splitReg, colFromX, fromY);
      fromY += splitReg.length * 2.8;
    }

    // Right Column: Nabywca / Buyer
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    doc.text(normalizePl(isEn ? "Buyer" : "Nabywca"), colToX, toY);
    toY += 3.8;

    let buyerName = '';
    let rawBuyerAddr = '';
    let buyerPostal = '';
    let buyerCity = '';
    let buyerCountry = 'Polska';
    let buyerNip = '';
    let buyerPhone = '';
    let buyerEmail = '';

    if (isCost) {
      buyerName = xmlBuyerName || inv.buyerName || (typeof inv.buyer === 'object' ? inv.buyer?.name : inv.buyer) || settings?.companyName || (isEn ? 'Buyer' : 'Nabywca');
      rawBuyerAddr = xmlBuyerStreet || inv.buyerAddress || inv.buyer_address || (typeof inv.buyer === 'object' ? (inv.buyer?.address || inv.buyer?.street) : '') || [settings?.street, settings?.postalCode, settings?.city].filter(Boolean).join(', ') || settings?.address || '';
      buyerPostal = (typeof inv.buyer === 'object' ? inv.buyer?.postalCode : '') || inv.buyerPostal || settings?.postalCode || '';
      buyerCity = xmlBuyerCity || (typeof inv.buyer === 'object' ? inv.buyer?.city : '') || inv.buyerCity || settings?.city || '';
      buyerCountry = xmlBuyerCountry || (typeof inv.buyer === 'object' ? inv.buyer?.country : '') || inv.buyerCountry || settings?.country || 'Polska';
      buyerNip = xmlBuyerNip || inv.buyerNip || inv.buyer_nip || (typeof inv.buyer === 'object' ? inv.buyer?.nip : '') || settings?.nip || '';
      buyerPhone = (typeof inv.buyer === 'object' ? inv.buyer?.phone : '') || inv.buyerPhone || settings?.phoneNumber || settings?.phone || '';
      buyerEmail = (typeof inv.buyer === 'object' ? inv.buyer?.email : '') || inv.buyerEmail || inv.buyer_email || settings?.companyEmail || '';
    } else {
      buyerName = inv.buyerName || (typeof inv.buyer === 'object' ? inv.buyer?.name : inv.buyer) || xmlBuyerName || 'Klient';
      buyerNip = inv.buyerNip || inv.buyer_nip || (typeof inv.buyer === 'object' ? inv.buyer?.nip : '') || xmlBuyerNip || '';
      buyerPhone = (typeof inv.buyer === 'object' ? inv.buyer?.phone : '') || inv.buyerPhone || '';
      buyerEmail = (typeof inv.buyer === 'object' ? inv.buyer?.email : '') || inv.buyerEmail || inv.buyer_email || '';
      rawBuyerAddr = inv.buyerAddress || inv.buyer_address || (typeof inv.buyer === 'object' ? (inv.buyer?.address || inv.buyer?.street) : '') || xmlBuyerStreet || '';
      buyerPostal = (typeof inv.buyer === 'object' ? inv.buyer?.postalCode : '') || inv.buyerPostal || '';
      buyerCity = (typeof inv.buyer === 'object' ? inv.buyer?.city : '') || inv.buyerCity || xmlBuyerCity || '';
      buyerCountry = (typeof inv.buyer === 'object' ? inv.buyer?.country : '') || inv.buyerCountry || xmlBuyerCountry || '';
    }

    toY = drawPartyBlock({
      x: colToX,
      startY: toY,
      name: buyerName,
      nip: buyerNip,
      phone: buyerPhone,
      email: buyerEmail,
      rawAddr: rawBuyerAddr,
      postal: buyerPostal,
      city: buyerCity,
      country: buyerCountry
    });

    // 3. LINE ITEMS TABLE (Bounded Grid Table matching standard VAT invoice)
    let tableY = Math.max(fromY, toY) + 4.5;

    // Table Column Widths (Sum = 182mm)
    const colWidths = {
      lp: 8,
      name: 56,
      qty: 16,
      price: 20,
      net: 22,
      vatRate: 14,
      vat: 20,
      gross: 26
    };

    const colPositions = {
      lp: marginX,
      name: marginX + 8,
      qty: marginX + 8 + 56,
      price: marginX + 8 + 56 + 16,
      net: marginX + 8 + 56 + 16 + 20,
      vatRate: marginX + 8 + 56 + 16 + 20 + 22,
      vat: marginX + 8 + 56 + 16 + 20 + 22 + 14,
      gross: marginX + 8 + 56 + 16 + 20 + 22 + 14 + 20
    };

    const cellPad = 3.5; // Right cell padding for comfortable spacing

    const renderTableHeader = (currY) => {
      // Fill header background
      doc.setFillColor(theme.headerBg[0], theme.headerBg[1], theme.headerBg[2]);
      doc.rect(marginX, currY, contentWidth, 6.2, 'F');

      // Draw borders
      doc.setDrawColor(theme.tableBorder[0], theme.tableBorder[1], theme.tableBorder[2]);
      doc.setLineWidth(0.2);
      doc.rect(marginX, currY, contentWidth, 6.2, 'S');

      // Vertical column dividers
      let xOffset = marginX;
      Object.values(colWidths).slice(0, -1).forEach(w => {
        xOffset += w;
        doc.line(xOffset, currY, xOffset, currY + 6.2);
      });

      // Text Header Labels
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(6.8);
      doc.setTextColor(theme.headerText[0], theme.headerText[1], theme.headerText[2]);

      doc.text(isEn ? "No." : "LP", colPositions.lp + colWidths.lp / 2, currY + 4.2, { align: 'center' });
      doc.text(normalizePl(isEn ? "Item / Service description" : "Nazwa towaru / usługi"), colPositions.name + 2.5, currY + 4.2);
      doc.text(normalizePl(isEn ? "Qty (Unit)" : "Ilość (j.m.)"), colPositions.qty + colWidths.qty / 2, currY + 4.2, { align: 'center' });
      doc.text(normalizePl(isEn ? "Net price" : "Cena netto"), colPositions.price + colWidths.price - cellPad, currY + 4.2, { align: 'right' });
      doc.text(normalizePl(isEn ? "Net amount" : "Wartość netto"), colPositions.net + colWidths.net - cellPad, currY + 4.2, { align: 'right' });
      doc.text("VAT %", colPositions.vatRate + colWidths.vatRate / 2, currY + 4.2, { align: 'center' });
      doc.text(normalizePl(isEn ? "VAT amount" : "Wartość VAT"), colPositions.vat + colWidths.vat - cellPad, currY + 4.2, { align: 'right' });
      doc.text(normalizePl(isEn ? "Gross amount" : "Wartość brutto"), colPositions.gross + colWidths.gross - cellPad, currY + 4.2, { align: 'right' });
    };

    renderTableHeader(tableY);
    tableY += 6.2;

    const checkPageBreak = (neededHeight) => {
      if (tableY + neededHeight > 255) {
        doc.addPage();
        tableY = 16;
        renderTableHeader(tableY);
        tableY += 6.2;
      }
    };

    // Table Body Rows
    items.forEach((item, index) => {
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(7.0);
      doc.setTextColor(15, 23, 42);

      const splitName = doc.splitTextToSize(normalizePl(item.name), colWidths.name - 5);
      const rowHeight = Math.max(splitName.length * 3.2 + 2.4, 5.5);
      checkPageBreak(rowHeight);

      // Row cell rectangle
      doc.setDrawColor(theme.tableBorder[0], theme.tableBorder[1], theme.tableBorder[2]);
      doc.setLineWidth(0.18);
      doc.rect(marginX, tableY, contentWidth, rowHeight, 'S');

      // Column dividers
      let xOffset = marginX;
      Object.values(colWidths).slice(0, -1).forEach(w => {
        xOffset += w;
        doc.line(xOffset, tableY, xOffset, tableY + rowHeight);
      });

      const textBaselineY = tableY + 3.6;
      doc.text(`${index + 1}`, colPositions.lp + colWidths.lp / 2, textBaselineY, { align: 'center' });
      doc.text(splitName, colPositions.name + 2.5, textBaselineY);
      const unitDisplay = (!item.unit || item.unit === 'szt' || item.unit === '1' || !isNaN(parseFloat(item.unit))) 
        ? `${item.qty}` 
        : `${item.qty} (${item.unit})`;
      doc.text(unitDisplay, colPositions.qty + colWidths.qty / 2, textBaselineY, { align: 'center' });
      doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(item.netPrice), colPositions.price + colWidths.price - cellPad, textBaselineY, { align: 'right' });
      doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(item.net), colPositions.net + colWidths.net - cellPad, textBaselineY, { align: 'right' });
      doc.text(String(item.vatRate).toUpperCase(), colPositions.vatRate + colWidths.vatRate / 2, textBaselineY, { align: 'center' });
      doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(item.vat), colPositions.vat + colWidths.vat - cellPad, textBaselineY, { align: 'right' });
      doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(item.gross), colPositions.gross + colWidths.gross - cellPad, textBaselineY, { align: 'right' });

      tableY += rowHeight;
    });

    // Table Total: "Razem" / "Total" Row (Bold)
    checkPageBreak(5.5);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(7.5);
    doc.rect(marginX, tableY, contentWidth, 5.5, 'S');

    let xTotOffset = marginX;
    Object.values(colWidths).slice(0, -1).forEach(w => {
      xTotOffset += w;
      doc.line(xTotOffset, tableY, xTotOffset, tableY + 5.5);
    });

    doc.text(normalizePl(isEn ? "Total" : "Razem"), colPositions.net - 3, tableY + 3.8, { align: 'right' });
    doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(invoiceSummary.net), colPositions.net + colWidths.net - cellPad, tableY + 3.8, { align: 'right' });
    doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(invoiceSummary.vat), colPositions.vat + colWidths.vat - cellPad, tableY + 3.8, { align: 'right' });
    doc.text(new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2 }).format(invoiceSummary.gross), colPositions.gross + colWidths.gross - cellPad, tableY + 3.8, { align: 'right' });

    tableY += 5.5;

    // 4. SUMMARY BLOCK (Right side with wide clearance to prevent overlap)
    let summaryY = tableY + 5.0;
    const sumBlockWidth = 75; // 75mm wide clearance
    const sumLabelX = rightMarginX - sumBlockWidth;
    const sumValX = rightMarginX;

    doc.setFont("Helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);

    doc.text(normalizePl(isEn ? "Total Net" : "Wartość netto"), sumLabelX, summaryY);
    doc.text(normalizePl(formatCurrencyPdf(invoiceSummary.net, currency)), sumValX, summaryY, { align: 'right' });

    summaryY += 4.0;
    doc.text(normalizePl(isEn ? "Total VAT" : "Wartość VAT"), sumLabelX, summaryY);
    doc.text(normalizePl(formatCurrencyPdf(invoiceSummary.vat, currency)), sumValX, summaryY, { align: 'right' });

    summaryY += 4.5;
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(normalizePl(isEn ? "Grand Total" : "Wartość brutto"), sumLabelX, summaryY);
    doc.text(normalizePl(formatCurrencyPdf(invoiceSummary.gross, currency)), sumValX, summaryY, { align: 'right' });

    // 4b. FOREIGN CURRENCY CONVERSION & POLISH VAT (Art. 31a & 106e ustawy o VAT)
    if (isForeign) {
      const vatPln = inv.summaryPln?.vat ?? (invoiceSummary.vat * exchangeRate);
      const netPln = inv.summaryPln?.net ?? (invoiceSummary.net * exchangeRate);
      const grossPln = inv.summaryPln?.gross ?? (invoiceSummary.gross * exchangeRate);

      const convX = marginX;
      const convWidth = Math.max(60, contentWidth - sumBlockWidth - 10);
      let convY = tableY + 4.5;

      doc.setFont("Helvetica", "bold");
      doc.setFontSize(6.8);
      doc.setTextColor(15, 23, 42);
      const convTitleLines = doc.splitTextToSize(
        normalizePl(isEn ? "Currency Conversion (Art. 31a / 106e Polish VAT Act):" : "Przeliczenie waluty i podatek VAT w PLN (Art. 31a / 106e):"),
        convWidth
      );
      doc.text(convTitleLines, convX, convY);
      convY += convTitleLines.length * 3.1;

      doc.setFont("Helvetica", "normal");
      doc.setFontSize(6.5);
      doc.setTextColor(51, 65, 85);
      const rateInfo = isEn
        ? `Exchange rate: 1 ${currency} = ${exchangeRate.toFixed(4)} PLN (NBP date: ${exchangeRateDate})`
        : `Kurs średni NBP: 1 ${currency} = ${exchangeRate.toFixed(4)} PLN (z dnia ${exchangeRateDate})`;
      const rateLines = doc.splitTextToSize(normalizePl(rateInfo), convWidth);
      doc.text(rateLines, convX, convY);
      convY += rateLines.length * 3.0;

      doc.setFont("Helvetica", "bold");
      doc.setFontSize(6.8);
      doc.setTextColor(30, 41, 59);
      const vatText = isEn
        ? `VAT in PLN: ${formatCurrencyPdf(vatPln, 'PLN')}`
        : `Kwota VAT w PLN: ${formatCurrencyPdf(vatPln, 'PLN')}`;
      doc.text(normalizePl(vatText), convX, convY);
      convY += 3.1;

      doc.setFont("Helvetica", "normal");
      doc.setFontSize(6.2);
      doc.setTextColor(100, 116, 139);
      const plnSummary = isEn
        ? `Net: ${formatCurrencyPdf(netPln, 'PLN')} | Gross: ${formatCurrencyPdf(grossPln, 'PLN')}`
        : `Wartość netto: ${formatCurrencyPdf(netPln, 'PLN')} | Brutto: ${formatCurrencyPdf(grossPln, 'PLN')}`;
      doc.text(normalizePl(plnSummary), convX, convY);
      summaryY = Math.max(summaryY, convY + 1.5);
    }

    // 5. PAYMENT BREAKDOWN & SŁOWNIE WITH HORIZONTAL DIVIDER LINES
    let payY = summaryY + 5.5;
    checkPageBreak(38);

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);

    // Line 1: Top divider line
    doc.line(marginX, payY, rightMarginX, payY);

    payY += 4.2;
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(8.0);
    doc.setTextColor(15, 23, 42);

    doc.text(normalizePl(isEn ? "Amount paid" : "Kwota opłacona"), marginX, payY);
    doc.text(normalizePl(formatCurrencyPdf(paidAmount, currency)), marginX + (isEn ? 30 : 34), payY);

    payY += 2.8;
    // Line 2: Middle divider line
    doc.line(marginX, payY, rightMarginX, payY);

    payY += 4.2;
    doc.setTextColor(theme.accentColor[0], theme.accentColor[1], theme.accentColor[2]);
    doc.text(normalizePl(isEn ? "Amount due" : "Do zapłaty"), marginX, payY);
    doc.text(normalizePl(formatCurrencyPdf(dueAmount, currency)), marginX + (isEn ? 30 : 34), payY);
    doc.setTextColor(15, 23, 42);
    if (isForeign && dueAmount > 0) {
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(7.0);
      doc.setTextColor(100, 116, 139);
      doc.text(normalizePl(`(${formatCurrencyPdf(dueAmount * exchangeRate, 'PLN')})`), marginX + (isEn ? 30 : 34) + 28, payY);
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(8.0);
      doc.setTextColor(15, 23, 42);
    }

    payY += 3.5;
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.0);
    doc.setTextColor(71, 85, 105);
    const slownieText = isEn 
      ? `In words: ${slownieEN(dueAmount, currency)}` 
      : `Słownie: ${slowniePL(dueAmount, currency)}`;
    doc.text(normalizePl(slownieText), marginX, payY);

    payY += 3.5;
    // Line 3: Bottom divider line
    doc.line(marginX, payY, rightMarginX, payY);

    // Remarks / XML notes (if present)
    let allRemarks = [...xmlRemarks];
    if (inv.notes && !allRemarks.includes(inv.notes)) allRemarks.push(inv.notes);
    if (inv.remarks && !allRemarks.includes(inv.remarks)) allRemarks.push(inv.remarks);

    if (allRemarks.length > 0) {
      payY += 4.5;
      checkPageBreak(25);
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text(normalizePl(isEn ? "Remarks / Notes:" : "Uwagi:"), marginX, payY);
      payY += 3.5;

      doc.setFont("Helvetica", "normal");
      doc.setFontSize(7.0);
      doc.setTextColor(71, 85, 105);
      allRemarks.forEach(rem => {
        const cleanRem = String(rem || '').replace(/^(?:uwaga|uwagi|remarks|notes)\s*:\s*/i, '').trim();
        if (!cleanRem) return;
        const splitRem = doc.splitTextToSize(normalizePl(cleanRem), contentWidth);
        doc.text(splitRem, marginX, payY);
        payY += splitRem.length * 3.0;
      });
    }

    // 6. KSEF QR CODE BLOCK (Bottom Left — only when real KSeF reference + verifiable hash exist)
    const cleanSellerNip = String(sellerNip || '').replace(/\D/g, '');
    const ksefId = formatKsefReferenceNumber(inv, settings);
    const ksefVerifyUrl = ksefId ? buildKsefQrUrl({
      sellerNip: cleanSellerNip,
      issueDate,
      hash: inv.invoiceHash || inv.hash,
      rawXml: inv.rawXml,
      invoice: inv,
      settings
    }) : '';

    if (ksefId && ksefVerifyUrl) {
      let ksefY = payY + 5.0;
      checkPageBreak(32);

      doc.setFont("Helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(30, 41, 59);
      doc.text(normalizePl(isEn ? "KSeF Reference" : "Numer KSeF"), marginX, ksefY);
      ksefY += 2.5;

      const qrSize = 20;
      drawQrCode(doc, ksefVerifyUrl, marginX, ksefY, qrSize);

      doc.setFont("Helvetica", "normal");
      doc.setFontSize(7.0);
      doc.setTextColor(30, 41, 59);
      const splitKsef = doc.splitTextToSize(ksefId, qrSize + 40);
      doc.text(splitKsef, marginX, ksefY + qrSize + 3.5);
    }

    // Footer for all pages (No PAID/UNPAID watermark)
    const totalPages = doc.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      drawPageFooter(p, totalPages);
    }

    return doc.output('datauristring').split(',')[1];
  } catch (err) {
    console.error('generateInvoicePdf error:', err);
    return '';
  }
};

const _pdfBlobCache = new Map();
let _pdfCacheSettings = null; // cache is valid only for one settings object (template, logo, company data)

/** Cached PDF Blob for an invoice/expense (used directly by the canvas viewer — no blob: URL needed). */
export const getInvoicePdfBlob = (invoice, settings, lang) => {
  const blob = getInvoicePdfBlobUrl(invoice, settings, lang, { returnBlob: true });
  return blob || null;
};

export const getInvoicePdfBlobUrl = (invoice, settings, lang, { returnBlob = false } = {}) => {
  try {
    if (settings !== _pdfCacheSettings) { _pdfBlobCache.clear(); _pdfCacheSettings = settings; }
    const cacheKey = JSON.stringify([
      invoice?.invoiceNumber || invoice?.id || invoice?.filename || '',
      invoice?.isPaid,
      invoice?.paidAmount,
      invoice?.ksefId,
      invoice?.notes,
      invoice?.items?.length,
      settings?.invoiceTemplate,
      settings?.companyEmail,
      settings?.phoneNumber,
      lang
    ]);
    let blob = _pdfBlobCache.get(cacheKey);
    if (!blob) {
      const b64 = generateInvoicePdf(invoice, settings, lang);
      if (!b64) return '';
      const binaryStr = atob(b64);
      const bytes = Uint8Array.from(binaryStr, c => c.charCodeAt(0));
      blob = new Blob([bytes], { type: 'application/pdf' });
      if (_pdfBlobCache.size > 40) {
        const oldestKey = _pdfBlobCache.keys().next().value;
        _pdfBlobCache.delete(oldestKey);
      }
      _pdfBlobCache.set(cacheKey, blob);
    }
    if (returnBlob) return blob;
    return URL.createObjectURL(blob);
  } catch (err) {
    console.error('getInvoicePdfBlobUrl error:', err);
    return '';
  }
};

export const openOfficialInvoicePdf = (invoice, settings, lang) => {
  try {
    const blobUrl = getInvoicePdfBlobUrl(invoice, settings, lang);
    if (!blobUrl) return;
    const invNum = invoice.invoiceNumber || invoice.invoice_num || invoice.number || 'Faktura';
    const safeInvTitle = String(invNum)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    
    // Open viewer window and write container document
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(`
        <!DOCTYPE html>
        <html lang="pl">
          <head>
            <meta charset="utf-8" />
            <title>${safeInvTitle} - PDF</title>
            <style>
              html, body {
                margin: 0;
                padding: 0;
                width: 100%;
                height: 100%;
                overflow: hidden;
                background-color: #333842;
              }
              iframe {
                width: 100%;
                height: 100%;
                border: none;
                display: block;
              }
            </style>
          </head>
          <body>
            <iframe src="${blobUrl}#toolbar=1&navpanes=0&view=Fit"></iframe>
          </body>
        </html>
      `);
      win.document.close();
    } else {
      // Direct anchor click fallback
      const a = document.createElement('a');
      a.href = blobUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        if (document.body.contains(a)) document.body.removeChild(a);
      }, 5000);
    }
  } catch (err) {
    console.error('openOfficialInvoicePdf error:', err);
  }
};

export const buildOverduePaymentDemandText = (inv, settings = {}, lang = 'pl', paymentDays = 7) => {
  const isEn = lang === 'en';
  const days = Math.max(1, Number(paymentDays) || 7);
  const today = new Date().toISOString().slice(0, 10);
  const company = settings?.companyName || (isEn ? '[Company Name]' : '[Nazwa Firmy]');
  const nip = settings?.nip || '[NIP]';
  const addr = [settings?.street, settings?.postalCode, settings?.city].filter(Boolean).join(', ') || (isEn ? '[Address]' : '[Adres]');
  const iban = settings?.bankAccount || (isEn ? '[Bank Account IBAN]' : '[Numer rachunku NRB]');
  const buyerName = inv?.buyer?.name || inv?.buyerName || (isEn ? '[Debtor Name]' : '[Nazwa Dłużnika]');
  const buyerNip = inv?.buyer?.nip || inv?.buyerNip || (isEn ? '[Debtor NIP]' : '[NIP Dłużnika]');
  const buyerAddr = [inv?.buyer?.street, inv?.buyer?.postalCode, inv?.buyer?.city].filter(Boolean).join(', ') || inv?.buyer?.address || (isEn ? '[Debtor Address]' : '[Adres Dłużnika]');
  const invNum = inv?.invoiceNumber || inv?.number || '[NR FAKTURY]';
  const issueDate = inv?.issueDate || inv?.saleDate || '[DATA]';
  const dueDate = inv?.dueDate || inv?.paymentDueDate || '[TERMIN]';
  const gross = Number(inv?.summaryPln?.gross ?? inv?.summary?.gross ?? inv?.grossAmount ?? inv?.grossTotal ?? 0) || 0;
  const currency = inv?.currency || 'PLN';
  const feeEur = gross >= 50000 ? 100 : (gross > 5000 ? 70 : 40);
  const ksefNo = formatKsefReferenceNumber(inv);

  if (isEn) {
    return `PRE-LITIGATION PAYMENT DEMAND

Date: ${today}
Creditor: ${company}, NIP: ${nip}, ${addr}
Debtor: ${buyerName}, NIP: ${buyerNip}, ${buyerAddr}

Pursuant to Art. 476 of the Polish Civil Code and the Act of 8 March 2013 on Counteracting Excessive Delays in Commercial Transactions, we formally demand immediate payment of the overdue receivable resulting from:

1. VAT / KSeF Invoice No.: ${invNum}, issue date: ${issueDate}, due date: ${dueDate}.
2. Principal gross amount due: ${gross.toFixed(2)} ${currency}.
3. Statutory interest for late payment in commercial transactions (Art. 7(1) of the Act): accrued from the day following the due date until the date of full payment.
4. Fixed lump-sum compensation for debt recovery costs (Art. 10(1) of the Act): ${feeEur} EUR.

Please transfer the full amount within ${days} days of receiving this demand to bank account:
${iban}
Transfer reference: ${ksefNo ? `${ksefNo} (KSeF number of the invoice)` : `Payment for invoice ${invNum}`}

Failure to pay within the specified deadline will result in referring the matter to court proceedings (EPU) and registration in debt registries (BIG / KRD), incurring additional court and enforcement costs.`;
  }

  return `PRZEDSĄDOWE WEZWANIE DO ZAPŁATY

Data: ${today}
Wierzyciel: ${company}, NIP: ${nip}, ${addr}
Dłużnik: ${buyerName}, NIP: ${buyerNip}, ${buyerAddr}

Na podstawie Art. 476 Kodeksu cywilnego oraz ustawy z dnia 8 marca 2013 r. o przeciwdziałaniu nadmiernym opóźnieniom w transakcjach handlowych wzywamy do niezwłocznej zapłaty wymagalnej należności wynikającej z:

1. Faktury VAT / KSeF nr: ${invNum}, data wystawienia: ${issueDate}, termin płatności: ${dueDate}.
2. Kwota główna brutto: ${gross.toFixed(2)} ${currency}.
3. Odsetki ustawowe za opóźnienie w transakcjach handlowych (Art. 7 ust. 1 ustawy): naliczane od dnia następującego po terminie płatności do dnia zapłaty.
4. Zryczałtowana rekompensata za koszty odzyskiwania należności (Art. 10 ust. 1 ustawy): ${feeEur} EUR.

Wpłaty prosimy dokonać w terminie ${days} dni od otrzymania niniejszego wezwania na rachunek:
${iban}
Tytuł przelewu: ${ksefNo ? `${ksefNo} (numer KSeF faktury)` : `Zapłata za fakturę ${invNum}`}

Brak wpłaty w wyznaczonym terminie spowoduje skierowanie sprawy na drogę postępowania sądowego (EPU) oraz wpis do rejestru dłużników (BIG / KRD), co narazi Państwa na dodatkowe koszty sądowe i egzekucyjne.`;
};

export const generateBusinessDocumentPdf = (title, body, settings = {}, filename = 'dokument.pdf') => {
  const templateType = settings?.invoiceTemplate || 'modern_blue';
  const accentMap = {
    modern_blue: [37, 99, 235],
    minimal_slate: [71, 85, 105],
    classic_tabular: [15, 23, 42],
    executive_dark: [15, 23, 42]
  };
  const accent = accentMap[templateType] || [37, 99, 235];
  const escHtml = (s) => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const accentHex = `rgb(${accent[0]}, ${accent[1]}, ${accent[2]})`;
  const issuerLine = [settings?.companyName, settings?.nip ? `NIP: ${settings.nip}` : '', settings?.city].filter(Boolean).join(' • ');
  const logoHtml = settings?.companyLogo && /^data:image\//i.test(settings.companyLogo)
    ? `<img src="${settings.companyLogo}" alt="Logo" style="max-height:52px;max-width:160px;object-fit:contain;" />`
    : '';

  if (typeof window !== 'undefined') {
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(`<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(title)}</title>
  <style>
    @page { size: A4; margin: 18mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 28px 36px; line-height: 1.55; }
    .top-bar { height: 5px; background: ${accentHex}; margin: -28px -36px 22px -36px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding-bottom: 14px; border-bottom: 1px solid #cbd5e1; margin-bottom: 18px; }
    .title { font-size: 18px; font-weight: 700; color: #0f172a; margin: 0 0 4px 0; }
    .issuer { font-size: 11px; color: #475569; }
    .body { font-size: 12.5px; white-space: pre-wrap; color: #1e293b; }
    .toolbar { margin-bottom: 16px; display: flex; gap: 8px; }
    .btn-print { background: ${accentHex}; color: #fff; border: none; padding: 8px 16px; border-radius: 999px; font-weight: 600; font-size: 12px; cursor: pointer; }
    @media print { .toolbar { display: none; } body { padding: 0; } .top-bar { margin: -18mm -18mm 14px -18mm; } }
  </style>
</head>
<body>
  <div class="top-bar"></div>
  <div class="toolbar">
    <button class="btn-print" onclick="window.print()">Drukuj / Zapisz jako PDF (Print / Save PDF)</button>
  </div>
  <div class="header">
    <div>
      <h1 class="title">${escHtml(title)}</h1>
      <div class="issuer">${escHtml(issuerLine)}</div>
    </div>
    ${logoHtml}
  </div>
  <div class="body">${escHtml(body)}</div>
</body>
</html>`);
      win.document.close();
      return;
    }
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFillColor(accent[0], accent[1], accent[2]);
  doc.rect(0, 0, 210, 2.5, 'F');
  const margin = 15;
  const maxWidth = 180;
  let y = 18;

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(normalizePl(title || 'Dokument'), maxWidth);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 6.5 + 2;

  if (issuerLine) {
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(normalizePl(issuerLine), margin, y);
    y += 5;
  }

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(margin, y, margin + maxWidth, y);
  y += 7;

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const lines = doc.splitTextToSize(normalizePl(body || ''), maxWidth);
  for (const line of lines) {
    if (y > 277) {
      doc.addPage();
      y = 18;
    }
    doc.text(line, margin, y);
    y += 5;
  }

  doc.save(normalizePl(filename).replace(/\s+/g, '_'));
};
