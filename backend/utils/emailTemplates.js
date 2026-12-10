function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapEmailLayout({ title, bodyHtml, footerNote }) {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#141720;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:28px;">
    <div style="font-size:13px;font-weight:700;letter-spacing:0.04em;color:#4f46e5;text-transform:uppercase;margin-bottom:10px;">The Accountant</div>
    <h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#0f172a;">${esc(title)}</h1>
    <div style="font-size:14px;line-height:1.6;color:#334155;">${bodyHtml}</div>
    <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0 14px;" />
    <div style="font-size:12px;line-height:1.5;color:#64748b;">${esc(footerNote)}</div>
  </div>
</body>
</html>`;
}

export function buildVerifyEmailTemplate({ username, verifyUrl, lang = 'en' }) {
  const isPl = lang === 'pl';
  const subject = isPl
    ? '[The Accountant] Potwierdź swój adres e-mail'
    : '[The Accountant] Verify your email address';
  const title = isPl ? 'Potwierdź adres e-mail' : 'Confirm your email address';
  const bodyHtml = isPl
    ? `<p>Cześć <strong>${esc(username)}</strong>,</p>
       <p>Kliknij przycisk poniżej, aby zweryfikować swój adres e-mail. Zweryfikowany e-mail umożliwia bezpieczne odzyskiwanie hasła oraz alerty terminów podatkowych.</p>
       <p style="margin:22px 0;"><a href="${esc(verifyUrl)}" style="display:inline-block;padding:12px 22px;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;">Potwierdź e-mail</a></p>
       <p style="font-size:12px;color:#64748b;">Link wygasa po 24 godzinach. Jeśli to nie Ty rejestrowałeś konto, zignoruj tę wiadomość.</p>`
    : `<p>Hi <strong>${esc(username)}</strong>,</p>
       <p>Click the button below to verify your email address. A verified email enables secure password reset links and statutory tax deadline alerts.</p>
       <p style="margin:22px 0;"><a href="${esc(verifyUrl)}" style="display:inline-block;padding:12px 22px;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;">Verify email address</a></p>
       <p style="font-size:12px;color:#64748b;">This link expires in 24 hours. If you did not create this account, you can safely ignore this email.</p>`;
  const footerNote = isPl
    ? 'The Accountant — Księgowość JDG, KSeF 2.0 i Panel Biura Rachunkowego (EEA / AWS Stockholm).'
    : 'The Accountant — Polish JDG Accounting, KSeF 2.0 & Accountant Portal (EEA / AWS Stockholm).';

  return {
    subject,
    html: wrapEmailLayout({ title, bodyHtml, footerNote }),
    text: `${title}\n\n${verifyUrl}\n`
  };
}

export function buildPasswordResetTemplate({ username, resetUrl, lang = 'en' }) {
  const isPl = lang === 'pl';
  const subject = isPl
    ? '[The Accountant] Resetowanie hasła (link ważny 15 min)'
    : '[The Accountant] Password reset link (valid 15 min)';
  const title = isPl ? 'Zresetuj swoje hasło' : 'Reset your password';
  const bodyHtml = isPl
    ? `<p>Cześć <strong>${esc(username)}</strong>,</p>
       <p>Otrzymaliśmy prośbę o zmianę hasła do Twojego konta. Kliknij poniżej w ciągu <strong>15 minut</strong>, aby ustawić nowe hasło (wszystkie dotychczasowe sesje zostaną wylogowane):</p>
       <p style="margin:22px 0;"><a href="${esc(resetUrl)}" style="display:inline-block;padding:12px 22px;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;">Ustaw nowe hasło</a></p>
       <p style="font-size:12px;color:#64748b;">Jeśli nie prosiłeś o reset hasła, zignoruj tę wiadomość — Twoje hasło pozostaje bez zmian.</p>`
    : `<p>Hi <strong>${esc(username)}</strong>,</p>
       <p>We received a request to reset your password. Use the single-use link below within <strong>15 minutes</strong> to choose a new password (all existing sessions will be signed out):</p>
       <p style="margin:22px 0;"><a href="${esc(resetUrl)}" style="display:inline-block;padding:12px 22px;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;">Set new password</a></p>
       <p style="font-size:12px;color:#64748b;">If you did not request a reset, ignore this email — your password remains unchanged.</p>`;
  const footerNote = isPl
    ? 'Ze względów bezpieczeństwa link działa tylko raz.'
    : 'For your security, this link can only be used once.';

  return {
    subject,
    html: wrapEmailLayout({ title, bodyHtml, footerNote }),
    text: `${title}\n\n${resetUrl}\n`
  };
}

export function buildSecurityAlertTemplate({ username, actionLabel, lang = 'en' }) {
  const isPl = lang === 'pl';
  const subject = isPl
    ? '[The Accountant] Alert bezpieczeństwa konta'
    : '[The Accountant] Account security alert';
  const title = isPl ? 'Zmiana ustawień bezpieczeństwa' : 'Account security update';
  const bodyHtml = isPl
    ? `<p>Cześć <strong>${esc(username)}</strong>,</p>
       <p>Na Twoim koncie wykonano działanie: <strong>${esc(actionLabel)}</strong>.</p>
       <p>Jeśli to nie Ty, natychmiast zmień hasło oraz unieważnij wszystkie sesje w Ustawieniach → Bezpieczeństwo.</p>`
    : `<p>Hi <strong>${esc(username)}</strong>,</p>
       <p>A security action was completed on your account: <strong>${esc(actionLabel)}</strong>.</p>
       <p>If this was not you, change your password immediately and sign out all devices in Settings → Security.</p>`;
  const footerNote = 'The Accountant Security Notification';
  return {
    subject,
    html: wrapEmailLayout({ title, bodyHtml, footerNote }),
    text: `${title}: ${actionLabel}`
  };
}

/** Sent to a client right after their accountant removes them (linked: client's language; off-app: Polish). */
export function buildClientRemovedByAccountantTemplate({ clientName, firmName, linked, lang = 'pl' }) {
  const isPl = lang !== 'en';
  const subject = isPl
    ? `[The Accountant] ${firmName} zakończyło obsługę Twojej firmy`
    : `[The Accountant] ${firmName} has removed your company`;
  const title = isPl ? 'Zmiana w obsłudze księgowej' : 'Change in your accounting service';
  const bodyHtml = isPl
    ? `<p>Dzień dobry,</p>
       <p>Biuro rachunkowe <strong>${esc(firmName)}</strong> usunęło firmę <strong>${esc(clientName)}</strong> ze swojej listy klientów w systemie The Accountant.</p>
       ${linked
    ? '<p>Biuro nie ma już dostępu do Twoich dokumentów. Twoje dane pozostają na Twoim koncie. W Ustawieniach możesz połączyć się z innym biurem.</p>'
    : '<p>Dane Twojej firmy prowadzone przez biuro w systemie zostały usunięte.</p>'}
       <p>W razie pytań odpowiedz na tę wiadomość — trafi ona do biura.</p>`
    : `<p>Hello,</p>
       <p>The accounting office <strong>${esc(firmName)}</strong> has removed <strong>${esc(clientName)}</strong> from its client list in The Accountant.</p>
       ${linked
    ? '<p>The office no longer has access to your documents. Your data stays in your account. You can connect another accountant in Settings.</p>'
    : '<p>The records the office kept for your company in the system have been deleted.</p>'}
       <p>If you have questions, reply to this email — it goes to the office.</p>`;
  const footerNote = isPl
    ? 'The Accountant — Księgowość JDG, KSeF 2.0 i Panel Biura Rachunkowego.'
    : 'The Accountant — Polish JDG Accounting, KSeF 2.0 & Accountant Portal.';
  return {
    subject,
    html: wrapEmailLayout({ title, bodyHtml, footerNote }),
    text: isPl
      ? `${firmName} usunęło firmę ${clientName} ze swojej listy klientów w The Accountant.`
      : `${firmName} has removed ${clientName} from its client list in The Accountant.`
  };
}
