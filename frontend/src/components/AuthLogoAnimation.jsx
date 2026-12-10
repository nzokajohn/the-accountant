import React from 'react';
import {
  Receipt,
  ShieldCheck,
  Percent,
  Clock
} from 'lucide-react';

const CHAOS_ITEMS_EN = [
  { id: 'inv', label: 'FV #42', Icon: Receipt, delay: '0s', yStart: '-18px', rotStart: '-14deg' },
  { id: 'vat', label: 'VAT 23%', Icon: Percent, delay: '1.05s', yStart: '16px', rotStart: '12deg' },
  { id: 'due', label: '20th Due!', Icon: Clock, delay: '2.1s', yStart: '-12px', rotStart: '-10deg' },
  { id: 'zus', label: 'ZUS DRA', Icon: ShieldCheck, delay: '3.15s', yStart: '18px', rotStart: '14deg' }
];

const CHAOS_ITEMS_PL = [
  { id: 'inv', label: 'FV #42', Icon: Receipt, delay: '0s', yStart: '-18px', rotStart: '-14deg' },
  { id: 'vat', label: 'VAT 23%', Icon: Percent, delay: '1.05s', yStart: '16px', rotStart: '12deg' },
  { id: 'due', label: 'Termin 20.', Icon: Clock, delay: '2.1s', yStart: '-12px', rotStart: '-10deg' },
  { id: 'zus', label: 'ZUS DRA', Icon: ShieldCheck, delay: '3.15s', yStart: '18px', rotStart: '14deg' }
];

const OUTCOME_PILLS_EN = ['CLASSIFIED', 'AUDITED', 'SUBMITTED', 'DONE'];
const OUTCOME_PILLS_PL = ['OPISANE', 'ROZLICZONE', 'WYSŁANE', 'GOTOWE'];

export default function AuthLogoAnimation({ animate = false, lang = 'en' }) {
  const isPl = lang === 'pl';
  const chaosItems = isPl ? CHAOS_ITEMS_PL : CHAOS_ITEMS_EN;
  const outcomePills = isPl ? OUTCOME_PILLS_PL : OUTCOME_PILLS_EN;
  if (!animate) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '0.65rem' }}>
        <span
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <img
            src="/logo.png"
            alt="The Accountant Logo"
            className="app-logo-theme"
            style={{
              height: '52px',
              width: '52px',
              objectFit: 'contain',
              borderRadius: '12px',
              cursor: 'pointer'
            }}
          />
        </span>
      </div>
    );
  }

  return (
    <div className="auth-logo-stage" aria-hidden="true">
      {/* Left half: Minimalist monochrome business chaos passing behind the NJN logo */}
      <div className="auth-chaos-lane">
        {chaosItems.map((item) => {
          const Icon = item.Icon;
          return (
            <div
              key={item.id}
              className="auth-chaos-chip"
              style={{
                '--delay': item.delay,
                '--y-start': item.yStart,
                '--rot-start': item.rotStart,
                color: '#0f172a',
                backgroundColor: '#ffffff',
                borderColor: '#cbd5e1'
              }}
            >
              <Icon size={10} strokeWidth={2.2} />
              <span>{item.label}</span>
            </div>
          );
        })}
      </div>

      {/* Center: NJN Fingerprint Logo (the processor) */}
      <div className="auth-logo-core">
        <div className="auth-logo-ring" />
        <span
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', position: 'relative', zIndex: 3 }}
        >
          <img
            src="/logo.png"
            alt="The Accountant Logo"
            className="app-logo-theme"
            style={{
              height: '52px',
              width: '52px',
              objectFit: 'contain',
              borderRadius: '12px',
              cursor: 'pointer'
            }}
          />
        </span>
      </div>

      {/* Right half: Clean filed output emerging as ORGANIZED / CALCULATED / SENT / REPEAT */}
      <div className="auth-clarity-lane">
        <div className="auth-clean-paper">
          <div className="auth-outcome-grid">
            {outcomePills.map((word) => (
              <span key={word} className="auth-outcome-pill">
                {word}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
