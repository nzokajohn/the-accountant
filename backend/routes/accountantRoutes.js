import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { requireRole, sanitizeUsername, resolveSafePath } from '../middleware/security.js';
import { readEncryptedJsonFile, patchEncryptedJsonFile, writeEncryptedFile, sendStoredFileAsAttachment } from '../utils/cryptoVault.js';
import { getCanonicalPaymentKey } from '../utils/paymentKeys.js';
import { resolvePinnedSmtpConfig } from '../utils/smtpSafe.js';
import { sendPlatformEmail } from '../utils/emailProvider.js';
import { buildClientRemovedByAccountantTemplate } from '../utils/emailTemplates.js';
import { logger } from '../utils/logger.js';
import { WL_API_BASE } from '../utils/whiteList.js';
import {
  sanitizeClientSettingsForAccountant,
  cleanNip10,
  sanitizeClientId,
  validateMonthStr,
  createClientInvite,
  getInvitePreview,
  listInvitesForAccountant,
  listPendingInvitesForClient,
  acceptClientInvite,
  declineClientInvite,
  revokeInviteByAccountant,
  revokeClientLink,
  requestTerminationByClient,
  cancelTerminationRequestByClient,
  acceptTerminationByAccountant,
  evaluateCeidgAutoHandoff,
  listIncomingRequestsForAccountant,
  listRecentDisconnectsForAccountant,
  listIncomingRequestsForClient,
  acceptIncomingRequestByAccountant,
  declineIncomingRequestByAccountant,
  getActiveLinkForClient,
  listActiveClientsForAccountant,
  isAccountantLinkedToClient,
  readMonthlyClosing,
  patchMonthlyClosing,
  listManagedClients,
  createManagedClient,
  readManagedWorkspace,
  patchManagedWorkspace,
  deleteManagedClient
} from '../utils/accountantStore.js';

const EXPENSE_ACCOUNTANT_ALLOWLIST = new Set([
  'category',
  'vehicleDeduction',
  'carUsageMode',
  'carExpenseType',
  'vatDeductibility',
  'reverseCharge',
  'sellerCountry',
  'description',
  'accountantApproved'
]);

const ALLOWED_UPO_EXTS = new Set(['.pdf', '.xml']);

function buildClientSummaryFields(settings = {}) {
  return {
    firstName: settings.firstName || '',
    lastName: settings.lastName || '',
    regon: settings.regon || '',
    street: settings.street || '',
    postalCode: settings.postalCode || '',
    city: settings.city || '',
    website: settings.website || '',
    eDeliveryAddress: settings.eDeliveryAddress || '',
    taxScheme: settings.taxScheme || 'ryczalt',
    ryczaltRate: settings.ryczaltRate || 0.085,
    vatStatus: settings.vatStatus || 'active',
    vatPeriod: settings.vatPeriod || 'monthly',
    openingDate: settings.openingDate || '',
    mainPkd: settings.mainPkd || settings.pkd || '',
    pkdCount: Array.isArray(settings.pkdCodes) ? settings.pkdCodes.length : 0,
    sicknessOptIn: Boolean(settings.sicknessOptIn),
    ceidgStatus: settings.ceidgStatus || '',
    suspensionPeriods: Array.isArray(settings.suspensionPeriods) ? settings.suspensionPeriods : [],
    socialExempt: Boolean(settings.socialExempt),
    uopIncome: settings.uopIncome || '',
    carUsageDefault: settings.carUsageDefault || 'mixed',
    ikeEnabled: Boolean(settings.ikeEnabled),
    ikzeEnabled: Boolean(settings.ikzeEnabled),
    kasowyPit: Boolean(settings.kasowyPit),
    malyZusPlus: Boolean(settings.malyZusPlus),
    wakacjeSkladkoweMonth: settings.wakacjeSkladkoweMonth || '',
    // Raster data-URL logos only, capped so a long roster stays light
    companyLogo: /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(settings.companyLogo || '') && settings.companyLogo.length <= 400000 ? settings.companyLogo : ''
  };
}

const CLIENT_OWNED_PROFILE_FIELDS = new Set([
  'companyName', 'firstName', 'lastName', 'companyEmail', 'phoneNumber', 'website',
  'eDeliveryAddress', 'street', 'postalCode', 'city', 'vatStatus'
]);

export function mergeRegistryIntoClientProfile(latest, patch) {
  const base = latest && typeof latest === 'object' ? latest : {};
  const merged = { ...base };
  for (const [key, value] of Object.entries(patch || {})) {
    if (!CLIENT_OWNED_PROFILE_FIELDS.has(key) || !String(base[key] ?? '').trim()) merged[key] = value;
  }
  return merged;
}

async function fetchRegistrySnapshotByNip(nip, lookupPkdByNip, accNip = '') {
  const cleanNip = cleanNip10(nip);
  if (!cleanNip) {
    const err = new Error('Valid 10-digit NIP is required to sync with GUS / CEIDG.');
    err.status = 400;
    throw err;
  }

  const patch = {};
  if (typeof lookupPkdByNip === 'function') {
    try {
      const ceidg = await Promise.race([
        lookupPkdByNip(cleanNip, {}),
        new Promise((_, reject) => setTimeout(() => reject(new Error('CEIDG timeout')), 7000))
      ]);
      if (ceidg) {
        if (ceidg.companyName) patch.companyName = ceidg.companyName;
        if (ceidg.firstName) patch.firstName = ceidg.firstName;
        if (ceidg.lastName) patch.lastName = ceidg.lastName;
        if (ceidg.regon) patch.regon = ceidg.regon;
        if (ceidg.email) patch.companyEmail = ceidg.email;
        if (ceidg.phone) patch.phoneNumber = ceidg.phone;
        if (ceidg.website) patch.website = ceidg.website;
        if (ceidg.eDeliveryAddress) patch.eDeliveryAddress = ceidg.eDeliveryAddress;
        if (ceidg.street) patch.street = ceidg.street;
        if (ceidg.postalCode) patch.postalCode = ceidg.postalCode;
        if (ceidg.city) patch.city = ceidg.city;
        if (ceidg.openingDate) patch.openingDate = ceidg.openingDate;
        if (ceidg.mainPkd) patch.mainPkd = ceidg.mainPkd;
        if (Array.isArray(ceidg.pkdCodes) && ceidg.pkdCodes.length > 0) patch.pkdCodes = ceidg.pkdCodes;
        if (ceidg.ceidgStatus) patch.ceidgStatus = ceidg.ceidgStatus;
        if (Array.isArray(ceidg.suspensionPeriods)) patch.suspensionPeriods = ceidg.suspensionPeriods;
        if (accNip && cleanNip10(ceidg.accountantNip) === accNip) {
          patch.ceidgProxyVerified = true;
        }
      }
    } catch {}
  }

  // Fallback / enrichment from Ministry of Finance Biała Lista (GUS/MF VAT registry)
  try {
    const today = new Date().toISOString().slice(0, 10);
    const wlRes = await fetch(`${WL_API_BASE}/search/nip/${cleanNip}?date=${today}`, { signal: AbortSignal.timeout(8000) });
    if (wlRes.ok) {
      const wlData = await wlRes.json();
      const subject = wlData?.result?.subject;
      if (subject) {
        if (!patch.companyName && subject.name) patch.companyName = subject.name;
        if (!patch.regon && subject.regon) patch.regon = subject.regon;
        if (!patch.openingDate && subject.registrationLegalDate) patch.openingDate = subject.registrationLegalDate;
        if (subject.statusVat === 'Czynny') patch.vatStatus = 'active';
        else if (subject.statusVat) patch.vatStatus = 'exempt';
        const fullAddr = subject.workingAddress || subject.residenceAddress || '';
        if (fullAddr && (!patch.street || !patch.city)) {
          const m = String(fullAddr).match(/^(.+?),\s*(\d{2}-\d{3})\s+(.+)$/);
          if (m) {
            if (!patch.street) patch.street = m[1].trim();
            if (!patch.postalCode) patch.postalCode = m[2].trim();
            if (!patch.city) patch.city = m[3].trim();
          }
        }
      }
    }
  } catch {}

  patch.lastRegistrySyncAt = new Date().toISOString();
  return patch;
}

