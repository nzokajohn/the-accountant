/**
 * Polish Bank Statement Parser & Auto-Reconciliation Engine
 * Supports generic Polish bank CSVs (mBank, ING, PKO BP, Santander, Revolut) and MT940 (.sta/.mt940).
 */

function parseAmount(raw) {
  if (typeof raw === 'number') return raw;
  const cleaned = String(raw || '')
    .replace(/\s+/g, '')
    .replace(/PLN|EUR|USD|GBP/gi, '')
    .replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function normalizeDate(raw) {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  const ymdCompact = s.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (ymdCompact) return `20${ymdCompact[1]}-${ymdCompact[2]}-${ymdCompact[3]}`;
  return s.slice(0, 10);
}

function splitCsvLine(line, delimiter) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses an MT940 bank statement into normalized transactions.
 *
 * @param {string} text
 * @returns {Array<{ date: string, amount: number, direction: 'in'|'out', counterparty: string, title: string }>}
 */
export function parseMt940Statement(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const txs = [];
  let current = null;

  for (const line of lines) {
    if (line.startsWith(':61:')) {
      if (current) txs.push(current);
      const body = line.slice(4);
      const m = body.match(/^(\d{6})(?:\d{4})?([CD])(\d+,\d*|\d+)/i);
      const date = m ? normalizeDate(m[1]) : '';
      const dir = m && m[2].toUpperCase() === 'D' ? 'out' : 'in';
      const amt = m ? parseAmount(m[3]) : 0;
      current = {
        date,
        amount: dir === 'out' ? -Math.abs(amt) : Math.abs(amt),
        direction: dir,
        counterparty: '',
        title: ''
      };
    } else if (line.startsWith(':86:') && current) {
      current.title = line.slice(4).trim();
    } else if (current && !line.startsWith(':')) {
      current.title = `${current.title} ${line.trim()}`.trim();
    }
  }
  if (current) txs.push(current);
  return txs.filter(t => Math.abs(t.amount) > 0);
}

/**
 * Parses a CSV or MT940 bank statement text into normalized transactions.
 *
 * @param {string} text
 * @returns {Array<{ date: string, amount: number, direction: 'in'|'out', counterparty: string, title: string }>}
 */
export function parseBankStatement(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  if (raw.includes(':61:') && raw.includes(':86:')) {
    return parseMt940Statement(raw);
  }

  const lines = raw.replace(/\r\n/g, '\n').split('\n').filter(l => l.trim());
  if (lines.length < 2) return [];

  // Detect header row (skip mBank/ING preamble metadata lines)
  let headerIdx = lines.findIndex(l =>
    /(data|date)/i.test(l) && /(kwota|amount|warto|obci|uznani)/i.test(l)
  );
  if (headerIdx === -1) headerIdx = 0;

  const headerLine = lines[headerIdx];
  const delimiter = (headerLine.match(/;/g) || []).length >= (headerLine.match(/,/g) || []).length ? ';' : ',';
  const headers = splitCsvLine(headerLine, delimiter).map(h =>
    h.toLowerCase().replace(/^["#]+|["]+$/g, '').trim()
  );

  const findCol = (patterns) => headers.findIndex(h => patterns.some(p => h.includes(p)));
  const dateCol = findCol(['data operacji', 'data księgowania', 'data waluty', 'date', 'started date', 'data']);
  const amountCol = findCol(['kwota', 'amount', 'wartość', 'wartosc']);
  const titleCol = findCol(['tytuł', 'tytul', 'opis operacji', 'opis', 'title', 'description', 'szczegóły']);
  const partyCol = findCol(['nadawca/odbiorca', 'nadawca', 'odbiorca', 'kontrahent', 'counterparty', 'nazwa']);

  if (amountCol === -1) return [];

  const txs = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length <= amountCol) continue;
    const amt = parseAmount(cols[amountCol]);
    if (!amt) continue;
    txs.push({
      date: dateCol >= 0 ? normalizeDate(cols[dateCol]) : '',
      amount: amt,
      direction: amt >= 0 ? 'in' : 'out',
      counterparty: partyCol >= 0 ? String(cols[partyCol] || '').replace(/^"|"$/g, '').trim() : '',
      title: titleCol >= 0 ? String(cols[titleCol] || '').replace(/^"|"$/g, '').trim() : ''
    });
  }
  return txs;
}

/**
 * Matches parsed bank transactions against unpaid Sales Invoices and Expenses.
 *
 * @param {Array} transactions
 * @param {Array} invoices
 * @param {Array} expenses
 * @returns {{ matchedSales: Array, matchedExpenses: Array, unmatchedTransactions: Array }}
 */
export function reconcileBankTransactions(transactions = [], invoices = [], expenses = []) {
  const matchedSales = [];
  const matchedExpenses = [];
  const unmatchedTransactions = [];
  const usedInvNums = new Set();
  const usedExpIds = new Set();

  for (const tx of transactions) {
    const absAmt = Math.abs(tx.amount);
    const haystack = `${tx.title} ${tx.counterparty}`.toUpperCase();

    if (tx.direction === 'in') {
      const match = invoices.find(inv => {
        if (inv.isPaid || usedInvNums.has(inv.invoiceNumber)) return false;
        const gross = Number(inv.summaryPln?.gross ?? inv.summary?.gross ?? 0);
        const amountMatch = Math.abs(gross - absAmt) <= 0.05;
        if (!amountMatch) return false;
        const invNum = String(inv.invoiceNumber || '').toUpperCase();
        const buyerName = String(inv.buyer?.name || '').toUpperCase().split(/\s+/)[0];
        return (invNum && haystack.includes(invNum)) || (buyerName && buyerName.length >= 3 && haystack.includes(buyerName));
      }) || invoices.find(inv => {
        if (inv.isPaid || usedInvNums.has(inv.invoiceNumber)) return false;
        const gross = Number(inv.summaryPln?.gross ?? inv.summary?.gross ?? 0);
        return gross > 0 && Math.abs(gross - absAmt) <= 0.02;
      });

      if (match) {
        usedInvNums.add(match.invoiceNumber);
        matchedSales.push({ transaction: tx, invoice: match });
        continue;
      }
    } else {
      const match = expenses.find(exp => {
        const key = exp.filename || exp.invoiceNumber;
        if (exp.isPaid || exp.ksefPaidLocked || usedExpIds.has(key)) return false;
        const gross = Number(exp.grossAmount ?? exp.gross_pln ?? exp.gross_val ?? 0);
        const amountMatch = Math.abs(gross - absAmt) <= 0.05;
        if (!amountMatch) return false;
        const expNum = String(exp.invoiceNumber || '').toUpperCase();
        const seller = String(exp.sellerName || exp.vendor || '').toUpperCase().split(/\s+/)[0];
        return (expNum && haystack.includes(expNum)) || (seller && seller.length >= 3 && haystack.includes(seller));
      });

      if (match) {
        usedExpIds.add(match.filename || match.invoiceNumber);
        matchedExpenses.push({ transaction: tx, expense: match });
        continue;
      }
    }

    unmatchedTransactions.push(tx);
  }

  return { matchedSales, matchedExpenses, unmatchedTransactions };
}
