import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { FileSpreadsheet, Download, CheckCircle2, Calendar, ShieldCheck, FileText, Layers, Calculator, Printer, ChevronLeft, ChevronRight, Wallet, AlertTriangle, AlertCircle, Scale, TrendingDown, ChevronDown, ChevronUp, Send, ListChecks, Clock, X, ExternalLink, Mail, FolderArchive, UserCheck, Check, Info, Lock, QrCode, Upload } from 'lucide-react';
import { generateJpkV7mXml, generateJpkIncomeLedgerXml, generateVatUeXml, decodeBirthDateFromPesel } from '../utils/jpkGenerator';
import { generateJpkV7mPdf, generateZusDraPdf } from '../utils/officialFormsPdf';
import { validatePESEL } from '../utils/validation';
import { exportMonthAccountantZip, emailMonthAccountantZip } from '../utils/accountantExport';
import { runHandoffPreflight } from '../utils/handoffPreflight';
import { shiftPolishDeadlineToBusinessDay } from '../utils/polishHolidays';
import { getObligationSettlementState, buildUnmarkedPaidStatus } from '../utils/taxBaseline';
import { API_BASE_URL } from '../utils/config';
import UplModal from './UplModal';
import VatRChangeModal from './VatRChangeModal';
import TaxTransferSlipModal from './TaxTransferSlipModal';
import BankReconcileModal from './BankReconcileModal';
import TemplatesVaultModal from './TemplatesVaultModal';
import IconDockTabs from './IconDockTabs';

import { calculateZusAnnualReconciliation, computePriorDecemberSeed, createHealthIncomeTracker, computeMonthlyZusBreakdown, getStatutoryParams, getPitRevenueDateYmd, getPitExpenseDateYmd, getZusScheme as getZusSchemeCore, getMonthSuspensionInfo, isMonthFullySuspended, isInvoiceRecognizedForPit, getEffectiveExpenseTaxAmounts, getVatExemptionLimitForYear, calculateSolidarityLevy, getVatLockStatus, getIkzeAnnualSummary } from '../utils/taxCalculator';
import { withViewTransition } from '../utils/viewTransition';

