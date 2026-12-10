/**
 * Canonical KSeF reference: NNNNNNNNNN-YYYYMMDD-XXXXXXXXXXXX-XX.
 * Accepts the MF dashed form, archived filenames (ksef_<nip>_<date>_<hash>_<cc>.xml) and
 * legacy refs derived from those filenames, so the same invoice always compares equal.
 */
export function canonicalKsefRef(raw) {
  const s = String(raw || '').trim().replace(/\.xml$/i, '');
  const m = s.match(/(\d{10})[-_](\d{8})[-_]([A-Za-z0-9]+)[-_]([A-Za-z0-9]+)$/)
    || s.match(/(\d{10})-(\d{8})-([A-Za-z0-9]+)-([A-Za-z0-9]+)/);
  return m ? `${m[1]}-${m[2]}-${m[3]}-${m[4]}` : s;
}

/** Comparison key (case-insensitive) for de-duplicating KSeF documents. */
export function ksefRefKey(raw) {
  return canonicalKsefRef(raw).toUpperCase();
}
