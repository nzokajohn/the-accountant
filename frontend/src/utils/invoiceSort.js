/**
 * Shared locale-aware (Polish + numeric) invoice/expense sorting utilities.
 */

export function compareLocaleStrings(a, b) {
  return String(a || '').trim().localeCompare(String(b || '').trim(), 'pl', {
    sensitivity: 'base',
    numeric: true
  });
}

export function normalizeSortYmd(raw) {
  const s = String(raw || '').trim().split(/[T\s]/)[0];
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{2})[.\-/](\d{2})[.\-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return s;
}

export function sortExpensesList(list = [], sortColumn = 'issueDate', sortDirection = 'desc') {
  const dir = sortDirection === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    let cmp = 0;
    switch (sortColumn) {
      case 'seller':
        cmp = compareLocaleStrings(a?.sellerName, b?.sellerName);
        break;
      case 'nip':
        cmp = compareLocaleStrings(a?.sellerNip, b?.sellerNip);
        break;
      case 'description': {
        const descA = a?.items?.map(i => i?.name).filter(Boolean).join(', ') || a?.description || '';
        const descB = b?.items?.map(i => i?.name).filter(Boolean).join(', ') || b?.description || '';
        cmp = compareLocaleStrings(descA, descB);
        break;
      }
      case 'ksef': {
        const ka = (a?.ksef_ref || a?.ksefNumber || a?.source === 'ksef') ? 1 : 0;
        const kb = (b?.ksef_ref || b?.ksefNumber || b?.source === 'ksef') ? 1 : 0;
        cmp = ka - kb;
        break;
      }
      case 'payment': {
        const pa = a?.isPaid ? 1 : 0;
        const pb = b?.isPaid ? 1 : 0;
        cmp = pa - pb;
        break;
      }
      case 'category':
        cmp = compareLocaleStrings(a?.category, b?.category);
        break;
      case 'invoiceNumber':
        cmp = compareLocaleStrings(a?.invoiceNumber, b?.invoiceNumber);
        break;
      case 'net':
        cmp = (Number(a?.netAmount ?? a?.net_pln ?? 0) || 0) - (Number(b?.netAmount ?? b?.net_pln ?? 0) || 0);
        break;
      case 'vat':
        cmp = (Number(a?.vatAmount ?? a?.vat_pln ?? 0) || 0) - (Number(b?.vatAmount ?? b?.vat_pln ?? 0) || 0);
        break;
      case 'gross':
        cmp = (Number(a?.grossAmount ?? a?.gross_pln ?? 0) || 0) - (Number(b?.grossAmount ?? b?.gross_pln ?? 0) || 0);
        break;
      case 'issueDate':
      default: {
        const da = normalizeSortYmd(a?.issueDate || a?.date_issued || '');
        const db = normalizeSortYmd(b?.issueDate || b?.date_issued || '');
        cmp = da.localeCompare(db);
        break;
      }
    }
    if (cmp !== 0) return cmp * dir;
    const da = normalizeSortYmd(a?.issueDate || a?.date_issued || '');
    const db = normalizeSortYmd(b?.issueDate || b?.date_issued || '');
    const dCmp = db.localeCompare(da);
    if (dCmp !== 0) return dCmp;
    return compareLocaleStrings(a?.invoiceNumber, b?.invoiceNumber);
  });
}
