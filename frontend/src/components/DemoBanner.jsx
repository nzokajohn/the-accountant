import React from 'react';
import { Eye } from 'lucide-react';

/** Shown on every screen of the shared read-only demo workspace. Theme tokens only. */
export default function DemoBanner({ lang = 'pl', onCreateAccount }) {
  const isPl = lang === 'pl';
  return (
    <div
      role="status"
      className="no-print"
      style={{
        marginBottom: '0.85rem',
        padding: '0.55rem 0.9rem',
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'hsla(var(--accent-info) / 0.1)',
        border: '1px solid hsla(var(--accent-info) / 0.35)',
        color: 'hsl(var(--text-primary))',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.5rem 0.75rem',
        fontSize: '0.83rem',
        lineHeight: 1.45
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
        <Eye size={16} style={{ color: 'hsl(var(--accent-info))', flexShrink: 0 }} aria-hidden="true" />
        <span>
          <strong>DEMO</strong>
          {isPl
            ? ' · Przykładowa firma i fikcyjne dane. Możesz wszystko oglądać, ale zmiany nie są zapisywane.'
            : ' · A sample business with fictional data. Look around freely; changes are not saved.'}
        </span>
      </div>
      <button type="button" className="btn btn-primary" style={{ minHeight: '36px' }} onClick={onCreateAccount}>
        {isPl ? 'Załóż własne konto' : 'Create your account'}
      </button>
    </div>
  );
}