function readSafeUserSettings(baseDir, username) {
  const cleanUser = sanitizeUsername(username);
  const p = resolveSafePath(baseDir, `settings_${cleanUser}.json`);
  if (!fs.existsSync(p)) return {};
  return readEncryptedJsonFile(p, {}) || {};
}

function normalizeParsedSaleForAccountant(doc) {
  const net = Number(doc.summaryPln?.net ?? doc.summary?.net ?? doc.netAmount ?? doc.net_pln ?? doc.net_val ?? 0);
  const vat = Number(doc.summaryPln?.vat ?? doc.summary?.vat ?? doc.vatAmount ?? doc.vat_pln ?? doc.vat_val ?? 0);
  const gross = Number(doc.summaryPln?.gross ?? doc.summary?.gross ?? doc.grossAmount ?? doc.gross_pln ?? doc.gross_val ?? (net + vat));
  const buyerObj = (doc.buyer && typeof doc.buyer === 'object')
    ? doc.buyer
    : { name: String(doc.buyer_name || doc.buyerName || doc.counterparty || doc.buyer || '').trim(), nip: String(doc.buyer_nip || doc.buyerNip || '').trim() };
  return {
    ...doc,
    invoiceNumber: doc.invoiceNumber || doc.invoice_num || '',
    issueDate: doc.issueDate || doc.date_issued || doc.date || '',
    saleDate: doc.saleDate || doc.date_sale || doc.issueDate || doc.date_issued || doc.date || '',
    buyer: buyerObj,
    summaryPln: doc.summaryPln || { net, vat, gross },
    summary: doc.summary || { net, vat, gross },
    netAmount: net,
    vatAmount: vat,
    grossAmount: gross
  };
}

function normalizeParsedExpenseForAccountant(doc) {
  const net = Number(doc.netAmount ?? doc.net_pln ?? doc.net_val ?? 0);
  const vat = Number(doc.vatAmount ?? doc.vat_pln ?? doc.vat_val ?? 0);
  const gross = Number(doc.grossAmount ?? doc.gross_pln ?? doc.gross_val ?? (net + vat));
  const cat = doc.expense_category || doc.category || 'Other';
  return {
    ...doc,
    invoiceNumber: doc.invoiceNumber || doc.invoice_num || '',
    seller: doc.seller || doc.sellerName || doc.seller_name || doc.counterparty || doc.vendor || '',
    sellerNip: doc.sellerNip || doc.seller_nip || '',
    issueDate: doc.issueDate || doc.date_issued || doc.date || '',
    netAmount: net,
    vatAmount: vat,
    grossAmount: gross,
    category: cat,
    expense_category: doc.expense_category || cat
  };
}

function readSafeUserExpenses(baseDir, username) {
  const cleanUser = sanitizeUsername(username);
  const p = resolveSafePath(baseDir, `parsed_data_${cleanUser}.json`);
  if (!fs.existsSync(p)) return { invoices: [], expenses: [] };
  const parsed = readEncryptedJsonFile(p, []) || [];
  // Real server.js schema: flat Array where category === 'Buyer Invoice' are sales and all others are costs
  if (Array.isArray(parsed)) {
    const invoices = [];
    const expenses = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      if (item.category === 'Buyer Invoice' || item.direction === 'sale') {
        invoices.push(normalizeParsedSaleForAccountant(item));
      } else {
        expenses.push(normalizeParsedExpenseForAccountant(item));
      }
    }
    return { invoices, expenses };
  }
  // Legacy object fallback
  return {
    invoices: Array.isArray(parsed.invoices) ? parsed.invoices.map(normalizeParsedSaleForAccountant) : [],
    expenses: Array.isArray(parsed.expenses) ? parsed.expenses.map(normalizeParsedExpenseForAccountant) : []
  };
}

function mergeClientSalesInvoices(createdInv = [], parsedInv = []) {
  const seen = new Set();
  const merged = [];
  for (const inv of [...createdInv, ...parsedInv]) {
    if (!inv || typeof inv !== 'object') continue;
    const key = String(inv.ksefReferenceNumber || inv.ksef_ref || inv.invoiceNumber || inv.invoice_num || inv.id || '').trim().toUpperCase();
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    merged.push(inv);
  }
  return merged;
}

function readSafeCreatedInvoices(baseDir, username) {
  const cleanUser = sanitizeUsername(username);
  const p = resolveSafePath(baseDir, `created_invoices_${cleanUser}.json`);
  if (!fs.existsSync(p)) return [];
  const data = readEncryptedJsonFile(p, []);
  return Array.isArray(data) ? data : [];
}

