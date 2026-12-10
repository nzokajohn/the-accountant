import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  Bug,
  X,
  Send,
  Image as ImageIcon,
  ShieldCheck,
  CheckCircle2,
  Trash2,
  Inbox,
  Loader2
} from 'lucide-react';
import { API_BASE_URL } from '../utils/config';
import { useEscapeKey } from '../utils/useEscapeKey';

/**
 * Re-encodes any user-supplied screenshot through an offscreen HTML5 <canvas> into compact
 * WebP pixels (max 1280px, quality 0.72; falls back to JPEG if browser lacks WebP encode).
 * Strips 100% of original file headers, EXIF metadata, SVG scripts, and polyglot payloads,
 * while keeping EC2 disk footprint minimal (~50 KB per screenshot).
 */
function reencodeSafeScreenshot(file) {
  return new Promise((resolve, reject) => {
    if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      reject(new Error('Only PNG, JPG, or WebP screenshots are accepted (SVG and other files blocked for safety).'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Image exceeds 10 MB limit.'));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        const maxDim = 1280;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (!width || !height) {
          reject(new Error('Could not decode image dimensions.'));
          return;
        }
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const webpUrl = canvas.toDataURL('image/webp', 0.72);
        const cleanDataUrl = webpUrl.startsWith('data:image/webp;')
          ? webpUrl
          : canvas.toDataURL('image/jpeg', 0.72);
        resolve(cleanDataUrl);
      } catch (err) {
        reject(new Error('Failed to sanitize screenshot: ' + err.message));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Invalid or corrupted image file.'));
    };
    img.src = objectUrl;
  });
}

