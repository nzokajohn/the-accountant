import { hashPassword } from '../totp.js';
import { setSessionCookie, clearSessionCookie } from '../middleware/security.js';
import { issueAuthToken, consumeAuthToken } from '../utils/authTokens.js';
import { sendPlatformEmail } from '../utils/emailProvider.js';
import {
  buildVerifyEmailTemplate,
  buildPasswordResetTemplate,
  buildSecurityAlertTemplate
} from '../utils/emailTemplates.js';
import { logger } from '../utils/logger.js';

const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;

function getPublicBaseUrl() {
  const configured = String(process.env.APP_PUBLIC_URL || '').trim().replace(/\/$/, '');
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  const allowed = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim().replace(/\/$/, ''))
    .find(s => /^https?:\/\//i.test(s));
  return allowed || 'https://your-domain.example';
}

export async function dispatchVerificationEmail({ baseDir, req, username, email, lang = 'en' }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return null;
  const { token } = issueAuthToken(baseDir, {
    purpose: 'verify_email',
    username,
    email: cleanEmail,
    ttlMs: EMAIL_VERIFY_TTL_MS
  });
  const verifyUrl = `${getPublicBaseUrl(req)}/?verify_email=${encodeURIComponent(token)}`;
  const tpl = buildVerifyEmailTemplate({ username, verifyUrl, lang });
  try {
    await sendPlatformEmail({ to: cleanEmail, ...tpl });
  } catch (err) {
    logger.warn('Verification email send failed (non-fatal)', { err });
  }
  return { token, verifyUrl };
}

