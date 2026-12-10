import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAccountantNotifications, previousMonth } from '../src/utils/accountantNotifications.js';

const now = Date.parse('2026-12-17T10:00:00Z');
const roster = (extra = {}) => ({ linked: [], managed: [], invites: [], incomingRequests: [], recentDisconnects: [], ...extra });

test('previousMonth crosses the year boundary', () => {
  assert.equal(previousMonth('2026-01'), '2025-12');
  assert.equal(previousMonth('2026-12'), '2026-11');
});

test('accountant bell covers invites, requests, termination, review, deadline and suspension', () => {
  const linkedA = { type: 'linked', clientUsername: 'anna', companyName: 'Studio Anna', closingStatus: 'open', terminationRequested: true, terminationRequestedAt: '2026-12-16T09:00:00Z' };
  const items = buildAccountantNotifications({
    today: '2026-12-17', nowMs: now, isEn: true,
    current: roster({
      linked: [linkedA],
      managed: [{ type: 'managed', clientId: 'mc_1', companyName: 'Remonty Jan', ceidgStatus: 'ZAWIESZONY', closingStatus: 'open' }],
      invites: [
        { token: 't1', status: 'accepted', acceptedBy: 'anna', acceptedAt: '2026-12-15T08:00:00Z' },
        { token: 't2', status: 'declined', targetEmail: 'x@y.pl', declinedAt: '2026-12-16T08:00:00Z' },
        { token: 't3', status: 'accepted', acceptedAt: '2026-10-01T08:00:00Z' }
      ],
      incomingRequests: [{ id: 'r1', clientCompanyName: 'Nowa Firma', createdAt: '2026-12-17T08:00:00Z' }]
    }),
    previous: roster({
      linked: [{ ...linkedA, closingStatus: 'ready_for_review' }],
      managed: [{ type: 'managed', clientId: 'mc_2', companyName: 'Sklep Ola', closingStatus: 'open' }]
    })
  });
  const titles = items.map((i) => i.title);
  assert.ok(titles.includes('Studio Anna accepted your invitation'));
  assert.ok(titles.includes('x@y.pl declined your invitation'));
  assert.ok(!items.some((i) => i.id === 'acc_inv_ok_t3'), 'old acceptances are not shown');
  assert.ok(titles.includes('New client request: Nowa Firma'));
  assert.ok(titles.includes('Studio Anna wants to end cooperation'));
  assert.ok(titles.includes('Studio Anna: 11.2026 ready for review'));
  const deadline = items.find((i) => i.id.startsWith('acc_deadline_2026-11'));
  assert.ok(deadline && deadline.isUrgent, 'unpublished previous month is urgent after the 15th');
  assert.ok(titles.includes('Remonty Jan: business suspended'));
  assert.ok(items.every((i) => i.category === 'clients'));
});
