/**
 * Polish PKD 2007 Classification Dictionary and Registry Lookup Helper
 * 
 * Provides official Polish descriptions for Polish Classification of Activities (PKD 2007)
 * and tools to fetch/enrich registered business activity codes from CEIDG and GUS BIR1.
 */

import path from 'path';
import { fileURLToPath } from 'url';
import { getSystemSecret } from './utils/cryptoVault.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SYSTEM_SECRETS_PATH = path.join(__dirname, 'system_secrets.json');

export function getCeidgApiToken() {
  return getSystemSecret('CEIDG_API_TOKEN', SYSTEM_SECRETS_PATH);
}

export function hasCeidgApiToken() {
  return Boolean(getCeidgApiToken());
}

// Extensive dictionary of Polish PKD 2007 codes with official descriptions
const PKD_DICTIONARY = {
  // IT, Programming & Technology
  '62.01.Z': 'Działalność związana z oprogramowaniem (programowanie)',
  '62.02.Z': 'Działalność związana z doradztwem w zakresie informatyki',
  '62.03.Z': 'Działalność związana z zarządzaniem urządzeniami informatycznymi',
  '62.09.Z': 'Pozostała działalność usługowa w zakresie technologii informatycznych i komputerowych',
  '62.10.B': 'Pozostała działalność w zakresie programowania',
  '62.20.B': 'Pozostała działalność związana z doradztwem w zakresie informatyki oraz zarządzaniem urządzeniami informatycznymi',
  '63.11.Z': 'Przetwarzanie danych; zarządzanie stronami internetowymi (hosting) i podobna działalność',
  '63.12.Z': 'Działalność portali internetowych',
  '63.10.D': 'Pozostała działalność usługowa w zakresie infrastruktury obliczeniowej, przetwarzania danych, zarządzania stronami internetowymi (hosting) i działalności powiązane',
  '63.99.Z': 'Pozostała działalność usługowa w zakresie informacji, gdzie indziej niesklasyfikowana',

  // Film, Audio, Media & Publishing
  '59.11.Z': 'Działalność związana z produkcją filmów, nagrań wideo i programów telewizyjnych',
  '59.12.Z': 'Działalność postprodukcyjna związana z filmami, nagraniami wideo i programami telewizyjnymi',
  '59.13.Z': 'Działalność związana z dystrybucją filmów i nagrań wideo',
  '59.14.Z': 'Działalność związana z projekcją filmów',
  '59.20.Z': 'Działalność w zakresie nagrań dźwiękowych i muzycznych',
  '58.11.Z': 'Wydawanie książek',
  '58.12.Z': 'Wydawanie wykazów oraz list (np. adresowych, telefonicznych)',
  '58.13.Z': 'Wydawanie gazet',
  '58.14.Z': 'Wydawanie czasopism i pozostałych periodyków',
  '58.19.Z': 'Pozostała działalność wydawnicza, z wyłączeniem w zakresie oprogramowania',
  '58.21.Z': 'Działalność wydawnicza w zakresie gier komputerowych',
  '58.29.Z': 'Działalność wydawnicza w zakresie pozostałego oprogramowania',
  '60.10.Z': 'Nadawanie programów radiofonicznych',
  '60.20.Z': 'Nadawanie programów telewizyjnych ogólnodostępnych i abonamentowych',
  '60.39.Z': 'Pozostała działalność związana z dystrybucją treści',

  // Telecommunications & Internet
  '61.10.Z': 'Działalność w zakresie telekomunikacji przewodowej',
  '61.20.Z': 'Działalność w zakresie telekomunikacji bezprzewodowej, z wyłączeniem telekomunikacji satelitarnej',
  '61.30.Z': 'Działalność w zakresie telekomunikacji satelitarnej',
  '61.90.A': 'Działalność w obszarze komunikacji internetowej',
  '61.90.B': 'Działalność w zakresie pozostałej telekomunikacji, gdzie indziej niesklasyfikowana',
  '61.90.Z': 'Działalność w zakresie pozostałej telekomunikacji',

  // Transport & Logistics
  '49.31.Z': 'Transport drogowy pasażerski rozkładowy',
  '49.32.Z': 'Transport drogowy pasażerski inny niż rozkładowy (taksówki / przewóz osób)',
  '49.33.Z': 'Transport pasażerski na żądanie pojazdem z kierowcą',
  '49.39.Z': 'Pozostały transport lądowy pasażerski, gdzie indziej niesklasyfikowany',
  '49.41.Z': 'Transport drogowy towarów',
  '49.42.Z': 'Działalność usługowa związana z przeprowadzkami',
  '52.10.A': 'Magazynowanie i przechowywanie towarów',
  '52.21.Z': 'Działalność usługowa wspomagająca transport lądowy',
  '52.29.C': 'Działalność pozostałych agencji transportowych',
  '52.31.Z': 'Pośrednictwo w transporcie towarów',
  '52.32.Z': 'Pośrednictwo w transporcie pasażerskim',
  '53.20.Z': 'Pozostała działalność pocztowa i kurierska',

  // Marketing, Advertising & PR
  '73.11.Z': 'Działalność agencji reklamowych',
  '73.12.Z': 'Reklama poprzez środki masowego przekazu',
  '73.12.A': 'Pośrednictwo w sprzedaży czasu i miejsca na cele reklamowe w radio i telewizji',
  '73.12.B': 'Pośrednictwo w sprzedaży miejsca na cele reklamowe w mediach drukowanych',
  '73.12.C': 'Pośrednictwo w sprzedaży miejsca na cele reklamowe w mediach elektronicznych (Internet)',
  '73.20.Z': 'Badanie rynku i opinii publicznej',
  '73.30.A': 'Działalność lobbingowa',

  // Design, Photography & Creative
  '74.10.Z': 'Działalność w zakresie specjalistycznego projektowania (wzornictwo, dekoracja)',
  '74.12.Z': 'Działalność w zakresie projektowania graficznego i komunikacji wizualnej',
  '74.20.Z': 'Działalność fotograficzna',
  '74.30.Z': 'Działalność związana z tłumaczeniami',
  '74.90.Z': 'Pozostała działalność profesjonalna, naukowa i techniczna, gdzie indziej niesklasyfikowana',
  '74.99.Z': 'Wszelka pozostała działalność profesjonalna, naukowa i techniczna, gdzie indziej niesklasyfikowana',
  '90.01.Z': 'Działalność związana z wystawianiem przedstawień artystycznych',
  '90.02.Z': 'Działalność wspomagająca wystawianie przedstawień artystycznych',
  '90.03.Z': 'Artystyczna i literacka działalność twórcza',
  '90.12.Z': 'Działalność twórcza w zakresie sztuk wizualnych',
  '90.13.Z': 'Pozostała działalność twórcza',
  '90.20.C': 'Pozostała działalność związana z wystawianiem przedstawień artystycznych',

  // Consulting, Management & Legal
  '70.21.Z': 'Stosunki międzyludzkie (public relations) i komunikacja',
  '70.22.Z': 'Pozostałe doradztwo w zakresie prowadzenia działalności gospodarczej i zarządzania',
  '69.10.Z': 'Działalność prawnicza',
  '69.20.Z': 'Działalność rachunkowo-księgowa; doradztwo podatkowe',
  '71.11.Z': 'Działalność w zakresie architektury',
  '71.12.Z': 'Działalność w zakresie inżynierii i związane z nią doradztwo techniczne',
  '71.20.B': 'Pozostałe badania i analizy techniczne',

  // Business Support & Rental
  '77.11.Z': 'Wynajem i dzierżawa samochodów osobowych i furgonetek',
  '77.33.Z': 'Wynajem i dzierżawa maszyn i urządzeń biurowych, włączając komputery',
  '77.40.A': 'Działalność związana z dzierżawą i rejestracją nazw domen internetowych',
  '77.40.B': 'Pozostała dzierżawa własności intelektualnej i podobnych produktów, z wyłączeniem prac chronionych prawem autorskim',
  '77.40.Z': 'Dzierżawa własności intelektualnej i podobnych produktów, z wyłączeniem prac chronionych prawem autorskim',
  '82.11.Z': 'Działalność usługowa związana z administracyjną obsługą biura',
  '82.19.Z': 'Wykonywanie fotokopii, przygotowywanie dokumentów i pozostała specjalistyczna działalność wspomagająca prowadzenie biura',
  '82.30.Z': 'Działalność związana z organizacją targów, wystaw i kongresów',
  '82.40.Z': 'Pośrednictwo w zakresie działalności wspomagającej prowadzenie działalności gospodarczej, gdzie indziej niesklasyfikowane',
  '82.99.Z': 'Pozostała działalność wspomagająca prowadzenie działalności gospodarczej, gdzie indziej niesklasyfikowana',

  // Education & Training
  '85.59.B': 'Pozostałe pozaszkolne formy edukacji, gdzie indziej niesklasyfikowane',
  '85.60.Z': 'Działalność wspomagająca edukację',

  // Trade & Retail
  '47.91.Z': 'Sprzedaż detaliczna prowadzona przez domy sprzedaży wysyłkowej lub Internet',
  '47.99.Z': 'Pozostała sprzedaż detaliczna prowadzona poza siecią sklepową, straganami i targowiskami',
  '46.19.Z': 'Działalność agentów zajmujących się sprzedażą towarów różnego rodzaju'
};

