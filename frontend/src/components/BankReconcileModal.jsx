import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Upload, CheckCircle2, FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { parseBankStatement, reconcileBankTransactions } from '../utils/bankStatementParser';

export default function BankReconcileModal({ isOpen, onClose, invoices = [], expenses = [], onApplyReconciliation, lang = 'en' }) {
  const [result, setResult] = useState(null);
  const [fileName, setFileName] = useState('');
  const isEn = lang === 'en';

  if (!isOpen) return null;

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    const txs = parseBankStatement(text);
    const reconciled = reconcileBankTransactions(txs, invoices, expenses);
    setResult({ totalTxs: txs.length, ...reconciled });
  };

  const handleConfirm = () => {
    if (!result) return;
    onApplyReconciliation(result);
    toast.success(isEn
      ? `Matched ${result.matchedSales.length} sales & ${result.matchedExpenses.length} expenses as paid!`
      : `Rozliczono ${result.matchedSales.length} faktur sprzedaży i ${result.matchedExpenses.length} kosztów!`);
    setResult(null);
    setFileName('');
    onClose();
  };

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 99999, backgroundColor: 'rgba(9, 11, 17, 0.82)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={onClose}>
      <div className="modal-card" style={{ width: '100%', maxWidth: '620px', maxHeight: '85vh', overflowY: 'auto', padding: '1.5rem', borderRadius: '16px', backgroundColor: 'hsl(var(--bg-surface))', color: 'hsl(var(--text-primary))', border: '1px solid hsla(var(--text-primary) / 0.12)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.65)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <FileSpreadsheet size={18} color="#10b981" />
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
              {isEn ? 'Bank Statement Auto-Reconciliation (CSV / MT940)' : 'Import wyciągu bankowego i automatyczne rozliczanie (CSV / MT940)'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="modal-close-btn" aria-label={isEn ? 'Close' : 'Zamknij'}><X size={18} /></button>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.45rem', padding: '1.25rem', border: '2px dashed hsla(var(--text-primary) / 0.2)', borderRadius: '12px', cursor: 'pointer', marginBottom: '1rem' }}>
          <Upload size={22} color="#3b82f6" />
          <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{fileName || (isEn ? 'Choose mBank / ING / PKO / Revolut CSV or MT940 file' : 'Wybierz plik CSV lub MT940 z banku')}</span>
          <input type="file" accept=".csv,.txt,.sta,.mt940" onChange={handleFile} style={{ display: 'none' }} />
        </label>

        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.84rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
              <div style={{ padding: '0.65rem', borderRadius: '8px', background: 'rgba(16,185,129,0.12)' }}>
                <div style={{ fontSize: '0.72rem', opacity: 0.8 }}>{isEn ? 'Sales Matched' : 'Opłacone sprzedaże'}</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#10b981' }}>{result.matchedSales.length}</div>
              </div>
              <div style={{ padding: '0.65rem', borderRadius: '8px', background: 'rgba(59,130,246,0.12)' }}>
                <div style={{ fontSize: '0.72rem', opacity: 0.8 }}>{isEn ? 'Costs Matched' : 'Opłacone koszty'}</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#3b82f6' }}>{result.matchedExpenses.length}</div>
              </div>
              <div style={{ padding: '0.65rem', borderRadius: '8px', background: 'hsla(var(--text-primary) / 0.06)' }}>
                <div style={{ fontSize: '0.72rem', opacity: 0.8 }}>{isEn ? 'Unmatched Txs' : 'Niedopasowane'}</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800 }}>{result.unmatchedTransactions.length}</div>
              </div>
            </div>

            {(result.matchedSales.length > 0 || result.matchedExpenses.length > 0) ? (
              <button type="button" onClick={handleConfirm} className="btn btn-primary" style={{ padding: '0.65rem 1rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem' }}>
                <CheckCircle2 size={16} />
                {isEn ? 'Mark Matched Invoices & Expenses as Paid' : 'Oznacz dopasowane faktury i koszty jako opłacone'}
              </button>
            ) : (
              <p style={{ margin: 0, color: 'hsl(var(--text-secondary))' }}>
                {isEn ? 'No unpaid invoices or expenses matched the transactions in this statement.' : 'Brak nowych nieopłaconych dokumentów pasujących do wyciągu.'}
              </p>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
