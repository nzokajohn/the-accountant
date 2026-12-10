import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('registry lookup never scans other tenants settings files', () => {
  const src = fs.readFileSync(path.join(backendDir, 'pkdHelper.js'), 'utf8');
  assert.doesNotMatch(src, /readdirSync\([^)]*\)[\s\S]{0,120}settings_/);
  assert.doesNotMatch(src, /readEncryptedJsonFile/);
});

test('server-rendered invoice view never prints a placeholder KSeF number', () => {
  const src = fs.readFileSync(path.join(backendDir, 'server.js'), 'utf8');
  assert.doesNotMatch(src, /8471634375-20260828-5473F5800000-C2/);
  assert.doesNotMatch(src, /api\.qrserver\.com/);
});
