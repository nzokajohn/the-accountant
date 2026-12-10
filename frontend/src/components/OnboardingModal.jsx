import React, { useState } from 'react';
import { Check, ArrowLeft, ArrowRight, ShieldCheck, Calendar, AlertCircle, Loader2 } from 'lucide-react';
import { API_BASE_URL } from '../utils/config';
import { generateTaxMicroaccount, generateZusAccount } from '../utils/validation';
import { normalizeBankAccounts } from '../utils/polishBanks';

// Polish Tax Offices (Urzędy Skarbowe) for quick selection
const TAX_OFFICES = [
  'Pierwszy Urząd Skarbowy Warszawa-Śródmieście',
  'Drugi Urząd Skarbowy Warszawa-Śródmieście',
  'Urząd Skarbowy Warszawa-Praga',
  'Urząd Skarbowy Warszawa-Mokotów',
  'Urząd Skarbowy Warszawa-Wola',
  'Urząd Skarbowy Warszawa-Bemowo',
  'Urząd Skarbowy Warszawa-Bielany',
  'Urząd Skarbowy Warszawa-Ursynów',
  'Urząd Skarbowy Warszawa-Targówek',
  'Pierwszy Urząd Skarbowy w Białymstoku',
  'Pierwszy Urząd Skarbowy w Bydgoszczy',
  'Pierwszy Urząd Skarbowy w Gdańsku',
  'Pierwszy Urząd Skarbowy w Gdyni',
  'Urząd Skarbowy w Katowicach',
  'Pierwszy Urząd Skarbowy w Kielcach',
  'Urząd Skarbowy Kraków-Stare Miasto',
  'Urząd Skarbowy Kraków-Krowodrza',
  'Urząd Skarbowy Kraków-Podgórze',
  'Urząd Skarbowy Kraków-Nowa Huta',
  'Pierwszy Urząd Skarbowy w Lublinie',
  'Pierwszy Urząd Skarbowy Łódź-Bałuty',
  'Pierwszy Urząd Skarbowy w Olsztynie',
  'Pierwszy Urząd Skarbowy w Opolu',
  'Pierwszy Urząd Skarbowy w Poznaniu',
  'Urząd Skarbowy w Rzeszowie',
  'Pierwszy Urząd Skarbowy w Szczecinie',
  'Urząd Skarbowy w Toruniu',
  'Urząd Skarbowy Wrocław-Stare Miasto',
  'Urząd Skarbowy Wrocław-Fabryczna',
  'Urząd Skarbowy Wrocław-Krzyki',
  'Urząd Skarbowy Wrocław-Psie Pole',
  'Urząd Skarbowy w Zielonej Górze'
];

