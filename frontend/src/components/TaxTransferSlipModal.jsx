import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Copy, Check, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { buildFiscalTransferDetails, generatePolishBankQrDataUrl } from '../utils/polishTransferQr';
import { useEscapeKey } from '../utils/useEscapeKey';

export default function TaxTransferSlipModal({ isOpen, onClose, type = 'vat', amountPln = 0, monthStr = '2026-01', settings = {}, lang = 'en', footer = null }) {
  useEscapeKey(isOpen, onClose);
  const [qrUrl, setQrUrl] = useState('');
  const [copiedField, setCopiedField] = useState('');
  const isEn = lang === 'en';

  const details = buildFiscalTransferDetails({ type, amountPln, monthStr, settings });

  useEffect(() => {
    let mounted = true;
    if (isOpen && details.nrb26 && details.amountPln > 0) {
      generatePolishBankQrDataUrl({
        nrb26: details.nrb26,
        amountPln: details.amountPln,
        recipientName: details.recipientName,
        title: details.title
      }).then(url => {
        if (mounted) setQrUrl(url);
      }).catch(() => {});
    } else {
      setQrUrl('');
    }
    return () => { mounted = false; };
  }, [isOpen, details.nrb26, details.amountPln, details.recipientName, details.title]);

  if (!isOpen) return null;

  const copyText = (key, value) => {
    navigator.clipboard.writeText(String(value));
    setCopiedField(key);
    toast.success(isEn ? 'Copied to clipboard' : 'Skopiowano do schowka');
    setTimeout(() => setCopiedField(''), 1800);
  };

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 99999, backgroundColor: 'rgba(9, 11, 17, 0.82)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label={details.label} style={{ width: '100%', maxWidth: '460px', padding: '1.5rem', borderRadius: '16px', backgroundColor: 'hsl(var(--bg-surface))', color: 'hsl(var(--text-primary))', border: '1px solid hsla(var(--text-primary) / 0.12)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.65)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <QrCode size={18} color="#3b82f6" />
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>{details.label} — {monthStr}</h3>
          </div>
          <button type="button" onClick={onClose} className="modal-close-btn" aria-label={isEn ? 'Close' : 'Zamknij'}><X size={18} /></button>
        </div>

        {qrUrl && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '1rem', background: '#ffffff', borderRadius: '12px', marginBottom: '1rem' }}>
            <img src={qrUrl} alt="Polish Bank Transfer QR" style={{ width: '170px', height: '170px' }} />
            <span style={{ fontSize: '0.72rem', color: '#475569', marginTop: '0.4rem', fontWeight: 600 }}>
              {isEn ? 'Scan in mBank / PKO / ING / Santander / Millennium app' : 'Zeskanuj w aplikacji banku (standard ZBP)'}
            </span>
            {details.amountPln > 9999.99 && (
              <span style={{ fontSize: '0.72rem', color: '#b45309', marginTop: '0.3rem', fontWeight: 600, textAlign: 'center' }}>
                {isEn ? 'Bank QR codes hold up to 9 999,99 zł: type the amount in your bank app.' : 'Kod QR banku obsługuje do 9 999,99 zł: wpisz kwotę ręcznie w aplikacji banku.'}
              </span>
            )}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.84rem' }}>
          {[
            { k: 'nrb', lbl: isEn ? 'Account (NRB)' : 'Numer rachunku', val: details.formattedNrb || details.nrb26, copyVal: details.nrb26 },
            { k: 'amt', lbl: isEn ? 'Amount (PLN)' : 'Kwota do zapłaty', val: `${details.amountPln.toFixed(2)} PLN`, copyVal: details.amountPln.toFixed(2) },
            { k: 'title', lbl: isEn ? 'Transfer Title / Symbol' : 'Tytuł przelewu / Symbol', val: details.title, copyVal: details.title },
            { k: 'due', lbl: isEn ? 'Statutory Deadline' : 'Termin płatności', val: `${details.dueDay}. ${isEn ? 'day of following month' : 'dzień następnego miesiąca'}`, copyVal: null }
          ].map(row => (
            <div key={row.k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', padding: '0.55rem 0.75rem', borderRadius: '8px', background: 'hsla(var(--text-primary) / 0.04)', border: '1px solid hsla(var(--text-primary) / 0.08)' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-secondary))' }}>{row.lbl}</div>
                <div style={{ fontWeight: 600, fontFamily: row.k === 'nrb' ? 'monospace' : 'inherit', wordBreak: 'break-all' }}>{row.val}</div>
              </div>
              {row.copyVal && (
                <button type="button" onClick={() => copyText(row.k, row.copyVal)} className="btn btn-secondary" style={{ padding: '0.35rem 0.55rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}>
                  {copiedField === row.k ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
                </button>
              )}
            </div>
          ))}
        </div>
        {footer}
      </div>
    </div>,
    document.body
  );
}
