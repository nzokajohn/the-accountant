// Polite throttled client for Polish Ministry of Finance EUREKA API (eureka.mf.gov.pl)
// Based on matematicsolutions/mcp-eureka (MIT) public JSON API specification.

const EUREKA_BASE = 'https://eureka.mf.gov.pl/api/public/v1';
const PORTAL_BASE = 'https://eureka.mf.gov.pl';
const USER_AGENT = 'Mozilla/5.0 (compatible; TheAccountantPL/1.0; +https://eureka.mf.gov.pl)';
const HTTP_TIMEOUT_MS = 25000;
const MIN_INTERVAL_MS = 500; // <= 2 req/s polite throttle
const SEARCH_COLUMNS = [
  'ID_INFORMACJI',
  'KATEGORIA_INFORMACJI',
  'SYG',
  'DT_WYD',
  'TEZA',
  'STATUS_INFORMACJI'
];

let lastRequestAt = 0;
let cachedCategories = null;
let cachedCategoriesAt = 0;

async function throttled(fn) {
  const wait = Math.max(0, MIN_INTERVAL_MS - (Date.now() - lastRequestAt));
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequestAt = Date.now();
  return fn();
}

function asText(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.map(String).join(', ');
  return String(v);
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

async function eurekaFetch(url, { method = 'GET', body } = {}) {
  return throttled(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method,
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`EUREKA API HTTP ${res.status}: ${text.slice(0, 160)}`);
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  });
}

export async function listEurekaCategories() {
  const now = Date.now();
  if (cachedCategories && now - cachedCategoriesAt < 3600 * 1000) {
    return cachedCategories;
  }
  const data = await eurekaFetch(
    `${EUREKA_BASE}/pozycje-slownika/wyszukiwarka?kodSlownika=KATEGORIA_INFORMACJI&size=100&page=0&sort=kolejnosc,asc`
  );
  const raw = Array.isArray(data?.content) ? data.content : (Array.isArray(data) ? data : []);
  const mapped = raw.map((c) => ({
    id: c.id ?? c.wartosc ?? c.kod,
    name: c.wartosc ?? c.nazwa ?? c.opis ?? c.label ?? String(c.id ?? '')
  })).filter((c) => c.id !== undefined && c.name);
  cachedCategories = mapped;
  cachedCategoriesAt = now;
  return mapped;
}

export async function searchEureka({
  query = '',
  signature = '',
  categoryIds = [],
  dateFrom = '',
  dateTo = '',
  page = 0,
  pageSize = 10
} = {}) {
  const safeSize = Math.min(25, Math.max(1, Number(pageSize) || 10));
  const safePage = Math.max(0, Number(page) || 0);
  // Mandatory trailing slash before '?' per EUREKA backend requirement
  const url = `${EUREKA_BASE}/wyszukiwarka/informacje/?size=${safeSize}&page=${safePage}&sort=DT_WYD%2Cdesc`;

  const filter = {};
  const sig = String(signature || '').trim();
  if (sig) filter.SYG = sig;
  if (Array.isArray(categoryIds) && categoryIds.length > 0) {
    const nums = categoryIds.map(Number).filter(Number.isFinite);
    if (nums.length > 0) filter.KATEGORIA_INFORMACJI = nums;
  }
  if (dateFrom) filter.DT_WYD_start = dateFrom;
  if (dateTo) filter.DT_WYD_end = dateTo;

  const body = {
    filter,
    columns: SEARCH_COLUMNS,
    searchInFullPhrase: false,
    searchInContent: false,
    searchInSynonyms: false,
    warunkiDodatkowe: []
  };
  const q = String(query || '').trim();
  if (q) body.searchQuery = q;

  const data = await eurekaFetch(url, { method: 'POST', body });
  const rows = Array.isArray(data?.results)
    ? data.results
    : (Array.isArray(data?.content) ? data.content : []);
  const total = Number(data?.totalHits ?? data?.totalElements ?? rows.length) || 0;

  const items = rows.map((r) => {
    const id = asText(r.ID_INFORMACJI ?? r.id ?? r.idInformacji);
    const sigVal = asText(r.SYG ?? r.sygnatura);
    const issueDate = asText(r.DT_WYD ?? r.dataWydania).slice(0, 10);
    const thesis = stripHtml(asText(r.TEZA ?? r.teza ?? r.tytul));
    const category = asText(r.KATEGORIA_INFORMACJI ?? r.kategoria);
    const status = asText(r.STATUS_INFORMACJI ?? r.status);
    const portalUrl = id ? `${PORTAL_BASE}/informacje/podglad/${id}` : PORTAL_BASE;
    return {
      id,
      signature: sigVal,
      issueDate,
      thesis,
      category,
      status,
      url: portalUrl
    };
  });

  return { total, page: safePage, pageSize: safeSize, items };
}

export async function getEurekaInterpretation(id) {
  const cleanId = String(id || '').replace(/[^0-9]/g, '');
  if (!cleanId) throw new Error('Invalid EUREKA interpretation ID');
  const data = await eurekaFetch(`${EUREKA_BASE}/informacje/${cleanId}`);
  const fields = {};
  for (const f of data?.dokument?.fields || []) {
    if (f?.key) fields[f.key] = f.value;
  }
  const rawContent = asText(fields.TRESC_INTERESARIUSZ ?? fields.TRESC ?? data?.tresc ?? data?.TRESC ?? '');
  const plain = stripHtml(rawContent);
  return {
    id: data?.id ?? cleanId,
    signature: asText(fields.SYG ?? data?.sygnatura ?? data?.SYG),
    issueDate: asText(fields.DT_WYD ?? data?.dataWydania ?? data?.DT_WYD).slice(0, 10),
    author: asText(fields.ORGAN ?? fields.ORGAN_WYDAJACY ?? data?.organWydajacy) || 'Dyrektor KIS',
    status: asText(fields.STATUS_INFORMACJI ?? data?.status),
    thesis: stripHtml(asText(fields.TEZA ?? data?.teza ?? data?.nazwa)),
    excerpt: plain.slice(0, 4000),
    url: `${PORTAL_BASE}/informacje/podglad/${cleanId}`
  };
}
