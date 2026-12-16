import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldCheck,
  Share2,
  Cloud,
  Lock,
  Trash2,
  User,
  Folder,
  Image,
  Activity,
  ChevronDown,
  ChevronUp,
  X,
  Check,
  BookOpen,
  FileText,
  Scale,
  Database
} from 'lucide-react';
import { useEscapeKey } from '../utils/useEscapeKey';
import { API_BASE_URL } from '../utils/config';

export default function DataSafetyModal({
  isOpen,
  onClose,
  onOpenSystemGuide,
  lang = 'en',
  initialTab = 'terms',
  variant = 'modal', // 'modal' | 'page' (standalone /terms, /privacy, /dpa)
  requireAcceptance = false,
  onAccept
}) {
  const TAB_BY_SECTION = { terms: 'terms', privacy: 'rodo', rodo: 'rodo', dpa: 'dpa' };
  const PATH_BY_TAB = { terms: '/terms', rodo: '/privacy', dpa: '/dpa' };
  const isPage = variant === 'page';
  const [activeLegalTab, setActiveLegalTab] = useState(TAB_BY_SECTION[initialTab] || 'terms'); // 'terms' | 'rodo' | 'dpa'
  const [expandedItem, setExpandedItem] = useState('personal');
  const [checkedWaiver, setCheckedWaiver] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [legalMeta, setLegalMeta] = useState({
    operatorName: '',
    operatorEmail: '',
    operatorNip: '',
    operatorAddress: '',
    hostingRegion: 'AWS Europe (eu-north-1, Stockholm, EEA)'
  });

  useEscapeKey(isOpen && !requireAcceptance && !isPage, onClose);
  const isPl = lang === 'pl';

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/legal-meta`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.operatorName) {
          setLegalMeta((prev) => ({ ...prev, ...data }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const selectTab = (id) => {
    setActiveLegalTab(id);
    // Standalone pages keep their own address so each document can be linked and bookmarked
    if (isPage) {
      try { window.history.replaceState({}, '', PATH_BY_TAB[id]); } catch { /* ignore */ }
    }
  };

  const toggleItem = (id) => {
    setExpandedItem((prev) => (prev === id ? null : id));
  };

  const handleConfirmAccept = async () => {
    if (!checkedWaiver || !onAccept) return;
    setAccepting(true);
    try {
      await onAccept();
    } finally {
      setAccepting(false);
    }
  };

  const providerLinePl = legalMeta.operatorNip
    ? `${legalMeta.operatorName}, NIP: ${legalMeta.operatorNip}${legalMeta.operatorAddress ? `, ${legalMeta.operatorAddress}` : ''} (kontakt: ${legalMeta.operatorEmail})`
    : `${legalMeta.operatorName} — osoba fizyczna udostępniająca nieodpłatną wersję testową (Beta), kontakt e-mail: ${legalMeta.operatorEmail}`;

  const providerLineEn = legalMeta.operatorNip
    ? `${legalMeta.operatorName}, NIP: ${legalMeta.operatorNip}${legalMeta.operatorAddress ? `, ${legalMeta.operatorAddress}` : ''} (contact: ${legalMeta.operatorEmail})`
    : `${legalMeta.operatorName} — private individual operating this free non-commercial public test build (Beta), contact: ${legalMeta.operatorEmail}`;

  const collectedCategories = [
    {
      id: 'personal',
      icon: User,
      title: isPl ? 'Dane konta i dane firmowe użytkownika' : 'Account & business profile info',
      subtitle: isPl
        ? 'Nazwa firmy, Imię i nazwisko, Adres e-mail, NIP, REGON, Adres, Konta bankowe (IBAN)'
        : 'Company name, Name, Email address, NIP, REGON, Address, Bank IBAN',
      details: isPl
        ? 'Przechowywane wyłącznie w Twoim izolowanym i zaszyfrowanym (AES-256-GCM) katalogu użytkownika w celu generowania faktur sprzedaży, szacowania składek ZUS/PIT/VAT oraz tworzenia plików JPK/KSeF XML.'
        : 'Stored strictly inside your isolated AES-256-GCM encrypted workspace to populate invoices, estimate ZUS/PIT/VAT obligations, and generate JPK/KSeF XML files.'
    },
    {
      id: 'files',
      icon: Folder,
      title: isPl ? 'Pliki i dokumenty księgowe' : 'Accounting files & XML exports',
      subtitle: isPl
        ? 'Faktury PDF, dokumenty kosztowe, pliki XML KSeF i JPK'
        : 'Invoice PDFs, expense documents, KSeF & JPK XML files',
      details: isPl
        ? 'Wgrane faktury kosztowe oraz wystawione faktury sprzedaży zapisywane są w prywatnym katalogu przypisanym wyłącznie do Twojego konta. Możesz je w każdej chwili pobrać lub trwale usunąć jednym kliknięciem.'
        : 'Uploaded expense invoices and issued sales invoices are saved in a private directory dedicated solely to your account. Export or permanently wipe them anytime in one click.'
    },
    {
      id: 'photos',
      icon: Image,
      title: isPl ? 'Logo firmy i załączniki zgłoszeń' : 'Company logo & support attachments',
      subtitle: isPl
        ? 'Logo firmy na faktury PDF oraz opcjonalne zrzuty ekranu w zgłoszeniach błędów'
        : 'Company logo for invoice PDFs and optional Beta bug report screenshots',
      details: isPl
        ? 'Wykorzystywane wyłącznie do umieszczenia logo na wygenerowanych fakturach PDF oraz obsługi zgłoszeń błędów wysyłanych przez użytkownika.'
        : 'Used solely to render your company logo on generated invoice PDFs and troubleshoot bug reports submitted by you.'
    },
    {
      id: 'activity',
      icon: Activity,
      title: isPl ? 'Ustawienia podatkowe i baza kontrahentów' : 'Tax settings & contractor directory',
      subtitle: isPl
        ? 'Forma opodatkowania, kody PKD, dane kontrahentów z faktur'
        : 'Selected tax scheme, PKD codes, invoice counterparty details',
      details: isPl
        ? 'Dane konfiguracyjne służące do automatyzacji obliczeń oraz weryfikacji kontrahentów w oficjalnych rejestrach publicznych (KSeF, GUS, Biała Lista MF, CEIDG, VIES, NBP).'
        : 'Configuration records used to automate calculations and verify counterparties in official public registries (KSeF, GUS, MF White List, CEIDG, VIES, NBP).'
    }
  ];

  const tabs = [
    {
      id: 'terms',
      icon: FileText,
      label: isPl ? '1. Regulamin Beta (UŚUDE)' : '1. Beta Terms (Polish Law)'
    },
    {
      id: 'rodo',
      icon: ShieldCheck,
      label: isPl ? '2. RODO i Cookies (Art. 13)' : '2. GDPR & Cookies'
    },
    {
      id: 'dpa',
      icon: Database,
      label: isPl ? '3. Powierzenie Danych (Art. 28)' : '3. Contractor DPA (Art. 28)'
    }
  ];

  const card = (
      <div
        className={isPage ? 'glass-panel legal-page' : 'modal-card glass-panel'}
        role={isPage ? 'main' : 'dialog'}
        aria-modal={isPage ? undefined : 'true'}
        aria-label={isPl ? 'Regulamin, RODO i Umowa Powierzenia Danych' : 'Terms of Use, GDPR Privacy & Data Processing Agreement'}
        onClick={(e) => e.stopPropagation()}
        style={isPage ? {
          width: '100%',
          maxWidth: '820px',
          margin: '1.5rem auto 3rem',
          padding: '2rem',
          borderRadius: '16px',
          backgroundColor: 'hsl(var(--bg-surface))',
          color: 'hsl(var(--text-primary))'
        } : {
          width: '100%',
          maxWidth: '720px',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '1.7rem',
          borderRadius: '16px',
          border: '1px solid hsla(var(--text-primary) / 0.12)',
          backgroundColor: 'hsl(var(--bg-surface))',
          color: 'hsl(var(--text-primary))',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.65)'
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '0.75rem',
            paddingBottom: '0.9rem',
            borderBottom: '1px solid hsl(var(--border-color) / 0.6)',
            marginBottom: '0.95rem'
          }}
        >
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.72rem', fontWeight: 700, color: 'hsl(var(--accent-primary))', marginBottom: '0.25rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              <Scale size={14} />
              <span>{isPl ? 'ZGODNOŚĆ Z PRAWEM POLSKIM I RODO • PUBLICZNA WERSJA BETA' : 'POLISH LAW & GDPR COMPLIANCE • FREE PUBLIC BETA'}</span>
            </div>
            <h2 style={{ fontSize: '1.22rem', fontWeight: 700, margin: '0 0 0.25rem 0', letterSpacing: '-0.02em' }}>
              {isPl
                ? 'Regulamin Usługi Beta, Polityka Prywatności (RODO) i Powierzenie Danych'
                : 'Beta Terms of Service, Privacy Policy (GDPR/RODO) & Data Processing Agreement'}
            </h2>
            <p style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.48, margin: 0 }}>
              {isPl
                ? `Usługodawca / Administrator Danych: ${providerLinePl}`
                : `Service Provider / Data Controller: ${providerLineEn}`}
            </p>
          </div>

          {!requireAcceptance && onClose && !isPage && (
            <button
              type="button"
              className="modal-close-btn"
              aria-label={isPl ? 'Zamknij' : 'Close'}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Legal Document Switcher Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: '0.45rem',
            marginBottom: '1.1rem'
          }}
        >
          {tabs.map((tabItem) => {
            const IconComp = tabItem.icon;
            const active = activeLegalTab === tabItem.id;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => selectTab(tabItem.id)}
                style={{
                  padding: '0.55rem 0.65rem',
                  borderRadius: '8px',
                  border: active
                    ? '1px solid hsla(var(--accent-primary) / 0.6)'
                    : '1px solid hsla(var(--border-color) / 0.7)',
                  backgroundColor: active
                    ? 'hsla(var(--accent-primary) / 0.14)'
                    : 'hsla(var(--bg-panel) / 0.35)',
                  color: active ? 'hsl(var(--text-primary))' : 'hsl(var(--text-secondary))',
                  fontSize: '0.76rem',
                  fontWeight: active ? 700 : 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.38rem',
                  textAlign: 'center'
                }}
              >
                <IconComp size={14} style={{ color: active ? 'hsl(var(--accent-primary))' : 'inherit', flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tabItem.label}</span>
              </button>
            );
          })}
        </div>

        {/* ── TAB 1: REGULAMIN ŚWIADCZENIA USŁUG DROGĄ ELEKTRONICZNĄ (UŚUDE ART. 8) ── */}
        {activeLegalTab === 'terms' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.79rem', lineHeight: 1.52, color: 'hsl(var(--text-secondary))', marginBottom: '1rem' }}>
            <div>
              <strong style={{ color: 'hsl(var(--text-primary))' }}>
                {isPl ? '§1. Charakter usługi (Nieodpłatna Wersja Testowa Beta): ' : '§1. Nature of Service (Free Non-Commercial Public Beta): '}
              </strong>
              {isPl
                ? `Aplikacja internetowa „The Accountant” jest udostępniana nieodpłatnie w celach testowych i ewaluacyjnych (Public Beta) na zasadzie „tak jak jest” (as-is) przez: ${providerLinePl}. Korzystanie z aplikacji nie wiąże się z żadnymi opłatami subskrypcyjnymi.`
                : `"The Accountant" web application is provided free of charge for public testing and evaluation ("as-is" Public Beta) by: ${providerLineEn}. No subscription fees apply during the Beta period.`}
            </div>

            <div>
              <strong style={{ color: 'hsl(var(--text-primary))' }}>
                {isPl ? '§2. Brak doradztwa podatkowego i księgowego (Wyłączenie odpowiedzialności): ' : '§2. No Licensed Tax Advisory or Certified Bookkeeping: '}
              </strong>
              {isPl
                ? 'Aplikacja stanowi wyłącznie samoobsługowe narzędzie informatyczne wspomagające wystawianie faktur, komunikację z publicznymi interfejsami API (KSeF, GUS, Biała Lista MF, CEIDG, NBP) oraz pomocnicze szacowanie zobowiązań podatkowych i składek ZUS. Korzystanie z aplikacji NIE stanowi doradztwa podatkowego w rozumieniu art. 2 Ustawy z dnia 5 lipca 1996 r. o doradztwie podatkowym ani usługowego prowadzenia ksiąg rachunkowych. Wyłączną odpowiedzialność za poprawność danych wysyłanych do KSeF, Urzędu Skarbowego (JPK_V7M, PIT) oraz ZUS (DRA) ponosi Użytkownik (podatnik).'
                : 'The software operates strictly as a self-service IT calculation and XML formatting tool connecting on user request to official public APIs (KSeF, GUS, MF White List, CEIDG, NBP). It does NOT constitute licensed tax advisory ("doradztwo podatkowe" under the Polish Tax Advisory Act of 5 July 1996) or certified accounting services. The User (taxpayer) bears sole legal responsibility for verifying all figures before submitting invoices to KSeF or filings (JPK_V7M, PIT, ZUS DRA) to authorities.'}
            </div>

            <div>
              <strong style={{ color: 'hsl(var(--text-primary))' }}>
                {isPl ? '§3. Wymagania techniczne i zasady bezpieczeństwa: ' : '§3. Technical Requirements & Acceptable Use: '}
              </strong>
              {isPl
                ? 'Do korzystania z aplikacji wymagana jest aktualna przeglądarka z obsługą HTTPS/TLS oraz połączenie z Internetem. Zakazane jest dostarczanie przez Użytkownika treści o charakterze bezprawnym (art. 8 ust. 3 pkt 2 lit. b UŚUDE) oraz podejmowanie prób obchodzenia zabezpieczeń. Użytkownik może w każdej chwili rozwiązać umowę poprzez natychmiastowe usunięcie konta w Ustawienia → Bezpieczeństwo.'
                : 'Requires a modern HTTPS-enabled browser and internet connection. Submitting unlawful content (Art. 8(3)(2)(b) Polish Electronic Services Act) or probing security boundaries is prohibited. Users may terminate usage at any time via 1-click account deletion in Settings → Security.'}
            </div>

            <div>
              <strong style={{ color: 'hsl(var(--text-primary))' }}>
                {isPl ? '§4. Zgłaszanie błędów i tryb reklamacyjny: ' : '§4. Bug Reports & Complaint Procedure: '}
              </strong>
              {isPl
                ? `Wszelkie błędy wersji Beta oraz reklamacje dotyczące działania usługi elektronicznej można zgłaszać przez wbudowany przycisk „Zgłoś błąd” lub mailowo na adres ${legalMeta.operatorEmail}. Zgłoszenia rozpatrywane są drogą elektroniczną w terminie do 14 dni.`
                : `Beta bug reports and service complaints may be submitted via the built-in "Report Bug" button or emailed to ${legalMeta.operatorEmail}, and are answered electronically within 14 days.`}
            </div>
          </div>
        )}

        {/* ── TAB 2: POLITYKA PRYWATNOŚCI RODO (ART. 13 GDPR) ── */}
        {activeLegalTab === 'rodo' && (
          <div style={{ marginBottom: '1rem' }}>
            <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5, marginBottom: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div>
                <strong style={{ color: 'hsl(var(--text-primary))' }}>
                  {isPl ? 'Administrator Danych Osobowych (Art. 13 RODO): ' : 'Data Controller (GDPR Art. 13): '}
                </strong>
                {isPl ? providerLinePl : providerLineEn}.
              </div>
              <div>
                <strong style={{ color: 'hsl(var(--text-primary))' }}>
                  {isPl ? 'Cel i podstawa prawna: ' : 'Purpose & Legal Basis: '}
                </strong>
                {isPl
                  ? 'Świadczenie usługi elektronicznego konta użytkownika (Art. 6 ust. 1 lit. b RODO) oraz zapewnienie bezpieczeństwa systemu i ochrony przed nadużyciami (Art. 6 ust. 1 lit. f RODO).'
                  : 'Provision of your electronic workspace account (GDPR Art. 6(1)(b)) and system security / abuse prevention (GDPR Art. 6(1)(f)).'}
              </div>
              <div>
                <strong style={{ color: 'hsl(var(--text-primary))' }}>
                  {isPl ? 'Lokalizacja serwerów i podmioty przetwarzające: ' : 'EU Hosting & Sub-processors: '}
                </strong>
                {isPl
                  ? `Dane przechowywane są wyłącznie na terenie Europejskiego Obszaru Gospodarczego — ${legalMeta.hostingRegion} — z szyfrowaniem spoczynkowym AES-256-GCM.`
                  : `All workspace data is hosted strictly inside the European Economic Area — ${legalMeta.hostingRegion} — encrypted at rest via AES-256-GCM.`}
              </div>
            </div>

            {/* Accordion of data categories */}
            <div style={{ padding: '0.5rem 0', borderTop: '1px solid hsl(var(--border-color) / 0.5)', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', marginBottom: '0.85rem' }}>
              <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', marginBottom: '0.4rem' }}>
                <Cloud size={15} style={{ color: 'hsl(var(--accent-primary))' }} />
                <strong style={{ fontSize: '0.84rem' }}>
                  {isPl ? 'Kategorie danych w izolowanym katalogu konta' : 'Categories stored in isolated encrypted storage'}
                </strong>
              </div>
              {collectedCategories.map((cat, idx) => {
                const IconComp = cat.icon;
                const isExpanded = isPage || expandedItem === cat.id;
                return (
                  <div
                    key={cat.id}
                    onClick={() => toggleItem(cat.id)}
                    style={{
                      padding: '0.5rem 0.35rem',
                      borderTop: idx > 0 ? '1px solid hsl(var(--border-color) / 0.35)' : 'none',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                        <IconComp size={14} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0 }} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.8rem' }}>{cat.title}</div>
                          <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {cat.subtitle}
                          </div>
                        </div>
                      </div>
                      {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </div>
                    {isExpanded && (
                      <div style={{ marginTop: '0.38rem', paddingLeft: '1.45rem', fontSize: '0.75rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
                        {cat.details}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.76rem', color: 'hsl(var(--text-secondary))' }}>
              <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start' }}>
                <Share2 size={14} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0, marginTop: '2px' }} />
                <span>
                  {isPl
                    ? 'Brak sprzedaży i profilowania reklamowego danych. Prawa użytkownika (Art. 15–21 RODO): dostęp, sprostowanie, eksport pełnej kopii JSON (Art. 20), trwałe usunięcie konta i plików jednym kliknięciem (Art. 17) oraz prawo wniesienia skargi do Prezesa Urzędu Ochrony Danych Osobowych (UODO).'
                    : 'Zero ad profiling or third-party data sales. Your GDPR rights (Art. 15–21): access, rectification, 1-click JSON export (Art. 20), 1-click permanent account & file wipe (Art. 17), and the right to lodge a complaint with the Polish Data Protection Authority (Prezes UODO).'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start' }}>
                <Lock size={14} style={{ color: 'hsl(var(--accent-success))', flexShrink: 0, marginTop: '2px' }} />
                <span>
                  {isPl
                    ? 'Hasła są solone i haszowane (scrypt), transmisja chroniona TLS/HTTPS, z obsługą kluczy sprzętowych Passkey i kodów TOTP 2FA.'
                    : 'Passwords are salted & hashed (scrypt), transport encrypted via TLS/HTTPS, with Passkey & RFC 6238 TOTP 2FA support.'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start' }}>
                <ShieldCheck size={14} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0, marginTop: '2px' }} />
                <span>
                  <strong style={{ color: 'hsl(var(--text-primary))' }}>
                    {isPl ? 'Polityka Plików Cookies (PKE): ' : 'Cookie Policy (ePrivacy): '}
                  </strong>
                  {isPl
                    ? 'Aplikacja wykorzystuje wyłącznie jeden niezbędny plik cookie uwierzytelniający sesję (acc_session — HttpOnly, Secure, SameSite=Lax) oraz lokalną pamięć przeglądarki (localStorage) do zapisu motywu i języka. Nie stosujemy żadnych ciasteczek reklamowych, analitycznych ani śledzących (brak obowiązku banera zgód marketingowych). Liczymy jedynie łączną liczbę otwarć stron publicznych w danym dniu (adres strony i źródło wejścia) – bez plików cookie, adresów IP i identyfikatorów.'
                    : 'This app sets strictly one essential session cookie (acc_session — HttpOnly, Secure, SameSite=Lax) plus browser localStorage for UI theme and language. Zero analytics, ad-tech, or third-party tracking cookies are used. We only count how many times public pages are opened per day (page address and traffic source) – with no cookies, IP addresses or identifiers.'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* ── TAB 3: UMOWA POWIERZENIA PRZETWARZANIA DANYCH (RODO ART. 28 — DPA) ── */}
        {activeLegalTab === 'dpa' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.79rem', lineHeight: 1.52, color: 'hsl(var(--text-secondary))', marginBottom: '1rem' }}>
            <div>
              <strong style={{ color: 'hsl(var(--text-primary))' }}>
                {isPl ? '§1. Przedmiot powierzenia (Art. 28 RODO): ' : '§1. Scope of Data Processing Agreement (GDPR Art. 28): '}
              </strong>
              {isPl
                ? 'W zakresie, w jakim Użytkownik wprowadza do aplikacji lub pobiera z KSeF faktury zawierające dane osobowe swoich kontrahentów, klientów lub dostawców (np. imiona i nazwiska osób fizycznych prowadzących JDG, numery NIP, adresy, adresy e-mail, numery rachunków IBAN), Użytkownik występuje jako Administrator tych danych, natomiast Usługodawca działa wyłącznie jako Podmiot przetwarzający (Procesor).'
                : 'Whenever you enter or sync invoices containing personal data of your clients, suppliers, or sole-proprietor counterparties (names, NIPs, addresses, emails, IBANs), you act as the Data Controller ("Administrator") and the Service Provider acts strictly as your Data Processor ("Podmiot przetwarzający") under GDPR Art. 28.'}
            </div>

            <div>
              <strong style={{ color: 'hsl(var(--text-primary))' }}>
                {isPl ? '§2. Charakter, cel i czas trwania przetwarzania: ' : '§2. Purpose, Nature & Duration: '}
              </strong>
              {isPl
                ? 'Powierzone dane przetwarzane są wyłącznie na udokumentowane polecenie Użytkownika (poprzez funkcje interfejsu aplikacji: wystawianie faktur, synchronizacja KSeF, ewidencja księgowa i eksport JPK/PDF) przez okres posiadania aktywnego konta.'
                : 'Entrusted counterparty records are processed exclusively on your instructions triggered through workspace actions (invoicing, KSeF sync, tax ledger computation, PDF/JPK export) for the duration of your active account.'}
            </div>

            <div>
              <strong style={{ color: 'hsl(var(--text-primary))' }}>
                {isPl ? '§3. Środki techniczne Art. 32 RODO i podpowierzenie: ' : '§3. Art. 32 Security Measures & Sub-processors: '}
              </strong>
              {isPl
                ? `Podmiot przetwarzający stosuje szyfrowanie plików algorytmem AES-256-GCM, izolację katalogów użytkowników, szyfrowanie TLS oraz uwierzytelnianie wieloskładnikowe. Użytkownik wyraża ogólną zgodę na dalsze powierzenie hostingu serwerowego w EOG (${legalMeta.hostingRegion}).`
                : `The Processor enforces per-user directory isolation, AES-256-GCM encryption at rest, TLS encryption in transit, and MFA controls. You authorize EEA cloud infrastructure sub-processing (${legalMeta.hostingRegion}).`}
            </div>

            <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start' }}>
              <Trash2 size={15} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong style={{ color: 'hsl(var(--text-primary))' }}>
                  {isPl ? '§4. Zwrot i trwałe usunięcie danych po zakończeniu umowy: ' : '§4. Data Return & Immediate Erasure on Termination: '}
                </strong>
                {isPl
                  ? 'Użytkownik może w dowolnej chwili pobrać pełne archiwum powierzonych danych (eksport JSON/XML/PDF), a z chwilą kliknięcia „Usuń konto” w Ustawienia → Bezpieczeństwo wszystkie powierzone dane kontrahentów oraz pliki faktur są niezwłocznie i nieodwracalnie usuwane z serwera.'
                  : 'You may export a complete archive of entrusted records at any time, and triggering "Delete Account" in Settings → Security immediately and irreversibly wipes all counterparty records and invoice files from the server.'}
              </div>
            </div>
          </div>
        )}

        {/* Footer / Mandatory Acceptance Gate */}
        {requireAcceptance ? (
          <div
            style={{
              paddingTop: '0.95rem',
              borderTop: '1px solid hsla(var(--text-primary) / 0.1)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem'
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.65rem',
                fontSize: '0.8rem',
                lineHeight: 1.48,
                cursor: 'pointer',
                padding: '0.75rem 0.9rem',
                borderRadius: '10px',
                backgroundColor: checkedWaiver ? 'hsla(var(--accent-primary) / 0.1)' : 'hsla(var(--bg-panel) / 0.4)',
                border: `1px solid ${checkedWaiver ? 'hsla(var(--accent-primary) / 0.35)' : 'hsla(var(--text-primary) / 0.08)'}`
              }}
            >
              <input
                type="checkbox"
                checked={checkedWaiver}
                onChange={(e) => setCheckedWaiver(e.target.checked)}
                style={{ marginTop: '3px', flexShrink: 0 }}
              />
              <span>
                {isPl
                  ? 'Akceptuję Regulamin Nieodpłatnej Wersji Testowej (Beta), zapoznałem(-am) się z Klauzulą RODO (Art. 13) oraz zawieram elektroniczną Umowę Powierzenia Przetwarzania Danych Kontrahentów (Art. 28 RODO). Rozumiem, że aplikacja nie stanowi doradztwa podatkowego i samodzielnie zweryfikuję deklaracje przed wysyłką.'
                  : 'I accept the Free Public Beta Terms of Service, acknowledge the GDPR Privacy Notice (Art. 13), and agree to the Contractor Data Processing Agreement (GDPR Art. 28). I understand this software is not licensed tax advisory and I will verify all tax filings before submission.'}
              </span>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!checkedWaiver || accepting}
                onClick={handleConfirmAccept}
                style={{
                  padding: '0.65rem 1.4rem',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  opacity: checkedWaiver ? 1 : 0.55
                }}
              >
                <Check size={16} />
                <span>
                  {accepting
                    ? (isPl ? 'Zapisywanie...' : 'Saving...')
                    : (isPl ? 'Akceptuję — Wejdź do aplikacji' : 'Accept & Enter Workspace')}
                </span>
              </button>
            </div>
          </div>
        ) : !isPage && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '0.85rem', borderTop: '1px solid hsl(var(--border-color) / 0.6)' }}>
            {onOpenSystemGuide ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onOpenSystemGuide()}
                style={{ padding: '0.5rem 1rem', fontSize: '0.82rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <BookOpen size={14} />
                {isPl ? 'O aplikacji i funkcjach' : 'About & Features'}
              </button>
            ) : <span />}
            <button
              type="button"
              className="btn btn-primary"
              onClick={onClose}
              style={{ padding: '0.55rem 1.35rem', fontSize: '0.85rem', fontWeight: 600 }}
            >
              {isPl ? 'Rozumiem i zamknij' : 'Got it, close'}
            </button>
          </div>
        )}
      </div>
  );

  if (isPage) return card;

  return createPortal(
    <div
      className="modal-overlay"
      onClick={() => {
        if (!requireAcceptance && onClose) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(9, 11, 17, 0.84)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '1.25rem'
      }}
    >
      {card}
    </div>,
    document.body
  );
}
