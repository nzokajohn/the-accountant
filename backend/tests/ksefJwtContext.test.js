import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractContextNipFromJwt } from '../ksef.js';

function makeFakeJwt(claims) {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const pay = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${hdr}.${pay}.sig`;
}

describe('KSeF v2 live MF JWT NIP context extraction', () => {
  it('extracts 10-digit NIP from live MF abbreviated cit/civ claims', () => {
    const token = makeFakeJwt({
      typ: 'RefreshToken',
      cit: 'Nip',
      civ: '9523456786',
      arn: '20261205-AU-1234',
      iss: 'ksef-api-pr'
    });
    assert.equal(extractContextNipFromJwt(token), '9523456786');
  });

  it('extracts NIP from AccessToken with nested contextIdentifier or context claims', () => {
    assert.equal(
      extractContextNipFromJwt(makeFakeJwt({ contextIdentifier: { type: 'Nip', value: '5250001009' } })),
      '5250001009'
    );
    assert.equal(
      extractContextNipFromJwt(makeFakeJwt({ context: { type: 'Nip', identifier: '951-234-56-75' } })),
      '9512345675'
    );
  });

  it('rejects non-Nip context types or malformed tokens', () => {
    assert.equal(
      extractContextNipFromJwt(makeFakeJwt({ cit: 'InternalId', civ: '1234567890-12345' })),
      ''
    );
    assert.equal(extractContextNipFromJwt('invalid-jwt'), '');
    assert.equal(extractContextNipFromJwt(''), '');
  });
});
