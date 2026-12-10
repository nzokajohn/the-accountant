import React, { useRef, useState } from 'react';
import { Upload, RefreshCw, Plus, Trash2, ShieldAlert, CheckCircle2, ChevronDown, ChevronUp, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE_URL } from '../utils/config';
import { MASKED_SECRET } from '../utils/inputValidation';
import { getWarsawDateParts } from '../utils/taxBaseline';

export default function SickLeaveEzlaSection({
  formData,
  setFormData,
  isPl,
  activeUser,
  onImportedPeriods
}) {
  const fileInputRef = useRef(null);
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pueOpen, setPueOpen] = useState(Boolean(formData.zusEzlaEnabled || formData.zusEzlaLogin));
  const [pendingZipFile, setPendingZipFile] = useState(null);
  const [importZipPassword, setImportZipPassword] = useState('');
  const [statusNote, setStatusNote] = useState(null);

  const periods = Array.isArray(formData.sickLeavePeriods) ? formData.sickLeavePeriods : [];
  const activeCount = periods.filter(p => (p?.status || 'active') !== 'cancelled').length;
  const hasStandardL4WithoutOptIn = !formData.sicknessOptIn && periods.some(
    p => (p?.status || 'active') !== 'cancelled' && (p?.benefitCode || '313') !== '314'
  );

  const updatePeriods = (next) => {
    setFormData(prev => ({ ...prev, sickLeavePeriods: next }));
  };

  const handleAddManual = () => {
    const today = getWarsawDateParts(new Date()).ymd;
    const next = [
      ...periods,
      {
        id: `l4_${Date.now()}`,
        start: today,
        end: today,
        eligibleForBenefit: true,
        certificateNumber: '',
        benefitCode: '313',
        source: 'manual',
        status: 'active',
        notes: ''
      }
    ];
    updatePeriods(next);
  };

  const uploadEzlaFile = async (file, zipPasswordOverride = '') => {
    if (!file) return;
    setImporting(true);
    setStatusNote(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (zipPasswordOverride) {
        fd.append('zipPassword', zipPasswordOverride);
      } else if (formData.zusEzlaZipPass) {
        fd.append('zipPassword', formData.zusEzlaZipPass);
      }

      const headers = {};
      if (activeUser) headers['x-user-username'] = activeUser;

      const res = await fetch(`${API_BASE_URL}/api/zus/ezla/import`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: fd
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (data?.code === 'ZIP_PASSWORD_REQUIRED' || data?.code === 'WRONG_ZIP_PASSWORD') {
          setPendingZipFile(file);
          setStatusNote({
            tone: 'warning',
            text: data.code === 'WRONG_ZIP_PASSWORD'
              ? (isPl ? 'Nieprawidłowe hasło do archiwum ZIP e-ZLA. Wpisz hasło szyfrowania z PUE ZUS.' : 'Incorrect e-ZLA ZIP password. Enter the encryption password set in PUE ZUS.')
              : (isPl ? 'To archiwum ZIP jest zaszyfrowane. Wpisz hasło szyfrowania z PUE ZUS i kliknij Rozszyfruj.' : 'This ZIP archive is encrypted. Enter the PUE ZUS ZIP password and click Decrypt.')
          });
          return;
        }
        throw new Error(data?.error || (isPl ? 'Nie udało się odczytać pliku e-ZLA.' : 'Failed to parse e-ZLA file.'));
      }

      setPendingZipFile(null);
      setImportZipPassword('');
      if (Array.isArray(data.periods)) {
        updatePeriods(data.periods);
        if (typeof onImportedPeriods === 'function') onImportedPeriods(data.periods);
      }
      const msg = isPl
        ? `Zaimportowano ${data.parsedCount} zaświadczeń e-ZLA (nowe: ${data.added}, zaktualizowane: ${data.updated}).`
        : `Imported ${data.parsedCount} e-ZLA certificate(s) (added: ${data.added}, updated: ${data.updated}).`;
      setStatusNote({ tone: 'success', text: msg });
      toast.success(msg);
    } catch (err) {
      const msg = err?.message || (isPl ? 'Błąd importu e-ZLA.' : 'e-ZLA import error.');
      setStatusNote({ tone: 'danger', text: msg });
      toast.error(msg);
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSyncPueZus = async () => {
    setSyncing(true);
    setStatusNote(null);
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (activeUser) headers['x-user-username'] = activeUser;

      const res = await fetch(`${API_BASE_URL}/api/zus/ezla/sync`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          zusEzlaLogin: formData.zusEzlaLogin || '',
          zusEzlaServicePass: formData.zusEzlaServicePass || '',
          zusEzlaZipPass: formData.zusEzlaZipPass || '',
          zusEzlaEnabled: Boolean(formData.zusEzlaEnabled),
          nip: formData.nip || '',
          saveCredentials: true
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormData(prev => ({
          ...prev,
          zusEzlaLastSyncAt: data?.lastSyncAt || new Date().toISOString(),
          zusEzlaLastSyncStatus: 'error',
          zusEzlaLastSyncMessage: data?.error || 'Sync error'
        }));
        throw new Error(data?.error || (isPl ? 'Synchronizacja z PUE ZUS nie powiodła się.' : 'PUE ZUS sync failed.'));
      }

      setFormData(prev => ({
        ...prev,
        sickLeavePeriods: Array.isArray(data.periods) ? data.periods : prev.sickLeavePeriods,
        zusEzlaLastSyncAt: data.lastSyncAt || new Date().toISOString(),
        zusEzlaLastSyncStatus: 'ok',
        zusEzlaLastSyncMessage: data.zusMessage || 'SUKCES',
        zusEzlaLastSyncCount: data.parsedCount ?? 0
      }));
      if (Array.isArray(data.periods) && typeof onImportedPeriods === 'function') {
        onImportedPeriods(data.periods);
      }
      const msg = isPl
        ? `PUE ZUS OK: pobrano ${data.reportCount || 0} raportów, ${data.parsedCount || 0} e-ZLA (nowe: ${data.added || 0}).`
        : `PUE ZUS OK: fetched ${data.reportCount || 0} report(s), ${data.parsedCount || 0} e-ZLA (added: ${data.added || 0}).`;
      setStatusNote({ tone: 'success', text: msg });
      toast.success(msg);
    } catch (err) {
      const msg = err?.message || (isPl ? 'Błąd synchronizacji PUE ZUS.' : 'PUE ZUS sync error.');
      setStatusNote({ tone: 'danger', text: msg });
      toast.error(msg);
    } finally {
      setSyncing(false);
    }
  };

  const sourceLabel = (src) => {
    if (src === 'pue_soap') return 'PUE ZUS';
    if (src === 'ezla_xml') return 'e-ZLA XML';
    if (src === 'ezla_csv') return 'e-ZLA CSV';
    if (src === 'ezla_pdf') return 'e-ZLA PDF';
    return isPl ? 'Ręczny' : 'Manual';
  };

  return (
    <div style={{
      padding: '0.85rem 0.95rem',
      borderRadius: 'var(--radius-md)',
      backgroundColor: 'hsla(var(--bg-surface) / 0.55)',
      border: '1px solid hsl(var(--border-color))',
      display: 'flex',
      flexDirection: 'column',
      gap: '0.7rem'
    }}>
      {/* Header Row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'hsl(var(--text-primary))' }}>
            {isPl ? 'Zwolnienia lekarskie L4 (e-ZLA)' : 'Sick Leave Periods — L4 (e-ZLA)'}
          </span>
          {activeCount > 0 && (
            <span className="badge-unified badge-unified-info" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {activeCount} {isPl ? 'aktyw.' : 'active'}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.csv,.xml,.zip,application/pdf,text/csv,application/xml,text/xml,application/zip"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) uploadEzlaFile(f);
            }}
          />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            style={{ padding: '0.35rem 0.7rem', fontSize: '0.78rem', minHeight: '36px', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <Upload size={14} />
            <span>{importing ? (isPl ? 'Importuję…' : 'Importing…') : (isPl ? 'Importuj e-ZLA (PDF/CSV/XML/ZIP)' : 'Import e-ZLA (PDF/CSV/XML/ZIP)')}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleAddManual}
            style={{ padding: '0.35rem 0.7rem', fontSize: '0.78rem', minHeight: '36px', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
          >
            <Plus size={14} />
            <span>{isPl ? 'Dodaj L4' : 'Add L4'}</span>
          </button>
        </div>
      </div>

      {/* Statutory explainer */}
      <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
        {isPl
          ? 'Art. 18 ust. 9–10 ustawy o SUS: przy opłacaniu dobrowolnej składki chorobowej (po 90-dniowym okresie wyczekiwania) lub zasiłku wypadkowego (kod 314), podstawa składek społecznych ZUS jest proporcjonalnie pomniejszana o dni L4. Składka zdrowotna jest niepodzielna (zawsze 100%).'
          : 'Art. 18(9–10) Polish Social Insurance Act: with voluntary sickness insurance (after 90-day waiting period) or accident benefit (code 314), ZUS Social base is pro-rated by active days. Health insurance (zdrowotna) is indivisible and stays 100%.'}
      </div>

      {/* Warning when L4 added without sicknessOptIn */}
      {hasStandardL4WithoutOptIn && (
        <div style={{
          padding: '0.55rem 0.7rem',
          borderRadius: 'var(--radius-sm)',
          backgroundColor: 'hsla(var(--accent-warning) / 0.1)',
          border: '1px solid hsla(var(--accent-warning) / 0.35)',
          fontSize: '0.76rem',
          color: 'hsl(var(--accent-warning))',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.45rem'
        }}>
          <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>
            {isPl
              ? 'Dobrowolne ubezpieczenie chorobowe jest WYŁĄCZONE — zwolnienie L4 (kod 313) nie obniży składek społecznych ZUS (wyjątek: wypadek przy pracy — kod 314).'
              : 'Voluntary ZUS sickness insurance is OFF — standard L4 (code 313) will NOT reduce ZUS Social contributions (exception: work accident code 314).'}
          </span>
        </div>
      )}

      {/* Encrypted ZIP password prompt when needed */}
      {pendingZipFile && (
        <div style={{
          padding: '0.6rem 0.75rem',
          borderRadius: 'var(--radius-sm)',
          backgroundColor: 'hsla(var(--accent-info) / 0.08)',
          border: '1px solid hsla(var(--accent-info) / 0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          flexWrap: 'wrap'
        }}>
          <Lock size={14} style={{ color: 'hsl(var(--accent-info))' }} />
          <input
            type="password"
            className="form-input"
            value={importZipPassword}
            onChange={(e) => setImportZipPassword(e.target.value)}
            placeholder={isPl ? 'Hasło szyfrowania ZIP z PUE ZUS' : 'PUE ZUS ZIP encryption password'}
            style={{ flex: '1 1 180px', minHeight: '36px', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={importing || !importZipPassword}
            onClick={() => uploadEzlaFile(pendingZipFile, importZipPassword)}
            style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem', minHeight: '36px' }}
          >
            {isPl ? 'Rozszyfruj i importuj' : 'Decrypt & Import'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => { setPendingZipFile(null); setImportZipPassword(''); }}
            style={{ padding: '0.35rem 0.6rem', fontSize: '0.78rem', minHeight: '36px' }}
          >
            {isPl ? 'Anuluj' : 'Cancel'}
          </button>
        </div>
      )}

      {/* Feedback Banner */}
      {statusNote && (
        <div className={`badge-unified badge-unified-${statusNote.tone}`} style={{
          padding: '0.45rem 0.65rem',
          borderRadius: 'var(--radius-sm)',
          fontSize: '0.77rem',
          whiteSpace: 'normal',
          lineHeight: 1.4,
          justifyContent: 'flex-start'
        }}>
          {statusNote.text}
        </div>
      )}

      {/* L4 Periods Rows */}
      {periods.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {periods.map((item, idx) => {
            const isCancelled = (item?.status || 'active') === 'cancelled';
            return (
              <div
                key={item.id || idx}
                style={{
                  padding: '0.55rem 0.65rem',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'hsl(var(--bg-panel))',
                  border: '1px solid hsl(var(--border-color))',
                  opacity: isCancelled ? 0.6 : 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <input
                    type="date"
                    className="form-input"
                    value={item.start || ''}
                    aria-label={isPl ? 'L4 data od' : 'L4 start date'}
                    onChange={(e) => {
                      const next = [...periods];
                      next[idx] = { ...next[idx], start: e.target.value };
                      updatePeriods(next);
                    }}
                    style={{ width: 'auto', minHeight: '36px', padding: '0.25rem 0.45rem', fontSize: '0.8rem', fontFamily: 'var(--font-mono)' }}
                  />
                  <span style={{ color: 'hsl(var(--text-muted))' }}>→</span>
                  <input
                    type="date"
                    className="form-input"
                    value={item.end || ''}
                    aria-label={isPl ? 'L4 data do' : 'L4 end date'}
                    onChange={(e) => {
                      const next = [...periods];
                      next[idx] = { ...next[idx], end: e.target.value };
                      updatePeriods(next);
                    }}
                    style={{ width: 'auto', minHeight: '36px', padding: '0.25rem 0.45rem', fontSize: '0.8rem', fontFamily: 'var(--font-mono)' }}
                  />
                  <input
                    type="text"
                    className="form-input"
                    value={item.certificateNumber || ''}
                    placeholder={isPl ? 'Nr e-ZLA (opcj.)' : 'e-ZLA # (opt.)'}
                    aria-label={isPl ? 'Seria i numer e-ZLA' : 'e-ZLA certificate number'}
                    onChange={(e) => {
                      const next = [...periods];
                      next[idx] = { ...next[idx], certificateNumber: e.target.value.toUpperCase() };
                      updatePeriods(next);
                    }}
                    style={{ width: '125px', minHeight: '36px', padding: '0.25rem 0.45rem', fontSize: '0.78rem', fontFamily: 'var(--font-mono)' }}
                  />
                  <select
                    className="form-input"
                    value={item.benefitCode || '313'}
                    aria-label={isPl ? 'Kod świadczenia ZUS RSA' : 'ZUS RSA benefit code'}
                    onChange={(e) => {
                      const next = [...periods];
                      next[idx] = { ...next[idx], benefitCode: e.target.value };
                      updatePeriods(next);
                    }}
                    style={{ width: 'auto', maxWidth: '100%', minHeight: '36px', padding: '0.25rem 0.45rem', fontSize: '0.78rem' }}
                  >
                    <option value="313">{isPl ? '313 — Zasiłek chorobowy' : '313 — Sickness benefit'}</option>
                    <option value="314">{isPl ? '314 — Wypadkowy (od 1. dnia)' : '314 — Work accident (day 1)'}</option>
                    <option value="312">{isPl ? '312 — Zasiłek opiekuńczy' : '312 — Care allowance'}</option>
                    <option value="311">{isPl ? '311 — Macierzyński' : '311 — Maternity'}</option>
                  </select>
                  <span className={`badge-unified ${isCancelled ? 'badge-unified-danger' : 'badge-unified-neutral'}`} style={{ fontSize: '0.7rem' }}>
                    {isCancelled ? (isPl ? 'Anulowane' : 'Cancelled') : sourceLabel(item.source)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    aria-label={isPl ? 'Usuń okres L4' : 'Remove L4 period'}
                    onClick={() => updatePeriods(periods.filter((_, i) => i !== idx))}
                    style={{ marginLeft: 'auto', padding: '0.3rem 0.5rem', minHeight: '36px', color: 'hsl(var(--accent-danger))' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={item.eligibleForBenefit !== false}
                    onChange={(e) => {
                      const next = [...periods];
                      next[idx] = { ...next[idx], eligibleForBenefit: e.target.checked };
                      updatePeriods(next);
                    }}
                    style={{ width: '15px', height: '15px', accentColor: 'hsl(var(--accent-primary))' }}
                  />
                  <span>
                    {isPl
                      ? 'Prawo do zasiłku z ZUS (spełniony 90-dniowy okres wyczekiwania — zmniejsza składki społeczne)'
                      : 'Eligible for ZUS benefit (90-day waiting period met — pro-rates ZUS Social)'}
                  </span>
                </label>
              </div>
            );
          })}
        </div>
      )}

      {/* Collapsible PUE ZUS / eZUS B2B SOAP Auto-Sync */}
      <div style={{
        borderTop: '1px solid hsl(var(--border-color))',
        paddingTop: '0.6rem'
      }}>
        <button
          type="button"
          onClick={() => setPueOpen(v => !v)}
          style={{
            width: '100%',
            minHeight: '36px',
            background: 'none',
            border: 'none',
            padding: '0.35rem 0',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            color: 'hsl(var(--text-primary))',
            fontSize: '0.82rem',
            fontWeight: 700,
            gap: '0.5rem'
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            <span>{isPl ? 'Automatyczna synchronizacja PUE ZUS / eZUS (B2B e-ZLA SOAP)' : 'PUE ZUS / eZUS Automatic B2B Sync (e-ZLA SOAP)'}</span>
            {formData.zusEzlaLastSyncStatus === 'ok' && (
              <span className="badge-unified badge-unified-success" style={{ fontSize: '0.68rem' }}>
                <CheckCircle2 size={11} /> {isPl ? 'Połączono' : 'Synced'}
              </span>
            )}
            {formData.zusEzlaLastSyncStatus === 'error' && (
              <span className="badge-unified badge-unified-danger" style={{ fontSize: '0.68rem' }}>
                {isPl ? 'Błąd sync' : 'Sync error'}
              </span>
            )}
          </span>
          {pueOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {pueOpen && (
          <div style={{ marginTop: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
              {isPl
                ? 'W PUE/eZUS → Płatnik → Zaświadczenia lekarskie → Konfiguracja usługi raportowania e-ZLA ustaw dedykowany e-mail B2B, hasło do usługi oraz hasło szyfrowania ZIP (AES-256). Wszystkie hasła są szyfrowane w Twoim sejfie AES-256-GCM. Uwaga: usługa B2B ZUS dotyczy panelu Płatnika — jednoosobowe JDG bez pracowników mogą również wrzucić PDF/CSV z zakładki Ubezpieczony powyżej.'
                : 'In PUE/eZUS → Płatnik → Medical Certificates (Zaświadczenia lekarskie) → e-ZLA Reporting Service Setup, configure a dedicated B2B email, service password, and ZIP AES-256 password. All credentials are encrypted at rest in your vault. Note: ZUS B2B feed targets the Płatnik panel — solo JDGs without employees can also drop their PDF/CSV from PUE → Insured (Ubezpieczony) above.'}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.6rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: '0.76rem' }}>
                  {isPl ? 'Login B2B e-ZLA (e-mail z PUE)' : 'PUE e-ZLA B2B Login (email)'}
                </label>
                <input
                  type="email"
                  className="form-input"
                  value={formData.zusEzlaLogin || ''}
                  onChange={(e) => setFormData(prev => ({ ...prev, zusEzlaLogin: e.target.value }))}
                  placeholder="ezla@firma.pl"
                  style={{ minHeight: '36px', fontSize: '0.82rem' }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <div className="form-label" style={{ fontSize: '0.76rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                  <span>{isPl ? 'Hasło do usługi B2B ZUS' : 'PUE ZUS Service Password'}</span>
                  {formData.zusEzlaServicePass === MASKED_SECRET && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.06rem 0.4rem', borderRadius: '999px', backgroundColor: 'hsla(var(--accent-success) / 0.15)', color: 'hsl(var(--accent-success))' }}>
                        ✓ {isPl ? 'Zapisane' : 'Saved'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, zusEzlaServicePass: '' }))}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.68rem', color: 'hsl(var(--text-muted))', textDecoration: 'underline' }}
                      >
                        {isPl ? 'Wyczyść' : 'Clear'}
                      </button>
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  className="form-input"
                  value={formData.zusEzlaServicePass === MASKED_SECRET ? '' : (formData.zusEzlaServicePass || '')}
                  onChange={(e) => setFormData(prev => ({ ...prev, zusEzlaServicePass: e.target.value }))}
                  placeholder={formData.zusEzlaServicePass === MASKED_SECRET
                    ? (isPl ? 'Zapisane — wpisz nowe, aby zmienić' : 'Saved — type new to replace')
                    : '••••••••'}
                  style={{ minHeight: '36px', fontSize: '0.82rem' }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <div className="form-label" style={{ fontSize: '0.76rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                  <span>{isPl ? 'Hasło szyfrowania ZIP (AES-256)' : 'ZIP Report Encryption Password'}</span>
                  {formData.zusEzlaZipPass === MASKED_SECRET && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.06rem 0.4rem', borderRadius: '999px', backgroundColor: 'hsla(var(--accent-success) / 0.15)', color: 'hsl(var(--accent-success))' }}>
                        ✓ {isPl ? 'Zapisane' : 'Saved'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, zusEzlaZipPass: '' }))}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.68rem', color: 'hsl(var(--text-muted))', textDecoration: 'underline' }}
                      >
                        {isPl ? 'Wyczyść' : 'Clear'}
                      </button>
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  className="form-input"
                  value={formData.zusEzlaZipPass === MASKED_SECRET ? '' : (formData.zusEzlaZipPass || '')}
                  onChange={(e) => setFormData(prev => ({ ...prev, zusEzlaZipPass: e.target.value }))}
                  placeholder={formData.zusEzlaZipPass === MASKED_SECRET
                    ? (isPl ? 'Zapisane — wpisz nowe, aby zmienić' : 'Saved — type new to replace')
                    : '••••••••'}
                  style={{ minHeight: '36px', fontSize: '0.82rem' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(formData.zusEzlaEnabled)}
                  onChange={(e) => setFormData(prev => ({ ...prev, zusEzlaEnabled: e.target.checked }))}
                  style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                />
                <span>{isPl ? 'Codzienna automatyczna synchronizacja e-ZLA z ZUS' : 'Daily automatic e-ZLA sync from PUE ZUS'}</span>
              </label>

              <button
                type="button"
                className="btn btn-primary"
                disabled={syncing || !formData.zusEzlaLogin}
                onClick={handleSyncPueZus}
                style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem', minHeight: '36px', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <RefreshCw size={14} className={syncing ? 'spin' : ''} />
                <span>{syncing ? (isPl ? 'Łączę z ZUS…' : 'Syncing ZUS…') : (isPl ? 'Synchronizuj teraz z PUE ZUS' : 'Sync Now from PUE ZUS')}</span>
              </button>
            </div>

            {formData.zusEzlaLastSyncAt && (
              <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))', fontFamily: 'var(--font-mono)' }}>
                {isPl ? 'Ostatnia synchronizacja' : 'Last sync'}: {String(formData.zusEzlaLastSyncAt).replace('T', ' ').slice(0, 16)} UTC
                {formData.zusEzlaLastSyncMessage ? ` — ${formData.zusEzlaLastSyncMessage}` : ''}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
