import { getSalesVatPeriodDate } from '../utils/ksefUtils';
import React, { useState, useEffect } from 'react';
import DocumentViewer from './DocumentViewer';
import { docPaymentStatus } from '../utils/docPeriods';
import { toast } from 'sonner';
import { Wallet, TrendingUp, Calendar, ClipboardList, ShieldCheck, Eye, Building2, RefreshCw, Download, FilePlus, Receipt, Sparkles, FileText, WifiOff, ChevronLeft, ChevronRight } from 'lucide-react';
import { getZusScheme, computePriorDecemberSeed, createHealthIncomeTracker, computeMonthlyZusBreakdown, getStatutoryParams, SCALE_THRESHOLD, SCALE_BASE_TAX, SCALE_ANNUAL_REDUCTION, getEffectiveExpenseTaxAmounts, getPitRevenueDateYmd, getPitExpenseDateYmd, isSocialExemptForMonth, isWakacjeSkladkoweForMonth } from '../utils/taxCalculator';
import { exportMonthAccountantZip } from '../utils/accountantExport';
import TaxTransferSlipModal from './TaxTransferSlipModal';
import { computeYearVatSchedule } from '../utils/jpkGenerator';
import IconDockTabs from './IconDockTabs';
import { t } from '../utils/translations';
import { API_BASE_URL } from '../utils/config';
import InfoTooltip from './InfoTooltip';
import FinancialHealthCard from './FinancialHealthCard';
import TaxDistributionDonut from './TaxDistributionDonut';
import { getObligationSettlementState, canManuallyVerifyPeriod, buildUnmarkedPaidStatus } from '../utils/taxBaseline';
import { withViewTransition } from '../utils/viewTransition';
import { formatPLN } from '../utils/formatMoney';

// Shared month switcher (UI_GUIDELINES §2: period-selector-pill)
function MonthPill({ months, value, onSelect, lang, year }) {
  const i = months.findIndex(m => m.monthStr === value);
  const cur = months[i];
  return (
    <div className="period-selector-pill">
      <button type="button" disabled={i <= 0} onClick={() => withViewTransition(() => onSelect(months[i - 1]))} aria-label={lang === 'pl' ? 'Poprzedni miesiąc' : 'Previous month'}><ChevronLeft size={18} /></button>
      <span className="dv-period-label">{cur ? `${lang === 'pl' ? cur.monthNamePl : cur.monthName} ${year}` : '—'}</span>
      <button type="button" disabled={i < 0 || i >= months.length - 1} onClick={() => withViewTransition(() => onSelect(months[i + 1]))} aria-label={lang === 'pl' ? 'Następny miesiąc' : 'Next month'}><ChevronRight size={18} /></button>
    </div>
  );
}

const currencyOrder = { 'PLN': 1, 'EUR': 2, 'GBP': 3, 'USD': 4 };
const sortCurrencies = (arr) => {
  return [...arr].sort((a, b) => {
    const orderA = currencyOrder[a] || 99;
    const orderB = currencyOrder[b] || 99;
    if (orderA !== orderB) return orderA - orderB;
    return a.localeCompare(b);
  });
};

const normalizeDateToYmd = (dStr) => {
  if (!dStr) return '';
  const clean = String(dStr).trim().split('T')[0].split(' ')[0].replace(/[/.]/g, '-');
  const p = clean.split('-');
  if (p.length === 3) {
    if (p[0].length === 4) return clean; // YYYY-MM-DD
    if (p[2].length === 4) return `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`; // DD-MM-YYYY -> YYYY-MM-DD
  }
  return clean;
};

const getDeadlineDate = (monthStr, targetDay) => {
  if (!monthStr) return '';
  const [year, month] = monthStr.split('-').map(Number);

  // Target month is the next month
  let nextMonth = month + 1;
  let nextYear = year;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  }

  // Polish public non-working day checker (Art. 12 § 5 Ordynacji Podatkowej)
  const isPolishNonWorkingDay = (d) => {
    const dayOfWeek = d.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) return true; // Sunday or Saturday

    const pad = (n) => String(n).padStart(2, '0');
    const mmdd = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const yyyymmdd = `${d.getFullYear()}-${mmdd}`;

    // Fixed Polish public holidays
    const fixedHolidays = ['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-25', '12-26'];
    if (fixedHolidays.includes(mmdd)) return true;

    // Movable statutory holidays (Easter Monday, Corpus Christi) for active tax years
    const movableHolidays = [
      '2025-04-21', '2025-06-19',
      '2026-04-06', '2026-06-04',
      '2027-03-29', '2027-05-27'
    ];
    if (movableHolidays.includes(yyyymmdd)) return true;

    return false;
  };

  // Create Date object for targetDay of nextMonth
  const date = new Date(nextYear, nextMonth - 1, targetDay);

  // Under Art. 12 § 5 of Tax Ordinance: if deadline falls on Saturday, Sunday or statutory holiday,
  // shift to next working day.
  while (isPolishNonWorkingDay(date)) {
    date.setDate(date.getDate() + 1);
  }

  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();

  return `${d}-${m}-${y}`;
};

