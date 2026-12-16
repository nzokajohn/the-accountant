import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildDemoDocs, resetDemoAccount, isBlockedDemoRequest, demoNip, DEMO_USERNAME } from '../utils/demoAccount.js';
import { loadUsers } from '../utils/userStore.js';
import { readEncryptedJsonFile } from '../utils/cryptoVault.js';

test('demo workspace is read-only and never reaches registries or KSeF', () => {
  for (const [m, p] of [['GET', '/api/documents'], ['GET', '/api/settings'], ['GET', '/api/session'], ['POST', '/api/eureka/search']]) {
    assert.equal(isBlockedDemoRequest(m, p), false, `${m} ${p} should be allowed`);
  }
  for (const [m, p] of [
    ['POST', '/api/settings'], ['POST', '/api/save-invoice'], ['DELETE', '/api/invoices/FV1'], ['POST', '/api/send-to-ksef'],
    ['POST', '/api/send-email'], ['POST', '/api/ocr'], ['POST', '/api/optimize-wording'], ['POST', '/api/eureka/ask'],
    ['POST', '/api/change-password'], ['DELETE', '/api/users/me'], ['POST', '/api/2fa/generate'],
    ['GET', '/api/gus-lookup'], ['GET', '/api/whitelist/1234563218'], ['GET', '/api/vies/PL1234563218'],
    ['GET', '/api/registry/pkd-lookup'], ['GET', '/api/ksef/verify/x'], ['GET', '/api/admin/overview']
  ]) {
    assert.equal(isBlockedDemoRequest(m, p), true, `${m} ${p} should be blocked`);
  }
});

test('demo data: fictional NIPs, 12 months up to today, no KSeF QR links', () => {
  assert.equal(demoNip(100).slice(0, 3), '000'); // no tax office uses 000
  const docs = buildDemoDocs('2026-12-10');
  const months = [...new Set(docs.map(d => d.month_key))];
  assert.equal(months.length, 12);
  assert.equal(months[0], '2026-01');
  assert.equal(months[11], '2026-12');
  assert.ok(docs.every(d => !d.ksefQrUrl && !d.invoiceHash && d.ksef_ref.startsWith('DEMO-')));
  assert.ok(docs.every(d => d.date_issued <= '2026-12-10'));
  const sales = docs.filter(d => d.category === 'Buyer Invoice');
  assert.ok(sales.length >= 24 && sales.every(d => d.seller_nip.startsWith('000') && d.gross_amount > 0));
  assert.ok(docs.some(d => !d.isPaid) && docs.some(d => d.isPaid));
});

test('demo reset keeps the shared session valid and marks the account', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-reset-'));
  resetDemoAccount(dir);
  const first = loadUsers(path.join(dir, 'users.json'))[DEMO_USERNAME];
  resetDemoAccount(dir);
  const again = loadUsers(path.join(dir, 'users.json'))[DEMO_USERNAME];
  assert.equal(again.isDemo, true);
  assert.equal(again.sessionVersion, first.sessionVersion);
  assert.equal(again.password, first.password);
  assert.equal(readEncryptedJsonFile(path.join(dir, `settings_${DEMO_USERNAME}.json`), {}).isDemo, true);
  assert.ok(readEncryptedJsonFile(path.join(dir, `parsed_data_${DEMO_USERNAME}.json`), []).length > 30);
});

test('demo reset refuses to take over a real account named "demo"', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-real-'));
  const { saveUsers } = await import('../utils/userStore.js');
  saveUsers(path.join(dir, 'users.json'), { demo: { password: 'x', role: 'jdg', sessionVersion: 3 } });
  assert.throws(() => resetDemoAccount(dir), /real account/);
  assert.equal(loadUsers(path.join(dir, 'users.json')).demo.sessionVersion, 3);
  assert.equal(fs.existsSync(path.join(dir, `settings_${DEMO_USERNAME}.json`)), false);
});

test('demo visits are counted per day without visitor data', async () => {
  const { recordDemoVisit, readDemoVisits } = await import('../utils/demoAccount.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-visits-'));
  assert.deepEqual(readDemoVisits(dir), { total: 0, byDay: {} });
  recordDemoVisit(dir, '2026-12-13');
  recordDemoVisit(dir, '2026-12-13');
  recordDemoVisit(dir, '2026-12-14');
  assert.deepEqual(readDemoVisits(dir), { total: 3, byDay: { '2026-12-13': 2, '2026-12-14': 1 } });
});

test('page views are counted per day by path and source, and junk input is refused or bucketed', async () => {
  const { recordPageView, readPageViews } = await import('../utils/pageViews.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-views-'));
  assert.deepEqual(readPageViews(dir), { total: 0, byDay: {} });
  assert.equal(recordPageView(dir, { path: '/kalkulatory/zus-2026/', ref: 'google.com' }, '2026-12-16'), true);
  assert.equal(recordPageView(dir, { path: '/kalkulatory/zus-2026/', ref: '<script>' }, '2026-12-16'), true);
  assert.equal(recordPageView(dir, { path: '/x?email=a@b.pl' }, '2026-12-16'), false);
  assert.equal(recordPageView(dir, { path: 'https://evil.example/' }, '2026-12-16'), false);
  assert.deepEqual(readPageViews(dir), { total: 2, byDay: { '2026-12-16': { paths: { '/kalkulatory/zus-2026/': 2 }, sources: { 'google.com': 1, direct: 1 } } } });
  for (let i = 0; i < 205; i++) recordPageView(dir, { path: `/p${i}` }, '2026-12-17');
  const day = readPageViews(dir).byDay['2026-12-17'];
  assert.equal(Object.keys(day.paths).length, 201);
  assert.equal(day.paths.other, 5);
});