/**
 * Returns clean 10-digit NIP
 */
function cleanNipDigits(nip) {
  return String(nip || '').replace(/[^0-9]/g, '');
}

/**
 * Enriches an array of PKD string codes into standard UI objects:
 * [{ code: '59.11.Z', description: '...', isMain: true/false }]
 */
function enrichPkdCodes(codes, mainCode = null) {
  if (!Array.isArray(codes)) return [];
  
  const uniqueCodes = [...new Set(codes.map(c => String(c).trim().toUpperCase()).filter(Boolean))];
  if (uniqueCodes.length === 0) return [];

  const main = (mainCode || uniqueCodes[0]).trim().toUpperCase();

  return uniqueCodes.map((code, idx) => {
    const isMain = code === main || (idx === 0 && !uniqueCodes.includes(main));
    const description = PKD_DICTIONARY[code] || `Działalność gospodarcza PKD ${code}`;
    return {
      code,
      description,
      isMain
    };
  });
}

/**
 * Decodes HTML entities from registry titles/headers (e.g., &quot;ABC&quot; -> "ABC")
 */
function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&quot;/gi, '"')
    .replace(/&#34;/g, '"')
    .replace(/&bdquo;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .trim();
}

/**
 * Extracts trade/short name from a Polish CEIDG Firma przedsiębiorcy string
 * 1) If quoted trade name exists: 'JAN KOWALSKI "ABC"' -> 'ABC'
 * 2) If firstName + lastName are known: strips owner's full name from Firma przedsiębiorcy
 *    e.g. 'ABC STUDIO JAN KOWALSKI' (firstName='JAN', lastName='KOWALSKI') -> 'ABC STUDIO'
 */
function extractShortNameFromFirma(companyName, firstName = '', lastName = '') {
  const s = decodeHtmlEntities(companyName).trim();
  if (!s) return '';
  const m = s.match(/[„"«]([^”"»]+)[”"»]/);
  if (m && m[1]) return m[1].trim();

  if (firstName && lastName) {
    const escapedFirst = firstName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedLast = lastName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const fullNameRegex = new RegExp(`\\b${escapedFirst}\\s+${escapedLast}\\b`, 'i');
    const remainder = s.replace(fullNameRegex, '').replace(/^[\s\-–—,"„”]+|[\s\-–—,"„”]+$/g, '').trim();
    if (remainder) return remainder;
  }
  return '';
}

function cleanCeidgFieldValue(val) {
  const s = decodeHtmlEntities(String(val || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  return (s === '-' || s === 'brak wpisów') ? '' : s;
}

function getCeidgSpanById(html, id) {
  const re = new RegExp(`<span[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/span>`, 'i');
  const m = html.match(re);
  return m ? cleanCeidgFieldValue(m[1]) : '';
}

function normalizeCeidgYmd(val) {
  const raw = cleanCeidgFieldValue(val);
  if (!raw) return '';
  return parsePolishDate(raw) || (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '');
}

function buildSuspensionPeriods({ suspensionDate = '', resumptionDate = '', history = [] } = {}) {
  const periods = [];
  const seen = new Set();
  const addPeriod = (startRaw, endRaw) => {
    const start = normalizeCeidgYmd(startRaw);
    const end = normalizeCeidgYmd(endRaw);
    if (!start) return;
    const key = `${start}|${end}`;
    if (!seen.has(key)) {
      seen.add(key);
      periods.push({ start, end });
    }
  };
  if (Array.isArray(history)) {
    for (const item of history) {
      if (!item || typeof item !== 'object') continue;
      addPeriod(
        item.start || item.dataZawieszenia || item.od || item.from,
        item.end || item.dataWznowienia || item.do || item.to
      );
    }
  }
  if (suspensionDate) {
    addPeriod(suspensionDate, resumptionDate);
  }
  return periods.sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Parses a standard CEIDG address string such as:
 * "woj. MAZOWIECKIE, pow. Warszawa, gm. Warszawa, miejsc. Warszawa, ul. Przykładowa, nr 10, lok. 2, 00-001"
 */
function parseCeidgAddressString(rawAddr) {
  const s = cleanCeidgFieldValue(rawAddr);
  if (!s) return {};
  const wojMatch = s.match(/woj\.\s*([^,]+)/i);
  const powMatch = s.match(/pow\.\s*([^,]+)/i);
  const gmMatch = s.match(/gm\.\s*([^,]+)/i);
  const miejscMatch = s.match(/miejsc\.\s*([^,]+)/i);
  const ulMatch = s.match(/ul\.\s*([^,]+)/i);
  const nrMatch = s.match(/nr\s*([^,]+)/i);
  const lokMatch = s.match(/lok\.\s*([^,]+)/i);
  const zipMatch = s.match(/\b(\d{2}-\d{3})\b/);

  const formatTitleCase = (str) => {
    const clean = String(str || '').trim();
    if (!clean) return '';
    return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
  };

  const streetName = ulMatch ? ulMatch[1].trim() : '';
  const houseNo = nrMatch ? nrMatch[1].trim() : '';
  const aptNo = lokMatch ? lokMatch[1].trim() : '';
  const numPart = houseNo ? (aptNo ? `${houseNo}/${aptNo}` : houseNo) : '';
  const street = [streetName, numPart].filter(Boolean).join(' ').trim();

  return {
    voivodeship: wojMatch ? formatTitleCase(wojMatch[1]) : '',
    county: powMatch ? powMatch[1].trim() : '',
    commune: gmMatch ? gmMatch[1].trim() : '',
    city: miejscMatch ? miejscMatch[1].trim() : '',
    street,
    postalCode: zipMatch ? zipMatch[1] : ''
  };
}

/**
 * Parses the official government CEIDG entry HTML from:
 * https://aplikacja.ceidg.gov.pl/ceidg/ceidg.public.ui/SearchDetails.aspx?Id=<UUID>
 */
function parseOfficialCeidgDetailsHtml(html) {
  const firstName = getCeidgSpanById(html, 'MainContentForm_lblFirstName');
  const lastName = getCeidgSpanById(html, 'MainContentForm_lblLastName');
  const nip = cleanNipDigits(getCeidgSpanById(html, 'MainContentForm_lblNip'));
  const regon = getCeidgSpanById(html, 'MainContentForm_lblRegon');
  const companyName = getCeidgSpanById(html, 'MainContentForm_lblName');
  const shortName = extractShortNameFromFirma(companyName, firstName, lastName);
  const email = getCeidgSpanById(html, 'MainContentForm_lblEmail');
  const website = getCeidgSpanById(html, 'MainContentForm_lblWebstite');
  const phone = getCeidgSpanById(html, 'MainContentForm_lblPhone');
  const placeOfBusinessRaw = getCeidgSpanById(html, 'MainContentForm_lblPlaceOfBusinessAddress');
  const correspondenceRaw = getCeidgSpanById(html, 'MainContentForm_lblCorrespondenceAddress');
  const parsedAddr = parseCeidgAddressString(placeOfBusinessRaw || correspondenceRaw);
  const eDeliveryAddress = getCeidgSpanById(html, 'MainContentForm_lblADE');
  const citizenship = getCeidgSpanById(html, 'MainContentForm_lblCitizenship');
  const openingDate = getCeidgSpanById(html, 'MainContentForm_lblDateOfCommencementOfBusiness');
  const ceidgStatus = getCeidgSpanById(html, 'MainContentForm_lblStatus');
  const suspensionDate = normalizeCeidgYmd(
    getCeidgSpanById(html, 'MainContentForm_lblDateOfSuspension') ||
    getCeidgSpanById(html, 'MainContentForm_lblSuspensionDate') ||
    (html.match(/(?:Data zawieszenia[^<]*<\/[^>]+>\s*(?:<[^>]+>\s*)*)(\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})/i)?.[1] || '')
  );
  const resumptionDate = normalizeCeidgYmd(
    getCeidgSpanById(html, 'MainContentForm_lblDateOfResumption') ||
    getCeidgSpanById(html, 'MainContentForm_lblResumptionDate') ||
    (html.match(/(?:Data wznowienia[^<]*<\/[^>]+>\s*(?:<[^>]+>\s*)*)(\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})/i)?.[1] || '')
  );
  const suspensionPeriods = buildSuspensionPeriods({ suspensionDate, resumptionDate });

  // Parse PKD JSON list from #MainContentForm_lblPkdJsonList
  const pkdCodes = [];
  const pkdJsonRaw = getCeidgSpanById(html, 'MainContentForm_lblPkdJsonList');
  if (pkdJsonRaw) {
    try {
      const arr = JSON.parse(pkdJsonRaw);
      if (Array.isArray(arr)) {
        const seen = new Set();
        for (const item of arr) {
          const m = String(item || '').trim().match(/^(\d{2}\.\d{2}\.[A-Z])\s+(.+)$/i);
          if (m) {
            const code = m[1].toUpperCase();
            const description = m[2].trim();
            if (!seen.has(code)) {
              seen.add(code);
              pkdCodes.push({
                code,
                description,
                isMain: pkdCodes.length === 0
              });
            }
          }
        }
      }
    } catch (_) {}
  }

  // Parse Pełnomocnik / Representative (#MainContentForm_lvAgents_*)
  const getAgentFieldByLabel = (labelPattern) => {
    const m = html.match(new RegExp(`${labelPattern}[\\s\\S]{0,250}?<span[^>]*id="MainContentForm_lvAgents_[^"]*"[^>]*>([\\s\\S]*?)<\\/span>`, 'i'));
    return m ? cleanCeidgFieldValue(m[1]) : '';
  };
  const stripDash = (v) => {
    const s = String(v || '').trim();
    return s === '-' || s === '—' ? '' : s;
  };
  const accountantGrantedAt = stripDash(getCeidgSpanById(html, 'MainContentForm_lvAgents_Label3_0') || getAgentFieldByLabel('Data publikacji pe[łl]nomocnictwa'));
  const accountantName = stripDash(getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentName_0') || getAgentFieldByLabel('Pe[łl]nomocnik przedsi[ęe]biorcy'));
  const accountantNip = cleanNipDigits(getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentNip_0') || getAgentFieldByLabel('Numer NIP'));
  const accountantCitizenship = stripDash(getCeidgSpanById(html, 'MainContentForm_lvAgents_Tr3_1_0') || getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentCitizenship_0') || getAgentFieldByLabel('Pe[łl]nomocnik posiada obywatelstwa pa[ńn]stw'));
  const accountantAddress = stripDash(getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentCorrespondenceAddress_0') || getAgentFieldByLabel('Adres do dor[ęe]cze[ńn]'));
  const accountantEmail = stripDash(getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentEmail_0') || getAgentFieldByLabel('Adres poczty elektronicznej'));
  const accountantWebsite = stripDash(getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentWebSiteUrl_0') || getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentWebsite_0') || getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentWebstite_0') || getAgentFieldByLabel('Adres strony internetowej'));
  const accountantPhone = stripDash(getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentPhone_0') || getAgentFieldByLabel('Numer telefonu'));
  const accountantGeneralScope = stripDash(getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentDescription_0') || getCeidgSpanById(html, 'MainContentForm_lvAgents_lblAgentScope_0') || getAgentFieldByLabel('Zakres pe[łl]nomocnictwa'));

  const accountantScope = [];
  const scopeMatches = [...html.matchAll(/<li[^>]*id="MainContentForm_lvAgents_Li\d+_0"[^>]*>([\s\S]*?)<\/li>/gi)];
  for (const sm of scopeMatches) {
    const text = cleanCeidgFieldValue(sm[1]);
    if (text) accountantScope.push(text);
  }

  return {
    firstName,
    lastName,
    nip,
    regon,
    companyName,
    shortName,
    email,
    website,
    phone,
    ...parsedAddr,
    eDeliveryAddress,
    citizenship,
    openingDate,
    ceidgStatus,
    suspensionDate,
    resumptionDate,
    suspensionPeriods,
    pkdCodes,
    mainPkd: pkdCodes[0]?.code || '',
    accountantName,
    accountantNip,
    accountantCitizenship,
    accountantGrantedAt,
    accountantAddress,
    accountantEmail,
    accountantWebsite,
    accountantPhone,
    accountantGeneralScope,
    accountantScope
  };
}

const POLISH_MONTHS = {
  stycznia: '01',
  lutego: '02',
  marca: '03',
  kwietnia: '04',
  maja: '05',
  czerwca: '06',
  lipca: '07',
  sierpnia: '08',
  wrzesnia: '09',
  'września': '09',
  pazdziernika: '10',
  'października': '10',
  listopada: '11',
  grudnia: '12'
};

function parsePolishDate(raw) {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(s)) {
    const [dd, mm, yyyy] = s.split('.');
    return `${yyyy}-${mm}-${dd}`;
  }
  const verbal = s.match(/(\d{1,2})\s+([a-ząćęłńóśźż]+)\s+(\d{4})/i);
  if (verbal) {
    const dd = String(verbal[1]).padStart(2, '0');
    const mm = POLISH_MONTHS[verbal[2].toLowerCase()];
    const yyyy = verbal[3];
    if (mm) return `${yyyy}-${mm}-${dd}`;
  }
  return '';
}

/**
 * Lookup registered PKD codes and official CEIDG Firma przedsiębiorcy metadata for a given NIP.
 * Checks:
 * 1. Official CEIDG API v2 if token is provided
 * 2. (no third-party mirrors — only official CEIDG v3 / aplikacja.ceidg.gov.pl)
 * 3. Saved settings for the NIP in the backend (merged with live CEIDG data)
 * 4. Saved single pkd code in settings or fallback dictionary enrichment
 */
async function lookupPkdByNip(nip, options = {}) {
  const cleanNip = cleanNipDigits(nip);
  if (cleanNip.length !== 10) {
    return { error: 'NIP must be 10 digits', pkdCodes: [], mainPkd: '' };
  }

  let savedSinglePkd = '';
  let savedCompanyName = options.companyName || '';
  let savedProfile = null;

  // 1. Fallback profile: ONLY the requesting user's own settings, passed in by the caller.
  // Never scan other tenants' settings files (cross-tenant data leak).
  const ownSettings = options.ownSettings;
  if (ownSettings && typeof ownSettings === 'object' && cleanNipDigits(ownSettings.nip) === cleanNip) {
    if (ownSettings.companyName && !savedCompanyName) savedCompanyName = ownSettings.companyName;
    if (ownSettings.pkd && !savedSinglePkd) savedSinglePkd = ownSettings.pkd;
    savedProfile = ownSettings;
  }

  // 2. If CEIDG API token is provided in options or encrypted system_secrets.json vault (Official Hurtownia Danych CEIDG v3 + Official CEIDG SearchDetails)
  const ceidgToken = options.ceidgToken || getCeidgApiToken();
  if (ceidgToken) {
    try {
      const ceidgHeaders = {
        'Authorization': `Bearer ${ceidgToken}`,
        'Accept': 'application/json'
      };
      const ceidgUrl = `https://dane.biznes.gov.pl/api/ceidg/v3/firmy?nip=${cleanNip}`;
      const res = await fetch(ceidgUrl, { headers: ceidgHeaders, signal: AbortSignal.timeout(10000) });
      // 204 No Content = NIP not in CEIDG (not an error); 401/429 are logged by the catch below
      if (res.status === 204) {
        console.warn('[CEIDG v3] NIP not found in CEIDG');
      } else if (!res.ok) {
        throw new Error(`CEIDG v3 HTTP ${res.status}`);
      }
      if (res.ok && res.status !== 204) {
        const data = await res.json();
        // A person may have several historic entries: prefer an active/suspended one, newest start date
        const rank = (f) => (/AKTYWN|ZAWIESZ/i.test(String(f?.status || '')) ? 1 : 0);
        const entries = Array.isArray(data?.firmy) ? [...data.firmy] : (data?.firma ? [data.firma] : []);
        entries.sort((x, y) => (rank(y) - rank(x)) || String(y?.dataRozpoczecia || '').localeCompare(String(x?.dataRozpoczecia || '')));
        let firma = entries[0];
        let parsedOfficial = null;

        if (firma?.id) {
          const [detailOutcome, publicPageOutcome] = await Promise.allSettled([
            fetch(`https://dane.biznes.gov.pl/api/ceidg/v3/firma/${encodeURIComponent(firma.id)}`, {
              headers: ceidgHeaders,
              signal: AbortSignal.timeout(10000)
            }),
            fetch(`https://aplikacja.ceidg.gov.pl/ceidg/ceidg.public.ui/SearchDetails.aspx?Id=${encodeURIComponent(firma.id)}`, {
              headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' },
              redirect: 'follow',
              signal: AbortSignal.timeout(10000)
            })
          ]);

          if (detailOutcome.status === 'fulfilled' && detailOutcome.value.ok) {
            try {
              const detailData = await detailOutcome.value.json();
              const detailObj = Array.isArray(detailData?.firma) ? detailData.firma[0] : detailData?.firma;
              if (detailObj) firma = { ...firma, ...detailObj };
            } catch {}
          }

          if (publicPageOutcome.status === 'fulfilled' && publicPageOutcome.value.ok) {
            try {
              const officialHtml = await publicPageOutcome.value.text();
              parsedOfficial = parseOfficialCeidgDetailsHtml(officialHtml);
            } catch {}
          }
        }

        if (firma) {
          const officialFirmaName = decodeHtmlEntities(firma.nazwa || parsedOfficial?.companyName || '').toUpperCase();
          const shortName = extractShortNameFromFirma(officialFirmaName, firma.wlasciciel?.imie, firma.wlasciciel?.nazwisko) || parsedOfficial?.shortName || '';
          const normalizePkdCode = (raw) => {
            const s = String(raw || '').trim().toUpperCase();
            if (/^\d{2}\.\d{2}\.[A-Z]$/.test(s)) return s;
            const m = s.match(/^(\d{2})(\d{2})([A-Z])$/);
            return m ? `${m[1]}.${m[2]}.${m[3]}` : s;
          };
          const main = normalizePkdCode(
            firma.pkdGlowny?.kod || firma.pkdGlowny ||
            (Array.isArray(firma.pkd) && (firma.pkd.find(p => p?.przewazajace || p?.glowny)?.kod || (typeof firma.pkd[0] === 'string' ? firma.pkd[0] : firma.pkd[0]?.kod))) ||
            parsedOfficial?.mainPkd || ''
          );

          const seenPkd = new Set();
          const codes = [];
          const pushPkd = (rawCode, rawDesc, isMainFlag = false) => {
            const code = normalizePkdCode(rawCode);
            if (!code || seenPkd.has(code)) return;
            seenPkd.add(code);
            codes.push({
              code,
              description: (rawDesc && String(rawDesc).trim()) || PKD_DICTIONARY[code] || `Działalność gospodarcza PKD ${code}`,
              isMain: Boolean(isMainFlag || code === main)
            });
          };
          if (main) {
            pushPkd(main, firma.pkdGlowny?.nazwa || firma.pkdGlowny?.opis || '', true);
          }
          if (Array.isArray(firma.pkd)) {
            for (const p of firma.pkd) {
              const rawCode = typeof p === 'string' ? p : p?.kod;
              const rawDesc = typeof p === 'object' ? (p?.nazwa || p?.opis || '') : '';
              pushPkd(rawCode, rawDesc, Boolean(p?.przewazajace || p?.glowny));
            }
          }
          if (codes.length === 0 && Array.isArray(parsedOfficial?.pkdCodes)) {
            for (const p of parsedOfficial.pkdCodes) pushPkd(p.code, p.description, p.isMain);
          }

          const formatCeidgAddr = (a) => {
            if (!a) return '';
            if (typeof a === 'string') return a.trim();
            const streetPart = [a.ulica, [a.budynek, a.lokal].filter(Boolean).join('/')].filter(Boolean).join(' ');
            const cityPart = [a.kod, a.miasto || a.miejscowosc].filter(Boolean).join(' ');
            return [streetPart, cityPart, a.kraj && a.kraj !== 'PL' ? a.kraj : ''].filter(Boolean).join(', ');
          };

          const rawProxies = Array.isArray(firma.pelnomocnicy) ? firma.pelnomocnicy : [];
          const ceidgProxies = rawProxies.map((p) => ({
            name: (p?.nazwa || [p?.imie, p?.nazwisko].filter(Boolean).join(' ') || '').trim(),
            nip: cleanNipDigits(p?.nip || ''),
            citizenship: (Array.isArray(p?.obywatelstwa) ? p.obywatelstwa.map(o => o?.kraj || o?.symbol || o).join(', ') : (p?.obywatelstwo || '')).trim(),
            email: (p?.email || '').trim(),
            website: (p?.adresStronyInternetowej || p?.stronaInternetowa || p?.www || '').trim(),
            phone: (p?.telefon || '').trim(),
            address: formatCeidgAddr(p?.adresDoDoreczen || p?.adres),
            grantedAt: normalizeCeidgYmd(p?.dataPublikacji || p?.dataUstanowienia || ''),
            generalScope: (typeof p?.zakresPelnomocnictwa === 'string' ? p.zakresPelnomocnictwa : '').trim(),
            scope: Array.isArray(p?.zakres) ? p.zakres : (Array.isArray(p?.zakresPelnomocnictwa) ? p.zakresPelnomocnictwa : [])
          })).filter(p => p.name);
          const pelnomocnik = ceidgProxies[0] || null;

          const ownerCitizenships = Array.isArray(firma.obywatelstwa)
            ? firma.obywatelstwa.map(o => o?.kraj || o?.symbol || o).filter(Boolean).join(', ')
            : (Array.isArray(firma.wlasciciel?.obywatelstwa)
                ? firma.wlasciciel.obywatelstwa.map(o => o?.kraj || o?.symbol || o).filter(Boolean).join(', ')
                : (parsedOfficial?.citizenship || ''));

          const addrObj = firma.adresDzialalnosci || firma.adresKorespondencyjny || {};
          const street = [
            String(addrObj.ulica || '').replace(/^(ul\.|al\.|pl\.|os\.)\s*/i, '').trim(),
            [addrObj.budynek, addrObj.lokal].filter(Boolean).join('/')
          ].filter(Boolean).join(' ') || parsedOfficial?.street || '';
          const postalCode = addrObj.kod || parsedOfficial?.postalCode || '';
          const city = addrObj.miasto || addrObj.miejscowosc || parsedOfficial?.city || '';

          const suspensionDate = normalizeCeidgYmd(firma.dataZawieszenia || parsedOfficial?.suspensionDate || '');
          const resumptionDate = normalizeCeidgYmd(firma.dataWznowienia || parsedOfficial?.resumptionDate || '');
          const suspensionPeriods = buildSuspensionPeriods({
            suspensionDate,
            resumptionDate,
            history: Array.isArray(firma.zawieszenia) ? firma.zawieszenia : []
          });
          const ownerEmail = cleanCeidgFieldValue(firma.email || firma.adresEmail || parsedOfficial?.email || '');
          const ownerWebsite = cleanCeidgFieldValue(firma.www || firma.adresStronyInternetowej || firma.stronaInternetowa || parsedOfficial?.website || '');
          const ownerPhone = cleanCeidgFieldValue(firma.telefon || firma.numerTelefonu || parsedOfficial?.phone || '');
          const liveAccountantName = pelnomocnik?.name || parsedOfficial?.accountantName || '';
          const hasLiveProxy = Boolean(liveAccountantName);
          const ceidgProxiesAuthoritative = Array.isArray(firma.pelnomocnicy) || parsedOfficial !== null;

          return {
            source: 'CEIDG API v3',
            openingDateSource: 'ceidg',
            ceidgProxiesAuthoritative,
            nip: cleanNip,
            ceidgId: firma.id || '',
            firstName: cleanCeidgFieldValue(firma.wlasciciel?.imie || parsedOfficial?.firstName || ''),
            lastName: cleanCeidgFieldValue(firma.wlasciciel?.nazwisko || parsedOfficial?.lastName || ''),
            openingDate: normalizeCeidgYmd(firma.dataRozpoczecia || parsedOfficial?.openingDate || ''),
            regon: firma.wlasciciel?.regon || firma.regon || parsedOfficial?.regon || '',
            companyName: officialFirmaName,
            shortName,
            street,
            postalCode,
            city,
            email: ownerEmail,
            website: ownerWebsite,
            phone: ownerPhone,
            citizenship: ownerCitizenships,
            voivodeship: addrObj.wojewodztwo || parsedOfficial?.voivodeship || '',
            county: addrObj.powiat || parsedOfficial?.county || '',
            commune: addrObj.gmina || parsedOfficial?.commune || '',
            eDeliveryAddress: firma.adresDoreczenElektronicznych || firma.adresDoDoreczenElektronicznych || parsedOfficial?.eDeliveryAddress || '',
            ceidgStatus: firma.status || parsedOfficial?.ceidgStatus || '',
            suspensionDate,
            resumptionDate,
            suspensionPeriods,
            ceidgProxies,
            // Never mix stale savedProfile proxy fields into live CEIDG proxy data
            accountantName: hasLiveProxy ? liveAccountantName : '',
            accountantNip: hasLiveProxy ? (pelnomocnik?.nip || parsedOfficial?.accountantNip || '') : '',
            accountantCitizenship: hasLiveProxy ? (pelnomocnik?.citizenship || parsedOfficial?.accountantCitizenship || '') : '',
            accountantEmail: hasLiveProxy ? (pelnomocnik?.email || parsedOfficial?.accountantEmail || '') : '',
            accountantWebsite: hasLiveProxy ? (pelnomocnik?.website || parsedOfficial?.accountantWebsite || '') : '',
            accountantPhone: hasLiveProxy ? (pelnomocnik?.phone || parsedOfficial?.accountantPhone || '') : '',
            accountantAddress: hasLiveProxy ? (pelnomocnik?.address || parsedOfficial?.accountantAddress || '') : '',
            accountantGrantedAt: hasLiveProxy ? (pelnomocnik?.grantedAt || parsedOfficial?.accountantGrantedAt || '') : '',
            accountantGeneralScope: hasLiveProxy ? (pelnomocnik?.generalScope || parsedOfficial?.accountantGeneralScope || '') : '',
            accountantScope: hasLiveProxy ? ((pelnomocnik?.scope?.length ? pelnomocnik.scope : parsedOfficial?.accountantScope) || []) : [],
            mainPkd: main,
            pkdCodes: codes
          };
        }
      }
    } catch (e) {
      console.warn('[CEIDG API v3 Lookup failed]:', e.message);
    }
  }

  // 3. (removed) finux.pl third-party mirror scrape: user NIPs must not be sent to non-government sites.

  // 4. Fallback to saved profile in backend directory if offline or mirror unreachable
  if (savedProfile && Array.isArray(savedProfile.pkdCodes) && savedProfile.pkdCodes.length > 0) {
    return {
      source: 'Saved profile (not registry-verified)',
      nip: cleanNip,
      openingDate: savedProfile.openingDate || '',
      regon: savedProfile.regon || '',
      companyName: savedProfile.companyName || '',
      shortName: savedProfile.shortName || extractShortNameFromFirma(savedProfile.companyName),
      eDeliveryAddress: savedProfile.eDeliveryAddress || '',
      voivodeship: savedProfile.voivodeship || '',
      county: savedProfile.county || '',
      commune: savedProfile.commune || '',
      citizenship: savedProfile.citizenship || '',
      ceidgStatus: savedProfile.ceidgStatus || '',
      accountantName: savedProfile.accountantName || '',
      accountantEmail: savedProfile.accountantEmail || '',
      accountantPhone: savedProfile.accountantPhone || '',
      accountantAddress: savedProfile.accountantAddress || '',
      accountantGrantedAt: savedProfile.accountantGrantedAt || '',
      accountantScope: savedProfile.accountantScope || [],
      street: savedProfile.street || '',
      postalCode: savedProfile.postalCode || '',
      city: savedProfile.city || '',
      mainPkd: savedProfile.mainPkd || savedProfile.pkd || savedProfile.pkdCodes[0].code,
      pkdCodes: savedProfile.pkdCodes
    };
  }

  // 4. If user already has a single PKD code in settings (e.g. from GUS BIR1), enrich and return it
  if (savedSinglePkd) {
    const rawCodes = String(savedSinglePkd).split(/[,;\s]+/).filter(Boolean);
    const enriched = enrichPkdCodes(rawCodes, rawCodes[0]);
    if (enriched.length > 0) {
      return {
        source: 'GUS / CEIDG Registry',
        nip: cleanNip,
        mainPkd: enriched[0].code,
        pkdCodes: enriched
      };
    }
  }

  return {
    source: 'GUS / CEIDG Registry Query',
    nip: cleanNip,
    mainPkd: '',
    pkdCodes: []
  };
}

export {
  PKD_DICTIONARY,
  enrichPkdCodes,
  lookupPkdByNip
};

