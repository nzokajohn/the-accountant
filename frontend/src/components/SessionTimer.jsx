import { IDLE_GRACE_MS, IDLE_LIMIT_MS } from '../utils/idleSession';

// Sign-out countdown pill: full limit while active, runs down once this tab has been idle for the grace period.
export default function SessionTimer({ remainingSec, lang, style }) {
  const warn = remainingSec <= 120;
  const limitMin = IDLE_LIMIT_MS / 60000;
  const graceMin = IDLE_GRACE_MS / 60000;
  return (
    <span
      role="timer"
      aria-label={lang === 'pl' ? 'Czas do automatycznego wylogowania' : 'Time until automatic sign-out'}
      title={lang === 'pl'
        ? `Wylogowanie po ${limitMin} min bezczynności w tej karcie (licznik rusza po ${graceMin} min bez aktywności)`
        : `Sign-out after ${limitMin} min of inactivity in this tab (countdown starts after ${graceMin} min idle)`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        fontSize: '0.66rem',
        fontWeight: 800,
        fontVariantNumeric: 'tabular-nums',
        lineHeight: 1,
        padding: '2px 7px',
        borderRadius: '999px',
        whiteSpace: 'nowrap',
        backgroundColor: warn ? 'hsla(var(--accent-danger) / 0.14)' : 'hsla(var(--text-primary) / 0.06)',
        color: warn ? 'hsl(var(--accent-danger))' : 'hsl(var(--text-secondary))',
        border: warn ? '1px solid hsla(var(--accent-danger) / 0.35)' : '1px solid hsla(var(--text-primary) / 0.1)',
        ...style
      }}
    >
      {String(Math.floor(remainingSec / 60)).padStart(2, '0')}:{String(remainingSec % 60).padStart(2, '0')}
    </span>
  );
}
