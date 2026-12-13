import dns from 'dns';
import net from 'net';

const MASKED_SECRET = '••••••••';

export function isPrivateOrReservedIp(ipStr) {
  const raw = String(ipStr || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw) return true;

  // Unwrap IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  if (raw.startsWith('::ffff:')) {
    const mappedV4 = raw.slice(7);
    if (net.isIPv4(mappedV4)) return isPrivateOrReservedIp(mappedV4);
  }

  const version = net.isIP(raw);
  if (version === 4) {
    const parts = raw.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // RFC 6598 CGNAT
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (version === 6) {
    // Allow only global unicast (2000::/3). Everything else — loopback, ULA, link-local, multicast and every
    // IPv4-embedding form (::ffff:7f00:1, ::127.0.0.1, 64:ff9b::/96) — is rejected.
    const groups = raw.split(':');
    const first = groups[0] === '' ? 0 : parseInt(groups[0], 16);
    if (!(first >= 0x2000 && first <= 0x3fff)) return true;
    if (first === 0x2002) return true; // 6to4 embeds an IPv4 address
    if (first === 0x2001 && (groups[1] === '' || parseInt(groups[1], 16) === 0 || parseInt(groups[1], 16) === 0xdb8)) return true; // Teredo, documentation
    return false;
  }

  return true;
}

export function isDisallowedHostname(rawHost) {
  const h = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  if (net.isIP(h)) {
    return isPrivateOrReservedIp(h);
  }
  return false;
}

/**
 * Resolves an atomic SMTP credential set (never mixing user SMTP with process.env SMTP)
 * and pins the resolved public IP with `tls.servername` to block SSRF & DNS rebinding.
 */
export async function resolvePinnedSmtpConfig({
  userSmtp = null,
  allowEnvFallback = false,
  lookupFn = (hostname) => dns.promises.lookup(hostname, { all: true, verbatim: true })
} = {}) {
  const uHost = String(userSmtp?.host || userSmtp?.smtpHost || '').trim();
  const uUser = String(userSmtp?.user || userSmtp?.smtpUser || '').trim();
  const rawPass = userSmtp?.pass !== undefined
    ? String(userSmtp.pass)
    : (userSmtp?.smtpPass !== undefined ? String(userSmtp.smtpPass) : '');
  const uPass = rawPass === MASKED_SECRET ? '' : rawPass.trim();

  const anyUserSmtpProvided = Boolean(uHost || uUser || uPass);

  let host = '';
  let port = 587;
  let secure = false;
  let user = '';
  let pass = '';
  let from = '';

  if (anyUserSmtpProvided || !allowEnvFallback) {
    if (!uHost || !uUser || !uPass) {
      const err = new Error('Complete custom SMTP configuration (host, user, and password) is required in Settings.');
      err.status = 400;
      throw err;
    }
    host = uHost;
    port = parseInt(userSmtp?.port || userSmtp?.smtpPort, 10) || 587;
    // Port 465 is implicit TLS (WP, Onet, Interia…); Settings has no SSL toggle, so the port decides.
    secure = port === 465 || (userSmtp?.secure !== undefined ? Boolean(userSmtp.secure) : Boolean(userSmtp?.smtpSecure));
    user = uUser;
    pass = uPass;
    from = String(userSmtp?.from || userSmtp?.smtpFrom || uUser).trim();
  } else {
    host = String(process.env.SMTP_HOST || '').trim();
    port = parseInt(process.env.SMTP_PORT, 10) || 587;
    secure = port === 465 || process.env.SMTP_SECURE === 'true';
    user = String(process.env.SMTP_USER || '').trim();
    pass = String(process.env.SMTP_PASS || '').trim();
    from = String(process.env.SMTP_FROM || user).trim();
    if (!host || !user || !pass) {
      const err = new Error('System SMTP is not configured.');
      err.status = 400;
      throw err;
    }
  }

  if (isDisallowedHostname(host)) {
    const err = new Error('Invalid or restricted SMTP hostname.');
    err.status = 400;
    throw err;
  }

  let pinnedIp = host;
  if (!net.isIP(host)) {
    let records;
    try {
      records = await lookupFn(host);
    } catch {
      const err = new Error(`Unable to resolve SMTP hostname: ${host}`);
      err.status = 400;
      throw err;
    }
    const list = Array.isArray(records) ? records : (records ? [records] : []);
    if (list.length === 0 || list.some(r => isPrivateOrReservedIp(r?.address))) {
      const err = new Error('SMTP hostname resolves to a restricted or private IP address.');
      err.status = 400;
      throw err;
    }
    pinnedIp = list[0].address;
  }

  return {
    from,
    transportOptions: {
      host: pinnedIp,
      port,
      secure,
      auth: { user, pass },
      // Never send credentials or mail unencrypted: port 587 must upgrade via STARTTLS.
      requireTLS: !secure,
      tls: { servername: host, minVersion: 'TLSv1.2' },
      // Message fields are data, never paths or URLs to load.
      disableFileAccess: true,
      disableUrlAccess: true
    }
  };
}
