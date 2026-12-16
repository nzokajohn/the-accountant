import fs from 'fs';
import crypto from 'crypto';
const maskId = (val, prefix = 'user') => `${prefix}#${crypto.createHash('sha256').update(String(val || '')).digest('hex').slice(0, 8)}`;
import path from 'path';
import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import { readEncryptedJsonFile, patchEncryptedJsonFile, writeEncryptedFile } from './utils/cryptoVault.js';
import { isObligationSettled, getShiftedStatutoryDeadlineYmd, getWarsawDateParts } from './utils/taxBaseline.js';
import { resolvePinnedSmtpConfig } from './utils/smtpSafe.js';
import {
  computeMonthlyZusBreakdown,
  calculatePitAdvance,
  getPitRevenueDateYmd,
  getPitExpenseDateYmd,
  getEffectiveExpenseTaxAmounts,
  computePriorDecemberSeed,
  createHealthIncomeTracker,
} from '../frontend/src/utils/taxCalculator.js';
import { computeYearVatSchedule } from '../frontend/src/utils/jpkGenerator.js';
import { generateKsefXml } from '../frontend/src/utils/ksefXml.js';
import { sendInvoiceToKsef } from './ksef.js';
import { buildInvoiceEmail } from '../frontend/src/utils/invoiceEmails.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const monthsList = [
  { num: 1, id: '01', nameEn: 'January', namePl: 'Styczeń' },
  { num: 2, id: '02', nameEn: 'February', namePl: 'Luty' },
  { num: 3, id: '03', nameEn: 'March', namePl: 'Marzec' },
  { num: 4, id: '04', nameEn: 'April', namePl: 'Kwiecień' },
  { num: 5, id: '05', nameEn: 'May', namePl: 'Maj' },
  { num: 6, id: '06', nameEn: 'June', namePl: 'Czerwiec' },
  { num: 7, id: '07', nameEn: 'July', namePl: 'Lipiec' },
  { num: 8, id: '08', nameEn: 'August', namePl: 'Sierpień' },
  { num: 9, id: '09', nameEn: 'September', namePl: 'Wrzesień' },
  { num: 10, id: '10', nameEn: 'October', namePl: 'Październik' },
  { num: 11, id: '11', nameEn: 'November', namePl: 'Listopad' },
  { num: 12, id: '12', nameEn: 'December', namePl: 'Grudzień' }
];

function normalizeDateToYmd(dStr) {
  if (!dStr) return '';
  const p = dStr.split('-');
  if (p.length === 3) {
    if (p[0].length === 4) return dStr; // YYYY-MM-DD
    return `${p[2]}-${p[1]}-${p[0]}`; // DD-MM-YYYY -> YYYY-MM-DD
  }
  return dStr;
}

const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

function normalizeParsedSalesInvoice(doc) {
  if (doc.richData) {
    return {
      ...doc.richData,
      invoiceNumber: doc.richData.invoiceNumber || doc.invoice_num || '',
      issueDate: normalizeDateToYmd(doc.richData.issueDate || doc.date_issued),
      saleDate: normalizeDateToYmd(doc.richData.saleDate || doc.date_delivery || doc.richData.issueDate || doc.date_issued),
      dueDate: normalizeDateToYmd(doc.richData.dueDate || doc.richData.saleDate || doc.date_delivery || doc.date_issued),
      isPaid: doc.isPaid !== undefined ? doc.isPaid : (doc.richData.isPaid !== undefined ? doc.richData.isPaid : false),
      paymentDate: doc.paymentDate || doc.richData.paymentDate || null
    };
  }
  const gross = Number(doc.gross_amount) || 0;
  const grossPln = Number(doc.gross_amount_pln ?? gross) || 0;
  const netVal = doc.net_val !== undefined && doc.net_val !== null ? Number(doc.net_val) : gross / 1.23;
  const vatVal = doc.vat_val !== undefined && doc.vat_val !== null ? Number(doc.vat_val) : gross - netVal;
  const netPln = doc.net_pln !== undefined && doc.net_pln !== null ? Number(doc.net_pln) : grossPln / 1.23;
  const vatPln = doc.vat_pln !== undefined && doc.vat_pln !== null ? Number(doc.vat_pln) : grossPln - netPln;
  return {
    ...doc,
    invoiceNumber: doc.invoice_num || doc.invoiceNumber || '',
    issueDate: normalizeDateToYmd(doc.date_issued || doc.issueDate),
    saleDate: normalizeDateToYmd(doc.date_delivery || doc.saleDate || doc.date_issued || doc.issueDate),
    summary: { net: netVal, vat: vatVal, gross },
    summaryPln: { net: netPln, vat: vatPln, gross: grossPln }
  };
}

function normalizeParsedExpense(doc) {
  const cur = String(doc.currency || 'PLN').toUpperCase();
  const grossOrig = Number(doc.gross_amount ?? doc.originalGross ?? doc.grossAmount) || 0;
  const grossPlnRaw = Number(doc.gross_amount_pln ?? 0) || 0;
  const parsedRate = grossPlnRaw && grossOrig ? grossPlnRaw / grossOrig : (Number(doc.exchangeRate) || 0);
  const isUnconvertedForeign = cur !== 'PLN' && (!parsedRate || Math.abs(parsedRate - 1) < 0.0001);
  const fxMissing = Boolean(doc.fxMissing || isUnconvertedForeign);
  const rate = cur === 'PLN' ? 1 : (!fxMissing ? parsedRate : 0);

  const originalNet = doc.net_val !== null && doc.net_val !== undefined
    ? Number(doc.net_val)
    : (doc.originalNet !== undefined ? Number(doc.originalNet) : (doc.netAmount !== undefined ? Number(doc.netAmount) : grossOrig));
  const originalVat = doc.vat_val !== null && doc.vat_val !== undefined
    ? Number(doc.vat_val)
    : (doc.originalVat !== undefined ? Number(doc.originalVat) : (doc.vatAmount !== undefined ? Number(doc.vatAmount) : (grossOrig - originalNet)));

  const netAmount = !fxMissing && doc.net_pln !== null && doc.net_pln !== undefined && Number(doc.net_pln) !== 0
    ? Number(doc.net_pln)
    : (!fxMissing && doc.netAmount !== undefined && cur === 'PLN' ? Number(doc.netAmount) : (fxMissing ? 0 : originalNet * rate));
  const vatAmount = !fxMissing && doc.vat_pln !== null && doc.vat_pln !== undefined && Number(doc.vat_pln) !== 0
    ? Number(doc.vat_pln)
    : (!fxMissing && doc.vatAmount !== undefined && cur === 'PLN' ? Number(doc.vatAmount) : (fxMissing ? 0 : originalVat * rate));
  const grossAmount = !fxMissing && doc.gross_amount_pln !== null && doc.gross_amount_pln !== undefined && Number(doc.gross_amount_pln) !== 0
    ? Number(doc.gross_amount_pln)
    : (!fxMissing && doc.grossAmount !== undefined && cur === 'PLN' ? Number(doc.grossAmount) : (fxMissing ? 0 : grossOrig * rate));

  const isPit = doc.description && String(doc.description).toLowerCase().includes('pit');
  const category = (doc.expense_category && doc.expense_category !== 'Other')
    ? doc.expense_category
    : (doc.category && ['Software', 'Equipment', 'Office', 'Car', 'Utilities', 'Services', 'Marketing'].includes(doc.category)
        ? doc.category
        : (doc.expense_category || (isPit ? 'Other' : 'Office')));

  return {
    ...doc,
    invoiceNumber: doc.invoice_num || doc.invoiceNumber || '',
    issueDate: normalizeDateToYmd(doc.date_issued || doc.issueDate),
    saleDate: normalizeDateToYmd(doc.date_delivery || doc.saleDate || doc.date_issued || doc.issueDate),
    currency: cur,
    fxMissing,
    exchangeRate: rate,
    originalNet,
    originalVat,
    originalGross: grossOrig,
    netAmount,
    vatAmount,
    grossAmount,
    category,
    sellerCountry: doc.sellerCountry || doc.seller_country || 'PL',
    vehicleDeduction: doc.vehicleDeduction || '',
    carUsageMode: doc.carUsageMode || '',
    carExpenseType: doc.carExpenseType || '',
    vatDeductibility: doc.vatDeductibility
  };
}