function readSafePaymentStatus(baseDir, username) {
  const cleanUser = sanitizeUsername(username);
  const p = resolveSafePath(baseDir, `payment_status_${cleanUser}.json`);
  if (!fs.existsSync(p)) return {};
  const data = readEncryptedJsonFile(p, {});
  return (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
}

function listClientUpoFiles(invoicesBaseDir, username) {
  try {
    const cleanUser = sanitizeUsername(username);
    const upoDir = resolveSafePath(invoicesBaseDir, 'users', cleanUser, 'filings_upo');
    if (!fs.existsSync(upoDir)) return [];
    return fs.readdirSync(upoDir)
      .filter(f => !f.startsWith('.') && ALLOWED_UPO_EXTS.has(path.extname(f).toLowerCase()))
      .map(f => {
        const st = fs.statSync(resolveSafePath(upoDir, f));
        return { filename: f, size: st.size, uploadedAt: st.mtime.toISOString() };
      })
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  } catch {
    return [];
  }
}

function extractMonthKey(doc) {
  const raw = String(doc?.saleDate || doc?.issueDate || doc?.date || doc?.date_issued || '').trim();
  if (/^\d{4}-\d{2}/.test(raw)) return raw.slice(0, 7);
  return '';
}

function getExpenseIdentityKey(exp) {
  if (!exp || typeof exp !== 'object') return '';
  return getCanonicalPaymentKey({ ...exp, direction: 'purchase' }) || exp.filename || String(exp.id || exp._id || '');
}

export function registerAccountantRoutes(app, {
  baseDir,
  invoicesBaseDir,
  loadUsers,
  lookupPkdByNip,
  authLimiter
}) {
  const requireJdg = requireRole('jdg');
  const requireAccountant = requireRole('accountant');

  // Tell the client straight away that the office removed them. Never blocks the removal itself.
  const notifyClientRemoved = async ({ toEmail, clientName, linked, lang, accountantUsername }) => {
    if (!toEmail || !String(toEmail).includes('@')) return false;
    try {
      const accSettings = readSafeUserSettings(baseDir, accountantUsername);
      const accUser = loadUsers()[accountantUsername] || {};
      const firmName = accSettings.companyName || accountantUsername;
      const replyTo = accSettings.companyEmail || accUser.email || undefined;
      const tpl = buildClientRemovedByAccountantTemplate({ clientName, firmName, linked, lang });
      // Prefer the office's own SMTP (comes from the office, really delivered); platform mailer otherwise
      if (accSettings.smtpHost && accSettings.smtpUser && accSettings.smtpPass && accSettings.smtpPass !== '••••••••') {
        try {
          const pinned = await resolvePinnedSmtpConfig({
            userSmtp: {
              host: accSettings.smtpHost,
              port: Number(accSettings.smtpPort) || 587,
              secure: Boolean(accSettings.smtpSecure),
              user: accSettings.smtpUser,
              pass: accSettings.smtpPass,
              from: accSettings.smtpFrom || accSettings.smtpUser
            },
            allowEnvFallback: false
          });
          await nodemailer.createTransport(pinned.transportOptions).sendMail({ from: pinned.from, to: toEmail, subject: tpl.subject, html: tpl.html, text: tpl.text });
          return true;
        } catch (smtpErr) {
          logger.warn('Office SMTP failed for client removal email, trying platform mailer', { error: smtpErr.message });
        }
      }
      // Off-app (managed) clients have an address the office typed itself: never send those through
      // the platform mailer, or any free office account could mail anyone from our domain.
      if (!linked) return false;
      const result = await sendPlatformEmail({ to: toEmail, ...tpl, ...(replyTo ? { replyTo } : {}) });
      return Boolean(result?.delivered);
    } catch (err) {
      logger.warn('Client removal email failed', { error: err.message });
      return false;
    }
  };

  const requireLinkedClient = (req, res, next) => {
    try {
      const clientUsername = sanitizeUsername(req.params.clientUsername);
      if (!isAccountantLinkedToClient(baseDir, req.authUser, clientUsername)) {
        return res.status(403).json({ error: 'Forbidden: client is not actively linked to your practice.' });
      }
      req.linkedClientUsername = clientUsername;
      next();
    } catch (err) {
      return res.status(err?.status || 400).json({ error: err.message || 'Invalid client username.' });
    }
  };

  // =========================================================================
  // 1. PUBLIC INVITE PREVIEW (rate-limited, exposes only firm name & expiry)
  // =========================================================================
  app.get('/api/invites/preview/:token', authLimiter, (req, res) => {
    try {
      const preview = getInvitePreview(baseDir, req.params.token);
      if (!preview.valid) {
        return res.status(404).json({ valid: false, expired: Boolean(preview.expired) });
      }
      res.json(preview);
    } catch {
      res.status(500).json({ error: 'Failed to check invitation.' });
    }
  });

  // =========================================================================
  // 2. JDG CLIENT SIDE — Accountant Link, Invites & Monthly Closing
  // =========================================================================
  app.get('/api/client/accountant', requireJdg, (req, res) => {
    try {
      const username = req.authUser;
      const users = loadUsers();
      const userRec = users[username] || {};
      const settings = readSafeUserSettings(baseDir, username);
      let linked = getActiveLinkForClient(baseDir, username);

      // If not currently linked to any accountant, check whether CEIDG proxy matches a registered accountant for automatic handoff
      if (!linked && (settings.accountantNip || settings.accountantEmail || settings.accountantName)) {
        try {
          evaluateCeidgAutoHandoff(baseDir, users, { clientUsername: username, clientSettings: settings });
        } catch {}
      }

      const pendingInvites = listPendingInvitesForClient(baseDir, {
        username,
        email: userRec.email || settings.companyEmail || '',
        nip: settings.nip || ''
      });
      const outgoingCeidgRequests = listIncomingRequestsForClient(baseDir, username);
      res.json({ linked, pendingInvites, outgoingCeidgRequests });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to load accountant link.' });
    }
  });

  app.post('/api/client/accountant/accept', requireJdg, (req, res) => {
    try {
      const token = String(req.body?.token || '').trim();
      const username = req.authUser;
      const clientSettings = readSafeUserSettings(baseDir, username);
      const link = acceptClientInvite(baseDir, {
        token,
        clientUsername: username,
        clientSettings
      });

      // Mirror accountant metadata into JDG settings if currently empty (never overwrites CEIDG proxy)
      try {
        const sPath = resolveSafePath(baseDir, `settings_${username}.json`);
        if (fs.existsSync(sPath)) {
          patchEncryptedJsonFile(sPath, {}, (latest) => {
            const next = { ...latest };
            if (!next.accountantName && link.accountantFirmName) next.accountantName = link.accountantFirmName;
            if (!next.accountantContact && link.accountantFirmName) next.accountantContact = link.accountantFirmName;
            if (!next.accountantEmail && link.accountantEmail) next.accountantEmail = link.accountantEmail;
            if (!next.accountantNip && link.accountantNip) next.accountantNip = link.accountantNip;
            return next;
          });
        }
      } catch {}

      res.json({ success: true, linked: link });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to accept invitation.' });
    }
  });

  app.post('/api/client/accountant/decline', requireJdg, (req, res) => {
    try {
      const token = String(req.body?.token || '').trim();
      declineClientInvite(baseDir, { token, clientUsername: req.authUser });
      res.json({ success: true });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to decline invitation.' });
    }
  });

  app.post('/api/client/accountant/request-termination', requireJdg, (req, res) => {
    try {
      const message = String(req.body?.message || '').trim();
      const linked = requestTerminationByClient(baseDir, {
        clientUsername: req.authUser,
        message
      });
      res.json({
        success: true,
        linked,
        message: 'Termination notice sent to your current accountant. Once they accept, your link will close and CEIDG can automatically hand over to your new accountant.'
      });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to send termination notice.' });
    }
  });

  app.post('/api/client/accountant/cancel-termination', requireJdg, (req, res) => {
    try {
      const linked = cancelTerminationRequestByClient(baseDir, {
        clientUsername: req.authUser
      });
      res.json({ success: true, linked });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to cancel termination request.' });
    }
  });

  app.post('/api/client/accountant/revoke', requireJdg, (req, res) => {
    // Controlled handover: JDG cannot silently drop Accountant A without sending a termination notice for Accountant A to accept
    return res.status(409).json({
      code: 'TERMINATION_APPROVAL_REQUIRED',
      error: 'Please send a termination notice to your current accountant first. The link closes once your accountant acknowledges and accepts termination.'
    });
  });

  app.get('/api/client/closing', requireJdg, (req, res) => {
    try {
      const closing = readMonthlyClosing(baseDir, req.authUser);
      res.json({ closing });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to load monthly closing status.' });
    }
  });

  app.post('/api/client/closing/:monthStr/submit', requireJdg, (req, res) => {
    try {
      const monthStr = validateMonthStr(req.params.monthStr);
      const note = String(req.body?.note || '').trim().slice(0, 500);
      const nowIso = new Date().toISOString();
      const updated = patchMonthlyClosing(baseDir, req.authUser, (latest) => {
        const cur = latest[monthStr] || {};
        return {
          ...latest,
          [monthStr]: {
            ...cur,
            status: 'ready_for_review',
            submittedByClientAt: nowIso,
            clientNote: note || cur.clientNote || ''
          }
        };
      });
      res.json({ success: true, month: updated[monthStr], closing: updated });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to submit month.' });
    }
  });

  // =========================================================================
  // 3. ACCOUNTANT PORTAL — Client Roster & Invitations
  // =========================================================================
  app.get('/api/accountant/clients', requireAccountant, (req, res) => {
    try {
      const accountant = req.authUser;
      const monthFilter = req.query.month && /^\d{4}-\d{2}$/.test(String(req.query.month))
        ? String(req.query.month)
        : '';

      const activeLinks = listActiveClientsForAccountant(baseDir, accountant);
      const linked = activeLinks.map((link) => {
        const settings = sanitizeClientSettingsForAccountant(readSafeUserSettings(baseDir, link.clientUsername));
        const { invoices: parsedInv, expenses } = readSafeUserExpenses(baseDir, link.clientUsername);
        const createdInv = readSafeCreatedInvoices(baseDir, link.clientUsername);
        const allSales = mergeClientSalesInvoices(createdInv, parsedInv);
        const closing = readMonthlyClosing(baseDir, link.clientUsername);
        const monthClosing = monthFilter ? (closing[monthFilter] || null) : null;
        const monthSales = monthFilter ? allSales.filter(i => extractMonthKey(i) === monthFilter) : allSales;
        const monthExpenses = monthFilter ? expenses.filter(e => extractMonthKey(e) === monthFilter) : expenses;
        const unapprovedCount = monthExpenses.filter(e => !e.accountantApproved).length;
        const flaggedCount = monthClosing?.docNotes
          ? Object.values(monthClosing.docNotes).filter(n => n?.flag === 'needs_info').length
          : 0;

        return {
          type: 'linked',
          clientUsername: link.clientUsername,
          companyName: settings.companyName || link.clientUsername,
          language: settings.language === 'pl' ? 'pl' : 'en', // emails to app clients follow their UI language
          nip: cleanNip10(settings.nip),
          companyEmail: settings.companyEmail || '',
          phoneNumber: settings.phoneNumber || '',
          ...buildClientSummaryFields(settings),
          linkedAt: link.linkedAt,
          linkedVia: link.linkedVia || 'invite',
          terminationRequested: Boolean(link.terminationRequested),
          terminationRequestedAt: link.terminationRequestedAt || null,
          terminationMessage: link.terminationMessage || '',
          ceidgVerified: Boolean(
            link.ceidgVerified ||
            (link.accountantNip && cleanNip10(settings.accountantNip) === link.accountantNip)
          ),
          ksefConnected: Boolean(settings.ksefConnected || settings.ksefSessionActive),
          closingStatus: monthClosing?.status || 'open',
          publishedAmounts: monthClosing?.publishedAmounts || null,
          salesCount: monthSales.length,
          expensesCount: monthExpenses.length,
          unapprovedCount,
          flaggedCount
        };
      });

      const managedSummaries = listManagedClients(baseDir, accountant);
      const managed = managedSummaries.map((item) => {
        let ws = null;
        try { ws = readManagedWorkspace(baseDir, accountant, item.clientId); } catch {}
        const settings = ws?.settings || item;
        const sales = Array.isArray(ws?.invoices) ? ws.invoices : [];
        const expenses = Array.isArray(ws?.expenses) ? ws.expenses : [];
        const closing = ws?.closing || {};
        const monthClosing = monthFilter ? (closing[monthFilter] || null) : null;
        const monthSales = monthFilter ? sales.filter(i => extractMonthKey(i) === monthFilter) : sales;
        const monthExpenses = monthFilter ? expenses.filter(e => extractMonthKey(e) === monthFilter) : expenses;
        const unapprovedCount = monthExpenses.filter(e => !e.accountantApproved).length;

        return {
          type: 'managed',
          clientId: item.clientId,
          companyName: settings.companyName || item.companyName,
          nip: cleanNip10(settings.nip || item.nip),
          companyEmail: settings.companyEmail || '',
          phoneNumber: settings.phoneNumber || '',
          ...buildClientSummaryFields(settings),
          createdAt: item.createdAt,
          ksefProxyAuthorized: Boolean(settings.ksefProxyAuthorized),
          ceidgProxyVerified: Boolean(settings.ceidgProxyVerified),
          upl1Signed: Boolean(settings.upl1Signed),
          closingStatus: monthClosing?.status || 'open',
          publishedAmounts: monthClosing?.publishedAmounts || null,
          salesCount: monthSales.length,
          expensesCount: monthExpenses.length,
          unapprovedCount,
          flaggedCount: 0
        };
      });

      const invites = listInvitesForAccountant(baseDir, accountant);
      const incomingRequests = listIncomingRequestsForAccountant(baseDir, accountant);
      const recentDisconnects = listRecentDisconnectsForAccountant(baseDir, accountant);
      res.json({ linked, managed, invites, incomingRequests, recentDisconnects });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to load client roster.' });
    }
  });

  app.get('/api/accountant/invites', requireAccountant, (req, res) => {
    try {
      res.json({ invites: listInvitesForAccountant(baseDir, req.authUser) });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to list invitations.' });
    }
  });

  app.post('/api/accountant/invites', requireAccountant, (req, res) => {
    try {
      const accountant = req.authUser;
      const users = loadUsers();
      const accUser = users[accountant] || {};
      const accSettings = readSafeUserSettings(baseDir, accountant);

      // Anti-enumeration: never check or disclose whether target NIP/email exists in users.json
      const invite = createClientInvite(baseDir, {
        accountantUsername: accountant,
        accountantFirmName: accSettings.companyName || accUser.practiceName || accountant,
        accountantNip: accSettings.nip || '',
        accountantEmail: accSettings.companyEmail || accUser.email || '',
        targetNip: req.body?.targetNip || '',
        targetEmail: req.body?.targetEmail || '',
        targetUsername: req.body?.targetUsername || '',
        clientLabel: req.body?.clientLabel || ''
      });

      res.status(201).json({
        success: true,
        invite,
        invitePath: `/?invite=${invite.token}#register`,
        message: 'Invitation created. Share the link with your client or wait for them to accept in-app.'
      });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to create invitation.' });
    }
  });

  app.delete('/api/accountant/invites/:token', requireAccountant, (req, res) => {
    try {
      revokeInviteByAccountant(baseDir, { token: req.params.token, accountantUsername: req.authUser });
      res.json({ success: true });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to revoke invitation.' });
    }
  });

  // =========================================================================
  // 4. LINKED JDG CLIENT WORKSPACE (strictly verified active link + scoped writes)
  // =========================================================================
  app.post('/api/accountant/clients/:clientUsername/accept-termination', requireAccountant, requireLinkedClient, (req, res) => {
    try {
      const client = req.linkedClientUsername;
      const termination = acceptTerminationByAccountant(baseDir, {
        clientUsername: client,
        accountantUsername: req.authUser,
        note: req.body?.note || ''
      });

      // Immediately evaluate CEIDG auto-handoff in case CEIDG already lists the new accountant
      let autoHandoffRequest = null;
      try {
        const users = loadUsers();
        const clientSettings = readSafeUserSettings(baseDir, client);
        autoHandoffRequest = evaluateCeidgAutoHandoff(baseDir, users, {
          clientUsername: client,
          clientSettings
        });
      } catch {}

      res.json({ success: true, termination, autoHandoffRequest });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to accept termination.' });
    }
  });

  app.get('/api/accountant/incoming-requests', requireAccountant, (req, res) => {
    try {
      res.json({ requests: listIncomingRequestsForAccountant(baseDir, req.authUser) });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to load incoming CEIDG requests.' });
    }
  });

  app.post('/api/accountant/incoming-requests/:requestId/accept', requireAccountant, (req, res) => {
    try {
      const linked = acceptIncomingRequestByAccountant(baseDir, {
        requestId: req.params.requestId,
        accountantUsername: req.authUser
      });
      res.json({ success: true, linked });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to accept client request.' });
    }
  });

  app.post('/api/accountant/incoming-requests/:requestId/decline', requireAccountant, (req, res) => {
    try {
      declineIncomingRequestByAccountant(baseDir, {
        requestId: req.params.requestId,
        accountantUsername: req.authUser,
        reason: req.body?.reason || ''
      });
      res.json({ success: true });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to decline client request.' });
    }
  });

  app.delete('/api/accountant/clients/:clientUsername', requireAccountant, requireLinkedClient, async (req, res) => {
    try {
      const client = req.linkedClientUsername;
      const clientSettings = readSafeUserSettings(baseDir, client);
      const clientUser = loadUsers()[client] || {};
      revokeClientLink(baseDir, {
        clientUsername: client,
        actorUsername: req.authUser,
        actorRole: 'accountant'
      });
      const clientNotified = await notifyClientRemoved({
        toEmail: clientUser.email || clientSettings.companyEmail,
        clientName: clientSettings.companyName || client,
        linked: true,
        lang: clientSettings.language === 'pl' ? 'pl' : 'en', // app client: their own UI language
        accountantUsername: req.authUser
      });
      res.json({ success: true, clientNotified });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to unlink client.' });
    }
  });

  app.get('/api/accountant/clients/:clientUsername/workspace', requireAccountant, requireLinkedClient, (req, res) => {
    try {
      const client = req.linkedClientUsername;
      const settings = sanitizeClientSettingsForAccountant(readSafeUserSettings(baseDir, client));
      const { invoices: parsedInv, expenses } = readSafeUserExpenses(baseDir, client);
      const createdInv = readSafeCreatedInvoices(baseDir, client);
      const paymentStatus = readSafePaymentStatus(baseDir, client);
      const closing = readMonthlyClosing(baseDir, client);
      const link = getActiveLinkForClient(baseDir, client);
      const upoFiles = listClientUpoFiles(invoicesBaseDir, client);

      res.json({
        type: 'linked',
        clientUsername: client,
        link,
        settings,
        invoices: mergeClientSalesInvoices(createdInv, parsedInv),
        expenses,
        paymentStatus,
        closing,
        upoFiles
      });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to load client workspace.' });
    }
  });

  app.post('/api/accountant/clients/:clientUsername/sync-registry', requireAccountant, requireLinkedClient, async (req, res) => {
    try {
      const client = req.linkedClientUsername;
      const settingsPath = resolveSafePath(baseDir, `settings_${sanitizeUsername(client)}.json`);
      const currentSettings = readSafeUserSettings(baseDir, client);
      const accSettings = readSafeUserSettings(baseDir, req.authUser);
      const patch = await fetchRegistrySnapshotByNip(currentSettings.nip, lookupPkdByNip, cleanNip10(accSettings.nip));
      // The client owns their profile: registry facts are refreshed, but name/contact/address
      // fields they entered themselves are only filled in when empty — never overwritten.
      const updated = patchEncryptedJsonFile(settingsPath, {}, (latest) => mergeRegistryIntoClientProfile(latest, patch));
      res.json({ success: true, settings: sanitizeClientSettingsForAccountant(updated), syncedFields: Object.keys(patch) });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to sync client with GUS / CEIDG.' });
    }
  });

  // Strict scoped write: accountant may ONLY edit expense classification/approval/notes — never sales invoices or credentials
  app.patch('/api/accountant/clients/:clientUsername/expenses/:expenseKey', requireAccountant, requireLinkedClient, (req, res) => {
    try {
      const client = req.linkedClientUsername;
      const targetKey = String(req.params.expenseKey || '').trim();
      if (!targetKey) return res.status(400).json({ error: 'Expense key is required.' });

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const allowedPatch = {};
      for (const [k, v] of Object.entries(body)) {
        if (EXPENSE_ACCOUNTANT_ALLOWLIST.has(k)) {
          allowedPatch[k] = v;
        }
      }
      if (allowedPatch.category !== undefined) {
        allowedPatch.expense_category = allowedPatch.category;
      }

      const matchesExpenseTarget = (exp) => {
        if (!exp || typeof exp !== 'object') return false;
        if (exp.category === 'Buyer Invoice' || exp.direction === 'sale') return false;
        const key = getExpenseIdentityKey(exp);
        return (
          key === targetKey ||
          String(exp.id || '') === targetKey ||
          String(exp._id || '') === targetKey ||
          String(exp.filename || '') === targetKey ||
          String(exp.invoice_num || exp.invoiceNumber || '') === targetKey
        );
      };

      let updatedExpense = null;
      const parsedPath = resolveSafePath(baseDir, `parsed_data_${client}.json`);
      if (Object.keys(allowedPatch).length > 0 && fs.existsSync(parsedPath)) {
        patchEncryptedJsonFile(parsedPath, [], (latest) => {
          const isFlatArray = Array.isArray(latest);
          const list = isFlatArray
            ? [...latest]
            : (Array.isArray(latest?.expenses) ? [...latest.expenses] : []);
          let found = false;
          const nextList = list.map((exp) => {
            if (!found && matchesExpenseTarget(exp)) {
              found = true;
              updatedExpense = {
                ...exp,
                ...allowedPatch,
                accountantReviewedBy: req.authUser,
                accountantReviewedAt: new Date().toISOString()
              };
              return updatedExpense;
            }
            return exp;
          });
          if (!found) {
            const err = new Error('Expense not found.');
            err.status = 404;
            throw err;
          }
          // Preserve original file shape (flat array in production server.js, or legacy object)
          return isFlatArray ? nextList : { ...latest, expenses: nextList };
        });
      }

      // Optional per-document note/flag in monthly_closing_<client>.json
      let updatedClosing = null;
      if (body.docNote && typeof body.docNote === 'object') {
        const monthStr = validateMonthStr(body.monthStr || extractMonthKey(updatedExpense) || new Date().toISOString().slice(0, 7));
        const flag = ['needs_info', 'approved', 'rejected', 'none'].includes(body.docNote.flag) ? body.docNote.flag : 'none';
        const note = String(body.docNote.note || '').trim().slice(0, 500);
        updatedClosing = patchMonthlyClosing(baseDir, client, (latest) => {
          const cur = latest[monthStr] || { status: 'open' };
          const docNotes = { ...(cur.docNotes || {}) };
          if (flag === 'none' && !note) {
            delete docNotes[targetKey];
          } else {
            docNotes[targetKey] = {
              flag,
              note,
              updatedBy: req.authUser,
              updatedAt: new Date().toISOString()
            };
          }
          return { ...latest, [monthStr]: { ...cur, docNotes } };
        });
      }

      res.json({
        success: true,
        expense: updatedExpense ? normalizeParsedExpenseForAccountant(updatedExpense) : null,
        closing: updatedClosing
      });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to update client expense.' });
    }
  });

  app.post('/api/accountant/clients/:clientUsername/closing/:monthStr/publish', requireAccountant, requireLinkedClient, (req, res) => {
    try {
      const client = req.linkedClientUsername;
      const monthStr = validateMonthStr(req.params.monthStr);
      const pit = Number(req.body?.pit);
      const vat = Number(req.body?.vat);
      const zus = Number(req.body?.zus);
      if (!Number.isFinite(pit) || !Number.isFinite(vat) || !Number.isFinite(zus) || pit < 0 || vat < 0 || zus < 0) {
        return res.status(400).json({ error: 'Valid non-negative PIT, VAT, and ZUS amounts are required.' });
      }
      const notes = String(req.body?.notes || '').trim().slice(0, 1000);
      const nowIso = new Date().toISOString();

      const closing = patchMonthlyClosing(baseDir, client, (latest) => {
        const cur = latest[monthStr] || {};
        return {
          ...latest,
          [monthStr]: {
            ...cur,
            status: 'published',
            publishedAt: nowIso,
            publishedBy: req.authUser,
            publishedAmounts: {
              pit: Math.round(pit * 100) / 100,
              vat: Math.round(vat * 100) / 100,
              zus: Math.round(zus * 100) / 100,
              notes
            }
          }
        };
      });

      res.json({ success: true, month: closing[monthStr], closing });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to publish monthly closing.' });
    }
  });

  app.post('/api/accountant/clients/:clientUsername/closing/:monthStr/flag', requireAccountant, requireLinkedClient, (req, res) => {
    try {
      const client = req.linkedClientUsername;
      const monthStr = validateMonthStr(req.params.monthStr);
      const flagNote = String(req.body?.note || '').trim().slice(0, 800);
      const closing = patchMonthlyClosing(baseDir, client, (latest) => {
        const cur = latest[monthStr] || {};
        return {
          ...latest,
          [monthStr]: {
            ...cur,
            status: 'needs_action',
            accountantFlagNote: flagNote,
            flaggedBy: req.authUser,
            flaggedAt: new Date().toISOString()
          }
        };
      });
      res.json({ success: true, month: closing[monthStr], closing });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to flag month.' });
    }
  });

  app.post('/api/accountant/clients/:clientUsername/upo', requireAccountant, requireLinkedClient, (req, res) => {
    try {
      const client = req.linkedClientUsername;
      const rawName = path.basename(String(req.body?.filename || '').trim());
      const ext = path.extname(rawName).toLowerCase();
      if (!rawName || !ALLOWED_UPO_EXTS.has(ext)) {
        return res.status(400).json({ error: 'Only .pdf or .xml UPO files are allowed.' });
      }
      const b64 = String(req.body?.contentBase64 || '').replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(b64, 'base64');
      if (!buf.length || buf.length > 10 * 1024 * 1024) {
        return res.status(400).json({ error: 'UPO file must be between 1 byte and 10 MB.' });
      }
      const upoDir = resolveSafePath(invoicesBaseDir, 'users', client, 'filings_upo');
      if (!fs.existsSync(upoDir)) fs.mkdirSync(upoDir, { recursive: true });
      const target = resolveSafePath(upoDir, rawName);
      writeEncryptedFile(target, buf);
      res.json({ success: true, filename: rawName, upoFiles: listClientUpoFiles(invoicesBaseDir, client) });
    } catch (err) {
      res.status(err?.status || 500).json({ error: err.message || 'Failed to upload UPO.' });
    }
  });

  app.get('/api/accountant/clients/:clientUsername/files/:type/:filename', requireAccountant, requireLinkedClient, (req, res) => {
    try {
      const client = req.linkedClientUsername;
      const type = String(req.params.type || '').toLowerCase();
      const safeFile = path.basename(String(req.params.filename || ''));
      if (!safeFile) return res.status(400).json({ error: 'Filename is required.' });
      const userRoot = resolveSafePath(invoicesBaseDir, 'users', client);
      const dataInvRoot = resolveSafePath(baseDir, 'data', client, 'invoices');

      const candidateDirs = [];
      if (type === 'filings_upo') {
        candidateDirs.push(resolveSafePath(userRoot, 'filings_upo'));
      } else if (type === 'sales') {
        candidateDirs.push(
          resolveSafePath(userRoot, 'sales', 'buyer_invoices'),
          resolveSafePath(userRoot, 'sales', 'ksef_xmls'),
          resolveSafePath(userRoot, 'sales'),
          resolveSafePath(dataInvRoot, 'sales'),
          dataInvRoot,
          userRoot
        );
      } else if (type === 'expenses') {
        candidateDirs.push(
          resolveSafePath(userRoot, 'expenses'),
          resolveSafePath(userRoot, 'costs', 'accountant_payments'),
          resolveSafePath(userRoot, 'costs'),
          resolveSafePath(dataInvRoot, 'costs'),
          dataInvRoot,
          userRoot
        );
        // Also search category subfolders (e.g. Office, Car, Software, Equipment) safely under userRoot & userRoot/costs
        for (const parentDir of [userRoot, resolveSafePath(userRoot, 'costs')]) {
          if (fs.existsSync(parentDir)) {
            for (const entry of fs.readdirSync(parentDir, { withFileTypes: true })) {
              if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'sales' && entry.name !== 'filings_upo') {
                candidateDirs.push(resolveSafePath(parentDir, entry.name));
              }
            }
          }
        }
      } else {
        return res.status(400).json({ error: 'Invalid document folder.' });
      }

      let target = null;
      for (const dir of candidateDirs) {
        const candidate = resolveSafePath(dir, safeFile);
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          target = candidate;
          break;
        }
      }
      if (!target) return res.status(404).json({ error: 'Document not found.' });
      sendStoredFileAsAttachment(res, target);
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to retrieve document.' });
    }
  });

  // =========================================================================
  // 5. MANAGED (OFF-APP) JDG CLIENTS — Clients who don't use the app
  // =========================================================================
  app.post('/api/accountant/managed-clients', requireAccountant, async (req, res) => {
    try {
      const accountant = req.authUser;
      const payload = { ...(req.body || {}) };
      const cleanNip = cleanNip10(payload.nip);
      const accSettings = readSafeUserSettings(baseDir, accountant);
      const accNip = cleanNip10(accSettings.nip);

      // Enrich automatically from official CEIDG v3 when NIP is provided
      if (cleanNip && typeof lookupPkdByNip === 'function' && process.env.NODE_ENV !== 'test') {
        try {
          const ceidg = await Promise.race([
            lookupPkdByNip(cleanNip, {}),
            new Promise((_, reject) => setTimeout(() => reject(new Error('CEIDG timeout')), 5000))
          ]);
          if (ceidg) {
            if (!payload.companyName && ceidg.companyName) payload.companyName = ceidg.companyName;
            if (!payload.regon && ceidg.regon) payload.regon = ceidg.regon;
            if (!payload.firstName && ceidg.firstName) payload.firstName = ceidg.firstName;
            if (!payload.lastName && ceidg.lastName) payload.lastName = ceidg.lastName;
            if (!payload.companyEmail && ceidg.email) payload.companyEmail = ceidg.email;
            if (!payload.phoneNumber && ceidg.phone) payload.phoneNumber = ceidg.phone;
            if (!payload.street && ceidg.street) payload.street = ceidg.street;
            if (!payload.postalCode && ceidg.postalCode) payload.postalCode = ceidg.postalCode;
            if (!payload.city && ceidg.city) payload.city = ceidg.city;
            if (!payload.openingDate && ceidg.openingDate) payload.openingDate = ceidg.openingDate;
            if (!payload.mainPkd && ceidg.mainPkd) payload.mainPkd = ceidg.mainPkd;
            if (!payload.pkdCodes && Array.isArray(ceidg.pkdCodes)) payload.pkdCodes = ceidg.pkdCodes;
            if (accNip && cleanNip10(ceidg.accountantNip) === accNip) {
              payload.ceidgProxyVerified = true;
            }
          }
        } catch {}
      }

      const created = createManagedClient(baseDir, accountant, payload);
      res.status(201).json({ success: true, ...created });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to add managed client.' });
    }
  });

  app.get('/api/accountant/managed-clients/:clientId/workspace', requireAccountant, (req, res) => {
    try {
      const ws = readManagedWorkspace(baseDir, req.authUser, req.params.clientId);
      res.json(ws);
    } catch (err) {
      res.status(err?.status || 404).json({ error: err.message || 'Managed client not found.' });
    }
  });

  app.patch('/api/accountant/managed-clients/:clientId/settings', requireAccountant, (req, res) => {
    try {
      const clientId = sanitizeClientId(req.params.clientId);
      const patch = req.body && typeof req.body === 'object' ? req.body : {};
      const updated = patchManagedWorkspace(baseDir, req.authUser, clientId, (latest) => ({
        ...latest,
        settings: {
          ...(latest.settings || {}),
          ...sanitizeClientSettingsForAccountant(patch)
        }
      }));
      res.json({ success: true, settings: updated.settings });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to update managed client settings.' });
    }
  });

  app.post('/api/accountant/managed-clients/:clientId/sync-registry', requireAccountant, async (req, res) => {
    try {
      const clientId = sanitizeClientId(req.params.clientId);
      const ws = readManagedWorkspace(baseDir, req.authUser, clientId);
      const accSettings = readSafeUserSettings(baseDir, req.authUser);
      const patch = await fetchRegistrySnapshotByNip(ws?.settings?.nip, lookupPkdByNip, cleanNip10(accSettings.nip));
      const updated = patchManagedWorkspace(baseDir, req.authUser, clientId, (latest) => ({
        ...latest,
        settings: {
          ...(latest?.settings || {}),
          ...patch
        }
      }));
      res.json({ success: true, settings: sanitizeClientSettingsForAccountant(updated.settings), syncedFields: Object.keys(patch) });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to sync managed client with GUS / CEIDG.' });
    }
  });

  app.post('/api/accountant/managed-clients/:clientId/invoices', requireAccountant, (req, res) => {
    try {
      const clientId = sanitizeClientId(req.params.clientId);
      const inv = req.body && typeof req.body === 'object' ? req.body : {};
      const net = Number(inv.netAmount ?? inv.summaryPln?.net ?? inv.summary?.net ?? 0);
      const vat = Number(inv.vatAmount ?? inv.summaryPln?.vat ?? inv.summary?.vat ?? 0);
      const gross = Number(inv.grossAmount ?? inv.summaryPln?.gross ?? inv.summary?.gross ?? (net + vat));
      const newInv = {
        id: `minv_${crypto.randomBytes(6).toString('hex')}`,
        invoiceNumber: String(inv.invoiceNumber || `FV/${new Date().getFullYear()}/${Date.now().toString().slice(-4)}`).trim(),
        issueDate: String(inv.issueDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
        saleDate: String(inv.saleDate || inv.issueDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
        buyer: typeof inv.buyer === 'object' ? inv.buyer : { name: String(inv.buyerName || inv.buyer || '').trim(), nip: cleanNip10(inv.buyerNip) },
        currency: String(inv.currency || 'PLN').toUpperCase().slice(0, 3),
        vatRate: inv.vatRate ?? 23,
        summaryPln: { net, vat, gross },
        summary: { net, vat, gross },
        netAmount: net,
        vatAmount: vat,
        grossAmount: gross,
        source: String(inv.source || 'accountant_manual'),
        createdAt: new Date().toISOString()
      };
      const updated = patchManagedWorkspace(baseDir, req.authUser, clientId, (latest) => ({
        ...latest,
        invoices: [newInv, ...(Array.isArray(latest.invoices) ? latest.invoices : [])]
      }));
      res.status(201).json({ success: true, invoice: newInv, invoices: updated.invoices });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to add client sales invoice.' });
    }
  });

  app.delete('/api/accountant/managed-clients/:clientId/invoices/:invoiceId', requireAccountant, (req, res) => {
    try {
      const clientId = sanitizeClientId(req.params.clientId);
      const targetId = String(req.params.invoiceId || '').trim();
      const updated = patchManagedWorkspace(baseDir, req.authUser, clientId, (latest) => ({
        ...latest,
        invoices: (Array.isArray(latest.invoices) ? latest.invoices : []).filter(i => String(i.id || i.invoiceNumber) !== targetId)
      }));
      res.json({ success: true, invoices: updated.invoices });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to delete sales invoice.' });
    }
  });

  app.post('/api/accountant/managed-clients/:clientId/expenses', requireAccountant, (req, res) => {
    try {
      const clientId = sanitizeClientId(req.params.clientId);
      const exp = req.body && typeof req.body === 'object' ? req.body : {};
      const net = Number(exp.netAmount ?? 0);
      const vat = Number(exp.vatAmount ?? 0);
      const gross = Number(exp.grossAmount ?? (net + vat));
      const newExp = {
        id: `mexp_${crypto.randomBytes(6).toString('hex')}`,
        invoiceNumber: String(exp.invoiceNumber || '').trim(),
        seller: String(exp.seller || exp.vendor || '').trim(),
        sellerNip: cleanNip10(exp.sellerNip),
        sellerCountry: String(exp.sellerCountry || 'PL').toUpperCase().slice(0, 2),
        issueDate: String(exp.issueDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
        netAmount: net,
        vatAmount: vat,
        grossAmount: gross,
        category: String(exp.category || 'other').trim(),
        vehicleDeduction: exp.vehicleDeduction || '',
        reverseCharge: Boolean(exp.reverseCharge),
        description: String(exp.description || '').trim(),
        accountantApproved: true,
        source: String(exp.source || 'accountant_manual'),
        createdAt: new Date().toISOString()
      };
      const updated = patchManagedWorkspace(baseDir, req.authUser, clientId, (latest) => ({
        ...latest,
        expenses: [newExp, ...(Array.isArray(latest.expenses) ? latest.expenses : [])]
      }));
      res.status(201).json({ success: true, expense: newExp, expenses: updated.expenses });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to add client expense.' });
    }
  });

  app.patch('/api/accountant/managed-clients/:clientId/expenses/:expenseId', requireAccountant, (req, res) => {
    try {
      const clientId = sanitizeClientId(req.params.clientId);
      const targetId = String(req.params.expenseId || '').trim();
      const patch = {};
      for (const [k, v] of Object.entries(req.body || {})) {
        if (EXPENSE_ACCOUNTANT_ALLOWLIST.has(k)) patch[k] = v;
      }
      const updated = patchManagedWorkspace(baseDir, req.authUser, clientId, (latest) => ({
        ...latest,
        expenses: (Array.isArray(latest.expenses) ? latest.expenses : []).map(e =>
          String(e.id || '') === targetId ? { ...e, ...patch } : e
        )
      }));
      res.json({ success: true, expenses: updated.expenses });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to update client expense.' });
    }
  });

  app.delete('/api/accountant/managed-clients/:clientId/expenses/:expenseId', requireAccountant, (req, res) => {
    try {
      const clientId = sanitizeClientId(req.params.clientId);
      const targetId = String(req.params.expenseId || '').trim();
      const updated = patchManagedWorkspace(baseDir, req.authUser, clientId, (latest) => ({
        ...latest,
        expenses: (Array.isArray(latest.expenses) ? latest.expenses : []).filter(e => String(e.id || '') !== targetId)
      }));
      res.json({ success: true, expenses: updated.expenses });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to delete client expense.' });
    }
  });

  app.post('/api/accountant/managed-clients/:clientId/closing/:monthStr/publish', requireAccountant, (req, res) => {
    try {
      const clientId = sanitizeClientId(req.params.clientId);
      const monthStr = validateMonthStr(req.params.monthStr);
      const pit = Number(req.body?.pit);
      const vat = Number(req.body?.vat);
      const zus = Number(req.body?.zus);
      if (!Number.isFinite(pit) || !Number.isFinite(vat) || !Number.isFinite(zus) || pit < 0 || vat < 0 || zus < 0) {
        return res.status(400).json({ error: 'Valid non-negative PIT, VAT, and ZUS amounts are required.' });
      }
      const notes = String(req.body?.notes || '').trim().slice(0, 1000);
      const updated = patchManagedWorkspace(baseDir, req.authUser, clientId, (latest) => {
        const closing = { ...(latest.closing || {}) };
        closing[monthStr] = {
          ...(closing[monthStr] || {}),
          status: 'published',
          publishedAt: new Date().toISOString(),
          publishedBy: req.authUser,
          publishedAmounts: {
            pit: Math.round(pit * 100) / 100,
            vat: Math.round(vat * 100) / 100,
            zus: Math.round(zus * 100) / 100,
            notes
          }
        };
        return { ...latest, closing };
      });
      res.json({ success: true, closing: updated.closing });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to publish managed client closing.' });
    }
  });

  app.post('/api/accountant/managed-clients/:clientId/email-summary', requireAccountant, async (req, res) => {
    try {
      const clientId = sanitizeClientId(req.params.clientId);
      const ws = readManagedWorkspace(baseDir, req.authUser, clientId);
      const monthStr = validateMonthStr(req.body?.monthStr || new Date().toISOString().slice(0, 7));
      const toEmail = String(req.body?.toEmail || ws.settings?.companyEmail || '').trim();
      if (!toEmail || !toEmail.includes('@')) {
        return res.status(400).json({ error: 'Client email address is required.' });
      }

      const pub = ws.closing?.[monthStr]?.publishedAmounts || req.body?.amounts || {};
      const pit = Number(pub.pit || 0).toFixed(2);
      const vat = Number(pub.vat || 0).toFixed(2);
      const zus = Number(pub.zus || 0).toFixed(2);
      const notes = String(pub.notes || '').trim();
      const isPl = true; // ponytail: off-app (managed) clients always get Polish; EN branch kept for a future in-app sender
      const subject = isPl
        ? `Podsumowanie podatkowe i ZUS za ${monthStr} — ${ws.settings?.companyName || ''}`
        : `Monthly Tax & ZUS Summary for ${monthStr} — ${ws.settings?.companyName || ''}`;
      const body = isPl
        ? `Dzień dobry,\n\nPodsumowanie rozliczeń za ${monthStr} (${ws.settings?.companyName || ''}, NIP: ${ws.settings?.nip || '—'}):\n• PIT / Ryczałt: ${pit} zł (do 20.)\n• ZUS DRA: ${zus} zł (do 20.)\n• VAT (JPK_V7): ${vat} zł (do 25.)\n${notes ? `\nUwagi księgowego: ${notes}\n` : ''}\nPozdrawiamy.`
        : `Hello,\n\nMonthly tax & ZUS summary for ${monthStr} (${ws.settings?.companyName || ''}, NIP: ${ws.settings?.nip || '—'}):\n• PIT / Ryczałt: ${pit} PLN (due 20th)\n• ZUS DRA: ${zus} PLN (due 20th)\n• VAT (JPK_V7): ${vat} PLN (due 25th)\n${notes ? `\nAccountant notes: ${notes}\n` : ''}\nBest regards.`;

      const accSettings = readSafeUserSettings(baseDir, req.authUser);
      const mailtoUrl = `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

      if (accSettings?.smtpHost && accSettings?.smtpUser && accSettings?.smtpPass && accSettings.smtpPass !== '••••••••') {
        try {
          const pinned = await resolvePinnedSmtpConfig({
            userSmtp: {
              host: accSettings.smtpHost,
              port: Number(accSettings.smtpPort) || 587,
              secure: Boolean(accSettings.smtpSecure),
              user: accSettings.smtpUser,
              pass: accSettings.smtpPass,
              from: accSettings.smtpFrom || accSettings.smtpUser
            },
            allowEnvFallback: false
          });
          const transporter = nodemailer.createTransport(pinned.transportOptions);
          await transporter.sendMail({
            from: pinned.from,
            to: toEmail,
            subject,
            text: body
          });
          return res.json({ success: true, sent: true, mailtoUrl });
        } catch (smtpErr) {
          return res.json({ success: true, sent: false, smtpError: smtpErr.message, mailtoUrl, subject, body });
        }
      }

      return res.json({ success: true, sent: false, mailtoUrl, subject, body });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to prepare summary email.' });
    }
  });

  app.delete('/api/accountant/managed-clients/:clientId', requireAccountant, async (req, res) => {
    try {
      let ws = null;
      try { ws = readManagedWorkspace(baseDir, req.authUser, sanitizeClientId(req.params.clientId)); } catch { /* deleted below anyway */ }
      deleteManagedClient(baseDir, req.authUser, req.params.clientId);
      const clientNotified = await notifyClientRemoved({
        toEmail: ws?.settings?.companyEmail,
        clientName: ws?.settings?.companyName || '',
        linked: false,
        lang: 'pl', // off-app clients are always written to in Polish
        accountantUsername: req.authUser
      });
      res.json({ success: true, clientNotified });
    } catch (err) {
      res.status(err?.status || 400).json({ error: err.message || 'Failed to remove managed client.' });
    }
  });
}
