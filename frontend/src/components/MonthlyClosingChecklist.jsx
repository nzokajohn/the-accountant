import React, { useState } from 'react';
import { CheckCircle2, Circle, AlertCircle, FileSpreadsheet, Package, Mail, Sparkles } from 'lucide-react';
import { exportMonthAccountantZip, emailMonthAccountantZip } from '../utils/accountantExport';
import { runHandoffPreflight } from '../utils/handoffPreflight';
import { isObligationSettled, getWarsawDateParts } from '../utils/taxBaseline';

export default function MonthlyClosingChecklist({
  monthStr, // e.g. "2026-08"
  monthName,
  invoices = [],
  expenses = [],
  settlementData = {},
  paymentStatuses = {},
  settings = {},
  onSaveSettings = null,
  lang = 'pl',
  toast = null
}) {
  const isEn = lang === 'en';

  const normalizeDateToYmd = (dStr) => {
    if (!dStr) return '';
    const p = String(dStr).split('T')[0].split('-');
    return p.length === 3 ? (p[0].length === 4 ? `${p[0]}-${p[1]}-${p[2]}` : `${p[2]}-${p[1]}-${p[0]}`) : '';
  };

  const monthInvs = invoices.filter(inv => normalizeDateToYmd(inv.saleDate || inv.issueDate).startsWith(monthStr));
  const monthExps = expenses.filter(exp => normalizeDateToYmd(exp.issueDate).startsWith(monthStr));

  const hasSales = monthInvs.length > 0;
  const hasExpenses = monthExps.length > 0;
  const mergedSettings = {
    ...settings,
    paidStatus: paymentStatuses || settings?.paidStatus || {}
  };
  const zusPaid = isObligationSettled(monthStr, 'zus', mergedSettings, { amount: settlementData?.zus });
  const vatPaid = isObligationSettled(monthStr, 'vat', mergedSettings, { amount: settlementData?.vatToPay });
  const pitPaid = isObligationSettled(monthStr, 'pit', mergedSettings, { amount: settlementData?.pit });

  const checklist = [
    {
      title: isEn ? 'KSeF Sales Invoices' : 'Faktury Sprzedaży (KSeF)',
      desc: isEn ? `${monthInvs.length} sales invoices registered` : `${monthInvs.length} faktur przychodowych`,
      done: hasSales,
      warn: !hasSales
    },
    {
      title: isEn ? 'Cost Invoices & Receipts' : 'Faktury Kosztowe i Rachunki',
      desc: isEn ? `${monthExps.length} expense documents recorded` : `${monthExps.length} dokumentów kosztowych`,
      done: hasExpenses,
      warn: !hasExpenses
    },
    {
      title: isEn ? 'ZUS DRA Social & Health' : 'Składki ZUS DRA & Zdrowotna',
      desc: zusPaid ? (isEn ? 'Settled / Paid' : 'Rozliczone / Opłacone') : (isEn ? 'Payment pending' : 'Do opłacenia do 20. dnia m-ca'),
      done: zusPaid,
      warn: !zusPaid && settlementData.zus > 0
    },
    {
      title: isEn ? 'VAT-7 / JPK_V7M' : 'Podatek VAT (JPK_V7M)',
      desc: vatPaid ? (isEn ? 'Settled / No VAT due' : 'Rozliczony / Brak należności') : (isEn ? 'VAT due' : 'Do zapłaty do 25. dnia m-ca'),
      done: vatPaid,
      warn: !vatPaid && settlementData.vatToPay > 0
    },
    {
      title: isEn ? 'PIT Advance Tax' : 'Zaliczka PIT',
      desc: pitPaid ? (isEn ? 'Settled / No tax due' : 'Rozliczona / Brak należności') : (isEn ? 'PIT due' : 'Do zapłaty do 20. dnia m-ca'),
      done: pitPaid,
      warn: !pitPaid && settlementData.pit > 0
    }
  ];

  const completedCount = checklist.filter(c => c.done).length;
  const progressPct = Math.round((completedCount / checklist.length) * 100);

  return (
    <div style={{ backgroundColor: 'hsla(var(--bg-panel) / 0.35)', padding: '1rem 1.25rem', borderRadius: '8px', border: '1px solid hsl(var(--border-color) / 0.4)', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div>
          <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'hsl(var(--text-primary))', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <FileSpreadsheet size={15} style={{ color: 'hsl(var(--accent-info))' }} />
            {isEn ? `Monthly Tax Closing Checklist: ${monthName}` : `Lista Kontrolna Zamknięcia Miesiąca: ${monthName}`}
          </h4>
          <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
            {isEn ? `${completedCount} of ${checklist.length} closing criteria fulfilled (${progressPct}%)` : `Spełniono ${completedCount} z ${checklist.length} kryteriów zamknięcia (${progressPct}%)`}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <button 
            className="btn btn-primary glow-primary" 
            style={{ padding: '0.3rem 0.75rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer', border: 'none' }}
            onClick={() => exportMonthAccountantZip({
              monthStr,
              invoices,
              expenses,
              settings,
              lang,
              toast
            })}
            title={isEn ? 'Export complete accountant pack (ZIP + CSV)' : 'Pobierz kompletną paczkę dla księgowej (ZIP + CSV)'}
          >
            <Package size={13} /> {isEn ? 'Export Accountant Pack (ZIP)' : 'Pobierz Paczkę (ZIP)'}
          </button>
          <button
            className="btn btn-secondary"
            style={{ padding: '0.3rem 0.75rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer', border: '1px solid hsla(var(--accent-primary) / 0.35)', color: 'hsl(var(--accent-primary))' }}
            onClick={() => emailMonthAccountantZip({
              monthStr,
              invoices,
              expenses,
              settings,
              lang,
              toast,
              onSaveAccountantEmail: (savedEmail) => {
                if (typeof onSaveSettings === 'function') {
                  onSaveSettings({ ...settings, accountantEmail: savedEmail });
                }
              }
            })}
            title={isEn
              ? `Email ${monthStr} ZIP pack directly to ${settings?.accountantName || settings?.accountantContact || 'Accountant'}${settings?.accountantEmail ? ` (${settings.accountantEmail})` : ''}`
              : `Wyślij paczkę ZIP za ${monthStr} bezpośrednio na e-mail: ${settings?.accountantName || settings?.accountantContact || 'Księgowy'}${settings?.accountantEmail ? ` (${settings.accountantEmail})` : ''}`}
          >
            <Mail size={13} /> {isEn ? 'Email ZIP' : 'Wyślij ZIP na e-mail'}
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.6rem' }}>
        {checklist.map((item, idx) => (
          <div 
            key={idx} 
            style={{ 
              display: 'flex', 
              alignItems: 'flex-start', 
              gap: '0.5rem', 
              padding: '0.5rem 0.65rem', 
              borderRadius: '6px', 
              backgroundColor: item.done ? 'hsla(var(--accent-success) / 0.08)' : (item.warn ? 'hsla(var(--accent-warning) / 0.08)' : 'hsla(var(--bg-base) / 0.5)'),
              border: `1px solid ${item.done ? 'hsla(var(--accent-success) / 0.25)' : (item.warn ? 'hsla(var(--accent-warning) / 0.25)' : 'hsl(var(--border-color) / 0.3)')}`
            }}
          >
            {item.done ? (
              <CheckCircle2 size={16} style={{ color: 'hsl(var(--accent-success))', flexShrink: 0, marginTop: '0.1rem' }} />
            ) : item.warn ? (
              <AlertCircle size={16} style={{ color: 'hsl(var(--accent-warning))', flexShrink: 0, marginTop: '0.1rem' }} />
            ) : (
              <Circle size={16} style={{ color: 'hsl(var(--text-muted))', flexShrink: 0, marginTop: '0.1rem' }} />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'hsl(var(--text-primary))', lineHeight: 1.2 }}>
                {item.title}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {item.desc}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Accounting Skills & Guardrails Strip */}
      {(() => {
        const [skillNote, setSkillNote] = useState(null);
        const todayYmd = getWarsawDateParts(new Date()).ymd;
        const overdueCount = monthInvs.filter(inv => !inv.isPaid && inv.dueDate && inv.dueDate < todayYmd).length;
        const missingFxCount = monthExps.filter(e => e.currency && e.currency !== 'PLN' && (!e.exchangeRate || Number(e.exchangeRate) === 1)).length;
        const preflight = runHandoffPreflight({ invoices: monthInvs, expenses: monthExps, settings, lang });

        const runSkill = (key) => {
          if (key === 'overdue') {
            setSkillNote(overdueCount > 0
              ? (isEn ? `${overdueCount} overdue invoice(s) found — use the PDF demand button in Invoices.` : `Znaleziono ${overdueCount} zaległych faktur — wygeneruj Wezwanie do zapłaty PDF w zakładce Faktury.`)
              : (isEn ? 'All sales invoices for this month are paid or within due date.' : 'Brak zaległych faktur w tym miesiącu.'));
          } else if (key === 'deductions') {
            const isRyczalt = (settings?.taxScheme || 'ryczalt') === 'ryczalt';
            setSkillNote(isRyczalt
              ? (isEn ? 'Ryczałt mode: expenses do not reduce PIT, but VAT-registered JDG still deducts VAT from B2B invoices with vendor NIP.' : 'Ryczałt: koszty nie obniżają PIT, ale czynny podatnik VAT nadal odlicza VAT z faktur B2B z NIP.')
              : (isEn ? `KPiR audit: ${missingFxCount} expense(s) missing NBP FX rate; ${monthExps.filter(e => e.category === 'Car').length} mixed-use vehicle doc(s) at 75% KUP.` : `Audyt KPiR: ${missingFxCount} koszt(y) bez kursu NBP; ${monthExps.filter(e => e.category === 'Car').length} dok. samochodowe (75% KUP).`));
          } else if (key === 'guardrails') {
            setSkillNote(preflight.status === 'ready'
              ? (isEn ? 'Guardrails passed: NIP, NBP FX rates, and JPK/KPiR fields look consistent.' : 'Kontrola OK: NIP, kursy NBP i dane JPK/KPiR są spójne.')
              : [...preflight.blockers, ...preflight.warnings].join(' | '));
          }
        };

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', paddingTop: '0.35rem', borderTop: '1px dashed hsl(var(--border-color) / 0.45)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'hsl(var(--text-muted))', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                <Sparkles size={12} /> {isEn ? 'Quick Audits:' : 'Szybkie Audyty:'}
              </span>
              <button type="button" className="btn btn-secondary" style={{ fontSize: '0.7rem', padding: '0.18rem 0.5rem' }} onClick={() => runSkill('overdue')}>
                {isEn ? `Overdue Check (${overdueCount})` : `Zaległości (${overdueCount})`}
              </button>
              <button type="button" className="btn btn-secondary" style={{ fontSize: '0.7rem', padding: '0.18rem 0.5rem' }} onClick={() => runSkill('deductions')}>
                {isEn ? 'Deduction Finder' : 'Audyt Kosztów / KUP'}
              </button>
              <button type="button" className="btn btn-secondary" style={{ fontSize: '0.7rem', padding: '0.18rem 0.5rem' }} onClick={() => runSkill('guardrails')}>
                {isEn ? 'JPK/KPiR Guardrails' : 'Walidacja JPK/KPiR'}
              </button>
            </div>
            {skillNote && (
              <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.08)', padding: '0.4rem 0.6rem', borderRadius: '6px' }}>
                {skillNote}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
