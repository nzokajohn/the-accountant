import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeRegistryIntoClientProfile } from '../routes/accountantRoutes.js';

test('accountant GUS/CEIDG sync refreshes registry facts but never overwrites client-entered contact data', () => {
  const merged = mergeRegistryIntoClientProfile(
    { companyEmail: 'own@client.example', city: '', ceidgStatus: 'AKTYWNY', nip: '1234567890' },
    { companyEmail: 'registry@x.example', city: 'Kraków', ceidgStatus: 'ZAWIESZONY', lastRegistrySyncAt: '2026-12-07T00:00:00Z' }
  );
  assert.equal(merged.companyEmail, 'own@client.example');
  assert.equal(merged.city, 'Kraków', 'empty client field is filled from the registry');
  assert.equal(merged.ceidgStatus, 'ZAWIESZONY', 'registry status always refreshed');
  assert.equal(merged.nip, '1234567890');
  assert.equal(merged.lastRegistrySyncAt, '2026-12-07T00:00:00Z');
});
