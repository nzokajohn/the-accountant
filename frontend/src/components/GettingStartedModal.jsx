import React from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  CheckCircle2,
  Circle,
  FileText,
  Receipt,
  FileSpreadsheet,
  LayoutDashboard,
  Settings as SettingsIcon,
  Contact,
  TrendingUp,
  ArrowRight,
  Compass
} from 'lucide-react';
import { useEscapeKey } from '../utils/useEscapeKey';

export default function GettingStartedModal({
  isOpen,
  onClose,
  onDismissForever,
  settings = {},
  invoices = [],
  expenses = [],
  onOpenKsef,
  onOpenSettings,
  onOpenInvoices,
  onOpenExpenses,
  onOpenTaxFilings,
  lang = 'en'
}) {
  const isPl = lang === 'pl';
  useEscapeKey(isOpen, onClose);

  if (!isOpen || typeof document === 'undefined') return null;

  const hasCompanyProfile = Boolean(String(settings?.nip || '').replace(/\D/g, '').length === 10 && settings?.taxScheme);
  const hasKsefConnected = Boolean(settings?.ksefConnected || settings?.ksefSessionActive || (settings?.ksefToken && String(settings.ksefToken).trim()));
  const hasDocuments = (Array.isArray(invoices) && invoices.length > 0) || (Array.isArray(expenses) && expenses.length > 0);
  const hasTaxOffice = Boolean(String(settings?.taxOffice || '').trim() && String(settings?.taxMicroaccount || '').trim());

  const steps = [
    {
      id: 'profile',
      done: hasCompanyProfile,
      title: isPl ? '1. Sprawdź dane firmy i formę opodatkowania' : '1. Verify company & tax profile',
      desc: isPl
        ? 'Twoje dane z CEIDG, forma opodatkowania (Ryczałt / Liniowy / Skala) i ZUS są w Ustawieniach (ikona koła zębatego na dole lewego menu).'
        : 'Your CEIDG profile, tax scheme (Ryczałt / Flat / Scale), and ZUS settings live in Settings (gear icon at bottom of left menu).',
      actions: [
        {
          label: isPl ? 'Otwórz Ustawienia' : 'Open Settings',
          variant: 'secondary',
          onClick: () => { onClose(); onOpenSettings?.(); }
        }
      ]
    },
    {
      id: 'ksef',
      done: hasKsefConnected,
      title: isPl ? '2. Połącz KSeF 2.0 przez Profil Zaufany (pobierz faktury)' : '2. Connect KSeF 2.0 via Profil Zaufany (pull invoices)',
      desc: isPl
        ? 'Kliknij poniżej, pobierz plik XML wyzwania, podpisz bezpłatnie na podpis.gov.pl i wgraj w ciągu 10 minut — system automatycznie pobierze Twoje faktury sprzedażowe i kosztowe.'
        : 'Click below, download the challenge XML, sign free at podpis.gov.pl, and upload within 10 minutes — your sales and cost e-invoices will sync automatically.',
      actions: [
        {
          label: hasKsefConnected
            ? (isPl ? 'KSeF połączony' : 'KSeF Connected')
            : (isPl ? 'Połącz z KSeF (3 kroki)' : 'Connect KSeF (3 steps)'),
          variant: hasKsefConnected ? 'secondary' : 'primary',
          onClick: () => { onClose(); onOpenKsef?.(); }
        }
      ]
    },
    {
      id: 'docs',
      done: hasDocuments,
      title: isPl ? '3. Wystawiaj faktury i dodawaj koszty spoza KSeF' : '3. Issue sales invoices & log non-KSeF costs',
      desc: isPl
        ? 'W lewym menu wybierz Faktury (wystawianie FA(3) i PDF) lub Koszty (ręczne dodawanie faktur zagranicznych i paragonów spoza KSeF).'
        : 'Use Invoices in the left menu to issue FA(3) invoices & PDFs, or Expenses to manually log foreign invoices and non-KSeF receipts.',
      actions: [
        {
          label: isPl ? 'Wystaw fakturę' : 'Issue Invoice',
          variant: 'secondary',
          onClick: () => { onClose(); onOpenInvoices?.(); }
        },
        {
          label: isPl ? 'Dodaj koszt' : 'Add Expense',
          variant: 'secondary',
          onClick: () => { onClose(); onOpenExpenses?.(); }
        }
      ]
    },
    {
      id: 'filings',
      done: hasTaxOffice && hasDocuments,
      title: isPl ? '4. Sprawdzaj podatki, ZUS i paczkę dla księgowego' : '4. Review monthly taxes, ZUS & Accountant ZIP Pack',
      desc: isPl
        ? 'Pulpit pokazuje kwoty PIT, VAT i ZUS na bieżąco, a Deklaracje podatkowe generują JPK_V7M, ZUS DRA, PIT roczny oraz gotową paczkę ZIP.'
        : 'Dashboard tracks live PIT, VAT & ZUS obligations, while Tax Filings generates JPK_V7M, ZUS DRA, annual PIT, and your Accountant ZIP Pack.',
      actions: [
        {
          label: isPl ? 'Otwórz Deklaracje' : 'Open Tax Filings',
          variant: 'secondary',
          onClick: () => { onClose(); onOpenTaxFilings?.(); }
        }
      ]
    }
  ];

  const completedCount = steps.filter(s => s.done).length;
  const pct = Math.round((completedCount / steps.length) * 100);

  const navMap = [
    { icon: LayoutDashboard, label: isPl ? 'Pulpit' : 'Dashboard', hint: isPl ? 'PIT, VAT, ZUS i wykresy' : 'PIT, VAT, ZUS & charts' },
    { icon: FileText, label: isPl ? 'Faktury' : 'Invoices', hint: isPl ? 'Sprzedaż FA(3) i PDF' : 'Sales FA(3) & PDFs' },
    { icon: Receipt, label: isPl ? 'Koszty' : 'Expenses', hint: isPl ? 'Faktury zakupowe' : 'Purchase invoices' },
    { icon: FileSpreadsheet, label: isPl ? 'Deklaracje' : 'Tax Filings', hint: isPl ? 'JPK_V7M, ZUS DRA, ZIP' : 'JPK_V7M, ZUS DRA, ZIP' },
    { icon: Contact, label: isPl ? 'Kontrahenci' : 'Partners', hint: isPl ? 'Baza firm i NIP' : 'Clients & vendors' },
    { icon: TrendingUp, label: isPl ? 'Optymalizator' : 'Optimizer', hint: isPl ? 'PIT/ZUS oraz IKE/IKZE' : 'PIT/ZUS & IKE/IKZE' },
    { icon: SettingsIcon, label: isPl ? 'Ustawienia' : 'Settings', hint: isPl ? 'Firma, KSeF, SMTP, ZUS' : 'Company, KSeF, SMTP, ZUS' }
  ];

  return createPortal(
    <div
      className="modal-overlay"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99990,
        backgroundColor: 'rgba(9, 11, 17, 0.72)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem'
      }}
    >
      <div
        className="modal-card glass-panel"
        role="dialog"
        aria-modal="true"
        aria-label={isPl ? 'Przewodnik startowy' : 'Quick Start Guide'}
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'hsl(var(--bg-surface))',
          color: 'hsl(var(--text-primary))',
          width: '100%',
          maxWidth: '680px',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: '18px',
          border: '1px solid hsla(var(--text-primary) / 0.14)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
          padding: '1.5rem',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.15rem'
        }}
      >
        <button
          type="button"
          className="modal-close-btn"
          onClick={onClose}
          aria-label={isPl ? 'Zamknij' : 'Close'}
          style={{ position: 'absolute', top: '1rem', right: '1rem' }}
        >
          <X size={18} />
        </button>

        {/* Header + Progress */}
        <div style={{ paddingRight: '2rem' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.73rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'hsl(var(--accent-primary))', marginBottom: '0.3rem' }}>
            <Compass size={14} />
            <span>{isPl ? 'Przewodnik startowy · Krok po kroku' : 'Quick Start Guide · Step by Step'}</span>
          </div>
          <h2 style={{ margin: '0 0 0.3rem 0', fontSize: '1.25rem', fontWeight: 700 }}>
            {isPl ? 'Co dalej? Skonfiguruj i pobierz swoje dane' : 'What to do next? Pull your data & start'}
          </h2>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
            {isPl
              ? 'Wszystkie zakładki znajdziesz w zawsze widocznym menu po lewej stronie (kliknij strzałkę › aby rozwinąć nazwy).'
              : 'All sections live in the always-visible left menu (click the › arrow to expand full labels anytime).'}
          </p>

          <div style={{ marginTop: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ flex: 1, height: '6px', borderRadius: '999px', backgroundColor: 'hsla(var(--text-primary) / 0.1)', overflow: 'hidden' }}>
              <div style={{
                width: `${pct}%`,
                height: '100%',
                borderRadius: '999px',
                backgroundColor: pct === 100 ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-primary))',
                transition: 'width 260ms ease'
              }} />
            </div>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'hsl(var(--text-secondary))', whiteSpace: 'nowrap' }}>
              {completedCount} / {steps.length} {isPl ? 'gotowe' : 'done'}
            </span>
          </div>
        </div>

        {/* Interactive Checklist */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {steps.map((s) => (
            <div
              key={s.id}
              style={{
                padding: '0.8rem 0.95rem',
                borderRadius: '12px',
                border: `1px solid ${s.done ? 'hsla(var(--accent-success) / 0.3)' : 'hsla(var(--text-primary) / 0.1)'}`,
                backgroundColor: s.done ? 'hsla(var(--accent-success) / 0.05)' : 'hsla(var(--text-primary) / 0.025)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.7rem'
              }}
            >
              <div style={{ marginTop: '2px', flexShrink: 0, color: s.done ? 'hsl(var(--accent-success))' : 'hsl(var(--text-muted))' }}>
                {s.done ? <CheckCircle2 size={18} /> : <Circle size={18} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>{s.title}</div>
                <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem', lineHeight: 1.45 }}>{s.desc}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.55rem' }}>
                  {s.actions.map((act, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`btn ${act.variant === 'primary' ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={act.onClick}
                      style={{ fontSize: '0.76rem', padding: '0.32rem 0.7rem', minHeight: '32px', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <span>{act.label}</span>
                      <ArrowRight size={13} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Where is What (Compact Left-Menu Map) */}
        <div style={{
          padding: '0.75rem 0.9rem',
          borderRadius: '12px',
          backgroundColor: 'hsla(var(--text-primary) / 0.03)',
          border: '1px solid hsla(var(--text-primary) / 0.08)'
        }}>
          <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'hsl(var(--text-muted))', marginBottom: '0.5rem' }}>
            {isPl ? 'Gdzie co jest w menu po lewej:' : 'Where everything is in the left menu:'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.45rem 0.75rem' }}>
            {navMap.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.76rem' }}>
                  <Icon size={14} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0 }} />
                  <strong style={{ color: 'hsl(var(--text-primary))' }}>{item.label}</strong>
                  <span style={{ color: 'hsl(var(--text-muted))', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>· {item.hint}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', paddingTop: '0.25rem' }}>
          <button
            type="button"
            onClick={onDismissForever}
            style={{
              background: 'none',
              border: 'none',
              padding: '0.25rem 0',
              fontSize: '0.78rem',
              color: 'hsl(var(--text-muted))',
              textDecoration: 'underline',
              cursor: 'pointer'
            }}
          >
            {isPl ? 'Nie pokazuj ponownie przy logowaniu' : "Don't show again on sign-in"}
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose} style={{ fontSize: '0.82rem', padding: '0.45rem 1.1rem' }}>
            {isPl ? 'Zaczynamy!' : 'Got it, let’s start'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
