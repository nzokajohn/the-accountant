import { getWarsawDateParts } from './taxBaseline';
// Month helpers shared by the document viewers (YYYY-MM keys, localized labels)
export const docMonthKey = (dateStr) => String(dateStr || '').trim().slice(0, 7);
export const buildMonthPeriods = (docs, dateOf, lang) => {
  const keys = [...new Set(docs.map(d => docMonthKey(dateOf(d))).filter(k => /^\d{4}-\d{2}$/.test(k)))].sort().reverse();
  return keys.map(k => {
    const [y, m] = k.split('-').map(Number);
    const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(lang === 'pl' ? 'pl-PL' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return { value: k, label: label.charAt(0).toUpperCase() + label.slice(1) };
  });
};

// Payment status chip for the document list (Warsaw "today" decides overdue)
export const docPaymentStatus = (doc, lang) => {
  const pl = lang === 'pl';
  if (doc?.isPaid) return { label: pl ? 'Opłacona' : 'Paid', tone: 'success' };
  const due = String(doc?.dueDate || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(due) && due < getWarsawDateParts(new Date()).ymd) return { label: pl ? 'Po terminie' : 'Overdue', tone: 'danger' };
  return { label: pl ? 'Do zapłaty' : 'Unpaid', tone: 'warning' };
};
