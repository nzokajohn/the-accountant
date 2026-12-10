import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { FileText, X, ExternalLink, CheckCircle2, ArrowRight, Copy, Check, ShieldCheck } from 'lucide-react';
import { getWarsawDateParts } from '../utils/taxBaseline';

export default function VatRChangeModal({ 
  settings = {}, 
  currentPeriod = 'quarterly', 
  startDate = '', 
  onSaveModeChange, 
  onClose, 
  isPl = true 
}) {
  const lang = isPl ? 'pl' : 'en';
  const targetMode = currentPeriod === 'quarterly' ? 'monthly' : 'quarterly';
  const targetModeLabel = targetMode === 'monthly'
    ? (lang === 'pl' ? 'Miesięczny (JPK_V7M)' : 'Monthly (JPK_V7M)')
    : (lang === 'pl' ? 'Kwartalny (JPK_V7K)' : 'Quarterly (JPK_V7K)');

  const currentModeLabel = currentPeriod === 'quarterly'
    ? (lang === 'pl' ? 'Kwartalny (JPK_V7K)' : 'Quarterly (JPK_V7K)')
    : (lang === 'pl' ? 'Miesięczny (JPK_V7M)' : 'Monthly (JPK_V7M)');

  const [effectiveQuarterYear] = useState(() => {
    const now = new Date();
    const currentQ = Math.floor(now.getMonth() / 3) + 1;
    const nextQ = currentQ === 4 ? 1 : currentQ + 1;
    const year = currentQ === 4 ? now.getFullYear() + 1 : now.getFullYear();
    return `Q${nextQ}/${year}`;
  });

  const [confirmedGovSubmission, setConfirmedGovSubmission] = useState(false);
  const [copiedMemo, setCopiedMemo] = useState(false);

  const cleanNip = (settings?.nip || '').replace(/\D/g, '');
  const companyName = settings?.companyName || settings?.ownerName || '';
  const taxOffice = settings?.taxOffice || (lang === 'pl' ? 'Twój Urząd Skarbowy' : 'Your Tax Office');

  const instructionsText = lang === 'pl'
    ? `ŚCIĄGAWKA DO ZŁOŻENIA VAT-R ONLINE (Biznes.gov.pl):
Podatnik: ${companyName} (NIP: ${cleanNip})
Urząd Skarbowy: ${taxOffice}
Cel zgłoszenia: Aktualizacja danych (zmiana częstotliwości składania deklaracji VAT)
Podstawa prawna: art. 99 ust. 3 / ust. 5 ustawy o VAT
Tryb docelowy: ${targetModeLabel}
Od okresu: ${effectiveQuarterYear}

KROKI NA BIZNES.GOV.PL (Czas: ~2 minuty):
1. Wejdź na www.biznes.gov.pl i kliknij "Zaloguj przez Login.gov.pl" (Profil Zaufany / mObywatel).
2. Przejdź do: Konto Przedsiębiorcy -> "Zmień dane w CEIDG" -> zaznacz "Dołącz formularz VAT-R".
   (Alternatywnie w e-Urzędzie Skarbowym na podatki.gov.pl: "Złóż VAT-R").
3. W sekcji "Cel złożenia": Zaznacz "Aktualizacja danych".
4. W sekcji C.1 / C.2 "Wykonywanie czynności i składanie deklaracji":
   - ${targetMode === 'monthly' 
       ? 'Wskaż rezygnację z deklaracji kwartalnych i powrót do składania deklaracji za okresy miesięczne (JPK_V7M).' 
       : 'Wybierz składanie deklaracji za okresy kwartalne (JPK_V7K) jako mały podatnik.'}
5. Wskaż miesiąc/kwartał rozpoczęcia: ${effectiveQuarterYear}.
6. Podpisz Profilem Zaufanym (0 zł opłaty skarbowej) i pobierz UPO (Urzędowe Poświadczenie Odbioru).`
    : `VAT-R ONLINE SUBMISSION CHEAT SHEET (Biznes.gov.pl):
Taxpayer: ${companyName} (NIP: ${cleanNip})
Tax Office: ${taxOffice}
Purpose: Update data (Change VAT filing frequency)
Target Frequency: ${targetModeLabel}
Effective from: ${effectiveQuarterYear}

STEPS ON BIZNES.GOV.PL (~2 mins):
1. Visit www.biznes.gov.pl -> Sign in with Trusted Profile (Login.gov.pl).
2. Go to "Change CEIDG details" and attach VAT-R form (or directly on e-Urząd Skarbowy).
3. Purpose: "Aktualizacja danych" (Data Update).
4. Section C.1/C.2: Select ${targetModeLabel}.
5. Effective period: ${effectiveQuarterYear}.
6. Sign with Trusted Profile (Free) and save confirmation.`;

  const handleCopyInstructions = () => {
    navigator.clipboard.writeText(instructionsText);
    setCopiedMemo(true);
    toast.success(lang === 'pl' ? 'Skopiowano ściągawkę z danymi VAT-R' : 'VAT-R cheat sheet copied');
    setTimeout(() => setCopiedMemo(false), 2500);
  };

  const handleApplyChangeInApp = () => {
    if (!confirmedGovSubmission) {
      toast.error(lang === 'pl' 
        ? 'Potwierdź najpierw wysłanie formularza VAT-R w e-Urzędzie Skarbowym / Biznes.gov.pl' 
        : 'Please confirm that you have submitted VAT-R to the Tax Office first');
      return;
    }

    if (onSaveModeChange) {
      const todayStr = getWarsawDateParts(new Date()).ymd;
      onSaveModeChange({
        vatFilingPeriod: targetMode,
        vatFilingPeriodStartDate: todayStr
      });
      toast.success(lang === 'pl'
        ? `Zaktualizowano tryb VAT w systemie na: ${targetModeLabel}`
        : `System VAT mode updated to: ${targetModeLabel}`);
      onClose();
    }
  };

  const modalContent = (
    <div 
      className="modal-overlay" 
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: '100vw',
        height: '100vh',
        backgroundColor: 'rgba(9, 11, 17, 0.82)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(8px)',
        zIndex: 999999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div 
        className="modal-card" 
        style={{
          width: '100%',
          maxWidth: '720px',
          maxHeight: '92vh',
          backgroundColor: 'hsl(var(--bg-surface))',
          borderRadius: '16px',
          border: '1px solid hsl(var(--border-color))',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: 'hsl(var(--text-primary))'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div style={{
          padding: '1.25rem 1.5rem',
          borderBottom: '1px solid hsl(var(--border-color))',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: 'hsl(var(--bg-panel))'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              backgroundColor: 'hsla(var(--accent-primary) / 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'hsl(var(--accent-primary))'
            }}>
              <FileText size={20} />
            </div>
            <div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'hsl(var(--text-primary))' }}>
                {lang === 'pl' ? 'Asystent Zmiany Trybu VAT (Formularz VAT-R)' : 'VAT-R Mode Change Assistant'}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                {lang === 'pl' ? 'Przewodnik 2-minutowej aktualizacji online w e-Urzędzie Skarbowym' : '2-minute online update guide via e-Urząd Skarbowy'}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            style={{ padding: '0.4rem', borderRadius: '50%', border: 'none', background: 'transparent', cursor: 'pointer', color: 'hsl(var(--text-secondary))' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Content */}
        <div style={{ padding: '1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.15rem', fontSize: '0.85rem' }}>
          
          {/* Transition Visual Card */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '1.1rem 1.35rem',
            borderRadius: '12px',
            backgroundColor: 'hsl(var(--bg-panel))',
            border: '1px solid hsl(var(--border-color))',
            gap: '1rem',
            flexWrap: 'wrap'
          }}>
            <div>
              <div style={{ fontSize: '0.74rem', textTransform: 'uppercase', color: 'hsl(var(--text-muted))', fontWeight: 700, letterSpacing: '0.04em' }}>
                {lang === 'pl' ? 'Obecny tryb w systemie' : 'Current System Mode'}
              </div>
              <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'hsl(var(--text-primary))', marginTop: '0.2rem' }}>
                {currentModeLabel}
              </div>
              {startDate && (
                <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                  {lang === 'pl' ? `Obowiązuje od: ${startDate}` : `Active since: ${startDate}`}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '36px', height: '36px', borderRadius: '50%', backgroundColor: 'hsla(var(--accent-primary) / 0.15)', color: 'hsl(var(--accent-primary))' }}>
              <ArrowRight size={20} />
            </div>

            <div>
              <div style={{ fontSize: '0.74rem', textTransform: 'uppercase', color: 'hsl(var(--accent-primary))', fontWeight: 800, letterSpacing: '0.04em' }}>
                {lang === 'pl' ? 'Nowy wnioskowany tryb' : 'Target New Mode'}
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'hsl(var(--accent-primary))', marginTop: '0.2rem' }}>
                {targetModeLabel}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'hsl(var(--accent-success))', fontWeight: 700, marginTop: '0.15rem' }}>
                ✓ {lang === 'pl' ? 'Zgłoszenie VAT-R bezpłatne (0 zł)' : 'Free VAT-R filing (0 PLN)'}
              </div>
            </div>
          </div>

          {/* Legal Rule Alert */}
          <div style={{
            padding: '0.85rem 1.15rem',
            borderRadius: '10px',
            backgroundColor: 'hsla(var(--accent-info) / 0.12)',
            border: '1px solid hsla(var(--accent-info) / 0.35)',
            fontSize: '0.82rem',
            color: 'hsl(var(--text-primary))',
            lineHeight: 1.5
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 800, color: 'hsl(var(--accent-info))', marginBottom: '0.3rem' }}>
              <ShieldCheck size={18} />
              <span>{lang === 'pl' ? 'Wymóg Prawny: Art. 99 ust. 5 ustawy o VAT' : 'Legal Rule: Art. 99 sec. 5 VAT Act'}</span>
            </div>
            {lang === 'pl' ? (
              <div>
                Zmiana częstotliwości rozliczeń VAT (miesiąc ↔ kwartał) wymaga zgłoszenia aktualizacji formularza <strong>VAT-R</strong> do Urzędu Skarbowego.
                Zgłoszenie składa się <strong>do 25. dnia</strong> pierwszego miesiąca nowego okresu (lub przed jego rozpoczęciem). Wybór rozliczeń kwartalnych wiąże podatnika przez <strong>minimum 12 miesięcy (4 kwartały)</strong>.
              </div>
            ) : (
              <div>
                Switching VAT frequency (monthly ↔ quarterly) requires updating form <strong>VAT-R</strong> with the Tax Office.
                Must be submitted by the 25th of the first month of the new period. Quarterly VAT binds the taxpayer for at least 12 months.
              </div>
            )}
          </div>

          {/* 3 Step Wizard */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ fontWeight: 800, fontSize: '0.9rem', color: 'hsl(var(--text-primary))' }}>
              {lang === 'pl' ? 'Jak złożyć aktualizację VAT-R w 2 minuty online:' : 'How to submit VAT-R update online in 2 minutes:'}
            </div>

            {/* Step 1 */}
            <div style={{
              display: 'flex',
              gap: '0.85rem',
              padding: '0.9rem 1rem',
              borderRadius: '10px',
              backgroundColor: 'hsl(var(--bg-panel))',
              border: '1px solid hsl(var(--border-color))',
              alignItems: 'center'
            }}>
              <div style={{ width: '26px', height: '26px', borderRadius: '50%', backgroundColor: 'hsl(var(--accent-primary))', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8rem', fontWeight: 800, flexShrink: 0 }}>
                1
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: 'hsl(var(--text-primary))', fontSize: '0.86rem' }}>
                  {lang === 'pl' ? 'Otwórz e-Urząd Skarbowy lub Biznes.gov.pl' : 'Open e-Urząd Skarbowy or Biznes.gov.pl'}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem', lineHeight: 1.4 }}>
                  {lang === 'pl' 
                    ? 'Zaloguj się Profilem Zaufanym / aplikacją mObywatel. Formularz VAT-R dostępny jest w e-Urzędzie Skarbowym lub przez "Zmień dane w CEIDG".' 
                    : 'Log in with Trusted Profile or mObywatel. Form VAT-R is available in e-Urząd Skarbowy or CEIDG.'}
                </div>
              </div>
              <a
                href="https://www.podatki.gov.pl/e-urzad-skarbowy/"
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: '0.78rem',
                  padding: '0.4rem 0.75rem',
                  fontWeight: 600,
                  flexShrink: 0
                }}
              >
                <span>podatki.gov.pl</span>
                <ExternalLink size={13} />
              </a>
            </div>

            {/* Step 2 */}
            <div style={{
              display: 'flex',
              gap: '0.85rem',
              padding: '0.9rem 1rem',
              borderRadius: '10px',
              backgroundColor: 'hsl(var(--bg-panel))',
              border: '1px solid hsl(var(--border-color))',
              alignItems: 'center'
            }}>
              <div style={{ width: '26px', height: '26px', borderRadius: '50%', backgroundColor: 'hsl(var(--accent-primary))', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8rem', fontWeight: 800, flexShrink: 0 }}>
                2
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: 'hsl(var(--text-primary))', fontSize: '0.86rem' }}>
                  {lang === 'pl' ? 'Wypełnij 2 kluczowe pola w formularzu VAT-R' : 'Fill in 2 key fields on form VAT-R'}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.25rem', lineHeight: 1.45 }}>
                  • <strong>Cel złożenia:</strong> Aktualizacja danych (zmiana)<br />
                  • <strong>Sekcja C.1/C.2:</strong> {targetMode === 'monthly' ? 'Wskaż składanie deklaracji miesięcznych (powrót do JPK_V7M)' : 'Zaznacz składanie deklaracji kwartalnych jako mały podatnik (JPK_V7K)'}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleCopyInstructions}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: '0.78rem',
                  padding: '0.4rem 0.75rem',
                  fontWeight: 600,
                  flexShrink: 0
                }}
              >
                {copiedMemo ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedMemo ? (lang === 'pl' ? 'Skopiowano' : 'Copied') : (lang === 'pl' ? 'Kopiuj ściągawkę' : 'Copy cheat sheet')}</span>
              </button>
            </div>

            {/* Step 3 */}
            <div style={{
              display: 'flex',
              gap: '0.85rem',
              padding: '0.9rem 1rem',
              borderRadius: '10px',
              backgroundColor: 'hsl(var(--bg-panel))',
              border: '1px solid hsl(var(--border-color))',
              alignItems: 'center'
            }}>
              <div style={{ width: '26px', height: '26px', borderRadius: '50%', backgroundColor: 'hsl(var(--accent-primary))', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8rem', fontWeight: 800, flexShrink: 0 }}>
                3
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: 'hsl(var(--text-primary))', fontSize: '0.86rem' }}>
                  {lang === 'pl' ? 'Podpisz Profilem Zaufanym i zatwierdź w aplikacji' : 'Sign with Trusted Profile and confirm in app'}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem', lineHeight: 1.4 }}>
                  {lang === 'pl' 
                    ? 'Złożenie VAT-R online jest natychmiastowe i zwolnione z opłat. Po wysłaniu zaznacz poniższe potwierdzenie, aby zaktualizować system.' 
                    : 'Free of charge. Once submitted, check the confirmation below to update your app settings.'}
                </div>
              </div>
            </div>

          </div>

          {/* Confirmation Checkbox */}
          <div 
            style={{
              padding: '1rem 1.25rem',
              borderRadius: '10px',
              backgroundColor: confirmedGovSubmission ? 'hsla(var(--accent-success) / 0.12)' : 'hsl(var(--bg-panel))',
              border: `1.5px solid ${confirmedGovSubmission ? 'hsl(var(--accent-success))' : 'hsl(var(--border-color))'}`,
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.75rem',
              cursor: 'pointer'
            }}
            onClick={() => setConfirmedGovSubmission(!confirmedGovSubmission)}
          >
            <input 
              type="checkbox"
              id="confirmVatRSubmitted"
              checked={confirmedGovSubmission}
              onChange={(e) => setConfirmedGovSubmission(e.target.checked)}
              style={{ marginTop: '0.2rem', cursor: 'pointer', width: '16px', height: '16px' }}
            />
            <label htmlFor="confirmVatRSubmitted" style={{ cursor: 'pointer', fontSize: '0.85rem', lineHeight: 1.45, color: 'hsl(var(--text-primary))' }}>
              <div style={{ fontWeight: 800 }}>
                {lang === 'pl' ? 'Potwierdzam złożenie zgłoszenia VAT-R w Urzędzie Skarbowym' : 'I confirm VAT-R has been submitted to the Tax Office'}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                {lang === 'pl'
                  ? `Przełącz aplikację na tryb ${targetModeLabel} oraz zresetuj licznik 12-miesięcznego okresu ustawowego.`
                  : `Switch app to ${targetModeLabel} and reset the 12-month statutory lock counter.`}
              </div>
            </label>
          </div>

        </div>

        {/* Modal Footer */}
        <div style={{
          padding: '1.1rem 1.5rem',
          borderTop: '1px solid hsl(var(--border-color))',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: 'hsl(var(--bg-panel))',
          gap: '1rem',
          flexWrap: 'wrap'
        }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            style={{ fontSize: '0.84rem', padding: '0.5rem 1rem', fontWeight: 600 }}
          >
            {lang === 'pl' ? 'Anuluj / Zamknij' : 'Cancel / Close'}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleApplyChangeInApp}
            disabled={!confirmedGovSubmission}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.84rem',
              padding: '0.5rem 1.25rem',
              fontWeight: 700,
              opacity: confirmedGovSubmission ? 1 : 0.5,
              cursor: confirmedGovSubmission ? 'pointer' : 'not-allowed'
            }}
          >
            <CheckCircle2 size={16} />
            <span>{lang === 'pl' ? `Zastosuj tryb: ${targetModeLabel}` : `Apply mode: ${targetModeLabel}`}</span>
          </button>
        </div>

      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
