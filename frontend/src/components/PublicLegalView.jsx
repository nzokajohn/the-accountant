import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import DataSafetyModal from './DataSafetyModal';

/**
 * Standalone public, crawlable pages for /terms, /privacy and /dpa: the same bilingual legal copy as
 * DataSafetyModal, shown full width as a readable page (not a small dialog), with a PL/EN switch.
 */
export default function PublicLegalView({
  section = 'terms',
  lang = 'en',
  onBack
}) {
  // ?lang= in the link (e.g. from the calculator page footers) wins over the app default
  const [pageLang, setPageLang] = useState(() => {
    const urlLang = new URLSearchParams(window.location.search).get('lang');
    if (urlLang === 'pl' || urlLang === 'en') return urlLang;
    return lang === 'pl' ? 'pl' : 'en';
  });
  const isPl = pageLang === 'pl';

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
          <span>{isPl ? 'Strona główna' : 'Home'}</span>
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setPageLang(isPl ? 'en' : 'pl')}
          aria-label={isPl ? 'Switch language to English' : 'Przełącz język na polski'}
          style={{ minHeight: '36px', fontSize: '0.82rem', fontWeight: 700 }}
        >
          {isPl ? 'EN' : 'PL'}
        </button>
      </div>

      <div style={{ padding: '0 1rem' }}>
        <DataSafetyModal
          isOpen={true}
          onClose={onBack}
          lang={pageLang}
          initialTab={section}
          variant="page"
        />
      </div>
    </div>
  );
}
