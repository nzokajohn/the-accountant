// Pure Polish JDG pre-export completeness check (JPK data the accountant needs)
// and KPiR / EWP / JPK_V7 inclusion explainability helper.

export function runHandoffPreflight({
  invoices = [],
  expenses = [],
  settings = {},
  lang = 'pl'
} = {}) {
  const isEn = lang === 'en';
  const blockers = [];
  const warnings = [];

  const sellerNip = String(settings?.nip || '').replace(/\D/g, '');
  if (sellerNip.length !== 10) {
    blockers.push(isEn
      ? 'Seller NIP (10 digits) is missing in Settings.'
      : 'Brak poprawnego numeru NIP sprzedawcy (10 cyfr) w Ustawieniach.');
  }

  const missingFx = expenses.filter((exp) =>
    exp?.currency && exp.currency !== 'PLN' && (!exp.exchangeRate || Number(exp.exchangeRate) === 1)
  );
  if (missingFx.length > 0) {
    blockers.push(isEn
      ? `${missingFx.length} foreign-currency expense(s) missing NBP Table A exchange rate.`
      : `${missingFx.length} koszt(y) w walucie obcej bez kursu średniego NBP (Tabela A).`);
  }

  const cashOver15k = expenses.filter((exp) => {
    const gross = Number(exp?.grossAmount ?? exp?.gross ?? 0) || 0;
    const pm = String(exp?.paymentMethod || '').toLowerCase();
    return gross > 15000 && (pm === 'cash' || pm === 'gotowka' || pm === 'gotówka');
  });
  if (cashOver15k.length > 0) {
    blockers.push(isEn
      ? `${cashOver15k.length} B2B expense(s) > 15,000 PLN paid in cash — excluded from KUP (Art. 22p PIT).`
      : `${cashOver15k.length} koszt(y) > 15 000 PLN opłacone gotówką — wyłączone z KUP (Art. 22p PIT).`);
  }

  const missingSellerNipExp = expenses.filter((exp) => !String(exp?.sellerNip || exp?.nip || '').replace(/\D/g, ''));
  if (missingSellerNipExp.length > 0) {
    warnings.push(isEn
      ? `${missingSellerNipExp.length} expense(s) missing vendor NIP (excluded from JPK_V7 purchase register).`
      : `${missingSellerNipExp.length} koszt(y) bez NIP dostawcy (pominięte w rejestrze zakupów JPK_V7).`);
  }

  if (settings?.isVatPayer && settings?.ksefEnabled) {
    const missingKsef = invoices.filter((inv) => !inv?.ksefNumber && !inv?.ksefReferenceNumber);
    if (missingKsef.length > 0) {
      warnings.push(isEn
        ? `${missingKsef.length} sales invoice(s) without KSeF number (marked OFF/BFK in JPK_V7).`
        : `${missingKsef.length} faktur(y) sprzedaży bez numeru KSeF (oznaczone jako OFF/BFK w JPK_V7).`);
    }
  }

  const status = blockers.length > 0 ? 'blocked' : (warnings.length > 0 ? 'warning' : 'ready');
  return {
    status,
    blockers,
    warnings,
    invoiceCount: invoices.length,
    expenseCount: expenses.length
  };
}

export function explainBookkeepingStatus(item, type = 'expense', settings = {}, lang = 'pl') {
  const isEn = lang === 'en';
  const isRyczalt = (settings?.taxScheme || 'ryczalt') === 'ryczalt';
  const isVatPayer = Boolean(settings?.isVatPayer);

  if (type === 'invoice') {
    const vatRate = String(item?.vatRate ?? item?.items?.[0]?.vatRate ?? '23').toLowerCase();
    const hasKsef = Boolean(item?.ksefNumber || item?.ksefReferenceNumber);
    const kpirLabel = isRyczalt ? 'EWP (Ryczałt)' : 'KPiR Kol. 7';
    const jpkStatus = isVatPayer
      ? (vatRate === 'np' ? 'JPK: Poza krajem (NP)' : `JPK_V7 (${hasKsef ? 'KSeF' : 'BFK/OFF'})`)
      : (isEn ? 'VAT-exempt (non-VAT)' : 'Zwolniony z VAT');

    return {
      includedInTaxBook: true,
      includedInJpk: isVatPayer,
      badge: `${kpirLabel} • ${jpkStatus}`,
      reason: isEn
        ? `Booked as revenue in ${kpirLabel}. ${isVatPayer ? `Included in JPK_V7 sales register (VAT ${vatRate}).` : 'No JPK_V7 VAT reporting (non-VAT payer).'}`
        : `Ujęto jako przychód w ${kpirLabel}. ${isVatPayer ? `Ujęto w rejestrze sprzedaży JPK_V7 (stawka ${vatRate}).` : 'Brak JPK_V7 (podatnik zwolniony z VAT).'}`
    };
  }

  // Expense explainability
  const reasonsPl = [];
  const reasonsEn = [];
  let includedInTaxBook = !isRyczalt;
  let includedInJpk = isVatPayer;

  if (isRyczalt) {
    reasonsPl.push('Ryczałt: koszty nie obniżają podatku PIT (tylko EWP przychodów).');
    reasonsEn.push('Ryczałt: expenses do not reduce PIT base.');
  }

  const gross = Number(item?.grossAmount ?? item?.gross ?? 0) || 0;
  const pm = String(item?.paymentMethod || '').toLowerCase();
  if (gross > 15000 && (pm === 'cash' || pm === 'gotowka' || pm === 'gotówka')) {
    includedInTaxBook = false;
    reasonsPl.push('Wyłączono z KUP: płatność gotówką > 15 000 PLN (Art. 22p PIT).');
    reasonsEn.push('Excluded from KUP: cash payment > 15,000 PLN (Art. 22p PIT).');
  }

  if (item?.currency && item.currency !== 'PLN' && (!item.exchangeRate || Number(item.exchangeRate) === 1)) {
    includedInTaxBook = false;
    reasonsPl.push(`Brak kursu NBP dla ${item.currency} — wymagane przeliczenie na PLN.`);
    reasonsEn.push(`Missing NBP FX rate for ${item.currency} — PLN conversion required.`);
  }

  if (item?.category === 'Car' && includedInTaxBook) {
    reasonsPl.push('Samochód (użytek mieszany): 75% KUP oraz 50% odliczenia VAT.');
    reasonsEn.push('Vehicle (mixed use): 75% KUP deductible & 50% VAT recovery.');
  }

  const vendorNip = String(item?.sellerNip || item?.nip || '').replace(/\D/g, '');
  if (isVatPayer && !vendorNip) {
    includedInJpk = false;
    reasonsPl.push('Pominięto w JPK_V7: brak numeru NIP sprzedawcy.');
    reasonsEn.push('Excluded from JPK_V7: missing vendor NIP.');
  }

  if (reasonsPl.length === 0) {
    reasonsPl.push('100% KUP w KPiR (Kol. 13) oraz pełne ujęcie w rejestrze zakupów JPK_V7.');
    reasonsEn.push('100% KUP in KPiR (Col. 13) & included in JPK_V7 purchase register.');
  }

  const badge = includedInTaxBook
    ? (item?.category === 'Car' ? 'KPiR 75%' : 'KPiR 100%')
    : (isRyczalt ? (isVatPayer && includedInJpk ? 'Tylko VAT' : 'EWP (bez KUP)') : (isEn ? 'Excluded' : 'Wyłączony'));

  return {
    includedInTaxBook,
    includedInJpk,
    badge,
    reason: isEn ? reasonsEn.join(' ') : reasonsPl.join(' ')
  };
}
