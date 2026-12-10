import React, { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, KeyRound, MailCheck } from 'lucide-react';
import { API_BASE_URL } from '../utils/config';
import { useEscapeKey } from '../utils/useEscapeKey';

/**
 * Handles URL-driven auth lifecycle tokens:
 *  - ?verify_email=<token>
 *  - ?reset_password=<token>
 * Uses strictly theme CSS tokens from index.css / UI_GUIDELINES.md.
 */
export default function AuthResetViews({
  verifyToken = '',
  resetToken = '',
  lang = 'en',
  onDone
}) {
  const isPl = lang === 'pl';
  const [verifyState, setVerifyState] = useState({ status: verifyToken ? 'loading' : 'idle', message: '' });
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetState, setResetState] = useState({ status: 'idle', message: '' });
  useEscapeKey(Boolean(verifyToken || resetToken), onDone);

  useEffect(() => {
    if (!verifyToken) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/auth/verify-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: verifyToken })
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data.success) {
          setVerifyState({
            status: 'ok',
            message: isPl
              ? `Adres e-mail ${data.email || ''} został zweryfikowany.`
              : `Email address ${data.email || ''} is now verified.`
          });
        } else {
          setVerifyState({
            status: 'error',
            message: data.error || (isPl ? 'Link weryfikacyjny jest nieprawidłowy lub wygasł.' : 'Verification link is invalid or expired.')
          });
        }
      } catch {
        if (!cancelled) {
          setVerifyState({
            status: 'error',
            message: isPl ? 'Nie udało się połączyć z serwerem.' : 'Could not reach server.'
          });
        }
      }
    })();
    return () => { cancelled = true; };
  }, [verifyToken, isPl]);

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    if (newPassword.length < 12) {
      setResetState({
        status: 'error',
        message: isPl ? 'Hasło musi mieć co najmniej 12 znaków.' : 'Password must be at least 12 characters.'
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetState({
        status: 'error',
        message: isPl ? 'Hasła nie są identyczne.' : 'Passwords do not match.'
      });
      return;
    }
    setResetState({ status: 'loading', message: '' });
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword, language: lang })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setResetState({
          status: 'ok',
          message: isPl
            ? 'Hasło zmienione i wszystkie stare sesje zostały wylogowane. Możesz się zalogować.'
            : 'Password updated and all prior sessions signed out. You can sign in now.'
        });
      } else {
        setResetState({
          status: 'error',
          message: data.error || (isPl ? 'Link resetujący wygasł lub został już użyty.' : 'Reset link expired or already used.')
        });
      }
    } catch {
      setResetState({
        status: 'error',
        message: isPl ? 'Błąd sieci.' : 'Network error.'
      });
    }
  };

  if (!verifyToken && !resetToken) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        backdropFilter: 'blur(6px)'
      }}
    >
      <div className="glass-panel" style={{ width: '100%', maxWidth: '440px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {verifyToken && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontWeight: 700, fontSize: '1.05rem', color: 'hsl(var(--text-primary))' }}>
              <MailCheck size={20} style={{ color: 'hsl(var(--accent-primary))' }} />
              <span>{isPl ? 'Weryfikacja adresu e-mail' : 'Email Verification'}</span>
            </div>
            {verifyState.status === 'loading' && (
              <div style={{ fontSize: '0.88rem', color: 'hsl(var(--text-secondary))' }}>
                {isPl ? 'Weryfikuję link…' : 'Verifying link…'}
              </div>
            )}
            {verifyState.status === 'ok' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--accent-success))', fontSize: '0.9rem', fontWeight: 600 }}>
                <CheckCircle2 size={18} />
                <span>{verifyState.message}</span>
              </div>
            )}
            {verifyState.status === 'error' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--accent-danger))', fontSize: '0.9rem', fontWeight: 600 }}>
                <ShieldAlert size={18} />
                <span>{verifyState.message}</span>
              </div>
            )}
            <button type="button" className="btn btn-primary" onClick={onDone} style={{ minHeight: '40px' }}>
              {isPl ? 'Przejdź do aplikacji' : 'Continue to App'}
            </button>
          </>
        )}

        {resetToken && !verifyToken && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontWeight: 700, fontSize: '1.05rem', color: 'hsl(var(--text-primary))' }}>
              <KeyRound size={20} style={{ color: 'hsl(var(--accent-primary))' }} />
              <span>{isPl ? 'Ustaw nowe hasło' : 'Set New Password'}</span>
            </div>

            {resetState.status === 'ok' ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--accent-success))', fontSize: '0.9rem', fontWeight: 600 }}>
                  <CheckCircle2 size={18} />
                  <span>{resetState.message}</span>
                </div>
                <button type="button" className="btn btn-primary" onClick={onDone} style={{ minHeight: '40px' }}>
                  {isPl ? 'Przejdź do logowania' : 'Go to Sign In'}
                </button>
              </>
            ) : (
              <form onSubmit={handleResetSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">{isPl ? 'Nowe hasło (min. 12 znaków)' : 'New password (min 12 chars)'}</label>
                  <input
                    type="password"
                    className="form-input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    minLength={12}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">{isPl ? 'Powtórz hasło' : 'Confirm password'}</label>
                  <input
                    type="password"
                    className="form-input"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    minLength={12}
                  />
                </div>
                {resetState.status === 'error' && (
                  <div style={{ fontSize: '0.82rem', color: 'hsl(var(--accent-danger))', fontWeight: 600 }}>
                    {resetState.message}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-secondary" onClick={onDone} style={{ minHeight: '38px' }}>
                    {isPl ? 'Anuluj' : 'Cancel'}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={resetState.status === 'loading'} style={{ minHeight: '38px' }}>
                    {resetState.status === 'loading' ? (isPl ? 'Zapisuję…' : 'Saving…') : (isPl ? 'Zmień hasło' : 'Update Password')}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
