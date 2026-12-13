import nodemailer from 'nodemailer';
import { logger } from './logger.js';

let testOutboxHook = null;

export function setPlatformEmailTestHook(fn) {
  testOutboxHook = typeof fn === 'function' ? fn : null;
}

/**
 * Sends platform/system SaaS transactional emails (email verification, password reset,
 * security notices, billing receipts). Kept strictly separate from tenant-owned
 * client-invoice SMTP (`smtpSafe.js`).
 *
 * Supported MAIL_TRANSPORT values:
 * - 'log' (default in test/dev or when credentials are unset)
 * - 'resend' (HTTPS Resend EU API via RESEND_API_KEY)
 * - 'ses_smtp' | 'smtp' (AWS SES eu-north-1 or platform SMTP via PLATFORM_SMTP_*)
 */
export async function sendPlatformEmail({
  to,
  subject,
  html,
  text = '',
  replyTo = process.env.MAIL_REPLY_TO || 'hi@your-domain.example',
  fetchImpl = globalThis.fetch
}) {
  const recipient = String(to || '').trim();
  if (!recipient || !recipient.includes('@')) {
    throw new Error('Valid recipient email address is required.');
  }

  const from = process.env.MAIL_FROM || 'The Accountant <noreply@your-domain.example>';
  const mode = (process.env.NODE_ENV === 'test' && !process.env.FORCE_LIVE_MAIL_IN_TEST)
    ? 'log'
    : String(process.env.MAIL_TRANSPORT || 'log').trim().toLowerCase();

  if (testOutboxHook) {
    testOutboxHook({ to: recipient, from, replyTo, subject, html, text, mode });
    return { delivered: true, transport: 'test_hook' };
  }

  if (mode === 'resend' && process.env.RESEND_API_KEY) {
    const resp = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [recipient],
        reply_to: replyTo,
        subject,
        html,
        ...(text ? { text } : {})
      })
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Resend API error (${resp.status}): ${errText.slice(0, 180)}`);
    }
    const data = await resp.json().catch(() => ({}));
    return { delivered: true, transport: 'resend', id: data.id || '' };
  }

  if ((mode === 'ses_smtp' || mode === 'smtp') && process.env.PLATFORM_SMTP_HOST) {
    const transporter = nodemailer.createTransport({
      host: process.env.PLATFORM_SMTP_HOST,
      port: Number(process.env.PLATFORM_SMTP_PORT) || 587,
      secure: String(process.env.PLATFORM_SMTP_SECURE || 'false').toLowerCase() === 'true',
      auth: process.env.PLATFORM_SMTP_USER
        ? { user: process.env.PLATFORM_SMTP_USER, pass: process.env.PLATFORM_SMTP_PASS || '' }
        : undefined,
      requireTLS: String(process.env.PLATFORM_SMTP_SECURE || 'false').toLowerCase() !== 'true',
      tls: { minVersion: 'TLSv1.2' },
      disableFileAccess: true,
      disableUrlAccess: true
    });
    const info = await transporter.sendMail({
      from,
      to: recipient,
      replyTo,
      subject,
      html,
      ...(text ? { text } : {})
    });
    return { delivered: true, transport: mode, id: info?.messageId || '' };
  }

  logger.info('Platform email logged (MAIL_TRANSPORT=log)', { subject, transport: 'log' });
  return { delivered: false, transport: 'log' };
}
