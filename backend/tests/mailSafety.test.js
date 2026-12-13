import test from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import { resolvePinnedSmtpConfig } from '../utils/smtpSafe.js';

test('SMTP transports never load files/URLs from message fields and require TLS', async () => {
  const { transportOptions } = await resolvePinnedSmtpConfig({
    userSmtp: { host: '203.0.113.10', port: 587, secure: false, user: 'u', pass: 'p', from: 'a@example.com' },
    allowEnvFallback: false
  });
  assert.equal(transportOptions.disableFileAccess, true);
  assert.equal(transportOptions.disableUrlAccess, true);
  assert.equal(transportOptions.requireTLS, true);

  // A { path } body must not be read from disk.
  const t = nodemailer.createTransport({ streamTransport: true, buffer: true, disableFileAccess: true, disableUrlAccess: true });
  await assert.rejects(t.sendMail({ from: 'a@example.com', to: 'b@example.com', subject: 's', text: { path: '/etc/hosts' } }), /File access rejected/);
});

test('SMTP host filter rejects every IPv4-embedding IPv6 form', async () => {
  const { isDisallowedHostname } = await import('../utils/smtpSafe.js');
  for (const h of ['::ffff:7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::7f00:1', '::127.0.0.1', '2002:7f00:1::', '::1']) {
    assert.equal(isDisallowedHostname(h), true, h);
  }
  assert.equal(isDisallowedHostname('2a00:1450:4001:81b::200e'), false);
});