export default function TaxFilingsTab({ invoices = [], expenses = [], settings = {}, onSaveSettings, onTogglePayment, onToggleExpensePayment, themeToggle, initialSubTab }) {
  const lang = settings?.language || 'en';
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  
  const [activeTab, setActiveTab] = useState(initialSubTab || 'jpk'); // 'jpk', 'zus_dra', 'annual_pit', 'period_tasks'

  useEffect(() => {
    if (initialSubTab) {
      setActiveTab(initialSubTab);
    }
  }, [initialSubTab]);
  const defaultFilingPeriod = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const [selectedYear, setSelectedYear] = useState(defaultFilingPeriod.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(defaultFilingPeriod.getMonth() + 1);
  const [copiedMessage, setCopiedMessage] = useState('');
  const [xmlCopiedReadyToDownload, setXmlCopiedReadyToDownload] = useState(false);
  const [showVatBreakdown, setShowVatBreakdown] = useState(false);
  const [showHealthReconciliation, setShowHealthReconciliation] = useState(false);
  const [showPackContents, setShowPackContents] = useState(false);
  const [showCompletedTasks, setShowCompletedTasks] = useState(false);
  const [filingConfirmModal, setFilingConfirmModal] = useState(null);
  const [jpkMissingModal, setJpkMissingModal] = useState(null); // { kind: 'v7m'|'vat_ue'|'ledger', warnings: string[], form: {} }
  const [showUplModal, setShowUplModal] = useState(false);
  const [showVatRModal, setShowVatRModal] = useState(false);
  const [transferSlip, setTransferSlip] = useState(null);
  const [showBankReconcile, setShowBankReconcile] = useState(false);
  const [showTemplatesVault, setShowTemplatesVault] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [upoItems, setUpoItems] = useState([]);

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/filings/upo`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(data => { if (data?.items) setUpoItems(data.items); })
      .catch(() => {});
  }, []);

  const handleUploadUpo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/filings/upo`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            period: activeMonthStr,
            type: 'JPK_V7M',
            filename: file.name,
            contentBase64: reader.result
          })
        });
        const data = await res.json();
        if (data?.items) setUpoItems(data.items);
        toast.success(lang === 'pl' ? `Zapisano UPO dla ${activeMonthStr}` : `UPO stored for ${activeMonthStr}`);
      } catch (err) {
        toast.error(err.message);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSendPackFromModal = async () => {
    const email = packModalEmailInput.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error(lang === 'pl' ? 'Podaj prawidłowy adres e-mail księgowego' : 'Please enter a valid accountant email address');
      return;
    }
    setIsEmailingAccountant(true);
    try {
      const success = await emailMonthAccountantZip({
        monthStr: effectivePackTarget,
        invoices,
        expenses,
        settings: { ...settings, accountantEmail: email },
        lang,
        toast,
        recipientEmail: email,
        onSaveAccountantEmail: packModalSaveDefault ? (savedEmail) => {
          setCustomAccountantEmail(savedEmail);
          if (onSaveSettings) onSaveSettings({ ...settings, accountantEmail: savedEmail });
        } : null
      });
      if (success) setShowEmailPackModal(false);
    } finally {
      setIsEmailingAccountant(false);
    }
  };


  const openJpkMissingModal = (kind, warnings) => {
    const cleanWarnings = Array.isArray(warnings) ? warnings : [];
    setJpkMissingModal({
      kind,
      warnings: cleanWarnings,
      form: {
        nip: safeSettings?.nip || '',
        taxOfficeCode: safeSettings?.taxOfficeCode || '',
        email: safeSettings?.email || safeSettings?.companyEmail || safeSettings?.smtpFrom || safeSettings?.smtpUser || '',
        firstName: safeSettings?.firstName || '',
        lastName: safeSettings?.lastName || '',
        pesel: safeSettings?.pesel || safeSettings?.ksefSignerPesel || '',
        birthDate: safeSettings?.birthDate || decodeBirthDateFromPesel(safeSettings?.pesel || safeSettings?.ksefSignerPesel) || ''
      }
    });
  };

  const triggerFileDownload = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const triggerXmlDownload = (xmlStr, filename) => {
    triggerFileDownload(new Blob([xmlStr], { type: 'application/xml;charset=utf-8;' }), filename);
  };

  const handleSaveJpkMissingAndDownload = async (e) => {
    e.preventDefault();
    if (!jpkMissingModal) return;
    const f = jpkMissingModal.form;
    const patch = {};
    if (jpkMissingModal.warnings.includes('MISSING_OR_INVALID_NIP')) {
      const nipDigits = String(f.nip || '').replace(/\D/g, '');
      if (!/^[1-9]((\d[1-9])|([1-9]\d))\d{7}$/.test(nipDigits)) {
        toast.error(lang === 'pl' ? 'Podaj poprawny 10-cyfrowy NIP.' : 'Enter a valid 10-digit NIP.');
        return;
      }
      patch.nip = nipDigits;
    }
    if (jpkMissingModal.warnings.includes('MISSING_TAX_OFFICE_CODE')) {
      const code = String(f.taxOfficeCode || '').trim();
      if (!/^\d{4}$/.test(code)) {
        toast.error(lang === 'pl' ? 'Kod Urzędu Skarbowego musi mieć dokładnie 4 cyfry (np. 1434).' : 'Tax office code must be exactly 4 digits (e.g. 1434).');
        return;
      }
      patch.taxOfficeCode = code;
    }
    if (jpkMissingModal.warnings.includes('MISSING_EMAIL')) {
      const em = String(f.email || '').trim();
      if (!/^.+@.+$/.test(em)) {
        toast.error(lang === 'pl' ? 'Podaj poprawny adres e-mail podatnika.' : 'Enter a valid taxpayer email address.');
        return;
      }
      patch.companyEmail = em;
      patch.email = em;
    }
    if (jpkMissingModal.warnings.includes('MISSING_FIRST_NAME')) {
      const fn = String(f.firstName || '').trim();
      if (!fn) {
        toast.error(lang === 'pl' ? 'Podaj imię podatnika (wymagane dla JDG <OsobaFizyczna>).' : 'Enter taxpayer First Name (required for JDG <OsobaFizyczna>).');
        return;
      }
      patch.firstName = fn;
    }
    if (jpkMissingModal.warnings.includes('MISSING_LAST_NAME')) {
      const ln = String(f.lastName || '').trim();
      if (!ln) {
        toast.error(lang === 'pl' ? 'Podaj nazwisko podatnika (wymagane dla JDG <OsobaFizyczna>).' : 'Enter taxpayer Last Name (required for JDG <OsobaFizyczna>).');
        return;
      }
      patch.lastName = ln;
    }
    if (jpkMissingModal.warnings.includes('MISSING_BIRTH_DATE_OR_PESEL')) {
      const peselDigits = String(f.pesel || '').replace(/\D/g, '');
      if (peselDigits && (peselDigits.length !== 11 || !validatePESEL(peselDigits))) {
        toast.error(lang === 'pl' ? 'Podany PESEL ma niepoprawną sumę kontrolną (11 cyfr).' : 'PESEL checksum is invalid (must be 11 valid digits).');
        return;
      }
      const resolvedDob = String(f.birthDate || '').trim() || decodeBirthDateFromPesel(peselDigits);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(resolvedDob)) {
        toast.error(lang === 'pl' ? 'Podaj PESEL lub datę urodzenia (YYYY-MM-DD) wymaganą w JPK_V7M.' : 'Enter PESEL or Date of Birth (YYYY-MM-DD) required for JPK_V7M.');
        return;
      }
      if (peselDigits) patch.pesel = peselDigits;
      patch.birthDate = resolvedDob;
    }

    const updatedSettings = { ...safeSettings, ...patch };
    if (onSaveSettings) {
      await onSaveSettings(patch);
    }

    try {
      if (jpkMissingModal.kind === 'vat_ue') {
        const vatUe = generateVatUeXml({
          monthStr: activeMonthStr,
          invoices: safeInvoices,
          expenses: safeExpenses,
          settings: updatedSettings,
          taxOfficeCode: updatedSettings.taxOfficeCode || ''
        });
        triggerXmlDownload(vatUe.xml, vatUe.filename);
      } else if (jpkMissingModal.kind === 'ledger') {
        const ledger = generateJpkIncomeLedgerXml({
          year: selectedYear,
          invoices: safeInvoices,
          expenses: safeExpenses,
          settings: updatedSettings,
          taxOfficeCode: updatedSettings.taxOfficeCode || ''
        });
        triggerXmlDownload(ledger.xml, ledger.filename);
      } else if (jpkMissingModal.kind === 'v7m_pdf') {
        const freshJpk = generateJpkV7mXml({
          monthStr: activeMonthStr,
          invoices: safeInvoices,
          expenses: safeExpenses,
          settings: updatedSettings,
          filingPeriod: vatFilingPeriod,
          strict: true
        });
        const pdfRes = await generateJpkV7mPdf({ jpkResult: freshJpk, settings: updatedSettings });
        triggerFileDownload(pdfRes.blob(), pdfRes.filename);
      } else if (jpkMissingModal.kind === 'zus_dra_pdf') {
        const pdfRes = await generateZusDraPdf({
          year: selectedYear,
          month: selectedMonth,
          settings: updatedSettings,
          zusBreakdown: currentRow?.zus,
          prevMonthIncome: currentRow?.prevMonthIncomeForHealth || 0,
          ytdRevenue: currentRow?.cumRev || 0
        });
        triggerFileDownload(pdfRes.blob(), pdfRes.filename);
      } else {
        const freshJpk = generateJpkV7mXml({
          monthStr: activeMonthStr,
          invoices: safeInvoices,
          expenses: safeExpenses,
          settings: updatedSettings,
          filingPeriod: vatFilingPeriod,
          strict: true
        });
        triggerXmlDownload(freshJpk.xml, freshJpk.filename || 'JPK_V7M.xml');
      }
      setJpkMissingModal(null);
      toast.success(lang === 'pl' ? 'Zapisano w Ustawieniach i pobrano dokument!' : 'Saved to Settings & downloaded document!');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDownloadVatUe = () => {
    const missing = [];
    if (!/^[1-9]((\d[1-9])|([1-9]\d))\d{7}$/.test(String(safeSettings?.nip || '').replace(/\D/g, ''))) missing.push('MISSING_OR_INVALID_NIP');
    if (!/^\d{4}$/.test(String(safeSettings?.taxOfficeCode || '').trim())) missing.push('MISSING_TAX_OFFICE_CODE');
    if (missing.length > 0) {
      openJpkMissingModal('vat_ue', missing);
      return;
    }
    try {
      const vatUe = generateVatUeXml({
        monthStr: activeMonthStr,
        invoices,
        expenses,
        settings: safeSettings,
        taxOfficeCode: safeSettings?.taxOfficeCode || ''
      });
      triggerXmlDownload(vatUe.xml, vatUe.filename);
    } catch (err) {
      toast.error(err.message);
    }
  };
  const [filingDateInput, setFilingDateInput] = useState('');
  const [accountantPackTarget, setAccountantPackTarget] = useState('');
  const [isEmailingAccountant, setIsEmailingAccountant] = useState(false);
  const todayMonthNum = today.getMonth() + 1;
  const isPitSeason = todayMonthNum >= 2 && todayMonthNum <= 4; // Feb–Apr: Annual PIT filing window (Jan is still Dec JPK/VAT)
  const [accountantPackScope, setAccountantPackScope] = useState('monthly'); // 'monthly' | 'pit'
  const [accountantPackYear, setAccountantPackYear] = useState(defaultFilingPeriod.getFullYear());
  const [accountantPackMonthNum, setAccountantPackMonthNum] = useState(defaultFilingPeriod.getMonth() + 1);
  const [customAccountantEmail, setCustomAccountantEmail] = useState(settings?.accountantEmail || '');
  const [showEmailPackModal, setShowEmailPackModal] = useState(false);
  const [packModalEmailInput, setPackModalEmailInput] = useState('');
  const [packModalSaveDefault, setPackModalSaveDefault] = useState(true);

  const activeMonthStr = `${selectedYear}-${selectedMonth.toString().padStart(2, '0')}`;
  const effectivePackTarget = accountantPackTarget || (
    accountantPackScope === 'pit' 
      ? `ANNUAL_${accountantPackYear}` 
      : `${accountantPackYear}-${String(accountantPackMonthNum).padStart(2, '0')}`
  );

  const openingMatch = String(settings?.openingDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  const openingMinYear = openingMatch ? Number(openingMatch[1]) : null;
  const openingMinMonth = openingMatch ? Number(openingMatch[2]) : null;

  const isBeforeOpening = (yr, mo) => {
    if (!openingMinYear || !openingMinMonth) return false;
    return yr < openingMinYear || (yr === openingMinYear && mo < openingMinMonth);
  };

  useEffect(() => {
    if (openingMinYear && openingMinMonth && (selectedYear < openingMinYear || (selectedYear === openingMinYear && selectedMonth < openingMinMonth))) {
      setSelectedYear(openingMinYear);
      setSelectedMonth(openingMinMonth);
    }
  }, [openingMinYear, openingMinMonth, selectedYear, selectedMonth]);

  const availableYears = (() => {
    const maxY = today.getFullYear() + 1;
    const minY = openingMinYear ? Math.min(openingMinYear, today.getFullYear()) : today.getFullYear() - 2;
    const yrs = [];
    for (let y = maxY; y >= minY; y--) yrs.push(y);
    return yrs;
  })();

  const isAtMinPeriod = Boolean(
    openingMinYear && openingMinMonth && selectedYear === openingMinYear && selectedMonth <= openingMinMonth
  );

  const handlePrevMonth = () => withViewTransition(() => {
    if (isAtMinPeriod) return;
    if (selectedMonth === 1) {
      if (isBeforeOpening(selectedYear - 1, 12)) return;
      setSelectedMonth(12);
      setSelectedYear(prev => prev - 1);
    } else {
      if (isBeforeOpening(selectedYear, selectedMonth - 1)) return;
      setSelectedMonth(prev => prev - 1);
    }
  });

  const handleNextMonth = () => withViewTransition(() => {
    if (selectedMonth === 12) {
      setSelectedMonth(1);
      setSelectedYear(prev => prev + 1);
    } else {
      setSelectedMonth(prev => prev + 1);
    }
  });

  // Helper for localized labels: pure English in EN mode, pure Polish in PL mode
  const biLabel = (en, pl) => {
    if (lang === 'pl') return pl;
    return en;
  };

  const months = [
    { id: 1, nameEn: 'January', namePl: 'Styczeń' },
    { id: 2, nameEn: 'February', namePl: 'Luty' },
    { id: 3, nameEn: 'March', namePl: 'Marzec' },
    { id: 4, nameEn: 'April', namePl: 'Kwiecień' },
    { id: 5, nameEn: 'May', namePl: 'Maj' },
    { id: 6, nameEn: 'June', namePl: 'Czerwiec' },
    { id: 7, nameEn: 'July', namePl: 'Lipiec' },
    { id: 8, nameEn: 'August', namePl: 'Sierpień' },
    { id: 9, nameEn: 'September', namePl: 'Wrzesień' },
    { id: 10, nameEn: 'October', namePl: 'Październik' },
    { id: 11, nameEn: 'November', namePl: 'Listopad' },
    { id: 12, nameEn: 'December', namePl: 'Grudzień' }
  ];

  const currentMonthObj = months.find(m => m.id === selectedMonth) || months[0];

  const formatPLN = (val) => {
    if (val === undefined || val === null || isNaN(val)) return '0,00';
    const parts = Number(val).toFixed(2).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return parts.join(',');
  };

  const normalizeDateToYmd = (dStr) => {
    if (!dStr) return '';
    const clean = String(dStr).trim().split('T')[0].split(' ')[0].replace(/[/.]/g, '-');
    const p = clean.split('-');
    if (p.length === 3) {
      if (p[0].length === 4) return `${p[0]}-${p[1].padStart(2, '0')}-${p[2].padStart(2, '0')}`;
      if (p[2].length === 4) return `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
    }
    return clean;
  };

  const safeInvoices = Array.isArray(invoices) ? invoices : [];
  const safeExpenses = Array.isArray(expenses) ? expenses : [];
  const safeSettings = settings && typeof settings === 'object' ? settings : {};

  // Dynamic tax scheme & VAT filing frequency
  const taxScheme = safeSettings?.taxScheme || 'ryczalt'; // 'ryczalt', 'flat', 'scale'
  const vatFilingPeriod = safeSettings?.vatFilingPeriod || 'monthly'; // 'monthly' | 'quarterly'
  const isQuarterlyVat = vatFilingPeriod === 'quarterly';
  const monthInQuarter = ((selectedMonth - 1) % 3) + 1; // 1, 2, or 3
  const isPeriodReadyToFile = (selectedYear < today.getFullYear()) ||
    (selectedYear === today.getFullYear() && selectedMonth < (today.getMonth() + 1));
  const prevFilingRef = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const prevFilingYear = prevFilingRef.getFullYear();
  const prevFilingMonth = prevFilingRef.getMonth() + 1;
  const isOverdueMonth = (selectedYear < prevFilingYear) ||
    (selectedYear === prevFilingYear && selectedMonth < prevFilingMonth);
  const quarterNum = Math.ceil(selectedMonth / 3); // 1, 2, 3, or 4
  const isQuarterEndMonth = monthInQuarter === 3;

  // Statutory 12-month lock calculation for quarterly VAT (Art. 99 ust. 5)
  const vatLockStatus = getVatLockStatus({
    vatFilingPeriod,
    vatFilingPeriodStartDate: safeSettings?.vatFilingPeriodStartDate,
    openingDate: safeSettings?.openingDate,
    currentYear: selectedYear,
    currentMonth: selectedMonth
  });

  // Generate JPK data for active month
  let jpkResult = {
    xml: '',
    filename: `${isQuarterlyVat ? 'JPK_V7K' : 'JPK_V7M'}_${activeMonthStr}.xml`,
    summary: {
      salesCount: 0,
      netSales: 0,
      vatNalezny: 0,
      purchasesCount: 0,
      netPurchases: 0,
      vatNaliczony: 0,
      vatCarryoverPrev: 0,
      vatToPay: 0,
      vatCarryoverNext: 0
    }
  };

  try {
    jpkResult = generateJpkV7mXml({
      monthStr: activeMonthStr,
      invoices: safeInvoices,
      expenses: safeExpenses,
      settings: safeSettings,
      filingPeriod: vatFilingPeriod,
      strict: false
    });
  } catch (err) {
    console.error('[TaxFilingsTab] Error generating JPK XML:', err);
  }

  // Synchronized itemized VAT reconciliation for active month from JPK calculation
  const salesVatItems = jpkResult?.salesItems || [];
  const costVatItems = jpkResult?.purchaseItems || [];

  const totalSalesVat = Number(jpkResult?.summary?.vatNalezny || 0);
  const totalCostVat = Number(jpkResult?.summary?.vatNaliczony || 0);
  const exactNetVat = totalSalesVat - totalCostVat;
  const roundedVatToPay = Number(jpkResult?.summary?.vatToPay || 0);
  const roundedVatCarryover = Number(jpkResult?.summary?.vatCarryoverNext || 0);
  const vatReductionPct = totalSalesVat > 0 ? Math.min(100, (totalCostVat / totalSalesVat) * 100) : 0;

  // Dynamic payment & filing status detection (respecting registration-date 20th/25th baseline)
  const closedPreSignupLabel = lang === 'pl' ? 'Zamknięte przed rejestracją' : 'Closed prior to signup';
  const vatState = getObligationSettlementState(activeMonthStr, 'vat', safeSettings);
  const isVatPaid = vatState.isSettled;
  const vatPaidDate = vatState.paidDate || (vatState.isAssumedHistorical ? closedPreSignupLabel : '');
  const vatPaidTimestamp = vatState.paidTimestamp || vatPaidDate;

  const zusState = getObligationSettlementState(activeMonthStr, 'zus', safeSettings);
  const isZusPaid = zusState.isSettled;
  const zusPaidDate = zusState.paidDate || (zusState.isAssumedHistorical ? closedPreSignupLabel : '');
  const zusPaidTimestamp = zusState.paidTimestamp || zusPaidDate;

  const pitState = getObligationSettlementState(activeMonthStr, 'pit', safeSettings);
  const isPitPaid = pitState.isSettled;
  const pitPaidDate = pitState.paidDate || (pitState.isAssumedHistorical ? closedPreSignupLabel : '');
  const pitPaidTimestamp = pitState.paidTimestamp || pitPaidDate;

  const jpkSentState = getObligationSettlementState(activeMonthStr, 'jpk_sent', safeSettings);
  const isJpkSent = jpkSentState.isSettled;
  const jpkSentDate = jpkSentState.paidDate || (jpkSentState.isAssumedHistorical ? closedPreSignupLabel : '');
  const jpkSentTimestamp = jpkSentState.paidTimestamp || jpkSentDate;

  const zusDraSentState = getObligationSettlementState(activeMonthStr, 'zus_dra_sent', safeSettings);
  const isZusDraSent = zusDraSentState.isSettled;
  const zusDraSentDate = zusDraSentState.paidDate || (zusDraSentState.isAssumedHistorical ? closedPreSignupLabel : '');
  const zusDraSentTimestamp = zusDraSentState.paidTimestamp || zusDraSentDate;

  const handleConfirmFiling = (dateStr) => {
    if (!filingConfirmModal) return;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const timestamp = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const normalizedDate = dateStr || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    const key = filingConfirmModal.type === 'jpk' ? 'jpk_sent' : 'zus_dra_sent';
    const tsKey = filingConfirmModal.type === 'jpk' ? 'jpk_sent_timestamp' : 'zus_dra_sent_timestamp';
    const prevMonthObj = { ...(safeSettings?.paidStatus?.[filingConfirmModal.monthStr] || {}) };
    delete prevMonthObj[`${key}_explicitUnpaid`];

    const updatedStatus = {
      ...safeSettings?.paidStatus,
      [filingConfirmModal.monthStr]: {
        ...prevMonthObj,
        [key]: normalizedDate,
        [tsKey]: timestamp
      }
    };

    if (onSaveSettings) {
      onSaveSettings({
        ...safeSettings,
        paidStatus: updatedStatus
      });
    }

    toast.success(
      lang === 'pl'
        ? `Zarejestrowano wysłanie deklaracji (${normalizedDate})`
        : `Filing submission recorded (${normalizedDate})`
    );
    setFilingConfirmModal(null);
  };

  const handleUnmarkFiling = (type) => {
    const key = type === 'jpk' ? 'jpk_sent' : 'zus_dra_sent';
    const updatedStatus = buildUnmarkedPaidStatus(safeSettings?.paidStatus || {}, activeMonthStr, key);

    if (onSaveSettings) {
      onSaveSettings({
        ...safeSettings,
        paidStatus: updatedStatus
      });
    }

    toast.info(lang === 'pl' ? 'Cofnięto oznaczenie wysłania deklaracji' : 'Filing submission unmarked');
  };

  const handleDownloadJpk = () => {
    if (jpkResult?.isBlocked || (jpkResult?.preflightWarnings?.length > 0) || !jpkResult?.xml) {
      const missingIdentity = (jpkResult?.preflightWarnings || []).filter((w) => w.startsWith('MISSING_'));
      if (missingIdentity.length > 0) {
        openJpkMissingModal('v7m', missingIdentity);
        return;
      }
      const missing = (jpkResult?.preflightWarnings || []).join(', ') || 'NIP / Tax Office Code / Email';
      toast.error(
        lang === 'pl'
          ? `Nie można pobrać JPK — sprawdź ostrzeżenia (${missing}).`
          : `Cannot download JPK — resolve warnings (${missing}).`
      );
      return;
    }
    if (!xmlCopiedReadyToDownload) {
      try {
        navigator.clipboard.writeText(jpkResult.xml || '');
        setXmlCopiedReadyToDownload(true);
        const msg = lang === 'pl'
          ? 'Skopiowano XML JPK do schowka! Kliknij ponownie, aby pobrać plik .xml.'
          : 'JPK XML copied to clipboard! Click again to download the .xml file.';
        toast.info(msg);
        setCopiedMessage(msg);
        setTimeout(() => {
          setXmlCopiedReadyToDownload(false);
          setCopiedMessage('');
        }, 15000);
      } catch (err) {
        toast.error('Could not copy JPK XML: ' + err.message);
      }
      return;
    }

    try {
      const blob = new Blob([jpkResult.xml || ''], { type: 'application/xml;charset=utf-8;' });
      triggerFileDownload(blob, jpkResult.filename || 'JPK_V7M.xml');
      setXmlCopiedReadyToDownload(false);
      setCopiedMessage('');
      toast.success(lang === 'pl' ? 'Pobrano plik JPK XML!' : 'Downloaded JPK XML file!');
    } catch (err) {
      toast.error('Could not download JPK file: ' + err.message);
    }
  };

  const handleDownloadJpkPdf = async () => {
    if (jpkResult?.isBlocked || (jpkResult?.preflightWarnings?.length > 0) || !jpkResult?.declarationFields) {
      const missingIdentity = (jpkResult?.preflightWarnings || []).filter((w) => w.startsWith('MISSING_'));
      if (missingIdentity.length > 0) {
        openJpkMissingModal('v7m_pdf', missingIdentity);
        return;
      }
      toast.error(lang === 'pl' ? 'Uzupełnij dane podatnika w Ustawieniach przed pobraniem PDF.' : 'Complete taxpayer profile in Settings before downloading PDF.');
      return;
    }
    try {
      const pdfRes = await generateJpkV7mPdf({ jpkResult, settings: safeSettings });
      triggerFileDownload(pdfRes.blob(), pdfRes.filename);
      toast.success(lang === 'pl' ? 'Pobrano oficjalny formularz JPK PDF!' : 'Downloaded official JPK PDF form!');
    } catch (err) {
      toast.error((lang === 'pl' ? 'Błąd generowania PDF: ' : 'PDF generation failed: ') + err.message);
    }
  };

  const handleDownloadZusDraPdf = async () => {
    const missing = [];
    const cleanNip = String(safeSettings?.nip || '').replace(/\D/g, '');
    if (!/^[1-9]((\d[1-9])|([1-9]\d))\d{7}$/.test(cleanNip)) missing.push('MISSING_OR_INVALID_NIP');
    if (!String(safeSettings?.firstName || '').trim()) missing.push('MISSING_FIRST_NAME');
    if (!String(safeSettings?.lastName || '').trim()) missing.push('MISSING_LAST_NAME');
    const dob = safeSettings?.birthDate || decodeBirthDateFromPesel(safeSettings?.pesel || safeSettings?.ksefSignerPesel);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dob || ''))) missing.push('MISSING_BIRTH_DATE_OR_PESEL');
    if (missing.length > 0) {
      openJpkMissingModal('zus_dra_pdf', missing);
      return;
    }
    try {
      const pdfRes = await generateZusDraPdf({
        year: selectedYear,
        month: selectedMonth,
        settings: safeSettings,
        zusBreakdown: currentRow?.zus,
        prevMonthIncome: currentRow?.prevMonthIncomeForHealth || 0,
        ytdRevenue: currentRow?.cumRev || 0
      });
      triggerFileDownload(pdfRes.blob(), pdfRes.filename);
      toast.success(lang === 'pl' ? 'Pobrano formularz ZUS DRA (PDF)!' : 'Downloaded ZUS DRA (PDF) form!');
    } catch (err) {
      toast.error((lang === 'pl' ? 'Błąd generowania ZUS DRA PDF: ' : 'ZUS DRA PDF failed: ') + err.message);
    }
  };

  // --- ZUS Calculations (Year-aware 2025/2026 + M-1 health income base + Dec->Jan ZUS cash deduction) ---
  const yearParams = getStatutoryParams(selectedYear);
  const hasCompanyNip = Boolean(String(safeSettings?.nip || '').replace(/\D/g, '').trim());
  const isTaxpayerVatExempt = safeSettings?.vatStatus === 'exempt' || safeSettings?.vatPayer === false;

  const getZusScheme = (targetYear = selectedYear, targetMonth = selectedMonth) => {
    if (!hasCompanyNip) {
      return {
        code: '—',
        title: lang === 'pl' ? 'Brak NIP firmy (0 PLN)' : 'No NIP provided (0 PLN)',
        scheme: 'inactive'
      };
    }
    const openingDateStr = safeSettings?.openingDate;
    const calcDateStr = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
    const scheme = getZusSchemeCore(openingDateStr, calcDateStr, safeSettings);
    if (scheme === 'inactive') {
      return { code: '—', title: lang === 'pl' ? 'Przed otwarciem działalności (0 PLN)' : 'Before Business Opening (0 PLN)', scheme: 'inactive' };
    }
    if (scheme === 'start') {
      return { code: '05 40 00', title: lang === 'pl' ? 'Ulga na Start (0 PLN Składki Społeczne)' : 'Start Relief (0 PLN Social Security)', scheme: 'start' };
    }
    if (scheme === 'preferential') {
      return { code: '05 70 00', title: lang === 'pl' ? 'Preferencyjny ZUS (Mały ZUS)' : 'Preferential ZUS', scheme: 'preferential' };
    }
    if (scheme === 'maly_zus_plus') {
      return { code: '05 90 00', title: lang === 'pl' ? 'Mały ZUS Plus (05 90 00)' : 'Mały ZUS Plus (05 90 00)', scheme: 'maly_zus_plus' };
    }
    return { code: '05 10 00', title: lang === 'pl' ? 'Standardowy ZUS (Duży ZUS)' : 'Standard ZUS', scheme: 'standard' };
  };

  const getMonthPitStats = (y, m) => {
    const mStr = `${y}-${String(m).padStart(2, '0')}`;
    const mRev = safeInvoices
      .filter(inv => {
        const d = getPitRevenueDateYmd(inv, safeSettings, `${mStr}-31`);
        return d && d.startsWith(mStr);
      })
      .reduce((sum, inv) => sum + (Number(inv?.summaryPln?.net ?? inv?.summary?.net ?? inv?.netAmount) || 0), 0);
    const mCost = safeExpenses
      .filter(exp => {
        const d = getPitExpenseDateYmd(exp, safeSettings);
        return d && d.startsWith(mStr);
      })
      .reduce((sum, exp) => sum + getEffectiveExpenseTaxAmounts(exp, safeSettings).netPln, 0);
    return { mRev, mCost };
  };

  // Prior-year December seed (Dec health from Nov income; ryczałt tier on full prior-year revenue): shared helper
  const zeroZus = { social: { base: 0, pension: 0, disability: 0, sickness: 0, accident: 0, fp_fs: 0, total: 0 }, health: 0, total: 0 };
  const { decZus: prevDecZus, janHealthIncome } = hasCompanyNip
    ? computePriorDecemberSeed({ year: selectedYear, invoices: safeInvoices, expenses: safeExpenses, settings: safeSettings })
    : { decZus: zeroZus, janHealthIncome: 0 };

  // Build authoritative 12-month schedule for selectedYear
  const monthStatsCache = {};
  const yearSchedule = [];
  let runCumRev = 0;
  let runCumCost = 0;
  let runCumSocialPaid = 0;
  let runCumHealthDeductible = 0;
  let runPrevPitPaid = 0;
  let prevSocialDue = prevDecZus.social.total;
  let prevHealthDue = prevDecZus.health;
  let prevMonthIncomeForHealth = janHealthIncome;
  const healthIncomeOf = createHealthIncomeTracker();
  const ryczaltRate = Number(safeSettings?.ryczaltRate) || 0.085;

  for (let m = 1; m <= 12; m++) {
    const mStr = `${selectedYear}-${String(m).padStart(2, '0')}`;
    const { mRev, mCost } = getMonthPitStats(selectedYear, m);
    monthStatsCache[m] = { mRev, mCost };
    runCumRev += mRev;
    runCumCost += mCost;

    const socialPaidInM = prevSocialDue;
    const healthPaidInM = prevHealthDue;
    runCumSocialPaid += socialPaidInM;

    const zusM = hasCompanyNip
      ? computeMonthlyZusBreakdown({
          settings: safeSettings,
          year: selectedYear,
          month: m,
          prevMonthIncomeForHealth,
          cumulativeYtdRevenue: runCumRev,
          cumulativeYtdSocialPaid: runCumSocialPaid
        })
      : {
          scheme: 'inactive',
          isActive: false,
          suspension: getMonthSuspensionInfo(safeSettings, selectedYear, m),
          isSocialExempt: true,
          social: { base: 0, pension: 0, disability: 0, sickness: 0, accident: 0, fp_fs: 0, total: 0 },
          health: 0,
          total: 0
        };

    let mHealthDed = 0;
    if (taxScheme === 'ryczalt') {
      mHealthDed = Math.round(healthPaidInM * 0.5 * 100) / 100;
      runCumHealthDeductible += mHealthDed;
    } else if (taxScheme === 'flat') {
      const remCap = Math.max(0, yearParams.flatTaxHealthCap - runCumHealthDeductible);
      mHealthDed = Math.round(Math.min(healthPaidInM, remCap) * 100) / 100;
      runCumHealthDeductible += mHealthDed;
    }

    let mPit = 0;
    if (taxScheme === 'ryczalt') {
      const base = Math.round(Math.max(0, runCumRev - runCumSocialPaid - runCumHealthDeductible));
      const taxYtd = Math.round(base * ryczaltRate);
      mPit = Math.max(0, taxYtd - runPrevPitPaid);
      runPrevPitPaid += mPit;
    } else if (taxScheme === 'flat') {
      const base = Math.round(Math.max(0, runCumRev - runCumCost - runCumSocialPaid - runCumHealthDeductible));
      const taxYtd = Math.round(base * 0.19);
      mPit = Math.max(0, taxYtd - runPrevPitPaid);
      runPrevPitPaid += mPit;
    } else {
      const base = Math.round(Math.max(0, runCumRev - runCumCost - runCumSocialPaid));
      const taxYtd = base <= 120000 ? Math.max(0, Math.round(base * 0.12 - 3600)) : Math.round(10800 + (base - 120000) * 0.32);
      mPit = Math.max(0, taxYtd - runPrevPitPaid);
      runPrevPitPaid += mPit;
    }

    yearSchedule.push({
      monthNum: m,
      mStr,
      rev: mRev,
      cost: mCost,
      cumRev: runCumRev,
      cumCost: runCumCost,
      cumSocialPaid: runCumSocialPaid,
      socialPaidInM,
      healthPaidInM,
      healthDedInM: mHealthDed,
      cumHealthDed: runCumHealthDeductible,
      prevMonthIncomeForHealth,
      zus: zusM,
      pitAdvance: mPit
    });

    prevSocialDue = zusM.social.total;
    prevHealthDue = zusM.health;
    prevMonthIncomeForHealth = healthIncomeOf(mRev - mCost - socialPaidInM, mRev !== 0 || mCost !== 0);
  }

  const currentRow = yearSchedule[selectedMonth - 1];
  const currentScheme = getZusScheme();
  const sicknessOptIn = safeSettings?.sicknessOptIn !== false;
  const monthSuspension = currentRow.zus.suspension;
  const monthSickLeave = currentRow.zus.sickLeave;
  const _isSocialExempt = currentRow.zus.isSocialExempt;
  const socialBase = currentRow.zus.social.base;
  const emerytalne = currentRow.zus.social.pension;
  const rentowe = currentRow.zus.social.disability;
  const chorobowe = currentRow.zus.social.sickness;
  const wypadkowe = currentRow.zus.social.accident;
  const fpFs = currentRow.zus.social.fp_fs;

  const ytdRevenue = currentRow.cumRev;
  const ytdExpenses = currentRow.cumCost;
  const healthInsurance = currentRow.zus.health;
  const totalZusDue = currentRow.zus.total;
  const effectiveYtdRevenueForHealth = Math.max(0, ytdRevenue - currentRow.cumSocialPaid);

  const [tier1H, tier2H] = yearParams.ryczaltHealthTiers;
  let healthTierText = lang === 'pl' ? 'Próg 1 (≤ 60 000 PLN)' : 'Tier 1 (≤ 60k PLN YTD)';
  let annualHealthRateText = '';
  if (currentRow.zus.scheme === 'inactive') {
    healthTierText = lang === 'pl' ? 'Przed otwarciem działalności (0 PLN)' : 'Before Business Opening (0 PLN)';
    annualHealthRateText = '—';
  } else if (monthSuspension.isFullySuspended) {
    healthTierText = lang === 'pl' ? 'Działalność zawieszona (0 PLN)' : 'Business Suspended (0 PLN)';
    annualHealthRateText = '—';
  } else if (taxScheme === 'ryczalt') {
    if (effectiveYtdRevenueForHealth <= 60000) healthTierText = lang === 'pl' ? 'Próg 1 (≤ 60 000 PLN)' : 'Tier 1 (≤ 60k PLN YTD)';
    else if (effectiveYtdRevenueForHealth <= 300000) healthTierText = lang === 'pl' ? 'Próg 2 (60k - 300k PLN)' : 'Tier 2 (60k - 300k PLN YTD)';
    else healthTierText = lang === 'pl' ? 'Próg 3 (> 300 000 PLN)' : 'Tier 3 (> 300k PLN YTD)';
    annualHealthRateText = 'Ryczałt 9%';
  } else if (taxScheme === 'flat') {
    healthTierText = lang === 'pl'
      ? `4.9% dochodu M-1 (min. ${yearParams.minHealthScaleFlat.toFixed(2)} PLN)`
      : `4.9% of M-1 income (min. ${yearParams.minHealthScaleFlat.toFixed(2)} PLN)`;
    annualHealthRateText = 'Liniowy 4.9%';
  } else {
    healthTierText = lang === 'pl'
      ? `9.0% dochodu M-1 (min. ${yearParams.minHealthScaleFlat.toFixed(2)} PLN)`
      : `9.0% of M-1 income (min. ${yearParams.minHealthScaleFlat.toFixed(2)} PLN)`;
    annualHealthRateText = 'Skala 9.0%';
  }
  void tier1H; void tier2H;

  // --- ZUS Health Annual Reconciliation (Contribution Year: Feb Y .. Jan Y+1 per Art. 81 ust. 2: P1-11) ---
  let accumulatedHealthPaidYtd = 0;
  let totalYtdSocialPaid = 0;
  let activeMonthsYtd = 0;
  for (let m = 1; m <= selectedMonth; m++) {
    const r = yearSchedule[m - 1];
    // Art. 81 ust. 2b/2c: income is reduced by social contributions actually PAID in the year (Dec Y-1 .. Nov Y due)
    totalYtdSocialPaid += r.socialPaidInM || 0;
    if (!r.zus.isActive || r.zus.scheme === 'inactive' || r.zus.suspension.isFullySuspended) continue;
    activeMonthsYtd++;
    accumulatedHealthPaidYtd += r.zus.health;
  }
  // If closed full calendar year (selectedMonth === 12 and selectedYear < currentYear), check contribution year Feb Y..Jan Y+1
  const nextJanHealthEst = (selectedMonth === 12 && hasCompanyNip && !isMonthFullySuspended(safeSettings, selectedYear + 1, 1))
    ? computeMonthlyZusBreakdown({
        settings: safeSettings,
        year: selectedYear + 1,
        month: 1,
        prevMonthIncomeForHealth,
        cumulativeYtdRevenue: 0,
        cumulativeYtdSocialPaid: 0
      }).health
    : 0;
  const contribYearHealthPaid = selectedMonth === 12
    // Ryczałt settles on the calendar year (Jan–Dec); skala/liniowy on the contribution year (Feb–Jan).
    ? (taxScheme === 'ryczalt'
      ? yearSchedule.reduce((s, r) => s + r.zus.health, 0)
      : yearSchedule.slice(1).reduce((s, r) => s + r.zus.health, 0) + nextJanHealthEst)
    : accumulatedHealthPaidYtd;

  const zusReconciliation = calculateZusAnnualReconciliation({
    taxScheme,
    totalAnnualRevenue: ytdRevenue,
    totalAnnualExpenses: ytdExpenses,
    totalSocialPaid: totalYtdSocialPaid,
    monthsActive: activeMonthsYtd,
    healthPaidYtd: contribYearHealthPaid,
    year: selectedYear
  });
  zusReconciliation.accumulatedPaid = Math.round(contribYearHealthPaid * 100) / 100;

  // --- Annual Tax Return Calculations (Full Year) ---
  const maxAnnualMonth = selectedYear === currentYear ? currentMonth : 12;
  const annualRevenue = yearSchedule.slice(0, maxAnnualMonth).reduce((s, r) => s + r.rev, 0);
  const annualCosts = yearSchedule.slice(0, maxAnnualMonth).reduce((s, r) => s + r.cost, 0);
  const annualProfit = Math.max(0, annualRevenue - annualCosts);
  const annualSocialPaid = Math.round(yearSchedule.slice(0, maxAnnualMonth).reduce((s, r) => s + r.socialPaidInM, 0) * 100) / 100;
  const allYearHealthPaid = Math.round(yearSchedule.slice(0, maxAnnualMonth).reduce((s, r) => s + r.healthPaidInM, 0) * 100) / 100;

  let annualHealthDeductible = 0;
  if (taxScheme === 'ryczalt') {
    annualHealthDeductible = Math.round(allYearHealthPaid * 0.5 * 100) / 100;
  } else if (taxScheme === 'flat') {
    annualHealthDeductible = Math.min(yearParams.flatTaxHealthCap, allYearHealthPaid);
  }

  const ikzeSummary = getIkzeAnnualSummary(safeSettings, selectedYear);
  const annualIkzeDeductible = ikzeSummary.deductible;

  const calcAnnualPitForBase = (base) => {
    if (taxScheme === 'ryczalt') return Math.round(base * ryczaltRate);
    if (taxScheme === 'flat') return Math.round(base * 0.19);
    if (base <= 30000) return 0;
    if (base <= 120000) return Math.round(base * 0.12 - 3600);
    return Math.round(10800 + (base - 120000) * 0.32);
  };

  let annualTaxBaseWithoutIkze = 0;
  let annualTaxBase = 0;
  let annualCalculatedTax = 0;
  let formCode = 'PIT-28';
  let formTitle = 'PIT-28 (Ryczałt ewidencjonowany)';

  if (taxScheme === 'ryczalt') {
    formCode = 'PIT-28';
    formTitle = lang === 'pl' ? 'PIT-28 (Ryczałt ewidencjonowany)' : 'PIT-28 (Lump-Sum Tax)';
    annualTaxBaseWithoutIkze = Math.max(0, annualRevenue - annualSocialPaid - annualHealthDeductible);
    annualTaxBase = Math.max(0, annualTaxBaseWithoutIkze - annualIkzeDeductible);
    annualCalculatedTax = calcAnnualPitForBase(annualTaxBase);
  } else if (taxScheme === 'flat') {
    formCode = 'PIT-36L';
    formTitle = lang === 'pl' ? 'PIT-36L (Podatek Liniowy 19%)' : 'PIT-36L (Flat Rate 19%)';
    annualTaxBaseWithoutIkze = Math.max(0, annualProfit - annualSocialPaid - annualHealthDeductible);
    annualTaxBase = Math.max(0, annualTaxBaseWithoutIkze - annualIkzeDeductible);
    annualCalculatedTax = calcAnnualPitForBase(annualTaxBase);
  } else {
    formCode = 'PIT-36';
    formTitle = lang === 'pl' ? 'PIT-36 (Skala Podatkowa 12% / 32%)' : 'PIT-36 (Tax Scale 12% / 32%)';
    annualTaxBaseWithoutIkze = Math.max(0, annualProfit - annualSocialPaid);
    annualTaxBase = Math.max(0, annualTaxBaseWithoutIkze - annualIkzeDeductible);
    annualCalculatedTax = calcAnnualPitForBase(annualTaxBase);
  }

  const effectiveIkzeDeducted = Math.min(annualIkzeDeductible, annualTaxBaseWithoutIkze);
  const unusedIkzeRemainder = Math.max(0, Math.round((annualIkzeDeductible - effectiveIkzeDeducted) * 100) / 100);
  const ikzeTaxSavings = Math.max(0, calcAnnualPitForBase(annualTaxBaseWithoutIkze) - annualCalculatedTax);
  const solidarityLevy = taxScheme === 'ryczalt' ? 0 : calculateSolidarityLevy(annualProfit - annualSocialPaid);
  const vatExemptLimit = getVatExemptionLimitForYear(selectedYear, safeSettings?.openingDate);

  const getDeadlineDate = (monthStr, targetDay) => {
    if (!monthStr) return '';
    const [year, month] = monthStr.split('-').map(Number);
    let nextMonth = month + 1;
    let nextYear = year;
    if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    const rawYmd = `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
    const shifted = shiftPolishDeadlineToBusinessDay(rawYmd);
    const [y, m, d] = shifted.split('-');
    return `${d}-${m}-${y}`;
  };

  const annualMonthlyBreakdown = yearSchedule.map((row) => ({
    monthId: row.monthNum,
    monthName: lang === 'pl' ? months[row.monthNum - 1].namePl : months[row.monthNum - 1].nameEn,
    revenue: row.rev,
    costs: row.cost,
    socialZus: row.zus.social.total,
    healthZus: row.zus.health,
    healthDeductible: row.healthDedInM,
    pitAdvance: row.pitAdvance
  }));
  void isInvoiceRecognizedForPit;

  // Handles dynamic file naming and printing for PDF export
  const handlePrintReport = () => {
    const originalTitle = document.title;
    let reportDocTitle = '';
    if (activeTab === 'annual_pit') {
      reportDocTitle = lang === 'pl' 
        ? `Roczne Zestawienie Podatkowe (${formCode}) ${selectedYear}` 
        : `Annual Tax Summary (${formCode}) ${selectedYear}`;
    } else if (activeTab === 'zus_dra') {
      reportDocTitle = lang === 'pl' 
        ? `Zestawienie Składek ZUS DRA ${currentMonthObj?.namePl || ''} ${selectedYear}` 
        : `ZUS DRA Summary ${currentMonthObj?.nameEn || ''} ${selectedYear}`;
    } else {
      reportDocTitle = lang === 'pl' 
        ? `Deklaracja VAT JPK_V7M ${currentMonthObj?.namePl || ''} ${selectedYear}` 
        : `JPK_V7M VAT Declaration ${currentMonthObj?.nameEn || ''} ${selectedYear}`;
    }

    try {
      document.title = reportDocTitle;
      window.print();
    } finally {
      const restoreTitle = () => {
        document.title = originalTitle;
        window.removeEventListener('afterprint', restoreTitle);
      };
      window.addEventListener('afterprint', restoreTitle);
      setTimeout(restoreTitle, 2000);
    }
  };

  return (
    <div className="tax-filings-container" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', width: '100%' }}>
      {/* Top Header */}
      <div className="tab-page-header no-print">
        <div className="tab-header-left">
          <h2 className="tab-header-title" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <FileSpreadsheet size={24} style={{ color: 'hsl(var(--accent-primary))' }} />
            <span>{lang === 'pl' ? 'Deklaracje Podatkowe i JPK' : 'Tax Filings & JPK'}</span>
          </h2>
          <p className="tab-header-subtitle">
            {lang === 'pl' 
              ? 'Generator JPK_V7M dla Ministerstwa Finansów, Asystent ZUS DRA oraz Rozliczenie Roczne PIT.' 
              : 'Ministry of Finance JPK_V7M XML generator, ZUS DRA declaration assistant, and Annual PIT tax returns.'}
          </p>
        </div>

        {/* Period Selector Dropdown & Theme Toggle */}
        <div className="tab-header-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          {activeTab !== 'accountant_hub' && (
            <div className="period-selector-pill">
              <button
                onClick={handlePrevMonth}
                aria-label="Previous month"
                disabled={isAtMinPeriod}
                style={isAtMinPeriod ? { opacity: 0.35, cursor: 'not-allowed' } : undefined}
              >
                <ChevronLeft size={16} />
              </button>
              <select
                aria-label={lang === 'pl' ? 'Wybierz miesiąc' : 'Select month'}
                value={selectedMonth}
                onChange={(e) => {
                  const nextMo = Number(e.target.value);
                  setSelectedMonth(isBeforeOpening(selectedYear, nextMo) ? openingMinMonth : nextMo);
                  setAccountantPackTarget('');
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'hsl(var(--text-primary))',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                  padding: '0.15rem 0.25rem',
                  outline: 'none'
                }}
              >
                {months.map((m) => {
                  const disabledMo = isBeforeOpening(selectedYear, m.id);
                  return (
                    <option
                      key={m.id}
                      value={m.id}
                      disabled={disabledMo}
                      style={{ background: 'hsl(var(--bg-surface))', color: disabledMo ? 'hsl(var(--text-muted))' : 'hsl(var(--text-primary))' }}
                    >
                      {lang === 'pl' ? m.namePl : m.nameEn}
                    </option>
                  );
                })}
              </select>
              <select
                aria-label={lang === 'pl' ? 'Wybierz rok' : 'Select year'}
                value={selectedYear}
                onChange={(e) => {
                  const nextYr = Number(e.target.value);
                  setSelectedYear(nextYr);
                  if (isBeforeOpening(nextYr, selectedMonth)) {
                    setSelectedMonth(openingMinMonth);
                  }
                  setAccountantPackTarget('');
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'hsl(var(--accent-primary))',
                  fontWeight: 800,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                  padding: '0.15rem 0.25rem',
                  outline: 'none'
                }}
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr} style={{ background: 'hsl(var(--bg-surface))', color: 'hsl(var(--text-primary))' }}>
                    {yr}
                  </option>
                ))}
              </select>
              <button onClick={handleNextMonth} aria-label="Next month">
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          {themeToggle}
        </div>
      </div>

      {/* Period Status Banner: block current/future month filing & warn on overdue past months */}
      {activeTab !== 'annual_pit' && !isPeriodReadyToFile && (
        <div className="no-print" style={{
          padding: '0.7rem 1rem',
          borderRadius: '8px',
          backgroundColor: 'hsla(var(--accent-warning) / 0.12)',
          border: '1px solid hsla(var(--accent-warning) / 0.35)',
          color: 'hsl(var(--accent-warning))',
          fontSize: '0.84rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          fontWeight: 500
        }}>
          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
          <span>
            {lang === 'pl'
              ? `${currentMonthObj?.namePl} ${selectedYear} trwa — deklaracje JPK_V7M, VAT i ZUS DRA za ten miesiąc można złożyć dopiero po jego zakończeniu (w kolejnym miesiącu).`
              : `${currentMonthObj?.nameEn} ${selectedYear} is still in progress — JPK_V7M, VAT, and ZUS DRA for this month can only be filed once the month ends.`}
          </span>
        </div>
      )}

      {activeTab !== 'annual_pit' && (monthSuspension.isFullySuspended || monthSuspension.isPartiallySuspended) && (
        <div className="no-print" style={{
          padding: '0.7rem 1rem',
          borderRadius: '8px',
          backgroundColor: 'hsla(var(--accent-info, 210 90% 56%) / 0.12)',
          border: '1px solid hsla(var(--accent-info, 210 90% 56%) / 0.35)',
          color: 'hsl(var(--text-primary))',
          fontSize: '0.84rem',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.55rem',
          fontWeight: 500
        }}>
          <Info size={16} style={{ flexShrink: 0, marginTop: '2px', color: 'hsl(var(--accent-primary))' }} />
          <span>
            {monthSuspension.isFullySuspended
              ? (lang === 'pl'
                  ? `Działalność zawieszona przez cały ${currentMonthObj?.namePl} ${selectedYear} (${monthSuspension.period?.start || ''} – ${monthSuspension.period?.end || 'nadal'}): ZUS społeczny i zdrowotny = 0 PLN, brak obowiązku ZUS DRA. Uwaga: zawieszenie nie wstrzymuje biegu kalendarzowego 6 mies. Ulgi na Start ani 24 mies. Preferencyjnego ZUS (aktualny etap ustawowy: ${currentScheme.title}).`
                  : `Business suspended for all of ${currentMonthObj?.nameEn} ${selectedYear} (${monthSuspension.period?.start || ''} – ${monthSuspension.period?.end || 'ongoing'}): Social & Health ZUS = 0 PLN and no ZUS DRA required. Note: suspension does not pause the 6-month Ulga na Start or 24-month Preferential ZUS calendar clock (statutory stage: ${currentScheme.title}).`)
              : (lang === 'pl'
                  ? `Częściowe zawieszenie w ${currentMonthObj?.namePl} ${selectedYear} (${monthSuspension.activeDays}/${monthSuspension.totalDays} dni aktywnych): składki społeczne ZUS są liczone proporcjonalnie, natomiast składka zdrowotna pozostaje w pełnej wysokości.`
                  : `Partial suspension in ${currentMonthObj?.nameEn} ${selectedYear} (${monthSuspension.activeDays}/${monthSuspension.totalDays} active days): ZUS social contributions are pro-rated, while Health Insurance remains full monthly rate.`)}
          </span>
        </div>
      )}

      {activeTab !== 'annual_pit' && isOverdueMonth && (((!isTaxpayerVatExempt && (!isQuarterlyVat || selectedMonth % 3 === 0)) && !isJpkSent) || (!monthSuspension.isFullySuspended && !isZusDraSent)) && (
        <div className="no-print" style={{
          padding: '0.7rem 1rem',
          borderRadius: '8px',
          backgroundColor: 'hsla(var(--accent-danger) / 0.12)',
          border: '1px solid hsla(var(--accent-danger) / 0.38)',
          color: 'hsl(var(--accent-danger))',
          fontSize: '0.84rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          fontWeight: 500
        }}>
          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
          <span>
            {lang === 'pl'
              ? `Uwaga — okres ${currentMonthObj?.namePl} ${selectedYear} jest przeterminowany! Termin złożenia deklaracji już minął; złóż zaległe rozliczenia jak najszybciej.`
              : `Overdue period — ${currentMonthObj?.nameEn} ${selectedYear} is past its statutory filing deadline. Submit any unfiled declarations as soon as possible.`}
          </span>
        </div>
      )}

      {!/^\d{10}$/.test(String(safeSettings?.nip || '').replace(/\D/g, '')) && (
        <div className="no-print" style={{
          padding: '0.7rem 1rem',
          borderRadius: '8px',
          backgroundColor: 'hsla(var(--accent-warning) / 0.12)',
          border: '1px solid hsla(var(--accent-warning) / 0.38)',
          color: 'hsl(var(--accent-warning))',
          fontSize: '0.84rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          fontWeight: 600
        }}>
          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
          <span>
            {lang === 'pl'
              ? 'Brak NIP — uzupełnij 10-cyfrowy numer NIP firmy w Ustawieniach, aby poprawnie generować deklaracje JPK, ZUS DRA i PIT.'
              : 'Missing NIP — add your 10-digit company NIP in Settings to generate valid JPK, ZUS DRA, and PIT declarations.'}
          </span>
        </div>
      )}

      {/* Unified Subtabs (Icon Dock) + Minimal Deadlines Strip */}
      <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <IconDockTabs
          activeTab={activeTab}
          onChange={setActiveTab}
          justify="equal"
          tabs={[
            { id: 'jpk', icon: FileSpreadsheet, label: biLabel(isQuarterlyVat ? 'JPK_V7K & VAT' : 'JPK_V7M & VAT', isQuarterlyVat ? 'JPK_V7K i VAT' : 'JPK_V7M i VAT') },
            { id: 'zus_dra', icon: ShieldCheck, label: biLabel('ZUS DRA Assistant', 'Asystent ZUS DRA') },
            { id: 'annual_pit', icon: Calculator, label: biLabel(`Annual PIT (${formCode})`, `Rozliczenie Roczne (${formCode})`) },
            { id: 'accountant_hub', icon: FolderArchive, label: biLabel('Accountant Pack & JPK Dispatch', 'Paczka dla Księgowego (JPK / ZIP)') },
            { id: 'period_tasks', icon: ListChecks, label: biLabel('Tasks & Deadlines', 'Zadania Okresu') }
          ]}
        />

        {(() => {
          const hubDeadlineMonthStr = `${accountantPackYear}-${String(accountantPackMonthNum).padStart(2, '0')}`;
          const deadlineMonthStr = activeTab === 'accountant_hub' && accountantPackScope !== 'pit' ? hubDeadlineMonthStr : activeMonthStr;
          const deadlineYear = activeTab === 'accountant_hub' ? accountantPackYear : selectedYear;
          return (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', fontSize: '0.76rem', alignItems: 'center', color: 'hsl(var(--text-muted))', padding: '0 0.15rem' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Calendar size={12} style={{ color: 'hsl(var(--accent-primary))' }} />
                ZUS/PIT: <strong style={{ color: 'hsl(var(--text-primary))' }}>{getDeadlineDate(deadlineMonthStr, 20)}</strong>
              </span>
              <span style={{ opacity: 0.35 }}>&bull;</span>
              <span>
                {isQuarterlyVat ? 'JPK_V7K:' : 'JPK_V7M:'} <strong style={{ color: '#34d399' }}>{getDeadlineDate(deadlineMonthStr, 25)}</strong>
                {isQuarterlyVat && (
                  <span style={{ fontSize: '0.72rem', color: isQuarterEndMonth ? '#f59e0b' : 'hsl(var(--text-muted))', marginLeft: '0.25rem' }}>
                    ({isQuarterEndMonth ? `Q${quarterNum} Podatek` : `Q${quarterNum} M${monthInQuarter}`})
                  </span>
                )}
              </span>
              <span style={{ opacity: 0.35 }}>&bull;</span>
              <span>
                {formCode}: <strong style={{ color: '#f59e0b' }}>30-04-{deadlineYear + 1}</strong>
              </span>
            </div>
          );
        })()}
      </div>

      {/* SUBTAB 1: JPK_V7M */}
      {activeTab === 'jpk' && !hasCompanyNip && (
        <div className="glass-panel no-print" style={{ padding: '2rem', border: '1px solid hsl(var(--border-color))', borderRadius: '12px', textAlign: 'center', color: 'hsl(var(--text-secondary))' }}>
          <AlertCircle size={28} style={{ color: 'hsl(var(--accent-warning))', marginBottom: '0.65rem' }} />
          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'hsl(var(--text-primary))', marginBottom: '0.35rem' }}>
            {lang === 'pl' ? 'Brak numeru NIP firmy' : 'No company NIP provided'}
          </div>
          <div style={{ fontSize: '0.88rem', maxWidth: '520px', margin: '0 auto' }}>
            {lang === 'pl'
              ? 'Uzupełnij NIP w Ustawieniach (lub kliknij „Pobierz z CEIDG”), aby automatycznie wyliczyć i wstępnie wypełnić deklarację JPK_V7M.'
              : 'Add your company NIP in Settings (or click Fill with CEIDG) to prefill JPK_V7M and VAT declarations.'}
          </div>
        </div>
      )}
      {activeTab === 'jpk' && hasCompanyNip && (
        <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {safeSettings?.vatStatus === 'exempt' && (
            <div style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.75rem',
              padding: '0.85rem 1rem',
              borderRadius: '8px',
              backgroundColor: 'hsla(var(--accent-info) / 0.12)',
              border: '1px solid hsla(var(--accent-info) / 0.35)',
              color: 'hsl(var(--text-primary))',
              fontSize: '0.85rem',
              lineHeight: 1.45
            }}>
              <ShieldCheck size={18} style={{ color: 'hsl(var(--accent-info))', flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong>{biLabel('VAT-Exempt Taxpayer (Zwolnienie podmiotowe z VAT)', 'Podatnik zwolniony podmiotowo z VAT (Art. 113 ust. 1)')}:</strong>{' '}
                {lang === 'pl'
                  ? `Twoja działalność korzysta ze zwolnienia z podatku od towarów i usług (limit na ${selectedYear} r.: ${formatPLN(vatExemptLimit)} zł${vatExemptLimit < yearParams.vatExemptionLimit ? ', proporcjonalnie do okresu działalności w roku' : ''}). ${ytdRevenue > vatExemptLimit ? 'UWAGA: sprzedaż w tym roku przekroczyła limit – zwolnienie traci moc od czynności, którą go przekroczono.' : ''} ` + 'Nie masz obowiązku składania miesięcznych deklaracji JPK_V7M ani odprowadzania podatku VAT do Urzędu Skarbowego.'
                  : `Your business is exempt from VAT under Art. 113(1) of the Polish VAT Act (${selectedYear} limit: ${formatPLN(vatExemptLimit)} PLN${vatExemptLimit < yearParams.vatExemptionLimit ? ', reduced in proportion to the part of the year in business' : ''}). ${ytdRevenue > vatExemptLimit ? 'WARNING: sales this year are above the limit – the exemption ends with the transaction that exceeded it.' : ''} ` + 'You are not required to submit monthly JPK_V7M declarations or pay VAT to the Tax Office.'}
              </div>
            </div>
          )}

          {/* Unified VAT Calculation & JPK_V7M(2) Dashboard Card */}
          <div className="glass-panel" style={{ padding: '1.35rem', border: '1px solid hsl(var(--border-color))', borderRadius: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', paddingBottom: '1rem', marginBottom: '1.15rem', borderBottom: '1px solid hsl(var(--border-color) / 0.6)' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: '1.08rem', color: 'hsl(var(--text-primary))', flexWrap: 'wrap' }}>
                  <Scale size={18} style={{ color: 'hsl(var(--accent-primary))' }} />
                  <span>{biLabel(isQuarterlyVat ? 'VAT Calculation & JPK_V7K(2) Declaration' : 'VAT Calculation & JPK_V7M(2) Declaration', isQuarterlyVat ? 'Rozliczenie VAT i Deklaracja JPK_V7K(2)' : 'Rozliczenie VAT i Deklaracja JPK_V7M(2)')}</span>
                  {isJpkSent && (
                    <span style={{
                      fontSize: '0.7rem',
                      padding: '0.15rem 0.55rem',
                      borderRadius: '12px',
                      background: 'hsla(var(--accent-success) / 0.15)',
                      color: 'hsl(var(--accent-success))',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}>
                      <CheckCircle2 size={12} /> {biLabel('SENT TO MF', 'WYSŁANE DO MF')} ({jpkSentDate || '✓'})
                    </span>
                  )}
                  {totalCostVat > 0 && totalSalesVat > 0 && (
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.2rem 0.65rem',
                      borderRadius: '20px',
                      background: 'hsla(var(--accent-success) / 0.12)',
                      border: '1px solid hsla(var(--accent-success) / 0.3)',
                      color: 'hsl(var(--accent-success))',
                      fontSize: '0.75rem',
                      fontWeight: 600
                    }}>
                      <TrendingDown size={13} />
                      {lang === 'pl'
                        ? `Koszty obniżyły VAT o ${formatPLN(totalCostVat)} PLN (-${vatReductionPct.toFixed(1)}%)`
                        : `Costs offset VAT by ${formatPLN(totalCostVat)} PLN (-${vatReductionPct.toFixed(1)}%)`}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-muted))', marginTop: '0.25rem' }}>
                  {lang === 'pl'
                    ? `Okres: ${currentMonthObj?.namePl} ${selectedYear} • Zgodny ze schemą ${isQuarterlyVat ? 'JPK_V7K(2)' : 'JPK_V7M(2)'} MF (klient-jpk.mf.gov.pl)`
                    : `Period: ${currentMonthObj?.nameEn} ${selectedYear} • Conforms to Ministry of Finance ${isQuarterlyVat ? 'JPK_V7K(2)' : 'JPK_V7M(2)'} XSD schema`}
                </div>
              </div>

              {/* Action Toolbar inside the single unified card header */}
              <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
                {/* Filing Mode Badge — clicking prompts VAT-R mode change */}
                <button
                  type="button"
                  onClick={() => setShowVatRModal(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    fontSize: '0.78rem',
                    padding: '0.38rem 0.7rem',
                    borderRadius: '6px',
                    backgroundColor: 'hsla(var(--text-primary) / 0.05)',
                    border: '1px solid hsla(var(--text-primary) / 0.12)',
                    color: 'hsl(var(--text-secondary))',
                    cursor: 'pointer'
                  }}
                  title={lang === 'pl'
                    ? 'Kliknij, aby zmienić tryb rozliczeń VAT przez formularz VAT-R'
                    : 'Click to change VAT filing mode (VAT-R assistant)'}
                >
                  <Lock size={12} style={{ color: 'hsl(var(--accent-primary))' }} />
                  <span style={{ fontWeight: 600 }}>
                    {isQuarterlyVat
                      ? (lang === 'pl' ? 'Kwartalny (JPK_V7K) • Zablokowany' : 'Quarterly (JPK_V7K) • Locked')
                      : (lang === 'pl' ? 'Miesięczny (JPK_V7M) • Zablokowany' : 'Monthly (JPK_V7M) • Locked')}
                  </span>
                </button>

                <button
                  className="btn btn-primary"
                  onClick={handleDownloadJpk}
                  disabled={!isPeriodReadyToFile}
                  title={!isPeriodReadyToFile
                    ? (lang === 'pl' ? 'Dostępne po zakończeniu miesiąca' : 'Available after the month ends')
                    : undefined}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.82rem',
                    padding: '0.42rem 0.85rem',
                    ...(!isPeriodReadyToFile ? { opacity: 0.45, cursor: 'not-allowed' } : {})
                  }}
                >
                  <Download size={15} /> {xmlCopiedReadyToDownload
                    ? biLabel(isQuarterlyVat ? 'Click again to download JPK_V7K.xml' : 'Click again to download JPK_V7M.xml', isQuarterlyVat ? 'Kliknij ponownie, aby pobrać JPK_V7K.xml' : 'Kliknij ponownie, aby pobrać JPK_V7M.xml')
                    : biLabel(isQuarterlyVat ? 'Download JPK_V7K.xml' : 'Download JPK_V7M.xml', isQuarterlyVat ? 'Pobierz JPK_V7K.xml' : 'Pobierz JPK_V7M.xml')}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleDownloadJpkPdf}
                  disabled={!isPeriodReadyToFile}
                  title={!isPeriodReadyToFile
                    ? (lang === 'pl' ? 'Dostępne po zakończeniu miesiąca' : 'Available after the month ends')
                    : (lang === 'pl' ? 'Pobierz oficjalny 2-stronicowy formularz JPK_V7M (PDF)' : 'Download official 2-page JPK_V7M declaration (PDF)')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.82rem',
                    padding: '0.42rem 0.85rem',
                    ...(!isPeriodReadyToFile ? { opacity: 0.45, cursor: 'not-allowed' } : {})
                  }}
                >
                  <FileText size={15} /> {biLabel(isQuarterlyVat ? 'JPK_V7K PDF' : 'JPK_V7M PDF', isQuarterlyVat ? 'Formularz JPK_V7K PDF' : 'Formularz JPK_V7M PDF')}
                </button>

                {isJpkSent ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => handleUnmarkFiling('jpk')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      backgroundColor: 'hsla(var(--accent-success) / 0.15)',
                      color: 'hsl(var(--accent-success))',
                      border: '1px solid hsla(var(--accent-success) / 0.4)',
                      fontWeight: 600,
                      fontSize: '0.82rem',
                      padding: '0.42rem 0.75rem'
                    }}
                  >
                    <CheckCircle2 size={14} /> {biLabel('Sent', 'Wysłane')}
                  </button>
                ) : isPeriodReadyToFile ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const now = new Date();
                      const pad = (n) => String(n).padStart(2, '0');
                      setFilingDateInput(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
                      setFilingConfirmModal({
                        type: 'jpk',
                        title: isQuarterlyVat ? 'JPK_V7K' : 'JPK_V7M',
                        label: lang === 'pl' 
                          ? (isQuarterlyVat ? 'deklarację JPK_V7K' : 'deklarację JPK_V7M')
                          : (isQuarterlyVat ? 'JPK_V7K declaration' : 'JPK_V7M declaration'),
                        monthStr: activeMonthStr,
                        destination: 'klient-jpk.mf.gov.pl (Urząd Skarbowy)'
                      });
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      backgroundColor: 'hsla(var(--accent-info) / 0.15)',
                      color: 'hsl(var(--accent-info))',
                      border: '1px solid hsla(var(--accent-info) / 0.4)',
                      fontWeight: 600,
                      fontSize: '0.82rem',
                      padding: '0.42rem 0.75rem'
                    }}
                  >
                    <Send size={14} /> {biLabel('Mark as Sent to MF', 'Oznacz jako wysłane')}
                  </button>
                ) : null}
              </div>
            </div>

            {copiedMessage && (
              <div style={{ marginBottom: '1rem', padding: '0.6rem 0.85rem', borderRadius: '6px', backgroundColor: 'hsla(var(--accent-success) / 0.15)', color: 'hsl(var(--accent-success))', fontWeight: 600, fontSize: '0.82rem' }}>
                ✓ {copiedMessage}
              </div>
            )}

            {/* 12-Month Statutory Lock Status & Expiry Notification Banner */}
            {isQuarterlyVat && (
              <div style={{
                marginBottom: '1rem',
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                backgroundColor: vatLockStatus.isApproachingExpiry
                  ? 'hsla(var(--accent-warning) / 0.12)'
                  : (vatLockStatus.isEligibleToSwitch ? 'hsla(var(--accent-success) / 0.08)' : 'hsla(var(--text-primary) / 0.03)'),
                border: `1px solid ${
                  vatLockStatus.isApproachingExpiry
                    ? 'hsla(var(--accent-warning) / 0.35)'
                    : (vatLockStatus.isEligibleToSwitch ? 'hsla(var(--accent-success) / 0.25)' : 'hsla(var(--text-primary) / 0.08)')
                }`,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '1rem',
                flexWrap: 'wrap',
                fontSize: '0.82rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <Clock size={18} style={{
                    color: vatLockStatus.isApproachingExpiry
                      ? 'hsl(var(--accent-warning))'
                      : (vatLockStatus.isEligibleToSwitch ? 'hsl(var(--accent-success))' : 'hsl(var(--text-muted))'),
                    flexShrink: 0
                  }} />
                  <div>
                    <div style={{ fontWeight: 700 }}>
                      {vatLockStatus.isApproachingExpiry
                        ? biLabel(
                            `Statutory Lock Approaching Expiry: ${vatLockStatus.monthsElapsed}/12 months completed`,
                            `Zbliża się koniec 12-miesięcznego okresu rozliczeń kwartalnych: ukończono ${vatLockStatus.monthsElapsed} z 12 m-cy`
                          )
                        : (vatLockStatus.isEligibleToSwitch
                            ? biLabel(
                                `12-Month Lock Period Completed (${vatLockStatus.quartersElapsed} quarters). You can switch to monthly JPK_V7M.`,
                                `12-miesięczny okres związania upłynął (${vatLockStatus.quartersElapsed} kwartały). Możesz powrócić do rozliczeń miesięcznych JPK_V7M.`
                              )
                            : biLabel(
                                `Quarterly VAT Lock Status: Month ${vatLockStatus.monthsElapsed + 1}/12 (Art. 99 sec. 5 VAT Act)`,
                                `Okres związania rozliczeniem kwartalnym: Miesiąc ${vatLockStatus.monthsElapsed + 1} z 12 (Art. 99 ust. 5 ustawy o VAT)`
                              ))}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                      {vatLockStatus.isApproachingExpiry
                        ? biLabel(
                            `Remaining: ${vatLockStatus.monthsRemaining} month(s). If you want to switch to monthly JPK_V7M, you can file form VAT-R online now (free, 2 mins).`,
                            `Pozostało: ${vatLockStatus.monthsRemaining} m-ce. Jeśli planujesz powrót do miesięcznego JPK_V7M, możesz już złożyć bezpłatną aktualizację VAT-R online.`
                          )
                        : (vatLockStatus.isEligibleToSwitch
                            ? biLabel(
                                'You are legally free to change to monthly filings before the start of any new tax period.',
                                'W dowolnym momencie możesz złożyć formularz VAT-R i powrócić do miesięcznych deklaracji JPK_V7M.'
                              )
                            : biLabel(
                                `Minimum statutory lock: 12 consecutive months (4 quarters) from ${vatLockStatus.startDate}.`,
                                `Ustawowy okres minimalny: 12 kolejnych miesięcy (4 kwartały) od dnia ${vatLockStatus.startDate}.`
                              ))}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowVatRModal(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.78rem',
                    padding: '0.35rem 0.75rem',
                    backgroundColor: vatLockStatus.isApproachingExpiry || vatLockStatus.isEligibleToSwitch ? 'hsla(var(--accent-primary) / 0.12)' : 'transparent',
                    border: '1px solid hsla(var(--accent-primary) / 0.25)',
                    color: 'hsl(var(--accent-primary))',
                    fontWeight: 600
                  }}
                >
                  <FileText size={13} />
                  <span>{biLabel('VAT-R Assistant (2 mins)', 'Asystent VAT-R (2 min online)')}</span>
                </button>
              </div>
            )}

            {/* Clean 3-Metric KPI Strip */}
            {isQuarterlyVat && (
              <div style={{
                marginBottom: '1rem',
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                backgroundColor: isQuarterEndMonth ? 'hsla(var(--accent-success) / 0.12)' : 'hsla(var(--accent-info) / 0.12)',
                border: `1px solid ${isQuarterEndMonth ? 'hsla(var(--accent-success) / 0.3)' : 'hsla(var(--accent-info) / 0.3)'}`,
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                fontSize: '0.82rem'
              }}>
                <Info size={18} style={{ color: isQuarterEndMonth ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-info))', flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 700, color: isQuarterEndMonth ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-info))' }}>
                    {biLabel(
                      `Quarterly VAT (JPK_V7K) — Q${quarterNum} (${monthInQuarter}/3: ${isQuarterEndMonth ? 'Full Declaration + Evidence' : 'Evidence Only'})`,
                      `Rozliczenie kwartalne VAT (JPK_V7K) — Q${quarterNum} (${monthInQuarter}/3: ${isQuarterEndMonth ? 'Deklaracja + Ewidencja' : 'Tylko Ewidencja'})`
                    )}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                    {isQuarterEndMonth
                      ? biLabel(
                          `This is the closing month of Quarter ${quarterNum}. JPK_V7K includes the full VAT-7K declaration aggregating all 3 months of Q${quarterNum}. Tax payable is due on the 25th of next month.`,
                          `To jest miesiąc kończący kwartał Q${quarterNum}. Plik JPK_V7K zawiera deklarację VAT-7K sumującą 3 miesiące kwartału. Podatek VAT płatny do 25. dnia następnego miesiąca.`
                        )
                      : biLabel(
                          `In months 1 and 2 of the quarter, only the purchase and sales evidence is submitted to MF. Payment of VAT is deferred to the end of Q${quarterNum}. Net VAT to pay for this single month is 0 PLN.`,
                          `W miesiącach 1 i 2 kwartału do Urzędu Skarbowego wysyłana jest wyłącznie część ewidencyjna (zakupy i sprzedaż). Zapłata podatku VAT jest odroczona do końca Q${quarterNum}. Kwota do zapłaty za ten miesiąc wynosi 0 PLN.`
                        )}
                  </div>
                </div>
              </div>
            )}

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '1rem',
              paddingBottom: '1.15rem',
              marginBottom: '1.15rem',
              borderBottom: '1px solid hsl(var(--border-color) / 0.6)'
            }}>
              <div style={{ paddingLeft: '0.75rem', borderLeft: '3px solid hsl(var(--accent-primary))' }} data-tooltip={biLabel('VAT collected on your sales invoices (reported in JPK_V7M Sprzedaż)', 'Podatek VAT od wystawionych faktur sprzedaży (część Sprzedaż w JPK_V7M)')}>
                <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase', fontWeight: 700 }}>
                  {biLabel('+ Output VAT (Sales Invoices)', '+ VAT Należny (Faktury Sprzedaży)')}
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'hsl(var(--accent-primary))', marginTop: '0.15rem' }}>
                  + {formatPLN(totalSalesVat)} PLN
                </div>
                <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                  {salesVatItems.length} {lang === 'pl' ? 'faktur(y)' : 'invoice(s)'} &bull; Netto: <strong>{formatPLN(jpkResult?.summary?.netSales)} PLN</strong>
                </div>
              </div>

              <div style={{ paddingLeft: '0.75rem', borderLeft: '3px solid #60a5fa' }} data-tooltip={biLabel('Deductible VAT from business cost invoices (100% standard, 50% mixed-use car)', 'Odliczalny VAT z faktur kosztowych (100% standardowo, 50% dla auta mieszanego)')}>
                <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase', fontWeight: 700 }}>
                  {biLabel('− Input VAT (Deductible Costs)', '− VAT Naliczony (Koszty)')}
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#60a5fa', marginTop: '0.15rem' }}>
                  − {formatPLN(totalCostVat)} PLN
                </div>
                <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                  {costVatItems.length} {lang === 'pl' ? 'faktur(y)' : 'invoice(s)'} &bull; Netto: <strong>{formatPLN(jpkResult?.summary?.netPurchases)} PLN</strong>
                </div>
              </div>

              <div style={{
                paddingLeft: '0.75rem',
                borderLeft: `3px solid ${
                  isQuarterlyVat && !isQuarterEndMonth
                    ? 'hsl(var(--accent-info))'
                    : (isVatPaid ? 'hsl(var(--accent-success))' : (roundedVatToPay > 0 ? 'hsl(var(--accent-danger))' : 'hsl(var(--accent-success))'))
                }`
              }}>
                <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span>
                    {isQuarterlyVat && !isQuarterEndMonth
                      ? biLabel('= Due this month (Deferred)', '= Do zapłaty w tym m-cu (Odroczone)')
                      : (isQuarterlyVat && isQuarterEndMonth
                          ? biLabel(`= Joint VAT Q${quarterNum} (VAT-7K)`, `= Łączny VAT za Q${quarterNum} (VAT-7K)`)
                          : biLabel('= Net VAT to Settle', '= Wynik Rozliczenia VAT'))}
                  </span>
                  {isVatPaid && (
                    <span style={{ fontSize: '0.66rem', padding: '0.1rem 0.45rem', borderRadius: '10px', background: 'hsla(var(--accent-success) / 0.15)', color: 'hsl(var(--accent-success))', fontWeight: 700 }}>
                      ✓ {biLabel('PAID', 'OPŁACONE')}
                    </span>
                  )}
                  {isQuarterlyVat && !isQuarterEndMonth && (
                    <span style={{ fontSize: '0.66rem', padding: '0.1rem 0.45rem', borderRadius: '10px', background: 'hsla(var(--accent-info) / 0.15)', color: 'hsl(var(--accent-info))', fontWeight: 700 }}>
                      {biLabel(`M${monthInQuarter}/3 DEFERRED`, `M${monthInQuarter}/3 ODROCZONE`)}
                    </span>
                  )}
                </div>
                <div style={{
                  fontSize: '1.4rem',
                  fontWeight: 800,
                  color: isQuarterlyVat && !isQuarterEndMonth
                    ? 'hsl(var(--accent-info))'
                    : (isVatPaid ? 'hsl(var(--accent-success))' : (roundedVatToPay > 0 ? 'hsl(var(--accent-danger))' : 'hsl(var(--accent-success))')),
                  marginTop: '0.15rem'
                }}>
                  = {isQuarterlyVat && !isQuarterEndMonth ? '0,00 PLN' : `${formatPLN(roundedVatToPay > 0 ? roundedVatToPay : exactNetVat)} PLN`}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                  {isQuarterlyVat && !isQuarterEndMonth
                    ? (lang === 'pl'
                        ? `Bilans miesiąca: ${formatPLN(exactNetVat)} PLN • Płatność odroczona do końca Q${quarterNum}`
                        : `Month balance: ${formatPLN(exactNetVat)} PLN • Deferred to end of Q${quarterNum}`)
                    : (roundedVatToPay > 0
                        ? (lang === 'pl' ? `Do zapłaty: ${formatPLN(roundedVatToPay)} PLN • Termin: 25.` : `To pay: ${formatPLN(roundedVatToPay)} PLN • Due: 25th`)
                        : (lang === 'pl' ? `Nadwyżka: ${formatPLN(roundedVatCarryover)} PLN na kolejny okres` : `Carryover: ${formatPLN(roundedVatCarryover)} PLN to next period`))}
                </div>
              </div>
            </div>

            {/* Collapsible Two-Column Document Itemization */}
            <div style={{ borderTop: '1px solid hsl(var(--border-color) / 0.45)', paddingTop: '0.85rem' }}>
              <button
                type="button"
                onClick={() => setShowVatBreakdown(v => !v)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'hsl(var(--text-secondary))'
                }}
              >
                {showVatBreakdown ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                <span>
                  {lang === 'pl'
                    ? `${showVatBreakdown ? 'Ukryj' : 'Pokaż'} listę dokumentów (${salesVatItems.length} sprzedaży, ${costVatItems.length} kosztów)`
                    : `${showVatBreakdown ? 'Hide' : 'Show'} invoice breakdown (${salesVatItems.length} sales, ${costVatItems.length} cost)`}
                </span>
              </button>

              {showVatBreakdown && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.25rem', marginTop: '0.9rem' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', paddingBottom: '0.4rem', borderBottom: '1px solid hsl(var(--border-color) / 0.6)' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'hsl(var(--accent-primary))' }}>
                        <FileText size={14} />
                        {biLabel('Sales Invoices (+ Output VAT)', 'Faktury Sprzedaży (+ VAT Należny)')}
                      </div>
                      <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'hsl(var(--accent-primary))' }}>
                        + {formatPLN(totalSalesVat)} PLN
                      </span>
                    </div>
                    {salesVatItems.length === 0 ? (
                      <div style={{ padding: '0.5rem 0', fontSize: '0.8rem', color: 'hsl(var(--text-muted))' }}>
                        {lang === 'pl' ? 'Brak faktur sprzedaży w wybranym miesiącu' : 'No sales invoices recorded for this month'}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        {salesVatItems.map((inv, i) => (
                          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', padding: '0.45rem 0', borderBottom: '1px solid hsl(var(--border-color) / 0.25)' }}>
                            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', paddingRight: '0.5rem' }}>
                              <div style={{ fontWeight: 600 }}>{inv.num}</div>
                              <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))' }}>{inv.party}</div>
                            </div>
                            <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <div style={{ fontWeight: 700, color: 'hsl(var(--accent-primary))' }}>+ {formatPLN(inv.vat)} PLN</div>
                              <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))' }}>Net: {formatPLN(inv.net)} PLN</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', paddingBottom: '0.4rem', borderBottom: '1px solid hsl(var(--border-color) / 0.6)' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#60a5fa' }}>
                        <Layers size={14} />
                        {biLabel('Cost Invoices (− Deductible VAT)', 'Faktury Kosztowe (− VAT do Odliczenia)')}
                      </div>
                      <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#60a5fa' }}>
                        − {formatPLN(totalCostVat)} PLN
                      </span>
                    </div>
                    {costVatItems.length === 0 ? (
                      <div style={{ padding: '0.5rem 0', fontSize: '0.8rem', color: 'hsl(var(--text-muted))' }}>
                        {lang === 'pl' ? 'Brak faktur kosztowych w wybranym miesiącu' : 'No cost invoices recorded for this month'}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        {costVatItems.map((exp, i) => (
                          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', padding: '0.45rem 0', borderBottom: '1px solid hsl(var(--border-color) / 0.25)' }}>
                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', paddingRight: '0.5rem' }}>
                          <div style={{ fontWeight: 600 }}>{exp.num}</div>
                          <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))' }}>{exp.party}</div>
                        </div>
                        <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ fontWeight: 700, color: '#60a5fa' }}>− {formatPLN(exp.vat)} PLN</div>
                          <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))' }}>Net: {formatPLN(exp.net)} PLN</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: ZUS DRA Assistant */}
      {activeTab === 'zus_dra' && !hasCompanyNip && (
        <div className="glass-panel no-print" style={{ padding: '2rem', border: '1px solid hsl(var(--border-color))', borderRadius: '12px', textAlign: 'center', color: 'hsl(var(--text-secondary))' }}>
          <AlertCircle size={28} style={{ color: 'hsl(var(--accent-warning))', marginBottom: '0.65rem' }} />
          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'hsl(var(--text-primary))', marginBottom: '0.35rem' }}>
            {lang === 'pl' ? 'Brak numeru NIP firmy' : 'No company NIP provided'}
          </div>
          <div style={{ fontSize: '0.88rem', maxWidth: '520px', margin: '0 auto' }}>
            {lang === 'pl'
              ? 'Uzupełnij NIP w Ustawieniach (lub kliknij „Pobierz z CEIDG”), aby automatycznie wyliczyć składki i deklarację ZUS DRA.'
              : 'Add your company NIP in Settings (or click Fill with CEIDG) to calculate ZUS DRA contributions.'}
          </div>
        </div>
      )}
      {activeTab === 'zus_dra' && hasCompanyNip && (
        <div className="glass-panel no-print" style={{ padding: '1.5rem', border: '1px solid hsl(var(--border-color))', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Section 1: Scheme Header & Total Due Banner */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1.25rem', paddingBottom: '1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.7)' }}>
            <div>
              <div style={{ display: 'inline-block', padding: '0.2rem 0.5rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 800, backgroundColor: 'hsla(var(--accent-primary) / 0.15)', color: 'hsl(var(--accent-primary))', marginBottom: '0.4rem' }}>
                {lang === 'pl' ? `KOD TYTUŁU UBEZPIECZENIA: ${currentScheme.code}` : `INSURANCE TITLE CODE: ${currentScheme.code}`}
              </div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                {currentScheme.title}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'hsl(var(--text-muted))', marginTop: '0.25rem' }}>
                {lang === 'pl' 
                  ? `Okres rozliczeniowy: ${currentMonthObj?.namePl} ${selectedYear} | Termin wpłaty i deklaracji: 20. dzień nast. m-ca` 
                  : `Settlement Period: ${currentMonthObj?.nameEn} ${selectedYear} | Deadline: 20th of next month`}
              </div>
            </div>

            <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
              <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {isZusPaid && (
                  <span style={{ 
                    fontSize: '0.68rem', 
                    padding: '0.12rem 0.5rem', 
                    borderRadius: '12px', 
                    background: 'hsla(var(--accent-success) / 0.15)', 
                    color: 'hsl(var(--accent-success))', 
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem'
                  }}>
                    <CheckCircle2 size={11} /> {biLabel('PAID', 'OPŁACONE')}
                  </span>
                )}
                <span>{biLabel('Total ZUS Due', 'Łączna kwota do wpłaty na ZUS')}:</span>
              </div>
              <div style={{ fontSize: '1.75rem', fontWeight: 800, color: isZusPaid ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-primary))', marginTop: '0.1rem' }}>
                {formatPLN(totalZusDue)} PLN
              </div>
              <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-muted))', marginTop: '0.15rem' }}>
                {isZusPaid ? (
                  <span style={{ color: 'hsl(var(--accent-success))', fontWeight: 600 }}>
                    ✓ {lang === 'pl' ? `Opłacono: ${zusPaidTimestamp || zusPaidDate || 'Tak'}` : `Paid on: ${zusPaidTimestamp || zusPaidDate || 'Yes'}`}
                  </span>
                ) : (
                  <>{biLabel('ZUS Account', 'Konto')}: <strong>{safeSettings?.zusAccount || (lang === 'pl' ? 'Brak w ustawieniach' : 'Not configured')}</strong></>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Form Breakdown Table */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'hsl(var(--text-primary))', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <ShieldCheck size={18} style={{ color: 'hsl(var(--accent-primary))' }} />
                {biLabel('Values to enter into PUE ZUS / ePłatnik form (ZUS DRA)', 'Wartości do wpisania w formularzu PUE ZUS / ePłatnik (ZUS DRA)')}
              </h3>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleDownloadZusDraPdf}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', padding: '0.45rem 0.9rem' }}
              >
                <Download size={15} /> {biLabel('Download ZUS DRA (PDF)', 'Pobierz formularz ZUS DRA (PDF)')}
              </button>
            </div>

            {monthSickLeave?.hasSickLeave && (
              <div style={{
                marginBottom: '1rem',
                padding: '0.75rem 0.95rem',
                borderRadius: 'var(--radius-md)',
                backgroundColor: monthSickLeave.proRatedApplied
                  ? 'hsla(var(--accent-info) / 0.09)'
                  : 'hsla(var(--accent-warning) / 0.09)',
                border: `1px solid ${monthSickLeave.proRatedApplied ? 'hsla(var(--accent-info) / 0.35)' : 'hsla(var(--accent-warning) / 0.35)'}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
                fontSize: '0.82rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontWeight: 700, color: monthSickLeave.proRatedApplied ? 'hsl(var(--accent-info))' : 'hsl(var(--accent-warning))' }}>
                  <span>
                    {monthSickLeave.proRatedApplied
                      ? biLabel(
                          `L4 Sick Leave Pro-Rating Applied (${monthSickLeave.eligibleSickDays} sick days → ${monthSickLeave.billableSocialDays}/${monthSickLeave.totalDays} billable social days)`,
                          `Zastosowano proporcjonalne pomniejszenie ZUS za L4 (${monthSickLeave.eligibleSickDays} dni L4 → ${monthSickLeave.billableSocialDays}/${monthSickLeave.totalDays} dni oskładkowanych)`
                        )
                      : biLabel(
                          `L4 Recorded (${monthSickLeave.sickDays} days) — Social ZUS NOT Reduced`,
                          `Zarejestrowano L4 (${monthSickLeave.sickDays} dni) — brak pomniejszenia składek społecznych`
                        )}
                  </span>
                  {monthSickLeave.requiresZusRsa && (
                    <span className="badge-unified badge-unified-info" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem' }}>
                      ZUS RSA ({monthSickLeave.benefitCodes.join(', ')}) + Z-3b
                    </span>
                  )}
                </div>
                <div style={{ color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
                  {monthSickLeave.proRatedApplied
                    ? biLabel(
                        'Per art. 18(9–10) SUS, ZUS Social base is reduced proportionally while Health Insurance (składka zdrowotna) stays 100% indivisible. Remember to submit ZUS DRA + ZUS RSA (benefit code) and claim Z-3b via PUE ZUS.',
                        'Zgodnie z art. 18 ust. 9–10 ustawy o SUS podstawa składek społecznych została pomniejszona proporcjonalnie, natomiast składka zdrowotna jest niepodzielna (100%). Pamiętaj o złożeniu ZUS DRA + ZUS RSA oraz wniosku Z-3b w PUE ZUS.'
                      )
                    : (monthSickLeave.ineligibleReason === 'no_sickness_opt_in'
                        ? biLabel(
                            'Optional sickness insurance (chorobowe 2.45%) is disabled in Settings, so standard L4 does not reduce ZUS Social contributions.',
                            'Dobrowolne ubezpieczenie chorobowe (2,45%) jest wyłączone w Ustawieniach — standardowe L4 nie zmniejsza składek społecznych ZUS.'
                          )
                        : biLabel(
                            'Marked as not eligible for ZUS benefit (e.g. inside the 90-day waiting period) or month is already social-exempt.',
                            'Oznaczono brak prawa do zasiłku (np. 90-dniowy okres wyczekiwania) lub miesiąc jest już zwolniony ze składek społecznych.'
                          ))}
                </div>
              </div>
            )}

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid hsl(var(--border-color))', color: 'hsl(var(--text-muted))', textAlign: 'left' }}>
                    <th style={{ padding: '0.5rem 0' }}>{biLabel('Box / Section', 'Pole / Sekcja')}</th>
                    <th style={{ padding: '0.5rem 0' }}>{biLabel('Contribution Item', 'Opis pozycji')}</th>
                    <th style={{ padding: '0.5rem 0', textAlign: 'right' }}>{biLabel('Base', 'Podstawa')} (PLN)</th>
                    <th style={{ padding: '0.5rem 0', textAlign: 'right' }}>{biLabel('Rate', 'Stawka')}</th>
                    <th style={{ padding: '0.5rem 0', textAlign: 'right' }}>{biLabel('Contribution Amount', 'Kwota składki')} (PLN)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.4)' }}>
                    <td style={{ padding: '0.6rem 0', fontWeight: 700 }}>Blok IV. poz. 01</td>
                    <td style={{ padding: '0.6rem 0' }}>{biLabel('Retirement Pension Contribution', 'Składka emerytalna')}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>{formatPLN(socialBase)}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>19.52%</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right', fontWeight: 600 }}>{formatPLN(emerytalne)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.4)' }}>
                    <td style={{ padding: '0.6rem 0', fontWeight: 700 }}>Blok IV. poz. 02</td>
                    <td style={{ padding: '0.6rem 0' }}>{biLabel('Disability Pension Contribution', 'Składka rentowa')}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>{formatPLN(socialBase)}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>8.00%</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right', fontWeight: 600 }}>{formatPLN(rentowe)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.4)' }}>
                    <td style={{ padding: '0.6rem 0', fontWeight: 700 }}>Blok IV. poz. 03</td>
                    <td style={{ padding: '0.6rem 0' }}>{biLabel('Sickness Contribution - voluntary', 'Składka chorobowa - dobrowolna')}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>{formatPLN(socialBase)}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>{sicknessOptIn ? '2.45%' : '0.00%'}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right', fontWeight: 600 }}>{formatPLN(chorobowe)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.4)' }}>
                    <td style={{ padding: '0.6rem 0', fontWeight: 700 }}>Blok IV. poz. 04</td>
                    <td style={{ padding: '0.6rem 0' }}>{biLabel('Accident Insurance Contribution', 'Składka wypadkowa')}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>{formatPLN(socialBase)}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>1.67%</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right', fontWeight: 600 }}>{formatPLN(wypadkowe)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.4)' }}>
                    <td style={{ padding: '0.6rem 0', fontWeight: 700 }}>Blok VI. poz. 01</td>
                    <td style={{ padding: '0.6rem 0' }}>{biLabel('Labor & Solidarity Fund', 'Fundusz Pracy i Solidarnościowy - FP/FS')}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>{formatPLN(socialBase)}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right' }}>{currentScheme.scheme === 'standard' ? '2.45%' : '0.00%'}</td>
                    <td style={{ padding: '0.6rem 0', textAlign: 'right', fontWeight: 600 }}>{formatPLN(fpFs)}</td>
                  </tr>
                  <tr style={{ borderBottom: '2px solid hsl(var(--border-color))', backgroundColor: 'hsla(var(--accent-primary) / 0.05)' }}>
                    <td style={{ padding: '0.75rem 0', fontWeight: 700 }}>Blok VI. poz. 02</td>
                    <td style={{ padding: '0.75rem 0' }}>
                      <strong>{biLabel('Health Insurance Contribution', 'Składka na ubezpieczenie zdrowotne')}</strong><br/>
                      <span style={{ fontSize: '0.8rem', color: 'hsl(var(--text-muted))' }}>
                        ({healthTierText} | {biLabel('YTD Revenue', 'Przychód YTD')}: {formatPLN(ytdRevenue)} PLN)
                      </span>
                    </td>
                    <td style={{ padding: '0.75rem 0', textAlign: 'right' }}>—</td>
                    <td style={{ padding: '0.75rem 0', textAlign: 'right' }}>{annualHealthRateText}</td>
                    <td style={{ padding: '0.75rem 0', textAlign: 'right', fontWeight: 700, color: 'hsl(var(--accent-primary))' }}>
                      {formatPLN(healthInsurance)}
                    </td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan="4" style={{ padding: '1rem 0 0 0', fontWeight: 800, fontSize: '1.05rem' }}>
                      {biLabel('TOTAL ZUS TO PAY (ZUS DRA)', 'RAZEM DO ZAPŁATY (ZUS DRA)')}:
                    </td>
                    <td style={{ padding: '1rem 0 0 0', textAlign: 'right', fontWeight: 800, fontSize: '1.25rem', color: 'hsl(var(--accent-primary))' }}>
                      {formatPLN(totalZusDue)} PLN
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Section 3: ZUS Annual Health Reconciliation (Collapsible Summary) */}
          <div style={{ borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Wallet size={16} style={{
                  color: zusReconciliation.isDeficit
                    ? '#ef4444'
                    : zusReconciliation.isSurplus
                      ? 'hsl(var(--accent-info))'
                      : '#10b981'
                }} />
                <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                  {biLabel('Annual Health Reconciliation (YTD)', 'Roczne Rozliczenie Zdrowotnej (YTD)')}:
                </span>
                <span style={{
                  fontWeight: 800,
                  fontSize: '0.92rem',
                  color: zusReconciliation.isDeficit
                    ? '#ef4444'
                    : zusReconciliation.isSurplus
                      ? 'hsl(var(--accent-info))'
                      : '#10b981'
                }}>
                  {zusReconciliation.isDeficit
                    ? `-${formatPLN(zusReconciliation.difference)} PLN`
                    : zusReconciliation.isSurplus
                      ? `+${formatPLN(zusReconciliation.difference)} PLN`
                      : '0,00 PLN'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowHealthReconciliation(v => !v)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: 'hsl(var(--text-secondary))'
                }}
              >
                {showHealthReconciliation ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                <span>{showHealthReconciliation ? biLabel('Hide details', 'Ukryj szczegóły') : biLabel('Details', 'Szczegóły')}</span>
              </button>
            </div>

            {showHealthReconciliation && (
              <div style={{ marginTop: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', fontSize: '0.85rem' }}>
                  <div>
                    <span style={{ color: 'hsl(var(--text-muted))' }}>{biLabel('Total Health Due', 'Należna składka')} ({selectedMonth} mos):</span>
                    <div style={{ fontWeight: 700, marginTop: '0.15rem' }}>{formatPLN(zusReconciliation.annualLiability)} PLN</div>
                  </div>

                  <div>
                    <span style={{ color: 'hsl(var(--text-muted))' }}>{biLabel('Health Paid YTD', 'Składka opłacona YTD')}:</span>
                    <div style={{ fontWeight: 700, marginTop: '0.15rem' }}>{formatPLN(zusReconciliation.accumulatedPaid)} PLN</div>
                  </div>
                </div>

                {zusReconciliation.isDeficit && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', color: '#f87171', fontSize: '0.8rem', lineHeight: 1.4 }}>
                    <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      {taxScheme === 'ryczalt' ? (
                        lang === 'pl'
                          ? 'Przekroczyłeś próg przychodu. Różnica za poprzednie miesiące zostanie rozliczona w rocznej deklaracji ZUS DRA za kwiecień (termin: 20 maja).'
                          : 'You crossed a revenue threshold. Under Polish law, previous months are leveled up to the higher tier. This difference is settled in your Annual ZUS DRA filing in May.'
                      ) : (
                        lang === 'pl'
                          ? 'Roczna należność przewyższa sumę zaliczek miesięcznych. Różnicę (dopłatę) uregulujesz w rocznym rozliczeniu ZUS DRA za kwiecień (termin: 20 maja).'
                          : 'Annual health liability exceeds the sum of monthly advances paid. You will settle this underpayment (dopłata) in your Annual ZUS DRA filing in May.'
                      )}
                    </div>
                  </div>
                )}

                {zusReconciliation.isSurplus && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', color: 'hsl(var(--accent-info))', fontSize: '0.8rem', lineHeight: 1.4 }}>
                    <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      {lang === 'pl'
                        ? 'Suma wpłaconych zaliczek przewyższa roczną należność. ZUS zwróci nadpłatę na konto lub zaliczy na poczet przyszłych składek po złożeniu deklaracji ZUS DRA za kwiecień.'
                        : 'Monthly advances paid exceed your annual liability. ZUS will refund this overpayment (or credit future contributions) via your Annual ZUS DRA filing in May.'}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ZUS DRA Submission Footer Row */}
          <div style={{
            borderTop: '1px solid hsl(var(--border-color) / 0.5)',
            paddingTop: '1.1rem',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem'
          }}>
            <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: '1rem', color: 'hsl(var(--text-primary))' }}>
                    {biLabel('ZUS DRA Monthly Declaration Submission', 'Złożenie Deklaracji Miesięcznej ZUS DRA')}
                  </span>
                  {isZusDraSent ? (
                    <span 
                      title={lang === 'pl' ? `Dokładny znacznik czasu: ${zusDraSentTimestamp}` : `Exact timestamp: ${zusDraSentTimestamp}`}
                      style={{
                        padding: '0.2rem 0.65rem',
                        borderRadius: '16px',
                        backgroundColor: 'hsla(var(--accent-success) / 0.18)',
                        color: 'hsl(var(--accent-success))',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        border: '1px solid hsla(var(--accent-success) / 0.4)'
                      }}
                    >
                      <CheckCircle2 size={13} />
                      {lang === 'pl' 
                        ? `ZŁOŻONO W ZUS: ${zusDraSentDate || 'Zatwierdzone'}` 
                        : `SUBMITTED TO ZUS: ${zusDraSentDate || 'Confirmed'}`}
                    </span>
                  ) : (
                    <span style={{
                      padding: '0.2rem 0.65rem',
                      borderRadius: '16px',
                      backgroundColor: 'hsla(var(--accent-warning) / 0.15)',
                      color: 'hsl(var(--accent-warning))',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem'
                    }}>
                      <Clock size={13} />
                      {biLabel('Pending Submission (Due 20th)', 'Do złożenia (Termin: 20.)')}
                    </span>
                  )}
                </div>

                <div style={{ fontSize: '0.83rem', color: 'hsl(var(--text-muted))', marginTop: '0.35rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span>{lang === 'pl' ? 'Deklaracja ZUS DRA przekazywana przez portal PUE ZUS / eZUS do 20. dnia następnego miesiąca.' : 'ZUS DRA declaration submitted via PUE ZUS / eZUS portal by the 20th of the following month.'}</span>
                  {isZusDraSent && zusDraSentTimestamp && (
                    <span style={{ color: 'hsl(var(--accent-success))', fontWeight: 600 }}>
                      &bull; {lang === 'pl' ? `Zarejestrowano: ${zusDraSentTimestamp}` : `Recorded: ${zusDraSentTimestamp}`}
                    </span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <a 
                  href="https://www.zus.pl/portal/logowanie.npi" 
                  target="_blank" 
                  rel="noreferrer"
                  className="btn btn-secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
                >
                  <ExternalLink size={14} /> PUE ZUS
                </a>

                {isZusDraSent ? (
                  <button
                    className="btn btn-secondary"
                    onClick={() => handleUnmarkFiling('zus_dra')}
                    style={{ fontSize: '0.82rem', color: 'hsl(var(--text-muted))' }}
                  >
                    <X size={14} /> {biLabel('Unmark', 'Cofnij oznaczenie')}
                  </button>
                ) : isPeriodReadyToFile ? (
                  <button
                    className="btn"
                    onClick={() => {
                      const now = new Date();
                      const pad = (n) => String(n).padStart(2, '0');
                      setFilingDateInput(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
                      setFilingConfirmModal({
                        type: 'zus_dra',
                        title: 'ZUS DRA',
                        label: lang === 'pl' ? 'deklarację ZUS DRA' : 'ZUS DRA declaration',
                        monthStr: activeMonthStr,
                        destination: 'PUE ZUS / eZUS'
                      });
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      backgroundColor: 'hsla(var(--accent-info) / 0.15)',
                      color: 'hsl(var(--accent-info))',
                      border: '1px solid hsla(var(--accent-info) / 0.4)',
                      fontWeight: 600,
                      fontSize: '0.85rem'
                    }}
                  >
                    <Send size={15} /> {biLabel('Mark as Submitted to ZUS', 'Oznacz jako złożone w ZUS')}
                  </button>
                ) : null}
              </div>
            </div>
        </div>
      )}

      {/* SUBTAB 3: Annual Tax Return Summary (PIT-28 / PIT-36L / PIT-36) */}
      {activeTab === 'annual_pit' && (
        <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="glass-panel" style={{ padding: '1.5rem', border: '1px solid hsl(var(--border-color))' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem' }}>
                  {lang === 'pl' 
                    ? `Roczne Zestawienie Podatkowe za Rok ${selectedYear} (${formCode})` 
                    : `Annual Tax Return Summary for Year ${selectedYear} (${formCode} / ${formTitle})`}
                </h3>
                <p style={{ margin: '0.25rem 0 0 0', color: 'hsl(var(--text-muted))', fontSize: '0.85rem' }}>
                  {lang === 'pl' 
                    ? 'Podsumowanie rocznych przychodów, kosztów, odliczeń ZUS oraz ostatecznego podatku.' 
                    : 'Annual revenue, business costs, social/health insurance deductions, and final tax balance.'}
                </p>
              </div>

              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    const missing = [];
                    if (!/^[1-9]((\d[1-9])|([1-9]\d))\d{7}$/.test(String(safeSettings?.nip || '').replace(/\D/g, ''))) missing.push('MISSING_OR_INVALID_NIP');
                    if (!/^\d{4}$/.test(String(safeSettings?.taxOfficeCode || '').trim())) missing.push('MISSING_TAX_OFFICE_CODE');
                    if (missing.length > 0) {
                      openJpkMissingModal('ledger', missing);
                      return;
                    }
                    try {
                      const { xml, filename } = generateJpkIncomeLedgerXml({
                        year: selectedYear,
                        invoices: safeInvoices,
                        expenses: safeExpenses,
                        settings: safeSettings,
                        taxOfficeCode: safeSettings.taxOfficeCode || ''
                      });
                      triggerXmlDownload(xml, filename);
                    } catch (err) {
                      toast.error(err.message);
                    }
                  }}
                >
                  <Download size={16} /> {taxScheme === 'ryczalt' ? biLabel('Export JPK_EWP (XML)', 'Pobierz JPK_EWP (XML)') : biLabel('Export JPK_PKPIR (XML)', 'Pobierz JPK_PKPIR (XML)')}
                </button>
                <button className="btn btn-secondary" onClick={handlePrintReport}>
                  <Printer size={16} /> {biLabel('Print Annual Report', 'Drukuj Raport Roczny')}
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '1.1rem', padding: '0.5rem 0 1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)' }}>
              <div>
                <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                  {biLabel('ANNUAL REVENUE (GROSS)', 'PRZYCHÓD ROCZNY BRUTTO')}
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'hsl(var(--text-primary))', marginTop: '0.25rem' }}>
                  {formatPLN(annualRevenue)} PLN
                </div>
              </div>

              {taxScheme !== 'ryczalt' && (
                <div>
                  <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                    {biLabel('BUSINESS EXPENSES (COSTS)', 'KOSZTY UZYSKANIA PRZYCHODÓW')}
                  </div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 700, color: '#f59e0b', marginTop: '0.25rem' }}>
                    -{formatPLN(annualCosts)} PLN
                  </div>
                </div>
              )}

              <div>
                <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                  {biLabel('DEDUCTIBLE SOCIAL SECURITY', 'ODLICZENIA ZUS SPOŁECZNE')}
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 700, color: '#10b981', marginTop: '0.25rem' }}>
                  -{formatPLN(annualSocialPaid)} PLN
                </div>
              </div>

              <div>
                <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                  {taxScheme === 'ryczalt' 
                    ? biLabel('DEDUCTIBLE HEALTH (50%)', 'ODLICZENIE ZUS ZDROWOTNE (50%)') 
                    : (taxScheme === 'flat' ? biLabel('DEDUCTIBLE HEALTH (CAP 14.1k)', 'ODLICZENIE ZDROWOTNE (LIMIT)') : biLabel('HEALTH (NON-DEDUCTIBLE)', 'ZDROWOTNE (BEZ ODLICZENIA)'))}
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 700, color: annualHealthDeductible > 0 ? '#10b981' : 'hsl(var(--text-muted))', marginTop: '0.25rem' }}>
                  {annualHealthDeductible > 0 ? `-${formatPLN(annualHealthDeductible)} PLN` : '0,00 PLN'}
                </div>
              </div>

              {annualIkzeDeductible > 0 && (
                <div>
                  <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                    {biLabel('IKZE DEDUCTION', 'ODLICZENIE IKZE')}
                  </div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 700, color: '#10b981', marginTop: '0.25rem' }}>
                    -{formatPLN(effectiveIkzeDeducted)} PLN
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#10b981', marginTop: '0.15rem' }}>
                    {lang === 'pl' ? `Oszczędność PIT: ~${formatPLN(ikzeTaxSavings)} PLN` : `Est. PIT savings: ~${formatPLN(ikzeTaxSavings)} PLN`}
                  </div>
                  {unusedIkzeRemainder > 0 && (
                    <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', marginTop: '0.2rem' }}>
                      {lang === 'pl'
                        ? `Niewykorzystane ${formatPLN(unusedIkzeRemainder)} PLN możesz odliczyć w PIT-37 (UoP).`
                        : `Unused ${formatPLN(unusedIkzeRemainder)} PLN can be deducted on PIT-37 (UoP).`}
                    </div>
                  )}
                  {unusedIkzeRemainder === 0 && taxScheme === 'ryczalt' && (Boolean(safeSettings?.socialExempt) || Number(safeSettings?.uopIncome) > 0) && (
                    <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', marginTop: '0.2rem' }}>
                      {lang === 'pl'
                        ? 'Wskazówka: przy UoP możesz alternatywnie odliczyć IKZE w PIT-37 (12%/32%), jeśli stawka UoP > ryczałt.'
                        : 'Tip: with UoP, you may alternatively deduct IKZE on PIT-37 (12%/32%) if UoP rate > ryczałt.'}
                    </div>
                  )}
                </div>
              )}

              <div>
                <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                  {biLabel('TAXABLE BASE', 'PODSTAWA OPODATKOWANIA')}
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 700, color: '#60a5fa', marginTop: '0.25rem' }}>
                  {formatPLN(annualTaxBase)} PLN
                </div>
              </div>
            </div>

            {/* Final Calculation & Settlement Summary (Flat, No Nested Boxes) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem', marginTop: '1.15rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', paddingBottom: '1rem', borderBottom: '1px solid hsl(var(--border-color) / 0.45)' }}>
                <div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'hsl(var(--accent-primary))' }}>
                    {biLabel('Total Calculated Annual Tax', 'Łączny Obliczony Podatek Roczny')} ({formCode}):
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-muted))', marginTop: '0.2rem' }}>
                    {taxScheme === 'ryczalt' 
                      ? (lang === 'pl' ? `Podstawa opodatkowania (${formatPLN(annualTaxBase)} PLN) × ${(ryczaltRate * 100).toFixed(1)}%` : `Taxable base (${formatPLN(annualTaxBase)} PLN) × ${(ryczaltRate * 100).toFixed(1)}%`)
                      : (taxScheme === 'flat' 
                        ? (lang === 'pl' ? `Podstawa opodatkowania (${formatPLN(annualTaxBase)} PLN) × 19.0%` : `Taxable base (${formatPLN(annualTaxBase)} PLN) × 19.0%`)
                        : (lang === 'pl' ? `Skala podatkowa 12% / 32% (kwota wolna 30 000 PLN)` : `Tax Scale 12% / 32% (30 000 PLN tax-free amount)`))}
                  </div>
                </div>
                <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'hsl(var(--text-primary))' }}>
                  {formatPLN(annualCalculatedTax)} PLN
                </div>
              </div>

              {solidarityLevy > 0 && (
                <div role="note" style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', marginBottom: '1rem' }}>
                  <span className="badge-unified badge-unified-warning">DSF-1</span>{' '}
                  {lang === 'pl'
                    ? `Danina solidarnościowa: ${formatPLN(solidarityLevy)} PLN (4% dochodu ponad 1 000 000 zł, art. 30h ustawy o PIT). Nie jest wliczona w podatek powyżej – deklaracja DSF-1 i wpłata do 30 kwietnia.`
                    : `Solidarity levy: ${formatPLN(solidarityLevy)} PLN (4% of income above 1,000,000 PLN, Art. 30h PIT Act). Not included in the tax above – file DSF-1 and pay by 30 April.`}
                </div>
              )}

              <div style={{ 
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '1rem',
                alignItems: 'center'
              }}>
                <div>
                  <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                    {biLabel('Sum of Monthly Advances Paid', 'Suma wpłaconych zaliczek miesięcznych')}
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 700, color: '#38bdf8', marginTop: '0.2rem' }}>
                    {formatPLN(annualCalculatedTax)} PLN
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                    {lang === 'pl' ? 'Zaliczki PIT wpłacane co miesiąc na Mikrorachunek' : 'Monthly PIT advances transferred to Tax Micro-account'}
                  </div>
                </div>

                <div style={{ borderLeft: '3px solid #10b981', paddingLeft: '0.9rem' }}>
                  <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#34d399', textTransform: 'uppercase' }}>
                    {biLabel('FINAL ANNUAL SETTLEMENT', 'OSTATECZNY WYNIK ROZLICZENIA')}
                  </div>
                  <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#34d399', marginTop: '0.15rem' }}>
                    {lang === 'pl' ? '0,00 PLN (Rozliczone na zero)' : '0.00 PLN - Balanced in Full'}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem' }}>
                    {lang === 'pl' 
                      ? 'Wszystkie należne podatki zostały pokryte w miesięcznych zaliczkach. Brak dopłaty.' 
                      : 'All annual taxes are covered by your monthly advance payments. No extra payment or refund due.'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: Accountant Pack & JPK Dispatch (accountant_hub) */}
      {activeTab === 'accountant_hub' && (() => {
        const curYear = today.getFullYear();
        const rawOp = settings?.openingDate || '';
        let opYear = curYear;
        let opMonth = 1;
        if (rawOp && typeof rawOp === 'string') {
          const parts = rawOp.split('-');
          if (parts.length >= 1 && !isNaN(Number(parts[0]))) {
            opYear = Number(parts[0]);
            if (parts.length >= 2 && !isNaN(Number(parts[1]))) {
              opMonth = Number(parts[1]);
            }
          }
        }
        if (opYear > curYear) opYear = curYear;

        const selectableYears = [];
        for (let y = curYear; y >= opYear; y--) {
          selectableYears.push(y);
        }
        if (selectableYears.length === 0) selectableYears.push(curYear);

        const isSelectedOpYear = accountantPackYear === opYear;
        const startMonthIdx = isSelectedOpYear ? Math.max(1, opMonth) : 1;
        const selectableMonths = [];
        for (let m = startMonthIdx; m <= 12; m++) {
          selectableMonths.push(m);
        }

        const isAnnual = accountantPackScope === 'pit';
        const targetStr = isAnnual
          ? `ANNUAL_${accountantPackYear}`
          : `${accountantPackYear}-${String(accountantPackMonthNum).padStart(2, '0')}`;
        
        const filterPrefix = isAnnual ? `${accountantPackYear}-` : `${accountantPackYear}-${String(accountantPackMonthNum).padStart(2, '0')}`;

        const packInvs = (Array.isArray(invoices) ? invoices : []).filter(inv => {
          if (!inv) return false;
          const d = normalizeDateToYmd(inv.saleDate || inv.issueDate || '');
          return d.startsWith(filterPrefix);
        });
        const packExps = (Array.isArray(expenses) ? expenses : []).filter(exp => {
          if (!exp) return false;
          const d = normalizeDateToYmd(exp.issueDate || exp.date_issued || '');
          return d.startsWith(filterPrefix);
        });

        const totalSalesNet = packInvs.reduce((sum, inv) => {
          const grossVal = Number(inv.summaryPln?.gross ?? inv.summary?.gross ?? inv.grossAmount ?? inv.grossTotal ?? 0) || 0;
          const itemsNet = Array.isArray(inv.items) && inv.items.length > 0 
            ? inv.items.reduce((s, it) => s + (Number(it.netAmount || it.totalNet || 0)), 0) 
            : 0;
          const netVal = Number(inv.summaryPln?.net ?? inv.summary?.net ?? inv.netAmount ?? (itemsNet > 0 ? itemsNet : (grossVal > 0 ? grossVal / 1.23 : 0))) || 0;
          return sum + netVal;
        }, 0);

        const totalSalesVat = packInvs.reduce((sum, inv) => {
          const grossVal = Number(inv.summaryPln?.gross ?? inv.summary?.gross ?? inv.grossAmount ?? inv.grossTotal ?? 0) || 0;
          const itemsVat = Array.isArray(inv.items) && inv.items.length > 0 
            ? inv.items.reduce((s, it) => s + (Number(it.vatAmount || it.totalVat || 0)), 0) 
            : 0;
          const netVal = Number(inv.summaryPln?.net ?? inv.summary?.net ?? inv.netAmount ?? (grossVal > 0 ? grossVal / 1.23 : 0)) || 0;
          const vatVal = Number(inv.summaryPln?.vat ?? inv.summary?.vat ?? inv.vatAmount ?? (itemsVat > 0 ? itemsVat : (grossVal > 0 ? grossVal - netVal : 0))) || 0;
          return sum + vatVal;
        }, 0);

        const totalCostsNet = packExps.reduce((sum, exp) => sum + (Number(exp.summaryPln?.net ?? exp.netAmountPln ?? exp.netAmount ?? exp.net ?? 0) || 0), 0);
        const totalCostsVat = packExps.reduce((sum, exp) => sum + (Number(exp.summaryPln?.vat ?? exp.vatAmountPln ?? exp.vatAmount ?? exp.vat ?? 0) || 0), 0);

        const targetAccountantEmail = customAccountantEmail || settings?.accountantEmail || '';

        const handleOpenEmailModal = () => {
          setPackModalEmailInput(customAccountantEmail || settings?.accountantEmail || '');
          setShowEmailPackModal(true);
        };

        const handleDownloadZip = () => {
          exportMonthAccountantZip({
            monthStr: targetStr,
            invoices,
            expenses,
            settings: { ...settings, accountantEmail: targetAccountantEmail },
            lang,
            toast
          });
        };

        return (
          <div className="glass-panel no-print" style={{ padding: '1.5rem', border: '1px solid hsl(var(--border-color))', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {/* Header & Target Period Selector Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1.25rem', paddingBottom: '1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.7)' }}>
              <div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.2rem 0.6rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 800, backgroundColor: 'hsla(var(--accent-primary) / 0.15)', color: 'hsl(var(--accent-primary))', marginBottom: '0.4rem' }}>
                  <FolderArchive size={13} /> {biLabel('ACCOUNTANT DISPATCH HUB', 'CENTRUM WYSYŁKI DO KSIĘGOWEGO')}
                </div>
                <div style={{ fontSize: '1.3rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                  {biLabel('Accountant Pack & JPK Dispatch', 'Paczka dla Księgowego i Wysyłka JPK')}
                </div>
                <div style={{ fontSize: '0.85rem', color: 'hsl(var(--text-muted))', marginTop: '0.25rem' }}>
                  {biLabel(
                    'Export categorized invoices, JPK_V7M XML, ZUS DRA summaries, and email directly to your accountant in 1-click.',
                    'Eksportuj skategoryzowane faktury, pliki JPK_V7M XML, zestawienia ZUS DRA i wyślij paczkę 1-kliknięciem do księgowej.'
                  )}
                </div>
              </div>

              {/* Period & Scope Selector Controls */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <select
                  value={isPitSeason ? accountantPackScope : 'monthly'}
                  onChange={(e) => setAccountantPackScope(e.target.value)}
                  className="form-input"
                  style={{
                    width: 'auto',
                    padding: '0.35rem 1.6rem 0.35rem 0.65rem',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    backgroundColor: (isPitSeason && accountantPackScope === 'pit') ? 'hsla(var(--accent-warning) / 0.15)' : 'hsla(var(--accent-primary) / 0.15)',
                    color: (isPitSeason && accountantPackScope === 'pit') ? '#f59e0b' : 'hsl(var(--accent-primary))',
                    borderColor: (isPitSeason && accountantPackScope === 'pit') ? 'hsla(var(--accent-warning) / 0.4)' : 'hsla(var(--accent-primary) / 0.4)'
                  }}
                  title={isPitSeason
                    ? (lang === 'pl' ? 'Wybierz typ paczki: Miesięczna (JPK/VAT) lub Roczny PIT' : 'Select pack type: Monthly (JPK/VAT) or Annual PIT')
                    : (lang === 'pl' ? 'Roczny PIT dostępny w sezonie rozliczeniowym (luty–kwiecień)' : 'Annual PIT available during filing season (Feb–Apr)')}
                >
                  <option value="monthly">{lang === 'pl' ? 'Miesięczna (JPK / VAT)' : 'Monthly (JPK / VAT)'}</option>
                  {isPitSeason && (
                    <option value="pit">{lang === 'pl' ? 'Roczny PIT' : 'Annual PIT'}</option>
                  )}
                </select>

                <select
                  value={accountantPackYear}
                  onChange={(e) => {
                    const yr = Number(e.target.value);
                    setAccountantPackYear(yr);
                    if (yr === opYear && accountantPackMonthNum < opMonth) {
                      setAccountantPackMonthNum(opMonth);
                    }
                  }}
                  className="form-input"
                  style={{
                    width: 'auto',
                    padding: '0.35rem 1.6rem 0.35rem 0.65rem',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                  title={lang === 'pl' ? `Wybierz rok (od otwarcia firmy: ${opYear})` : `Select year (since company opening: ${opYear})`}
                >
                  {selectableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>

                {accountantPackScope === 'monthly' && (
                  <select
                    value={accountantPackMonthNum}
                    onChange={(e) => setAccountantPackMonthNum(Number(e.target.value))}
                    className="form-input"
                    style={{
                      width: 'auto',
                      padding: '0.35rem 1.6rem 0.35rem 0.65rem',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                    title={lang === 'pl' ? 'Wybierz miesiąc' : 'Select month'}
                  >
                    {selectableMonths.map((m) => (
                      <option key={m} value={m}>
                        {lang === 'pl' ? months[m - 1].namePl : months[m - 1].nameEn} ({String(m).padStart(2, '0')})
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleOpenEmailModal}
                  disabled={isEmailingAccountant}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    padding: '0.45rem 0.9rem'
                  }}
                >
                  <Mail size={15} />
                  <span>{isEmailingAccountant ? (lang === 'pl' ? 'Wysyłanie...' : 'Sending...') : (lang === 'pl' ? 'Wyślij Paczkę (ZIP) na e-mail' : 'Email Pack (ZIP) to Accountant')}</span>
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleDownloadZip}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.82rem',
                    padding: '0.45rem 0.8rem'
                  }}
                >
                  <Download size={15} />
                  <span>ZIP</span>
                </button>
              </div>
            </div>

            {/* Accountant Contact & CEIDG Representation (Flat) */}
            {(() => {
              const preflight = runHandoffPreflight({
                invoices: packInvs,
                expenses: packExps,
                settings,
                lang
              });
              const statusColor = preflight.status === 'blocked'
                ? 'hsl(var(--accent-danger))'
                : (preflight.status === 'warning' ? 'hsl(var(--accent-warning))' : 'hsl(var(--accent-success))');
              return (
                <div style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '10px',
                  border: `1px solid ${statusColor}`,
                  backgroundColor: 'hsla(var(--bg-panel) / 0.45)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.55rem'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.84rem', color: statusColor }}>
                      {preflight.status === 'ready' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                      <span>
                        {lang === 'pl'
                          ? `Kontrola miesiąca przed wysłaniem do księgowej: ${preflight.status === 'ready' ? 'wszystko kompletne' : (preflight.status === 'blocked' ? `${preflight.blockers.length} do poprawy` : `${preflight.warnings.length} do sprawdzenia`)}`
                          : `Month check before sending to your accountant: ${preflight.status === 'ready' ? 'all complete' : (preflight.status === 'blocked' ? `${preflight.blockers.length} to fix` : `${preflight.warnings.length} to review`)}`}
                      </span>
                    </div>
                  </div>
                  {preflight.blockers.map((b, i) => (
                    <div key={`b-${i}`} style={{ fontSize: '0.78rem', color: 'hsl(var(--accent-danger))' }}>• {b}</div>
                  ))}
                  {preflight.warnings.map((w, i) => (
                    <div key={`w-${i}`} style={{ fontSize: '0.78rem', color: 'hsl(var(--accent-warning))' }}>• {w}</div>
                  ))}
                </div>
              );
            })()}

            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
              paddingBottom: '1rem',
              borderBottom: '1px solid hsl(var(--border-color) / 0.45)'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, fontSize: '0.9rem' }}>
                  <UserCheck size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
                  <span>{biLabel('Accountant & Authorized Representative', 'Księgowy / Biuro Rachunkowe & Pełnomocnik CEIDG')}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowUplModal(true)}
                    style={{
                      fontSize: '0.78rem',
                      padding: '0.25rem 0.65rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      border: '1px solid hsla(var(--text-primary) / 0.15)',
                      backgroundColor: 'hsla(var(--text-primary) / 0.05)'
                    }}
                    title={biLabel('Generate official UPL-1 power of attorney for electronic tax declarations', 'Wygeneruj urzędowe pełnomocnictwo UPL-1 do podpisywania deklaracji')}
                  >
                    <FileText size={13} style={{ color: 'hsl(var(--accent-primary))' }} />
                    <span style={{ fontWeight: 600 }}>{biLabel('Pełnomocnictwo UPL-1', 'UPL-1 (MF)')}</span>
                  </button>

                  <div style={{ position: 'relative' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setShowToolsMenu(v => !v)}
                      style={{
                        fontSize: '0.78rem',
                        padding: '0.25rem 0.7rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        border: '1px solid hsla(var(--text-primary) / 0.15)',
                        backgroundColor: 'hsla(var(--text-primary) / 0.05)'
                      }}
                    >
                      <QrCode size={13} color="#3b82f6" />
                      <span style={{ fontWeight: 600 }}>{lang === 'pl' ? 'Narzędzia i płatności' : 'Tools & Payments'}</span>
                      <ChevronDown size={13} />
                    </button>

                    {showToolsMenu && (
                      <div
                        style={{
                          position: 'absolute',
                          right: 0,
                          top: 'calc(100% + 6px)',
                          zIndex: 60,
                          minWidth: '240px',
                          padding: '0.45rem',
                          borderRadius: '12px',
                          backgroundColor: 'hsl(var(--bg-panel))',
                          border: '1px solid hsl(var(--border-color))',
                          boxShadow: '0 14px 32px rgba(0,0,0,0.35)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.2rem'
                        }}
                      >
                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'hsl(var(--text-muted))', padding: '0.3rem 0.55rem', textTransform: 'uppercase' }}>
                          {lang === 'pl' ? 'Płatności i Bank' : 'Payments & Bank'}
                        </div>
                        <button type="button" onClick={() => { setShowToolsMenu(false); setTransferSlip({ type: 'vat', amountPln: jpkResult?.summary?.vatToPay || 0 }); }} style={{ textAlign: 'left', background: 'transparent', border: 'none', color: 'hsl(var(--text-primary))', padding: '0.42rem 0.55rem', borderRadius: '7px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <QrCode size={13} color="#3b82f6" /> {lang === 'pl' ? 'Przelew VAT (QR)' : 'Pay VAT (Bank QR)'}
                        </button>
                        <button type="button" onClick={() => { setShowToolsMenu(false); setTransferSlip({ type: 'pit', amountPln: currentRow.pitAdvance || 0 }); }} style={{ textAlign: 'left', background: 'transparent', border: 'none', color: 'hsl(var(--text-primary))', padding: '0.42rem 0.55rem', borderRadius: '7px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <QrCode size={13} color="#8b5cf6" /> {lang === 'pl' ? 'Przelew PIT (QR)' : 'Pay PIT (Bank QR)'}
                        </button>
                        <button type="button" onClick={() => { setShowToolsMenu(false); setTransferSlip({ type: 'zus', amountPln: totalZusDue || 0 }); }} style={{ textAlign: 'left', background: 'transparent', border: 'none', color: 'hsl(var(--text-primary))', padding: '0.42rem 0.55rem', borderRadius: '7px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <QrCode size={13} color="#06b6d4" /> {lang === 'pl' ? 'Przelew ZUS (QR)' : 'Pay ZUS (Bank QR)'}
                        </button>
                        <button type="button" onClick={() => { setShowToolsMenu(false); setShowBankReconcile(true); }} style={{ textAlign: 'left', background: 'transparent', border: 'none', color: 'hsl(var(--text-primary))', padding: '0.42rem 0.55rem', borderRadius: '7px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <FileSpreadsheet size={13} color="#10b981" /> {lang === 'pl' ? 'Import wyciągu CSV / MT940' : 'Bank CSV / MT940 Reconcile'}
                        </button>

                        <div style={{ height: '1px', background: 'hsla(var(--text-primary) / 0.1)', margin: '0.25rem 0' }} />
                        <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'hsl(var(--text-muted))', padding: '0.3rem 0.55rem', textTransform: 'uppercase' }}>
                          {lang === 'pl' ? 'Eksporty i Dokumenty' : 'Exports & Vault'}
                        </div>
                        <button type="button" onClick={() => { setShowToolsMenu(false); handleDownloadVatUe(); }} style={{ textAlign: 'left', background: 'transparent', border: 'none', color: 'hsl(var(--text-primary))', padding: '0.42rem 0.55rem', borderRadius: '7px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <Download size={13} /> {lang === 'pl' ? 'Pobierz VAT-UE (5) XML' : 'Download VAT-UE (5) XML'}
                        </button>
                        {/* ZUS KEDU export hidden: generator is a stub, not valid for PUE ZUS import (re-enable once schema-valid) */}
                        <button type="button" onClick={() => { setShowToolsMenu(false); setShowTemplatesVault(true); }} style={{ textAlign: 'left', background: 'transparent', border: 'none', color: 'hsl(var(--text-primary))', padding: '0.42rem 0.55rem', borderRadius: '7px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <FileText size={13} color="#a855f7" /> {lang === 'pl' ? 'Wzory umów i wniosków' : 'Contracts & Requests Vault'}
                        </button>
                        <label style={{ textAlign: 'left', background: 'transparent', color: 'hsl(var(--text-primary))', padding: '0.42rem 0.55rem', borderRadius: '7px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <Upload size={13} color="#10b981" /> {lang === 'pl' ? `Dodaj UPO (${activeMonthStr})` : `Upload UPO (${activeMonthStr})`}
                          <input type="file" accept=".xml,.pdf" onChange={(e) => { setShowToolsMenu(false); handleUploadUpo(e); }} style={{ display: 'none' }} />
                        </label>
                      </div>
                    )}
                  </div>

                  {upoItems.filter(u => u.period === activeMonthStr).map(u => (
                    <a
                      key={u.id}
                      href={`${API_BASE_URL}/api/filings/upo/${encodeURIComponent(u.filename)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: '0.74rem', fontWeight: 700, color: '#10b981', textDecoration: 'underline' }}
                    >
                      UPO ({u.period})
                    </a>
                  ))}

                  {settings?.ceidgRepresentativeDate ? (
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'hsl(var(--accent-success))', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                      <Check size={13} /> {biLabel(`CEIDG Representative (${settings.ceidgRepresentativeDate})`, `Pełnomocnik w CEIDG (${settings.ceidgRepresentativeDate})`)}
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>
                      {biLabel('1-click direct dispatch', 'Bezpośrednia wysyłka 1-kliknięciem')}
                    </span>
                  )}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', fontSize: '0.82rem' }}>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                    {biLabel('Accountant Name / Office', 'Imię i nazwisko / Biuro')}
                  </div>
                  <div style={{ fontWeight: 600, marginTop: '0.15rem' }}>
                    {settings?.accountantName || settings?.accountantContact || (lang === 'pl' ? 'Nie określono (Ustaw w Ustawieniach)' : 'Not specified')}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                    {biLabel('Accountant Email (Recipient)', 'Adres e-mail księgowego')}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.15rem' }}>
                    <input 
                      type="email"
                      value={targetAccountantEmail}
                      onChange={(e) => setCustomAccountantEmail(e.target.value)}
                      placeholder={lang === 'pl' ? 'np. ksiegowosc@biuro.pl' : 'e.g. accountant@office.pl'}
                      className="form-input"
                      style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem', height: '28px', maxWidth: '240px' }}
                    />
                    {targetAccountantEmail !== (settings?.accountantEmail || '') && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem', height: '28px' }}
                        onClick={() => {
                          if (onSaveSettings) {
                            onSaveSettings({ ...settings, accountantEmail: targetAccountantEmail });
                            toast.success(lang === 'pl' ? 'Zapisano adres e-mail księgowego' : 'Accountant email saved');
                          }
                        }}
                      >
                        {biLabel('Save', 'Zapisz')}
                      </button>
                    )}
                  </div>
                </div>

                {settings?.accountantPhone && (
                  <div>
                    <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                      {biLabel('Phone', 'Telefon')}
                    </div>
                    <div style={{ fontWeight: 600, marginTop: '0.15rem' }}>
                      {settings.accountantPhone}
                    </div>
                  </div>
                )}

                {settings?.accountantAddress && (
                  <div>
                    <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase' }}>
                      {biLabel('Address (CEIDG)', 'Adres do doręczeń')}
                    </div>
                    <div style={{ fontWeight: 500, marginTop: '0.15rem' }}>
                      {settings.accountantAddress}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Collapsible Package Contents Breakdown */}
            <div>
              <button
                type="button"
                onClick={() => setShowPackContents(v => !v)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  color: 'hsl(var(--text-secondary))'
                }}
              >
                {showPackContents ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                <span>
                  {biLabel(
                    `${showPackContents ? 'Hide' : 'Show'} package contents for ${targetStr} (${packInvs.length} sales, ${packExps.length} costs)`,
                    `${showPackContents ? 'Ukryj' : 'Pokaż'} zawartość paczki za ${targetStr} (${packInvs.length} sprz., ${packExps.length} koszt.)`
                  )}
                </span>
              </button>

              {showPackContents && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1rem', marginTop: '0.85rem' }}>
                  {/* 01. Sales */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', fontWeight: 700, color: 'hsl(var(--accent-primary))' }}>
                      <FileText size={14} />
                      <span>01_Sales_Invoices</span>
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, marginTop: '0.3rem' }}>
                      {packInvs.length} {biLabel('invoices', 'faktur(y)')}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                      Netto: <strong>{formatPLN(totalSalesNet)} PLN</strong> &bull; VAT: <strong>+{formatPLN(totalSalesVat)} PLN</strong>
                    </div>
                  </div>

                  {/* 02. Costs */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', fontWeight: 700, color: '#60a5fa' }}>
                      <Layers size={14} />
                      <span>02_Cost_Invoices_By_Category</span>
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, marginTop: '0.3rem' }}>
                      {packExps.length} {biLabel('expenses', 'kosztów')}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                      Netto: <strong>{formatPLN(totalCostsNet)} PLN</strong> &bull; VAT: <strong>−{formatPLN(totalCostsVat)} PLN</strong>
                    </div>
                  </div>

                  {/* 03. JPK XML */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', fontWeight: 700, color: '#34d399' }}>
                      <FileSpreadsheet size={14} />
                      <span>{isAnnual ? '03_JPK_EWP_PKPIR' : '03_JPK_V7M_XML'}</span>
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, marginTop: '0.3rem', color: '#34d399' }}>
                      {isAnnual ? 'JPK_EWP / PKPIR' : 'JPK_V7M(2)'}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                      {biLabel('Conforms to Ministry of Finance schema', 'Zgodny ze schemą XSD Ministerstwa Finansów')}
                    </div>
                  </div>

                  {/* 04. ZUS & Tax Summary */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', fontWeight: 700, color: '#f59e0b' }}>
                      <ShieldCheck size={14} />
                      <span>04_ZUS_and_Tax_Summary</span>
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, marginTop: '0.3rem', color: '#f59e0b' }}>
                      {biLabel('HTML Brief + CSV', 'Raport HTML + CSV')}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                      {biLabel('Complete audit statement for accountant', 'Kompletne zestawienie księgowe')}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* SUBTAB 4: Period Compliance & Task Deadlines Checklist */}
      {activeTab === 'period_tasks' && (() => {
        const currentMonthCalc = annualMonthlyBreakdown.find(b => b.monthId === selectedMonth) || {};
        const currentMonthPitAdvance = currentMonthCalc.pitAdvance || 0;

        const nextMonthNumber = selectedMonth === 12 ? 1 : selectedMonth + 1;
        const nextYearNumber = selectedMonth === 12 ? selectedYear + 1 : selectedYear;
        // Deadlines on a weekend or public holiday move to the next business day.
        const deadline = (day) => shiftPolishDeadlineToBusinessDay(`${nextYearNumber}-${String(nextMonthNumber).padStart(2, '0')}-${day}`).split('-').reverse().join('.');
        const zusDeadlineStr = deadline(20);
        const mfDeadlineStr = deadline(25);

        const isVatExempt = safeSettings?.vatStatus === 'exempt';
        const isVatSettled = isVatExempt || roundedVatToPay <= 0 || isVatPaid;
        const isPitSettled = currentMonthPitAdvance <= 0 || isPitPaid;

        // If selected period is the current open month or a future month,
        // its ZUS/PIT/JPK/VAT obligations are due next month (not an active priority yet).
        const nowDate = new Date();
        const isFutureDuePeriod = selectedYear > nowDate.getFullYear() ||
          (selectedYear === nowDate.getFullYear() && selectedMonth >= (nowDate.getMonth() + 1));

        const tasks = [
          {
            id: 'sales_invoices',
            category: lang === 'pl' ? 'KSeF & Przychód' : 'KSeF & Revenue',
            title: lang === 'pl' ? 'Weryfikacja Faktur Sprzedaży (KSeF)' : 'Verify Sales Invoices (KSeF)',
            description: lang === 'pl'
              ? `Rejestr wystawionych faktur B2B za okres ${currentMonthObj?.namePl} ${selectedYear}.`
              : `Registered B2B sales invoices for ${currentMonthObj?.nameEn} ${selectedYear}.`,
            deadline: lang === 'pl' ? 'Na bieżąco / Koniec miesiąca' : 'Ongoing / End of month',
            metrics: `${salesVatItems.length} ${lang === 'pl' ? 'faktur' : 'invoices'} • Netto: ${formatPLN(jpkResult?.summary?.netSales || 0)} PLN • VAT: ${formatPLN(totalSalesVat)} PLN`,
            isDone: salesVatItems.length > 0,
            isPriority: false,
            statusLabel: salesVatItems.length > 0 
              ? (lang === 'pl' ? 'Zarejestrowane w systemie' : 'Registered in system')
              : (lang === 'pl' ? 'Brak wystawionych faktur' : 'No invoices issued'),
            badgeType: salesVatItems.length > 0 ? 'success' : 'neutral',
            actionText: null
          },
          {
            id: 'cost_invoices',
            category: lang === 'pl' ? 'Koszty & Odliczenia' : 'Costs & Deductions',
            title: lang === 'pl' ? 'Księgowanie Faktur Kosztowych' : 'Record Cost Invoices & VAT',
            description: lang === 'pl'
              ? 'Wprowadzenie kosztów operacyjnych oraz podatku naliczonego do odliczenia.'
              : 'Registered operational expenses and input VAT deductible for this period.',
            deadline: lang === 'pl' ? 'Do 20. dnia nast. miesiąca' : 'By 20th of following month',
            metrics: `${costVatItems.length} ${lang === 'pl' ? 'faktur' : 'invoices'} • Netto: ${formatPLN(jpkResult?.summary?.netPurchases || 0)} PLN • VAT naliczony: ${formatPLN(totalCostVat)} PLN`,
            isDone: costVatItems.length > 0,
            isPriority: false,
            statusLabel: costVatItems.length > 0
              ? (lang === 'pl' ? 'Koszty zaksięgowane' : 'Expenses recorded')
              : (lang === 'pl' ? 'Brak kosztów w tym miesiącu' : 'No expenses recorded'),
            badgeType: costVatItems.length > 0 ? 'success' : 'neutral',
            actionText: null
          },
          {
            id: 'zus_dra_filing',
            category: 'ZUS',
            title: lang === 'pl' ? 'Złożenie Deklaracji ZUS DRA' : 'Submit ZUS DRA Declaration',
            description: lang === 'pl'
              ? `Przesłanie miesięcznej deklaracji ZUS DRA przez portal PUE ZUS / eZUS za ${currentMonthObj?.namePl}.`
              : `Submit monthly ZUS DRA declaration via PUE ZUS / eZUS for ${currentMonthObj?.nameEn}.`,
            deadline: zusDeadlineStr,
            metrics: `${biLabel('Insurance Code', 'Kod tytułu')}: ${currentScheme.code} (${currentScheme.title})`,
            isDone: isZusDraSent,
            isPriority: !isZusDraSent && !isFutureDuePeriod,
            timestamp: zusDraSentTimestamp,
            statusLabel: isZusDraSent
              ? (lang === 'pl' ? `Wysłano do ZUS (${zusDraSentDate || 'Potwierdzone'})` : `Submitted to ZUS (${zusDraSentDate || 'Confirmed'})`)
              : (isFutureDuePeriod
                  ? (lang === 'pl' ? `Zaplanowane (${zusDeadlineStr})` : `Scheduled (${zusDeadlineStr})`)
                  : (lang === 'pl' ? 'Oczekuje na złożenie w PUE ZUS' : 'Pending submission in PUE ZUS')),
            badgeType: isZusDraSent ? 'success' : (isFutureDuePeriod ? 'neutral' : 'pending'),
            actionType: 'zus_dra'
          },
          {
            id: 'zus_payment',
            category: 'ZUS',
            title: lang === 'pl' ? 'Opłacenie Składek ZUS' : 'Pay ZUS Contributions',
            description: lang === 'pl'
              ? `Przelew na Indywidualny Rachunek Składkowy ZUS (społeczne + zdrowotne + FP/FS).`
              : `Bank transfer to Individual ZUS Contribution Account (Social + Health + Labor Fund).`,
            deadline: zusDeadlineStr,
            metrics: `${formatPLN(totalZusDue)} PLN ${safeSettings?.zusAccount ? `• Rachunek: ${safeSettings.zusAccount}` : ''}`,
            isDone: isZusPaid,
            isPriority: !isZusPaid && !isFutureDuePeriod,
            timestamp: zusPaidTimestamp,
            statusLabel: isZusPaid
              ? (lang === 'pl' ? `Opłacono (${zusPaidDate || 'Potwierdzone'})` : `Paid (${zusPaidDate || 'Confirmed'})`)
              : (isFutureDuePeriod
                  ? (lang === 'pl' ? `Zaplanowane (${zusDeadlineStr})` : `Scheduled (${zusDeadlineStr})`)
                  : (lang === 'pl' ? 'Do zapłaty' : 'Payment due')),
            badgeType: isZusPaid ? 'success' : (isFutureDuePeriod ? 'neutral' : 'pending'),
            actionType: null
          },
          {
            id: 'pit_advance',
            category: lang === 'pl' ? 'Podatek Dochodowy' : 'Income Tax (PIT)',
            title: lang === 'pl' ? `Zaliczka na Podatek Dochodowy (${taxScheme === 'ryczalt' ? 'Ryczałt' : 'PIT'})` : `Income Tax Advance (${taxScheme === 'ryczalt' ? 'Ryczałt' : 'PIT'})`,
            description: lang === 'pl'
              ? `Przelew zaliczki na indywidualny mikrorachunek podatkowy w Urzędzie Skarbowym.`
              : `Advance payment to your Individual Tax Microaccount at the Tax Office.`,
            deadline: zusDeadlineStr,
            metrics: currentMonthPitAdvance > 0
              ? `${formatPLN(currentMonthPitAdvance)} PLN ${safeSettings?.taxMicroaccount ? `• Mikrorachunek: ${safeSettings.taxMicroaccount}` : ''}`
              : (lang === 'pl' ? '0,00 PLN (Brak podatku do zapłaty w tym miesiącu)' : '0.00 PLN (No income tax due for this period)'),
            isDone: isPitSettled,
            isPriority: !isPitSettled && !isFutureDuePeriod,
            timestamp: pitPaidTimestamp,
            statusLabel: currentMonthPitAdvance <= 0
              ? (lang === 'pl' ? 'Brak należności (0 PLN)' : 'Zero Tax Due')
              : (isPitPaid 
                  ? (lang === 'pl' ? `Opłacono (${pitPaidDate || 'Potwierdzone'})` : `Paid (${pitPaidDate || 'Confirmed'})`)
                  : (isFutureDuePeriod
                      ? (lang === 'pl' ? `Zaplanowane (${zusDeadlineStr})` : `Scheduled (${zusDeadlineStr})`)
                      : (lang === 'pl' ? 'Do zapłaty' : 'Payment due'))),
            badgeType: isPitSettled ? 'success' : (isFutureDuePeriod ? 'neutral' : 'pending'),
            actionType: null
          },
          {
            id: 'jpk_v7m_filing',
            category: 'VAT & JPK',
            title: lang === 'pl' ? 'Wysyłka Pliku JPK_V7M(2) do MF' : 'Submit JPK_V7M(2) XML to MF',
            description: isVatExempt
              ? (lang === 'pl' ? 'Zwolnienie podmiotowe z VAT (Art. 113 ust. 1). Brak obowiązku składania deklaracji JPK_V7M.' : 'VAT-exempt taxpayer (Art. 113(1) VAT Act). JPK_V7M filing is not required.')
              : (lang === 'pl'
                  ? `Elektroniczne przesłanie jednolitego pliku kontrolnego przez portal Ministerstwa Finansów.`
                  : `Submit standardized audit file XML via Ministry of Finance portal (klient-jpk.mf.gov.pl).`),
            deadline: isVatExempt ? (lang === 'pl' ? 'Nie dotyczy' : 'N/A') : mfDeadlineStr,
            metrics: isVatExempt
              ? (lang === 'pl' ? `Zwolniony z VAT do ${formatPLN(vatExemptLimit)} zł` : `Exempt up to ${formatPLN(vatExemptLimit)} PLN`)
              : `XML JPK_V7M (${salesVatItems.length} ${lang === 'pl' ? 'sprzedaż' : 'sales'}, ${costVatItems.length} ${lang === 'pl' ? 'zakupy' : 'purchases'})`,
            isDone: isVatExempt ? true : isJpkSent,
            isPriority: !isVatExempt && !isJpkSent && !isFutureDuePeriod,
            timestamp: isVatExempt ? null : jpkSentTimestamp,
            statusLabel: isVatExempt
              ? (lang === 'pl' ? 'Zwolniony z VAT (Art. 113)' : 'VAT-Exempt (Art. 113)')
              : (isJpkSent
                  ? (lang === 'pl' ? `Wysłano do MF (${jpkSentDate || 'Potwierdzone'})` : `Submitted to MF (${jpkSentDate || 'Confirmed'})`)
                  : (isFutureDuePeriod
                      ? (lang === 'pl' ? `Zaplanowane (${mfDeadlineStr})` : `Scheduled (${mfDeadlineStr})`)
                      : (lang === 'pl' ? 'Oczekuje na wysyłkę do MF' : 'Pending submission to Tax Office'))),
            badgeType: isVatExempt ? 'neutral' : (isJpkSent ? 'success' : (isFutureDuePeriod ? 'neutral' : 'pending')),
            actionType: isVatExempt ? null : 'jpk'
          },
          {
            id: 'vat_payment',
            category: 'VAT',
            title: lang === 'pl' ? 'Wpłata Podatku VAT na Mikrorachunek' : 'Pay VAT Balance to Tax Office',
            description: isVatExempt
              ? (lang === 'pl' ? 'Brak należności VAT z uwagi na zwolnienie podmiotowe z podatku VAT.' : 'No VAT payable due to statutory exemption under Art. 113.')
              : (isQuarterlyVat && !isQuarterEndMonth
                  ? (lang === 'pl'
                      ? `Rozliczenie kwartalne: W miesiącach 1 i 2 wysyła się wyłącznie część ewidencyjną. Kwota do zapłaty wynosi 0 PLN. Łączna wpłata za Q${quarterNum} nastąpi w miesiącu kończącym kwartał.`
                      : `Quarterly settlement: In months 1 and 2, only evidence XML is submitted. Payment is 0 PLN. Joint VAT for Q${quarterNum} will be due at quarter end.`)
                  : (lang === 'pl'
                      ? (isQuarterlyVat 
                          ? `Łączna wpłata podatku VAT za cały kwartał Q${quarterNum} na mikrorachunek podatkowy.`
                          : 'Wpłata podatku VAT podlegającego wpłacie do Urzędu Skarbowego na mikrorachunek.')
                      : 'Payment of net VAT liability to your Individual Tax Microaccount.')),
            deadline: isVatExempt 
              ? (lang === 'pl' ? 'Nie dotyczy' : 'N/A') 
              : (isQuarterlyVat && !isQuarterEndMonth 
                  ? (lang === 'pl' ? `Odroczone do końca Q${quarterNum}` : `Deferred to end of Q${quarterNum}`)
                  : mfDeadlineStr),
            metrics: isVatExempt 
              ? '0,00 PLN' 
              : (isQuarterlyVat && !isQuarterEndMonth
                  ? (lang === 'pl' ? '0,00 PLN (Odroczone)' : '0.00 PLN (Deferred)')
                  : (roundedVatToPay > 0
                      ? `${formatPLN(roundedVatToPay)} PLN`
                      : (roundedVatCarryover > 0 
                          ? `${lang === 'pl' ? 'Nadwyżka' : 'Carryover'}: +${formatPLN(roundedVatCarryover)} PLN ${lang === 'pl' ? 'na kolejny miesiąc' : 'to next month'}` 
                          : '0,00 PLN'))),
            isDone: isVatExempt ? true : (isQuarterlyVat && !isQuarterEndMonth ? true : isVatSettled),
            isPriority: !(isVatExempt || (isQuarterlyVat && !isQuarterEndMonth) || isVatSettled) && !isFutureDuePeriod,
            timestamp: isVatExempt ? null : (isQuarterlyVat && !isQuarterEndMonth ? null : vatPaidTimestamp),
            statusLabel: isVatExempt
              ? (lang === 'pl' ? 'Zwolniony z VAT (0 PLN)' : 'VAT-Exempt (0 PLN)')
              : (isQuarterlyVat && !isQuarterEndMonth
                  ? (lang === 'pl' ? `Odroczone (Miesiąc ${monthInQuarter}/3 w Q${quarterNum})` : `Deferred (Month ${monthInQuarter}/3 in Q${quarterNum})`)
                  : (roundedVatToPay <= 0
                      ? (lang === 'pl' ? 'Brak podatku do wpłaty / Nadwyżka' : 'No VAT Due / Carryover')
                      : (isVatPaid
                          ? (lang === 'pl' ? `Opłacono (${vatPaidDate || 'Potwierdzone'})` : `Paid (${vatPaidDate || 'Confirmed'})`)
                          : (isFutureDuePeriod
                              ? (lang === 'pl' ? `Zaplanowane (${mfDeadlineStr})` : `Scheduled (${mfDeadlineStr})`)
                              : (lang === 'pl' ? 'Do zapłaty' : 'Payment due'))))),
            badgeType: isVatExempt ? 'neutral' : (isQuarterlyVat && !isQuarterEndMonth ? 'neutral' : (isVatSettled ? 'success' : (isFutureDuePeriod ? 'neutral' : 'pending'))),
            actionType: null
          }
        ];

        const completedCount = tasks.filter(t => t.isDone).length;
        const priorityRemaining = tasks.filter(t => t.isPriority);
        const hiddenCount = tasks.length - priorityRemaining.length;
        const totalCount = tasks.length;
        const progressPct = Math.round((completedCount / totalCount) * 100);

        return (
          <div className="glass-panel no-print" style={{ padding: '1.5rem', border: '1px solid hsl(var(--border-color))', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {/* Header & Progress Summary */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1.25rem', paddingBottom: '1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.7)' }}>
              <div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.2rem 0.6rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 800, backgroundColor: 'hsla(var(--accent-primary) / 0.15)', color: 'hsl(var(--accent-primary))', marginBottom: '0.4rem' }}>
                  <ListChecks size={13} /> {biLabel('PERIOD COMPLIANCE CHECKLIST', 'LISTA ZADAŃ I OBOWIĄZKÓW OKRESU')}
                </div>
                <div style={{ fontSize: '1.3rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                  {lang === 'pl'
                    ? `Zadania i Terminy Ustawowe: ${currentMonthObj?.namePl} ${selectedYear}`
                    : `Statutory Tasks & Deadlines: ${currentMonthObj?.nameEn} ${selectedYear}`}
                </div>
                <div style={{ fontSize: '0.85rem', color: 'hsl(var(--text-muted))', marginTop: '0.25rem' }}>
                  {lang === 'pl'
                    ? 'Rejestr wszystkich obowiązków podatkowych, wysłanych deklaracji oraz płatności z dokładnymi znacznikami czasu.'
                    : 'Track all period tax duties, submitted filings, and payments with auditable timestamps.'}
                </div>
              </div>

              {/* Inline Progress */}
              <div style={{ minWidth: '220px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'hsl(var(--text-secondary))' }}>
                    {biLabel('Period Progress', 'Postęp okresu')}:
                  </span>
                  <span style={{ fontSize: '0.85rem', fontWeight: 800, color: progressPct === 100 ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-primary))' }}>
                    {completedCount} / {totalCount} ({progressPct}%)
                  </span>
                </div>
                <div style={{ height: '6px', backgroundColor: 'hsl(var(--border-color))', borderRadius: '4px', overflow: 'hidden' }}>
                  <div style={{
                    width: `${progressPct}%`,
                    height: '100%',
                    backgroundColor: progressPct === 100 ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-primary))',
                    transition: 'width 0.3s ease'
                  }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem', color: 'hsl(var(--text-muted))', marginTop: '0.35rem', gap: '0.5rem' }}>
                  <span>
                    {priorityRemaining.length === 0
                      ? (lang === 'pl' ? '✓ Brak pilnych zadań na teraz' : '✓ No priority tasks due now')
                      : (lang === 'pl' ? `Pilne teraz: ${priorityRemaining.length}` : `${priorityRemaining.length} priority due`)}
                  </span>
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowCompletedTasks(v => !v)}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'hsl(var(--accent-primary))', fontSize: '0.72rem', fontWeight: 600 }}
                    >
                      {showCompletedTasks
                        ? (lang === 'pl' ? 'Pokaż tylko pilne' : 'Priority only')
                        : (lang === 'pl' ? `Pokaż wszystkie (${hiddenCount})` : `Show all (${hiddenCount})`)}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Flat Task Rows List (Priority tasks first; scheduled/completed collapsed by default) */}
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {(showCompletedTasks ? tasks : priorityRemaining).length === 0 ? (
                <div style={{ padding: '1.25rem 0', textAlign: 'center', fontSize: '0.88rem', color: 'hsl(var(--text-secondary))' }}>
                  <CheckCircle2 size={20} style={{ color: 'hsl(var(--accent-success))', marginBottom: '0.4rem' }} />
                  <div style={{ fontWeight: 600, color: 'hsl(var(--text-primary))' }}>
                    {isFutureDuePeriod
                      ? (lang === 'pl'
                          ? `Brak pilnych zadań na teraz — rozliczenia za ${currentMonthObj?.namePl} przypadają w kolejnym miesiącu.`
                          : `No priority tasks due right now — ${currentMonthObj?.nameEn} filings & payments are scheduled for next month.`)
                      : (lang === 'pl' ? 'Wszystkie priorytetowe obowiązki za ten okres zostały rozliczone.' : 'All priority duties for this period are settled.')}
                  </div>
                </div>
              ) : (showCompletedTasks ? tasks : priorityRemaining).map((task) => (
                <div
                  key={task.id}
                  style={{
                    padding: '0.9rem 0',
                    borderBottom: '1px solid hsl(var(--border-color) / 0.35)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '1rem',
                    opacity: task.isDone ? 0.72 : 1
                  }}
                >
                  {/* Left Column: Icon, Details, and Timestamps */}
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem', flex: '1 1 500px' }}>
                    <div style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: task.isDone ? 'hsla(var(--accent-success) / 0.15)' : 'hsla(var(--accent-warning) / 0.12)',
                      color: task.isDone ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-warning))',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: '2px'
                    }}>
                      {task.isDone ? <CheckCircle2 size={20} /> : <Clock size={20} />}
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', padding: '0.1rem 0.45rem', borderRadius: '4px', backgroundColor: 'hsla(var(--accent-primary) / 0.1)', color: 'hsl(var(--accent-primary))' }}>
                          {task.category}
                        </span>
                        <span style={{ fontWeight: 700, fontSize: '0.98rem', color: 'hsl(var(--text-primary))' }}>
                          {task.title}
                        </span>
                      </div>

                      <div style={{ fontSize: '0.83rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem' }}>
                        {task.description}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap', marginTop: '0.4rem', fontSize: '0.78rem' }}>
                        <span style={{ color: 'hsl(var(--text-muted))' }}>
                          {biLabel('Deadline', 'Termin')}: <strong style={{ color: 'hsl(var(--text-primary))' }}>{task.deadline}</strong>
                        </span>
                        <span style={{ color: 'hsl(var(--text-muted))' }}>
                          &bull; {task.metrics}
                        </span>
                      </div>

                      {/* Timestamp line */}
                      {task.isDone && task.timestamp && (
                        <div style={{ marginTop: '0.35rem', fontSize: '0.75rem', color: 'hsl(var(--accent-success))', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 600 }}>
                          <CheckCircle2 size={12} />
                          <span>
                            {lang === 'pl' ? `Potwierdzono i zarejestrowano: ${task.timestamp}` : `Recorded with timestamp: ${task.timestamp}`}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Column: Status Badge & Action Buttons */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span style={{
                      padding: '0.25rem 0.75rem',
                      borderRadius: '16px',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      backgroundColor: task.isDone 
                        ? 'hsla(var(--accent-success) / 0.15)' 
                        : (task.badgeType === 'neutral' ? 'hsl(var(--bg-panel))' : 'hsla(var(--accent-warning) / 0.15)'),
                      color: task.isDone 
                        ? 'hsl(var(--accent-success))' 
                        : (task.badgeType === 'neutral' ? 'hsl(var(--text-muted))' : 'hsl(var(--accent-warning))'),
                      border: task.isDone
                        ? '1px solid hsla(var(--accent-success) / 0.35)'
                        : '1px solid hsl(var(--border-color))'
                    }}>
                      {task.isDone ? <CheckCircle2 size={13} /> : <Clock size={13} />}
                      {task.statusLabel}
                    </span>

                    {/* Interactive Action for Filings */}
                    {task.actionType === 'jpk' && (
                      isJpkSent ? (
                        <button
                          className="btn btn-secondary"
                          onClick={() => handleUnmarkFiling('jpk')}
                          style={{ fontSize: '0.8rem', padding: '0.3rem 0.65rem' }}
                        >
                          <X size={13} /> {biLabel('Unmark', 'Cofnij')}
                        </button>
                      ) : isPeriodReadyToFile ? (
                        <button
                          className="btn"
                          onClick={() => {
                            const now = new Date();
                            const pad = (n) => String(n).padStart(2, '0');
                            setFilingDateInput(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
                            setFilingConfirmModal({
                              type: 'jpk',
                              title: 'JPK_V7M',
                              label: lang === 'pl' ? 'deklarację JPK_V7M' : 'JPK_V7M declaration',
                              monthStr: activeMonthStr,
                              destination: 'klient-jpk.mf.gov.pl (Urząd Skarbowy)'
                            });
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            backgroundColor: 'hsla(var(--accent-info) / 0.15)',
                            color: 'hsl(var(--accent-info))',
                            border: '1px solid hsla(var(--accent-info) / 0.4)',
                            fontWeight: 600,
                            fontSize: '0.8rem',
                            padding: '0.35rem 0.75rem'
                          }}
                        >
                          <Send size={13} /> {biLabel('Mark as Sent', 'Oznacz jako wysłane')}
                        </button>
                      ) : null
                    )}

                    {task.actionType === 'zus_dra' && (
                      isZusDraSent ? (
                        <button
                          className="btn btn-secondary"
                          onClick={() => handleUnmarkFiling('zus_dra')}
                          style={{ fontSize: '0.8rem', padding: '0.3rem 0.65rem' }}
                        >
                          <X size={13} /> {biLabel('Unmark', 'Cofnij')}
                        </button>
                      ) : isPeriodReadyToFile ? (
                        <button
                          className="btn"
                          onClick={() => {
                            const now = new Date();
                            const pad = (n) => String(n).padStart(2, '0');
                            setFilingDateInput(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
                            setFilingConfirmModal({
                              type: 'zus_dra',
                              title: 'ZUS DRA',
                              label: lang === 'pl' ? 'deklarację ZUS DRA' : 'ZUS DRA declaration',
                              monthStr: activeMonthStr,
                              destination: 'PUE ZUS / eZUS'
                            });
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            backgroundColor: 'hsla(var(--accent-info) / 0.15)',
                            color: 'hsl(var(--accent-info))',
                            border: '1px solid hsla(var(--accent-info) / 0.4)',
                            fontWeight: 600,
                            fontSize: '0.8rem',
                            padding: '0.35rem 0.75rem'
                          }}
                        >
                          <Send size={13} /> {biLabel('Mark as Submitted', 'Oznacz jako złożone')}
                        </button>
                      ) : null
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Missing Required JPK Taxpayer Details Modal — blocks download until filled & saved to Settings */}
      {jpkMissingModal && typeof document !== 'undefined' && createPortal(
        <div
          className="modal-overlay"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100vw',
            height: '100vh',
            zIndex: 999999,
            backgroundColor: 'rgba(9, 11, 17, 0.82)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => setJpkMissingModal(null)}
        >
          <form
            className="modal-card"
            onSubmit={handleSaveJpkMissingAndDownload}
            style={{
              backgroundColor: 'hsl(var(--bg-surface))',
              borderRadius: '16px',
              border: '1px solid hsl(var(--border-color))',
              boxShadow: '0 24px 48px -12px rgba(0,0,0,0.45)',
              width: '510px',
              maxWidth: '96vw',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '1.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
              color: 'hsl(var(--text-primary))'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{ width: '40px', height: '40px', borderRadius: '10px', backgroundColor: 'hsla(var(--accent-warning) / 0.16)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <AlertTriangle size={20} style={{ color: 'hsl(var(--accent-warning))' }} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                    {lang === 'pl' ? 'Uzupełnij wymagane dane podatnika do JPK' : 'Complete Required JPK Taxpayer Details'}
                  </h3>
                  <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.78rem', color: 'hsl(var(--text-muted))' }}>
                    {lang === 'pl'
                      ? 'Urząd Skarbowy wymaga poniższych danych w pliku XML. Zostaną zapisane w Ustawieniach.'
                      : 'The Polish Tax Office requires these fields in the XML. They will be saved to your Settings.'}
                  </p>
                </div>
              </div>
              <button type="button" className="btn btn-icon" onClick={() => setJpkMissingModal(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {jpkMissingModal.warnings.includes('MISSING_OR_INVALID_NIP') && (
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">{lang === 'pl' ? 'NIP firmy (10 cyfr) *' : 'Company NIP (10 digits) *'}</label>
                  <input
                    type="text"
                    className="form-input"
                    required
                    value={jpkMissingModal.form.nip}
                    onChange={(e) => setJpkMissingModal((prev) => ({ ...prev, form: { ...prev.form, nip: e.target.value } }))}
                    placeholder="e.g. 5250001009"
                  />
                </div>
              )}

              {jpkMissingModal.warnings.includes('MISSING_TAX_OFFICE_CODE') && (
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">{lang === 'pl' ? 'Kod Urzędu Skarbowego (4 cyfry) *' : 'Tax Office Code (4 digits) *'}</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    className="form-input"
                    required
                    value={jpkMissingModal.form.taxOfficeCode}
                    onChange={(e) => setJpkMissingModal((prev) => ({ ...prev, form: { ...prev.form, taxOfficeCode: e.target.value.replace(/\D/g, '').slice(0, 4) } }))}
                    placeholder={lang === 'pl' ? 'np. 1434' : 'e.g. 1434'}
                    style={{ fontFamily: 'monospace' }}
                  />
                </div>
              )}

              {jpkMissingModal.warnings.includes('MISSING_EMAIL') && (
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">{lang === 'pl' ? 'Adres e-mail podatnika *' : 'Taxpayer Email Address *'}</label>
                  <input
                    type="email"
                    className="form-input"
                    required
                    value={jpkMissingModal.form.email}
                    onChange={(e) => setJpkMissingModal((prev) => ({ ...prev, form: { ...prev.form, email: e.target.value } }))}
                    placeholder="name@company.pl"
                  />
                </div>
              )}

              {jpkMissingModal.warnings.includes('MISSING_FIRST_NAME') && (
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">{lang === 'pl' ? 'Imię podatnika (JDG OsobaFizyczna) *' : 'First Name (JDG OsobaFizyczna) *'}</label>
                  <input
                    type="text"
                    className="form-input"
                    required
                    value={jpkMissingModal.form.firstName}
                    onChange={(e) => setJpkMissingModal((prev) => ({ ...prev, form: { ...prev.form, firstName: e.target.value } }))}
                  />
                </div>
              )}

              {jpkMissingModal.warnings.includes('MISSING_LAST_NAME') && (
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">{lang === 'pl' ? 'Nazwisko podatnika (JDG OsobaFizyczna) *' : 'Last Name (JDG OsobaFizyczna) *'}</label>
                  <input
                    type="text"
                    className="form-input"
                    required
                    value={jpkMissingModal.form.lastName}
                    onChange={(e) => setJpkMissingModal((prev) => ({ ...prev, form: { ...prev.form, lastName: e.target.value } }))}
                  />
                </div>
              )}

              {jpkMissingModal.warnings.includes('MISSING_BIRTH_DATE_OR_PESEL') && (
                <>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>{lang === 'pl' ? 'PESEL (automatycznie uzupełni datę urodzenia)' : 'PESEL (auto-fills Date of Birth)'}</span>
                      {jpkMissingModal.form.pesel?.length === 11 && (
                        <span style={{ fontSize: '0.72rem', fontWeight: 600, color: validatePESEL(jpkMissingModal.form.pesel) ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-danger))' }}>
                          {validatePESEL(jpkMissingModal.form.pesel) ? '✓ OK' : (lang === 'pl' ? 'Błędny PESEL' : 'Invalid')}
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      className="form-input"
                      value={jpkMissingModal.form.pesel}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 11);
                        const dob = digits.length === 11 && validatePESEL(digits) ? decodeBirthDateFromPesel(digits) : '';
                        setJpkMissingModal((prev) => ({
                          ...prev,
                          form: { ...prev.form, pesel: digits, ...(dob ? { birthDate: dob } : {}) }
                        }));
                      }}
                      placeholder={lang === 'pl' ? '11 cyfr PESEL' : '11-digit PESEL'}
                      style={{ fontFamily: 'monospace' }}
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">{lang === 'pl' ? 'Data urodzenia (wymagana w JPK) *' : 'Date of Birth (required in JPK) *'}</label>
                    <input
                      type="date"
                      className="form-input"
                      required
                      value={jpkMissingModal.form.birthDate}
                      onChange={(e) => setJpkMissingModal((prev) => ({ ...prev, form: { ...prev.form, birthDate: e.target.value } }))}
                    />
                  </div>
                </>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setJpkMissingModal(null)}>
                {lang === 'pl' ? 'Anuluj' : 'Cancel'}
              </button>
              <button type="submit" className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <Download size={15} />
                {lang === 'pl' ? 'Zapisz w Ustawieniach i pobierz XML' : 'Save to Settings & Download XML'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* Confirmation Modal: Mark Filing as Sent / Submitted */}
      {filingConfirmModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="modal-overlay"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100vw',
            height: '100vh',
            zIndex: 999999,
            backgroundColor: 'rgba(9, 11, 17, 0.82)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => setFilingConfirmModal(null)}
        >
          <div 
            className="modal-card"
            style={{
              backgroundColor: 'hsl(var(--bg-surface))',
              borderRadius: '16px',
              border: '1px solid hsl(var(--border-color))',
              boxShadow: '0 24px 48px -12px rgba(0,0,0,0.45)',
              width: '490px',
              maxWidth: '96vw',
              padding: '1.6rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1.15rem',
              color: 'hsl(var(--text-primary))'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
              <div 
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '12px',
                  backgroundColor: 'hsla(var(--accent-info) / 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <Send size={22} style={{ color: 'hsl(var(--accent-info))' }} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                  {lang === 'pl' 
                    ? `Potwierdź wysłanie: ${filingConfirmModal.title}` 
                    : `Confirm Submission: ${filingConfirmModal.title}`}
                </h3>
                <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: 'hsl(var(--text-muted))' }}>
                  {biLabel('Statutory Filing Compliance Record', 'Rejestr spełnienia obowiązku ustawowego')}
                </p>
              </div>
            </div>

            <div style={{ fontSize: '0.88rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5 }}>
              {lang === 'pl' ? (
                <>
                  Czy potwierdzasz, że <strong>{filingConfirmModal.label}</strong> za okres <strong>{filingConfirmModal.monthStr}</strong> została faktycznie przekazana do <strong>{filingConfirmModal.destination}</strong>?
                </>
              ) : (
                <>
                  Please confirm that the <strong>{filingConfirmModal.label}</strong> for period <strong>{filingConfirmModal.monthStr}</strong> was successfully submitted to <strong>{filingConfirmModal.destination}</strong>.
                </>
              )}
            </div>

            <div style={{ padding: '0.75rem 0.9rem', borderRadius: '8px', backgroundColor: 'hsla(var(--accent-warning) / 0.1)', border: '1px solid hsla(var(--accent-warning) / 0.3)', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
              <strong>{biLabel('Auditable Record', 'Trwały znacznik czasu')}:</strong> {lang === 'pl' 
                ? 'System zapisze datę i godzinę potwierdzenia. Odpowiedni alert w centrum powiadomień zostanie automatycznie wyczyszczony.'
                : 'The system will record the exact submission date and time. Any pending deadline alerts in your notifications will clear automatically.'}
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                {biLabel('Date of Submission', 'Data złożenia / wysyłki')}:
              </label>
              <input 
                type="date"
                value={filingDateInput}
                onChange={(e) => setFilingDateInput(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.6rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid hsl(var(--border-color))',
                  backgroundColor: 'hsl(var(--bg-canvas))',
                  color: 'hsl(var(--text-primary))',
                  fontSize: '0.9rem'
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setFilingConfirmModal(null)}
              >
                {biLabel('Cancel', 'Anuluj')}
              </button>

              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleConfirmFiling(filingDateInput)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <CheckCircle2 size={16} />
                {biLabel('Confirm & Save Timestamp', 'Potwierdź i zapisz znacznik czasu')}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Accountant Package Email Dispatch In-App Modal */}
      {showEmailPackModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="modal-overlay"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100vw',
            height: '100vh',
            zIndex: 999999,
            backgroundColor: 'rgba(9, 11, 17, 0.82)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => setShowEmailPackModal(false)}
        >
          <div 
            className="modal-card"
            style={{
              backgroundColor: 'hsl(var(--bg-surface))',
              borderRadius: '16px',
              border: '1px solid hsl(var(--border-color))',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
              width: '520px',
              maxWidth: '96vw',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              color: 'hsl(var(--text-primary))'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div style={{
              padding: '1.25rem 1.5rem',
              borderBottom: '1px solid hsl(var(--border-color))',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              backgroundColor: 'hsl(var(--bg-panel))'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  backgroundColor: 'hsla(var(--accent-primary) / 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'hsl(var(--accent-primary))'
                }}>
                  <Mail size={20} />
                </div>
                <div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'hsl(var(--text-primary))' }}>
                    {lang === 'pl' ? 'Wyślij Paczkę Księgową (ZIP)' : 'Email Accountant Pack (.zip)'}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                    {effectivePackTarget} &bull; {safeSettings?.accountantName || safeSettings?.accountantContact || (lang === 'pl' ? 'Księgowy' : 'Accountant')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowEmailPackModal(false)}
                style={{ padding: '0.4rem', borderRadius: '50%', border: 'none', background: 'transparent', cursor: 'pointer', color: 'hsl(var(--text-secondary))' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
              <div style={{ fontSize: '0.84rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5 }}>
                {lang === 'pl'
                  ? `System wygeneruje i wyśle archiwum ZIP zawierające faktury sprzedaży, koszty, plik XML JPK oraz podsumowanie podatkowe za okres ${effectivePackTarget}.`
                  : `The system will generate and dispatch a ZIP package containing sales invoices, cost invoices, JPK XML, and a tax brief for ${effectivePackTarget}.`}
              </div>

              <div>
                <label className="form-label" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.82rem', fontWeight: 700 }}>
                  {lang === 'pl' ? 'Adres e-mail księgowego (odbiorca):' : 'Accountant Email Address (Recipient):'}
                </label>
                <input
                  type="email"
                  value={packModalEmailInput}
                  onChange={(e) => setPackModalEmailInput(e.target.value)}
                  placeholder={lang === 'pl' ? 'np. ksiegowosc@biuro.pl' : 'e.g. accountant@firm.com'}
                  className="form-input"
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.85rem',
                    fontSize: '0.88rem',
                    fontWeight: 500
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSendPackFromModal();
                  }}
                />
              </div>

              <div 
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.65rem',
                  padding: '0.65rem 0.85rem',
                  borderRadius: '8px',
                  backgroundColor: 'hsl(var(--bg-panel))',
                  border: '1px solid hsl(var(--border-color))',
                  cursor: 'pointer'
                }}
                onClick={() => setPackModalSaveDefault(!packModalSaveDefault)}
              >
                <input
                  type="checkbox"
                  id="packModalSaveDefaultCb"
                  checked={packModalSaveDefault}
                  onChange={(e) => setPackModalSaveDefault(e.target.checked)}
                  style={{ cursor: 'pointer' }}
                />
                <label htmlFor="packModalSaveDefaultCb" style={{ cursor: 'pointer', fontSize: '0.78rem', color: 'hsl(var(--text-primary))' }}>
                  {lang === 'pl' ? 'Zapisz ten adres jako domyślny e-mail księgowego' : 'Save as default accountant email in Settings'}
                </label>
              </div>
            </div>

            {/* Footer */}
            <div style={{
              padding: '1.1rem 1.5rem',
              borderTop: '1px solid hsl(var(--border-color))',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.65rem',
              backgroundColor: 'hsl(var(--bg-panel))'
            }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowEmailPackModal(false)}
                disabled={isEmailingAccountant}
                style={{ fontSize: '0.84rem', padding: '0.45rem 1rem' }}
              >
                {lang === 'pl' ? 'Anuluj' : 'Cancel'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSendPackFromModal}
                disabled={isEmailingAccountant || !packModalEmailInput.trim()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  fontSize: '0.84rem',
                  padding: '0.45rem 1.25rem',
                  fontWeight: 700
                }}
              >
                <Mail size={15} />
                <span>{isEmailingAccountant ? (lang === 'pl' ? 'Wysyłanie...' : 'Sending...') : (lang === 'pl' ? 'Wyślij Paczkę ZIP' : 'Send ZIP Pack')}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ────────────────── DEDICATED PRINT DOCUMENT (OFFICIAL A4 EXECUTIVE AUDIT REPORT) ────────────────── */}
      {(() => {
        const isPlPrint = lang === 'pl';
        const pr = (en, pl) => (isPlPrint ? pl : (
          <>
            <span>{en}</span>
            <span style={{ display: 'block', fontSize: '6.8pt', color: '#475569', fontWeight: 400, marginTop: '1px' }}>{pl}</span>
          </>
        ));
        const prInline = (en, pl) => (isPlPrint ? pl : `${en} / ${pl}`);
        const printFormTitle = isPlPrint
          ? formTitle
          : (taxScheme === 'ryczalt'
            ? 'PIT-28 (Lump-Sum / Ryczałt)'
            : (taxScheme === 'flat' ? 'PIT-36L (Flat 19% / Liniowy)' : 'PIT-36 (Scale 12%/32% / Skala)'));
        const printTaxRate = taxScheme === 'ryczalt'
          ? `${(ryczaltRate * 100).toFixed(1)}% (${isPlPrint ? 'Ryczałt' : 'Lump-sum / Ryczałt'})`
          : (taxScheme === 'flat'
            ? (isPlPrint ? '19.0% (Liniowy)' : '19.0% (Flat / Liniowy)')
            : (isPlPrint ? '12% / 32% (Skala)' : '12% / 32% (Scale / Skala)'));
        const printDocTitleEn = activeTab === 'annual_pit'
          ? `ANNUAL TAX SUMMARY (${formCode})`
          : (activeTab === 'zus_dra' ? 'ZUS DRA CONTRIBUTIONS SUMMARY' : 'JPK_V7M VAT DECLARATION');
        const printDocTitlePl = activeTab === 'annual_pit'
          ? `ROCZNE ZESTAWIENIE PODATKOWE (${formCode})`
          : (activeTab === 'zus_dra' ? 'ZESTAWIENIE SKŁADEK ZUS DRA' : 'DEKLARACJA VAT JPK_V7M');

        return (
      <div className="print-only tax-report-print">
        {/* Header Letterhead */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', borderBottom: '2px solid #0f172a', paddingBottom: '0.6rem', marginBottom: '0.75rem' }}>
          <div style={{ flex: '1 1 52%', minWidth: 0 }}>
            <div style={{ fontSize: '12.5pt', fontWeight: 800, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '-0.02em' }}>
              {safeSettings?.companyName || safeSettings?.fullName || (isPlPrint ? 'PRZEDSIĘBIORSTWO' : 'BUSINESS ENTITY')}
            </div>
            <div style={{ fontSize: '8.5pt', color: '#334155', marginTop: '0.15rem' }}>
              {safeSettings?.nip ? `NIP: ${safeSettings.nip}` : ''}
              {safeSettings?.regon ? ` | REGON: ${safeSettings.regon}` : ''}
            </div>
            <div style={{ fontSize: '8pt', color: '#475569', marginTop: '0.1rem' }}>
              {safeSettings?.street ? `${safeSettings.street}, ` : ''}
              {safeSettings?.postalCode ? `${safeSettings.postalCode} ` : ''}
              {safeSettings?.city || ''}
            </div>
            {safeSettings?.taxOffice && (
              <div style={{ fontSize: '7.5pt', color: '#64748b', marginTop: '0.1rem' }}>
                {prInline('Tax Office', 'Właściwy Urząd Skarbowy')}: <strong>{safeSettings.taxOffice}</strong>
              </div>
            )}
          </div>

          <div style={{ flex: '1 1 48%', minWidth: 0, textAlign: 'right' }}>
            <div style={{ fontSize: '10pt', fontWeight: 800, color: '#0f172a', textTransform: 'uppercase', lineHeight: 1.25 }}>
              {isPlPrint ? printDocTitlePl : (
                <>
                  <div>{printDocTitleEn}</div>
                  <div style={{ fontSize: '8pt', fontWeight: 700, color: '#475569', marginTop: '0.1rem' }}>{printDocTitlePl}</div>
                </>
              )}
            </div>
            <div style={{ fontSize: '8.2pt', fontWeight: 700, color: '#2563eb', marginTop: '0.2rem' }}>
              {activeTab === 'annual_pit'
                ? `${prInline('TAX YEAR', 'ROK PODATKOWY')}: ${selectedYear}`
                : `${prInline('SETTLEMENT PERIOD', 'OKRES ROZLICZENIOWY')}: ${isPlPrint ? (currentMonthObj?.namePl?.toUpperCase() || '') : `${currentMonthObj?.nameEn?.toUpperCase() || ''} / ${currentMonthObj?.namePl?.toUpperCase() || ''}`} ${selectedYear}`}
            </div>
            <div style={{ fontSize: '7.5pt', color: '#64748b', marginTop: '0.12rem' }}>
              {prInline('Generated', 'Data wygenerowania')}: {new Date().toLocaleDateString(isPlPrint ? 'pl-PL' : 'en-GB')}
            </div>
            <div style={{ fontSize: '7pt', color: '#94a3b8' }}>
              {prInline('Currency', 'Waluta')}: <strong>PLN</strong> | Status: <strong>{isPlPrint ? 'OFICJALNY AUDYT ROZLICZENIOWY' : 'OFFICIAL AUDIT / OFICJALNY AUDYT'}</strong>
            </div>
          </div>
        </div>

        {/* Section 1: Core Parameters & Legal Form */}
        <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 0.95fr 1.25fr 0.8fr', gap: '0.5rem', marginBottom: '0.7rem', background: '#f8fafc', padding: '0.45rem 0.65rem', borderRadius: '4px', border: '1px solid #cbd5e1' }}>
          <div>
            <div style={{ fontSize: '6.8pt', color: '#64748b', textTransform: 'uppercase' }}>{prInline('Tax Form', 'Forma Opodatkowania')}</div>
            <div style={{ fontSize: '8.2pt', fontWeight: 700, color: '#0f172a' }}>{printFormTitle}</div>
          </div>
          <div>
            <div style={{ fontSize: '6.8pt', color: '#64748b', textTransform: 'uppercase' }}>{prInline('Tax Rate', 'Stawka Podatku')}</div>
            <div style={{ fontSize: '8.2pt', fontWeight: 700, color: '#0f172a' }}>{printTaxRate}</div>
          </div>
          <div>
            <div style={{ fontSize: '6.8pt', color: '#64748b', textTransform: 'uppercase' }}>{prInline('ZUS Scheme', 'Schemat ZUS')}</div>
            <div style={{ fontSize: '8.2pt', fontWeight: 700, color: '#0f172a' }}>
              {currentScheme.title} <span style={{ whiteSpace: 'nowrap' }}>({currentScheme.code})</span>
            </div>
          </div>
          <div>
            <div style={{ fontSize: '6.8pt', color: '#64748b', textTransform: 'uppercase' }}>{prInline('PIT Deadline', 'Termin PIT')}</div>
            <div style={{ fontSize: '8.2pt', fontWeight: 700, color: '#dc2626', whiteSpace: 'nowrap' }}>30-04-{selectedYear + 1}</div>
          </div>
        </div>

        {/* Section 2: Summary Table */}
        <div style={{ marginBottom: '0.75rem' }}>
          <div style={{ fontSize: '8.8pt', fontWeight: 700, color: '#0f172a', marginBottom: '0.25rem', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
            {prInline(`1. Annual Tax Settlement Summary for ${selectedYear}`, `1. Zbiorcze Rozliczenie Podatkowe za Rok ${selectedYear}`)}
          </div>
          <table>
            <thead>
              <tr>
                <th style={{ width: '32px', textAlign: 'center' }}>{isPlPrint ? 'Lp.' : '#'}</th>
                <th>{prInline('Annual Settlement Item', 'Pozycja Rozliczenia Rocznego')}</th>
                <th style={{ textAlign: 'right', width: '105px' }}>{prInline('Amount (PLN)', 'Kwota (PLN)')}</th>
                <th>{prInline('Legal Basis / Notes', 'Podstawa prawna / Komentarz')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ textAlign: 'center' }}>1.</td>
                <td><strong>{pr('Annual gross revenue', 'Przychód roczny brutto')}</strong></td>
                <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatPLN(annualRevenue)}</td>
                <td>{pr('Total revenue from issued sales invoices', 'Suma przychodów z wystawionych faktur sprzedaży')}</td>
              </tr>
              {taxScheme !== 'ryczalt' && (
                <tr>
                  <td style={{ textAlign: 'center' }}>2.</td>
                  <td>{pr('Deductible business expenses', 'Koszty uzyskania przychodów')}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700, color: '#dc2626' }}>-{formatPLN(annualCosts)}</td>
                  <td>{pr('Business expenses recorded in KPiR', 'Wydatki firmowe ujęte w KPiR')}</td>
                </tr>
              )}
              <tr>
                <td style={{ textAlign: 'center' }}>{taxScheme !== 'ryczalt' ? '3.' : '2.'}</td>
                <td>{pr('Deducted ZUS social security contributions', 'Odliczone składki ZUS na ubezpieczenia społeczne')}</td>
                <td style={{ textAlign: 'right', fontWeight: 700, color: '#16a34a' }}>-{formatPLN(annualSocialPaid)}</td>
                <td>{pr('Pension, disability, sickness & accident contributions', 'Składki emerytalne, rentowe, chorobowe, wypadkowe')}</td>
              </tr>
              <tr>
                <td style={{ textAlign: 'center' }}>{taxScheme !== 'ryczalt' ? '4.' : '3.'}</td>
                <td>{pr('Deducted ZUS health insurance contributions', 'Odliczone składki ZUS na ubezpieczenie zdrowotne')}</td>
                <td style={{ textAlign: 'right', fontWeight: 700, color: annualHealthDeductible > 0 ? '#16a34a' : '#64748b' }}>
                  {annualHealthDeductible > 0 ? `-${formatPLN(annualHealthDeductible)}` : '0,00'}
                </td>
                <td>
                  {taxScheme === 'ryczalt'
                    ? pr('50% of paid health insurance contributions', '50% zapłaconych składek zdrowotnych')
                    : (taxScheme === 'flat'
                      ? pr('Deductible up to statutory cap (14,100 PLN)', 'Odliczenie do limitu ustawowego (14 100 PLN)')
                      : pr('Not deductible under Tax Scale', 'Brak możliwości odliczenia (Skala)'))}
                </td>
              </tr>
              <tr style={{ backgroundColor: '#f1f5f9' }}>
                <td style={{ textAlign: 'center' }}>{taxScheme !== 'ryczalt' ? '5.' : '4.'}</td>
                <td><strong>{pr(`Tax base (${formCode})`, `Podstawa opodatkowania (${formCode})`)}</strong></td>
                <td style={{ textAlign: 'right', fontWeight: 800, color: '#2563eb' }}>{formatPLN(annualTaxBase)}</td>
                <td>{pr('Taxable base for income tax calculation', 'Podstawa do wyliczenia podatku dochodowego')}</td>
              </tr>
              <tr>
                <td style={{ textAlign: 'center' }}>{taxScheme !== 'ryczalt' ? '6.' : '5.'}</td>
                <td><strong>{pr(`Annual income tax due for ${selectedYear}`, `Należny podatek dochodowy za rok ${selectedYear}`)}</strong></td>
                <td style={{ textAlign: 'right', fontWeight: 800 }}>{formatPLN(annualCalculatedTax)}</td>
                <td>
                  {pr(
                    `Annual tax calculated at ${taxScheme === 'ryczalt' ? `${(ryczaltRate * 100).toFixed(1)}%` : (taxScheme === 'flat' ? '19%' : '12%/32%')} rate`,
                    `Obliczony podatek roczny wg stawki ${taxScheme === 'ryczalt' ? `${(ryczaltRate * 100).toFixed(1)}%` : (taxScheme === 'flat' ? '19%' : '12%/32%')}`
                  )}
                </td>
              </tr>
              <tr>
                <td style={{ textAlign: 'center' }}>{taxScheme !== 'ryczalt' ? '7.' : '6.'}</td>
                <td>{pr('Total monthly PIT advances paid to Tax Microaccount', 'Suma należnych zaliczek miesięcznych na Mikrorachunek')}</td>
                <td style={{ textAlign: 'right', fontWeight: 700, color: '#2563eb' }}>{formatPLN(annualCalculatedTax)}</td>
                <td>{pr('Monthly PIT advances remitted to the Tax Office', 'Miesięczne zaliczki PIT odprowadzone do Urzędu Skarbowego')}</td>
              </tr>
              <tr className="total-row" style={{ backgroundColor: '#f0fdf4' }}>
                <td style={{ textAlign: 'center', fontWeight: 800 }}>✓</td>
                <td><strong style={{ color: '#16a34a' }}>{pr('FINAL ANNUAL SETTLEMENT RESULT', 'OSTATECZNY WYNIK ROZLICZENIA ROCZNEGO')}</strong></td>
                <td style={{ textAlign: 'right', fontWeight: 900, color: '#16a34a', fontSize: '9.5pt' }}>0,00 PLN</td>
                <td><strong>{pr('Settled in full via monthly advances (No surcharge)', 'Rozliczone w pełnej wysokości w zaliczkach (Brak dopłaty)')}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Section 3: 12-Month Itemized Grid */}
        <div style={{ marginBottom: '0.85rem' }}>
          <div style={{ fontSize: '8.8pt', fontWeight: 700, color: '#0f172a', marginBottom: '0.25rem', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
            {prInline(`2. Monthly Breakdown of Revenue, Costs & Contributions (${selectedYear})`, `2. Miesięczne Zestawienie Przychodów, Kosztów i Odprowadzonych Składek (${selectedYear})`)}
          </div>
          <table>
            <thead>
              <tr>
                <th style={{ width: isPlPrint ? '80px' : '125px' }}>{prInline('Month', 'Miesiąc')}</th>
                <th style={{ textAlign: 'right' }}>{prInline('Revenue (PLN)', 'Przychód (PLN)')}</th>
                {taxScheme !== 'ryczalt' && <th style={{ textAlign: 'right' }}>{prInline('Costs (PLN)', 'Koszty (PLN)')}</th>}
                <th style={{ textAlign: 'right' }}>{prInline('Social ZUS', 'ZUS Społeczne')}</th>
                <th style={{ textAlign: 'right' }}>{prInline('Health ZUS', 'ZUS Zdrowotne')}</th>
                <th style={{ textAlign: 'right' }}>{prInline('PIT Advance', 'Zaliczka PIT')}</th>
              </tr>
            </thead>
            <tbody>
              {annualMonthlyBreakdown.map((row) => {
                const mObj = months.find(m => m.id === row.monthId);
                const monthLabel = isPlPrint
                  ? (mObj?.namePl || row.monthName)
                  : `${mObj?.nameEn || row.monthName} / ${mObj?.namePl || ''}`;
                return (
                  <tr key={row.monthId}>
                    <td style={{ fontWeight: 600 }}>{monthLabel}</td>
                    <td style={{ textAlign: 'right' }}>{formatPLN(row.revenue)}</td>
                    {taxScheme !== 'ryczalt' && <td style={{ textAlign: 'right', color: row.costs > 0 ? '#dc2626' : '#64748b' }}>{formatPLN(row.costs)}</td>}
                    <td style={{ textAlign: 'right' }}>{formatPLN(row.socialZus)}</td>
                    <td style={{ textAlign: 'right' }}>{formatPLN(row.healthZus)}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatPLN(row.pitAdvance)}</td>
                  </tr>
                );
              })}
              <tr className="total-row">
                <td><strong>{prInline(`TOTAL (${selectedYear})`, `RAZEM (${selectedYear})`)}</strong></td>
                <td style={{ textAlign: 'right', fontWeight: 800 }}>{formatPLN(annualRevenue)}</td>
                {taxScheme !== 'ryczalt' && <td style={{ textAlign: 'right', fontWeight: 800 }}>{formatPLN(annualCosts)}</td>}
                <td style={{ textAlign: 'right', fontWeight: 800 }}>{formatPLN(annualSocialPaid)}</td>
                <td style={{ textAlign: 'right', fontWeight: 800 }}>{formatPLN(allYearHealthPaid)}</td>
                <td style={{ textAlign: 'right', fontWeight: 800 }}>{formatPLN(annualCalculatedTax)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Section 4: Signatures & Compliance Stamp */}
        <div style={{ marginTop: '0.9rem', paddingTop: '0.6rem', borderTop: '1px solid #cbd5e1', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <div style={{ fontSize: '7.2pt', color: '#64748b', lineHeight: 1.35, width: '100%' }}>
            {isPlPrint ? (
              <>Dokument sporządzony w systemie elektronicznym. Raport stanowi podstawę do sporządzenia deklaracji <strong>{formCode}</strong> do Urzędu Skarbowego.</>
            ) : (
              <>
                <div>Generated electronically. This report serves as the basis for filing the <strong>{formCode}</strong> annual tax return with the Tax Office.</div>
                <div style={{ marginTop: '2px' }}>Dokument sporządzony w systemie elektronicznym. Raport stanowi podstawę do sporządzenia deklaracji <strong>{formCode}</strong> do Urzędu Skarbowego.</div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '1.5rem' }}>
            <div style={{ fontSize: '6.8pt', color: '#94a3b8' }}>
              {prInline('Audit ID', 'Identyfikator audytu')}: <strong>SYS-REP-{selectedYear}-{Date.now().toString(36).toUpperCase()}</strong>
            </div>

            <div style={{ display: 'flex', gap: '2rem', textAlign: 'center', flexShrink: 0 }}>
              <div>
                <div style={{ width: '160px', borderBottom: '1px dotted #0f172a', margin: '0 auto 0.2rem' }}></div>
                <div style={{ fontSize: '6.8pt', color: '#64748b' }}>{prInline('Date & place', 'Data i miejsce sporządzenia')}</div>
              </div>
              <div>
                <div style={{ width: '190px', borderBottom: '1px dotted #0f172a', margin: '0 auto 0.2rem' }}></div>
                <div style={{ fontSize: '6.8pt', color: '#64748b' }}>{prInline('Taxpayer / Accountant signature', 'Podpis podatnika / księgowego')}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
        );
      })()}

      {showUplModal && (
        <UplModal
          settings={safeSettings}
          onClose={() => setShowUplModal(false)}
          isPl={lang === 'pl'}
        />
      )}

      {showVatRModal && (
        <VatRChangeModal
          settings={safeSettings}
          currentPeriod={vatFilingPeriod}
          startDate={vatLockStatus.startDate}
          onSaveModeChange={(updates) => {
            if (onSaveSettings) {
              onSaveSettings({ ...safeSettings, ...updates });
            }
          }}
          onClose={() => setShowVatRModal(false)}
          isPl={lang === 'pl'}
        />
      )}

      {transferSlip && (
        <TaxTransferSlipModal
          isOpen={Boolean(transferSlip)}
          onClose={() => setTransferSlip(null)}
          type={transferSlip.type}
          amountPln={transferSlip.amountPln}
          monthStr={activeMonthStr}
          settings={safeSettings}
          lang={lang}
        />
      )}

      <BankReconcileModal
        isOpen={showBankReconcile}
        onClose={() => setShowBankReconcile(false)}
        invoices={invoices}
        expenses={expenses}
        lang={lang}
        onApplyReconciliation={({ matchedSales, matchedExpenses }) => {
          if (onTogglePayment) {
            matchedSales.forEach(m => onTogglePayment(m.invoice.invoiceNumber, true, m.transaction.date));
          }
          if (onToggleExpensePayment) {
            matchedExpenses.forEach(m => onToggleExpensePayment(m.expense, true, m.transaction.date));
          }
        }}
      />

      <TemplatesVaultModal
        isOpen={showTemplatesVault}
        onClose={() => setShowTemplatesVault(false)}
        settings={safeSettings}
        lang={lang}
      />

    </div>
  );
}