export function registerAuthRoutes(app, { baseDir, loadUsers, patchUsers, authLimiter }) {
  // POST /api/auth/verify-email — Public single-use email verification with verified-email uniqueness invariant
  app.post('/api/auth/verify-email', authLimiter, (req, res) => {
    const rawToken = String(req.body?.token || '').trim();
    if (!rawToken) return res.status(400).json({ error: 'Verification token is required.' });

    const payload = consumeAuthToken(baseDir, rawToken, 'verify_email');
    if (!payload) {
      return res.status(400).json({ error: 'Verification link is invalid or has expired.' });
    }

    const normEmail = String(payload.email || '').trim().toLowerCase();
    try {
      patchUsers((users) => {
        const target = users[payload.username];
        if (!target) {
          const err = new Error('Account no longer exists.');
          err.status = 404;
          throw err;
        }
        // Enforce verified-email uniqueness atomically across users.json
        for (const [uname, uObj] of Object.entries(users)) {
          if (uname !== payload.username && uObj?.emailVerified === true && String(uObj.email || '').trim().toLowerCase() === normEmail) {
            const err = new Error('This email address is already verified on another account.');
            err.status = 409;
            throw err;
          }
        }
        target.email = normEmail;
        target.emailVerified = true;
        target.emailVerifiedAt = new Date().toISOString();
        return users;
      });
    } catch (err) {
      const status = Number.isInteger(err?.status) ? err.status : 500;
      return res.status(status).json({ error: err?.message || 'Verification failed.' });
    }

    return res.json({
      success: true,
      username: payload.username,
      email: normEmail,
      emailVerified: true
    });
  });

  // POST /api/auth/resend-verification — Authenticated resend
  // ponytail: in-memory per-account daily cap (resets on restart); enough to stop one account mailing strangers in bulk.
  const resendCounts = new Map();
  app.post('/api/auth/resend-verification', authLimiter, async (req, res) => {
    try {
      const username = req.authUser;
      const users = loadUsers();
      const user = users[username];
      if (!user) return res.status(404).json({ error: 'User not found.' });

      const targetEmail = String(req.body?.email || user.email || '').trim().toLowerCase();
      if (!targetEmail || !targetEmail.includes('@')) {
        return res.status(400).json({ error: 'No email address is configured on this account.' });
      }
      if (user.emailVerified === true && String(user.email || '').trim().toLowerCase() === targetEmail) {
        return res.json({ success: true, alreadyVerified: true });
      }

      const dayKey = `${username}|${new Date().toISOString().slice(0, 10)}`;
      const sentToday = resendCounts.get(dayKey) || 0;
      if (sentToday >= 5) {
        return res.status(429).json({ error: 'Too many verification emails today. Try again tomorrow.' });
      }
      if (resendCounts.size > 5000) resendCounts.clear();
      resendCounts.set(dayKey, sentToday + 1);

      const lang = req.body?.language === 'pl' ? 'pl' : 'en';
      await dispatchVerificationEmail({ baseDir, req, username, email: targetEmail, lang });
      return res.json({ success: true, sent: true });
    } catch (err) {
      logger.error('Resend verification failed', { requestId: req.requestId, err });
      return res.status(500).json({ error: 'Failed to send verification email.' });
    }
  });

  // POST /api/auth/forgot-password — Public anti-enumeration reset request (verified emails only)
  app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
    const genericResp = {
      success: true,
      message: 'If that verified email matches an account, a password reset link has been sent (valid for 15 minutes).'
    };
    const email = String(req.body?.email || '').trim().toLowerCase();
    const hintUsername = String(req.body?.username || '').trim().toLowerCase();
    const lang = req.body?.language === 'pl' ? 'pl' : 'en';

    if (!email || !email.includes('@')) {
      return res.status(202).json(genericResp);
    }

    try {
      const users = loadUsers();
      let matchedUsername = null;
      for (const [uname, uObj] of Object.entries(users)) {
        if (uObj?.emailVerified !== true) continue;
        if (String(uObj.email || '').trim().toLowerCase() !== email) continue;
        if (hintUsername && uname !== hintUsername) continue;
        matchedUsername = uname;
        break;
      }

      if (matchedUsername) {
        const { token } = issueAuthToken(baseDir, {
          purpose: 'reset_password',
          username: matchedUsername,
          email,
          ttlMs: PASSWORD_RESET_TTL_MS
        });
        const resetUrl = `${getPublicBaseUrl(req)}/?reset_password=${encodeURIComponent(token)}`;
        const tpl = buildPasswordResetTemplate({ username: matchedUsername, resetUrl, lang });
        await sendPlatformEmail({ to: email, ...tpl });
      }
    } catch (err) {
      logger.warn('Forgot-password dispatch error', { err });
    }

    return res.status(202).json(genericResp);
  });

  // POST /api/auth/reset-password — Public single-use token reset + revokes all prior sessions
  app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
    const rawToken = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    const lang = req.body?.language === 'pl' ? 'pl' : 'en';

    if (!rawToken) return res.status(400).json({ error: 'Reset token is required.' });
    if (newPassword.length < 12) {
      return res.status(400).json({ error: 'New password must be at least 12 characters long.' });
    }

    let payload;
    try {
      payload = consumeAuthToken(baseDir, rawToken, 'reset_password');
    } catch (err) {
      logger.error('Reset token vault read failed', { requestId: req.requestId, err });
      return res.status(500).json({ error: 'Failed to verify reset token.' });
    }
    if (!payload) {
      return res.status(400).json({ error: 'Password reset link is invalid or has expired.' });
    }

    let targetEmail = '';
    try {
      patchUsers((users) => {
        const target = users[payload.username];
        if (!target) {
          const err = new Error('Account no longer exists.');
          err.status = 404;
          throw err;
        }
        target.password = hashPassword(newPassword);
        target.sessionVersion = (Number(target.sessionVersion) || 1) + 1;
        target.passwordResetAt = new Date().toISOString();
        targetEmail = String(target.email || '');
        return users;
      });
    } catch (err) {
      const status = Number.isInteger(err?.status) ? err.status : 500;
      return res.status(status).json({ error: err?.message || 'Password reset failed.' });
    }

    if (targetEmail) {
      try {
        const tpl = buildSecurityAlertTemplate({
          username: payload.username,
          actionLabel: lang === 'pl' ? 'Zmiana hasła przez link e-mail (wylogowano wszystkie urządzenia)' : 'Password reset via email link (all devices signed out)',
          lang
        });
        await sendPlatformEmail({ to: targetEmail, ...tpl });
      } catch { /* non-fatal */ }
    }

    return res.json({
      success: true,
      message: 'Password updated and all previous sessions signed out. You can now sign in.'
    });
  });

  // POST /api/auth/revoke-all-sessions — Authenticated "Sign out all devices"
  app.post('/api/auth/revoke-all-sessions', authLimiter, (req, res) => {
    const username = req.authUser;
    const includeCurrent = req.body?.includeCurrent === true;
    let nextVersion = 1;

    try {
      patchUsers((users) => {
        const target = users[username];
        if (!target) {
          const err = new Error('Account not found.');
          err.status = 404;
          throw err;
        }
        nextVersion = (Number(target.sessionVersion) || 1) + 1;
        target.sessionVersion = nextVersion;
        return users;
      });
    } catch (err) {
      const status = Number.isInteger(err?.status) ? err.status : 500;
      return res.status(status).json({ error: err?.message || 'Failed to revoke sessions.' });
    }

    if (includeCurrent) {
      clearSessionCookie(res);
    } else {
      setSessionCookie(res, username, undefined, nextVersion);
    }

    return res.json({
      success: true,
      includeCurrent,
      sessionVersion: nextVersion
    });
  });
}