function calculateSettlementDataForYear(username, settings, year) {
  const parsedDataPath = path.join(__dirname, `parsed_data_${username}.json`);
  const createdInvoicesPath = path.join(__dirname, `created_invoices_${username}.json`);

  let parsedDocs = [];
  let createdInvoices = [];

  if (fs.existsSync(parsedDataPath)) {
    try { parsedDocs = readEncryptedJsonFile(parsedDataPath, []) || []; } catch (e) { console.error(e); }
  }
  if (fs.existsSync(createdInvoicesPath)) {
    try { createdInvoices = readEncryptedJsonFile(createdInvoicesPath, []) || []; } catch (e) { console.error(e); }
  }

  // Merge sales invoices identically to GET /api/documents + App.jsx (deduplicating created over parsed by invoiceNumber)
  const invoices = [];
  parsedDocs.forEach(d => {
    if (d.category === 'Buyer Invoice' || d.richData?.category === 'Buyer Invoice') {
      invoices.push(normalizeParsedSalesInvoice(d));
    }
  });
  createdInvoices.forEach(createdInv => {
    const normalizedCreated = {
      ...createdInv,
      issueDate: normalizeDateToYmd(createdInv.issueDate || createdInv.date_issued),
      saleDate: normalizeDateToYmd(createdInv.saleDate || createdInv.date_delivery || createdInv.issueDate || createdInv.date_issued)
    };
    const existingIdx = invoices.findIndex(inv => inv.invoiceNumber && inv.invoiceNumber === normalizedCreated.invoiceNumber);
    if (existingIdx !== -1) {
      invoices[existingIdx] = normalizedCreated;
    } else {
      invoices.push(normalizedCreated);
    }
  });

  // Match App.jsx expense filter & normalization (all non-Buyer-Invoice valid cost docs, regardless of auto-assigned category)
  const myNipClean = String(settings?.nip || '').replace(/[^0-9]/g, '');
  const expenses = parsedDocs
    .filter(doc => {
      if (doc.category === 'Buyer Invoice' || doc.richData?.category === 'Buyer Invoice') return false;
      const invNumClean = String(doc.invoice_num || doc.invoiceNumber || '').trim();
      const hasSeller = Boolean(String(doc.seller || doc.sellerName || '').trim());
      if (!hasSeller && (!invNumClean || /^nr:?$/i.test(invNumClean))) return false;
      const docSellerNip = String(doc.seller_nip || doc.sellerNip || '').replace(/[^0-9]/g, '');
      if (myNipClean && docSellerNip && myNipClean === docSellerNip) return false;
      return true;
    })
    .map(normalizeParsedExpense);
  const isVatExempt = settings?.vatStatus === 'exempt' || settings?.vatPayer === false;
  const activeScheme = settings?.taxScheme || 'ryczalt';

  const getMonthPit = (y, m) => {
    const mStr = `${y}-${String(m).padStart(2, '0')}`;
    const rev = invoices
      .filter(inv => {
        const d = getPitRevenueDateYmd(inv, settings, `${mStr}-28`);
        return d && d.startsWith(mStr);
      })
      .reduce((sum, inv) => sum + (Number(inv.summaryPln?.net ?? inv.summary?.net ?? inv.net_pln ?? inv.net_val) || 0), 0);
    const cost = expenses
      .filter(exp => {
        const d = getPitExpenseDateYmd(exp, settings);
        return d && d.startsWith(mStr);
      })
      .reduce((sum, exp) => sum + getEffectiveExpenseTaxAmounts(exp, settings).netPln, 0);
    return { rev, cost };
  };

  // Same prior-December seed and JPK-based VAT as the Dashboard / Tax Filings (shared helpers).
  const { decZus: prevDecZus, janHealthIncome } = computePriorDecemberSeed({ year, invoices, expenses, settings });
  const vatSchedule = isVatExempt ? [] : computeYearVatSchedule({ year, invoices, expenses, settings });

  let cumulativeRevenue = 0;
  let cumulativeCosts = 0;
  let previousPitPaid = 0;
  let cumulativeSocialPaid = 0;
  let cumulativeHealthPaid = 0;
  let prevSocialDue = prevDecZus.social.total;
  let prevHealthDue = prevDecZus.health;
  let prevMonthIncomeForHealth = janHealthIncome;
  const healthIncomeOf = createHealthIncomeTracker();

  return monthsList.map(month => {
    const monthStr = `${year}-${month.id}`;

    const { rev: revenue, cost: costs } = getMonthPit(year, month.num);
    cumulativeRevenue += revenue;
    cumulativeCosts += costs;

    const vatToPay = vatSchedule[month.num - 1]?.vatToPay || 0;
    const vatRefund = vatSchedule[month.num - 1]?.vatRefund || 0;

    const socialPaidInMonth = prevSocialDue;
    const healthPaidInMonth = prevHealthDue;

    cumulativeSocialPaid += socialPaidInMonth;
    cumulativeHealthPaid += healthPaidInMonth;

    const zus = computeMonthlyZusBreakdown({
      settings,
      year,
      month: month.num,
      prevMonthIncomeForHealth,
      cumulativeYtdRevenue: cumulativeRevenue,
      cumulativeYtdSocialPaid: cumulativeSocialPaid
    });

    const socialPremium = zus.social.total;
    const healthPremium = zus.health;
    const displayZus = round2(zus.total);

    prevSocialDue = socialPremium;
    prevHealthDue = healthPremium;
    prevMonthIncomeForHealth = healthIncomeOf(revenue - costs - socialPaidInMonth, revenue !== 0 || costs !== 0);

    const pitResult = calculatePitAdvance({
      taxScheme: activeScheme,
      revenueYtd: cumulativeRevenue,
      expensesYtd: cumulativeCosts,
      socialPaidYtd: cumulativeSocialPaid,
      healthPaidYtd: cumulativeHealthPaid,
      previousPitPaidYtd: previousPitPaid,
      ryczaltRate: settings?.ryczaltRate || 0.085,
      year
    });
    const displayPit = pitResult.advanceDue;
    previousPitPaid += displayPit;

    return {
      num: month.num,
      monthId: month.id,
      nameEn: month.nameEn,
      namePl: month.namePl,
      monthStr,
      revenue: round2(revenue),
      costs: round2(costs),
      cumulativeRevenue: round2(cumulativeRevenue),
      cumulativeCosts: round2(cumulativeCosts),
      vatToPay: Math.round(vatToPay),
      vatRefund: Math.round(vatRefund),
      pit: Math.round(displayPit),
      isWakacjeSkladkowe: Boolean(zus.isSocialExempt && zus.isActive),
      zus: displayZus
    };
  });
}

