import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

/**
 * Dismissible bilingual scheduled-maintenance banner (default 03:00–04:00 CET).
 * Renders ONLY when maintenance.enabled is true. Uses strictly CSS theme tokens.
 */
export default function MaintenanceBanner({ maintenance = null, lang = 'en' }) {
  const noticeKey = maintenance?.updatedAt || maintenance?.windowText || 'default';
  const [dismissedKey, setDismissedKey] = useState(() => {
    try { return sessionStorage.getItem('dismissed_maintenance_banner') || ''; } catch { return ''; }
  });

  if (!maintenance?.enabled || dismissedKey === noticeKey) return null;

  const isPl = lang === 'pl';
  const win = maintenance.windowText || '03:00–04:00 CET';
  const datePart = maintenance.dateText ? ` (${maintenance.dateText})` : '';
  const message = isPl
    ? (maintenance.messagePl || `Planowana przerwa techniczna${datePart}: aktualizacja systemu odbędzie się w godzinach ${win}. W tym czasie aplikacja może być chwilowo niedostępna.`)
    : (maintenance.messageEn || `Scheduled Maintenance${datePart}: The Accountant will update between ${win}. The system may be temporarily unavailable during this window.`);

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print"
      style={{
        marginBottom: '0.85rem',
        padding: '0.65rem 0.9rem',
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'hsla(var(--accent-warning) / 0.12)',
        border: '1px solid hsla(var(--accent-warning) / 0.38)',
        color: 'hsl(var(--text-primary))',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.75rem',
        fontSize: '0.83rem',
        lineHeight: 1.45
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
        <AlertTriangle size={16} style={{ color: 'hsl(var(--accent-warning))', flexShrink: 0 }} />
        <span style={{ wordBreak: 'break-word' }}>{message}</span>
      </div>
      <button
        type="button"
        aria-label={isPl ? 'Ukryj komunikat o przerwie technicznej' : 'Dismiss maintenance notice'}
        onClick={() => {
          setDismissedKey(noticeKey);
          try { sessionStorage.setItem('dismissed_maintenance_banner', noticeKey); } catch {}
        }}
        style={{
          background: 'transparent',
          border: 'none',
          color: 'hsl(var(--text-secondary))',
          cursor: 'pointer',
          minWidth: '36px',
          minHeight: '36px',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 'var(--radius-sm)',
          flexShrink: 0
        }}
      >
        <X size={15} />
      </button>
    </div>
  );
}