export default function OnboardingModal({ 
  isOpen, 
  currentUser, 
  initialSettings = {}, 
  onComplete, 
  onClose,
  lang = 'en',
  role = 'jdg' // 'accountant': company data only — no tax scheme, ZUS or JDG accounting step
}) {
  const [activeLang, setActiveLang] = useState(lang === 'pl' ? 'pl' : 'en');
  const isPl = activeLang === 'pl';

  // Wizard Steps: 'nip_input' | 'verify_company' | 'accounting_setup' | 'welcome'
  const [step, setStep] = useState('nip_input');
  const [nipInput, setNipInput] = useState(initialSettings.nip || '');
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [isManualEdit, setIsManualEdit] = useState(false);

  // Form State extracted from GUS / Biała Lista / CEIDG
  const [formData, setFormData] = useState({
    nip: initialSettings.nip || '',
    companyName: initialSettings.companyName || '',
    shortName: initialSettings.shortName || '',
    legalForm: 'jednoosobowa działalność gospodarcza',
    street: initialSettings.street || '',
    postalCode: initialSettings.postalCode || '',
    city: initialSettings.city || '',
    voivodeship: initialSettings.voivodeship || '',
    county: initialSettings.county || '',
    commune: initialSettings.commune || '',
    regon: initialSettings.regon || '',
    openingDate: initialSettings.openingDate || '',
    mainPkd: initialSettings.mainPkd || initialSettings.pkd || '',
    pkdCodes: initialSettings.pkdCodes || [],
    bankAccount: initialSettings.bankAccount || '',
    bankAccounts: initialSettings.bankAccounts || [],

    // Accounting Setup Fields
    vatStatus: initialSettings.vatStatus || 'active',
    isWhiteListVat: false,
    vatRegistrationMonth: '',
    taxScheme: initialSettings.taxScheme || 'ryczalt', // 'scale' | 'flat' | 'ryczalt'
    ryczaltRate: initialSettings.ryczaltRate || 0.085,
    residenceAddressSameAsCompany: true,
    residenceStreet: '',
    residencePostalCode: '',
    residenceCity: '',
    taxOffice: initialSettings.taxOffice || '',
    taxOfficeCode: initialSettings.taxOfficeCode || ''
  });

  if (!isOpen) return null;

  // Extract firstName for warm welcome
  const getGreetingName = () => {
    if (formData.companyName) {
      const parts = formData.companyName.trim().split(/\s+/);
      if (parts.length > 0 && parts[0].length >= 2) return parts[0];
    }
    if (currentUser) {
      const clean = currentUser.split('@')[0];
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    }
    return '';
  };

  const handleLookupNip = async (e) => {
    if (e) e.preventDefault();
    const cleanNip = String(nipInput).replace(/\D/g, '');
    if (cleanNip.length !== 10) {
      setLookupError(isPl ? 'Wprowadź prawidłowy 10-cyfrowy NIP.' : 'Please enter a valid 10-digit NIP.');
      return;
    }

    setLoading(true);
    setLookupError('');

    try {
      const headers = currentUser ? { 'X-User-Username': currentUser } : {};
      const res = await fetch(`${API_BASE_URL}/api/gus-lookup?nip=${cleanNip}`, { headers });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || (isPl ? 'Nie udało się pobrać danych z rejestru.' : 'Could not fetch data from registry.'));
      }

      const generatedMicro = generateTaxMicroaccount(cleanNip);
      const generatedZus = generateZusAccount(cleanNip);

      const isWhiteListActive = data.statusVat === 'Czynny' || data.vatStatus === 'active';
      const regMonth = data.openingDate ? data.openingDate.slice(0, 7) : '';
      const normalizedBanks = normalizeBankAccounts(data.bankAccounts || [], data.companyName || '');

      setFormData(prev => ({
        ...prev,
        nip: cleanNip,
        companyName: data.companyName || prev.companyName || '',
        shortName: data.shortName || prev.shortName || '',
        street: data.street || prev.street || '',
        postalCode: data.postalCode || prev.postalCode || '',
        city: data.city || prev.city || '',
        voivodeship: data.voivodeship || prev.voivodeship || '',
        county: data.county || prev.county || '',
        commune: data.commune || prev.commune || '',
        regon: data.regon || prev.regon || '',
        openingDate: data.openingDate || prev.openingDate || '',
        openingDateSource: data.openingDateSource || prev.openingDateSource || '',
        eDeliveryAddress: data.eDeliveryAddress || prev.eDeliveryAddress || '',
        ceidgStatus: data.ceidgStatus || prev.ceidgStatus || '',
        accountantName: data.accountantName || prev.accountantName || '',
        accountantNip: data.accountantNip || prev.accountantNip || '',
        accountantEmail: data.accountantEmail || prev.accountantEmail || '',
        accountantPhone: data.accountantPhone || prev.accountantPhone || '',
        accountantAddress: data.accountantAddress || prev.accountantAddress || '',
        mainPkd: data.mainPkd || data.pkd || prev.mainPkd || '',
        pkdCodes: (data.pkdCodes && data.pkdCodes.length > 0) ? data.pkdCodes : prev.pkdCodes,
        bankAccounts: normalizedBanks.length > 0 ? normalizedBanks : prev.bankAccounts,
        vatStatus: isWhiteListActive ? 'active' : (data.vatStatus || 'exempt'),
        isWhiteListVat: isWhiteListActive,
        vatRegistrationMonth: regMonth || prev.vatRegistrationMonth || '',
        taxMicroaccount: generatedMicro,
        zusAccount: generatedZus
      }));

      setStep('verify_company');
    } catch (err) {
      console.warn('[Onboarding NIP Lookup Warning]:', err.message);
      // Fallback: calculate tax accounts and permit user to verify or enter details
      const generatedMicro = generateTaxMicroaccount(cleanNip);
      const generatedZus = generateZusAccount(cleanNip);
      setFormData(prev => ({
        ...prev,
        nip: cleanNip,
        companyName: prev.companyName || '',
        street: prev.street || '',
        postalCode: prev.postalCode || '',
        city: prev.city || '',
        taxMicroaccount: generatedMicro,
        zusAccount: generatedZus,
        isWhiteListVat: false,
        vatStatus: prev.vatStatus || 'exempt',
        vatRegistrationMonth: prev.vatRegistrationMonth || ''
      }));
      setStep('verify_company');
    } finally {
      setLoading(false);
    }
  };

  const handleFinishOnboarding = () => {
    const finalSettings = {
      ...initialSettings,
      nip: formData.nip,
      companyName: formData.companyName,
      shortName: formData.shortName,
      legalForm: formData.legalForm,
      street: formData.street,
      postalCode: formData.postalCode,
      city: formData.city,
      voivodeship: formData.voivodeship,
      county: formData.county,
      commune: formData.commune,
      regon: formData.regon,
      openingDate: formData.openingDate,
      openingDateSource: formData.openingDateSource || '',
      eDeliveryAddress: formData.eDeliveryAddress || initialSettings.eDeliveryAddress || '',
      ceidgStatus: formData.ceidgStatus || initialSettings.ceidgStatus || '',
      accountantName: formData.accountantName || initialSettings.accountantName || '',
      accountantNip: formData.accountantNip || initialSettings.accountantNip || '',
      accountantEmail: formData.accountantEmail || initialSettings.accountantEmail || '',
      accountantPhone: formData.accountantPhone || initialSettings.accountantPhone || '',
      accountantAddress: formData.accountantAddress || initialSettings.accountantAddress || '',
      mainPkd: formData.mainPkd,
      pkd: formData.mainPkd || initialSettings.pkd || '',
      pkdCodes: formData.pkdCodes,
      bankAccounts: normalizeBankAccounts(formData.bankAccounts || [], formData.companyName || ''),
      bankAccount: normalizeBankAccounts(formData.bankAccounts || [], formData.companyName || '')[0]?.iban || '',
      vatStatus: formData.vatStatus,
      vatRegistrationMonth: formData.vatRegistrationMonth,
      taxScheme: formData.taxScheme,
      ryczaltRate: formData.ryczaltRate,
      taxOffice: formData.taxOffice,
      taxOfficeCode: formData.taxOfficeCode,
      residenceAddressSameAsCompany: formData.residenceAddressSameAsCompany !== false,
      residenceStreet: formData.residenceAddressSameAsCompany === false ? (formData.residenceStreet || '').trim() : formData.street,
      residencePostalCode: formData.residenceAddressSameAsCompany === false ? (formData.residencePostalCode || '').trim() : formData.postalCode,
      residenceCity: formData.residenceAddressSameAsCompany === false ? (formData.residenceCity || '').trim() : formData.city,
      taxMicroaccount: formData.taxMicroaccount || generateTaxMicroaccount(formData.nip),
      zusAccount: formData.zusAccount || generateZusAccount(formData.nip),
      onboardingCompleted: true,
      onboardingCompletedAt: new Date().toISOString()
    };

    if (role === 'accountant') {
      // Accounting offices need firm identity (fee invoices, KSeF, CEIDG proxy matching) — not JDG tax/ZUS setup
      const ACCOUNTANT_KEYS = ['nip', 'companyName', 'shortName', 'legalForm', 'street', 'postalCode', 'city', 'voivodeship', 'county', 'commune',
        'regon', 'eDeliveryAddress', 'ceidgStatus', 'mainPkd', 'pkd', 'pkdCodes', 'vatStatus', 'bankAccounts', 'bankAccount', 'onboardingCompleted', 'onboardingCompletedAt'];
      const firmSettings = Object.fromEntries(ACCOUNTANT_KEYS.filter((k) => k in finalSettings).map((k) => [k, finalSettings[k]]));
      if (onComplete) onComplete({ ...initialSettings, ...firmSettings });
      return;
    }

    if (onComplete) {
      onComplete(finalSettings);
    }
  };

  // Stepper Header Component
  const renderStepper = () => {
    const isStep2Active = step === 'nip_input' || step === 'verify_company';
    const isStep2Done = step === 'accounting_setup' || step === 'welcome';
    const isStep3Active = step === 'accounting_setup';

    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.75rem',
        marginBottom: '2rem',
        paddingBottom: '1.25rem',
        borderBottom: '1px solid #f1f5f9'
      }}>
        {/* Step 1: Rejestracja (Completed) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <div style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            backgroundColor: '#e0edff',
            color: '#1d4ed8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <Check size={14} strokeWidth={3} />
          </div>
          <span style={{ fontSize: '0.88rem', fontWeight: 600, color: '#334155' }}>
            {isPl ? 'Rejestracja' : 'Registration'}
          </span>
        </div>

        {/* Connector 1-2 */}
        <div style={{ width: '40px', height: '1px', backgroundColor: '#e2e8f0' }} />

        {/* Step 2: Wybór usługi / Dane NIP */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <div style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            backgroundColor: isStep2Active ? '#1d4ed8' : (isStep2Done ? '#e0edff' : '#ffffff'),
            color: isStep2Active ? '#ffffff' : (isStep2Done ? '#1d4ed8' : '#94a3b8'),
            border: isStep2Active ? 'none' : (isStep2Done ? 'none' : '1px solid #cbd5e1'),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.82rem',
            fontWeight: 700
          }}>
            {isStep2Done ? <Check size={14} strokeWidth={3} /> : '2'}
          </div>
          <span style={{ 
            fontSize: '0.88rem', 
            fontWeight: isStep2Active || isStep2Done ? 600 : 400, 
            color: isStep2Active ? '#0f172a' : (isStep2Done ? '#334155' : '#64748b') 
          }}>
            {isPl ? 'Wybór usługi' : 'Company Data'}
          </span>
        </div>

        {role !== 'accountant' && <>
        {/* Connector 2-3 */}
        <div style={{ width: '40px', height: '1px', backgroundColor: '#e2e8f0' }} />

        {/* Step 3: Ustawienia */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <div style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            backgroundColor: isStep3Active ? '#1d4ed8' : '#ffffff',
            color: isStep3Active ? '#ffffff' : '#94a3b8',
            border: isStep3Active ? 'none' : '1px solid #cbd5e1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.82rem',
            fontWeight: 700
          }}>
            3
          </div>
          <span style={{ 
            fontSize: '0.88rem', 
            fontWeight: isStep3Active ? 600 : 400, 
            color: isStep3Active ? '#0f172a' : '#64748b' 
          }}>
            {isPl ? 'Ustawienia' : 'Settings'}
          </span>
        </div>
        </>}
      </div>
    );
  };

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 99999,
      backgroundColor: 'rgba(9, 11, 17, 0.82)',
      backdropFilter: 'blur(6px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1.25rem',
      fontFamily: 'var(--font-body)'
    }}>
      <div style={{
        backgroundColor: '#ffffff',
        width: '100%',
        maxWidth: step === 'welcome' ? '540px' : '580px',
        maxHeight: '92vh',
        overflowY: 'auto',
        borderRadius: '16px',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
        border: '1px solid #e2e8f0',
        padding: '2.25rem',
        color: '#0f172a',
        position: 'relative'
      }}>
        {/* Top-left Language Toggle */}
        <button
          type="button"
          onClick={() => setActiveLang(isPl ? 'en' : 'pl')}
          style={{
            position: 'absolute',
            top: '1.05rem',
            left: '1.25rem',
            padding: '0.22rem 0.55rem',
            fontSize: '0.74rem',
            fontWeight: 700,
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            backgroundColor: '#f8fafc',
            color: '#334155',
            cursor: 'pointer'
          }}
        >
          {isPl ? 'EN' : 'PL'}
        </button>

        {/* Top-right Skip button */}
        {step !== 'welcome' && onClose && (
          <button
            type="button"
            onClick={onClose}
            style={{
              position: 'absolute',
              top: '1.1rem',
              right: '1.25rem',
              background: 'none',
              border: 'none',
              color: '#64748b',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              padding: '0.25rem 0.5rem',
              borderRadius: '6px'
            }}
          >
            {isPl ? 'Pomiń na razie' : 'Skip for now'}
          </button>
        )}

        {/* Render Stepper for steps 1-3 */}
        {step !== 'welcome' && renderStepper()}

        {/* ── STEP 1: Podaj NIP (Screenshot 1) ──────────────────────────────── */}
        {step === 'nip_input' && (
          <div>
            <h2 style={{ fontSize: '1.45rem', fontWeight: 700, color: '#0f172a', margin: '0 0 0.5rem 0' }}>
              {isPl ? 'Podaj NIP' : 'Enter NIP'}
            </h2>
            <p style={{ fontSize: '0.92rem', color: '#64748b', lineHeight: 1.5, margin: '0 0 1.75rem 0' }}>
              {isPl 
                ? 'Podaj numer NIP swojej firmy, abyśmy mogli dostosować nasze usługi do Twoich potrzeb.' 
                : 'Enter your company Tax ID (NIP) so we can automatically import your business registry data.'}
            </p>

            <form onSubmit={handleLookupNip}>
              <div style={{ marginBottom: '1.5rem' }}>
                <div style={{
                  position: 'relative',
                  border: lookupError ? '1px solid #ef4444' : '1px solid #60a5fa',
                  boxShadow: '0 0 0 3px rgba(96, 165, 250, 0.25)',
                  borderRadius: '10px',
                  padding: '0.6rem 0.85rem',
                  backgroundColor: '#ffffff',
                  transition: 'all 0.15s ease'
                }}>
                  <label style={{
                    display: 'block',
                    fontSize: '0.72rem',
                    color: '#64748b',
                    fontWeight: 500,
                    marginBottom: '0.15rem'
                  }}>
                    {isPl ? 'Numer NIP' : 'NIP Number'}
                  </label>
                  <input
                    type="text"
                    value={nipInput}
                    onChange={(e) => {
                      setNipInput(e.target.value);
                      if (lookupError) setLookupError('');
                    }}
                    placeholder="np. 5250005834"
                    maxLength={13}
                    autoFocus
                    disabled={loading}
                    style={{
                      width: '100%',
                      border: 'none',
                      outline: 'none',
                      fontSize: '1.05rem',
                      fontWeight: 600,
                      color: '#0f172a',
                      background: 'transparent',
                      fontFamily: 'monospace',
                      letterSpacing: '0.04em'
                    }}
                  />
                </div>
                {lookupError && (
                  <div style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '0.45rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <AlertCircle size={14} />
                    <span>{lookupError}</span>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '0.85rem',
                  borderRadius: '10px',
                  backgroundColor: '#1d4ed8',
                  color: '#ffffff',
                  border: 'none',
                  fontSize: '0.98rem',
                  fontWeight: 600,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  boxShadow: '0 4px 6px -1px rgba(29, 78, 216, 0.25)'
                }}
              >
                {loading ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span>{isPl ? 'Pobieranie danych z rejestru...' : 'Importing registry data...'}</span>
                  </>
                ) : (
                  <span>{isPl ? 'Zaimportuj dane' : 'Import data'}</span>
                )}
              </button>

              <div style={{ marginTop: '1rem', textAlign: 'center' }}>
                <button
                  type="button"
                  onClick={() => {
                    setIsManualEdit(true);
                    setStep('verify_company');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#64748b',
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  {isPl ? 'Wprowadź dane firmy ręcznie' : 'Enter company data manually'}
                </button>
                {onClose && (
                  <div style={{ marginTop: '0.75rem' }}>
                    <button
                      type="button"
                      onClick={onClose}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#475569',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      {isPl ? 'Pomiń i najpierw zobacz system →' : 'Skip for now & explore the system →'}
                    </button>
                  </div>
                )}
              </div>
            </form>
          </div>
        )}

        {/* ── STEP 2: Dane Twojej firmy (Screenshot 2) ──────────────────────── */}
        {step === 'verify_company' && (
          <div>
            <button
              type="button"
              onClick={() => setStep('nip_input')}
              style={{
                background: 'none',
                border: 'none',
                color: '#1d4ed8',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                marginBottom: '1rem',
                padding: 0
              }}
            >
              <ArrowLeft size={16} />
              <span>{isPl ? 'Powrót' : 'Back'}</span>
            </button>

            <h2 style={{ fontSize: '1.45rem', fontWeight: 700, color: '#0f172a', margin: '0 0 0.5rem 0' }}>
              {isPl ? 'Dane Twojej firmy' : 'Your Company Data'}
            </h2>
            <p style={{ fontSize: '0.92rem', color: '#64748b', lineHeight: 1.5, margin: '0 0 1.75rem 0' }}>
              {isPl 
                ? 'Przed wyborem usługi prosimy sprawdzić poprawność zaimportowanych danych.' 
                : 'Please verify the accuracy of your imported business registry details.'}
            </p>

            {/* Readonly Summary Display matching Screenshot 2 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginBottom: '2rem' }}>
              <div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600 }}>
                  NIP
                </div>
                {isManualEdit ? (
                  <input
                    type="text"
                    value={formData.nip}
                    onChange={(e) => setFormData(p => ({ ...p, nip: e.target.value }))}
                    className="form-input"
                    style={{ marginTop: '0.25rem' }}
                  />
                ) : (
                  <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#0f172a', marginTop: '0.2rem' }}>
                    {formData.nip || '—'}
                  </div>
                )}
              </div>

              <div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600 }}>
                  {isPl ? 'Nazwa działalności' : 'Company Name'}
                </div>
                {isManualEdit ? (
                  <input
                    type="text"
                    value={formData.companyName}
                    onChange={(e) => setFormData(p => ({ ...p, companyName: e.target.value }))}
                    className="form-input"
                    style={{ marginTop: '0.25rem' }}
                  />
                ) : (
                  <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#0f172a', marginTop: '0.2rem' }}>
                    {formData.companyName || '—'}
                  </div>
                )}
              </div>

              <div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600 }}>
                  {isPl ? 'Forma prawna' : 'Legal Form'}
                </div>
                <div style={{ fontSize: '1.02rem', color: '#1e293b', marginTop: '0.2rem' }}>
                  {isPl ? 'jednoosobowa działalność gospodarcza' : 'Sole Proprietorship (JDG)'}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600 }}>
                    {isPl ? 'Adres' : 'Address'}
                  </div>
                  {isManualEdit ? (
                    <input
                      type="text"
                      value={formData.street}
                      onChange={(e) => setFormData(p => ({ ...p, street: e.target.value }))}
                      className="form-input"
                      style={{ marginTop: '0.25rem' }}
                    />
                  ) : (
                    <div style={{ fontSize: '1.02rem', fontWeight: 600, color: '#0f172a', marginTop: '0.2rem' }}>
                      {formData.street || '—'}
                    </div>
                  )}
                </div>

                <div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600 }}>
                    {isPl ? 'Miasto i kod pocztowy' : 'City & Postal Code'}
                  </div>
                  {isManualEdit ? (
                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.25rem' }}>
                      <input
                        type="text"
                        value={formData.city}
                        onChange={(e) => setFormData(p => ({ ...p, city: e.target.value }))}
                        className="form-input"
                        placeholder="Miasto"
                      />
                      <input
                        type="text"
                        value={formData.postalCode}
                        onChange={(e) => setFormData(p => ({ ...p, postalCode: e.target.value }))}
                        className="form-input"
                        placeholder="00-000"
                        style={{ width: '90px' }}
                      />
                    </div>
                  ) : (
                    <div style={{ fontSize: '1.02rem', fontWeight: 600, color: '#0f172a', marginTop: '0.2rem' }}>
                      {[formData.postalCode, formData.city].filter(Boolean).join(' ') || '—'}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Confirm Data Button */}
            <button
              type="button"
              onClick={() => setStep(role === 'accountant' ? 'welcome' : 'accounting_setup')}
              style={{
                width: '100%',
                padding: '0.85rem',
                borderRadius: '10px',
                backgroundColor: '#1d4ed8',
                color: '#ffffff',
                border: 'none',
                fontSize: '0.98rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
                boxShadow: '0 4px 6px -1px rgba(29, 78, 216, 0.25)'
              }}
            >
              <span>{isPl ? 'Potwierdź dane' : 'Confirm Data'}</span>
            </button>

            {/* Edit toggle */}
            <div style={{ marginTop: '1.25rem', textAlign: 'center' }}>
              <button
                type="button"
                onClick={() => setIsManualEdit(!isManualEdit)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#1d4ed8',
                  fontSize: '0.86rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem'
                }}
              >
                <span>{isPl ? 'Coś się nie zgadza? Popraw lub wprowadź dane firmy' : 'Something incorrect? Edit company details'}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 3: Ustawienia księgowe (Screenshot 3) ────────────────────── */}
        {step === 'accounting_setup' && (
          <div>
            <button
              type="button"
              onClick={() => setStep('verify_company')}
              style={{
                background: 'none',
                border: 'none',
                color: '#1d4ed8',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                marginBottom: '1rem',
                padding: 0
              }}
            >
              <ArrowLeft size={16} />
              <span>{isPl ? 'Powrót' : 'Back'}</span>
            </button>

            <h2 style={{ fontSize: '1.45rem', fontWeight: 700, color: '#0f172a', margin: '0 0 0.5rem 0' }}>
              {isPl ? 'Ustawienia księgowe' : 'Accounting Settings'}
            </h2>
            <p style={{ fontSize: '0.92rem', color: '#64748b', lineHeight: 1.5, margin: '0 0 1.5rem 0' }}>
              {isPl 
                ? 'Zanim przejdziesz do aplikacji, prosimy, zdefiniuj najważniejsze ustawienia. Twoje wybory pomogą nam spersonalizować ustawienia konta.' 
                : 'Before heading to your dashboard, let us configure the foundational tax settings for your business.'}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              {/* Question 1: Czy jesteś płatnikiem VAT? */}
              <div>
                <label style={{ display: 'block', fontSize: '0.92rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.65rem' }}>
                  {isPl ? 'Czy jesteś płatnikiem VAT?' : 'Are you an active VAT payer?'}
                </label>

                {/* White List Callout Box */}
                {formData.isWhiteListVat && (
                  <div style={{
                    padding: '0.85rem 1rem',
                    borderRadius: '10px',
                    border: '1px dashed #3b82f6',
                    backgroundColor: '#eff6ff',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.75rem',
                    marginBottom: '0.85rem'
                  }}>
                    <div style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '50%',
                      backgroundColor: '#3b82f6',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: '2px'
                    }}>
                      <ShieldCheck size={18} />
                    </div>
                    <div>
                      <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#1e40af' }}>
                        {isPl ? 'Twoja firma jest na białej liście VAT' : 'Your company is on the VAT White List'}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '0.2rem', lineHeight: 1.4 }}>
                        {isPl 
                          ? 'Twoja firma znajduje się na białej liście jako czynny płatnik VAT. Uzupełniliśmy tą informację za Ciebie.' 
                          : 'Your company was verified as an Active VAT Payer on the Ministry of Finance registry. Pre-filled automatically.'}
                      </div>
                    </div>
                  </div>
                )}

                {/* VAT Radios */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                  <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.75rem 1rem',
                    borderRadius: '8px',
                    border: formData.vatStatus === 'active' ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                    backgroundColor: formData.vatStatus === 'active' ? '#f0f7ff' : '#ffffff',
                    cursor: 'pointer',
                    fontWeight: 600,
                    fontSize: '0.88rem',
                    color: '#0f172a'
                  }}>
                    <span>{isPl ? 'Tak, jestem' : 'Yes, I am'}</span>
                    <input
                      type="radio"
                      name="vatStatus"
                      checked={formData.vatStatus === 'active'}
                      onChange={() => setFormData(p => ({ ...p, vatStatus: 'active' }))}
                      style={{ accentColor: '#1d4ed8' }}
                    />
                  </label>

                  <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.75rem 1rem',
                    borderRadius: '8px',
                    border: formData.vatStatus === 'exempt' ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                    backgroundColor: formData.vatStatus === 'exempt' ? '#f0f7ff' : '#ffffff',
                    cursor: 'pointer',
                    fontWeight: 500,
                    fontSize: '0.88rem',
                    color: '#475569'
                  }}>
                    <span>{isPl ? 'Nie, nie jestem' : 'No, VAT Exempt'}</span>
                    <input
                      type="radio"
                      name="vatStatus"
                      checked={formData.vatStatus === 'exempt'}
                      onChange={() => setFormData(p => ({ ...p, vatStatus: 'exempt' }))}
                      style={{ accentColor: '#1d4ed8' }}
                    />
                  </label>
                </div>

                {formData.vatStatus === 'active' && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    padding: '0.65rem 0.85rem',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff'
                  }}>
                    <Calendar size={16} style={{ color: '#64748b' }} />
                    <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                      {isPl ? 'Miesiąc rejestracji jako płatnik VAT:' : 'VAT Registration Month:'}
                    </div>
                    <input
                      type="text"
                      value={formData.vatRegistrationMonth}
                      onChange={(e) => setFormData(p => ({ ...p, vatRegistrationMonth: e.target.value }))}
                      placeholder="12-2025"
                      style={{
                        border: 'none',
                        outline: 'none',
                        fontSize: '0.9rem',
                        fontWeight: 600,
                        color: '#0f172a',
                        marginLeft: 'auto',
                        width: '90px',
                        textAlign: 'right'
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Question 2: Jaka jest Twoja forma opodatkowania? */}
              <div>
                <label style={{ display: 'block', fontSize: '0.92rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.65rem' }}>
                  {isPl ? 'Jaka jest Twoja forma opodatkowania?' : 'What is your taxation regime?'}
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.65rem' }}>
                  <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.75rem 0.9rem',
                    borderRadius: '8px',
                    border: formData.taxScheme === 'scale' ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                    backgroundColor: formData.taxScheme === 'scale' ? '#f0f7ff' : '#ffffff',
                    cursor: 'pointer',
                    fontSize: '0.84rem',
                    fontWeight: 500,
                    color: '#0f172a'
                  }}>
                    <span>{isPl ? 'Skala 12% / 32%' : 'Scale 12% / 32%'}</span>
                    <input
                      type="radio"
                      name="taxScheme"
                      checked={formData.taxScheme === 'scale'}
                      onChange={() => setFormData(p => ({ ...p, taxScheme: 'scale' }))}
                      style={{ accentColor: '#1d4ed8' }}
                    />
                  </label>

                  <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.75rem 0.9rem',
                    borderRadius: '8px',
                    border: formData.taxScheme === 'flat' ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                    backgroundColor: formData.taxScheme === 'flat' ? '#f0f7ff' : '#ffffff',
                    cursor: 'pointer',
                    fontSize: '0.84rem',
                    fontWeight: 500,
                    color: '#0f172a'
                  }}>
                    <span>{isPl ? 'Liniowy 19%' : 'Flat Tax 19%'}</span>
                    <input
                      type="radio"
                      name="taxScheme"
                      checked={formData.taxScheme === 'flat'}
                      onChange={() => setFormData(p => ({ ...p, taxScheme: 'flat' }))}
                      style={{ accentColor: '#1d4ed8' }}
                    />
                  </label>

                  <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.75rem 0.9rem',
                    borderRadius: '8px',
                    border: formData.taxScheme === 'ryczalt' ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                    backgroundColor: formData.taxScheme === 'ryczalt' ? '#f0f7ff' : '#ffffff',
                    cursor: 'pointer',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    color: '#0f172a'
                  }}>
                    <span>{isPl ? 'Ryczałt' : 'Ryczałt'}</span>
                    <input
                      type="radio"
                      name="taxScheme"
                      checked={formData.taxScheme === 'ryczalt'}
                      onChange={() => setFormData(p => ({ ...p, taxScheme: 'ryczalt' }))}
                      style={{ accentColor: '#1d4ed8' }}
                    />
                  </label>
                </div>
              </div>

              {/* Question 3: Jaki jest Twój adres zamieszkania? */}
              <div>
                <label style={{ display: 'block', fontSize: '0.92rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.65rem' }}>
                  {isPl ? 'Jaki jest Twój adres zamieszkania?' : 'What is your residential address?'}
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.75rem 1rem',
                    borderRadius: '8px',
                    border: formData.residenceAddressSameAsCompany ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                    backgroundColor: formData.residenceAddressSameAsCompany ? '#f0f7ff' : '#ffffff',
                    cursor: 'pointer',
                    fontSize: '0.88rem',
                    fontWeight: 600,
                    color: '#0f172a'
                  }}>
                    <span>{isPl ? 'Taki jak adres firmy' : 'Same as business address'}</span>
                    <input
                      type="radio"
                      name="residenceAddress"
                      checked={formData.residenceAddressSameAsCompany}
                      onChange={() => setFormData(p => ({ ...p, residenceAddressSameAsCompany: true }))}
                      style={{ accentColor: '#1d4ed8' }}
                    />
                  </label>

                  <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.75rem 1rem',
                    borderRadius: '8px',
                    border: !formData.residenceAddressSameAsCompany ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                    backgroundColor: !formData.residenceAddressSameAsCompany ? '#f0f7ff' : '#ffffff',
                    cursor: 'pointer',
                    fontSize: '0.88rem',
                    fontWeight: !formData.residenceAddressSameAsCompany ? 600 : 500,
                    color: !formData.residenceAddressSameAsCompany ? '#0f172a' : '#475569'
                  }}>
                    <span>{isPl ? 'Inny' : 'Different address'}</span>
                    <input
                      type="radio"
                      name="residenceAddress"
                      checked={!formData.residenceAddressSameAsCompany}
                      onChange={() => setFormData(p => ({ ...p, residenceAddressSameAsCompany: false }))}
                      style={{ accentColor: '#1d4ed8' }}
                    />
                  </label>
                </div>

                {!formData.residenceAddressSameAsCompany && (
                  <div style={{
                    marginTop: '0.85rem',
                    padding: '0.9rem 1rem',
                    borderRadius: '10px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.7rem'
                  }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#334155' }}>
                      {isPl ? 'Podaj swój adres zamieszkania (inny niż adres firmy w CEIDG):' : 'Enter your residence address (different from CEIDG business address):'}
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 600, color: '#475569', marginBottom: '0.25rem' }}>
                        {isPl ? 'Ulica i numer domu / lokalu *' : 'Street and house / apt number *'}
                      </label>
                      <input
                        type="text"
                        value={formData.residenceStreet}
                        onChange={(e) => setFormData(p => ({ ...p, residenceStreet: e.target.value }))}
                        placeholder={isPl ? 'np. ul. Marszałkowska 10/5' : 'e.g. Marszałkowska 10/5'}
                        style={{
                          width: '100%',
                          padding: '0.62rem 0.78rem',
                          borderRadius: '8px',
                          border: '1px solid #cbd5e1',
                          backgroundColor: '#ffffff',
                          fontSize: '0.88rem',
                          color: '#0f172a',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '0.65rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 600, color: '#475569', marginBottom: '0.25rem' }}>
                          {isPl ? 'Kod pocztowy *' : 'Postal code *'}
                        </label>
                        <input
                          type="text"
                          value={formData.residencePostalCode}
                          onChange={(e) => setFormData(p => ({ ...p, residencePostalCode: e.target.value }))}
                          placeholder="00-000"
                          maxLength={10}
                          style={{
                            width: '100%',
                            padding: '0.62rem 0.78rem',
                            borderRadius: '8px',
                            border: '1px solid #cbd5e1',
                            backgroundColor: '#ffffff',
                            fontSize: '0.88rem',
                            color: '#0f172a',
                            boxSizing: 'border-box'
                          }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 600, color: '#475569', marginBottom: '0.25rem' }}>
                          {isPl ? 'Miejscowość *' : 'City *'}
                        </label>
                        <input
                          type="text"
                          value={formData.residenceCity}
                          onChange={(e) => setFormData(p => ({ ...p, residenceCity: e.target.value }))}
                          placeholder={isPl ? 'np. Warszawa' : 'e.g. Warsaw'}
                          style={{
                            width: '100%',
                            padding: '0.62rem 0.78rem',
                            borderRadius: '8px',
                            border: '1px solid #cbd5e1',
                            backgroundColor: '#ffffff',
                            fontSize: '0.88rem',
                            color: '#0f172a',
                            boxSizing: 'border-box'
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Question 4: Gdzie rozliczasz podatki? (Urząd Skarbowy) */}
              <div>
                <label style={{ display: 'block', fontSize: '0.92rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.45rem' }}>
                  {isPl ? 'Gdzie rozliczasz podatki?' : 'Which Tax Office do you report to?'}
                </label>
                <select
                  value={formData.taxOffice}
                  onChange={(e) => setFormData(p => ({ ...p, taxOffice: e.target.value }))}
                  style={{
                    width: '100%',
                    padding: '0.75rem 0.85rem',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    fontSize: '0.92rem',
                    color: '#0f172a',
                    outline: 'none',
                    fontWeight: 500
                  }}
                >
                  <option value="">{isPl ? 'Wybierz Urząd Skarbowy' : 'Select Tax Office'}</option>
                  {TAX_OFFICES.map((office, idx) => (
                    <option key={idx} value={office}>{office}</option>
                  ))}
                </select>
              </div>
            </div>

            {lookupError && (
              <div style={{
                marginTop: '1rem',
                padding: '0.65rem 0.85rem',
                borderRadius: '8px',
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#dc2626',
                fontSize: '0.82rem',
                fontWeight: 600
              }}>
                {lookupError}
              </div>
            )}

            {/* Save & Proceed Green Button */}
            <button
              type="button"
              onClick={() => {
                if (!formData.residenceAddressSameAsCompany && (!String(formData.residenceStreet || '').trim() || !String(formData.residenceCity || '').trim())) {
                  setLookupError(isPl ? 'Wpisz ulicę oraz miejscowość dla innego adresu zamieszkania.' : 'Please enter street and city for your different residence address.');
                  return;
                }
                setLookupError('');
                setStep('welcome');
              }}
              style={{
                width: '100%',
                padding: '0.88rem',
                borderRadius: '10px',
                backgroundColor: '#16a34a', // Clean green from screenshot 3
                color: '#ffffff',
                border: 'none',
                fontSize: '1rem',
                fontWeight: 700,
                cursor: 'pointer',
                marginTop: '2rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
                boxShadow: '0 4px 6px -1px rgba(22, 163, 74, 0.3)'
              }}
            >
              <span>{isPl ? 'Zapisz i przejdź do aplikacji' : 'Save and continue to app'}</span>
            </button>
          </div>
        )}

        {/* ── STEP 4: Witaj na pokładzie! (Screenshot 4) ────────────────────── */}
        {step === 'welcome' && (
          <div style={{ textAlign: 'center', padding: '1rem 0.5rem' }}>
            <h2 style={{ fontSize: '1.75rem', fontWeight: 800, color: '#0f172a', margin: '0 0 0.45rem 0', letterSpacing: '-0.02em' }}>
              {(() => {
                const name = getGreetingName();
                if (isPl) return name ? `${name}, witaj na pokładzie!` : 'Witaj na pokładzie!';
                return name ? `${name}, welcome aboard!` : 'Welcome aboard!';
              })()}
            </h2>
            <p style={{ fontSize: '1.05rem', color: '#475569', margin: '0 0 2rem 0' }}>
              {isPl ? 'Cieszymy się, że jesteś z nami' : 'We are excited to have you with us'}
            </p>

            {/* Trophy Illustration matching Screenshot 4 */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '2.25rem'
            }}>
              <div style={{
                width: '120px',
                height: '120px',
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <svg width="100" height="100" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
                  {/* Soft Background Cloud Glow */}
                  <ellipse cx="50" cy="50" rx="42" ry="42" fill="#bfdbfe" opacity="0.6" />
                  
                  {/* Trophy Cup Body */}
                  <path d="M30 25 H70 V45 C70 57 59 67 50 67 C41 67 30 57 30 45 Z" fill="#2563eb" stroke="#1e3a8a" strokeWidth="4" strokeLinejoin="round" />
                  
                  {/* Handles */}
                  <path d="M30 30 C20 30 18 45 30 50" stroke="#1e3a8a" strokeWidth="4" strokeLinecap="round" />
                  <path d="M70 30 C80 30 82 45 70 50" stroke="#1e3a8a" strokeWidth="4" strokeLinecap="round" />
                  
                  {/* Trophy Stem */}
                  <path d="M46 67 H54 V77 H46 Z" fill="#1e3a8a" />
                  
                  {/* Trophy Base Pedestal */}
                  <path d="M32 77 H68 V86 H32 Z" fill="#1e3a8a" rx="2" />
                  <rect x="36" y="81" width="28" height="2" fill="#60a5fa" rx="1" />
                  
                  {/* Star on Cup */}
                  <polygon points="50,33 52,38 58,38 53,42 55,47 50,44 45,47 47,42 42,38 48,38" fill="#ffffff" />
                </svg>
              </div>
            </div>

            {/* Explanatory Body + Quick-Start Guide */}
            <div style={{ maxWidth: '470px', margin: '0 auto 1.5rem auto', color: '#475569', fontSize: '0.92rem', lineHeight: 1.55 }}>
              <p style={{ margin: '0 0 1rem 0' }}>
                {isPl 
                  ? 'Twoje konto oraz dane firmy zostały pomyślnie skonfigurowane. Oto szybka ścieżka startowa, od czego zacząć:' 
                  : 'Your account and company details are configured. Here is a quick 4-step guide on where to start:'}
              </p>
              <div style={{
                textAlign: 'left',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px',
                padding: '0.85rem 1rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                fontSize: '0.82rem',
                color: '#334155'
              }}>
                {role === 'accountant' ? (<>
                  <div><strong>1. {isPl ? 'Dodaj klientów:' : 'Add your clients:'}</strong> {isPl ? 'Na pulpicie w Szybkich akcjach zaproś klienta JDG korzystającego z aplikacji albo dodaj klienta, którego prowadzisz poza nią.' : 'Use Quick Actions on the dashboard to invite a JDG client who uses the app, or add a client you keep books for outside it.'}</div>
                  <div><strong>2. {isPl ? 'Rachunek bankowy:' : 'Bank account:'}</strong> {isPl ? 'W Ustawieniach → Rachunki bankowe dodaj konto, które pojawi się na Twoich fakturach za usługi.' : 'In Settings → Bank accounts add the account printed on your fee invoices.'}</div>
                  <div><strong>3. {isPl ? 'Zamknięcie miesiąca:' : 'Monthly closing:'}</strong> {isPl ? 'W zakładce Klienci weryfikujesz koszty i sprzedaż, a potem publikujesz rozliczenie klientowi.' : 'In Clients you review costs and sales, then publish the settlement to the client.'}</div>
                  <div><strong>4. {isPl ? 'Faktury za usługi:' : 'Fee invoices:'}</strong> {isPl ? 'W Moich fakturach wystawiasz faktury klientom i wysyłasz je do KSeF (połączenie w Ustawieniach → Bezpieczeństwo).' : 'In My Billings you invoice clients and send to KSeF (connect it in Settings → Security).'}</div>
                </>) : (<>
                <div><strong>1. {isPl ? 'Połącz KSeF (pobierz faktury):' : 'Connect KSeF (pull invoices):'}</strong> {isPl ? 'W Ustawieniach → Bezpieczeństwo kliknij Połącz z KSeF przez Profil Zaufany (pobierz plik XML → podpisz na podpis.gov.pl → wgraj w ciągu 10 min), aby automatycznie pobrać faktury sprzedażowe i kosztowe.' : 'In Settings → Security, connect KSeF via Profil Zaufany (download XML → sign at podpis.gov.pl → upload within 10 min) to automatically pull your sales and cost invoices.'}</div>
                <div><strong>2. {isPl ? 'Wystawiaj faktury:' : 'Issue Invoices:'}</strong> {isPl ? 'W lewym menu wybierz Faktury i kliknij +, aby utworzyć fakturę FA(3), wysłać ją do KSeF lub pobrać PDF.' : 'Open Invoices from the left menu and click + to create an FA(3) invoice, send to KSeF, or export PDF.'}</div>
                <div><strong>3. {isPl ? 'Dodaj koszty spoza KSeF:' : 'Log Non-KSeF Costs:'}</strong> {isPl ? 'W zakładce Koszty kliknij +, aby ręcznie dodać zagraniczne faktury lub paragony spoza KSeF.' : 'In Expenses, click + to manually enter foreign invoices or receipts outside KSeF.'}</div>
                <div><strong>4. {isPl ? 'Deklaracje, ZUS i paczka ZIP:' : 'Filings, ZUS & ZIP Pack:'}</strong> {isPl ? 'W Deklaracjach podatkowych sprawdzaj miesięczny JPK_V7M, ZUS DRA, PIT oraz gotową paczkę ZIP dla księgowego.' : 'In Tax Filings, review monthly JPK_V7M, ZUS DRA, annual PIT, and your Accountant ZIP Pack.'}</div>
                </>)}
              </div>
            </div>

            {/* Go to Dashboard Button */}
            <button
              type="button"
              onClick={handleFinishOnboarding}
              style={{
                width: '100%',
                maxWidth: '420px',
                padding: '0.88rem',
                borderRadius: '10px',
                backgroundColor: '#1d4ed8', // Blue button from screenshot 4
                color: '#ffffff',
                border: 'none',
                fontSize: '1rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
                boxShadow: '0 4px 6px -1px rgba(29, 78, 216, 0.3)'
              }}
            >
              <span>{isPl ? 'Przejdź do pulpitu' : 'Go to Dashboard'}</span>
              <ArrowRight size={18} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
