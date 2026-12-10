import React from 'react';
import { ArrowLeft } from 'lucide-react';
import DataSafetyModal from './DataSafetyModal';

/**
 * Standalone public crawlable route wrapper for /terms, /privacy, and /dpa.
 * Reuses the authoritative bilingual EN/PL legal copy from DataSafetyModal without duplication.
 */
export default function PublicLegalView({
  section = 'terms',
  lang = 'en',
  onBack
}) {
  const isPl = lang === 'pl';
  const initialTab = section === 'privacy' ? 'privacy' : (section === 'dpa' ? 'dpa' : 'terms');

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'hsl(var(--bg-base))', color: 'hsl(var(--text-primary))' }}>
      <div style={{
        position: 'sticky',
        top: 0,
        zIndex: 20,
        padding: '0.75rem 1.25rem',
        borderBottom: '1px solid hsl(var(--border-color))',
        backgroundColor: 'hsl(var(--bg-surface))',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.75rem'
      }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onBack}
          style={{ minHeight: '36px', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}
        >
          <ArrowLeft size={15} />
          <span>{isPl ? 'Powrót na stronę główną' : 'Back to Home'}</span>
        </button>
        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'hsl(var(--text-secondary))' }}>
          The Accountant — {section === 'privacy' ? (isPl ? 'Polityka Prywatności (RODO)' : 'Privacy Policy (GDPR)') : section === 'dpa' ? (isPl ? 'Umowa powierzenia (DPA)' : 'Data Processing Agreement (DPA)') : (isPl ? 'Regulamin (UŚUDE)' : 'Terms of Service')}
        </span>
      </div>

      <DataSafetyModal
        isOpen={true}
        onClose={onBack}
        lang={lang}
        initialTab={initialTab}
      />
    </div>
  );
}
