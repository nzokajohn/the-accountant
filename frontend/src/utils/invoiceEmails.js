// Client-facing invoice emails (PL / EN). Single source for sending (InvoiceList, cyclic scheduler) and the
// Settings preview, so what the user previews is exactly what their clients receive.

const fmtAmount = (val) => new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(val) || 0);

const fmtDate = (d) => {
  const p = String(d || '').split('-');
  return p.length === 3 && p[0].length === 4 ? `${p[2]}-${p[1]}-${p[0]}` : String(d || '');
};

export function formatBankAccount(accountStr) {
  if (!accountStr) return '';
  const clean = String(accountStr).replace(/\s+/g, '');
  if (/^\d{26}$/.test(clean)) {
    return `${clean.slice(0, 2)} ${clean.slice(2).replace(/(.{4})/g, '$1 ').trim()}`;
  }
  if (/^PL\d{26}$/i.test(clean)) {
    const d = clean.slice(2);
    return `PL ${d.slice(0, 2)} ${d.slice(2).replace(/(.{4})/g, '$1 ').trim()}`;
  }
  return clean.replace(/(.{4})/g, '$1 ').trim();
}

function bankAccountOf(inv, settings) {
  return formatBankAccount(inv.bankAccount || inv.seller?.accountNumber || inv.paymentAccount || settings?.bankAccount || '');
}

function companyFooter(inv, settings) {
  const name = settings?.companyName || inv.seller?.name || '';
  const street = settings?.street || inv.seller?.street || '';
  const postalCode = settings?.postalCode || inv.seller?.postalCode || '';
  const city = settings?.city || inv.seller?.city || '';
  const nip = settings?.nip || inv.seller?.nip || '';
  let address = '';
  if (street && (postalCode || city)) address = `${street}, ${[postalCode, city].filter(Boolean).join(' ')}`;
  else if (street || postalCode || city) address = [street, postalCode, city].filter(Boolean).join(', ');
  else if (inv.seller?.address) address = inv.seller.address;
  return [name, nip ? `NIP: ${nip}` : '', address].filter(Boolean).join('\n');
}

/** Gross amount still unpaid (partial payments recorded in inv.payments / inv.paidAmount). */
export function getInvoiceRemaining(inv) {
  const gross = Number(inv?.summary?.gross ?? inv?.summaryPln?.gross ?? 0) || 0;
  const paid = getInvoicePaidTotal(inv);
  return Math.max(0, Math.round((gross - paid) * 100) / 100);
}

/** Sum of recorded payments; legacy invoices only have a single paidAmount. */
export function getInvoicePaidTotal(inv) {
  if (Array.isArray(inv?.payments) && inv.payments.length) {
    return Math.round(inv.payments.reduce((s, p) => s + (Number(p?.amount) || 0), 0) * 100) / 100;
  }
  return Number(inv?.paidAmount) || 0;
}

/**
 * @param {'invoice'|'reminder'|'call'|'thankyou'|'cyclic'} kind
 * @param {object} inv invoice
 * @param {object} settings user settings (company, NIP, address, bank account)
 * @param {{ amount?: number }} [opts] thank-you: amount of this payment
 * @returns {{ subject: string, body: string }}
 */
