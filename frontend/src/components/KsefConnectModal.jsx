import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  ExternalLink,
  Upload,
  CheckCircle2,
  X,
  Loader2,
  AlertCircle,
  ShieldCheck
} from 'lucide-react';
import { API_BASE_URL } from '../utils/config';
import { useEscapeKey } from '../utils/useEscapeKey';

export default function KsefConnectModal({
  isOpen,
  onClose,
  settings = {},
  onSaveSettings,
  onSyncKsef,
  lang = 'pl',
  initialView = 'profil_zaufany'
}) {
  const isPl = lang === 'pl';
  const nip = (settings.nip || '').replace(/\D/g, '');
  // Production builds always use the real KSeF (the server enforces it too); a dev build can set VITE_KSEF_ENV=test to rehearse.
  const ksefEnv = import.meta.env.VITE_KSEF_ENV || 'prod';

  // Views: 'choices' | 'profil_zaufany' | 'success'
  const [view, setView] = useState(initialView === 'choices' ? 'profil_zaufany' : (initialView || 'profil_zaufany'));
  const [downloading, setDownloading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [ksefStatus, setKsefStatus] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [challengeExpiresAt, setChallengeExpiresAt] = useState(null);
  const [challengeSecondsLeft, setChallengeSecondsLeft] = useState(null);

  useEscapeKey(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setView(initialView === 'choices' ? 'profil_zaufany' : (initialView || 'profil_zaufany'));
      setErrorMsg('');
    }
  }, [isOpen, initialView]);

  useEffect(() => {
    if (!challengeExpiresAt) {
      setChallengeSecondsLeft(null);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((challengeExpiresAt - Date.now()) / 1000));
      setChallengeSecondsLeft(left);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [challengeExpiresAt]);

  const formatKsefError = (rawMessage) => {
    const msg = String(rawMessage || '');
    if (msg.includes('21111') || /Nieprawid[łl]owe wyzwanie autoryzacyjne/i.test(msg)) {
      return isPl
        ? 'Wyzwanie autoryzacyjne KSeF wygasło (ważne 10 min) lub zostało już użyte. Kliknij Krok 1: Pobierz nowy plik XML wyzwania, podpisz go na podpis.gov.pl i wgraj świeżo podpisany plik.'
        : 'This KSeF authorization challenge expired (valid 10 min) or was already used. Click Step 1 to download a fresh challenge XML, sign it at podpis.gov.pl, and upload the newly signed file.';
    }
    const nipMismatch = msg.match(/NIP (\d{10}) differs from the NIP saved in Settings \((\d{10})\)/);
    if (nipMismatch) {
      return isPl
        ? `NIP ${nipMismatch[1]} różni się od NIP zapisanego w Ustawieniach (${nipMismatch[2]}). Zapisz poprawny NIP firmy w Ustawieniach i pobierz wyzwanie ponownie.`
        : msg;
    }
    if (/SignatureValue|XAdES signature/i.test(msg)) {
      return isPl
        ? 'Wybrany plik XML nie zawiera podpisu Profilu Zaufanego. Upewnij się, że wgrywasz plik PODPISANY pobrany z podpis.gov.pl (a nie oryginalne wyzwanie z Kroku 1).'
        : 'The selected XML file does not contain a Profil Zaufany signature. Make sure you upload the SIGNED file downloaded from podpis.gov.pl (not the unsigned challenge from Step 1).';
    }
    return msg || (isPl ? 'Nie udało się uwierzytelnić podpisanego pliku XML w KSeF.' : 'Failed to authorize signed KSeF XML with Ministry of Finance.');
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const envLabel = ksefEnv === 'prod'
    ? (isPl ? 'Produkcja MF (api.ksef.mf.gov.pl)' : 'MF Production (api.ksef.mf.gov.pl)')
    : ksefEnv === 'demo'
      ? 'MF Demo (api-demo.ksef.mf.gov.pl)'
      : 'MF Test Sandbox (api-test.ksef.mf.gov.pl)';

  // Step 1: Download live MF auth challenge XML
  const handleDownloadChallenge = async () => {
    if (!nip || nip.length !== 10) {
      setErrorMsg(
        isPl
          ? 'Uzupełnij i zapisz 10-cyfrowy NIP w Ustawienia → Firma przed połączeniem z KSeF.'
          : 'Please save your 10-digit NIP in Settings → Company before connecting to KSeF.'
      );
      return;
    }
    setDownloading(true);
    setErrorMsg('');
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/ksef/challenge-xml?nip=${encodeURIComponent(nip)}&env=${encodeURIComponent(ksefEnv)}`,
        { credentials: 'include' }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to generate live MF challenge XML');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const timestamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
      a.download = `wyzwanie_autoryzacyjne_ksef_${nip}_${timestamp}.xml`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      setChallengeExpiresAt(Date.now() + 10 * 60 * 1000);
    } catch (err) {
      setErrorMsg(formatKsefError(err.message));
    } finally {
      setDownloading(false);
    }
  };

  // Step 3: Handle signed XML file selection & upload to live MF XAdES endpoint
  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadSignedXml(file);
  };

  const uploadSignedXml = async (file) => {
    setUploading(true);
    setErrorMsg('');
    try {
      const text = await file.text();
      if (!/SignatureValue/i.test(text)) {
        throw new Error('Missing XAdES SignatureValue');
      }
      const res = await fetch(`${API_BASE_URL}/api/ksef/upload-signed`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ xmlContent: text, env: ksefEnv })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to authorize signed KSeF XML with Ministry of Finance');
      }

      setChallengeExpiresAt(null);
      setKsefStatus(data.ksefStatus);
      if (onSaveSettings && data.settings) {
        onSaveSettings(data.settings);
      }
      if (onSyncKsef) {
        onSyncKsef(data.settings);
      }
      setView('success');
    } catch (err) {
      setErrorMsg(formatKsefError(err.message));
    } finally {
      setUploading(false);
    }
  };

  return createPortal(
    <div
      className="modal-overlay"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        backgroundColor: 'rgba(9, 11, 17, 0.82)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.25rem'
      }}
    >
      <div
        className="modal-card glass-panel"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'hsl(var(--bg-surface))',
          color: 'hsl(var(--text-primary))',
          width: '100%',
          maxWidth: '720px',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.65)',
          border: '1px solid hsla(var(--text-primary) / 0.12)',
          padding: '1.85rem',
          position: 'relative'
        }}
      >
        <button
          type="button"
          className="modal-close-btn"
          onClick={onClose}
          aria-label={isPl ? 'Zamknij' : 'Close'}
          style={{ position: 'absolute', top: '1.15rem', right: '1.15rem' }}
        >
          <X size={18} />
        </button>

        {/* ── Profil Zaufany 3-Step Live MF Wizard ───────────────────── */}
        {view === 'profil_zaufany' && (
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.73rem', fontWeight: 700, color: 'hsl(var(--accent-primary))', marginBottom: '0.35rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              <ShieldCheck size={14} />
              <span>{envLabel}</span>
            </div>

            <h2 style={{ fontSize: '1.28rem', fontWeight: 700, margin: '0 0 0.35rem 0' }}>
              {isPl ? 'Połącz z KSeF 2.0 przez Profil Zaufany' : 'Connect to KSeF 2.0 via Profil Zaufany'}
            </h2>
            <p style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', margin: '0 0 1.2rem 0' }}>
              {isPl
                ? `Bezpośrednie uwierzytelnienie XAdES w ${envLabel}. Wyzwanie jest ważne 10 minut.`
                : `Direct XAdES handshake with ${envLabel}. The challenge XML stays valid for 10 minutes.`}
            </p>

            {errorMsg && (
              <div style={{
                padding: '0.75rem 0.95rem',
                borderRadius: '8px',
                backgroundColor: 'hsla(var(--accent-danger) / 0.12)',
                border: '1px solid hsla(var(--accent-danger) / 0.35)',
                color: 'hsl(var(--accent-danger))',
                fontSize: '0.82rem',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.5rem',
                marginBottom: '1.15rem',
                lineHeight: 1.45
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{errorMsg}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Step 1 */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem' }}>
                <div style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '50%',
                  backgroundColor: 'hsla(var(--accent-primary) / 0.16)',
                  color: 'hsl(var(--accent-primary))',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: '2px'
                }}>
                  1
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>
                    {isPl ? 'Pobierz oficjalne wyzwanie autoryzacyjne XML z MF' : 'Download live MF Authorization Challenge XML'}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem', lineHeight: 1.45 }}>
                    {isPl
                      ? 'System pobierze świeży klucz wyzwania (Challenge) prosto z serwera Ministerstwa Finansów dla NIP '
                      : 'Fetches a fresh 10-minute cryptographic challenge directly from the Ministry of Finance for NIP '}
                    <strong style={{ color: 'hsl(var(--text-primary))', fontFamily: 'monospace' }}>{nip || '—'}</strong>.
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap', marginTop: '0.55rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={handleDownloadChallenge}
                      disabled={downloading}
                      style={{ gap: '0.4rem', fontSize: '0.8rem' }}
                    >
                      {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                      <span>{isPl ? 'Pobierz plik XML wyzwania' : 'Download Challenge XML'}</span>
                    </button>
                    {challengeSecondsLeft !== null && (
                      <span style={{
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        fontVariantNumeric: 'tabular-nums',
                        padding: '0.22rem 0.6rem',
                        borderRadius: '999px',
                        backgroundColor: challengeSecondsLeft > 60
                          ? 'hsla(var(--accent-success) / 0.14)'
                          : 'hsla(var(--accent-danger) / 0.14)',
                        color: challengeSecondsLeft > 60
                          ? 'hsl(var(--accent-success))'
                          : 'hsl(var(--accent-danger))'
                      }}>
                        {challengeSecondsLeft > 0
                          ? (isPl
                              ? `Wyzwanie ważne: ${String(Math.floor(challengeSecondsLeft / 60)).padStart(2, '0')}:${String(challengeSecondsLeft % 60).padStart(2, '0')}`
                              : `Challenge valid: ${String(Math.floor(challengeSecondsLeft / 60)).padStart(2, '0')}:${String(challengeSecondsLeft % 60).padStart(2, '0')}`)
                          : (isPl ? 'Wyzwanie wygasło — pobierz ponownie' : 'Challenge expired — download again')}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Step 2 */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem' }}>
                <div style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '50%',
                  backgroundColor: 'hsla(var(--accent-primary) / 0.16)',
                  color: 'hsl(var(--accent-primary))',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: '2px'
                }}>
                  2
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>
                    {isPl ? 'Podpisz plik Profilem Zaufanym na podpis.gov.pl' : 'Sign the XML free at podpis.gov.pl'}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem', lineHeight: 1.45 }}>
                    {isPl
                      ? 'Wgraj pobrany plik XML na rządowej stronie podpis.gov.pl, zatwierdź Profilem Zaufanym (SMS / mObywatel / bank) i pobierz podpisany plik .xml na dysk. Ważne: nie otwieraj ani nie zapisuj ponownie podpisanego pliku w edytorze tekstu.'
                      : 'Upload the XML to gov.pl, confirm with Profil Zaufany (SMS / mObywatel / bank), and download the signed .xml file. Important: do not open or re-save the signed XML in a text editor.'}
                  </div>
                  <a
                    href="https://moj.gov.pl/nforms/signer/upload?xFormsAppName=SIGNER"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary"
                    style={{
                      marginTop: '0.55rem',
                      textDecoration: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      fontSize: '0.8rem'
                    }}
                  >
                    <ExternalLink size={14} />
                    <span>{isPl ? 'Otwórz podpis.gov.pl (nowa karta)' : 'Open podpis.gov.pl (New Tab)'}</span>
                  </a>
                </div>
              </div>

              {/* Step 3 */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem' }}>
                <div style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '50%',
                  backgroundColor: 'hsla(var(--accent-primary) / 0.16)',
                  color: 'hsl(var(--accent-primary))',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: '2px'
                }}>
                  3
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, marginBottom: '0.45rem' }}>
                    {isPl ? 'Wgraj podpisany plik XML' : 'Upload Signed XML File'}
                  </div>

                  <label
                    onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={async (e) => {
                      e.preventDefault();
                      setDragOver(false);
                      const file = e.dataTransfer?.files?.[0];
                      if (file && !uploading) await uploadSignedXml(file);
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '1.65rem 1.25rem',
                      border: `2px dashed ${dragOver ? 'hsl(var(--accent-primary))' : 'hsla(var(--accent-primary) / 0.45)'}`,
                      borderRadius: '12px',
                      backgroundColor: dragOver ? 'hsla(var(--accent-primary) / 0.1)' : 'hsla(var(--accent-primary) / 0.04)',
                      cursor: uploading ? 'not-allowed' : 'pointer',
                      transition: 'all 0.15s ease',
                      textAlign: 'center'
                    }}
                  >
                    <input
                      type="file"
                      accept=".xml,text/xml,application/xml"
                      onChange={handleFileChange}
                      disabled={uploading}
                      style={{ display: 'none' }}
                    />
                    {uploading ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                        <Loader2 size={28} className="animate-spin" style={{ color: 'hsl(var(--accent-primary))' }} />
                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'hsl(var(--accent-primary))' }}>
                          {isPl
                            ? 'Weryfikacja podpisu XAdES w Ministerstwie Finansów i generowanie klucza KSeF...'
                            : 'Verifying XAdES signature with Ministry of Finance & minting encrypted KSeF access...'}
                        </span>
                      </div>
                    ) : (
                      <>
                        <Upload size={22} style={{ color: 'hsl(var(--accent-primary))', marginBottom: '0.45rem' }} />
                        <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>
                          {isPl ? 'Przeciągnij podpisany plik XML tutaj lub kliknij, aby wybrać' : 'Drag & drop signed XML file here or click to browse'}
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))', marginTop: '0.2rem' }}>
                          {isPl ? 'Format *.xml pobrany z podpis.gov.pl' : '*.xml file downloaded from podpis.gov.pl'}
                        </span>
                      </>
                    )}
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── VIEW 4: Live MF Verification Success ───────────────────────────── */}
        {view === 'success' && (
          <div>
            <div style={{ textAlign: 'center', marginBottom: '1.4rem' }}>
              <div style={{
                width: '52px',
                height: '52px',
                borderRadius: '50%',
                backgroundColor: 'hsla(var(--accent-success) / 0.16)',
                color: 'hsl(var(--accent-success))',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '0.65rem'
              }}>
                <CheckCircle2 size={28} />
              </div>
              <h2 style={{ fontSize: '1.3rem', fontWeight: 700, margin: '0 0 0.25rem 0' }}>
                {isPl ? 'Autoryzacja KSeF 2.0 zakończona pomyślnie!' : 'KSeF 2.0 Authorization Verified!'}
              </h2>
              <div style={{ fontSize: '0.8rem', color: 'hsl(var(--accent-success))', fontWeight: 600 }}>
                ● {isPl ? 'Połączono na żywo z Ministerstwem Finansów' : 'Live Ministry of Finance session active'}
              </div>
            </div>

            <div style={{
              border: '1px solid hsla(var(--border-color) / 0.8)',
              borderRadius: '10px',
              padding: '0.95rem 1.1rem',
              marginBottom: '1.4rem',
              fontSize: '0.82rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                <span style={{ color: 'hsl(var(--text-secondary))' }}>{isPl ? 'Podpisujący:' : 'Verified Signer:'}</span>
                <strong>{ksefStatus?.signerName || 'Profil Zaufany'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                <span style={{ color: 'hsl(var(--text-secondary))' }}>NIP:</span>
                <strong style={{ fontFamily: 'monospace' }}>{ksefStatus?.nip || nip}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                <span style={{ color: 'hsl(var(--text-secondary))' }}>{isPl ? 'Trwały klucz synchronizacji:' : 'Background Sync Token:'}</span>
                <strong style={{ color: 'hsl(var(--accent-success))' }}>
                  {ksefStatus?.tokenMinted
                    ? (isPl ? 'Wygenerowano automatycznie (AES-256-GCM)' : 'Auto-minted & encrypted (AES-256-GCM)')
                    : (isPl ? 'Aktywny token odświeżania sesji' : 'Active session refresh token')}
                </strong>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={onClose}
              style={{ width: '100%', justifyContent: 'center', fontWeight: 600 }}
            >
              {isPl ? 'Gotowe — przejdź do aplikacji' : 'Done — Return to Workspace'}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
