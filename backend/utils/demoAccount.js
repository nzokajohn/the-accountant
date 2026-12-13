// Public read-only demo workspace: one fictional JDG with 12 months of sales and costs.
// Built through the same FA(3) generator + KSeF parser real synced invoices use, so every
// screen sees real-shaped data. Nothing here talks to KSeF, CEIDG, GUS or e-mail.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { generateKsefXml } from '../../frontend/src/utils/ksefXml.js';
import { parseKsefXml } from '../ksef.js';
import { hashPassword } from '../totp.js';
import { writeEncryptedJsonFile, readEncryptedJsonFile, patchEncryptedJsonFile } from './cryptoVault.js';
import { patchUsers, loadUsers } from './userStore.js';
import { getWarsawDateParts } from '../../frontend/src/utils/taxBaseline.js';

export const DEMO_USERNAME = 'demo';

export const isDemoEnabled = () => process.env.DEMO_ACCOUNT_ENABLED === 'true';

// Fictional NIPs: prefix 000 is no tax office, so these can never belong to a real business.
export function demoNip(n) {
  const base = `000${String(n).padStart(6, '0')}`;
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const check = [...base].reduce((s, d, i) => s + Number(d) * weights[i], 0) % 11;
  return check === 10 ? demoNip(n + 1) : `${base}${check}`;
}

const DEMO_SETTINGS = {
  isDemo: true,
  language: 'pl',
  companyName: 'Pracownia Projektowa Jan Przykładowy',
  firstName: 'Jan',
  lastName: 'Przykładowy',
  nip: demoNip(100),
  street: 'ul. Przykładowa 1',
  postalCode: '00-001',
  city: 'Warszawa',
  companyEmail: 'kontakt@demo.example',
  taxScheme: 'linear',
  vatStatus: 'active',
  vatPeriod: 'monthly',
  zusType: 'pelny',
  sicknessOptIn: true,
  ceidgStatus: 'AKTYWNY',
  ikeEnabled: true,
  ikzeEnabled: true,
  taxAlertsEnabled: false,
  autoSendAccountantPack: false
};

const CLIENTS = [
  { name: 'Studio Reklamy Północ Sp. z o.o.', nip: demoNip(201), address: 'ul. Morska 5, 80-001 Gdańsk', item: 'Projekt identyfikacji wizualnej', net: 9800 },
  { name: 'Sklep Internetowy Zielony Koszyk Sp. z o.o.', nip: demoNip(202), address: 'ul. Ogrodowa 12, 30-001 Kraków', item: 'Projekt interfejsu sklepu (UX/UI)', net: 7400 },
  { name: 'Fundacja Dobre Miejsce', nip: demoNip(203), address: 'ul. Lipowa 3, 60-001 Poznań', item: 'Materiały graficzne do kampanii', net: 3200 }
];

// [vendor, item, net, category, everyMonth]
const COSTS = [
  [{ name: 'Coworking Centrum Sp. z o.o.', nip: demoNip(301), address: 'ul. Biurowa 10, 00-002 Warszawa' }, 'Najem biurka w coworkingu', 900, 'Office', true],
  [{ name: 'Telekom Przykład S.A.', nip: demoNip(302), address: 'ul. Sieciowa 2, 00-003 Warszawa' }, 'Abonament telefoniczny i internet', 120, 'Utilities', true],
  [{ name: 'Programy Graficzne Sp. z o.o.', nip: demoNip(303), address: 'ul. Cyfrowa 7, 50-001 Wrocław' }, 'Licencja oprogramowania graficznego', 260, 'Software', true],
  [{ name: 'Stacja Paliw Przykład Sp. z o.o.', nip: demoNip(304), address: 'ul. Drogowa 9, 00-004 Warszawa' }, 'Paliwo do samochodu', 350, 'Car', true],
  [{ name: 'Biuro Rachunkowe Liczydło', nip: demoNip(305), address: 'ul. Księgowa 4, 00-005 Warszawa' }, 'Konsultacja podatkowa', 300, 'Accountant Payment', false],
  [{ name: 'Sklep Komputerowy Przykład Sp. z o.o.', nip: demoNip(306), address: 'ul. Techniczna 8, 00-006 Warszawa' }, 'Monitor graficzny 27"', 2400, 'Equipment', false]
];

