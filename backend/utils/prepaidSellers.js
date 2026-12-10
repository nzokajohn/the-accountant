// Per-user Prepaid / Auto-Charged Seller matcher (100% user-controlled, zero global vendor guessing)

export function normalizeSellerNip(raw) {
  const cleaned = String(raw || '').replace(/[\s-]+/g, '').toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9]{8,14}$/.test(cleaned)) return cleaned.replace(/^[A-Z]{2}/, '');
  const digits = cleaned.replace(/\D/g, '');
  return digits.length >= 8 ? digits : '';
}

export function normalizeSellerNameKey(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

export function getSellerIdentity(doc = {}) {
  const rawNip =
    doc?.sellerNip ||
    doc?.seller_nip ||
    (typeof doc?.seller === 'object' ? doc.seller?.nip : '') ||
    doc?.richData?.seller?.nip ||
    '';
  const rawName =
    doc?.sellerName ||
    (typeof doc?.seller === 'object' ? doc.seller?.name : doc?.seller) ||
    doc?.richData?.seller?.name ||
    '';

  const nip = normalizeSellerNip(rawNip);
  const name = String(rawName || '').trim();
  const nameNorm = normalizeSellerNameKey(name);
  const key = nip ? `nip:${nip}` : (nameNorm ? `name:${nameNorm}` : '');

  return { nip, name, nameNorm, key };
}

export function isSellerPrepaid(doc, prepaidSellers = []) {
  if (!Array.isArray(prepaidSellers) || prepaidSellers.length === 0) return false;
  const target = getSellerIdentity(doc);
  if (!target.key) return false;

  return prepaidSellers.some((entry) => {
    if (!entry) return false;
    if (typeof entry === 'string') {
      const cleanStr = normalizeSellerNip(entry);
      if (cleanStr && target.nip && cleanStr === target.nip) return true;
      return normalizeSellerNameKey(entry) === target.nameNorm && Boolean(target.nameNorm);
    }
    const entryNip = normalizeSellerNip(entry.nip);
    const entryNameNorm = normalizeSellerNameKey(entry.name);
    if (entryNip && target.nip && entryNip === target.nip) return true;
    if (entry.key && entry.key === target.key) return true;
    if (!entryNip && entryNameNorm && target.nameNorm && entryNameNorm === target.nameNorm) return true;
    return false;
  });
}

export function upsertPrepaidSeller(prepaidSellers = [], doc = {}) {
  const list = Array.isArray(prepaidSellers) ? [...prepaidSellers] : [];
  const target = getSellerIdentity(doc);
  if (!target.key) return list;

  const filtered = list.filter((entry) => !isSellerPrepaid(doc, [entry]));
  filtered.push({
    key: target.key,
    nip: target.nip,
    name: target.name,
    addedAt: new Date().toISOString()
  });
  return filtered;
}

export function removePrepaidSeller(prepaidSellers = [], doc = {}) {
  if (!Array.isArray(prepaidSellers)) return [];
  return prepaidSellers.filter((entry) => !isSellerPrepaid(doc, [entry]));
}
