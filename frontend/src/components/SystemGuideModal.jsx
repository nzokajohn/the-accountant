import React from 'react';
import { createPortal } from 'react-dom';
import { X, Calculator, Sparkles, ShieldCheck, CheckCircle2, Info, Layers } from 'lucide-react';
import { useEscapeKey } from '../utils/useEscapeKey';

export default function SystemGuideModal({ isOpen, onClose, onBackToPrivacy, lang = 'pl' }) {
  useEscapeKey(isOpen, onClose);
  const isPl = lang === 'pl';

  if (!isOpen || typeof document === 'undefined') return null;

  const featureGroups = isPl
    ? [
        {
          title: 'Fakturowanie i KSeF 2.0',
          items: [
            'Faktury VAT, bez VAT, Proforma, Korekty, VAT Marża oraz faktury cykliczne.',
            'Bezpośrednia wysyłka i odbiór faktur z KSeF (FA(3)) z obsługą załączników (protokoły, skany).',
            'Własne logo firmy, szablony PDF (PL/EN), kody GTU, procedury JPK i waluty z kursem NBP.'
          ]
        },
        {
          title: 'Podatki, JPK i ZUS',
          items: [
            'Automatyczne wyliczenia PIT-28 (Ryczałt), PIT-36 (Skala) i PIT-36L (Liniowy) oraz wspólnego PIT.',
            'Składki ZUS (Ulga na start, Preferencyjny, Mały ZUS Plus, Duży ZUS), składka zdrowotna i ZUS DRA / KEDU XML.',
            'Generowanie JPK_V7M(3), JPK_V7K(3), JPK_EWP(4), JPK_PKPIR(3), JPK_FA(4), VAT-UE oraz Paczki dla Księgowego (ZIP + kontrola kompletności).'
          ]
        },
        {
          title: 'Koszty, Bank i Kontrahenci',
          items: [
            'Ewidencja kosztów z automatycznym podziałem 75% KUP / 50% VAT dla samochodu oraz kontrolą limitu 15 000 PLN gotówki.',
            'Import wyciągów bankowych CSV (mBank, ING, PKO, Santander, Revolut) i MT940 z automatycznym parowaniem płatności.',
            'Pobieranie danych kontrahentów z CEIDG / GUS, weryfikacja Białej Listy MF i EU VIES z numerem konsultacji.'
          ]
        },
        {
          title: 'Dokumenty, EUREKA KIS i Powiadomienia',
          items: [
            'Gotowe PDF-y: Wezwanie do zapłaty (40/70/100 EUR), Protokół zdawczo-odbiorczy, Dowód wpłaty KP, UPL-1, ZUS RWS.',
            'Kody QR przelewów podatkowych ZBP, Mikrorachunek Podatkowy, NRS ZUS, e-Doręczenia (ADE) i przesuwanie terminów przez polskie święta.',
            'Wyszukiwarka 550 000+ interpretacji podatkowych KIS (MF EUREKA) oraz prognoza IKE / IKZE.'
          ]
        }
      ]
    : [
        {
          title: 'Invoicing & KSeF 2.0',
          items: [
            'VAT, VAT-exempt, Proforma, Correction, Margin VAT (VAT Marża), and recurring invoices.',
            'Direct KSeF 2.0 (FA(3)) dispatch & sync plus per-invoice document attachments (protocols, scans).',
            'Custom company logo, bilingual PDFs (PL/EN), GTU & JPK procedure codes, and NBP FX conversion.'
          ]
        },
        {
          title: 'Taxes, JPK & ZUS',
          items: [
            'Automated PIT-28 (Ryczałt), PIT-36 (Scale), PIT-36L (Flat), and Joint PIT calculations.',
            'ZUS schemes (Ulga na start, Preferential, Mały ZUS Plus, Full ZUS), health insurance, and ZUS DRA / KEDU XML.',
            'JPK_V7M(3), JPK_V7K(3), JPK_EWP(4), JPK_PKPIR(3), JPK_FA(4), VAT-UE, and Accountant ZIP pack with completeness check.'
          ]
        },
        {
          title: 'Expenses, Banking & Partners',
          items: [
            'Cost ledger with automatic 75% KUP / 50% VAT vehicle split and 15,000 PLN cash limit guardrails.',
            'Bank statement import (mBank, ING, PKO, Santander, Revolut CSV & MT940) with auto-reconciliation.',
            'One-click partner lookup via CEIDG / GUS, MF White List, and EU VIES with consultation audit numbers.'
          ]
        },
        {
          title: 'Documents, EUREKA KIS & Compliance',
          items: [
            'Instant PDFs: Overdue Payment Demand (40/70/100 EUR), Handover Protocol, KP Receipt, UPL-1, ZUS RWS.',
            'ZBP bank QR transfer slips, Mikrorachunek Podatkowy, ZUS NRS, e-Doręczenia (ADE), and Polish holiday deadline shifting.',
            'Live search across 550,000+ MF EUREKA KIS tax rulings plus 30-year IKE / IKZE wealth projection.'
          ]
        }
      ];

  const mathItems = isPl
    ? [
        'Wszystkie podatki PIT, składki ZUS, VAT, JPK XML, kursy NBP, Mikrorachunek Mod-97 oraz przesuwanie terminów ustawowych działają w 100% deterministycznie na podstawie polskich ustaw podatkowych.'
      ]
    : [
        'All PIT, ZUS, VAT, JPK XML schemas, NBP FX rates, Mod-97 Mikrorachunek math, and statutory holiday shifting run 100% deterministically under Polish statutory law.'
      ];

  const aiItems = isPl
    ? [
        'Przegląd oficjalnych interpretacji indywidualnych KIS (MF EUREKA) z podaniem sygnatur oraz regułowa kategoryzacja wydatków na podstawie opisów i kodów GTU.'
      ]
    : [
        'Official MF EUREKA KIS tax ruling search with exact reference signatures, plus deterministic rule-based expense categorization from invoice descriptions and GTU codes.'
      ];

  return createPortal(
    <div
      className="modal-overlay"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 100000, backgroundColor: 'rgba(9, 11, 17, 0.82)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={isPl ? 'O aplikacji The Accountant' : 'About The Accountant'}
        onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: '800px', maxHeight: '88vh', overflowY: 'auto', padding: '1.75rem', borderRadius: '16px', backgroundColor: 'hsl(var(--bg-surface))', color: 'hsl(var(--text-primary))', border: '1px solid hsla(var(--text-primary) / 0.12)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.65)', display: 'flex', flexDirection: 'column', gap: '1.1rem' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', paddingBottom: '0.9rem', borderBottom: '1px solid hsl(var(--border-color) / 0.6)' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.74rem', fontWeight: 700, color: 'hsl(var(--accent-primary))', marginBottom: '0.25rem' }}>
              <Info size={14} /> {isPl ? 'O APLIKACJI • THE ACCOUNTANT' : 'ABOUT • THE ACCOUNTANT'}
            </div>
            <h3 style={{ margin: 0, fontSize: '1.22rem', fontWeight: 700 }}>
              {isPl ? 'Wszystko dla polskiej JDG w jednym systemie' : 'Everything Your Polish JDG Needs in One Place'}
            </h3>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
              {isPl
                ? 'Przegląd funkcji aplikacji na co dzień oraz zasady działania obliczeń ustawowych i rejestrów.'
                : 'Overview of day-to-day JDG features followed by how deterministic tax math and official registries work.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="modal-close-btn" aria-label={isPl ? 'Zamknij' : 'Close'}>
            <X size={18} />
          </button>
        </div>

        {/* Features First */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', paddingBottom: '1rem', borderBottom: '1px solid hsl(var(--border-color) / 0.6)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.92rem', color: 'hsl(var(--text-primary))' }}>
            <Layers size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
            {isPl ? 'Funkcje i możliwości systemu' : 'Platform Features & Capabilities'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
            {featureGroups.map((group) => (
              <div key={group.title} style={{ display: 'flex', flexDirection: 'column', gap: '0.38rem' }}>
                <div style={{ fontSize: '0.83rem', fontWeight: 700, color: 'hsl(var(--accent-primary))' }}>
                  {group.title}
                </div>
                {group.items.map((item, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem', fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.42 }}>
                    <CheckCircle2 size={13} style={{ color: 'hsl(var(--accent-success))', flexShrink: 0, marginTop: '3px' }} />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* How It Works at the Bottom */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.15rem', paddingBottom: '0.9rem', borderBottom: '1px solid hsl(var(--border-color) / 0.6)' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.86rem', color: 'hsl(var(--accent-success))', marginBottom: '0.35rem' }}>
              <Calculator size={15} /> {isPl ? 'Jak to działa: Deterministyczna Matematyka' : 'How It Works: Deterministic Math'}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.48 }}>
              {mathItems[0]}
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.86rem', color: 'hsl(var(--accent-primary))', marginBottom: '0.35rem' }}>
              <Sparkles size={15} /> {isPl ? 'Reguły i Rejestry MF' : 'Rules & MF Registries'}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.48 }}>
              {aiItems[0]}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <ShieldCheck size={14} style={{ color: 'hsl(var(--accent-success))' }} />
            {isPl
              ? 'Izolowane dane użytkownika, szyfrowanie AES-256-GCM, 100% skupienia na polskiej JDG.'
              : 'Isolated user vault with AES-256-GCM encryption, purpose-built 100% for Polish JDG.'}
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            {onBackToPrivacy && (
              <button type="button" onClick={onBackToPrivacy} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '0.4rem 0.85rem' }}>
                {isPl ? 'Wróć do Prywatności' : 'Back to Privacy'}
              </button>
            )}
            <button type="button" onClick={onClose} className="btn btn-primary" style={{ fontSize: '0.8rem', padding: '0.4rem 0.9rem' }}>
              {isPl ? 'Zamknij' : 'Close'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