const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const addDays = (dateStr, days) => {
  const t = new Date(`${dateStr}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
};

function toRecord({ invoice, sellerSettings, subjectType, ref, category, paid }) {
  const xml = generateKsefXml(invoice, sellerSettings);
  const r = parseKsefXml(xml, ref, subjectType);
  delete r.rawXml;
  // No QR / verification link: demo invoices were never sent to KSeF.
  delete r.invoiceHash;
  delete r.ksefQrUrl;
  if (r.richData) {
    delete r.richData.invoiceHash;
    delete r.richData.ksefQrUrl;
  }
  if (category) {
    r.expense_category = category;
    r.category = category;
  }
  if (paid) {
    const payDate = invoice.dueDate;
    Object.assign(r, { isPaid: true, paymentDate: payDate, paymentTimestamp: `${payDate} 10:00:00`, paymentSource: 'manual', paidAmount: r.gross_amount });
  }
  return r;
}

/** Fictional documents for the 12 months up to `today` (YYYY-MM-DD). Older invoices are paid. */
export function buildDemoDocs(today) {
  const [ty, tm, td] = today.split('-').map(Number);
  const docs = [];
  for (let back = 11; back >= 0; back--) {
    const dt = new Date(Date.UTC(ty, tm - 1 - back, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const lastDay = back === 0 ? td : 28;
    const day = (d) => ymd(y, m, Math.min(d, lastDay));
    const isCurrent = back === 0;

    CLIENTS.forEach((c, i) => {
      if (i === 2 && back % 2 === 1) return; // the foundation orders every other month
      const issueDate = day(10 + i * 6);
      const net = c.net + back * 150;
      const invoice = {
        invoiceNumber: `FV/${i + 1}/${String(m).padStart(2, '0')}/${y}`,
        issueDate, saleDate: issueDate, dueDate: addDays(issueDate, 14),
        buyer: { name: c.name, nip: c.nip, address: c.address },
        items: [{ name: c.item, qty: 1, unit: 'usł.', netPrice: net, vatRate: '23%' }],
        paymentMethod: 'transfer'
      };
      // Current month and one last-month invoice stay open, so reminders and "unpaid" views have content.
      const paid = !isCurrent && !(back === 1 && i === 1);
      docs.push(toRecord({ invoice, sellerSettings: DEMO_SETTINGS, subjectType: 'Subject1', ref: `DEMO-S-${y}${m}-${i + 1}`, paid }));
    });

    COSTS.forEach(([vendor, item, net, category, everyMonth], i) => {
      if (!everyMonth && back !== 2 + (i % 2) * 5) return;
      const issueDate = day(3 + i * 4);
      const invoice = {
        invoiceNumber: `${(vendor.name.match(/[A-ZŁŚŻŹ]/g) || ['F']).join('')}/${y}/${String(m).padStart(2, '0')}/${100 + i}`,
        issueDate, saleDate: issueDate, dueDate: addDays(issueDate, 7),
        buyer: { name: DEMO_SETTINGS.companyName, nip: DEMO_SETTINGS.nip, address: `${DEMO_SETTINGS.street}, ${DEMO_SETTINGS.postalCode} ${DEMO_SETTINGS.city}` },
        items: [{ name: item, qty: 1, unit: 'szt.', netPrice: net, vatRate: '23%' }],
        paymentMethod: category === 'Car' ? 'card' : 'transfer'
      };
      const [street, city] = vendor.address.split(', ');
      const vendorSettings = { nip: vendor.nip, companyName: vendor.name, street, postalCode: city.slice(0, 6), city: city.slice(7), vatStatus: 'active' };
      docs.push(toRecord({ invoice, sellerSettings: vendorSettings, subjectType: 'Subject2', ref: `DEMO-C-${y}${m}-${i + 1}`, category, paid: !isCurrent || category === 'Car' }));
    });
  }
  return docs;
}

/** Recreate the demo user and its files. Idempotent; never bumps sessionVersion (shared by all visitors). */
export function resetDemoAccount(baseDir) {
  const today = getWarsawDateParts(new Date()).ymd;
  const docs = buildDemoDocs(today);
  const openingYear = Number(today.slice(0, 4)) - 2;
  const existing = loadUsers(path.join(baseDir, 'users.json'))[DEMO_USERNAME];
  if (existing && existing.isDemo !== true) {
    throw new Error('Username "demo" belongs to a real account; demo workspace not created.');
  }

  writeEncryptedJsonFile(path.join(baseDir, `settings_${DEMO_USERNAME}.json`), { ...DEMO_SETTINGS, openingDate: `${openingYear}-03-01`, demoResetDate: today });
  writeEncryptedJsonFile(path.join(baseDir, `parsed_data_${DEMO_USERNAME}.json`), docs);
  for (const f of [`created_invoices_${DEMO_USERNAME}.json`, `custom_partners_${DEMO_USERNAME}.json`, `payment_status_${DEMO_USERNAME}.json`, `ksef_sync_${DEMO_USERNAME}.json`]) {
    fs.rmSync(path.join(baseDir, f), { force: true });
  }

  const now = new Date().toISOString();
  patchUsers(path.join(baseDir, 'users.json'), (users) => {
    const prev = users[DEMO_USERNAME] || {};
    if (users[DEMO_USERNAME] && prev.isDemo !== true) {
      throw new Error('Username "demo" belongs to a real account; demo workspace not created.');
    }
    users[DEMO_USERNAME] = {
      role: 'jdg',
      isDemo: true,
      // Random unknown password: the account is only reachable through POST /api/demo/login.
      password: prev.password || hashPassword(crypto.randomBytes(24).toString('hex')),
      sessionVersion: Number(prev.sessionVersion) || 1,
      acceptedRiskWaiverVersion: '2026.1',
      consentedAt: prev.consentedAt || now,
      createdAt: prev.createdAt || now
    };
    return users;
  });
  return docs.length;
}

/** Reset once per Warsaw day (called on boot and by the scheduler). */
export function resetDemoAccountIfStale(baseDir) {
  if (!isDemoEnabled()) return false;
  try {
    const s = readEncryptedJsonFile(path.join(baseDir, `settings_${DEMO_USERNAME}.json`), {}) || {};
    if (s.demoResetDate === getWarsawDateParts(new Date()).ymd) return false;
  } catch { /* missing or unreadable: rebuild */ }
  resetDemoAccount(baseDir);
  return true;
}

// Demo visits per Warsaw day. One number per day; nothing about the visitor is stored.
const demoStatsPath = (baseDir) => path.join(baseDir, 'demo_stats.json');

export function recordDemoVisit(baseDir, day = getWarsawDateParts(new Date()).ymd) {
  patchEncryptedJsonFile(demoStatsPath(baseDir), {}, (s = {}) => {
    const visits = { ...(s.visits || {}) };
    visits[day] = (visits[day] || 0) + 1;
    return { ...s, visits };
  });
}

export function readDemoVisits(baseDir) {
  const visits = (readEncryptedJsonFile(demoStatsPath(baseDir), {}) || {}).visits || {};
  return { total: Object.values(visits).reduce((a, b) => a + b, 0), byDay: visits };
}

// Writes the demo may still make: KIS search (public data, no AI cost).
const DEMO_ALLOWED_WRITES = new Set(['POST /api/eureka/search']);

/** Read-only guard for the demo workspace. Returns true when the request must be refused. */
// Reads that call government registries or KSeF on our keys and quotas (Biała Lista allows ~100 searches a day).
// Case-insensitive: Express routes match /api/GUS-lookup the same as /api/gus-lookup.
const DEMO_BLOCKED_READS = /^\/api\/(gus-lookup|registry\/|whitelist\/|vies\/|ksef\/|admin\/|account\/export-bundle)/i;

export function isBlockedDemoRequest(method, apiPath) {
  const m = String(method).toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return DEMO_BLOCKED_READS.test(apiPath);
  return !DEMO_ALLOWED_WRITES.has(`${m} ${String(apiPath).toLowerCase()}`);
}
