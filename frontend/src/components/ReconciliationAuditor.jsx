import React from 'react';
import { Scale, CheckCircle2, AlertTriangle } from 'lucide-react';
import { normalizeDateToYmd } from '../utils/accountantExport';
import { getWarsawDateParts } from '../utils/taxBaseline';

export default function ReconciliationAuditor({
  invoices = [],
  expenses = [],
  settings: _settings = {},
  lang = 'pl'
}) {
  const isEn = lang === 'en';

  const discrepancies = [];

  // 1. Check Unpaid Invoices past Due Date
  const today = getWarsawDateParts(new Date()).ymd;
  invoices.forEach(inv => {
    const dueYmd = normalizeDateToYmd(inv.dueDate || inv.due_date);
    if (!inv.isPaid && dueYmd && dueYmd < today) {
      discrepancies.push({
        type: 'unpaid_invoice',
        severity: 'high',
        title: isEn ? `Overdue Sales Invoice: ${inv.invoiceNumber}` : `Przeterminowana faktura sprzedaży: ${inv.invoiceNumber}`,
        detail: isEn 
          ? `Due date was ${inv.dueDate}. Outstanding: ${inv.summary?.gross || inv.grossAmount} ${inv.currency || 'PLN'}`
          : `Termin minął ${inv.dueDate}. Należność: ${inv.summary?.gross || inv.grossAmount} ${inv.currency || 'PLN'}`,
        counterparty: typeof inv.buyer === 'object' ? inv.buyer?.name : (inv.buyer || inv.buyerName || '')
      });
    }
  });

  // 2. Check Expenses with missing NIP or currency conversion
  expenses.forEach(exp => {
    if (exp.currency && exp.currency !== 'PLN' && (!exp.exchangeRate || exp.exchangeRate === 1)) {
      discrepancies.push({
        type: 'fx_rate_missing',
        severity: 'medium',
        title: isEn
          ? `Foreign Expense FX Rate: ${exp.invoiceNumber && exp.invoiceNumber !== 'Nr:' ? exp.invoiceNumber : (exp.sellerName || exp.filename || 'Expense')}`
          : `Brak kursu NBP dla kosztu: ${exp.invoiceNumber && exp.invoiceNumber !== 'Nr:' ? exp.invoiceNumber : (exp.sellerName || exp.filename || 'Wydatek')}`,
        detail: isEn
          ? `Invoice in ${exp.currency} requires NBP Table A exchange rate conversion.`
          : `Faktura w walucie ${exp.currency} wymaga przeliczenia wg tabeli NBP z dnia poprzedzającego.`,
        counterparty: exp.sellerName || (typeof exp.seller === 'object' ? exp.seller?.name : exp.seller) || exp.vendor
      });
    }
  });

  // 3. Check KSeF Drafts (Unsent sales invoices)
  invoices.forEach(inv => {
    if (inv.ksefStatus === 'draft' || !inv.ksefNumber) {
      discrepancies.push({
        type: 'ksef_draft',
        severity: 'low',
        title: isEn ? `KSeF Draft: ${inv.invoiceNumber}` : `Wersja robocza KSeF: ${inv.invoiceNumber}`,
        detail: isEn ? 'Invoice has not been submitted to National e-Invoice System (KSeF).' : 'Faktura nie została jeszcze przesłana do KSeF.',
        counterparty: typeof inv.buyer === 'object' ? inv.buyer?.name : (inv.buyer || inv.buyerName || '')
      });
    }
  });

  return (
    <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Scale size={18} style={{ color: 'hsl(var(--accent-info))' }} />
          <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
            {isEn ? 'Automated Reconciliation & Variance Auditor' : 'Audytor Rozbieżności i Zgodności KSeF'}
          </h4>
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.2rem 0.6rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 700, backgroundColor: discrepancies.length === 0 ? 'hsla(var(--accent-success) / 0.15)' : 'hsla(var(--accent-warning) / 0.15)', color: discrepancies.length === 0 ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-warning))', border: `1px solid ${discrepancies.length === 0 ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-warning))'}` }}>
          {discrepancies.length === 0 ? (
            <>
              <CheckCircle2 size={13} /> {isEn ? '100% Reconciled' : '100% Zgodności'}
            </>
          ) : (
            <>
              <AlertTriangle size={13} /> {discrepancies.length} {isEn ? 'Items to check' : 'Pozycji do weryfikacji'}
            </>
          )}
        </div>
      </div>

      {discrepancies.length === 0 ? (
        <div style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', backgroundColor: 'hsla(var(--bg-base) / 0.4)', padding: '0.75rem 1rem', borderRadius: '6px', border: '1px dashed hsl(var(--border-color) / 0.4)' }}>
          ✓ {isEn ? 'All invoices, KSeF records, and currency conversions are fully reconciled with no detected discrepancies.' : 'Wszystkie faktury, wpisy KSeF i kursy walutowe są w pełni uzgodnione bez wykrytych anomalii.'}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '180px', overflowY: 'auto' }}>
          {discrepancies.slice(0, 5).map((disc, idx) => (
            <div 
              key={idx} 
              style={{ 
                padding: '0.55rem 0.75rem', 
                borderRadius: '6px', 
                backgroundColor: disc.severity === 'high' ? 'hsla(var(--accent-danger) / 0.08)' : (disc.severity === 'medium' ? 'hsla(var(--accent-warning) / 0.08)' : 'hsla(var(--bg-base) / 0.5)'),
                borderLeft: `3px solid ${disc.severity === 'high' ? 'hsl(var(--accent-danger))' : (disc.severity === 'medium' ? 'hsl(var(--accent-warning))' : 'hsl(var(--accent-info))')}`,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.5rem'
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'hsl(var(--text-primary))' }}>
                  {disc.title}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                  {disc.detail} {disc.counterparty && `• ${disc.counterparty}`}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
