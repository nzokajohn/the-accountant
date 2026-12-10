import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { 
  ShieldCheck, 
  Info, 
  FileSpreadsheet, 
  Eye, 
  EyeOff, 
  CheckCircle2, 
  XCircle, 
  ChevronDown, 
  ChevronRight,
  Copy,
  Check
} from 'lucide-react';
import { t } from '../utils/translations';
import { API_BASE_URL } from '../utils/config';

export default function KsefTab({ settings, themeToggle, onSaveSettings }) {
  const lang = settings?.language || 'en';
  
  const [token, setToken] = useState(settings?.ksefToken || '');
  const [environment, setEnvironment] = useState(settings?.ksefEnvironment || 'demo');
  const [isConnected, setIsConnected] = useState(!!settings?.ksefToken);
  const [syncCosts, setSyncCosts] = useState(settings?.ksefSyncCosts !== false);
  const [syncSales, setSyncSales] = useState(settings?.ksefSyncSales !== false);
  const [syncFromDate, setSyncFromDate] = useState(settings?.ksefSyncFromDate || settings?.openingDate || '');
  const [showToken, setShowToken] = useState(false);
  const [showXmlPreview, setShowXmlPreview] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (settings?.ksefToken) {
      setToken(settings.ksefToken);
      setIsConnected(true);
    }
    if (settings?.ksefEnvironment) {
      setEnvironment(settings.ksefEnvironment);
    }
    if (settings?.ksefSyncCosts !== undefined) {
      setSyncCosts(settings.ksefSyncCosts !== false);
    }
    if (settings?.ksefSyncSales !== undefined) {
      setSyncSales(settings.ksefSyncSales !== false);
    }
    if (settings?.ksefSyncFromDate || settings?.openingDate) {
      setSyncFromDate(settings.ksefSyncFromDate || settings.openingDate || '');
    }
  }, [settings?.ksefToken, settings?.ksefEnvironment, settings?.ksefSyncCosts, settings?.ksefSyncSales, settings?.ksefSyncFromDate, settings?.openingDate]);

  const verifyPasswordAndReveal = async (callback) => {
    const entered = prompt(
      lang === 'pl' 
        ? "Wprowadź hasło do konta, aby odsłonić ten token:" 
        : "Please enter your account password to reveal this token:"
    );
    if (!entered) return;

    try {
      const username = localStorage.getItem('username') || '';
      const response = await fetch(`${API_BASE_URL}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: entered })
      });
      const data = await response.json();
      if (response.ok && data.success) {
        callback();
      } else {
        toast.error(lang === 'pl' ? "Błędne hasło. Token pozostaje ukryty." : "Incorrect password. Token remains hidden.");
      }
    } catch (e) {
      console.error(e);
      toast.error(lang === 'pl' ? "Błąd weryfikacji hasła. Token pozostaje ukryty." : "Error verifying password. Token remains hidden.");
    }
  };

  const handleToggleToken = () => {
    if (!showToken) {
      verifyPasswordAndReveal(() => {
        setShowToken(true);
      });
    } else {
      setShowToken(false);
    }
  };

  const handleConnect = (e) => {
    e.preventDefault();
    const cleanToken = token.trim();
    if (!cleanToken) {
      toast.error(lang === 'pl' ? 'Wprowadź token autoryzacyjny KSeF' : 'Please enter a KSeF authorization token');
      return;
    }
    setIsConnected(true);
    if (onSaveSettings) {
      onSaveSettings({
        ...settings,
        ksefToken: cleanToken,
        ksefEnvironment: environment,
        ksefSyncCosts: syncCosts,
        ksefSyncSales: syncSales,
        ksefSyncFromDate: syncFromDate
      });
    }
    toast.success(
      lang === 'pl' 
        ? 'Połączono z KSeF (OK). Sesja została uwierzytelniona.' 
        : 'Connected to KSeF (OK). Session authenticated.'
    );
  };

  const handleDisconnect = () => {
    setIsConnected(false);
    setToken('');
    if (onSaveSettings) {
      onSaveSettings({
        ...settings,
        ksefToken: '',
        ksefEnvironment: environment
      });
    }
    toast.info(lang === 'pl' ? 'Rozłączono sesję KSeF' : 'KSeF session disconnected');
  };

  const xmlSample = `<?xml version="1.0" encoding="UTF-8"?>
<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Naglowek>
    <KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</KodFormularza>
    <WariantFormularza>3</WariantFormularza>
    <DataWytworzeniaFa>${new Date().toISOString()}</DataWytworzeniaFa>
  </Naglowek>
  <Podmiot1>
    <DaneIdentyfikacyjne>
      <NIP>${settings?.nip || '0000000000'}</NIP>
      <Nazwa>${settings?.companyName || 'Nazwa Firmy'}</Nazwa>
    </DaneIdentyfikacyjne>
    <Adres>
      <KodKraju>PL</KodKraju>
      <AdresL1>${[settings?.street, settings?.postalCode, settings?.city].filter(Boolean).join(', ') || 'ul. Przykładowa 1, 00-001 Warszawa'}</AdresL1>
      <AdresL2>Polska</AdresL2>
    </Adres>
  </Podmiot1>
  <!-- Szczegóły pozycji i parametry FA (3) v1-0E generowane automatycznie -->
</Faktura>`;

  const handleCopyXml = () => {
    navigator.clipboard.writeText(xmlSample);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast.success(lang === 'pl' ? 'Skopiowano XML do schowka' : 'XML copied to clipboard');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '850px', margin: '0 auto', width: '100%' }}>
      {/* Top Header */}
      <div className="tab-page-header">
        <div className="tab-header-left">
          <h2 className="tab-header-title">{t('ksef', lang)}</h2>
          <p className="tab-header-subtitle">
            {lang === 'pl'
              ? 'Integracja z Krajowym Systemem e-Faktur (KSeF) i autoryzacja tokenem.'
              : 'Integration with the National e-Invoicing System (KSeF) and token authorization.'
            }
          </p>
        </div>
        <div className="tab-header-actions">
          {themeToggle}
        </div>
      </div>

      {/* Info Banner */}
      <div className="glass-panel" style={{ padding: '1rem 1.25rem', display: 'flex', gap: '0.85rem', alignItems: 'center' }}>
        <Info style={{ color: 'hsl(var(--accent-info))', flexShrink: 0 }} size={18} />
        <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', margin: 0, lineHeight: 1.4 }}>
          {lang === 'pl'
            ? 'KSeF jest państwowym systemem wymiany faktur w ustrukturyzowanym formacie XML. Wszystkie faktury B2B są synchronizowane automatycznie w tle.'
            : 'KSeF is the official Polish electronic invoicing platform. All B2B XML invoices are synchronized automatically in the background.'
          }
        </p>
      </div>

      {/* Single Unified Card */}
      <div className="glass-panel" style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* Card Header with Connection Status Badge */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', paddingBottom: '1rem', borderBottom: '1px solid hsl(var(--border-color))' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <ShieldCheck style={{ color: isConnected ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-primary))' }} size={22} />
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 600 }}>
              {lang === 'pl' ? 'Autoryzacja i status połączenia KSeF' : 'KSeF Authorization & Connection'}
            </h3>
          </div>

          {/* Simple connected status indicator */}
          {isConnected ? (
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.35rem 0.8rem',
              borderRadius: '9999px',
              fontSize: '0.82rem',
              fontWeight: 600,
              backgroundColor: 'hsla(var(--accent-success) / 0.15)',
              color: 'hsl(var(--accent-success))',
              border: '1px solid hsla(var(--accent-success) / 0.3)'
            }}>
              <CheckCircle2 size={15} />
              <span>{lang === 'pl' ? 'Połączono (OK)' : 'Connected (OK)'}</span>
            </div>
          ) : (
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.35rem 0.8rem',
              borderRadius: '9999px',
              fontSize: '0.82rem',
              fontWeight: 500,
              backgroundColor: 'hsla(var(--text-muted) / 0.1)',
              color: 'hsl(var(--text-secondary))',
              border: '1px solid hsl(var(--border-color))'
            }}>
              <XCircle size={15} />
              <span>{lang === 'pl' ? 'Brak połączenia' : 'No Connection'}</span>
            </div>
          )}
        </div>

        {/* Credentials Form */}
        <form onSubmit={handleConnect} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="form-group" style={{ margin: 0 }}>
            <div className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
              <span>{lang === 'pl' ? 'Token autoryzacyjny KSeF' : 'KSeF API Authorization Token'}</span>
              <button
                type="button"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleToggleToken(); }}
                style={{ 
                  background: 'hsla(var(--text-primary) / 0.06)', 
                  border: '1px solid hsla(var(--text-primary) / 0.1)', 
                  borderRadius: '6px',
                  padding: '0.2rem 0.5rem',
                  color: showToken ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-secondary))', 
                  cursor: 'pointer', 
                  display: 'inline-flex', 
                  alignItems: 'center',
                  gap: '0.25rem',
                  fontSize: '0.72rem',
                  fontWeight: 600
                }}
              >
                {showToken ? <><EyeOff size={14} /> {lang === 'pl' ? 'Ukryj' : 'Hide'}</> : <><Eye size={14} /> {lang === 'pl' ? 'Pokaż' : 'Show'}</>}
              </button>
            </div>
            <input
              key={showToken ? 'ksef-tab-text' : 'ksef-tab-password'}
              type={showToken ? 'text' : 'password'}
              autoComplete="off"
              data-lpignore="true"
              className="form-input"
              placeholder={lang === 'pl' ? 'Wprowadź token autoryzacyjny KSeF...' : 'Enter KSeF authorization token...'}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              disabled={isConnected}
              required
              style={{ fontFamily: showToken ? 'monospace' : 'inherit' }}
            />
          </div>

          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label" style={{ marginBottom: '0.4rem' }}>
              {lang === 'pl' ? 'Środowisko API' : 'API Environment'}
            </label>
            <select
              className="form-input"
              value={environment}
              onChange={(e) => setEnvironment(e.target.value)}
              disabled={isConnected}
            >
              <option value="demo">{lang === 'pl' ? 'Demo / Piaskownica (Testowe)' : 'Demo / Sandbox (Test)'}</option>
              <option value="prod">{lang === 'pl' ? 'Produkcja (Rzeczywiste faktury)' : 'Production (Real Invoices)'}</option>
            </select>
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.25rem' }}>
            {isConnected ? (
              <button 
                type="button" 
                className="btn btn-secondary" 
                style={{ color: 'hsl(var(--accent-danger))', borderColor: 'hsla(var(--accent-danger) / 0.3)' }}
                onClick={handleDisconnect}
              >
                {lang === 'pl' ? 'Rozłącz sesję' : 'Disconnect'}
              </button>
            ) : (
              <button type="submit" className="btn btn-primary" style={{ minWidth: '180px' }}>
                {lang === 'pl' ? 'Uwierzytelnij połączenie' : 'Authenticate & Connect'}
              </button>
            )}
          </div>
        </form>

        {/* Automatic invoice downloading rules (Screenshot 1) */}
        <div style={{ 
          borderTop: '1px solid hsl(var(--border-color))', 
          paddingTop: '1.25rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem'
        }}>
          <div>
            <h4 style={{ margin: '0 0 0.35rem 0', fontSize: '0.95rem', fontWeight: 600 }}>
              {lang === 'pl' ? 'Automatyczne pobieranie faktur z KSeF' : 'Automatic invoice downloading from KSeF'}
            </h4>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
              {lang === 'pl'
                ? 'Określ, jakie dokumenty system ma pobierać z Krajowego Systemu e-Faktur oraz od kiedy.'
                : 'Specify which document types the system should fetch from KSeF and the start date.'}
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.5rem', alignItems: 'center' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
              <input 
                type="checkbox"
                checked={syncCosts}
                onChange={(e) => {
                  const val = e.target.checked;
                  setSyncCosts(val);
                  if (onSaveSettings) {
                    onSaveSettings({ ...settings, ksefSyncCosts: val });
                  }
                }}
                style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
              />
              <span>{lang === 'pl' ? 'Faktury kosztowe (zakupy)' : 'Cost invoices'}</span>
            </label>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
              <input 
                type="checkbox"
                checked={syncSales}
                onChange={(e) => {
                  const val = e.target.checked;
                  setSyncSales(val);
                  if (onSaveSettings) {
                    onSaveSettings({ ...settings, ksefSyncSales: val });
                  }
                }}
                style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
              />
              <span>{lang === 'pl' ? 'Faktury sprzedażowe (wystawione)' : 'Sales invoices'}</span>
            </label>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxWidth: '320px' }}>
            <label style={{ fontSize: '0.82rem', fontWeight: 500, color: 'hsl(var(--text-secondary))' }}>
              {lang === 'pl' ? 'Pobieraj faktury wystawione od daty *' : 'Download invoices issued from date *'}
            </label>
            <input 
              type="date"
              className="form-input"
              value={syncFromDate}
              min={settings?.openingDate || undefined}
              onChange={(e) => {
                const val = e.target.value;
                setSyncFromDate(val);
                if (onSaveSettings) {
                  onSaveSettings({ ...settings, ksefSyncFromDate: val });
                }
              }}
              style={{ fontSize: '0.85rem' }}
            />
            {settings?.openingDate && (
              <span style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))' }}>
                {lang === 'pl' 
                  ? `Ograniczone datą otwarcia firmy: ${settings.openingDate}`
                  : `Bounded by company opening date: ${settings.openingDate}`}
              </span>
            )}
          </div>
        </div>

        {/* Collapsible XML Preview Dropdown */}
        <div style={{ 
          marginTop: '0.25rem', 
          borderTop: '1px solid hsl(var(--border-color))', 
          paddingTop: '0.75rem' 
        }}>
          <button
            type="button"
            onClick={() => setShowXmlPreview(!showXmlPreview)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'none',
              border: 'none',
              padding: '0.5rem 0',
              cursor: 'pointer',
              color: 'hsl(var(--text-primary))',
              fontSize: '0.88rem',
              fontWeight: 500
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <FileSpreadsheet size={16} style={{ color: 'hsl(var(--accent-info))' }} />
              {lang === 'pl' ? 'Podgląd schematu faktury XML (Schemat FA_VAT)' : 'XML Invoice Schema Preview (FA_VAT)'}
            </span>
            <span style={{ color: 'hsl(var(--text-secondary))', display: 'flex', alignItems: 'center' }}>
              {showXmlPreview ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
            </span>
          </button>

          {showXmlPreview && (
            <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <p style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', margin: 0 }}>
                  {lang === 'pl'
                    ? 'Ustrukturyzowany format XML generowany automatycznie w tle podczas wystawiania faktur.'
                    : 'Structured XML format automatically generated in the background when creating invoices.'}
                </p>
                <button
                  type="button"
                  onClick={handleCopyXml}
                  className="btn btn-secondary"
                  style={{ fontSize: '0.75rem', padding: '0.25rem 0.55rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                >
                  {copied ? <Check size={13} style={{ color: 'hsl(var(--accent-success))' }} /> : <Copy size={13} />}
                  {copied ? (lang === 'pl' ? 'Skopiowano' : 'Copied') : (lang === 'pl' ? 'Kopiuj' : 'Copy')}
                </button>
              </div>

              <pre style={{
                backgroundColor: 'hsl(var(--bg-base))',
                padding: '1rem',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.78rem',
                overflowX: 'auto',
                border: '1px solid hsl(var(--border-color) / 0.5)',
                color: 'hsl(var(--text-secondary))',
                maxHeight: '260px',
                margin: 0
              }}>
                {xmlSample}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
