import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { FileText, X, Download, Printer, CheckCircle2, ShieldCheck, ExternalLink, Copy, Calendar, User, Building2 } from 'lucide-react';
import { getWarsawDateParts } from '../utils/taxBaseline';

export default function UplModal({ settings = {}, onClose, isPl = true }) {
  // Taxpayer details
  const [taxpayerNip, setTaxpayerNip] = useState(settings?.nip || '');
  const [taxpayerName, setTaxpayerName] = useState(settings?.companyName || settings?.ownerName || '');
  const [taxpayerStreet, setTaxpayerStreet] = useState(settings?.street || '');
  const [taxpayerCity, setTaxpayerCity] = useState(settings?.city || '');
  const [taxpayerPostalCode, setTaxpayerPostalCode] = useState(settings?.postalCode || '');
  const [taxOffice, setTaxOffice] = useState(settings?.taxOffice || settings?.taxOfficeCode || 'Pierwszy Urząd Skarbowy');

  // Accountant / Representative details
  const [accountantName, setAccountantName] = useState(settings?.accountantName || settings?.accountantContact || '');
  const [accountantTaxId, setAccountantTaxId] = useState(settings?.accountantNip || settings?.accountantPesel || '');
  const [accountantEmail, setAccountantEmail] = useState(settings?.accountantEmail || '');
  const [accountantAddress, setAccountantAddress] = useState(settings?.accountantAddress || '');

  // Scope & Date
  const todayStr = getWarsawDateParts(new Date()).ymd;
  const [startDate, setStartDate] = useState(todayStr);
  const [isIndefinite, setIsIndefinite] = useState(true);
  const [endDate, setEndDate] = useState('');
  const [copied, setCopied] = useState(false);

  const lightInputStyle = {
    width: '100%',
    padding: '0.45rem',
    fontSize: '0.84rem',
    borderRadius: '6px',
    backgroundColor: '#ffffff',
    color: '#0f172a',
    border: '1px solid #cbd5e1'
  };

  const cleanNip = String(taxpayerNip).replace(/\D/g, '');

  const generateUplXml = () => {
    const nowIso = new Date().toISOString();
    return `<?xml version="1.0" encoding="UTF-8"?>
<Deklaracja xmlns="http://crd.gov.pl/wzor/2017/09/05/4444/" xmlns:etd="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2016/01/25/eD/DefinicjeTypy/">
  <Naglowek>
    <KodFormularza kodSystemowy="UPL-1 (3)" wersjaSchemy="1-0E">UPL-1</KodFormularza>
    <WariantFormularza>3</WariantFormularza>
    <CelZlozenia poz="P_6">1</CelZlozenia>
    <DataWytworzenia>${nowIso}</DataWytworzenia>
    <NazwaUrzedu>${taxOffice}</NazwaUrzedu>
  </Naglowek>
  <Podmiot1 rola="Mocodawca">
    <OsobaFizyczna>
      <etd:NIP>${cleanNip}</etd:NIP>
      <etd:ImiePierwsze>${taxpayerName.split(' ')[0] || ''}</etd:ImiePierwsze>
      <etd:Nazwisko>${taxpayerName.split(' ').slice(1).join(' ') || taxpayerName}</etd:Nazwisko>
      <AdresZamieszkaniaSiedziby>
        <etd:Ulica>${taxpayerStreet}</etd:Ulica>
        <etd:KodPocztowy>${taxpayerPostalCode}</etd:KodPocztowy>
        <etd:Miejscowosc>${taxpayerCity}</etd:Miejscowosc>
      </AdresZamieszkaniaSiedziby>
    </OsobaFizyczna>
  </Podmiot1>
  <Podmiot2 rola="Pelnomocnik">
    <OsobaFizyczna>
      <etd:Identyfikator>${accountantTaxId || 'BRAK'}</etd:Identyfikator>
      <etd:ImiePierwsze>${accountantName.split(' ')[0] || ''}</etd:ImiePierwsze>
      <etd:Nazwisko>${accountantName.split(' ').slice(1).join(' ') || accountantName}</etd:Nazwisko>
      <etd:Email>${accountantEmail}</etd:Email>
      <etd:AdresDoDoreczen>${accountantAddress || 'Jak wyżej'}</etd:AdresDoDoreczen>
    </OsobaFizyczna>
  </Podmiot2>
  <PozycjeSzczegolowe>
    <P_19>${startDate}</P_19>
    ${!isIndefinite && endDate ? `<P_20>${endDate}</P_20>` : '<P_20_Bezterminowo>true</P_20_Bezterminowo>'}
    <P_Zakres>Pełnomocnictwo do podpisywania deklaracji składanej za pomocą środków komunikacji elektronicznej (art. 80a Ordynacji podatkowej)</P_Zakres>
  </PozycjeSzczegolowe>
</Deklaracja>`;
  };

  const handleDownloadXml = () => {
    const xml = generateUplXml();
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `UPL-1_${cleanNip || 'pelnomocnictwo'}_${todayStr}.xml`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(isPl ? 'Pobrano plik XML UPL-1!' : 'Downloaded UPL-1 XML file!');
  };

  const handlePrint = () => {
    window.print();
  };

  const handleCopySummary = () => {
    const text = `UPL-1 (Pełnomocnictwo do podpisywania deklaracji elektronicznych)
Mocodawca (Podatnik): ${taxpayerName} (NIP: ${taxpayerNip})
Adres: ${taxpayerStreet}, ${taxpayerPostalCode} ${taxpayerCity}
Urząd Skarbowy: ${taxOffice}
Pełnomocnik (Księgowy): ${accountantName} (NIP/PESEL: ${accountantTaxId || '—'})
Email pełnomocnika: ${accountantEmail}
Okres: od ${startDate} ${isIndefinite ? '(bezterminowo)' : `do ${endDate}`}
Zakres: Podpisywanie deklaracji JPK_V7, PIT, VAT przez bramkę Ministerstwa Finansów.`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
    toast.success(isPl ? 'Skopiowano dane pełnomocnictwa UPL-1!' : 'Copied UPL-1 details!');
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
        zIndex: 999999,
        backgroundColor: 'rgba(9, 11, 17, 0.82)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.25rem',
        fontFamily: 'var(--font-body)'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div 
        className="modal-card"
        style={{
          backgroundColor: '#ffffff',
          width: '100%',
          maxWidth: '820px',
          maxHeight: '92vh',
          overflowY: 'auto',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
          border: '1px solid #e2e8f0',
          padding: '2rem',
          color: '#0f172a',
          position: 'relative'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          style={{
            position: 'absolute',
            top: '1.25rem',
            right: '1.25rem',
            background: 'none',
            border: 'none',
            color: '#94a3b8',
            cursor: 'pointer',
            padding: '0.25rem'
          }}
        >
          <X size={20} />
        </button>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <div style={{
            width: '42px',
            height: '42px',
            borderRadius: '10px',
            backgroundColor: '#eff6ff',
            color: '#2563eb',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <FileText size={24} />
          </div>
          <div>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
              {isPl ? 'Kreator Pełnomocnictwa UPL-1' : 'UPL-1 Power of Attorney Helper'}
            </h2>
            <p style={{ fontSize: '0.86rem', color: '#64748b', margin: '0.2rem 0 0 0' }}>
              {isPl 
                ? 'Upoważnienie księgowego do podpisywania i wysyłki JPK_V7 oraz deklaracji podatkowych do Urzędu Skarbowego (Art. 80a Ordynacji podatkowej).' 
                : 'Authorizes your accountant to electronically sign and dispatch JPK_V7 and tax filings to the Polish Tax Office.'}
            </p>
          </div>
        </div>

        {/* Free Online Submission Notice */}
        <div style={{
          backgroundColor: '#f0fdf4',
          border: '1px solid #bbf7d0',
          borderRadius: '10px',
          padding: '0.85rem 1rem',
          marginBottom: '1.5rem',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.65rem',
          fontSize: '0.84rem',
          color: '#166534'
        }}>
          <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: '2px', color: '#16a34a' }} />
          <div>
            <strong>{isPl ? 'Złożenie UPL-1 jest w 100% bezpłatne (0 zł opłaty skarbowej)!' : 'UPL-1 filing is 100% free (0 PLN stamp duty)!'}</strong>{' '}
            {isPl 
              ? 'Możesz pobrać ten gotowy druk lub plik XML i złożyć go online w 2 minuty na podatki.gov.pl (e-Urząd Skarbowy) podpisując bezpłatnie Profilem Zaufanym.' 
              : 'You can download this pre-filled document or XML and submit it online in 2 minutes on podatki.gov.pl (e-Urząd Skarbowy) signed via Profil Zaufany.'}
          </div>
        </div>

        {/* Form Body: 2 Columns */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem', marginBottom: '1.5rem' }}>
          
          {/* Box 1: Mocodawca (Taxpayer) */}
          <div style={{
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '1rem',
            backgroundColor: '#f8fafc'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.9rem', color: '#1e293b', marginBottom: '0.75rem' }}>
              <Building2 size={16} style={{ color: '#2563eb' }} />
              <span>{isPl ? 'Część B: Dane Mocodawcy (Twoja Firma)' : 'Section B: Taxpayer (Principal)'}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.82rem' }}>
              <div>
                <label style={{ color: '#64748b', display: 'block', marginBottom: '0.2rem' }}>NIP:</label>
                <input
                  type="text"
                  value={taxpayerNip}
                  onChange={(e) => setTaxpayerNip(e.target.value)}
                  style={lightInputStyle}
                />
              </div>

              <div>
                <label style={{ color: '#64748b', display: 'block', marginBottom: '0.2rem' }}>{isPl ? 'Nazwa firmy / Imię i nazwisko:' : 'Company / Owner Name:'}</label>
                <input
                  type="text"
                  value={taxpayerName}
                  onChange={(e) => setTaxpayerName(e.target.value)}
                  style={lightInputStyle}
                />
              </div>

              <div>
                <label style={{ color: '#64748b', display: 'block', marginBottom: '0.2rem' }}>{isPl ? 'Adres siedziby:' : 'Address:'}</label>
                <input
                  type="text"
                  value={taxpayerStreet}
                  onChange={(e) => setTaxpayerStreet(e.target.value)}
                  placeholder="ulica i numer"
                  style={{ ...lightInputStyle, marginBottom: '0.35rem' }}
                />
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="text"
                    value={taxpayerPostalCode}
                    onChange={(e) => setTaxpayerPostalCode(e.target.value)}
                    placeholder="00-000"
                    style={{ ...lightInputStyle, width: '85px' }}
                  />
                  <input
                    type="text"
                    value={taxpayerCity}
                    onChange={(e) => setTaxpayerCity(e.target.value)}
                    placeholder="Miasto"
                    style={{ ...lightInputStyle, width: 'auto', flex: 1 }}
                  />
                </div>
              </div>

              <div>
                <label style={{ color: '#64748b', display: 'block', marginBottom: '0.2rem' }}>{isPl ? 'Właściwy Urząd Skarbowy:' : 'Tax Office:'}</label>
                <input
                  type="text"
                  value={taxOffice}
                  onChange={(e) => setTaxOffice(e.target.value)}
                  style={lightInputStyle}
                />
              </div>
            </div>
          </div>

          {/* Box 2: Pełnomocnik (Accountant) */}
          <div style={{
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '1rem',
            backgroundColor: '#f8fafc'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.9rem', color: '#1e293b', marginBottom: '0.75rem' }}>
              <User size={16} style={{ color: '#16a34a' }} />
              <span>{isPl ? 'Część C: Dane Pełnomocnika (Księgowy)' : 'Section C: Attorney (Accountant)'}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', fontSize: '0.82rem' }}>
              <div>
                <label style={{ color: '#64748b', display: 'block', marginBottom: '0.2rem' }}>{isPl ? 'Imię i nazwisko księgowego / Biuro:' : 'Accountant Name / Office:'}</label>
                <input
                  type="text"
                  value={accountantName}
                  onChange={(e) => setAccountantName(e.target.value)}
                  placeholder="np. Jan Kowalski / Biuro Rachunkowe"
                  style={lightInputStyle}
                />
              </div>

              <div>
                <label style={{ color: '#64748b', display: 'block', marginBottom: '0.2rem' }}>{isPl ? 'PESEL lub NIP pełnomocnika:' : 'Accountant PESEL or NIP:'}</label>
                <input
                  type="text"
                  value={accountantTaxId}
                  onChange={(e) => setAccountantTaxId(e.target.value)}
                  placeholder="np. 85010212345"
                  style={lightInputStyle}
                />
              </div>

              <div>
                <label style={{ color: '#64748b', display: 'block', marginBottom: '0.2rem' }}>{isPl ? 'Adres e-mail pełnomocnika:' : 'Accountant Email:'}</label>
                <input
                  type="email"
                  value={accountantEmail}
                  onChange={(e) => setAccountantEmail(e.target.value)}
                  placeholder="ksiegowosc@biuro.pl"
                  style={lightInputStyle}
                />
              </div>

              <div>
                <label style={{ color: '#64748b', display: 'block', marginBottom: '0.2rem' }}>{isPl ? 'Adres do doręczeń księgowego:' : 'Accountant Delivery Address:'}</label>
                <input
                  type="text"
                  value={accountantAddress}
                  onChange={(e) => setAccountantAddress(e.target.value)}
                  placeholder="ulica, kod, miasto"
                  style={lightInputStyle}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section D: Period of validity */}
        <div style={{
          backgroundColor: '#eff6ff',
          border: '1px solid #bfdbfe',
          borderRadius: '10px',
          padding: '1rem',
          marginBottom: '1.75rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.88rem', color: '#1e3a8a', marginBottom: '0.6rem' }}>
            <Calendar size={15} />
            <span>{isPl ? 'Część D: Okres obowiązywania pełnomocnictwa' : 'Section D: Validity Period'}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '1.5rem', fontSize: '0.84rem' }}>
            <div>
              <span style={{ color: '#475569', marginRight: '0.4rem' }}>{isPl ? 'Od dnia:' : 'From:'}</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', backgroundColor: '#ffffff', color: '#0f172a', colorScheme: 'light' }}
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontWeight: 600, color: '#1e3a8a' }}>
              <input
                type="checkbox"
                checked={isIndefinite}
                onChange={(e) => setIsIndefinite(e.target.checked)}
                style={{ accentColor: '#2563eb' }}
              />
              <span>{isPl ? 'Bezterminowo (domyślnie i najwygodniej)' : 'Indefinite (recommended)'}</span>
            </label>

            {!isIndefinite && (
              <div>
                <span style={{ color: '#475569', marginRight: '0.4rem' }}>{isPl ? 'Do dnia:' : 'Until:'}</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #e2e8f0', paddingTop: '1.25rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={handleDownloadXml}
              style={{
                padding: '0.65rem 1.1rem',
                borderRadius: '8px',
                backgroundColor: '#2563eb',
                color: '#ffffff',
                border: 'none',
                fontWeight: 600,
                fontSize: '0.86rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(37, 99, 235, 0.25)'
              }}
            >
              <Download size={15} />
              <span>{isPl ? 'Pobierz plik XML UPL-1' : 'Download UPL-1 XML'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              style={{
                padding: '0.65rem 1.1rem',
                borderRadius: '8px',
                backgroundColor: '#f1f5f9',
                color: '#334155',
                border: '1px solid #cbd5e1',
                fontWeight: 600,
                fontSize: '0.86rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem'
              }}
            >
              <Printer size={15} />
              <span>{isPl ? 'Drukuj / Zapisz PDF' : 'Print / Save PDF'}</span>
            </button>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={handleCopySummary}
              style={{
                padding: '0.65rem 0.9rem',
                borderRadius: '8px',
                backgroundColor: '#ffffff',
                color: '#475569',
                border: '1px solid #cbd5e1',
                fontWeight: 600,
                fontSize: '0.84rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem'
              }}
            >
              {copied ? <CheckCircle2 size={14} color="#16a34a" /> : <Copy size={14} />}
              <span>{copied ? (isPl ? 'Skopiowano!' : 'Copied!') : (isPl ? 'Kopiuj dane' : 'Copy Text')}</span>
            </button>

            <a
              href="https://www.podatki.gov.pl/e-urzad-skarbowy/"
              target="_blank"
              rel="noopener noreferrer"
              style={{
                padding: '0.65rem 1rem',
                borderRadius: '8px',
                backgroundColor: '#eff6ff',
                color: '#1d4ed8',
                border: '1px solid #bfdbfe',
                fontWeight: 600,
                fontSize: '0.84rem',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
            >
              <span>e-Urząd Skarbowy</span>
              <ExternalLink size={14} />
            </a>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}