export function buildInvoiceEmail(kind, inv, settings = {}, opts = {}) {
  const num = inv.invoiceNumber || '';
  const cur = inv.currency || 'PLN';
  const gross = `${fmtAmount(inv.summary?.gross ?? inv.summaryPln?.gross)} ${cur}`;
  const remaining = `${fmtAmount(getInvoiceRemaining(inv))} ${cur}`;
  const bank = bankAccountOf(inv, settings);
  const footer = companyFooter(inv, settings);
  const due = fmtDate(inv.dueDate || inv.issueDate);
  const issued = fmtDate(inv.issueDate);

  if (kind === 'invoice' || kind === 'cyclic') {
    const ksef = inv.ksefNumber ? `\nNumer KSeF / KSeF number: ${inv.ksefNumber}\n` : '';
    return {
      subject: `Faktura VAT nr ${num} / VAT Invoice No. ${num}`,
      body: `Szanowni Państwo,\n\nW załączeniu przesyłamy fakturę VAT nr ${num} na kwotę ${gross} (termin płatności: ${due}).\n${bank ? `\nProsimy o uregulowanie płatności na konto: ${bank}\n` : ''}${ksef}\nDziękujemy.\n\n-----\nDear Sir / Madam,\n\nPlease find attached VAT invoice no. ${num} for ${gross} (payment term: ${due}).\n${bank ? `\nPlease pay this invoice to the following bank account: ${bank}\n` : ''}\nThank you in advance.\n\nŻyczymy miłego dnia / Best regards,\n${footer}\n\nTHIS EMAIL HAS BEEN SENT AUTOMATICALLY. PLEASE DO NOT REPLY.`
    };
  }
  if (kind === 'reminder') {
    return {
      subject: `Przypomnienie o płatności za fakturę nr ${num} / Payment reminder for invoice No. ${num}`,
      body: `Szanowni Państwo,\n\nPrzypominamy o dokonaniu płatności. Dotychczas nie otrzymaliśmy pełnej płatności za fakturę nr ${num} na kwotę ${gross} brutto (termin płatności: ${due}).\n\nPozostała kwota do zapłaty: ${remaining}.\n\n${bank ? `Prosimy o uregulowanie należności na konto: ${bank}\n\n` : ''}Dziękujemy.\n\n-----\nDear Sir / Madam,\n\nWe would like to remind you about the payment for invoice no. ${num} for ${gross} (payment term: ${due}).\n\nRemaining amount: ${remaining}.\n\n${bank ? `Please pay to the following bank account: ${bank}\n\n` : ''}Thank you in advance.\n\nŻyczymy miłego dnia / Best regards,\n${footer}`
    };
  }
  if (kind === 'call') {
    return {
      subject: `Wezwanie do zapłaty za fakturę nr ${num} / Request for payment of invoice No. ${num}`,
      body: `Szanowni Państwo,\n\nWzywamy ostatecznie do zapłaty faktury nr ${num}${issued ? ` z dnia ${issued}` : ''} na sumę ${gross}, która powinna być dokonana do dnia ${due}.\n\nPozostała kwota do zapłaty: ${remaining}.\n\n${bank ? `Prosimy o jej wpłacenie w ciągu pięciu dni od dnia otrzymania niniejszego wezwania na nasz rachunek bankowy nr: ${bank}\n\n` : 'Prosimy o jej wpłacenie w ciągu pięciu dni od dnia otrzymania niniejszego wezwania.\n\n'}Informujemy, że w przypadku niedokonania wpłaty w powyższym terminie od należnej kwoty będziemy naliczać odsetki ustawowe za opóźnienie w transakcjach handlowych.\n\n-----\nDear Sir / Madam,\n\nWe request payment of invoice no. ${num} for ${gross}, which was due on ${due}.\n\nRemaining amount: ${remaining}.\n\n${bank ? `Please make this payment within five days to our bank account: ${bank}\n\n` : 'Please make this payment within five days.\n\n'}If payment is not made by then, statutory interest for late payment in commercial transactions will be charged.\n\nPozdrawiamy / Best regards,\n${footer}`
    };
  }
  // thankyou
  const amt = `${fmtAmount(opts.amount ?? getInvoicePaidTotal(inv))} ${cur}`;
  return {
    subject: `Dziękujemy za płatność za fakturę nr ${num} / Thank you for your payment for invoice No. ${num}`,
    body: `Szanowni Państwo,\n\nDziękujemy za wpłatę kwoty ${amt} do faktury nr ${num}.\n\n-----\nDear Sir / Madam,\n\nThank you for your payment of ${amt} for invoice no. ${num}.\n\nŻyczymy miłego dnia / Best regards,\n${footer}`
  };
}