export default function BetaFeedbackModal({
  isOpen,
  onClose,
  currentTab = 'dashboard',
  userEmail = '',
  lang = 'en',
  maintenanceBanner = null,
  onMaintenanceChanged = null
}) {
  const isPl = lang === 'pl';
  useEscapeKey(isOpen, onClose);

  const [activeMode, setActiveMode] = useState('submit'); // 'submit' | 'inbox'
  const [category, setCategory] = useState('bug');
  const [message, setMessage] = useState('');
  const [contactEmail, setContactEmail] = useState(userEmail || '');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [isAdmin, setIsAdmin] = useState(false);
  const [reports, setReports] = useState([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [maintBusy, setMaintBusy] = useState(false);
  const [maintWindow, setMaintWindow] = useState(maintenanceBanner?.windowText || '03:00–04:00 CET');
  const [maintDate, setMaintDate] = useState(maintenanceBanner?.dateText || '');

  const handleToggleMaintenance = async (nextEnabled) => {
    setMaintBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/maintenance`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: nextEnabled,
          windowText: maintWindow.trim() || '03:00–04:00 CET',
          dateText: maintDate.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed');
      if (typeof onMaintenanceChanged === 'function' && data.maintenance) {
        onMaintenanceChanged(data.maintenance);
      }
      toast.success(nextEnabled
        ? (isPl ? 'Baner przerwy technicznej WŁĄCZONY.' : 'Maintenance banner ENABLED for all users.')
        : (isPl ? 'Baner przerwy technicznej WYŁĄCZONY.' : 'Maintenance banner DISABLED.'));
    } catch (err) {
      toast.error(err?.message || 'Error updating maintenance banner.');
    } finally {
      setMaintBusy(false);
    }
  };
  const [previewImage, setPreviewImage] = useState('');

  const fetchReports = useCallback(async () => {
    setLoadingReports(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/feedback`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setIsAdmin(Boolean(data.isAdmin));
        setReports(Array.isArray(data.reports) ? data.reports : []);
      }
    } catch {
      // non-fatal
    } finally {
      setLoadingReports(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setContactEmail((prev) => prev || userEmail || '');
    fetchReports();
  }, [isOpen, userEmail, fetchReports]);

  const handleAttachFile = async (file) => {
    if (!file) return;
    try {
      const sanitized = await reencodeSafeScreenshot(file);
      setScreenshotDataUrl(sanitized);
      toast.success(
        isPl
          ? 'Zrzut ekranu oczyszczony i dołączony bezpiecznie.'
          : 'Screenshot sanitized (re-encoded to safe pixels) & attached.'
      );
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handlePaste = async (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) await handleAttachFile(file);
        break;
      }
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (message.trim().length < 5) {
      toast.error(isPl ? 'Opisz błąd w co najmniej kilku słowach.' : 'Please enter at least a short description.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/feedback`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          message: message.trim(),
          contactEmail: contactEmail.trim(),
          currentTab,
          pageTitle: typeof document !== 'undefined' ? document.title : '',
          screenshotDataUrl
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit report');
      }
      toast.success(
        isPl
          ? `Dziękujemy! Zgłoszenie (${data.id}) zostało zapisane.`
          : `Thank you! Report (${data.id}) has been logged.`
      );
      setMessage('');
      setScreenshotDataUrl('');
      await fetchReports();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (report) => {
    const nextStatus = report.status === 'resolved' ? 'open' : 'resolved';
    try {
      const res = await fetch(`${API_BASE_URL}/api/feedback/${encodeURIComponent(report.id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      if (res.ok) {
        setReports((prev) => prev.map((r) => (r.id === report.id ? { ...r, status: nextStatus } : r)));
      }
    } catch {}
  };

  const handleDeleteReport = async (reportId) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/feedback/${encodeURIComponent(reportId)}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      if (res.ok) {
        setReports((prev) => prev.filter((r) => r.id !== reportId));
        toast.success(isPl ? 'Usunięto zgłoszenie.' : 'Report deleted.');
      }
    } catch {}
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="modal-overlay"
      onClick={onClose}
      onPaste={handlePaste}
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
          width: '100%',
          maxWidth: '640px',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '1.65rem',
          borderRadius: '16px',
          backgroundColor: 'hsl(var(--bg-surface))',
          color: 'hsl(var(--text-primary))',
          border: '1px solid hsla(var(--text-primary) / 0.12)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.65)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', marginBottom: '1rem' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.72rem', fontWeight: 700, color: 'hsl(var(--accent-primary))', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.2rem' }}>
              <Bug size={13} />
              <span>{isPl ? 'PUBLICZNA WERSJA TESTOWA (BETA)' : 'PUBLIC BETA FEEDBACK'}</span>
            </div>
            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>
              {isPl ? 'Zgłoś błąd lub sugestię' : 'Report a Bug or Suggestion'}
            </h3>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {/* Admin-only Maintenance Banner Control (03:00–04:00 CET) */}
        {isAdmin && (
          <div style={{
            marginBottom: '1rem',
            padding: '0.7rem 0.85rem',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'hsla(var(--accent-warning) / 0.09)',
            border: '1px solid hsla(var(--accent-warning) / 0.3)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'hsl(var(--accent-warning))' }}>
                {isPl ? 'Admin: Baner aktualizacji / przerwy technicznej' : 'Admin: Scheduled Maintenance Banner'}
              </span>
              <button
                type="button"
                className={maintenanceBanner?.enabled ? 'btn btn-secondary' : 'btn btn-primary'}
                disabled={maintBusy}
                onClick={() => handleToggleMaintenance(!maintenanceBanner?.enabled)}
                style={{ minHeight: '36px', fontSize: '0.76rem', padding: '0.3rem 0.7rem' }}
              >
                {maintenanceBanner?.enabled
                  ? (isPl ? 'Wyłącz baner' : 'Turn Banner OFF')
                  : (isPl ? 'Włącz baner (3:00–4:00 CET)' : 'Turn Banner ON (3–4 AM CET)')}
              </button>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <input
                type="text"
                className="form-input"
                value={maintWindow}
                onChange={(e) => setMaintWindow(e.target.value)}
                placeholder="03:00–04:00 CET"
                aria-label="Maintenance window"
                style={{ flex: '1 1 150px', minHeight: '36px', fontSize: '0.78rem', padding: '0.3rem 0.55rem' }}
              />
              <input
                type="text"
                className="form-input"
                value={maintDate}
                onChange={(e) => setMaintDate(e.target.value)}
                placeholder={isPl ? 'Data (opcj., np. jutro / 03.12)' : 'Date (opt., e.g. tomorrow / Dec 3)'}
                aria-label="Maintenance date"
                style={{ flex: '1 1 170px', minHeight: '36px', fontSize: '0.78rem', padding: '0.3rem 0.55rem' }}
              />
            </div>
          </div>
        )}

        {/* Mode Tabs (Submit vs Reports / Admin Inbox) */}
        {(isAdmin || reports.length > 0) && (
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.1rem' }}>
            <button
              type="button"
              onClick={() => setActiveMode('submit')}
              className={activeMode === 'submit' ? 'btn btn-primary' : 'btn btn-secondary'}
              style={{ fontSize: '0.78rem', gap: '0.35rem' }}
            >
              <Send size={13} />
              <span>{isPl ? 'Nowe zgłoszenie' : 'Submit Report'}</span>
            </button>
            <button
              type="button"
              onClick={() => { setActiveMode('inbox'); fetchReports(); }}
              className={activeMode === 'inbox' ? 'btn btn-primary' : 'btn btn-secondary'}
              style={{ fontSize: '0.78rem', gap: '0.35rem' }}
            >
              <Inbox size={13} />
              <span>
                {isAdmin
                  ? (isPl ? `Skrzynka Admina (${reports.length})` : `Admin Bug Inbox (${reports.length})`)
                  : (isPl ? `Moje zgłoszenia (${reports.length})` : `My Reports (${reports.length})`)}
              </span>
            </button>
          </div>
        )}

        {activeMode === 'submit' ? (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">{isPl ? 'Kategoria' : 'Category'}</label>
                <select
                  className="form-input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="bug">{isPl ? 'Błąd działania (Bug)' : 'Bug / Broken Feature'}</option>
                  <option value="calculation">{isPl ? 'Wyliczenie podatkowe / KSeF' : 'Tax / KSeF Calculation'}</option>
                  <option value="suggestion">{isPl ? 'Sugestia UX / Ulepszenie' : 'UI / Feature Suggestion'}</option>
                  <option value="other">{isPl ? 'Inne pytanie' : 'Other'}</option>
                </select>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">{isPl ? 'E-mail kontaktowy (opcjonalnie)' : 'Contact email (optional)'}</label>
                <input
                  type="email"
                  className="form-input"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="name@example.com"
                />
              </div>
            </div>

            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label">
                {isPl ? `Opis (aktywna zakładka: ${currentTab})` : `What happened? (active view: ${currentTab})`}
              </label>
              <textarea
                className="form-input"
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  isPl
                    ? 'Opisz krótko co kliknąłeś(-aś), jaki błąd wystąpił lub co warto poprawić... (Możesz też wkleić zrzut ekranu skrótem Cmd+V / Ctrl+V)'
                    : 'Describe what you clicked and what went wrong... (Tip: press Cmd+V / Ctrl+V anywhere in this window to paste a screenshot)'
                }
                style={{ resize: 'vertical', minHeight: '96px' }}
              />
            </div>

            {/* Sanitized Screenshot Attachment */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <label className="btn btn-secondary" style={{ cursor: 'pointer', fontSize: '0.78rem', gap: '0.4rem' }}>
                  <ImageIcon size={14} />
                  <span>{screenshotDataUrl ? (isPl ? 'Zmień zrzut ekranu' : 'Replace Screenshot') : (isPl ? 'Dołącz zrzut ekranu (PNG/JPG lub Cmd+V)' : 'Attach Screenshot (PNG/JPG or Paste)')}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    style={{ display: 'none' }}
                    onChange={(e) => handleAttachFile(e.target.files?.[0])}
                  />
                </label>

                <span style={{ fontSize: '0.71rem', color: 'hsl(var(--text-muted))', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  <ShieldCheck size={13} style={{ color: 'hsl(var(--accent-success))' }} />
                  {isPl ? 'Ochrona antywirusowa: obraz jest przepisywany na czyste piksele JPEG' : 'Safe upload: re-encoded to pure pixels (metadata & scripts stripped)'}
                </span>
              </div>

              {screenshotDataUrl && (
                <div style={{ marginTop: '0.65rem', position: 'relative', display: 'inline-block', border: '1px solid hsla(var(--border-color) / 0.8)', borderRadius: '8px', overflow: 'hidden' }}>
                  <img
                    src={screenshotDataUrl}
                    alt="Sanitized bug preview"
                    style={{ maxHeight: '140px', maxWidth: '100%', display: 'block' }}
                  />
                  <button
                    type="button"
                    onClick={() => setScreenshotDataUrl('')}
                    style={{
                      position: 'absolute',
                      top: '6px',
                      right: '6px',
                      backgroundColor: 'rgba(15, 23, 42, 0.85)',
                      color: '#fff',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '0.2rem 0.45rem',
                      fontSize: '0.72rem',
                      cursor: 'pointer'
                    }}
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.35rem' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                {isPl ? 'Anuluj' : 'Cancel'}
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting} style={{ gap: '0.4rem' }}>
                {submitting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                <span>{submitting ? (isPl ? 'Wysyłanie...' : 'Sending...') : (isPl ? 'Wyślij zgłoszenie' : 'Send Feedback')}</span>
              </button>
            </div>
          </form>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {loadingReports ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: 'hsl(var(--text-secondary))', fontSize: '0.84rem' }}>
                {isPl ? 'Ładowanie zgłoszeń...' : 'Loading feedback reports...'}
              </div>
            ) : reports.length === 0 ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: 'hsl(var(--text-secondary))', fontSize: '0.84rem' }}>
                {isPl ? 'Brak zgłoszeń.' : 'No feedback reports yet.'}
              </div>
            ) : (
              reports.map((rep) => (
                <div
                  key={rep.id}
                  style={{
                    padding: '0.85rem 1rem',
                    borderRadius: '10px',
                    border: '1px solid hsla(var(--border-color) / 0.75)',
                    backgroundColor: 'hsla(var(--bg-panel) / 0.3)',
                    fontSize: '0.8rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.45rem'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <strong style={{ fontFamily: 'monospace', fontSize: '0.74rem' }}>{rep.id}</strong>
                      <span style={{
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '0.1rem 0.45rem',
                        borderRadius: '999px',
                        backgroundColor: rep.status === 'resolved' ? 'hsla(var(--accent-success) / 0.16)' : 'hsla(var(--accent-warning) / 0.16)',
                        color: rep.status === 'resolved' ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-warning))',
                        textTransform: 'uppercase'
                      }}>
                        {rep.status === 'resolved' ? (isPl ? 'Rozwiązane' : 'Resolved') : (isPl ? 'Nowe' : 'Open')}
                      </span>
                      <span style={{ color: 'hsl(var(--text-muted))', fontSize: '0.73rem' }}>
                        {rep.category} • {rep.currentTab || 'app'} • {String(rep.createdAt || '').slice(0, 16).replace('T', ' ')}
                      </span>
                      {isAdmin && (
                        <span style={{ color: 'hsl(var(--accent-primary))', fontWeight: 600, fontSize: '0.73rem' }}>
                          @{rep.username}{rep.contactEmail ? ` (${rep.contactEmail})` : ''}
                        </span>
                      )}
                    </div>

                    {isAdmin && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => handleToggleStatus(rep)}
                          style={{ height: '26px', padding: '0 0.5rem', fontSize: '0.71rem', gap: '0.25rem' }}
                        >
                          <CheckCircle2 size={12} />
                          <span>{rep.status === 'resolved' ? (isPl ? 'Otwórz' : 'Reopen') : (isPl ? 'Rozwiąż' : 'Resolve')}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => handleDeleteReport(rep.id)}
                          style={{ height: '26px', padding: '0 0.45rem', fontSize: '0.71rem', color: 'hsl(var(--accent-danger))' }}
                          aria-label="Delete report"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.48, color: 'hsl(var(--text-primary))' }}>
                    {rep.message}
                  </div>

                  {rep.screenshotDataUrl && (
                    <div>
                      <img
                        src={rep.screenshotDataUrl}
                        alt="Attached screenshot"
                        onClick={() => setPreviewImage(rep.screenshotDataUrl)}
                        style={{
                          maxHeight: '120px',
                          borderRadius: '6px',
                          border: '1px solid hsla(var(--border-color) / 0.8)',
                          cursor: 'zoom-in',
                          marginTop: '0.25rem'
                        }}
                      />
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {previewImage && (
          <div
            onClick={() => setPreviewImage('')}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 100001,
              backgroundColor: 'rgba(0,0,0,0.88)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '1.5rem',
              cursor: 'zoom-out'
            }}
          >
            <img
              src={previewImage}
              alt="Full screenshot preview"
              style={{ maxWidth: '94vw', maxHeight: '90vh', borderRadius: '10px', boxShadow: '0 20px 50px rgba(0,0,0,0.8)' }}
            />
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