export function getAdjustedDeadlineYmd(year, month, targetDay) {
  let nextMonth = month + 1;
  let nextYear = year;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  }
  return getShiftedStatutoryDeadlineYmd(nextYear, nextMonth, targetDay);
}

function ymdToUtcMs(ymd) {
  const [y, m, d] = String(ymd || '').split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function addDaysToYmd(ymd, days) {
  const dt = new Date(ymdToUtcMs(ymd) + days * 86400000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatYmdLocale(ymd, lang) {
  const [y, m, d] = String(ymd || '').split('-');
  if (!y || !m || !d) return String(ymd || '');
  return lang === 'pl' ? `${d}.${m}.${y}` : `${m}/${d}/${y}`;
}

function formatPLN(val) {
  if (val === undefined || val === null) return '0,00';
  const parts = Number(val).toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return parts.join(',');
}

function getEmailTheme(templateType = 'modern_blue') {
  switch (templateType) {
    case 'minimal_slate':
      return {
        name: 'Minimal Slate',
        outerBg: '#f8fafc',
        pageBg: '#ffffff',
        topBar: null,
        accent: '#475569',
        headingColor: '#0f172a',
        textColor: '#1e293b',
        mutedColor: '#64748b',
        tableHeaderBg: '#f8fafc',
        tableHeaderText: '#475569',
        borderColor: '#e2e8f0',
        linkColor: '#334155',
        paidBg: '#ecfdf5',
        paidText: '#059669',
        unpaidBg: '#fef2f2',
        unpaidText: '#dc2626',
        warnColor: '#d97706',
        warnBg: '#fffbeb'
      };
    case 'classic_tabular':
      return {
        name: 'Classic Tabular',
        outerBg: '#f1f5f9',
        pageBg: '#ffffff',
        topBar: null,
        accent: '#0f172a',
        headingColor: '#0f172a',
        textColor: '#0f172a',
        mutedColor: '#475569',
        tableHeaderBg: '#f1f5f9',
        tableHeaderText: '#0f172a',
        borderColor: '#94a3b8',
        linkColor: '#0f172a',
        paidBg: '#ecfdf5',
        paidText: '#047857',
        unpaidBg: '#fef2f2',
        unpaidText: '#b91c1c',
        warnColor: '#b45309',
        warnBg: '#fef3c7'
      };
    case 'executive_dark':
      return {
        name: 'Executive Dark',
        outerBg: '#f8fafc',
        pageBg: '#ffffff',
        topBar: '#0f172a',
        accent: '#0f172a',
        headingColor: '#0f172a',
        textColor: '#1e293b',
        mutedColor: '#64748b',
        tableHeaderBg: '#f8fafc',
        tableHeaderText: '#0f172a',
        borderColor: '#e2e8f0',
        linkColor: '#0f172a',
        paidBg: '#ecfdf5',
        paidText: '#059669',
        unpaidBg: '#fef2f2',
        unpaidText: '#dc2626',
        warnColor: '#d97706',
        warnBg: '#fffbeb'
      };
    case 'modern_blue':
    default:
      return {
        name: 'Modern Blue',
        outerBg: '#eff6ff',
        pageBg: '#ffffff',
        topBar: '#2563eb',
        accent: '#2563eb',
        headingColor: '#1e293b',
        textColor: '#1e293b',
        mutedColor: '#64748b',
        tableHeaderBg: '#eff6ff',
        tableHeaderText: '#1e40af',
        borderColor: '#cbd5e1',
        linkColor: '#2563eb',
        paidBg: '#ecfdf5',
        paidText: '#059669',
        unpaidBg: '#fef2f2',
        unpaidText: '#dc2626',
        warnColor: '#d97706',
        warnBg: '#fffbeb'
      };
  }
}

function buildEmailSignature({ t }) {
  const appUrl = String(process.env.APP_PUBLIC_URL || 'https://your-domain.example').trim().replace(/\/+$/, '');
  const displayUrl = appUrl.replace(/^https?:\/\//i, '');
  return `<div style="padding: 20px 28px; border-top: 1px solid ${t.borderColor}; font-size: 13px; color: ${t.mutedColor}; line-height: 1.65;">
      Best Regards,<br/>
      <strong style="color: ${t.headingColor}; font-size: 14px;">The Accountant</strong><br/>
      <a href="${appUrl}" style="color: ${t.linkColor}; text-decoration: none;">${displayUrl}</a>
    </div>`;
}

export function buildUnifiedHtmlEmail({
  companyName,
  nip,
  monthName,
  year,
  revenue,
  cumulativeRevenue,
  costs = 0,
  cumulativeCosts = 0,
  incomeInMonth,
  cumulativeIncome,
  vatRefund,
  vatToPay,
  pitTaxName,
  pitAmount,
  isPitPaid,
  pitDeadline,
  vatAmount,
  isVatPaid,
  vatDeadline,
  zusAmount,
  isZusPaid,
  zusDeadline,
  zusAccount,
  taxMicroaccount,
  settings
}) {
  const t = getEmailTheme(settings?.invoiceTemplate || 'modern_blue');
  const vatDifferenceText = vatRefund > 0
    ? `+${formatPLN(vatRefund)} PLN (to be refunded)`
    : (vatToPay > 0 ? `${formatPLN(vatToPay)} PLN (to pay)` : '0,00 PLN');

  const fullName = [settings?.firstName, settings?.lastName].map(v => String(v || '').trim()).filter(Boolean).join(' ');
  const greetingName = fullName || String(settings?.ownerName || '').trim() || String(companyName || '').trim() || 'Client';

  const badge = (isSolved, label) =>
    `<span style="display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 600; background-color: ${isSolved ? t.paidBg : t.unpaidBg}; color: ${isSolved ? t.paidText : t.unpaidText};">${label}</span>`;

  return `<div style="background-color: ${t.outerBg}; padding: 28px 14px; font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: ${t.textColor};">
  <div style="max-width: 600px; margin: 0 auto; background-color: ${t.pageBg}; overflow: hidden;${t.topBar ? ` border-top: 4px solid ${t.topBar};` : ` border-top: 2px solid ${t.borderColor};`}">
    <div style="padding: 28px 28px 20px 28px; border-bottom: 1px solid ${t.borderColor};">
      <div style="font-size: 20px; font-weight: 700; color: ${t.headingColor}; letter-spacing: -0.2px;">The Accountant</div>
      <div style="font-size: 12.5px; color: ${t.mutedColor}; margin-top: 3px;">Monthly Tax &amp; Financial Statement · ${monthName} ${year}</div>
    </div>

    <div style="padding: 24px 28px;">
      <p style="font-size: 15px; color: ${t.headingColor}; margin: 0 0 10px 0; font-weight: 600;">Dear ${greetingName},</p>
      <p style="font-size: 14px; line-height: 1.6; color: ${t.mutedColor}; margin: 0 0 26px 0;">
        Below is the monthly financial statement and tax checklist for <strong style="color: ${t.textColor};">${companyName}</strong>${nip ? ` (NIP: ${nip})` : ''} for <strong style="color: ${t.textColor};">${monthName} ${year}</strong>.
      </p>

      <!-- Section 1: Statement Summary (flat, no boxes) -->
      <div style="font-size: 11.5px; font-weight: 700; color: ${t.accent}; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 10px;">Statement Summary</div>
      <table style="width: 100%; border-collapse: collapse; font-size: 13.5px; margin-bottom: 28px;">
        <thead>
          <tr style="background-color: ${t.tableHeaderBg}; color: ${t.tableHeaderText}; text-align: left;">
            <th style="padding: 9px 10px; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Component</th>
            <th style="padding: 9px 10px; text-align: right; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Month</th>
            <th style="padding: 9px 10px; text-align: right; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Year-to-Date</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; color: ${t.textColor};">Revenues on Operations</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; font-weight: 600; color: ${t.paidText};">${formatPLN(revenue)} PLN</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; color: ${t.mutedColor};">${formatPLN(cumulativeRevenue)} PLN</td>
          </tr>
          <tr>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; color: ${t.textColor};">Operating Costs</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; font-weight: 600; color: ${t.textColor};">${formatPLN(costs)} PLN</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; color: ${t.mutedColor};">${formatPLN(cumulativeCosts)} PLN</td>
          </tr>
          <tr>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; color: ${t.textColor};">Income / Loss</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; font-weight: 600; color: ${incomeInMonth >= 0 ? t.paidText : t.unpaidText};">${incomeInMonth < 0 ? '-' : ''}${formatPLN(Math.abs(incomeInMonth))} PLN</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; color: ${t.mutedColor};">${formatPLN(cumulativeIncome)} PLN</td>
          </tr>
          <tr>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; color: ${t.textColor};">VAT Difference</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; font-weight: 600; color: ${t.warnColor};">${vatDifferenceText}</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor};"></td>
          </tr>
        </tbody>
      </table>

      <!-- Section 2: Tax Obligations -->
      <div style="font-size: 11.5px; font-weight: 700; color: ${t.accent}; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 10px;">Tax Obligations</div>
      <table style="width: 100%; border-collapse: collapse; font-size: 13.5px; margin-bottom: 10px;">
        <thead>
          <tr style="background-color: ${t.tableHeaderBg}; color: ${t.tableHeaderText}; text-align: left;">
            <th style="padding: 9px 10px; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Tax Type</th>
            <th style="padding: 9px 10px; text-align: right; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Amount</th>
            <th style="padding: 9px 10px; text-align: center; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Deadline</th>
            <th style="padding: 9px 10px; text-align: right; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; font-weight: 600; color: ${t.textColor};">${pitTaxName}</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; font-weight: 600; color: ${t.textColor};">${formatPLN(pitAmount)} PLN</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: center; color: ${t.mutedColor};">${pitDeadline}</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right;">${badge(pitAmount <= 0 || isPitPaid, pitAmount <= 0 ? '✓ SOLVED (0 PLN)' : (isPitPaid ? '✓ PAID' : '✗ UNPAID'))}</td>
          </tr>
          <tr>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; font-weight: 600; color: ${t.textColor};">JPK_V7M / VAT-7</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; font-weight: 600; color: ${t.textColor};">${formatPLN(vatAmount)} PLN</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: center; color: ${t.mutedColor};">${vatDeadline}</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right;">${badge(vatAmount <= 0 || isVatPaid, vatAmount <= 0 ? '✓ SOLVED (0 PLN)' : (isVatPaid ? '✓ PAID' : '✗ UNPAID'))}</td>
          </tr>
        </tbody>
      </table>
      <div style="font-size: 12.5px; color: ${t.mutedColor}; margin-bottom: 28px; padding-left: 2px;">
        Individual Tax Micro-account: <strong style="color: ${t.textColor}; font-family: monospace; letter-spacing: 0.4px;">${taxMicroaccount}</strong>
      </div>

      <!-- Section 3: ZUS Contributions -->
      <div style="font-size: 11.5px; font-weight: 700; color: ${t.accent}; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 10px;">ZUS Contributions</div>
      <table style="width: 100%; border-collapse: collapse; font-size: 13.5px; margin-bottom: 10px;">
        <thead>
          <tr style="background-color: ${t.tableHeaderBg}; color: ${t.tableHeaderText}; text-align: left;">
            <th style="padding: 9px 10px; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Contribution</th>
            <th style="padding: 9px 10px; text-align: right; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Amount</th>
            <th style="padding: 9px 10px; text-align: center; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Deadline</th>
            <th style="padding: 9px 10px; text-align: right; font-weight: 600; border-bottom: 1px solid ${t.borderColor};">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; font-weight: 600; color: ${t.textColor};">Company Contribution</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; font-weight: 600; color: ${t.textColor};">${formatPLN(zusAmount)} PLN</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: center; color: ${t.mutedColor};">${zusDeadline}</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right;">${badge(zusAmount <= 0 || isZusPaid, zusAmount <= 0 ? '✓ EXEMPT / NO DUE' : (isZusPaid ? '✓ PAID' : '✗ UNPAID'))}</td>
          </tr>
        </tbody>
      </table>
      <div style="font-size: 12.5px; color: ${t.mutedColor}; padding-left: 2px;">
        ZUS Bank Account: <strong style="color: ${t.textColor}; font-family: monospace; letter-spacing: 0.4px;">${zusAccount}</strong>
      </div>
    </div>

    <!-- Footer Signature -->
    ${buildEmailSignature({ t })}
  </div>
</div>`;
}

function buildCyclicNoticeEmail({
  companyName,
  buyerName,
  invoiceAmount,
  currency,
  scheduledDate,
  invoiceNumber,
  settings
}) {
  const t = getEmailTheme(settings?.invoiceTemplate || 'modern_blue');
  const fullName = [settings?.firstName, settings?.lastName].map(v => String(v || '').trim()).filter(Boolean).join(' ');
  const greetingName = fullName || String(settings?.ownerName || '').trim() || String(companyName || '').trim() || 'Client';

  return `<div style="background-color: ${t.outerBg}; padding: 28px 14px; font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: ${t.textColor};">
  <div style="max-width: 600px; margin: 0 auto; background-color: ${t.pageBg}; overflow: hidden;${t.topBar ? ` border-top: 4px solid ${t.topBar};` : ` border-top: 2px solid ${t.borderColor};`}">
    <div style="padding: 28px 28px 20px 28px; border-bottom: 1px solid ${t.borderColor};">
      <div style="font-size: 20px; font-weight: 700; color: ${t.headingColor};">The Accountant</div>
      <div style="font-size: 12.5px; color: ${t.mutedColor}; margin-top: 3px;">Cyclic Invoicing Notification · Scheduled for ${scheduledDate}</div>
    </div>

    <div style="padding: 24px 28px;">
      <p style="font-size: 15px; color: ${t.headingColor}; margin: 0 0 10px 0; font-weight: 600;">Dear ${greetingName},</p>
      <p style="font-size: 14px; line-height: 1.6; color: ${t.mutedColor}; margin: 0 0 22px 0;">
        Tomorrow (<strong style="color: ${t.textColor};">${scheduledDate}</strong>), The Accountant is scheduled to automatically generate and issue your cyclic invoice:
      </p>

      <table style="width: 100%; border-collapse: collapse; font-size: 13.5px; margin-bottom: 22px;">
        <tbody>
          <tr>
            <td style="padding: 10px; border-top: 1px solid ${t.borderColor}; border-bottom: 1px solid ${t.borderColor}; color: ${t.mutedColor};">Client</td>
            <td style="padding: 10px; border-top: 1px solid ${t.borderColor}; border-bottom: 1px solid ${t.borderColor}; text-align: right; font-weight: 600; color: ${t.textColor};">${buyerName}</td>
          </tr>
          <tr>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; color: ${t.mutedColor};">Expected Amount</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; font-weight: 600; color: ${t.paidText};">${formatPLN(invoiceAmount)} ${currency || 'PLN'}</td>
          </tr>
          <tr>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; color: ${t.mutedColor};">Template Invoice</td>
            <td style="padding: 10px; border-bottom: 1px solid ${t.borderColor}; text-align: right; color: ${t.textColor};">${invoiceNumber}</td>
          </tr>
        </tbody>
      </table>

      <div style="border-left: 3px solid ${t.warnColor}; background-color: ${t.warnBg}; padding: 12px 15px; font-size: 13px; color: ${t.textColor}; line-height: 1.55;">
        <strong>Action Required?</strong><br/>
        • To proceed with issuing this invoice, <strong>no action is needed</strong>.<br/>
        • To modify, skip, or cancel it, log in to The Accountant and pause it in the Invoices tab.
      </div>
    </div>

    ${buildEmailSignature({ t })}
  </div>
</div>`;
}

export async function sendMail({ smtp, to, bcc, subject, body, html, attachments, allowEnvFallback = false }) {
  const { from, transportOptions } = await resolvePinnedSmtpConfig({
    userSmtp: smtp,
    allowEnvFallback
  });

  const transporter = nodemailer.createTransport(transportOptions);

  const replyTo = smtp?.companyEmail || smtp?.replyTo || from;
  const mailOptions = {
    from,
    replyTo,
    to,
    subject,
    disableFileAccess: true,
    disableUrlAccess: true
  };

  if (html) {
    mailOptions.html = html;
  } else {
    mailOptions.text = body;
  }

  if (Array.isArray(attachments) && attachments.length > 0) {
    mailOptions.attachments = attachments;
  }

  if (bcc || smtp?.smtpBcc) {
    mailOptions.bcc = bcc || smtp.smtpBcc;
  }

  return transporter.sendMail(mailOptions);
}

export async function checkTaxAlertsForUser(username) {
  const settingsPath = path.join(__dirname, `settings_${username}.json`);
  if (!fs.existsSync(settingsPath)) return;

  let settings = {};
  try {
    settings = readEncryptedJsonFile(settingsPath, null); if (!settings) return;
  } catch (e) {
    console.error(`Error loading settings for ${maskId(username)}:`, e.message);
    return;
  }

  if (!settings.taxAlertsEnabled && !settings.autoSendAccountantPack) {
    return;
  }

  const hasUserSmtp = Boolean(
    String(settings.smtpHost || '').trim() &&
    String(settings.smtpUser || '').trim() &&
    String(settings.smtpPass || '').trim() &&
    String(settings.smtpPass || '').trim() !== '••••••••'
  );
  const hasEnvSmtp = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  if (!hasUserSmtp && !hasEnvSmtp) {
    console.log(`[taxScheduler] Alerts enabled but neither user SMTP nor system SMTP configured for ${maskId(username)}`);
    return;
  }

  const liveSend = process.env.SCHEDULER_LIVE_SEND === 'true';
  const nowDate = new Date();
  const todayParts = getWarsawDateParts(nowDate);
  const todayYmd = todayParts.ymd;
  const todayUtcMs = ymdToUtcMs(todayYmd);
  const currentYear = todayParts.year;
  const currentMonthNum = todayParts.month; // 1-12
  const currentDayOfMonth = todayParts.day;

  const lang = settings.language || 'en';
  const isVatExempt = settings.vatStatus === 'exempt' || settings.vatPayer === false;
  const isQuarterlyVat = settings.vatFilingPeriod === 'quarterly';

  // In January, include December of previous year so Jan 20th/25th obligations are reminded (P1-15)
  const yearData = calculateSettlementDataForYear(username, settings, currentYear);
  const periodsToCheck = [];
  if (currentMonthNum === 1) {
    const prevYearData = calculateSettlementDataForYear(username, settings, currentYear - 1);
    const prevDec = prevYearData.find(d => d.num === 12);
    if (prevDec) periodsToCheck.push(prevDec);
  }
  periodsToCheck.push(...yearData);

  if (!settings.sentAlerts) {
    settings.sentAlerts = {};
  }

  const getDaysDiff = (deadlineYmd) => {
    const diffTime = ymdToUtcMs(deadlineYmd) - todayUtcMs;
    return Math.round(diffTime / 86400000);
  };

  // Loop over every month up to currentMonthNum (only when tax deadline reminders are enabled)
  if (settings.taxAlertsEnabled) for (const targetMonthData of periodsToCheck) {
    const monthStr = targetMonthData.monthStr;
    const [y, m] = monthStr.split('-').map(Number);

    // Skip future months beyond the current month
    if (y > currentYear || (y === currentYear && m > currentMonthNum)) {
      continue;
    }

    const pitZusDeadlineYmd = getAdjustedDeadlineYmd(y, m, 20);
    const vatDeadlineYmd = getAdjustedDeadlineYmd(y, m, 25);

    const pitDays = getDaysDiff(pitZusDeadlineYmd);
    const vatDays = getDaysDiff(vatDeadlineYmd);

    const vatApplicableThisMonth = !isVatExempt && (!isQuarterlyVat || m % 3 === 0);

    let triggerType = null;
    let daysRemaining = 0;

    if ([7, 3, 1, 0].includes(pitDays) || (pitDays < 0 && pitDays >= -5)) {
      triggerType = 'pit';
      daysRemaining = pitDays;
    } else if (vatApplicableThisMonth && ([7, 3, 1, 0].includes(vatDays) || (vatDays < 0 && vatDays >= -5))) {
      triggerType = 'vat';
      daysRemaining = vatDays;
    }

    if (!triggerType) continue; // No trigger for this month

    const alertKey = `${monthStr}_unified_${triggerType}_${daysRemaining}d`;
    if (settings.sentAlerts[alertKey]) {
      continue; // Already sent for this trigger
    }

    // Check payment status - respects explicit payment records AND registration-date baseline (20th/25th rule)
    const isPaid = (type, amount = 0) => isObligationSettled(monthStr, type, settings, { amount, now: nowDate });

    const isZusPaid = targetMonthData.zus <= 0 || isPaid('zus', targetMonthData.zus) || (isPaid('zusSocial', targetMonthData.zus) && isPaid('zusHealth', targetMonthData.zus));
    const isPitPaid = targetMonthData.pit <= 0 || isPaid('pit', targetMonthData.pit);
    const isVatPaid = !vatApplicableThisMonth || targetMonthData.vatToPay <= 0 || isPaid('vat', targetMonthData.vatToPay);

    // Skip sending if all applicable obligations are already paid or 0 PLN due
    if (isPitPaid && isZusPaid && isVatPaid) {
      continue;
    }

    // Build the email parameters
    const companyName = settings.companyName || 'Your Company';
    const nip = settings.nip || '';
    const taxMicroaccount = settings.taxMicroaccount || 'Not Configured (Go to Settings)';
    const zusAccount = settings.zusAccount || 'Not Configured (Go to Settings)';

    const pitTaxName = settings.taxScheme === 'ryczalt' 
      ? 'RYCZAŁT' 
      : (settings.taxScheme === 'flat' ? 'PIT (Flat/Liniowy)' : 'PIT (Scale/Skala)');

    const formattedPitDeadline = formatYmdLocale(pitZusDeadlineYmd, lang);
    const formattedVatDeadline = formatYmdLocale(vatDeadlineYmd, lang);
    const formattedZusDeadline = formatYmdLocale(pitZusDeadlineYmd, lang);

    const htmlContent = buildUnifiedHtmlEmail({
      companyName,
      nip,
      monthName: lang === 'pl' ? targetMonthData.namePl : targetMonthData.nameEn,
      year: y,
      revenue: targetMonthData.revenue,
      cumulativeRevenue: targetMonthData.cumulativeRevenue,
      costs: targetMonthData.costs,
      cumulativeCosts: targetMonthData.cumulativeCosts,
      incomeInMonth: round2(targetMonthData.revenue - targetMonthData.costs),
      cumulativeIncome: round2(targetMonthData.cumulativeRevenue - targetMonthData.cumulativeCosts),
      vatRefund: isVatExempt ? 0 : targetMonthData.vatRefund,
      vatToPay: isVatExempt ? 0 : targetMonthData.vatToPay,
      pitTaxName,
      pitAmount: targetMonthData.pit,
      isPitPaid,
      pitDeadline: formattedPitDeadline,
      vatAmount: isVatExempt ? 0 : targetMonthData.vatToPay,
      isVatPaid,
      vatDeadline: formattedVatDeadline,
      zusAmount: round2(targetMonthData.zus),
      isZusPaid,
      zusDeadline: formattedZusDeadline,
      zusAccount,
      taxMicroaccount,
      settings
    });

    const recipient = settings.smtpFrom || settings.companyEmail || settings.smtpUser || process.env.SMTP_USER;
    if (!recipient) continue;
    let subject = '';

    if (lang === 'pl') {
      subject = `[The Accountant] Zestawienie podatkowe: ${targetMonthData.namePl} ${y} - pozostało ${daysRemaining} dni`;
    } else {
      subject = `[The Accountant] Tax Statement: ${targetMonthData.nameEn} ${y} - ${daysRemaining} day(s) left`;
    }

    if (!liveSend) {
      console.log(`[taxScheduler][LOG-ONLY] Would send unified alert ${alertKey} to ${maskId(recipient, 'rcpt')} (set SCHEDULER_LIVE_SEND=true to enable live sends)`);
      continue;
    }

    try {
      await sendMail({
        smtp: hasUserSmtp ? settings : null,
        to: recipient,
        subject,
        html: htmlContent,
        allowEnvFallback: !hasUserSmtp
      });
      console.log(`[taxScheduler] Unified HTML email sent successfully to ${maskId(recipient, 'rcpt')} for ${alertKey}`);
      patchEncryptedJsonFile(settingsPath, {}, (latest = {}) => ({
        ...latest,
        sentAlerts: { ...(latest.sentAlerts || {}), [alertKey]: true }
      }));
    } catch (err) {
      console.error(`[taxScheduler] Failed to send unified email alert for ${alertKey}:`, err);
    }
  }

  // Scheduled Monthly Auto-Send Summary to Accountant (1st-5th of month)
  const validAccountantEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(settings.accountantEmail || '').trim());
  if (
    settings.autoSendAccountantPack === true &&
    validAccountantEmail &&
    hasUserSmtp &&
    currentDayOfMonth >= 1 &&
    currentDayOfMonth <= 5
  ) {
    const prevY = currentMonthNum === 1 ? currentYear - 1 : currentYear;
    const prevM = currentMonthNum === 1 ? 12 : currentMonthNum - 1;
    const prevKey = `${prevY}-${String(prevM).padStart(2, '0')}`;
    if (settings.lastAutoPackSentMonth !== prevKey) {
      const prevSettlement = calculateSettlementDataForYear(username, settings, prevY);
      const targetData = prevSettlement.find(s => s.num === prevM);
      if (targetData) {
        if (!liveSend) {
          console.log(`[taxScheduler][LOG-ONLY] Would send monthly accountant summary (${prevKey}) to ${maskId(settings.accountantEmail, 'acct')}`);
        } else {
          try {
            const isPl = settings.language === 'pl';
            await sendMail({
              smtp: settings,
              to: settings.accountantEmail,
              subject: isPl
                ? `[The Accountant] Automatyczne zestawienie miesięczne (${prevKey}) — ${settings.companyName || settings.nip}`
                : `[The Accountant] Monthly Accountant Summary (${prevKey}) — ${settings.companyName || settings.nip}`,
              html: `<h3>${settings.companyName || 'JDG'} (NIP: ${settings.nip || ''}) — ${prevKey}</h3>
              <ul>
                <li>Revenue (Net): ${targetData.revenue.toFixed(2)} PLN</li>
                <li>Costs (Net): ${(targetData.costs || 0).toFixed(2)} PLN</li>
                <li>VAT-7 Due: ${targetData.vatToPay} PLN (Carryover/Refund: ${targetData.vatRefund.toFixed(2)} PLN)</li>
                <li>PIT Due: ${targetData.pit} PLN</li>
                <li>ZUS Due: ${targetData.zus.toFixed(2)} PLN</li>
              </ul>
              <p>Generated automatically by The Accountant.</p>`
            });
            patchEncryptedJsonFile(settingsPath, {}, (latest = {}) => ({
              ...latest,
              lastAutoPackSentMonth: prevKey
            }));
          } catch (err) {
            console.error(`[taxScheduler] Auto-pack email failed for ${prevKey}:`, err.message);
          }
        }
      }
    }
  }
}

export async function checkCyclicInvoicesForUser(username) {
  const createdInvoicesPath = path.join(__dirname, `created_invoices_${username}.json`);
  const settingsPath = path.join(__dirname, `settings_${username}.json`);

  if (!fs.existsSync(createdInvoicesPath) || !fs.existsSync(settingsPath)) return;

  let settings = {};
  let createdInvoices = [];

  try {
    settings = readEncryptedJsonFile(settingsPath, null); if (!settings) return;
    createdInvoices = readEncryptedJsonFile(createdInvoicesPath, []) || [];
  } catch (e) {
    console.error(`[cyclicScheduler] Error reading files for ${maskId(username)}:`, e.message);
    return;
  }

  const hasSmtp = Boolean(settings.smtpHost && settings.smtpUser && settings.smtpPass);
  const liveSend = process.env.SCHEDULER_LIVE_SEND === 'true';

  const nowDate = new Date();
  const todayParts = getWarsawDateParts(nowDate);
  const todayYmd = todayParts.ymd;
  const todayDay = todayParts.day;
  const tomorrowYmd = addDaysToYmd(todayYmd, 1);
  const tomorrowParts = getWarsawDateParts(tomorrowYmd);
  const tomorrowDay = tomorrowParts.day;

  const currentMonthStr = todayParts.monthStr;
  const tomorrowMonthStr = tomorrowParts.monthStr;

  const noticeUpdates = new Map();
  const generatedUpdates = new Map();
  const appendedInvoices = [];

  for (let i = 0; i < createdInvoices.length; i++) {
    const inv = createdInvoices[i];
    if (!inv.isRecurring || !inv.recurringConfig || inv.recurringConfig.active === false) {
      continue;
    }

    const dayOfMonth = parseInt(inv.recurringConfig.dayOfMonth) || 1;
    const buyerName = inv.buyer?.name || 'Client';
    const amount = inv.summaryPln?.gross || inv.summary?.gross || inv.gross_amount || 0;
    const currency = inv.currency || 'PLN';
    const companyName = settings.companyName || 'Your Company';

    // 1. Check 1-Day-Before Notice Email
    if (tomorrowDay === dayOfMonth && hasSmtp) {
      const noticeKey = tomorrowMonthStr;
      if (inv.recurringConfig.lastNoticeMonth !== noticeKey) {
        const recipient = settings.smtpFrom || settings.companyEmail || settings.smtpUser;
        const scheduledDateStr = tomorrowYmd;
        const subject = `[The Accountant] Notice: Cyclic invoice scheduled for tomorrow for ${buyerName}`;
        const html = buildCyclicNoticeEmail({
          companyName,
          buyerName,
          invoiceAmount: amount,
          currency,
          scheduledDate: scheduledDateStr,
          invoiceNumber: inv.invoiceNumber,
          settings
        });

        if (!liveSend) {
          console.log(`[cyclicScheduler][LOG-ONLY] Would send pre-send notice for ${inv.invoiceNumber} (${scheduledDateStr})`);
        } else {
          try {
            await sendMail({
              smtp: settings,
              to: recipient,
              subject,
              html
            });
            console.log(`[cyclicScheduler] Pre-send notice sent to ${maskId(recipient, 'rcpt')} for invoice ${inv.invoiceNumber}`);
            inv.recurringConfig.lastNoticeMonth = noticeKey;
            noticeUpdates.set(inv.invoiceNumber, noticeKey);
          } catch (err) {
            console.error(`[cyclicScheduler] Failed to send pre-send notice for ${inv.invoiceNumber}:`, err);
          }
        }
      }
    }

    // 2. Check Execution Day (Generation Day)
    if (todayDay === dayOfMonth) {
      const genKey = currentMonthStr;
      if (inv.recurringConfig.lastGeneratedMonth !== genKey) {
        const seqNum = createdInvoices.filter(x => (x.issueDate || '').startsWith(currentMonthStr)).length + 1;
        const [yStr, mStr] = currentMonthStr.split('-');
        const newInvoiceNumber = `${seqNum}/${mStr}/${yStr}`;

        const issueDateStr = todayYmd;
        const dueDateStr = addDaysToYmd(todayYmd, 14);

        if (!liveSend) {
          console.log(`[cyclicScheduler][LOG-ONLY] Would auto-generate cyclic invoice ${newInvoiceNumber} for ${buyerName} (${issueDateStr})`);
          continue;
        }

        const shouldAutoKsef = inv.recurringConfig.autoKsef !== false;
        let ksefNumber = null;

        const newGeneratedInvoice = {
          ...inv,
          invoiceNumber: newInvoiceNumber,
          issueDate: issueDateStr,
          saleDate: issueDateStr,
          dueDate: dueDateStr,
          isPaid: false,
          isRecurring: false,
          recurringConfig: null,
          recurringTemplateId: inv.invoiceNumber,
          createdAt: new Date().toISOString(),
          history: [
            {
              action: `Automatically generated via Cyclic Schedule from template ${inv.invoiceNumber}`,
              date: new Date().toLocaleString()
            }
          ]
        };

        // Handle KSeF Auto Transmission (never fabricate KSeF reference numbers: P0-04)
        newGeneratedInvoice.ksefStatus = shouldAutoKsef ? 'pending' : 'draft';
        newGeneratedInvoice.isSendKsef = false;
        newGeneratedInvoice.ksefNumber = null;

        if (shouldAutoKsef) {
          try {
            const xmlContent = generateKsefXml(newGeneratedInvoice, settings);
            const invoicesPath = path.join(__dirname, '..', 'invoices', 'users', username);
            const ksefDir = path.join(invoicesPath, 'sales', 'ksef_xmls');
            fs.mkdirSync(ksefDir, { recursive: true });
            const xmlFilename = `${newInvoiceNumber.replace(/\//g, '_')}_ksef.xml`;
            writeEncryptedFile(path.join(ksefDir, xmlFilename), xmlContent);

            const hasLiveKsefCreds = Boolean(
              settings?.nip &&
              ((settings.ksefToken && !String(settings.ksefToken).startsWith('ksef_session_')) || settings.ksefRefreshToken)
            );
            if (process.env.SCHEDULER_LIVE_SEND === 'true' && hasLiveKsefCreds) {
              const effectiveEnv = process.env.NODE_ENV === 'production' ? 'prod' : (settings.ksefEnv || 'prod');
              const txRes = await sendInvoiceToKsef({
                nip: settings.nip,
                token: settings.ksefToken,
                refreshToken: settings.ksefRefreshToken,
                xml: xmlContent,
                env: effectiveEnv
              });
              if (txRes?.ksefNumber) {
                ksefNumber = txRes.ksefNumber;
                newGeneratedInvoice.ksefStatus = 'sent';
                newGeneratedInvoice.isSendKsef = true;
                newGeneratedInvoice.ksefNumber = ksefNumber;
                newGeneratedInvoice.history.push({
                  action: `Automatically transmitted to KSeF on schedule. ID: ${ksefNumber}`,
                  date: new Date().toLocaleString()
                });
              }
            } else {
              newGeneratedInvoice.history.push({
                action: 'FA(3) XML prepared; awaiting live KSeF transmission.',
                date: new Date().toLocaleString()
              });
            }
          } catch (ksefErr) {
            newGeneratedInvoice.ksefStatus = 'failed';
            newGeneratedInvoice.ksefError = ksefErr.message;
            console.error(`[cyclicScheduler] KSeF auto-send/XML failed for ${newInvoiceNumber}:`, ksefErr.message);
          }
        }

        createdInvoices.push(newGeneratedInvoice);
        appendedInvoices.push(newGeneratedInvoice);
        inv.recurringConfig.lastGeneratedMonth = genKey;
        generatedUpdates.set(inv.invoiceNumber, genKey);
        console.log(`[cyclicScheduler] Auto-generated cyclic invoice ${newInvoiceNumber} for ${buyerName}${ksefNumber ? ` [KSeF: ${ksefNumber}]` : ''}`);

        // Email to User
        if (hasSmtp) {
          const recipient = settings.smtpFrom || settings.companyEmail || settings.smtpUser;
          const confirmSubject = `[The Accountant] Cyclic invoice ${newInvoiceNumber} issued for ${buyerName}`;
          const ksefMsg = ksefNumber ? `\n\nOfficial KSeF Reference Number: ${ksefNumber}\nStatus: Transmitted to Krajowy System e-Faktur.` : '';
          const confirmBody = `Hello,\n\nCyclic invoice ${newInvoiceNumber} in the amount of ${amount} ${currency} for ${buyerName} was successfully generated and recorded in your ledger.${ksefMsg}\n\nBest regards,\nThe Accountant`;

          try {
            await sendMail({
              smtp: settings,
              to: recipient,
              subject: confirmSubject,
              body: confirmBody,
              allowEnvFallback: false
            });
          } catch (mailErr) {
            console.error(`[cyclicScheduler] Failed to send generation confirmation to user:`, mailErr);
          }

          // Auto-email to Client if requested
          if (inv.recurringConfig.autoEmail && inv.buyer?.email) {
            const { subject: clientSubject, body: clientBody } = buildInvoiceEmail('cyclic', newGeneratedInvoice, settings);
            try {
              await sendMail({
                smtp: settings,
                to: inv.buyer.email,
                bcc: settings.smtpBcc || settings.companyEmail || '',
                subject: clientSubject,
                body: clientBody
              });
              console.log(`[cyclicScheduler] Auto-sent invoice email to client: ${maskId(inv.buyer.email, 'client')}`);
              const stamp = `${todayYmd} ${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`;
              newGeneratedInvoice.emailSentDate = stamp;
            } catch (clientErr) {
              console.error(`[cyclicScheduler] Failed to email client:`, clientErr);
            }
          }
        }
      }
    }
  }

  if (noticeUpdates.size > 0 || generatedUpdates.size > 0 || appendedInvoices.length > 0) {
    patchEncryptedJsonFile(createdInvoicesPath, [], (latest) => {
      const list = Array.isArray(latest) ? [...latest] : [];
      const updatedList = list.map((item) => {
        if (!item?.invoiceNumber || !item?.recurringConfig) return item;
        const nKey = noticeUpdates.get(item.invoiceNumber);
        const gKey = generatedUpdates.get(item.invoiceNumber);
        if (!nKey && !gKey) return item;
        return {
          ...item,
          recurringConfig: {
            ...item.recurringConfig,
            ...(nKey ? { lastNoticeMonth: nKey } : {}),
            ...(gKey ? { lastGeneratedMonth: gKey } : {})
          }
        };
      });
      const existingNums = new Set(updatedList.map(x => x?.invoiceNumber).filter(Boolean));
      for (const genInv of appendedInvoices) {
        if (!existingNums.has(genInv.invoiceNumber)) {
          updatedList.push(genInv);
        }
      }
      return updatedList;
    });
  }
}

export async function runDailyCheck() {
  const usersPath = path.join(__dirname, 'users.json');
  if (!fs.existsSync(usersPath)) return;

  try {
    const users = readEncryptedJsonFile(usersPath, {});
    for (const username of Object.keys(users)) {
      console.log(`[taxScheduler] Checking tax alerts for ${maskId(username)}`);
      await checkTaxAlertsForUser(username);
      console.log(`[cyclicScheduler] Checking cyclic invoices for ${maskId(username)}`);
      await checkCyclicInvoicesForUser(username);
    }
  } catch (err) {
    console.error('[taxScheduler] Error in daily scheduler check:', err);
  }
}

export async function sendTestAlert(username, testSettings) {
  const todayParts = getWarsawDateParts(new Date());
  const currentYear = todayParts.year;
  const currentMonthNum = todayParts.month;

  const yearData = calculateSettlementDataForYear(username, testSettings, currentYear);
  
  // Only look at past and current months, NEVER future months
  const pastAndCurrentMonths = yearData.filter(d => {
    const [y, m] = d.monthStr.split('-').map(Number);
    if (y < currentYear) return true;
    return m <= currentMonthNum;
  });

  // Find the most recent active month (with revenue, costs, pit, or vat to pay)
  let targetMonthData = pastAndCurrentMonths.slice().reverse().find(d => d.revenue > 0 || d.costs > 0 || d.pit > 0 || d.vatToPay > 0);
  if (!targetMonthData) {
    targetMonthData = pastAndCurrentMonths[pastAndCurrentMonths.length - 1];
  }

  const targetMonthStrResolved = targetMonthData.monthStr;
  const [y, m] = targetMonthStrResolved.split('-').map(Number);

  const pitZusDeadlineYmd = getAdjustedDeadlineYmd(y, m, 20);
  const vatDeadlineYmd = getAdjustedDeadlineYmd(y, m, 25);

  const lang = testSettings.language || 'en';
  const monthName = lang === 'pl' ? targetMonthData.namePl : targetMonthData.nameEn;

  const companyName = testSettings.companyName || 'Your Company';
  const nip = testSettings.nip || '';
  const taxMicroaccount = testSettings.taxMicroaccount || 'Not Configured (Go to Settings)';
  const zusAccount = testSettings.zusAccount || 'Not Configured (Go to Settings)';

  const pitTaxName = testSettings.taxScheme === 'ryczalt' 
    ? 'RYCZAŁT' 
    : (testSettings.taxScheme === 'flat' ? 'PIT (Flat/Liniowy)' : 'PIT (Scale/Skala)');

  const formattedPitDeadline = formatYmdLocale(pitZusDeadlineYmd, lang);
  const formattedVatDeadline = formatYmdLocale(vatDeadlineYmd, lang);
  const formattedZusDeadline = formatYmdLocale(pitZusDeadlineYmd, lang);

  // Check actual payment status of the target month (same baseline + paidStatus logic as Dashboard)
  const nowDate = new Date();
  const isPaid = (type, amount = 0) => isObligationSettled(targetMonthStrResolved, type, testSettings, { amount, now: nowDate });

  const isZusPaid = targetMonthData.zus <= 0 || isPaid('zus', targetMonthData.zus) || (isPaid('zusSocial', targetMonthData.zus) && isPaid('zusHealth', targetMonthData.zus));
  const isPitPaid = targetMonthData.pit <= 0 || isPaid('pit', targetMonthData.pit);
  const isVatPaid = targetMonthData.vatToPay <= 0 || isPaid('vat', targetMonthData.vatToPay);

  const htmlContent = buildUnifiedHtmlEmail({
    companyName,
    nip,
    monthName,
    year: y,
    revenue: targetMonthData.revenue,
    cumulativeRevenue: targetMonthData.cumulativeRevenue,
    costs: targetMonthData.costs,
    cumulativeCosts: targetMonthData.cumulativeCosts,
    incomeInMonth: round2(targetMonthData.revenue - targetMonthData.costs),
    cumulativeIncome: round2(targetMonthData.cumulativeRevenue - targetMonthData.cumulativeCosts),
    vatRefund: targetMonthData.vatRefund,
    vatToPay: targetMonthData.vatToPay,
    pitTaxName,
    pitAmount: targetMonthData.pit,
    isPitPaid,
    pitDeadline: formattedPitDeadline,
    vatAmount: targetMonthData.vatToPay,
    isVatPaid,
    vatDeadline: formattedVatDeadline,
    zusAmount: round2(targetMonthData.zus),
    isZusPaid,
    zusDeadline: formattedZusDeadline,
    zusAccount,
    taxMicroaccount,
    settings: testSettings
  });

  const recipient = testSettings.smtpFrom || testSettings.companyEmail || testSettings.smtpUser;
  let subject = '';

  if (lang === 'pl') {
    subject = `[The Accountant] Testowe Zestawienie podatkowe: ${monthName} ${y}`;
  } else {
    subject = `[The Accountant] Test Tax Statement Email: ${monthName} ${y}`;
  }

  await sendMail({
    smtp: testSettings,
    to: recipient,
    subject,
    html: htmlContent
  });
}

export async function sendTestCyclicNotice(username, testSettings) {
  const companyName = testSettings.companyName || 'Your Company';
  let buyerName = 'Przykładowy Kontrahent B2B Sp. z o.o.';
  let invoiceAmount = 10000;
  let currency = 'PLN';
  try {
    const createdInvoicesPath = path.join(__dirname, `created_invoices_${username}.json`);
    if (fs.existsSync(createdInvoicesPath)) {
      const list = readEncryptedJsonFile(createdInvoicesPath, []) || [];
      const rec = Array.isArray(list) ? (list.find(x => x.isRecurring) || list[0]) : null;
      if (rec) {
        buyerName = rec.buyer?.name || rec.buyerName || buyerName;
        invoiceAmount = Number(rec.summary?.gross || rec.grossAmount || invoiceAmount);
        currency = rec.currency || currency;
      }
    }
  } catch (_) {}
  const scheduledDate = addDaysToYmd(getWarsawDateParts(new Date()).ymd, 1);
  const [yStr, mStr] = scheduledDate.split('-');
  const invoiceNumber = `1/${mStr}/${yStr}`;

  const recipient = testSettings.smtpFrom || testSettings.companyEmail || testSettings.smtpUser;
  const subject = `[The Accountant] Notice: Cyclic invoice scheduled for tomorrow for ${buyerName}`;
  const html = buildCyclicNoticeEmail({
    companyName,
    buyerName,
    invoiceAmount,
    currency,
    scheduledDate,
    invoiceNumber,
    settings: testSettings
  });

  await sendMail({
    smtp: testSettings,
    to: recipient,
    subject,
    html
  });
}

export { calculateSettlementDataForYear };
