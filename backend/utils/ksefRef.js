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

/**
 * Removes the cost document(s) carrying the given KSeF number. Sales documents are never touched:
 * an invoice issued in KSeF cannot be deleted, only corrected.
 */
export function removeKsefCostDoc(docs, ksefRef) {
  const key = ksefRefKey(ksefRef);
  return (Array.isArray(docs) ? docs : []).filter(d =>
    d?.category === 'Buyer Invoice' || ![d?.ksef_ref, d?.ksefNumber].filter(Boolean).some(r => ksefRefKey(r) === key));
}

/** Comparison key (case-insensitive) for de-duplicating KSeF documents. */
export function ksefRefKey(raw) {
  return canonicalKsefRef(raw).toUpperCase();
}
