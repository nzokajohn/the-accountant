// Cookie-free page counter for the public pages: one number per day, path and traffic source.
// Nothing about the visitor is stored (no IP, no user agent, no identifier).
import path from 'path';
import { readEncryptedJsonFile, patchEncryptedJsonFile } from './cryptoVault.js';
import { getWarsawDateParts } from '../../frontend/src/utils/taxBaseline.js';

const KEEP_DAYS = 120;
const MAX_KEYS_PER_DAY = 200;
const PATH_RE = /^\/[a-z0-9/_-]{0,120}$/i;
const SOURCE_RE = /^[a-z0-9._-]{1,60}$/i;
const statsPath = (baseDir) => path.join(baseDir, 'page_stats.json');

// Unknown keys beyond the daily cap land in "other", so junk requests cannot grow the file.
const bump = (map = {}, key) => {
  const k = key in map || Object.keys(map).length < MAX_KEYS_PER_DAY ? key : 'other';
  return { ...map, [k]: (map[k] || 0) + 1 };
};

/** Returns false (and stores nothing) when the path is not a plain site path. */
export function recordPageView(baseDir, { path: pagePath, ref } = {}, day = getWarsawDateParts(new Date()).ymd) {
  const cleanPath = String(pagePath || '');
  if (!PATH_RE.test(cleanPath)) return false;
  const source = SOURCE_RE.test(String(ref || '')) ? String(ref).toLowerCase() : 'direct';
  // ponytail: rewrites one small encrypted file per view; move to an append log if traffic passes a few views a second.
  patchEncryptedJsonFile(statsPath(baseDir), {}, (s = {}) => {
    const days = { ...(s.days || {}) };
    const today = days[day] || {};
    days[day] = { paths: bump(today.paths, cleanPath), sources: bump(today.sources, source) };
    for (const old of Object.keys(days).sort().slice(0, -KEEP_DAYS)) delete days[old];
    return { ...s, days };
  });
  return true;
}

export function readPageViews(baseDir) {
  const days = (readEncryptedJsonFile(statsPath(baseDir), {}) || {}).days || {};
  const sum = (m = {}) => Object.values(m).reduce((a, b) => a + b, 0);
  return { total: Object.values(days).reduce((a, d) => a + sum(d.paths), 0), byDay: days };
}
