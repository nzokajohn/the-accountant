import React from 'react';
import { toSingleLanguageEmail } from '../utils/mailLanguage';

/** Read-only rendering of an outgoing email exactly as sent (same language conversion as sendEmailRequest). */
export default function EmailPreview({ email, lang = null, to = '' }) {
  const { subject, body } = toSingleLanguageEmail(email.subject, email.body, lang);
  return (
    <div style={{ marginTop: '0.5rem', border: '1px solid hsl(var(--border-color) / 0.6)', borderRadius: '8px', overflow: 'hidden', background: 'hsl(var(--bg-surface))' }}>
      <div style={{ padding: '0.5rem 0.75rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', fontSize: '0.78rem', display: 'grid', gap: '0.15rem' }}>
        {to ? <div><span style={{ color: 'hsl(var(--text-secondary))' }}>To: </span>{to}</div> : null}
        <div><span style={{ color: 'hsl(var(--text-secondary))' }}>Subject: </span><strong style={{ color: 'hsl(var(--text-primary))' }}>{subject}</strong></div>
      </div>
      <pre style={{ margin: 0, padding: '0.75rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'inherit', fontSize: '0.8rem', lineHeight: 1.5, color: 'hsl(var(--text-primary))', maxHeight: '320px', overflowY: 'auto' }}>
        {body}
      </pre>
    </div>
  );
}
