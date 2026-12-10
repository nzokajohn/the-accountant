import React, { useState } from 'react';
import { Calculator, ArrowRight } from 'lucide-react';
import DataSafetyModal from './DataSafetyModal';
import './LandingPage.css';

/**
 * Standalone public, crawlable pages for /terms, /privacy and /dpa: the same bilingual legal copy as
 * DataSafetyModal, shown full width under the landing page header (brand, calculators, PL/EN, Start).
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
  const goHome = (e) => {
    e.preventDefault();
    onBack();
  };

  return (
    <div className="lp-root" data-theme="light">
      <header className="lp-header">
        <div className="lp-container lp-header-inner">
          <a href="/" className="lp-brand" aria-label="The Accountant" onClick={goHome}>
            <img src="/logo.png" alt="" className="lp-brand-logo" width="30" height="30" />
            <span className="lp-brand-name" translate="no">The Accountant</span>
            <span className="lp-beta-tag">Beta</span>
          </a>
          <div className="lp-header-actions">
            <a href={isPl ? '/kalkulatory/' : '/en/calculators/'} className="lp-header-acc-link lp-header-calc" aria-label={isPl ? 'Darmowe kalkulatory' : 'Free calculators'}>
              <Calculator size={13} aria-hidden="true" />
              <span>{isPl ? 'Kalkulatory' : 'Calculators'}</span>
            </a>
            <button
              type="button"
              className="lp-lang-pill"
              onClick={() => setPageLang(isPl ? 'en' : 'pl')}
              aria-label={isPl ? 'Switch language to English' : 'Przełącz język na polski'}
            >
              {isPl ? 'EN' : 'PL'}
            </button>
            <a href="/" className="lp-btn lp-btn-primary" onClick={goHome}>
              <span>{isPl ? 'Zacznij' : 'Start'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </header>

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