export default function Dashboard({
  invoices = [],
  expenses = [],
  settings = {},
  isOnline = true,
  onSync: _onSync,
  onSaveSettings,
  ksefSyncStatus,
  onKsefSync,
  onOpenKsefConnect,
  onTogglePayment: _onTogglePayment,
  onToggleExpensePayment: _onToggleExpensePayment,
  onUpdateExpense: _onUpdateExpense,
  onUpdateInvoice: _onUpdateInvoice,
  onIssueForBuyer: _onIssueForBuyer,
  themeToggle,
  onNavigate,
  navigationTarget = null,
  clientAccountant = null,
  clientClosing = null,
  onRefreshAccountantState = null
}) {
  const safeSettings = settings || {};
  const lang = safeSettings?.language || 'en';
  const showToast = (msg, type = 'success') => (type === 'error' ? toast.error(msg) : toast.success(msg));
  const [, setLocalIp] = useState('127.0.0.1');
  // Dashboard always opens on Settlement Summary unless a nav link asks for the ledger.
  const [dashboardMode, setDashboardMode] = useState(() => navigationTarget?.mode || 'settlement'); // 'settlement' or 'ledger'

  useEffect(() => {
    if (navigationTarget?.mode) {
      setDashboardMode(navigationTarget.mode);
    }
  }, [navigationTarget]);

  const [activeSubTab, setActiveSubTab] = useState(() => {
    try {
      return localStorage.getItem('polish_accountant_dashboard_subtab') || 'overview';
    } catch {
      return 'overview';
    }
  }); // 'overview' | 'monthly' | 'health' | 'reconcile'

  useEffect(() => {
    try {
      localStorage.setItem('polish_accountant_dashboard_subtab', activeSubTab);
    } catch { }
  }, [activeSubTab]);

  const [activeYear] = useState(() => new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [inspectingMonth, setInspectingMonth] = useState(null);
  const [selectedInvoice, setSelectedInvoice] = useState(null);

  // Sales then costs for a month, in the shape the shared DocumentViewer expects
  const buildInspectorItems = (monthStr) => {
    if (!monthStr) return [];
    const salesLabel = lang === 'pl' ? 'Sprzedaż' : 'Sales';
    const costsLabel = lang === 'pl' ? 'Koszty' : 'Costs';
    const sales = invoices
      .filter(inv => normalizeDateToYmd(inv.saleDate || inv.issueDate).startsWith(monthStr))
      .map((inv, idx) => {
        const key = `inv:${inv.id || inv.invoiceNumber || idx}`;
        return {
          key, group: salesLabel,
          title: inv.invoiceNumber || (lang === 'pl' ? 'Faktura sprzedaży' : 'Sales invoice'),
          subtitle: inv.buyer?.name || inv.buyerName || '',
          amount: formatPLN(inv.summaryPln?.gross ?? inv.summary?.gross ?? 0),
          date: inv.saleDate || inv.issueDate,
          status: docPaymentStatus(inv, lang),
          doc: { ...inv, type: 'invoice', _docKey: key }
        };
      });
    const costs = expenses
      .filter(exp => normalizeDateToYmd(exp.issueDate).startsWith(monthStr))
      .map((exp, idx) => {
        const key = `exp:${exp.id || exp.invoiceNumber || exp.filename || idx}`;
        return {
          key, group: costsLabel,
          title: exp.invoiceNumber || exp.filename || (lang === 'pl' ? 'Faktura kosztowa' : 'Cost invoice'),
          subtitle: exp.seller?.name || exp.sellerName || '',
          amount: formatPLN(exp.grossAmountPln || exp.grossAmount || 0),
          date: exp.issueDate,
          status: docPaymentStatus(exp, lang),
          doc: { ...exp, type: 'expense', _docKey: key }
        };
      });
    return [...sales, ...costs];
  };

  const selectMonthAndSyncInspector = (d, { forceInspect = false } = {}) => {
    if (!d) return;
    setSelectedMonth(d);
    if (forceInspect || inspectingMonth) {
      setInspectingMonth(d);
      setSelectedInvoice(buildInspectorItems(d.monthStr)[0]?.doc || null);
    }
  };

  const [taxPaymentModal, setTaxPaymentModal] = useState(null); // { type, title, amount, monthStr }
  const [taxPaymentDate, setTaxPaymentDate] = useState('');
  const [showPaidDetails, setShowPaidDetails] = useState(false);
  const [nbpRates, setNbpRates] = useState({ EUR: null, USD: null, GBP: null, effectiveDate: '', tableNo: '' });
  const [loadingRates, setLoadingRates] = useState(false);

  const fetchNbpRates = () => {
    setLoadingRates(true);
    fetch(`${API_BASE_URL}/api/rates`)
      .then(res => res.json())
      .then(data => {
        if (data?.rates) {
          setNbpRates({
            EUR: data.rates.EUR || null,
            USD: data.rates.USD || null,
            GBP: data.rates.GBP || null,
            effectiveDate: data.effectiveDate || '',
            tableNo: data.tableNo || ''
          });
        }
      })
      .catch(err => console.error('Failed to load live NBP rates in Dashboard:', err))
      .finally(() => setLoadingRates(false));
  };

  useEffect(() => {
    fetchNbpRates();
  }, []);

  useEffect(() => {
    if (taxPaymentModal) {
      const today = new Date();
      const d = String(today.getDate()).padStart(2, '0');
      const m = String(today.getMonth() + 1).padStart(2, '0');
      const y = today.getFullYear();
      setTaxPaymentDate(`${d}-${m}-${y}`);
    }
  }, [taxPaymentModal]);

  const handleRegisterTaxPayment = () => {
    if (!taxPaymentDate || !taxPaymentModal) return;

    const normalizedDate = normalizeDateToYmd(taxPaymentDate);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const timestamp = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    let updatedStatus = {};
    if (taxPaymentModal.type === 'zus') {
      const prevEntry = { ...(settings?.paidStatus?.[taxPaymentModal.monthStr] || {}) };
      delete prevEntry.zus_explicitUnpaid;
      updatedStatus = {
        ...settings?.paidStatus,
        [taxPaymentModal.monthStr]: {
          ...prevEntry,
          zus: normalizedDate,
          zusSocial: normalizedDate,
          zusHealth: normalizedDate,
          zus_timestamp: timestamp,
          zusSocial_timestamp: timestamp,
          zusHealth_timestamp: timestamp
        }
      };
    } else {
      const prevEntry = { ...(settings?.paidStatus?.[taxPaymentModal.monthStr] || {}) };
      delete prevEntry[`${taxPaymentModal.type}_explicitUnpaid`];
      updatedStatus = {
        ...settings?.paidStatus,
        [taxPaymentModal.monthStr]: {
          ...prevEntry,
          [taxPaymentModal.type]: normalizedDate,
          [`${taxPaymentModal.type}_timestamp`]: timestamp
        }
      };
    }

    onSaveSettings({
      ...settings,
      paidStatus: updatedStatus
    });
    toast.success(lang === 'pl' ? `Płatność zarejestrowana (${taxPaymentDate})` : `Payment registered (${taxPaymentDate})`);
    setTaxPaymentModal(null);
  };

  const handleUnmarkTaxPayment = (monthStr, type) => {
    if (!canManuallyVerifyPeriod(monthStr, settings)) return;
    const updatedStatus = buildUnmarkedPaidStatus(settings?.paidStatus || {}, monthStr, type);
    onSaveSettings({
      ...settings,
      paidStatus: updatedStatus
    });
    toast.info(
      lang === 'pl'
        ? `Otwarto ponownie do weryfikacji (${monthStr})`
        : `Re-opened obligation for manual verification (${monthStr})`
    );
  };

  // Get Local IP from backend
  useEffect(() => {
    fetch(`${API_BASE_URL}/api/ip`)
      .then(res => res.json())
      .then(data => {
        if (data.ip) setLocalIp(data.ip);
      })
      .catch(err => console.error('Failed to get host IP:', err));
  }, []);


  const formatCurrency = (val, currency) => {
    if (!currency || currency === 'PLN') return formatPLN(val);
    const num = Number(val);
    try {
      return new Intl.NumberFormat('pl-PL', { style: 'currency', currency }).format(Number.isFinite(num) ? num : 0);
    } catch {
      return `${(Number.isFinite(num) ? num : 0).toFixed(2)} ${currency}`;
    }
  };

  const monthsList = [
    { num: 1, id: '01', nameEn: 'January', nameEnShort: 'Jan', namePl: 'Styczeń', namePlShort: 'I' },
    { num: 2, id: '02', nameEn: 'February', nameEnShort: 'Feb', namePl: 'Luty', namePlShort: 'II' },
    { num: 3, id: '03', nameEn: 'March', nameEnShort: 'Mar', namePl: 'Marzec', namePlShort: 'III' },
    { num: 4, id: '04', nameEn: 'April', nameEnShort: 'Apr', namePl: 'Kwiecień', namePlShort: 'IV' },
    { num: 5, id: '05', nameEn: 'May', nameEnShort: 'May', namePl: 'Maj', namePlShort: 'V' },
    { num: 6, id: '06', nameEn: 'June', nameEnShort: 'Jun', namePl: 'Czerwiec', namePlShort: 'VI' },
    { num: 7, id: '07', nameEn: 'July', nameEnShort: 'Jul', namePl: 'Lipiec', namePlShort: 'VII' },
    { num: 8, id: '08', nameEn: 'August', nameEnShort: 'Aug', namePl: 'Sierpień', namePlShort: 'VIII' },
    { num: 9, id: '09', nameEn: 'September', nameEnShort: 'Sep', namePl: 'Wrzesień', namePlShort: 'IX' },
    { num: 10, id: '10', nameEn: 'October', nameEnShort: 'Oct', namePl: 'Październik', namePlShort: 'X' },
    { num: 11, id: '11', nameEn: 'November', nameEnShort: 'Nov', namePl: 'Listopad', namePlShort: 'XI' },
    { num: 12, id: '12', nameEn: 'December', nameEnShort: 'Dec', namePl: 'Grudzień', namePlShort: 'XII' }
  ];

  // --- MAPPING 1: OPERATIONAL LEDGER (grouped by Sale/Delivery Date, matching accountant logic) ---
  const calculateLedgerData = () => {
    let cumulativeProfitPln = 0;
    let cumulativeVatPln = 0;
    // Per-currency running accumulators for profit and VAT
    const cumulativeProfitByCur = {};
    const cumulativeVatByCur = {};
    const seenCurrencies = new Set(['PLN']);

    return monthsList.map(month => {
      const monthStr = `${activeYear}-${month.id}`;

      // Group sales by VAT tax point (sale date, same rule as JPK_V7) so ledger months match the filed taxes.
      const monthInvoices = invoices.filter(inv => {
        const ledgerDate = normalizeDateToYmd(getSalesVatPeriodDate(inv));
        return ledgerDate.startsWith(monthStr);
      });
      const monthExpenses = expenses.filter(exp => normalizeDateToYmd(exp.issueDate).startsWith(monthStr));

      // Group Sales by Currency
      const salesByCur = {};
      monthInvoices.forEach(inv => {
        const cur = inv.currency || 'PLN';
        if (!salesByCur[cur]) salesByCur[cur] = { net: 0, vat: 0, gross: 0, netPln: 0, vatPln: 0 };
        salesByCur[cur].net += inv.summary?.net || 0;
        salesByCur[cur].vat += inv.summary?.vat || 0;
        salesByCur[cur].gross += inv.summary?.gross || 0;
        salesByCur[cur].netPln += inv.summaryPln?.net || inv.summary?.net || 0;
        salesByCur[cur].vatPln += inv.summaryPln?.vat || inv.summary?.vat || 0;
      });

      // Group Costs by Currency
      const costsByCur = {};
      monthExpenses.forEach(exp => {
        const cur = (exp.currency || 'PLN').toUpperCase();
        if (!costsByCur[cur]) costsByCur[cur] = { net: 0, vat: 0, gross: 0, netPln: 0, vatPln: 0 };
        const origNet = exp.originalNet ?? exp.netAmount ?? 0;
        const origVat = exp.originalVat !== undefined ? exp.originalVat : (exp.vatAmount || 0);
        const origGross = exp.originalGross ?? exp.grossAmount ?? 0;
        const needsPlnConv = cur !== 'PLN' && (exp.exchangeRate === 1 || (!exp.exchangeRate && Math.abs((exp.netAmount || 0) - origNet) < 0.005));
        const convRate = needsPlnConv ? (Number(nbpRates[cur]) || (cur === 'GBP' ? 5.12 : cur === 'EUR' ? 4.31 : cur === 'USD' ? 4.02 : 1)) : 1;
        costsByCur[cur].net += origNet;
        costsByCur[cur].vat += origVat;
        costsByCur[cur].gross += origGross;
        costsByCur[cur].netPln += needsPlnConv ? origNet * convRate : (exp.netAmount || 0);
        costsByCur[cur].vatPln += needsPlnConv ? origVat * convRate : (exp.vatAmount || 0);
      });

      // Get all active currencies for this month
      const monthCurrencies = Array.from(new Set([
        ...Object.keys(salesByCur),
        ...Object.keys(costsByCur)
      ]));
      monthCurrencies.forEach(cur => seenCurrencies.add(cur));
      const sortedMonthCurrencies = sortCurrencies(Array.from(seenCurrencies));

      // Convert to display lines
      const salesLines = [];
      const costsLines = [];
      const profitLines = [];
      const vatLines = [];

      let monthNetSalesPln = 0;
      let monthVatSalesPln = 0;
      let monthNetCostsPln = 0;
      let monthVatCostsPln = 0;

      // Fill sales
      monthCurrencies.forEach(cur => {
        const s = salesByCur[cur];
        if (s) {
          salesLines.push({ value: s.net, currency: cur });
          monthNetSalesPln += s.netPln;
          monthVatSalesPln += s.vatPln;
        }
      });
      // Grouped sales VAT
      monthCurrencies.forEach(cur => {
        const s = salesByCur[cur];
        if (s) {
          salesLines.push({ value: s.vat, currency: cur, isVat: true });
        }
      });

      // Fill costs
      monthCurrencies.forEach(cur => {
        const c = costsByCur[cur];
        if (c) {
          costsLines.push({ value: c.net, currency: cur });
          monthNetCostsPln += c.netPln;
          monthVatCostsPln += c.vatPln;
        }
      });
      monthCurrencies.forEach(cur => {
        const c = costsByCur[cur];
        if (c) {
          costsLines.push({ value: c.vat, currency: cur, isVat: true });
        }
      });

      // Profit/Loss by currency and total
      sortedMonthCurrencies.forEach(cur => {
        const s = salesByCur[cur]?.net || 0;
        const c = costsByCur[cur]?.net || 0;
        const diff = s - c;
        profitLines.push({ value: diff, currency: cur });

        // Accumulate per-currency cumulative profit
        if (!cumulativeProfitByCur[cur]) cumulativeProfitByCur[cur] = 0;
        cumulativeProfitByCur[cur] += diff;
      });
      const monthProfitPln = monthNetSalesPln - monthNetCostsPln;
      cumulativeProfitPln += monthProfitPln;

      // VAT difference by currency and total
      sortedMonthCurrencies.forEach(cur => {
        const s = salesByCur[cur]?.vat || 0;
        const c = costsByCur[cur]?.vat || 0;
        const diff = c - s; // positive is credit (green), negative is liability (red)
        vatLines.push({ value: diff, currency: cur });

        // Accumulate per-currency cumulative VAT
        if (!cumulativeVatByCur[cur]) cumulativeVatByCur[cur] = 0;
        cumulativeVatByCur[cur] += diff;
      });
      const monthVatDiffPln = monthVatCostsPln - monthVatSalesPln;
      cumulativeVatPln += monthVatDiffPln;

      // Snapshot the cumulative per-currency maps for this month
      const cumulativeProfitSnapshot = { ...cumulativeProfitByCur };
      const cumulativeVatSnapshot = { ...cumulativeVatByCur };

      let displayMonthProfitPln = monthProfitPln;

      return {
        ...month,
        monthName: month.nameEn,
        monthNameShort: month.nameEnShort,
        monthNamePl: month.namePl,
        monthNamePlShort: month.namePlShort,
        monthStr,
        currencies: sortedMonthCurrencies,
        salesLines,
        salesNetPln: monthNetSalesPln,
        salesVatPln: monthVatSalesPln,
        costsLines,
        costsNetPln: monthNetCostsPln,
        costsVatPln: monthVatCostsPln,
        profitLines,
        profitPln: displayMonthProfitPln,
        cumulativeProfitPln: cumulativeProfitPln,
        cumulativeProfitByCur: cumulativeProfitSnapshot,
        vatLines,
        vatPln: monthVatDiffPln,
        cumulativeVatPln: cumulativeVatPln,
        cumulativeVatByCur: cumulativeVatSnapshot
      };
    });
  };

  // --- MAPPING 2: OFFICIAL SETTLEMENT SUMMARY (Year-aware 2025/2026 + M-1 health + Dec->Jan ZUS + Art. 14 ust. 1c / 14c PIT) ---
  const calculateSettlementData = () => {
    const yearParams = getStatutoryParams(activeYear);
    const isVatExemptTaxpayer = settings?.vatStatus === 'exempt' || settings?.vatPayer === false;

    // Prior-year December seed (Dec health from Nov income; ryczałt tier on full prior-year revenue): shared helper
    const { decZus: prevDecZus, janHealthIncome } = computePriorDecemberSeed({ year: activeYear, invoices, expenses, settings });

    let cumulativeRevenue = 0;
    let cumulativeCosts = 0;
    let cumulativeIncome = 0;
    let previousPitPaid = 0;
    let cumulativeSocialPaid = 0;
    let cumulativeHealthPaid = 0;
    // VAT per month from the same JPK_V7 logic that is filed (receipt dates, KOR dates, quarterly V7K, P_39).
    const vatSchedule = isVatExemptTaxpayer ? [] : computeYearVatSchedule({ year: activeYear, invoices, expenses, settings });
    const monthlySocialDue = { 0: prevDecZus.social.total };
    const monthlyHealthDue = { 0: prevDecZus.health };
    let prevMonthIncomeForHealth = janHealthIncome;
    const healthIncomeOf = createHealthIncomeTracker();

    return monthsList.map(month => {
      const monthStr = `${activeYear}-${month.id}`;

      const pitInvoices = invoices.filter(inv => {
        const d = getPitRevenueDateYmd(inv, settings, `${monthStr}-28`);
        return d && d.startsWith(monthStr);
      });
      const pitExpenses = expenses.filter(exp => {
        const d = getPitExpenseDateYmd(exp, settings);
        return d && d.startsWith(monthStr);
      });

      const revenue = pitInvoices.reduce((sum, inv) => sum + (inv.summaryPln?.net || inv.summary?.net || 0), 0);

      const costs = pitExpenses.reduce((sum, exp) => sum + getEffectiveExpenseTaxAmounts(exp, settings).netPln, 0);

      cumulativeRevenue += revenue;
      cumulativeCosts += costs;

      const vatRow = vatSchedule[month.num - 1] || { vatToPay: 0, vatRefund: 0, vatDiff: 0 };
      const vatToPay = vatRow.vatToPay;
      const vatRefund = vatRow.vatRefund;

      const displayIncomeInMonth = revenue - costs;
      const displayVatToPay = vatToPay;
      const displayVatRefund = vatRefund;
      let displayPit = 0;

      // M-1 cash-paid ZUS (January deducts December of prior year paid in January: P1-12)
      const socialPaidInMonth = monthlySocialDue[month.num - 1] || 0;
      const healthPaidInMonth = monthlyHealthDue[month.num - 1] || 0;

      cumulativeSocialPaid += socialPaidInMonth;
      cumulativeHealthPaid += healthPaidInMonth;

      const zusBreakdown = computeMonthlyZusBreakdown({
        settings,
        year: activeYear,
        month: month.num,
        prevMonthIncomeForHealth,
        cumulativeYtdRevenue: cumulativeRevenue,
        cumulativeYtdSocialPaid: cumulativeSocialPaid
      });
      const socialPremium = zusBreakdown.social.total;
      const healthPremium = zusBreakdown.health;
      const displayZus = zusBreakdown.total;
      const isBusinessActiveThisMonth = zusBreakdown.isActive;

      monthlySocialDue[month.num] = socialPremium;
      monthlyHealthDue[month.num] = healthPremium;
      // Current month's business income becomes next month's M-1 health base (Scale/Flat)
      prevMonthIncomeForHealth = healthIncomeOf(revenue - costs - socialPaidInMonth, revenue !== 0 || costs !== 0);

      // Cumulative Income calculations
      cumulativeIncome += (revenue - costs);

      // PIT advance
      if (settings?.taxScheme === 'scale') {
        const pitBaseYtd = Math.max(0, cumulativeRevenue - cumulativeCosts - cumulativeSocialPaid);
        const roundedBase = Math.round(pitBaseYtd);
        let taxYtd = 0;
        if (roundedBase <= SCALE_THRESHOLD) {
          taxYtd = Math.max(0, roundedBase * 0.12 - SCALE_ANNUAL_REDUCTION);
        } else {
          taxYtd = SCALE_BASE_TAX + (roundedBase - SCALE_THRESHOLD) * 0.32;
        }
        displayPit = Math.max(0, Math.round(taxYtd - previousPitPaid));
        previousPitPaid += displayPit;
      } else if (settings?.taxScheme === 'flat') {
        const deductibleHealth = Math.min(yearParams.flatTaxHealthCap, cumulativeHealthPaid);
        const pitBaseYtd = Math.max(0, cumulativeRevenue - cumulativeCosts - cumulativeSocialPaid - deductibleHealth);
        const roundedBase = Math.round(pitBaseYtd);
        const taxYtd = roundedBase * 0.19;
        displayPit = Math.max(0, Math.round(taxYtd - previousPitPaid));
        previousPitPaid += displayPit;
      } else {
        const deductibleHealth = cumulativeHealthPaid * 0.5;
        const pitBaseYtd = Math.max(0, cumulativeRevenue - cumulativeSocialPaid - deductibleHealth);
        const roundedBase = Math.round(pitBaseYtd);
        const taxYtd = Math.round(roundedBase * (settings?.ryczaltRate || 0.085));
        displayPit = Math.max(0, Math.round(taxYtd - previousPitPaid));
        previousPitPaid += displayPit;
      }

      const totalTaxes = displayVatToPay + displayPit;

      return {
        ...month,
        monthName: month.nameEn,
        monthNameShort: month.nameEnShort,
        monthNamePl: month.namePl,
        monthNamePlShort: month.namePlShort,
        monthStr,
        revenue: Math.round(revenue),
        costs: Math.round(costs),
        incomeInMonth: Math.round(displayIncomeInMonth),
        cumulativeRevenue: Math.round(cumulativeRevenue),
        cumulativeCosts: Math.round(cumulativeCosts),
        cumulativeIncome: Math.round(cumulativeIncome),
        vatToPay: Math.round(displayVatToPay),
        vatRefund: Math.round(displayVatRefund),
        pit: Math.round(displayPit),
        zus: displayZus,
        sickLeave: zusBreakdown.sickLeave,
        socialAmount: isBusinessActiveThisMonth ? Math.round(socialPremium * 100) / 100 : 0,
        healthAmount: isBusinessActiveThisMonth ? Math.round(healthPremium * 100) / 100 : 0,
        taxes: Math.round(totalTaxes),
        accounting: 0,
        net: Math.round(costs),
        vat: vatRow.vatDiff
      };
    });
  };

  const ledgerData = calculateLedgerData();
  const settlementData = calculateSettlementData();

  // Only show months up to the current month (for the active year), or all if viewing a past year
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1; // 1-indexed
  const maxVisibleMonth = activeYear < currentYear ? 12 : (activeYear === currentYear ? currentMonth : 0);

  // Filter: show a month if it is <= current month (for the active year), OR if it has activity (uploaded invoices/expenses)
  const activeMonthsLedger = ledgerData.filter((d, idx) => {
    const monthNum = idx + 1;
    return monthNum <= maxVisibleMonth || d.salesNetPln > 0 || d.costsNetPln > 0;
  });
  const activeMonthsSettlement = settlementData.filter((d, idx) => {
    const monthNum = idx + 1;
    return monthNum <= maxVisibleMonth || d.revenue > 0 || (d.costs && d.costs > 0);
  });

  // Table Totals
  const totalSettlementRevenue = activeMonthsSettlement.reduce((sum, d) => sum + d.revenue, 0);
  const totalSettlementCosts = activeMonthsSettlement.reduce((sum, d) => sum + (d.costs || 0), 0);
  const totalSettlementIncome = activeMonthsSettlement.reduce((sum, d) => sum + d.incomeInMonth, 0);
  const totalSettlementVatToPay = activeMonthsSettlement.reduce((sum, d) => sum + d.vatToPay, 0);
  const totalSettlementTaxes = activeMonthsSettlement.reduce((sum, d) => sum + d.taxes, 0);
  const totalSettlementPit = activeMonthsSettlement.reduce((sum, d) => sum + d.pit, 0);
  const totalSettlementZus = activeMonthsSettlement.reduce((sum, d) => sum + d.zus, 0);

  // ZUS Details card parameters (defaults to the period currently due for payment: month M-1 during month M)
  let defaultDueMonth = null;
  if (activeYear === currentYear && currentMonth > 1) {
    const dueMonthStr = `${activeYear}-${String(currentMonth - 1).padStart(2, '0')}`;
    defaultDueMonth = activeMonthsSettlement.find(d => d.monthStr === dueMonthStr);
  }
  const defaultZusMonth = defaultDueMonth || (activeMonthsSettlement.length > 0 ? activeMonthsSettlement[activeMonthsSettlement.length - 1] : null);
  const targetZusMonth = selectedMonth ? (activeMonthsSettlement.find(d => d.monthStr === selectedMonth.monthStr) || settlementData.find(d => d.monthStr === selectedMonth.monthStr)) : defaultZusMonth;
  const targetMonthStr = targetZusMonth ? `${targetZusMonth.monthStr}-01` : `${activeYear}-01-01`;
  const isExemptThisMonth = isSocialExemptForMonth(settings, targetMonthStr);
  const activeScheme = isExemptThisMonth ? 'start' : getZusScheme(settings?.openingDate, targetMonthStr, settings);
  const zusSum = totalSettlementZus;
  const taxesSum = totalSettlementPit;
  const otherCostsSum = totalSettlementCosts;
  const profitSum = Math.max(0, totalSettlementRevenue - totalSettlementCosts - totalSettlementPit - totalSettlementZus);
  const pieTotal = zusSum + taxesSum + profitSum + otherCostsSum;

  // Calculate accumulated health insurance specifically using unified monthly healthAmount
  let accumulatedHealthYtd = 0;
  activeMonthsSettlement.forEach(d => {
    accumulatedHealthYtd += Number(d.healthAmount || 0);
  });
  accumulatedHealthYtd = Math.round(accumulatedHealthYtd * 100) / 100;

  const renderMonthlyBarChartCard = () => (
    <div className="glass-panel" style={{ padding: '1.5rem', borderRadius: 'var(--radius-lg)', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <div>
        <h4 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
          {lang === 'pl' ? `Przychody, koszty i dochód w kolejnych miesiącach (${activeYear})` : `Revenue, costs and income by month (${activeYear})`}
        </h4>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.78rem', color: 'hsl(var(--text-muted))' }}>
          {lang === 'pl' ? 'Kliknij słupek miesiąca, aby podejrzeć rozliczenie.' : 'Click a month to inspect its settlement summary.'}
        </p>
      </div>

      {(() => {
        const romanMonths = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
        const maxVal = Math.max(1000, ...settlementData.map(d => Math.max(d.revenue || 0, d.costs || 0, Math.abs(d.incomeInMonth || 0))));
        const niceStep = Math.pow(10, Math.floor(Math.log10(maxVal))) / 2;
        const yMax = Math.ceil(maxVal / niceStep) * niceStep;
        const w = 640, h = 210, padL = 68, padR = 14, padT = 12, padB = 26;
        const plotW = w - padL - padR;
        const plotH = h - padT - padB;
        const groupW = plotW / 12;
        const barW = Math.max(5, Math.min(10, (groupW - 14) / 3));
        const ticks = [0, 0.25, 0.5, 0.75, 1];

        return (
          <svg className="month-chart" viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
            {ticks.map((t, i) => {
              const y = padT + plotH * (1 - t);
              const val = Math.round(yMax * t);
              return (
                <g key={i}>
                  <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="hsla(var(--text-primary) / 0.08)" strokeDasharray={t === 0 ? undefined : '3 3'} />
                  <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="9.5" fill="hsl(var(--text-muted))">
                    {new Intl.NumberFormat(lang === 'pl' ? 'pl-PL' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(val)} zł
                  </text>
                </g>
              );
            })}
            {settlementData.map((d, idx) => {
              const gx = padL + idx * groupW + groupW / 2;
              const revH = d.revenue > 0 ? Math.max(3, (d.revenue / yMax) * plotH) : 0;
              const costH = (d.costs || 0) > 0 ? Math.max(3, ((d.costs || 0) / yMax) * plotH) : 0;
              const inc = d.incomeInMonth || 0;
              const incH = inc !== 0 ? Math.max(3, (Math.abs(inc) / yMax) * plotH) : 0;
              const incColor = inc >= 0 ? '#22c55e' : '#ef4444';
              const tip = `${d.monthName}: ${lang === 'pl' ? 'Przychód' : 'Rev'} ${formatPLN(d.revenue)}, ${lang === 'pl' ? 'Koszty' : 'Cost'} ${formatPLN(d.costs || 0)}, ${lang === 'pl' ? 'Dochód' : 'Income'} ${formatPLN(inc)}`;
              return (
                <g key={d.monthStr} onClick={() => selectMonthAndSyncInspector(d)} style={{ cursor: 'pointer' }}>
                  <title>{tip}</title>
                  <rect x={gx - barW * 1.65} y={padT + plotH - revH} width={barW} height={revH} rx="2" fill="#eab308" />
                  <rect x={gx - barW * 0.5} y={padT + plotH - costH} width={barW} height={costH} rx="2" fill="#3b82f6" />
                  <rect x={gx + barW * 0.65} y={padT + plotH - incH} width={barW} height={incH} rx="2" fill={incColor} />
                  <text x={gx} y={h - 6} textAnchor="middle" fontSize="10.5" fontWeight={600} fill="hsl(var(--text-secondary))">
                    {romanMonths[idx]}
                  </text>
                </g>
              );
            })}
          </svg>
        );
      })()}

      <div style={{ display: 'flex', gap: '1.15rem', justifyContent: 'center', fontSize: '0.78rem', fontWeight: 600, flexWrap: 'wrap' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: '9px', height: '9px', backgroundColor: '#eab308', borderRadius: '50%' }} /> {lang === 'pl' ? 'Przychody' : 'Revenue'}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: '9px', height: '9px', backgroundColor: '#3b82f6', borderRadius: '50%' }} /> {lang === 'pl' ? 'Koszty' : 'Costs'}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: '9px', height: '9px', backgroundColor: '#22c55e', borderRadius: '50%' }} /> {lang === 'pl' ? 'Zysk' : 'Profit'}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: '9px', height: '9px', backgroundColor: '#ef4444', borderRadius: '50%' }} /> {lang === 'pl' ? 'Strata' : 'Loss'}
        </span>
      </div>
    </div>
  );

  const renderCumulativeAreaChartCard = () => (
    <div className="glass-panel" style={{ padding: '1.5rem', borderRadius: 'var(--radius-lg)', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <div>
        <h4 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
          {lang === 'pl' ? `Narastające przychody, koszty i dochód (${activeYear})` : `Cumulative revenue, costs and income (${activeYear})`}
        </h4>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.78rem', color: 'hsl(var(--text-muted))' }}>
          {lang === 'pl' ? 'Przebieg narastający od stycznia do bieżącego miesiąca.' : 'Year-to-date cumulative trajectory across active months.'}
        </p>
      </div>

      {(() => {
        const romanMonths = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
        const visiblePoints = settlementData.filter((d, idx) => (idx + 1) <= Math.max(1, maxVisibleMonth) || d.revenue > 0 || (d.costs || 0) > 0);
        const maxCum = Math.max(1000, ...visiblePoints.map(d => Math.max(d.cumulativeRevenue || 0, d.cumulativeCosts || 0, d.cumulativeIncome || 0)));
        const niceStep = Math.pow(10, Math.floor(Math.log10(maxCum))) / 2;
        const yMax = Math.ceil(maxCum / niceStep) * niceStep;
        const w = 640, h = 210, padL = 68, padR = 14, padT = 12, padB = 26;
        const plotW = w - padL - padR;
        const plotH = h - padT - padB;
        const xAt = (idx) => padL + (idx / 11) * plotW;
        const yAt = (val) => padT + plotH - (Math.max(0, val) / yMax) * plotH;
        const toPath = (pts) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');

        const revPts = visiblePoints.map((d, i) => [xAt(i), yAt(d.cumulativeRevenue || 0)]);
        const costPts = visiblePoints.map((d, i) => [xAt(i), yAt(d.cumulativeCosts || 0)]);
        const incPts = visiblePoints.map((d, i) => [xAt(i), yAt(d.cumulativeIncome || 0)]);
        const areaPath = incPts.length > 0
          ? `${toPath(incPts)} L ${incPts[incPts.length - 1][0].toFixed(1)} ${(padT + plotH).toFixed(1)} L ${incPts[0][0].toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
          : '';
        const ticks = [0, 0.25, 0.5, 0.75, 1];

        return (
          <svg className="month-chart" viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
            {ticks.map((t, i) => {
              const y = padT + plotH * (1 - t);
              const val = Math.round(yMax * t);
              return (
                <g key={i}>
                  <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="hsla(var(--text-primary) / 0.08)" strokeDasharray={t === 0 ? undefined : '3 3'} />
                  <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="9.5" fill="hsl(var(--text-muted))">
                    {new Intl.NumberFormat(lang === 'pl' ? 'pl-PL' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(val)} zł
                  </text>
                </g>
              );
            })}
            {areaPath && <path d={areaPath} fill="rgba(34, 197, 94, 0.16)" />}
            {revPts.length > 0 && <path d={toPath(revPts)} fill="none" stroke="#eab308" strokeWidth="2.2" strokeLinejoin="round" />}
            {costPts.length > 0 && <path d={toPath(costPts)} fill="none" stroke="#3b82f6" strokeWidth="2.2" strokeLinejoin="round" />}
            {incPts.length > 0 && <path d={toPath(incPts)} fill="none" stroke="#22c55e" strokeWidth="2" strokeDasharray="4 2" strokeLinejoin="round" />}
            {visiblePoints.map((d, i) => (
              <circle key={d.monthStr} cx={xAt(i)} cy={yAt(d.cumulativeRevenue || 0)} r="3.2" fill="#eab308">
                <title>{`${d.monthName}: ${lang === 'pl' ? 'Przychód' : 'Rev'} ${formatPLN(d.cumulativeRevenue)}, ${lang === 'pl' ? 'Koszty' : 'Cost'} ${formatPLN(d.cumulativeCosts)}, ${lang === 'pl' ? 'Dochód' : 'Income'} ${formatPLN(d.cumulativeIncome)}`}</title>
              </circle>
            ))}
            {romanMonths.map((rm, idx) => (
              <text key={rm} x={xAt(idx)} y={h - 6} textAnchor="middle" fontSize="10.5" fontWeight={600} fill="hsl(var(--text-secondary))">
                {rm}
              </text>
            ))}
          </svg>
        );
      })()}

      <div style={{ display: 'flex', gap: '1.15rem', justifyContent: 'center', fontSize: '0.78rem', fontWeight: 600, flexWrap: 'wrap' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: '9px', height: '9px', backgroundColor: '#eab308', borderRadius: '50%' }} /> {lang === 'pl' ? 'Przychody' : 'Revenue'}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: '9px', height: '9px', backgroundColor: '#3b82f6', borderRadius: '50%' }} /> {lang === 'pl' ? 'Koszty' : 'Costs'}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: '9px', height: '9px', backgroundColor: '#22c55e', borderRadius: '50%' }} /> {lang === 'pl' ? 'Dochód' : 'Income'}
        </span>
      </div>
    </div>
  );

  // Month accounting summary shown as a tab under the documents in the Inspect viewer.
  const renderMonthSummary = (d) => {
    if (!d) return null;
    const pl = lang === 'pl';
    const paidLabel = (kind, amount) => {
      const st = getObligationSettlementState(d.monthStr, kind, settings, { amount });
      if (!(amount > 0)) return '—';
      if (st.paidTimestamp) return `${pl ? 'Opłacono' : 'Paid'} ${st.paidTimestamp}`;
      if (st.isAssumedHistorical) return pl ? 'Zamknięte przed rejestracją' : 'Closed prior to signup';
      if (st.isExplicitPaid) return pl ? 'Opłacono' : 'Paid';
      return pl ? 'Do zapłaty' : 'Due';
    };
    const period = `${pl ? d.monthNamePl : d.monthName} ${activeYear}`;
    const card = { border: '1px solid hsl(var(--border-color) / 0.6)', borderRadius: 'var(--radius-md, 10px)', padding: '1rem', background: 'hsl(var(--bg-panel))', marginBottom: '1rem' };
    const h = { margin: '0 0 0.65rem', fontSize: '1rem', fontWeight: 700, color: 'hsl(var(--text-primary))' };
    const row = { display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.3rem 0', fontSize: '0.85rem' };
    const num = { fontVariantNumeric: 'tabular-nums', fontWeight: 600 };
    const taxName = settings?.taxScheme === 'ryczalt' ? 'RYCZAŁT' : (settings?.taxScheme === 'flat' ? 'PIT-36L' : 'PIT-36');
    const obligations = [
      { name: taxName, kind: 'pit', amount: d.pit || 0, due: getDeadlineDate(d.monthStr, 20) },
      { name: 'VAT-7', kind: 'vat', amount: d.vatToPay || 0, due: getDeadlineDate(d.monthStr, 25) }
    ];
    const table = (head, rows) => (
      <div className="table-container" style={{ margin: 0, overflowX: 'auto' }}>
        <table className="period-obligations-table is-auto" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
          <thead><tr>{head.map((t, i) => <th key={t} style={{ textAlign: i === 0 ? 'left' : 'right', padding: '0.5rem 0.75rem' }}>{t}</th>)}</tr></thead>
          <tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, i) => <td key={i} style={{ textAlign: i === 0 ? 'left' : 'right', padding: '0.5rem 0.75rem', ...(i === 1 ? num : {}) }}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
    return (
      <div style={{ maxWidth: 900, margin: '0 auto', color: 'hsl(var(--text-primary))' }}>
        <h3 style={{ ...h, fontSize: '1.15rem', marginBottom: '1rem' }}>{pl ? `Podsumowanie księgowe za ${period}` : `Accounting summary for ${period}`}</h3>
        <section style={card}>
          <h4 style={h}>{pl ? 'Wyniki firmy' : 'Company results'}</h4>
          <div style={row}><span>{pl ? 'Przychód z działalności' : 'Revenue from activities'}</span><span style={num}>{formatPLN(d.revenue)}</span></div>
          <div style={row}><span>{pl ? 'Koszty' : 'Operating costs'}</span><span style={num}>{d.costs > 0 ? formatPLN(d.costs) : '—'}</span></div>
          <div style={row}><span>{pl ? 'Dochód / strata' : 'Income / loss'}</span><span style={num}>{formatPLN(d.incomeInMonth)}</span></div>
          <div style={row}><span>{pl ? 'Różnica VAT do zapłaty' : 'VAT difference to pay'}</span><span style={num}>{formatPLN(d.vatToPay)}</span></div>
          <div style={row}><span>{pl ? 'Nadwyżka VAT do przeniesienia' : 'VAT excess to be transferred'}</span><span style={num}>{formatPLN(d.vatRefund)}</span></div>
        </section>
        <section style={card}>
          <h4 style={h}>{pl ? 'Podatki do zapłaty' : 'Tax amounts payable'}</h4>
          <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.5rem' }}>
            {pl ? 'Mikrorachunek podatkowy: ' : 'Tax microaccount: '}<span style={{ fontFamily: 'monospace' }}>{settings?.taxMicroaccount || (pl ? 'nieskonfigurowany (Ustawienia)' : 'not configured (Settings)')}</span>
          </div>
          {table(
            [pl ? 'Podatek' : 'Tax', pl ? 'Kwota' : 'Amount', pl ? 'Termin' : 'Payment term', pl ? 'Płatność' : 'Payment'],
            obligations.map(o => [o.name, formatPLN(o.amount), o.due, paidLabel(o.kind, o.amount)])
          )}
        </section>
        <section style={card}>
          <h4 style={h}>{pl ? 'Składki ZUS do zapłaty' : 'ZUS amounts to be paid'}</h4>
          <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.5rem' }}>
            {pl ? 'Rachunek ZUS: ' : 'ZUS account: '}<span style={{ fontFamily: 'monospace' }}>{settings?.zusAccount || (pl ? 'nieskonfigurowany (Ustawienia)' : 'not configured (Settings)')}</span>
          </div>
          {table(
            [pl ? 'Składka' : 'Insurance', pl ? 'Kwota' : 'Amount', pl ? 'Termin' : 'Payment due', pl ? 'Płatność' : 'Payment'],
            [
              [pl ? 'Społeczne' : 'Social', formatPLN(d.socialAmount || 0), getDeadlineDate(d.monthStr, 20), ''],
              [pl ? 'Zdrowotna' : 'Health', formatPLN(d.healthAmount || 0), getDeadlineDate(d.monthStr, 20), ''],
              [<strong key="t">{pl ? 'Razem' : 'Total'}</strong>, formatPLN(d.zus || 0), getDeadlineDate(d.monthStr, 20), paidLabel('zus', d.zus || 0)]
            ]
          )}
        </section>
      </div>
    );
  };

  // Yearly month-by-month table (Ledger > Monthly Detail).
  const renderYearTable = () => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
          <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.65rem', marginBottom: '0.25rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h3 style={{ fontSize: '1.2rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--text-primary))', fontWeight: 700 }}>
                  <ClipboardList style={{ color: 'hsl(var(--accent-info))' }} size={20} />
                  {lang === 'pl' ? `Podsumowanie zarządcze ${activeYear}` : `Executive Summary ${activeYear}`}
                </h3>
                <span style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
                  {lang === 'pl' ? 'Zintegrowane zestawienie miesięczne z wynikami, podatkami i ZUS.' : 'Unified monthly breakdown with financial results, taxes, and ZUS.'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                {targetZusMonth && (
                  <>
                    <MonthPill months={activeMonthsSettlement} value={targetZusMonth.monthStr} onSelect={setSelectedMonth} lang={lang} year={activeYear} />
                    <button
                      type="button"
                      className="btn btn-primary glow-primary"
                      style={{ padding: '0.35rem 0.85rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', border: 'none', fontWeight: 600 }}
                      onClick={() => exportMonthAccountantZip({ monthStr: targetZusMonth.monthStr, invoices, expenses, settings, lang, showToast })}
                    >
                      <Download size={14} /> {lang === 'pl' ? 'Paczka ZIP' : 'Accountant ZIP'}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="table-container" style={{ margin: 0, overflowX: 'auto' }}>
              <table className="period-obligations-table is-auto" style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '0.75rem 1rem' }}>{lang === 'pl' ? 'Miesiąc' : 'Month'}</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem 1rem' }}>{lang === 'pl' ? 'Przychód' : 'Revenue'}</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem 1rem' }}>{lang === 'pl' ? 'Koszty' : 'Costs'}</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem 1rem' }}>{lang === 'pl' ? 'Dochód' : 'Income'}</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem 1rem' }}>PIT</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem 1rem' }}>VAT</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem 1rem' }}>ZUS</th>
                    <th style={{ textAlign: 'right', padding: '0.75rem 1rem' }}>{lang === 'pl' ? 'Narastająco' : 'Cumulative'}</th>
                    <th className="no-print" style={{ textAlign: 'center', padding: '0.75rem 1rem' }}>{lang === 'pl' ? 'Akcje' : 'Details'}</th>
                  </tr>
                </thead>
                <tbody>
                  {activeMonthsSettlement.map((d, index) => {
                    const isSelected = targetZusMonth && targetZusMonth.monthStr === d.monthStr;
                    return (
                      <tr
                        key={index}
                        onClick={() => selectMonthAndSyncInspector(d)}
                        style={{
                          cursor: 'pointer',
                          backgroundColor: isSelected ? 'hsla(var(--accent-info) / 0.15)' : undefined,
                          transition: 'background-color 0.15s ease'
                        }}
                        title={lang === 'pl' ? `Kliknij, aby wyświetlić podatki i ZUS za ${d.monthNamePl}` : `Click to view Tax & ZUS details for ${d.monthName}`}
                      >
                        <td style={{ fontWeight: 600, color: isSelected ? 'hsl(var(--accent-info))' : 'inherit' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            {lang === 'pl' ? d.monthNamePl : d.monthName}
                            {isSelected && <span style={{ fontSize: '0.75rem', color: 'hsl(var(--accent-info))' }}>●</span>}
                          </div>
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>
                          {d.revenue > 0 ? formatPLN(d.revenue) : '—'}
                        </td>
                        <td style={{ textAlign: 'right', color: 'hsl(var(--text-muted))' }}>
                          {d.costs !== null && d.costs > 0 ? formatPLN(d.costs) : '—'}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: d.incomeInMonth > 0 ? 'hsl(var(--accent-success))' : (d.incomeInMonth < 0 ? 'hsl(var(--accent-danger))' : 'inherit') }}>
                          {d.incomeInMonth !== 0 ? formatPLN(d.incomeInMonth) : '0,00 zł'}
                        </td>
                        {(() => {
                          const pitSt = getObligationSettlementState(d.monthStr, 'pit', settings, { amount: d.pit });
                          const vatSt = getObligationSettlementState(d.monthStr, 'vat', settings, { amount: d.vatToPay });
                          const zusSt = getObligationSettlementState(d.monthStr, 'zus', settings, { amount: d.zus || 0 });
                          const closedLbl = lang === 'pl' ? 'Zamknięte przed rejestracją' : 'Closed prior to signup';
                          const pitPaid = pitSt.paidTimestamp || (pitSt.isAssumedHistorical ? closedLbl : (pitSt.isExplicitPaid ? 'Tak / Yes' : null));
                          const vatPaid = vatSt.paidTimestamp || (vatSt.isAssumedHistorical ? closedLbl : (vatSt.isExplicitPaid ? 'Tak / Yes' : null));
                          const zusPaid = zusSt.paidTimestamp || (zusSt.isAssumedHistorical ? closedLbl : (zusSt.isExplicitPaid ? 'Tak / Yes' : null));
                          return (
                            <>
                              <td
                                style={{ textAlign: 'right', color: d.pit > 0 ? '#a855f7' : 'hsl(var(--text-muted))' }}
                                title={pitPaid ? (lang === 'pl' ? `Opłacono PIT: ${pitPaid}` : `PIT Paid on: ${pitPaid}`) : undefined}
                              >
                                {d.pit > 0 ? formatPLN(d.pit) : '—'}
                              </td>
                              <td
                                style={{ textAlign: 'right', color: d.vatToPay > 0 ? '#a855f7' : 'hsl(var(--text-muted))' }}
                                title={vatPaid ? (lang === 'pl' ? `Opłacono VAT: ${vatPaid}` : `VAT Paid on: ${vatPaid}`) : undefined}
                              >
                                {d.vatToPay > 0 ? formatPLN(d.vatToPay) : '—'}
                              </td>
                              <td
                                style={{ textAlign: 'right', color: (d.zus || 0) > 0 ? '#06b6d4' : 'hsl(var(--text-muted))' }}
                                title={zusPaid ? (lang === 'pl' ? `Opłacono ZUS: ${zusPaid}` : `ZUS Paid on: ${zusPaid}`) : undefined}
                              >
                                {(d.zus || 0) > 0 ? formatPLN(d.zus) : '—'}
                              </td>
                            </>
                          );
                        })()}
                        <td style={{ textAlign: 'right', fontWeight: 600, color: d.cumulativeIncome > 0 ? '#10b981' : 'hsl(var(--text-secondary))' }}>
                          {formatPLN(d.cumulativeIncome)}
                        </td>
                        <td className="no-print" style={{ textAlign: 'center' }}>
                          <button
                            className={`btn ${inspectingMonth && inspectingMonth.monthStr === d.monthStr ? 'btn-primary' : 'btn-secondary'}`}
                            style={{ padding: '0.25rem 0.6rem', fontSize: '0.76rem', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              selectMonthAndSyncInspector(d, { forceInspect: true });
                            }}
                            title={lang === 'pl' ? `Otwórz inspektor dokumentów PDF dla ${d.monthNamePl}` : `Open PDF Document Inspector for ${d.monthName}`}
                          >
                            <Eye size={13} /> {lang === 'pl' ? 'Podgląd' : 'Inspect'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  <tr style={{ fontWeight: 800 }}>
                    <td style={{ borderTop: '2px solid hsl(var(--accent-primary))', borderBottom: '2px solid hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.12)', padding: '0.85rem 1rem', color: 'hsl(var(--accent-info))' }}>
                      {lang === 'pl' ? 'RAZEM' : 'TOTAL'}
                    </td>
                    <td style={{ textAlign: 'right', borderTop: '2px solid hsl(var(--accent-primary))', borderBottom: '2px solid hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.12)', padding: '0.85rem 1rem' }}>
                      {formatPLN(totalSettlementRevenue)}
                    </td>
                    <td style={{ textAlign: 'right', borderTop: '2px solid hsl(var(--accent-primary))', borderBottom: '2px solid hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.12)', padding: '0.85rem 1rem' }}>
                      {formatPLN(totalSettlementCosts)}
                    </td>
                    <td style={{ textAlign: 'right', borderTop: '2px solid hsl(var(--accent-primary))', borderBottom: '2px solid hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.12)', padding: '0.85rem 1rem', color: 'hsl(var(--accent-success))' }}>
                      {formatPLN(totalSettlementIncome)}
                    </td>
                    <td style={{ textAlign: 'right', borderTop: '2px solid hsl(var(--accent-primary))', borderBottom: '2px solid hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.12)', padding: '0.85rem 1rem', color: '#a855f7' }}>
                      {formatPLN(totalSettlementPit)}
                    </td>
                    <td style={{ textAlign: 'right', borderTop: '2px solid hsl(var(--accent-primary))', borderBottom: '2px solid hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.12)', padding: '0.85rem 1rem', color: '#a855f7' }}>
                      {formatPLN(totalSettlementVatToPay)}
                    </td>
                    <td style={{ textAlign: 'right', borderTop: '2px solid hsl(var(--accent-primary))', borderBottom: '2px solid hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.12)', padding: '0.85rem 1rem', color: '#06b6d4' }}>
                      {formatPLN(totalSettlementZus)}
                    </td>
                    <td style={{ textAlign: 'right', borderTop: '2px solid hsl(var(--accent-primary))', borderBottom: '2px solid hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.12)', padding: '0.85rem 1rem', color: '#10b981' }}>
                      {formatPLN(settlementData[settlementData.length - 1]?.cumulativeIncome || 0)}
                    </td>
                    <td className="no-print" style={{ borderTop: '2px solid hsl(var(--accent-primary))', borderBottom: '2px solid hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.12)', padding: '0.85rem 1rem' }}></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

      {/* Top Welcome Bar */}
      <div className="tab-page-header">
        <div className="tab-header-left">
          <h1 className="tab-header-title" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Building2 size={24} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0 }} />
            <span>{settings?.companyName || (lang === 'pl' ? 'Działalność Jednoosobowa' : 'Sole Proprietorship')}</span>
          </h1>
          <p className="tab-header-subtitle" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', alignItems: 'center', marginTop: '0.35rem', fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>
            <span>
              NIP: <strong style={{ color: 'hsl(var(--text-primary))', fontVariantNumeric: 'tabular-nums' }}>{settings?.nip ? String(settings.nip).replace(/[^0-9]/g, '') : (lang === 'pl' ? 'Brak NIP' : 'No NIP')}</strong>
            </span>
            {settings?.taxScheme && (
              <>
                <span style={{ opacity: 0.35 }}>•</span>
                <span style={{ color: 'hsl(var(--accent-info))', fontWeight: 600 }}>
                  {settings.taxScheme === 'ryczalt' ? `Ryczałt ${(settings.ryczaltRate || 0.085) * 100}%` : (settings.taxScheme === 'flat' || settings.taxScheme === 'liniowy') ? (lang === 'pl' ? 'Podatek Liniowy 19%' : 'Flat Tax 19%') : (lang === 'pl' ? 'Skala Podatkowa 12%/32%' : 'Tax Scale 12%/32%')}
                </span>
              </>
            )}
            {settings?.openingDate && (
              <>
                <span style={{ opacity: 0.35 }}>•</span>
                <span>
                  {activeScheme === 'start' ? (lang === 'pl' ? 'ZUS: Ulga na start' : 'ZUS: Startup Relief') : activeScheme === 'preferential' ? (lang === 'pl' ? 'ZUS: Preferencyjny' : 'ZUS: Preferential') : activeScheme === 'maly_zus_plus' ? (lang === 'pl' ? 'ZUS: Mały ZUS Plus' : 'ZUS: Mały ZUS Plus') : (lang === 'pl' ? 'ZUS: Standardowy' : 'ZUS: Standard')}
                </span>
              </>
            )}
            <span style={{ opacity: 0.35 }}>•</span>
            {(() => {
              const ksefReady = Boolean(settings?.ksefToken || settings?.ksefSessionActive || settings?.ksefConnected);
              return (
                <span
                  onClick={() => {
                    if (!ksefReady && onOpenKsefConnect) onOpenKsefConnect('choices');
                  }}
                  data-tooltip={
                    ksefReady
                      ? (lang === 'pl'
                          ? 'Połączono z Ministerstwem Finansów KSeF 2.0 (Profil Zaufany)'
                          : 'Connected to Ministry of Finance KSeF 2.0 (Profil Zaufany)')
                      : (lang === 'pl'
                          ? 'Kliknij, aby połączyć z KSeF przez Profil Zaufany'
                          : 'Click to connect KSeF via Profil Zaufany')
                  }
                  data-tooltip-pos="bottom"
                  style={{
                    color: ksefReady ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-warning))',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    cursor: !ksefReady && onOpenKsefConnect ? 'pointer' : 'help'
                  }}
                >
                  <span style={{ display: 'inline-block', width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'currentColor' }} />
                  {ksefReady
                    ? (lang === 'pl' ? 'KSeF Aktywny' : 'KSeF Active')
                    : (lang === 'pl' ? 'KSeF: Połącz' : 'KSeF: Connect')}
                </span>
              );
            })()}
          </p>
        </div>

        <div className="tab-header-actions">
          {!isOnline ? (
            <button
              disabled
              title={lang === 'pl' ? 'Brak połączenia z internetem: synchronizacja KSeF wymaga dostępu do sieci' : 'No internet connection: KSeF sync requires network access'}
              className="badge-unified badge-unified-danger"
              style={{ height: '36px', padding: '0 0.75rem', borderRadius: 'var(--radius-sm)', cursor: 'not-allowed', opacity: 0.85, textDecoration: 'line-through' }}
            >
              <WifiOff size={12} style={{ display: 'inline', marginRight: '4px' }} />
              <span>{lang === 'pl' ? 'KSeF: Brak internetu' : 'KSeF: Offline'}</span>
            </button>
          ) : (Boolean(settings?.ksefToken || settings?.ksefSessionActive) && ksefSyncStatus?.status === 'error' && (
            <button
              onClick={onKsefSync}
              title={ksefSyncStatus.error || (lang === 'pl' ? 'Błąd synchronizacji KSeF — kliknij, aby ponowić' : 'KSeF sync error — click to retry')}
              className="badge-unified badge-unified-danger"
              style={{ height: '36px', padding: '0 0.75rem', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}
            >
              {lang === 'pl' ? 'Błąd KSeF' : 'KSeF error'}
            </button>
          ))}

          <div className="segmented-pill-container">
            <button
              className={`segmented-pill-btn ${dashboardMode === 'settlement' ? 'active' : ''}`}
              onClick={() => withViewTransition(() => setDashboardMode('settlement'))}
              data-tooltip={lang === 'pl' ? 'Miesięczne i roczne zobowiązania PIT, VAT oraz ZUS' : 'Monthly & annual PIT, VAT, and ZUS settlement summary'}
              data-tooltip-pos="bottom"
            >
              <ClipboardList size={14} className="pill-icon" />
              <span className="label-full">{lang === 'pl' ? 'Podsumowanie rozliczeń' : 'Settlement Summary'}</span>
              <span className="label-short">{lang === 'pl' ? 'Rozliczenia' : 'Summary'}</span>
            </button>
            <button
              className={`segmented-pill-btn ${dashboardMode === 'ledger' ? 'active' : ''}`}
              onClick={() => withViewTransition(() => setDashboardMode('ledger'))}
              data-tooltip={lang === 'pl' ? 'Szczegółowa księga przychodów, kosztów i przepływów pieniężnych' : 'Detailed ledger of revenues, expenses, and cash flow'}
              data-tooltip-pos="bottom"
            >
              <FileText size={14} className="pill-icon" />
              <span className="label-full">{lang === 'pl' ? 'Księga operacyjna' : 'Operational Ledger'}</span>
              <span className="label-short">{lang === 'pl' ? 'Księga' : 'Ledger'}</span>
            </button>
          </div>
          {themeToggle}
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="dashboard-grid">
        {/* Card 1: Revenue */}
        <div className="glass-panel stat-card glow-success animate-stagger-1">
          <div className="stat-card-header">
            <span className="stat-card-label">{t('netRevenueYtd', lang)}</span>
            <div className="stat-card-icon-bubble stat-icon-emerald">
              <TrendingUp size={20} />
            </div>
          </div>
          <span className="stat-card-value" style={{ color: 'hsl(var(--accent-success))' }}>
            {formatPLN(totalSettlementRevenue)}
          </span>
          <span className="stat-card-change" style={{ color: 'hsl(var(--text-secondary))' }}>
            {lang === 'pl' ? `Rok podatkowy: ${activeYear}` : `Tax Year: ${activeYear}`}
          </span>
        </div>

        {/* Card 2: Costs */}
        <div className="glass-panel stat-card glow-info animate-stagger-2">
          <div className="stat-card-header">
            <span className="stat-card-label">{t('expensesYtd', lang)}</span>
            <div className="stat-card-icon-bubble stat-icon-teal">
              <Receipt size={20} />
            </div>
          </div>
          <span className="stat-card-value" style={{ color: 'hsl(var(--accent-info))' }}>
            {formatPLN(totalSettlementCosts)}
          </span>
          <span className="stat-card-change" style={{ color: 'hsl(var(--text-secondary))' }}>
            {lang === 'pl' ? 'Koszty i wydatki firmowe' : 'Business expenses & costs'}
          </span>
        </div>

        {/* Card 3: Taxes & ZUS */}
        <div className="glass-panel stat-card glow-danger animate-stagger-3">
          <div className="stat-card-header">
            <span className="stat-card-label">{lang === 'pl' ? 'Podatki i ZUS YTD' : 'Taxes & ZUS YTD'}</span>
            <div className="stat-card-icon-bubble stat-icon-rose">
              <ShieldCheck size={20} />
            </div>
          </div>
          <span className="stat-card-value" style={{ color: 'hsl(var(--accent-danger))' }}>
            {formatPLN(totalSettlementTaxes + totalSettlementZus)}
          </span>
          <span className="stat-card-change" style={{ color: 'hsl(var(--text-secondary))' }}>
            PIT: {formatPLN(totalSettlementPit)} • VAT: {formatPLN(totalSettlementVatToPay)} • ZUS: {formatPLN(totalSettlementZus)}
          </span>
        </div>

        {/* Card 4: Net Take-Home */}
        <div className="glass-panel stat-card animate-stagger-4">
          <div className="stat-card-header">
            <span className="stat-card-label">{lang === 'pl' ? 'Zysk netto (na czysto)' : 'Net Disposable Income'}</span>
            <div className="stat-card-icon-bubble stat-icon-purple">
              <Wallet size={20} />
            </div>
          </div>
          <span className="stat-card-value" style={{ color: 'hsl(var(--accent-primary))' }}>
            {formatPLN(profitSum)}
          </span>
          <span className="stat-card-change" style={{ color: 'hsl(var(--accent-success))' }}>
            ✓ {lang === 'pl' ? 'Po odliczeniu podatków i ZUS' : 'After all taxes & ZUS'}
          </span>
        </div>
      </div>

      {/* Operational Ledger Sub-Tabs Navigation (Ledger, Monthly Detail) */}
      {dashboardMode === 'ledger' && (
        <IconDockTabs
          activeTab={activeSubTab === 'monthly' ? 'monthly' : 'ledger'}
          onChange={setActiveSubTab}
          justify="equal"
          tabs={[
            { id: 'ledger', icon: ClipboardList, label: lang === 'pl' ? 'Księga przychodów i kosztów' : 'Sales & Costs Ledger' },
            { id: 'monthly', icon: Calendar, label: lang === 'pl' ? 'Zestawienie miesięczne' : 'Monthly Detail' }
          ]}
        />
      )}

      {/* Accountant Portal Live Integration (Pending Invites, CEIDG Auto-Handoff & Verified Closing) */}
      {(clientAccountant?.pendingInvites?.length > 0 || clientAccountant?.outgoingCeidgRequests?.length > 0 || clientAccountant?.linked) && (() => {
        const isPl = lang === 'pl';
        const linkedAcc = clientAccountant?.linked;
        const pendingInvs = Array.isArray(clientAccountant?.pendingInvites) ? clientAccountant.pendingInvites : [];
        const outgoingReqs = Array.isArray(clientAccountant?.outgoingCeidgRequests) ? clientAccountant.outgoingCeidgRequests : [];
        const curMonthKey = targetZusMonth?.monthStr || '';
        const monthClose = curMonthKey && clientClosing ? clientClosing[curMonthKey] : null;
        const published = monthClose?.status === 'published' ? monthClose.publishedAmounts : null;

        const respondInvite = async (token, action) => {
          try {
            const res = await fetch(`${API_BASE_URL}/api/client/accountant/${action}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Action failed');
            toast.success(
              action === 'accept'
                ? (isPl ? 'Połączono z biurem rachunkowym! Księgowy widzi teraz Twoje dane na żywo.' : 'Connected with your accountant! Live workspace data is now shared.')
                : (isPl ? 'Zaproszenie odrzucone.' : 'Invitation declined.')
            );
            if (onRefreshAccountantState) onRefreshAccountantState();
          } catch (err) {
            toast.error(err.message);
          }
        };

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1rem' }}>
            {pendingInvs.map((inv) => (
              <div
                key={inv.token}
                className="glass-panel"
                style={{
                  padding: '0.9rem 1.2rem',
                  borderColor: 'hsla(var(--accent-primary) / 0.45)',
                  backgroundColor: 'hsla(var(--accent-primary) / 0.07)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem'
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                    {isPl ? 'Zaproszenie od biura rachunkowego:' : 'Accountant Office Invitation:'}{' '}
                    <span style={{ color: 'hsl(var(--accent-primary))' }}>{inv.accountantFirmName}</span>
                    {inv.accountantNip ? ` (NIP: ${inv.accountantNip})` : ''}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                    {isPl
                      ? 'Po akceptacji biuro automatycznie zobaczy Twoje faktury, koszty, kody PKD, ZUS i dane firmy — bez ręcznego wysyłania plików.'
                      : 'Once accepted, your accountant sees your invoices, costs, PKD/ZUS codes & company details live — no manual file sending needed.'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.45rem' }}>
                  <button type="button" className="btn btn-primary" style={{ padding: '0.38rem 0.85rem', fontSize: '0.8rem' }} onClick={() => respondInvite(inv.token, 'accept')}>
                    {isPl ? 'Akceptuj' : 'Accept'}
                  </button>
                  <button type="button" className="btn btn-secondary" style={{ padding: '0.38rem 0.75rem', fontSize: '0.8rem' }} onClick={() => respondInvite(inv.token, 'decline')}>
                    {isPl ? 'Odrzuć' : 'Decline'}
                  </button>
                </div>
              </div>
            ))}

            {!linkedAcc && outgoingReqs.map((reqItem) => (
              <div
                key={reqItem.id}
                className="glass-panel"
                style={{
                  padding: '0.85rem 1.2rem',
                  borderColor: 'hsla(var(--accent-info) / 0.4)',
                  backgroundColor: 'hsla(var(--accent-info) / 0.06)',
                  fontSize: '0.84rem'
                }}
              >
                <strong>{isPl ? 'Automatyczne przekazanie CEIDG:' : 'Automatic CEIDG Handoff:'}</strong>{' '}
                {isPl
                  ? `System rozpoznał Twoje nowe biuro rachunkowe (${reqItem.accountantFirmName}) na podstawie wpisu w CEIDG i wysłał prośbę o przejęcie obsługi. Oczekujemy na akceptację księgowego.`
                  : `CEIDG sync matched your new accountant (${reqItem.accountantFirmName}) and automatically sent them a client service request. Waiting for their acceptance.`}
              </div>
            ))}

            {linkedAcc && (published || monthClose?.status === 'needs_action' || linkedAcc.terminationRequested) && (
              <div
                className="glass-panel"
                style={{
                  padding: '0.9rem 1.2rem',
                  borderColor: monthClose?.status === 'needs_action' || linkedAcc.terminationRequested
                    ? 'hsla(var(--accent-warning) / 0.45)'
                    : 'hsla(var(--accent-success) / 0.45)',
                  backgroundColor: monthClose?.status === 'needs_action' || linkedAcc.terminationRequested
                    ? 'hsla(var(--accent-warning) / 0.07)'
                    : 'hsla(var(--accent-success) / 0.06)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem'
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', fontWeight: 700, fontSize: '0.88rem' }}>
                    <ShieldCheck size={16} style={{ color: published ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-warning))' }} />
                    <span>{linkedAcc.accountantFirmName}</span>
                    {published && (
                      <span className="badge-unified badge-unified-success">
                        {isPl ? `Zatwierdzone przez księgowego (${curMonthKey})` : `Accountant Verified (${curMonthKey})`}
                      </span>
                    )}
                    {monthClose?.status === 'needs_action' && (
                      <span className="badge-unified badge-unified-warning">
                        {isPl ? 'Wymagane działanie' : 'Action Requested'}
                      </span>
                    )}
                    {linkedAcc.terminationRequested && (
                      <span className="badge-unified badge-unified-warning">
                        {isPl ? 'Wypowiedzenie oczekuje na akceptację biura' : 'Termination Pending Accountant Acceptance'}
                      </span>
                    )}
                  </div>
                  {published && (
                    <div style={{ fontSize: '0.82rem', color: 'hsl(var(--text-secondary))', fontFamily: 'var(--font-mono)' }}>
                      PIT: <strong>{formatPLN(published.pit)}</strong> · VAT: <strong>{formatPLN(published.vat)}</strong> · ZUS: <strong>{formatPLN(published.zus)}</strong>
                      {published.notes ? ` — ${published.notes}` : ''}
                    </div>
                  )}
                  {monthClose?.status === 'needs_action' && monthClose?.accountantFlagNote && (
                    <div style={{ fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
                      {monthClose.accountantFlagNote}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* MODE: SETTLEMENT (2-Column Balanced Masonry) */}
      {dashboardMode === 'settlement' && (
        <div className="dashboard-masonry-2col">
          <div className="masonry-col">
            {/* Accounting Summary */}
            {targetZusMonth && (() => {
              const socialAmount = targetZusMonth.socialAmount || 0;
              const healthAmount = targetZusMonth.healthAmount || 0;

              const getTypeAmount = (type) => {
                if (type === 'pit') return targetZusMonth.pit || 0;
                if (type === 'vat') return targetZusMonth.vatToPay || 0;
                if (type === 'zusSocial') return socialAmount;
                if (type === 'zusHealth') return healthAmount;
                return socialAmount + healthAmount;
              };

              const getState = (type) => getObligationSettlementState(
                targetZusMonth.monthStr,
                type,
                settings,
                { amount: getTypeAmount(type) }
              );

              const isPaid = (type) => getState(type).isSettled;
              const canTogglePeriod = canManuallyVerifyPeriod(targetZusMonth.monthStr, settings);

              const getPaidDate = (type) => {
                const st = getState(type);
                if (st.paidDate) {
                  const parts = String(st.paidDate).split('-');
                  if (parts.length === 3 && parts[0].length === 4) {
                    return `${parts[2]}-${parts[1]}-${parts[0]}`;
                  }
                  return st.paidDate;
                }
                if (st.isAssumedHistorical) {
                  return lang === 'pl' ? 'Zamknięte przed rejestracją' : 'Closed prior to signup';
                }
                if (type === 'pit' && targetZusMonth.pit <= 0) {
                  return lang === 'pl' ? 'Rozliczone (0,00 zł)' : 'Auto-settled (0.00 PLN)';
                }
                if (type === 'vat' && targetZusMonth.vatToPay <= 0) {
                  return lang === 'pl' ? 'Rozliczone (0,00 zł)' : 'Auto-settled (0.00 PLN)';
                }
                if (type.startsWith('zus') && (socialAmount + healthAmount) <= 0) {
                  return lang === 'pl' ? 'Zwolnienie (0,00 zł)' : 'Exempt (0.00 PLN)';
                }
                return null;
              };

              const getPaidTimestamp = (type) => {
                const st = getState(type);
                if (st.paidTimestamp) return st.paidTimestamp;
                return getPaidDate(type);
              };

              const getDaysRemaining = (deadlineStr) => {
                if (!deadlineStr) return 999;
                const [d, m, y] = deadlineStr.split('-').map(Number);
                const deadlineDate = new Date(y, m - 1, d);
                const today = new Date();
                const todayClean = new Date(today.getFullYear(), today.getMonth(), today.getDate());
                const diffTime = deadlineDate.getTime() - todayClean.getTime();
                return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
              };

              const warnings = [];
              const pitTaxName = settings?.taxScheme === 'ryczalt'
                ? 'Ryczałt'
                : (settings?.taxScheme === 'flat' ? 'PIT (Liniowy)' : (lang === 'pl' ? 'Zaliczka PIT' : 'PIT Advance'));

              if (targetZusMonth.pit > 0 && !isPaid('pit')) {
                const pitDays = getDaysRemaining(getDeadlineDate(targetZusMonth.monthStr, 20));
                if (pitDays < 0) {
                  warnings.push({ label: lang === 'pl' ? `${pitTaxName} po terminie! (${Math.abs(pitDays)} dni)` : `${pitTaxName} Overdue! (${Math.abs(pitDays)}d)`, isOverdue: true });
                } else if (pitDays <= 5) {
                  warnings.push({ label: lang === 'pl' ? `${pitTaxName} za ${pitDays} dni` : `${pitTaxName} due in ${pitDays}d`, isApproaching: true });
                }
              }

              if (targetZusMonth.vatToPay > 0 && !isPaid('vat')) {
                const vatDays = getDaysRemaining(getDeadlineDate(targetZusMonth.monthStr, 25));
                if (vatDays < 0) {
                  warnings.push({ label: lang === 'pl' ? `VAT-7 po terminie! (${Math.abs(vatDays)} dni)` : `VAT-7 Overdue! (${Math.abs(vatDays)}d)`, isOverdue: true });
                } else if (vatDays <= 5) {
                  warnings.push({ label: lang === 'pl' ? `VAT-7 za ${vatDays} dni` : `VAT-7 due in ${vatDays}d`, isApproaching: true });
                }
              }

              const isZusFullyPaid = isPaid('zusSocial') && isPaid('zusHealth');
              if ((socialAmount + healthAmount) > 0 && !isZusFullyPaid) {
                const zusDays = getDaysRemaining(getDeadlineDate(targetZusMonth.monthStr, 20));
                if (zusDays < 0) {
                  warnings.push({ label: lang === 'pl' ? `ZUS po terminie! (${Math.abs(zusDays)} dni)` : `ZUS Overdue! (${Math.abs(zusDays)}d)`, isOverdue: true });
                } else if (zusDays <= 5) {
                  warnings.push({ label: lang === 'pl' ? `ZUS za ${zusDays} dni` : `ZUS due in ${zusDays}d`, isApproaching: true });
                }
              }

              const pitSettled = !(targetZusMonth.pit > 0) || isPaid('pit');
              const vatSettled = !(targetZusMonth.vatToPay > 0) || isPaid('vat');
              const zusSettled = !((socialAmount + healthAmount) > 0) || isZusFullyPaid;
              const allObligationsSettled = Boolean(settings?.nip) && pitSettled && vatSettled && zusSettled;

              return (
                <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '1.15rem', borderRadius: 'var(--radius-lg)', height: '100%' }}>
                  {/* Header: Left title, Center red notice, Right month dropdown */}
                  <div className="period-summary-header">
                    <div className="header-left">
                      <h3 style={{ fontSize: '1.2rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--text-primary))', fontWeight: 700 }}>
                        <Building2 style={{ color: 'hsl(var(--accent-primary))' }} size={20} />
                        {lang === 'pl' ? `Zestawienie księgowe za ${targetZusMonth.monthNamePl} ${activeYear}` : `Accounting Summary: ${targetZusMonth.monthName} ${activeYear}`}
                      </h3>
                      <span style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
                        {lang === 'pl' ? 'Podsumowanie okresu rozliczeniowego i podatków publicznoprawnych.' : 'Closed accounting period summary and tax obligations.'}
                      </span>
                    </div>

                    {warnings.length > 0 && (
                      <div className="header-center">
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                          {warnings.map((w, idx) => (
                            <span
                              key={idx}
                              className="badge-unified badge-unified-danger animate-pulse-subtle"
                              style={{ fontSize: '0.78rem', padding: '0.3rem 0.8rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                            >
                              {w.label}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="header-right" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      {allObligationsSettled && (
                        <button
                          type="button"
                          onClick={() => setShowPaidDetails(v => !v)}
                          style={{
                            background: 'transparent',
                            border: '1px solid hsla(var(--text-primary) / 0.14)',
                            borderRadius: 'var(--radius-sm)',
                            padding: '0.35rem 0.65rem',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            color: 'hsl(var(--text-secondary))',
                            cursor: 'pointer'
                          }}
                        >
                          {showPaidDetails
                            ? (lang === 'pl' ? 'Widok skrócony' : 'Compact view')
                            : (lang === 'pl' ? 'Szczegóły wpłat' : 'Payment details')}
                        </button>
                      )}
                      <MonthPill months={settlementData} value={targetZusMonth.monthStr} onSelect={setSelectedMonth} lang={lang} year={activeYear} />
                    </div>
                  </div>

                  {allObligationsSettled && !showPaidDetails ? (
                    <div className="table-container" style={{ margin: 0, overflowX: 'auto' }}>
                      <table className="period-obligations-table is-auto" style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
                        <thead>
                          <tr>
                            <th rowSpan={2} style={{ textAlign: 'right', padding: '0.6rem 0.75rem', verticalAlign: 'middle' }}>
                              {lang === 'pl' ? 'Przychód w m-cu' : 'Revenue in month'}
                            </th>
                            <th rowSpan={2} style={{ textAlign: 'right', padding: '0.6rem 0.75rem', verticalAlign: 'middle' }}>
                              {lang === 'pl' ? 'Koszty w m-cu' : 'Costs in month'}
                            </th>
                            <th colSpan={2} style={{ textAlign: 'center', padding: '0.45rem 0.75rem', borderBottom: '1px solid hsla(var(--text-primary) / 0.08)' }}>
                              {lang === 'pl' ? 'Dochód / Strata' : 'Income / Loss'}
                            </th>
                            <th colSpan={2} style={{ textAlign: 'center', padding: '0.45rem 0.75rem', borderBottom: '1px solid hsla(var(--text-primary) / 0.08)' }}>
                              {lang === 'pl' ? 'Różnica VAT' : 'VAT difference'}
                            </th>
                            <th rowSpan={2} style={{ textAlign: 'right', padding: '0.6rem 0.75rem', verticalAlign: 'middle' }}>
                              {lang === 'pl' ? 'Podatki' : 'Taxes'}
                            </th>
                            <th rowSpan={2} style={{ textAlign: 'right', padding: '0.6rem 0.75rem', verticalAlign: 'middle' }}>
                              ZUS
                            </th>
                            <th rowSpan={2} style={{ textAlign: 'center', padding: '0.6rem 0.75rem', verticalAlign: 'middle' }}>
                              {lang === 'pl' ? 'Opłacono' : 'Paid'}
                            </th>
                          </tr>
                          <tr>
                            <th style={{ textAlign: 'right', padding: '0.45rem 0.75rem', fontSize: '0.72rem' }}>
                              {lang === 'pl' ? 'w miesiącu' : 'in the month'}
                            </th>
                            <th style={{ textAlign: 'right', padding: '0.45rem 0.75rem', fontSize: '0.72rem' }}>
                              {lang === 'pl' ? 'narastająco' : 'increasing'}
                            </th>
                            <th style={{ textAlign: 'right', padding: '0.45rem 0.75rem', fontSize: '0.72rem' }}>
                              {lang === 'pl' ? 'do zapłaty / zwrotu' : 'to be paid / returned'}
                            </th>
                            <th style={{ textAlign: 'right', padding: '0.45rem 0.75rem', fontSize: '0.72rem' }}>
                              {lang === 'pl' ? 'do przeniesienia' : 'to be transferred'}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td style={{ textAlign: 'right', padding: '0.9rem 0.75rem', fontWeight: 600 }}>
                              {formatPLN(targetZusMonth.revenue)}
                            </td>
                            <td style={{ textAlign: 'right', padding: '0.9rem 0.75rem', fontWeight: 600 }}>
                              {targetZusMonth.costs ? formatPLN(targetZusMonth.costs) : ''}
                            </td>
                            <td style={{ textAlign: 'right', padding: '0.9rem 0.75rem', fontWeight: 700, color: targetZusMonth.incomeInMonth >= 0 ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-danger))' }}>
                              {formatPLN(targetZusMonth.incomeInMonth)}
                            </td>
                            <td style={{ textAlign: 'right', padding: '0.9rem 0.75rem', fontWeight: 700, color: targetZusMonth.cumulativeIncome >= 0 ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-danger))' }}>
                              {formatPLN(targetZusMonth.cumulativeIncome)}
                            </td>
                            <td style={{ textAlign: 'right', padding: '0.9rem 0.75rem', fontWeight: 700, color: targetZusMonth.vatToPay > 0 ? 'hsl(var(--accent-danger))' : 'hsl(var(--accent-success))' }}>
                              {targetZusMonth.vatToPay > 0 ? formatPLN(targetZusMonth.vatToPay) : formatPLN(targetZusMonth.vatRefund || 0)}
                            </td>
                            <td style={{ textAlign: 'right', padding: '0.9rem 0.75rem', fontWeight: 700, color: 'hsl(var(--accent-success))' }}>
                              {formatPLN(targetZusMonth.vatRefund || 0)}
                            </td>
                            <td style={{ textAlign: 'right', padding: '0.9rem 0.75rem', fontWeight: 600 }}>
                              {formatPLN(targetZusMonth.taxes)}
                            </td>
                            <td style={{ textAlign: 'right', padding: '0.9rem 0.75rem', fontWeight: 600 }}>
                              {formatPLN(socialAmount + healthAmount)}
                            </td>
                            <td style={{ textAlign: 'center', padding: '0.9rem 0.75rem' }}>
                              <span
                                title={lang === 'pl' ? 'Wszystkie zobowiązania opłacone / rozliczone' : 'All obligations paid / settled'}
                                style={{ color: 'hsl(var(--accent-success))', fontWeight: 800, fontSize: '1.1rem' }}
                              >
                                ✓
                              </span>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <>
                      {/* Company Results: Clean 4-stat metrics strip */}
                      <div className="period-metrics-strip">
                        <div className="period-metric-item">
                          <span className="period-metric-label">
                            {lang === 'pl' ? 'Przychody netto' : 'Net Revenue'}
                          </span>
                          <span className="period-metric-value">
                            {formatPLN(targetZusMonth.revenue)}
                          </span>
                        </div>
                        <div className="period-metric-item">
                          <span className="period-metric-label">
                            {lang === 'pl' ? 'Koszty netto' : 'Net Costs'}
                          </span>
                          <span className="period-metric-value">
                            {formatPLN(targetZusMonth.costs || 0)}
                          </span>
                        </div>
                        <div className="period-metric-item">
                          <span className="period-metric-label">
                            {lang === 'pl' ? 'Wynik finansowy (Dochód)' : 'Operating Profit'}
                          </span>
                          <span
                            className="period-metric-value"
                            style={{
                              color: targetZusMonth.incomeInMonth > 0
                                ? 'hsl(var(--accent-success))'
                                : (targetZusMonth.incomeInMonth < 0 ? 'hsl(var(--accent-danger))' : 'inherit')
                            }}
                          >
                            {formatPLN(targetZusMonth.incomeInMonth)}
                          </span>
                        </div>
                        <div className="period-metric-item">
                          <span className="period-metric-label">
                            {lang === 'pl' ? 'Różnica VAT' : 'VAT difference'}
                          </span>
                          <span className="period-metric-value">
                            {targetZusMonth.vatToPay > 0
                              ? formatPLN(targetZusMonth.vatToPay)
                              : (targetZusMonth.vatRefund > 0 ? `-${formatPLN(targetZusMonth.vatRefund)}` : '0,00 zł')}
                          </span>
                        </div>
                      </div>

                      {/* Unified Obligations & Settlements Table */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 0.25rem' }}>
                          <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: 0, color: 'hsl(var(--text-primary))', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                            {lang === 'pl' ? 'Podatki i składki do zapłaty' : 'Tax & Social Obligations'}
                          </h4>
                        </div>

                        <div className="table-container" style={{ margin: 0, overflowX: 'auto' }}>
                          <table className="period-obligations-table is-cards-mobile" style={{ tableLayout: 'fixed', width: '100%' }}>
                            <thead>
                              <tr>
                                <th style={{ width: '40%', textAlign: 'left', padding: '0.65rem 1rem' }}>
                                  {lang === 'pl' ? 'Zobowiązanie i rachunek wpłat' : 'Obligation & Payment Account'}
                                </th>
                                <th style={{ width: '20%', textAlign: 'left', padding: '0.65rem 1rem' }}>
                                  {lang === 'pl' ? 'Termin płatności' : 'Payment Due Date'}
                                </th>
                                <th style={{ width: '20%', textAlign: 'right', padding: '0.65rem 1rem' }}>
                                  {lang === 'pl' ? 'Kwota do zapłaty' : 'Amount to Pay'}
                                </th>
                                <th style={{ width: '20%', textAlign: 'right', padding: '0.65rem 1rem' }}>
                                  {lang === 'pl' ? 'Status płatności' : 'Payment Status'}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {/* 1. PIT / Ryczałt */}
                              <tr>
                                <td style={{ width: '40%', padding: '0.85rem 1rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <div className="invoice-icon-thumb" style={{ backgroundColor: 'hsla(var(--accent-info) / 0.15)', color: 'hsl(var(--accent-info))' }}>
                                      <Receipt size={16} />
                                    </div>
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'hsl(var(--text-primary))', fontSize: '0.88rem' }}>
                                        <InfoTooltip term="ryczalt" lang={lang}>
                                          {settings?.taxScheme === 'ryczalt' ? 'RYCZAŁT' : (settings?.taxScheme === 'flat' ? 'PIT-36L' : 'PIT-36')}
                                        </InfoTooltip>
                                      </div>
                                      <div style={{ fontSize: '0.73rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        <span style={{ opacity: 0.75 }}>{lang === 'pl' ? 'Mikrorachunek:' : 'Tax microaccount:'}</span>{' '}
                                        <span style={{ fontFamily: 'monospace', color: 'hsl(var(--text-primary))', letterSpacing: '0.02em', fontWeight: 600 }}>
                                          {settings?.taxMicroaccount || (lang === 'pl' ? 'Nieskonfigurowane (Ustawienia)' : 'Not configured (Settings)')}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td style={{ width: '20%', padding: '0.85rem 1rem' }}>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'hsl(var(--text-secondary))', fontWeight: 600, fontSize: '0.82rem', padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'hsla(var(--text-primary) / 0.04)' }}>
                                    <Calendar size={13} style={{ opacity: 0.75 }} />
                                    <span>{getDeadlineDate(targetZusMonth.monthStr, 20)}</span>
                                  </div>
                                </td>
                                <td style={{ width: '20%', textAlign: 'right', padding: '0.85rem 1rem' }}>
                                  <span style={{ fontWeight: 700, fontSize: '0.95rem', fontVariantNumeric: 'tabular-nums', color: (targetZusMonth.pit > 0 && !isPaid('pit')) ? 'hsl(var(--accent-danger))' : 'hsl(var(--text-primary))' }}>
                                    {formatPLN(targetZusMonth.pit)}
                                  </span>
                                </td>
                                <td style={{ width: '20%', textAlign: 'right', padding: '0.85rem 1rem' }}>
                                  {targetZusMonth.pit > 0 ? (
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                      <button
                                        onClick={() => {
                                          if (isPaid('pit')) {
                                            if (canTogglePeriod) handleUnmarkTaxPayment(targetZusMonth.monthStr, 'pit');
                                            return;
                                          }
                                          setTaxPaymentModal({
                                            type: 'pit',
                                            title: settings?.taxScheme === 'ryczalt' ? 'RYCZAŁT' : (settings?.taxScheme === 'flat' ? 'PIT-36L' : 'PIT-36'),
                                            label: settings?.taxScheme === 'ryczalt' ? 'Ryczałt' : (settings?.taxScheme === 'flat' ? 'PIT-36L' : 'PIT-36'),
                                            category: lang === 'pl' ? 'zaliczkę na podatek' : 'tax advance',
                                            amount: targetZusMonth.pit,
                                            monthStr: targetZusMonth.monthStr
                                          });
                                        }}
                                        title={isPaid('pit')
                                          ? (canTogglePeriod
                                              ? (lang === 'pl' ? `${getPaidTimestamp('pit') || getPaidDate('pit')} — kliknij, aby ponownie zweryfikować` : `${getPaidTimestamp('pit') || getPaidDate('pit')} — click to re-open for manual verification`)
                                              : (lang === 'pl' ? `Rozliczone: ${getPaidTimestamp('pit') || getPaidDate('pit')}` : `Settled: ${getPaidTimestamp('pit') || getPaidDate('pit')}`))
                                          : (lang === 'pl' ? 'Kliknij, aby zarejestrować opłacenie' : 'Click to register payment')}
                                        style={{
                                          padding: '0.35rem 0.85rem',
                                          fontSize: '0.78rem',
                                          borderRadius: 'var(--radius-sm)',
                                          border: 'none',
                                          backgroundColor: isPaid('pit') ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-info))',
                                          color: '#fff',
                                          cursor: (isPaid('pit') && !canTogglePeriod) ? 'default' : 'pointer',
                                          fontWeight: 600,
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.35rem'
                                        }}
                                      >
                                        {isPaid('pit') ? (lang === 'pl' ? '✓ Opłacone' : '✓ Paid') : (lang === 'pl' ? 'Opłać' : 'Pay')}
                                      </button>
                                    </div>
                                  ) : (
                                    <span
                                      title={lang === 'pl' ? 'Rozliczone automatycznie (0,00 zł)' : 'Auto-settled (0.00 PLN)'}
                                      style={{ fontSize: '0.8rem', color: 'hsl(var(--accent-success))', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                                    >
                                      ✓ {lang === 'pl' ? 'Rozliczone' : 'Solved'}
                                    </span>
                                  )}
                                </td>
                              </tr>

                              {/* 2. JPK_V7M / VAT-7 */}
                              <tr>
                                <td style={{ width: '40%', padding: '0.85rem 1rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <div className="invoice-icon-thumb" style={{ backgroundColor: 'hsla(var(--accent-success) / 0.15)', color: 'hsl(var(--accent-success))' }}>
                                      <FileText size={16} />
                                    </div>
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'hsl(var(--text-primary))', fontSize: '0.88rem' }}>
                                        <InfoTooltip term="jpk" lang={lang}>
                                          JPK_V7M / VAT-7
                                        </InfoTooltip>
                                      </div>
                                      <div style={{ fontSize: '0.73rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        <span style={{ opacity: 0.75 }}>{lang === 'pl' ? 'Mikrorachunek:' : 'Tax microaccount:'}</span>{' '}
                                        <span style={{ fontFamily: 'monospace', color: 'hsl(var(--text-primary))', letterSpacing: '0.02em', fontWeight: 600 }}>
                                          {settings?.taxMicroaccount || (lang === 'pl' ? 'Nieskonfigurowane (Ustawienia)' : 'Not configured (Settings)')}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td style={{ width: '20%', padding: '0.85rem 1rem' }}>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'hsl(var(--text-secondary))', fontWeight: 600, fontSize: '0.82rem', padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'hsla(var(--text-primary) / 0.04)' }}>
                                    <Calendar size={13} style={{ opacity: 0.75 }} />
                                    <span>{getDeadlineDate(targetZusMonth.monthStr, 25)}</span>
                                  </div>
                                </td>
                                <td style={{ width: '20%', textAlign: 'right', padding: '0.85rem 1rem' }}>
                                  <span style={{ fontWeight: 700, fontSize: '0.95rem', fontVariantNumeric: 'tabular-nums', color: (targetZusMonth.vatToPay > 0 && !isPaid('vat')) ? 'hsl(var(--accent-danger))' : 'hsl(var(--text-primary))' }}>
                                    {targetZusMonth.vatToPay > 0 ? formatPLN(targetZusMonth.vatToPay) : '0,00 zł'}
                                  </span>
                                </td>
                                <td style={{ width: '20%', textAlign: 'right', padding: '0.85rem 1rem' }}>
                                  {targetZusMonth.vatToPay > 0 ? (
                                    <button
                                      onClick={() => {
                                        if (isPaid('vat')) {
                                          if (canTogglePeriod) handleUnmarkTaxPayment(targetZusMonth.monthStr, 'vat');
                                          return;
                                        }
                                        setTaxPaymentModal({
                                          type: 'vat',
                                          title: 'JPK_V7M / VAT-7',
                                          label: 'VAT-7',
                                          category: lang === 'pl' ? 'podatek' : 'tax',
                                          amount: targetZusMonth.vatToPay,
                                          monthStr: targetZusMonth.monthStr
                                        });
                                      }}
                                      title={isPaid('vat')
                                        ? (canTogglePeriod
                                            ? (lang === 'pl' ? `${getPaidTimestamp('vat') || getPaidDate('vat')} — kliknij, aby ponownie zweryfikować` : `${getPaidTimestamp('vat') || getPaidDate('vat')} — click to re-open for manual verification`)
                                            : (lang === 'pl' ? `Rozliczone: ${getPaidTimestamp('vat') || getPaidDate('vat')}` : `Settled: ${getPaidTimestamp('vat') || getPaidDate('vat')}`))
                                        : (lang === 'pl' ? 'Kliknij, aby zarejestrować opłacenie' : 'Click to register payment')}
                                      style={{
                                        padding: '0.35rem 0.85rem',
                                        fontSize: '0.78rem',
                                        borderRadius: 'var(--radius-sm)',
                                        border: 'none',
                                        backgroundColor: isPaid('vat') ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-info))',
                                        color: '#fff',
                                        cursor: (isPaid('vat') && !canTogglePeriod) ? 'default' : 'pointer',
                                        fontWeight: 600,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.35rem'
                                      }}
                                    >
                                      {isPaid('vat') ? (lang === 'pl' ? '✓ Opłacone' : '✓ Paid') : (lang === 'pl' ? 'Opłać' : 'Pay')}
                                    </button>
                                  ) : (
                                    <span
                                      title={lang === 'pl' ? 'Brak należnego podatku VAT (0,00 zł)' : 'No VAT due (0.00 PLN)'}
                                      style={{ fontSize: '0.8rem', color: 'hsl(var(--accent-success))', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                                    >
                                      ✓ {lang === 'pl' ? 'Brak VAT' : 'No VAT'}
                                    </span>
                                  )}
                                </td>
                              </tr>

                              {/* 3. ZUS */}
                              <tr>
                                <td style={{ width: '40%', padding: '0.85rem 1rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <div className="invoice-icon-thumb" style={{ backgroundColor: 'hsla(var(--accent-warning) / 0.15)', color: 'hsl(var(--accent-warning))' }}>
                                      <ShieldCheck size={16} />
                                    </div>
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', color: 'hsl(var(--text-primary))', fontSize: '0.88rem' }}>
                                        <InfoTooltip term="zus" lang={lang}>
                                          {lang === 'pl' ? 'ZUS (Składka firmowa)' : 'ZUS (Company contribution)'}
                                        </InfoTooltip>
                                        {isWakacjeSkladkoweForMonth(settings, targetZusMonth.monthStr) && (
                                          <span style={{ fontSize: '0.68rem', padding: '0.12rem 0.45rem', borderRadius: '999px', backgroundColor: 'hsla(var(--accent-success) / 0.16)', color: 'hsl(var(--accent-success))', fontWeight: 700 }}>
                                            {lang === 'pl' ? 'Wakacje składkowe: Społeczne 0 zł • Tylko zdrowotna' : 'ZUS Holiday: Social 0 PLN • Health only'}
                                          </span>
                                        )}
                                        {targetZusMonth.sickLeave?.proRatedApplied && (
                                          <span className="badge-unified badge-unified-info" style={{ fontSize: '0.68rem' }}>
                                            {lang === 'pl'
                                              ? `L4 (${targetZusMonth.sickLeave.eligibleSickDays} dni): Społeczne proporcjonalnie • ZUS RSA (${targetZusMonth.sickLeave.benefitCodes.join('/')})`
                                              : `L4 (${targetZusMonth.sickLeave.eligibleSickDays}d): Social pro-rated • ZUS RSA (${targetZusMonth.sickLeave.benefitCodes.join('/')})`}
                                          </span>
                                        )}
                                      </div>
                                      <div style={{ fontSize: '0.73rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        <span style={{ opacity: 0.75 }}>{lang === 'pl' ? 'Rachunek ZUS:' : 'ZUS bank account:'}</span>{' '}
                                        <span style={{ fontFamily: 'monospace', color: 'hsl(var(--text-primary))', letterSpacing: '0.02em', fontWeight: 600 }}>
                                          {settings?.zusAccount || (lang === 'pl' ? 'Nieskonfigurowane (Ustawienia)' : 'Not configured (Settings)')}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td style={{ width: '20%', padding: '0.85rem 1rem' }}>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'hsl(var(--text-secondary))', fontWeight: 600, fontSize: '0.82rem', padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'hsla(var(--text-primary) / 0.04)' }}>
                                    <Calendar size={13} style={{ opacity: 0.75 }} />
                                    <span>{getDeadlineDate(targetZusMonth.monthStr, 20)}</span>
                                  </div>
                                </td>
                                <td style={{ width: '20%', textAlign: 'right', padding: '0.85rem 1rem' }}>
                                  <span style={{ fontWeight: 700, fontSize: '0.95rem', fontVariantNumeric: 'tabular-nums', color: ((socialAmount + healthAmount) > 0 && !(isPaid('zusSocial') && isPaid('zusHealth'))) ? 'hsl(var(--accent-danger))' : 'hsl(var(--text-primary))' }}>
                                    {formatPLN(socialAmount + healthAmount)}
                                  </span>
                                </td>
                                <td style={{ width: '20%', textAlign: 'right', padding: '0.85rem 1rem' }}>
                                  {(socialAmount + healthAmount) > 0 ? (
                                    <button
                                      onClick={() => {
                                        const isZusPaid = isPaid('zusSocial') && isPaid('zusHealth');
                                        if (isZusPaid) {
                                          if (canTogglePeriod) handleUnmarkTaxPayment(targetZusMonth.monthStr, 'zus');
                                          return;
                                        }
                                        setTaxPaymentModal({
                                          type: 'zus',
                                          title: lang === 'pl' ? 'ZUS (Składka firmowa)' : 'ZUS (Company contribution)',
                                          label: 'Składka firmowa',
                                          category: lang === 'pl' ? 'ubezpieczenie' : 'insurance',
                                          amount: socialAmount + healthAmount,
                                          monthStr: targetZusMonth.monthStr
                                        });
                                      }}
                                      title={(isPaid('zusSocial') && isPaid('zusHealth'))
                                        ? (canTogglePeriod
                                            ? (lang === 'pl' ? `${getPaidTimestamp('zus') || getPaidDate('zus') || getPaidDate('zusSocial')} — kliknij, aby ponownie zweryfikować` : `${getPaidTimestamp('zus') || getPaidDate('zus') || getPaidDate('zusSocial')} — click to re-open for manual verification`)
                                            : (lang === 'pl' ? `Rozliczone: ${getPaidTimestamp('zus') || getPaidDate('zus') || getPaidDate('zusSocial')}` : `Settled: ${getPaidTimestamp('zus') || getPaidDate('zus') || getPaidDate('zusSocial')}`))
                                        : (lang === 'pl' ? 'Kliknij, aby zarejestrować opłacenie' : 'Click to register payment')}
                                      style={{
                                        padding: '0.35rem 0.85rem',
                                        fontSize: '0.78rem',
                                        borderRadius: 'var(--radius-sm)',
                                        border: 'none',
                                        backgroundColor: (isPaid('zusSocial') && isPaid('zusHealth')) ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-info))',
                                        color: '#fff',
                                        cursor: ((isPaid('zusSocial') && isPaid('zusHealth')) && !canTogglePeriod) ? 'default' : 'pointer',
                                        fontWeight: 600,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '0.35rem'
                                      }}
                                    >
                                      {(isPaid('zusSocial') && isPaid('zusHealth')) ? (lang === 'pl' ? '✓ Opłacone' : '✓ Paid') : (lang === 'pl' ? 'Opłać' : 'Pay')}
                                    </button>
                                  ) : (
                                    <span
                                      title={lang === 'pl' ? 'Zwolnienie ze składek ZUS' : 'Exempt from ZUS contributions'}
                                      style={{ fontSize: '0.8rem', color: 'hsl(var(--accent-success))', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                                    >
                                      ✓ {lang === 'pl' ? 'Zwolniony' : 'Exempt'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Integrated Annual Snapshot Footer */}
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center', backgroundColor: 'hsla(var(--accent-success) / 0.08)', border: '1px solid hsla(var(--accent-success) / 0.22)', borderRadius: 'var(--radius-sm)', padding: '0.65rem 0.9rem', fontSize: '0.8rem', color: 'hsl(var(--text-primary))', lineHeight: 1.4, marginTop: 'auto' }}>
                    <span style={{ fontSize: '1.05rem', lineHeight: 1, flexShrink: 0 }}></span>
                    <div>
                      <strong>{lang === 'pl' ? 'Roczny bilans finansowy:' : 'Annual Financial Snapshot:'}</strong>{' '}
                      {lang === 'pl'
                        ? `Przychody ${formatPLN(totalSettlementRevenue)}, koszty ${formatPLN(totalSettlementCosts)}, PIT ${formatPLN(totalSettlementPit)}, ZUS ${formatPLN(totalSettlementZus)} — na czysto ${formatPLN(profitSum)} (marża ${totalSettlementRevenue > 0 ? ((profitSum / totalSettlementRevenue) * 100).toFixed(1) : '0'}%).`
                        : `Revenue ${formatPLN(totalSettlementRevenue)}, costs ${formatPLN(totalSettlementCosts)}, PIT ${formatPLN(totalSettlementPit)}, ZUS ${formatPLN(totalSettlementZus)} — net take-home ${formatPLN(profitSum)} (${totalSettlementRevenue > 0 ? ((profitSum / totalSettlementRevenue) * 100).toFixed(1) : '0'}% margin).`}
                    </div>
                  </div>
                </div>
              );
            })()}

            {renderMonthlyBarChartCard()}
            {renderCumulativeAreaChartCard()}
          </div>

          <div className="masonry-col">
            {/* Quick Actions Hub */}
            <div className="glass-panel quick-actions-card" style={{ padding: '1.5rem', borderRadius: 'var(--radius-lg)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem', color: 'hsl(var(--text-primary))' }}>
                  <Sparkles size={17} style={{ color: 'hsl(var(--accent-primary))' }} />
                  <span>{lang === 'pl' ? 'Szybkie akcje' : 'Quick Actions'}</span>
                </h3>
                <span style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>
                  {lang === 'pl' ? '1-klik' : '1-click'}
                </span>
              </div>

              <div className="quick-actions-grid">
                <button type="button" className="quick-action-btn" onClick={() => onNavigate && onNavigate('new_invoice')}>
                  <div className="quick-action-icon-bubble stat-icon-emerald"><FilePlus size={18} /></div>
                  <div className="quick-action-text">
                    <strong>{lang === 'pl' ? 'Nowa faktura' : 'New Invoice'}</strong>
                    <span>{lang === 'pl' ? 'Wystaw fakturę sprzedaży' : 'Create & issue invoice'}</span>
                  </div>
                </button>
                <button type="button" className="quick-action-btn" onClick={() => onNavigate && onNavigate('new_expense')}>
                  <div className="quick-action-icon-bubble stat-icon-teal"><Receipt size={18} /></div>
                  <div className="quick-action-text">
                    <strong>{lang === 'pl' ? 'Dodaj wydatek' : 'Add Expense'}</strong>
                    <span>{lang === 'pl' ? 'Zarejestruj koszt firmowy' : 'Record business expense'}</span>
                  </div>
                </button>
                <button
                  type="button"
                  className="quick-action-btn"
                  onClick={onKsefSync}
                  disabled={!isOnline || ksefSyncStatus?.status === 'syncing'}
                  title={!isOnline ? (lang === 'pl' ? 'Brak połączenia z internetem: synchronizacja KSeF wymaga dostępu do sieci' : 'No internet connection: KSeF sync requires network access') : ''}
                  style={!isOnline ? { opacity: 0.65, cursor: 'not-allowed' } : {}}
                >
                  <div className="quick-action-icon-bubble stat-icon-rose">
                    {!isOnline ? <WifiOff size={18} /> : <RefreshCw size={18} className={ksefSyncStatus?.status === 'syncing' ? 'animate-spin' : ''} />}
                  </div>
                  <div className="quick-action-text">
                    <strong style={!isOnline ? { textDecoration: 'line-through' } : {}}>KSeF Sync</strong>
                    <span>
                      {!isOnline
                        ? (lang === 'pl' ? 'Wymaga internetu' : 'Requires internet')
                        : (ksefSyncStatus?.status === 'syncing' ? (lang === 'pl' ? 'Pobieranie faktur...' : 'Syncing...') : (lang === 'pl' ? 'Pobierz nowe faktury' : 'Fetch invoices'))}
                    </span>
                  </div>
                </button>
                <button type="button" className="quick-action-btn" onClick={() => onNavigate && onNavigate('tax_filings')}>
                  <div className="quick-action-icon-bubble stat-icon-purple"><ShieldCheck size={18} /></div>
                  <div className="quick-action-text">
                    <strong>{lang === 'pl' ? 'Podatki / JPK' : 'Taxes / JPK'}</strong>
                    <span>{lang === 'pl' ? 'Deklaracje i zaliczki' : 'Filings & advances'}</span>
                  </div>
                </button>
              </div>
            </div>

            <TaxDistributionDonut
              targetMonth={targetZusMonth}
              yearTotals={{
                revenue: totalSettlementRevenue,
                costs: totalSettlementCosts,
                pit: totalSettlementPit,
                vatToPay: totalSettlementVatToPay,
                zus: totalSettlementZus
              }}
              settings={settings}
              lang={lang}
            />
            <FinancialHealthCard
              totalRevenue={totalSettlementRevenue}
              totalCosts={totalSettlementCosts}
              totalPit={totalSettlementPit}
              totalZus={totalSettlementZus}
              totalVatToPay={totalSettlementVatToPay}
              otherCostsSum={otherCostsSum}
              taxesSum={taxesSum}
              zusSum={zusSum}
              profitSum={profitSum}
              pieTotal={pieTotal}
              settings={settings}
              lang={lang}
            />
          </div>
        </div>
      )}

      {/* MODE: OPERATIONAL LEDGER - TAB: MONTHLY DETAIL */}
      {dashboardMode === 'ledger' && activeSubTab === 'monthly' && renderYearTable()}

      {/* MODE: OPERATIONAL LEDGER - TAB: SALES & COSTS LEDGER (Full multi-currency breakdown) */}
      {dashboardMode === 'ledger' && activeSubTab !== 'monthly' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
          <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.65rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h3 style={{ fontSize: '1.25rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--text-primary))' }}>
                  <ClipboardList style={{ color: 'hsl(var(--accent-success))' }} /> {lang === 'pl' ? 'Księga przychodów i kosztów (Ewidencja operacyjna)' : 'Sales & Costs Operational Ledger (VAT & P&L)'}
                </h3>
                <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', margin: '0.2rem 0 0' }}>
                  {lang === 'pl'
                    ? 'Miesięczne zestawienie operacyjne przedstawiające pierwotne waluty obce oraz dokładne przeliczenia NBP.'
                    : 'Monthly operational breakdown showing original foreign currencies and exact NBP conversions.'}
                </p>
              </div>
            </div>

            {/* Table: Operational Ledger */}
            <div className="table-container">
              <table className="dashboard-table dashboard-table-ledger">
                <thead>
                  <tr>
                    <th rowSpan="2" style={{ verticalAlign: 'middle', borderRight: '1px solid hsla(var(--text-primary) / 0.08)' }}>{lang === 'pl' ? 'Miesiąc' : 'Month'}</th>
                    <th colSpan="2" style={{ textAlign: 'center', borderBottom: '1px solid hsla(var(--text-primary) / 0.08)', borderRight: '1px solid hsla(var(--text-primary) / 0.08)' }}>{lang === 'pl' ? 'Faktury sprzedaży' : 'Sales invoices'}</th>
                    <th colSpan="2" style={{ textAlign: 'center', borderBottom: '1px solid hsla(var(--text-primary) / 0.08)', borderRight: '1px solid hsla(var(--text-primary) / 0.08)' }}>{lang === 'pl' ? 'Faktury kosztowe' : 'Cost invoices'}</th>
                    <th colSpan="2" style={{ textAlign: 'center', borderBottom: '1px solid hsla(var(--text-primary) / 0.08)', borderRight: '1px solid hsla(var(--text-primary) / 0.08)' }}>{lang === 'pl' ? 'Zysk / Strata' : 'Profit / Loss'}</th>
                    <th colSpan="2" style={{ textAlign: 'center', borderBottom: '1px solid hsla(var(--text-primary) / 0.08)' }}>{lang === 'pl' ? 'Różnica VAT' : 'VAT difference'}</th>
                  </tr>
                  <tr>
                    <th style={{ textAlign: 'right', borderRight: '1px solid hsla(var(--text-primary) / 0.05)' }}>{lang === 'pl' ? 'Kwota netto' : 'Net amount'}</th>
                    <th style={{ textAlign: 'right', borderRight: '1px solid hsla(var(--text-primary) / 0.08)' }}>{lang === 'pl' ? 'Kwota VAT' : 'VAT amount'}</th>
                    <th style={{ textAlign: 'right', borderRight: '1px solid hsla(var(--text-primary) / 0.05)' }}>{lang === 'pl' ? 'Kwota netto' : 'Net amount'}</th>
                    <th style={{ textAlign: 'right', borderRight: '1px solid hsla(var(--text-primary) / 0.08)' }}>{lang === 'pl' ? 'Kwota VAT' : 'VAT amount'}</th>
                    <th style={{ textAlign: 'right', borderRight: '1px solid hsla(var(--text-primary) / 0.05)' }}>{lang === 'pl' ? 'W miesiącu' : 'In the month'}</th>
                    <th style={{ textAlign: 'right', borderRight: '1px solid hsla(var(--text-primary) / 0.08)' }}>{lang === 'pl' ? 'Narastająco' : 'Cumulatively'}</th>
                    <th style={{ textAlign: 'right', borderRight: '1px solid hsla(var(--text-primary) / 0.05)' }}>{lang === 'pl' ? 'W miesiącu' : 'In the month'}</th>
                    <th style={{ textAlign: 'right' }}>{lang === 'pl' ? 'Narastająco' : 'Cumulatively'}</th>
                  </tr>
                </thead>
                <tbody>
                  {activeMonthsLedger.map((d, index) => {
                    const match = settlementData.find(s => s.monthStr === d.monthStr);
                    const isSelected = targetZusMonth && targetZusMonth.monthStr === d.monthStr;
                    const monthCurs = new Set([
                      ...d.salesLines.map(l => l.currency),
                      ...d.costsLines.map(l => l.currency)
                    ]);
                    const salesNetLines = d.salesLines.filter(l => !l.isVat);
                    const salesVatLines = d.salesLines.filter(l => l.isVat);
                    const costsNetLines = d.costsLines.filter(l => !l.isVat);
                    const costsVatLines = d.costsLines.filter(l => l.isVat);
                    const profitMonthLines = d.profitLines.filter(l => Math.abs(l.value) > 0.004);
                    const profitCumLines = Object.entries(d.cumulativeProfitByCur || {})
                      .filter(([, val]) => Math.abs(val) > 0.004)
                      .map(([currency, value]) => ({ currency, value }));
                    const vatMonthLines = d.vatLines.filter(l => Math.abs(l.value) > 0.004 || monthCurs.has(l.currency));
                    const vatCumLines = Object.entries(d.cumulativeVatByCur || {})
                      .map(([currency, value]) => ({ currency, value }));

                    const rowCurrencies = Array.from(new Set([
                      ...salesNetLines.map(l => l.currency),
                      ...salesVatLines.map(l => l.currency),
                      ...costsNetLines.map(l => l.currency),
                      ...costsVatLines.map(l => l.currency),
                      ...profitMonthLines.map(l => l.currency),
                      ...profitCumLines.map(l => l.currency),
                      ...vatMonthLines.map(l => l.currency),
                      ...vatCumLines.map(l => l.currency)
                    ].filter(Boolean))).sort((a, b) => a.localeCompare(b));
                    const showRowBreakdown = rowCurrencies.some(c => c !== 'PLN');

                    const renderStackedCell = (lines, totalPln, { colorCoded = false, showWhenEmpty = false, borderRight = '1px solid hsla(var(--text-primary) / 0.05)' } = {}) => {
                      const hasLines = lines.length > 0;
                      if (!hasLines && !showWhenEmpty) {
                        return (
                          <td style={{ textAlign: 'right', verticalAlign: 'top', borderRight }} />
                        );
                      }
                      const lineByCur = Object.fromEntries(lines.map(l => [l.currency, l]));
                      const totalColor = (colorCoded && !showRowBreakdown && Math.abs(totalPln) > 0.004)
                        ? (totalPln > 0 ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-danger))')
                        : 'hsl(var(--text-primary))';
                      return (
                        <td style={{ textAlign: 'right', verticalAlign: 'bottom', borderRight, fontVariantNumeric: 'tabular-nums' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.15rem' }}>
                            {showRowBreakdown && rowCurrencies.map((cur) => {
                              const line = lineByCur[cur];
                              if (!line) {
                                return (
                                  <span key={cur} aria-hidden="true" style={{ fontSize: '0.78rem', lineHeight: 1.25, visibility: 'hidden' }}>
                                    {'\u00A0'}
                                  </span>
                                );
                              }
                              return (
                                <span
                                  key={cur}
                                  style={{
                                    fontSize: '0.78rem',
                                    lineHeight: 1.25,
                                    color: colorCoded
                                      ? (line.value >= 0 ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-danger))')
                                      : 'hsl(var(--text-secondary))'
                                  }}
                                >
                                  {formatCurrency(line.value, line.currency)}
                                </span>
                              );
                            })}
                            <span style={{ fontWeight: 700, fontSize: '0.84rem', lineHeight: 1.3, marginTop: showRowBreakdown ? '0.1rem' : 0, color: totalColor }}>
                              {formatPLN(totalPln)}
                            </span>
                          </div>
                        </td>
                      );
                    };

                    return (
                      <tr
                        key={index}
                        onClick={() => { if (match) selectMonthAndSyncInspector(match); }}
                        style={{ cursor: 'pointer', backgroundColor: isSelected ? 'hsla(var(--accent-info) / 0.15)' : undefined }}
                      >
                        <td style={{ fontWeight: 600, verticalAlign: 'top', borderRight: '1px solid hsla(var(--text-primary) / 0.08)' }}>{lang === 'pl' ? d.monthNamePl : d.monthName}</td>
                        {renderStackedCell(salesNetLines, d.salesNetPln, { borderRight: '1px solid hsla(var(--text-primary) / 0.05)' })}
                        {renderStackedCell(salesVatLines, d.salesVatPln, { borderRight: '1px solid hsla(var(--text-primary) / 0.08)' })}
                        {renderStackedCell(costsNetLines, d.costsNetPln, { borderRight: '1px solid hsla(var(--text-primary) / 0.05)' })}
                        {renderStackedCell(costsVatLines, d.costsVatPln, { borderRight: '1px solid hsla(var(--text-primary) / 0.08)' })}
                        {renderStackedCell(profitMonthLines, d.profitPln, { colorCoded: true, showWhenEmpty: true, borderRight: '1px solid hsla(var(--text-primary) / 0.05)' })}
                        {renderStackedCell(profitCumLines, d.cumulativeProfitPln, { colorCoded: true, showWhenEmpty: true, borderRight: '1px solid hsla(var(--text-primary) / 0.08)' })}
                        {renderStackedCell(vatMonthLines, d.vatPln, { colorCoded: true, showWhenEmpty: true, borderRight: '1px solid hsla(var(--text-primary) / 0.05)' })}
                        {renderStackedCell(vatCumLines, d.cumulativeVatPln, { colorCoded: true, showWhenEmpty: true, borderRight: 'none' })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* NBP Exchange Rates Strip - Clean Seamless Footer */}
            <div style={{
              display: 'flex',
              gap: '1.25rem',
              alignItems: 'center',
              justifyContent: 'flex-start',
              padding: '0.75rem 0.25rem 0.25rem 0.25rem',
              borderTop: '1px solid hsla(var(--text-primary) / 0.08)',
              marginTop: '0.5rem',
              fontSize: '0.82rem',
              color: 'hsl(var(--text-secondary))',
              flexWrap: 'wrap'
            }}>
              <span style={{ fontWeight: 700, color: 'hsl(var(--text-primary))', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <span style={{ fontSize: '14px' }}></span> {lang === 'pl' ? 'Średnie Kursy NBP:' : 'Live NBP Exchange Rates:'}
              </span>
              <span>1 EUR = <strong style={{ color: '#38bdf8' }}>{nbpRates.EUR ? `${Number(nbpRates.EUR).toFixed(4)} PLN` : '—'}</strong></span>
              <span style={{ opacity: 0.3 }}>|</span>
              <span>1 GBP = <strong style={{ color: '#38bdf8' }}>{nbpRates.GBP ? `${Number(nbpRates.GBP).toFixed(4)} PLN` : '—'}</strong></span>
              <span style={{ opacity: 0.3 }}>|</span>
              <span>1 USD = <strong style={{ color: '#38bdf8' }}>{nbpRates.USD ? `${Number(nbpRates.USD).toFixed(4)} PLN` : '—'}</strong></span>

              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <span style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>
                  {nbpRates.tableNo
                    ? `${lang === 'pl' ? 'Tabela' : 'Table'} ${nbpRates.tableNo} (${nbpRates.effectiveDate}) • NBP`
                    : 'National Bank of Poland (NBP)'}
                </span>
                <button
                  type="button"
                  onClick={fetchNbpRates}
                  disabled={loadingRates}
                  title={lang === 'pl' ? 'Odśwież kursy walut NBP' : 'Refresh NBP currency rates'}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: loadingRates ? 'default' : 'pointer',
                    color: 'hsl(var(--accent-primary))',
                    padding: '0.2rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '4px'
                  }}
                >
                  <RefreshCw size={14} className={loadingRates ? 'animate-spin' : ''} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Document inspector: shared full-screen viewer with month switcher */}
      <DocumentViewer
        open={Boolean(inspectingMonth)}
        onClose={() => setInspectingMonth(null)}
        title={inspectingMonth ? `${lang === 'pl' ? inspectingMonth.monthNamePl : inspectingMonth.monthName} ${activeYear}` : ''}
        periods={activeMonthsSettlement.map(m => ({ value: m.monthStr, label: `${lang === 'pl' ? m.monthNamePl : m.monthName} ${activeYear}` }))}
        period={inspectingMonth?.monthStr}
        onPeriodChange={(v) => {
          const m = activeMonthsSettlement.find(x => x.monthStr === v);
          if (m) selectMonthAndSyncInspector(m, { forceInspect: true });
        }}
        items={inspectingMonth ? buildInspectorItems(inspectingMonth.monthStr) : []}
        activeKey={selectedInvoice?._docKey}
        onSelect={(k) => {
          const it = buildInspectorItems(inspectingMonth?.monthStr || '').find(x => x.key === k);
          if (it) setSelectedInvoice(it.doc);
        }}
        settings={settings}
        lang={lang}
        summary={inspectingMonth ? renderMonthSummary(inspectingMonth) : null}
        summaryLabel={inspectingMonth ? (lang === 'pl' ? `Podsumowanie: ${inspectingMonth.monthNamePl}` : `Summary: ${inspectingMonth.monthName}`) : ''}
      />

      {/* Custom Tax/ZUS payment modal matching Payments screenshot */}
      {taxPaymentModal && (
        <TaxTransferSlipModal
          isOpen
          onClose={() => setTaxPaymentModal(null)}
          type={taxPaymentModal.type}
          amountPln={taxPaymentModal.amount}
          monthStr={taxPaymentModal.monthStr}
          settings={settings}
          lang={lang}
          footer={
            <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid hsla(var(--text-primary) / 0.1)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', fontSize: '0.84rem', color: 'hsl(var(--text-secondary))' }}>
                <span>{lang === 'pl' ? 'Data opłacenia' : 'Date of payment'}</span>
                <input
                  type="date"
                  className="input-field"
                  value={normalizeDateToYmd(taxPaymentDate)}
                  onChange={e => {
                    const [y, m, d] = (e.target.value || '').split('-');
                    if (y && m && d) setTaxPaymentDate(`${d}-${m}-${y}`);
                  }}
                  style={{ width: 'auto', minWidth: '150px' }}
                />
              </label>
              <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
                {lang === 'pl'
                  ? 'Najpierw zapłać w banku (zeskanuj kod QR). Po kliknięciu „Opłacone” system zapisze i zablokuje datę oraz godzinę.'
                  : 'Pay in your bank first (scan the QR code). When you click “Mark as paid”, the system records and locks the date and exact time.'}
              </div>
              <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setTaxPaymentModal(null)}>
                  {lang === 'pl' ? 'Zamknij' : 'Close'}
                </button>
                <button type="button" className="btn btn-primary" onClick={handleRegisterTaxPayment} disabled={!taxPaymentDate}>
                  {lang === 'pl' ? 'Opłacone' : 'Mark as paid'}
                </button>
              </div>
            </div>
          }
        />
      )}
    </div>
  );
}
