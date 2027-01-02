import React, { useState, useEffect, useRef } from 'react';
import DocumentViewer from './DocumentViewer';
import { buildMonthPeriods, docMonthKey, docPaymentStatus } from '../utils/docPeriods';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Plus, Edit2, Copy, FileText, CheckCircle2, Clock, Send, Mail, Bell, AlertCircle, Download, Trash2, MoreVertical, X, FileSpreadsheet, Check, Calendar, Lock, RefreshCw, MessageSquare, TrendingUp, Filter, Settings as SettingsIcon, ArrowUpDown, ArrowUp, ArrowDown, Paperclip, Maximize2, Minimize2 } from 'lucide-react';
import { API_BASE_URL } from '../utils/config';
import { generateInvoicePdf, buildOverduePaymentDemandText, generateBusinessDocumentPdf } from '../utils/pdfGenerator';
import { downloadInvoicePdf } from '../utils/accountantExport';

import { generateKsefXml } from '../utils/ksefXml';
import { t } from '../utils/translations';
import { getWarsawDateParts } from '../utils/taxBaseline';
import { compareLocaleStrings } from '../utils/invoiceSort';
import { guardNumericKeyDown, sanitizeDecimalInput, parseStrictNumber } from '../utils/inputValidation';
import { toSingleLanguageEmail } from '../utils/mailLanguage'; import { buildInvoiceEmail, getInvoicePaidTotal, getInvoiceRemaining } from '../utils/invoiceEmails';
import EmailPreview from './EmailPreview';
import { withViewTransition } from '../utils/viewTransition';
import { formatPLN } from '../utils/formatMoney';

const DEFAULT_VISIBLE_COLUMNS = {
  no: true,
  type: true,
  invoiceNumber: true,
  description: true,
  ksefStatus: true,
  buyer: true,
  net: true,
  vat: true,
  gross: true,
  issueDate: true,
  deliveryDate: true,
  dueDate: true,
  remainingToPay: true,
  currency: true,
  payment: true,
  issue: true,
  send: true,
  actions: true
};

const DEFAULT_INVOICE_UI_PREFS = {
  visibleColumns: DEFAULT_VISIBLE_COLUMNS,
  pageSize: 100,
  sortColumn: 'issueDate',
  sortDirection: 'asc',
  statusFilter: 'all',
  showFiltersPanel: false
};

// Balance in the invoice's own currency (the column shows that currency), net of partial payments.
const getRemainingToPay = (inv) => {
  if (inv.isPaid) return 0;
  const gross = Number(inv.summary?.gross ?? inv.summaryPln?.gross ?? 0) || 0;
  const paid = Array.isArray(inv.payments) && inv.payments.length
    ? inv.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    : (Number(inv.paidAmount) || 0);
  return Math.max(0, Math.round((gross - paid) * 100) / 100);
};

export default function InvoiceList({ 
  invoices = [], 
  recipientLang = null, // (inv) => 'pl' | 'en' | null — null keeps the bilingual PL/EN emails
  navigationTarget = null,
  onAddInvoice, 
  onEditInvoice, 
  onIssueForBuyer, 
  onIssueCorrectiveInvoice,
  onNewInvoice,
  onTogglePayment,
  onSendToKsef,
  onDeleteInvoice,
  onUpdateInvoice,
  settings,
  onSaveSettings,
  themeToggle
}) {
  const lang = settings?.language || 'en';
  const today = new Date();
  const username = (typeof localStorage !== 'undefined' ? localStorage.getItem('username') : '') || 'default';
  const storageKey = `polish_accountant_invoice_ui_${username}`;

  const loadInitialPrefs = () => {
    if (settings?.invoiceUiPreferences) {
      return {
        ...DEFAULT_INVOICE_UI_PREFS,
        ...settings.invoiceUiPreferences,
        visibleColumns: {
          ...DEFAULT_VISIBLE_COLUMNS,
          ...(settings.invoiceUiPreferences.visibleColumns || {})
        }
      };
    }
    try {
      const saved = localStorage.getItem(storageKey) || localStorage.getItem('polish_accountant_invoice_columns');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.visibleColumns) {
          return {
            ...DEFAULT_INVOICE_UI_PREFS,
            ...parsed,
            visibleColumns: { ...DEFAULT_VISIBLE_COLUMNS, ...parsed.visibleColumns }
          };
        } else {
          return {
            ...DEFAULT_INVOICE_UI_PREFS,
            visibleColumns: { ...DEFAULT_VISIBLE_COLUMNS, ...parsed }
          };
        }
      }
    } catch {}
    return DEFAULT_INVOICE_UI_PREFS;
  };

  const initialPrefs = loadInitialPrefs();

  const [activeYear, setActiveYear] = useState(today.getFullYear());
  const [activeMonth, setActiveMonth] = useState(today.getMonth() + 1);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialPrefs.statusFilter || 'all'); // 'all', 'paid', 'unpaid'
  const [selectedInvoices, setSelectedInvoices] = useState({}); // bulk selection
  
  // Portal based dropdown menu tracking
  const [dropdownOpenInvoice, setDropdownOpenInvoice] = useState(null);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0, openUpward: false });

  const [historyModalInvoice, setHistoryModalInvoice] = useState(null);
  const [previewModalInvoice, setPreviewModalInvoice] = useState(null);
  const [ksefVerify, setKsefVerify] = useState(null); // { loading, result, error, ksefNumber }

  const handleDownloadUpo = async (inv) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/ksef/upo/${encodeURIComponent(inv.invoiceNumber)}`, { credentials: 'include' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `UPO_${String(inv.invoiceNumber).replace(/[^a-zA-Z0-9._-]/g, '_')}.xml`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleVerifyInKsef = async (ksefNumber) => {
    setKsefVerify({ loading: true, ksefNumber });
    try {
      const res = await fetch(`${API_BASE_URL}/api/ksef/verify/${encodeURIComponent(ksefNumber)}`, { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      setKsefVerify({ loading: false, ksefNumber, result: data });
    } catch (err) {
      setKsefVerify({ loading: false, ksefNumber, error: err.message });
    }
  };
  const [paymentModalInvoice, setPaymentModalInvoice] = useState(null);
  const [depositDate, setDepositDate] = useState('');
  const [depositAmount, setDepositAmount] = useState('');
  const [sendingEmailMap, setSendingEmailMap] = useState({});
  const [bulkDownloadDropdownOpen, setBulkDownloadDropdownOpen] = useState(false);
  const [bulkChangesDropdownOpen, setBulkChangesDropdownOpen] = useState(false);
  const [bulkDraftsDropdownOpen, setBulkDraftsDropdownOpen] = useState(false);
  const [demandMenu, setDemandMenu] = useState(null); // { inv, top, left }
  const [issueRowMenu, setIssueRowMenu] = useState(null); // { inv, top, left }
  const [confirmModal, setConfirmModal] = useState(null); // { title, message, confirmLabel, danger, onConfirm }
  const [, setAttachmentVersion] = useState(0);
  const [isExpandedView, setIsExpandedView] = useState(() => {
    try { return localStorage.getItem('sales_table_density') === 'expanded'; } catch { return false; }
  });
  const toggleTableDensity = () => {
    setIsExpandedView(prev => {
      const next = !prev;
      try { localStorage.setItem('sales_table_density', next ? 'expanded' : 'compact'); } catch {}
      return next;
    });
  };
  
  // Refined toolbar & popovers
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(Boolean(initialPrefs.showFiltersPanel));
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [pageSize, setPageSize] = useState(initialPrefs.pageSize || 100);
  const [sortColumn, setSortColumn] = useState(initialPrefs.sortColumn || 'issueDate');
  const [sortDirection, setSortDirection] = useState(initialPrefs.sortDirection || 'asc'); // 'asc' | 'desc'
  const [visibleColumns, setVisibleColumns] = useState(initialPrefs.visibleColumns || DEFAULT_VISIBLE_COLUMNS);

  const persistUiPrefs = (overrides = {}) => {
    const nextPrefs = {
      visibleColumns,
      pageSize,
      sortColumn,
      sortDirection,
      statusFilter,
      showFiltersPanel,
      ...overrides
    };
    try {
      localStorage.setItem(storageKey, JSON.stringify(nextPrefs));
      localStorage.setItem('polish_accountant_invoice_columns', JSON.stringify(nextPrefs.visibleColumns));
    } catch {}
    if (onSaveSettings) {
      onSaveSettings({
        ...settings,
        invoiceUiPreferences: nextPrefs
      });
    }
  };

  // Sync if settings arrive late from backend
  useEffect(() => {
    if (settings?.invoiceUiPreferences) {
      const prefs = settings.invoiceUiPreferences;
      if (prefs.visibleColumns) {
        setVisibleColumns(prev => ({ ...DEFAULT_VISIBLE_COLUMNS, ...prev, ...prefs.visibleColumns }));
      }
      if (prefs.pageSize) setPageSize(prefs.pageSize);
      if (prefs.sortColumn) setSortColumn(prefs.sortColumn);
      if (prefs.sortDirection) setSortDirection(prefs.sortDirection);
      if (prefs.statusFilter) setStatusFilter(prefs.statusFilter);
      if (typeof prefs.showFiltersPanel === 'boolean') setShowFiltersPanel(prefs.showFiltersPanel);
    }
  }, [settings?.invoiceUiPreferences]);

  const handleToggleColumn = (col, checked) => {
    const nextCols = { ...visibleColumns, [col]: checked };
    setVisibleColumns(nextCols);
    persistUiPrefs({ visibleColumns: nextCols });
  };

  const handleResetColumns = () => {
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
    setPageSize(DEFAULT_INVOICE_UI_PREFS.pageSize);
    setSortColumn(DEFAULT_INVOICE_UI_PREFS.sortColumn);
    setSortDirection(DEFAULT_INVOICE_UI_PREFS.sortDirection);
    setStatusFilter(DEFAULT_INVOICE_UI_PREFS.statusFilter);
    setShowFiltersPanel(false);
    try {
      localStorage.removeItem(storageKey);
      localStorage.removeItem('polish_accountant_invoice_columns');
    } catch {}
    if (onSaveSettings) {
      onSaveSettings({
        ...settings,
        invoiceUiPreferences: DEFAULT_INVOICE_UI_PREFS
      });
    }
    toast.success(lang === 'pl' ? 'Przywrócono domyślny układ kolumn i filtry' : 'Columns and filters reset to default');
  };

  const invoiceDateInputRef = useRef(null);

  // Close dropdown on window resize or scroll
  useEffect(() => {
    const handleScrollOrResize = () => {
      if (dropdownOpenInvoice) setDropdownOpenInvoice(null);
    };
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [dropdownOpenInvoice]);

  useEffect(() => {
    if (navigationTarget) {
      if (navigationTarget.year) setActiveYear(Number(navigationTarget.year));
      if (navigationTarget.month) setActiveMonth(Number(navigationTarget.month));
      if (navigationTarget.search !== undefined) setSearchTerm(navigationTarget.search);
      setStatusFilter('all');
    }
  }, [navigationTarget]);

  useEffect(() => {
    if (paymentModalInvoice) {
      const today = new Date();
      const d = String(today.getDate()).padStart(2, '0');
      const m = String(today.getMonth() + 1).padStart(2, '0');
      const y = today.getFullYear();
      setDepositDate(`${d}-${m}-${y}`);
      // Prefill with what is still unpaid (full gross when nothing was paid yet).
      setDepositAmount(formatPolishAmount(getInvoiceRemaining(paymentModalInvoice)));
    }
  }, [paymentModalInvoice]);

  const months = [
    { num: 1, name: 'January', namePl: 'Styczeń' },
    { num: 2, name: 'February', namePl: 'Luty' },
    { num: 3, name: 'March', namePl: 'Marzec' },
    { num: 4, name: 'April', namePl: 'Kwiecień' },
    { num: 5, name: 'May', namePl: 'Maj' },
    { num: 6, name: 'June', namePl: 'Czerwiec' },
    { num: 7, name: 'July', namePl: 'Lipiec' },
    { num: 8, name: 'August', namePl: 'Sierpień' },
    { num: 9, name: 'September', namePl: 'Wrzesień' },
    { num: 10, name: 'October', namePl: 'Październik' },
    { num: 11, name: 'November', namePl: 'Listopad' },
    { num: 12, name: 'December', namePl: 'Grudzień' }
  ];

  // Formatting helpers

  const formatPolishAmount = (val) => {
    return new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(val || 0);
  };

  const formatDate = (dStr) => {
    if (!dStr) return '';
    const p = dStr.split('-');
    if (p.length === 3) {
      if (p[0].length === 4) {
        return `${p[2]}-${p[1]}-${p[0]}`;
      }
      return dStr;
    }
    return dStr;
  };

  const normalizeDateToYmd = (dStr) => {
    if (!dStr) return '';
    const p = dStr.split('-');
    if (p.length === 3) {
      if (p[0].length === 4) return dStr;
      return `${p[2]}-${p[1]}-${p[0]}`;
    }
    return dStr;
  };

  const getFormattedTimestamp = () => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  };

  const formatBuyerTaxId = (buyer) => {
    if (!buyer) return '';
    const raw = typeof buyer === 'object' ? (buyer.nip || buyer.taxId || buyer.vatId || '') : '';
    if (!raw) return '';
    const clean = String(raw).trim().replace(/[\s-]/g, '');
    const country = String(buyer.country || buyer.countryCode || '').trim().toUpperCase();

    // If already has 2-letter country prefix (e.g. GB145030061, DE123456789)
    if (/^[A-Z]{2}/i.test(clean)) {
      return clean.toUpperCase();
    }

    if (country === 'GB' || country === 'UK' || country === 'UNITED KINGDOM' || country === 'WIELKA BRYTANIA') {
      return `GB${clean}`;
    }
    if (country && country !== 'PL' && country !== 'POLSKA' && country !== 'POLAND' && country.length === 2) {
      return `${country}${clean}`;
    }
    return clean;
  };

  const getKsefTooltipNumber = (inv) => {
    if (inv.ksefNumber) return inv.ksefNumber;
    const nipClean = (settings?.nip || inv.seller?.nip || '').replace(/[^0-9]/g, '');
    if (!nipClean) return '';
    const dateCompact = (inv.issueDate || '').replace(/-/g, '');
    const numHash = (inv.invoiceNumber || '1').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase().padEnd(4, '0');
    return `${nipClean}-${dateCompact}-${numHash}CB000006-6B`;
  };

  // Open Portal Action Menu safely without window clipping
  const handleOpenActionDropdown = (e, inv) => {
    e.stopPropagation();
    if (dropdownOpenInvoice?.invoiceNumber === inv.invoiceNumber) {
      setDropdownOpenInvoice(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuHeight = 180;
    const menuWidth = 190;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < menuHeight && rect.top > menuHeight;
    
    setDropdownPosition({
      top: openUpward ? Math.max(10, rect.top - menuHeight) : rect.bottom + 4,
      left: Math.min(window.innerWidth - menuWidth - 12, Math.max(10, rect.right - menuWidth)),
      openUpward
    });
    setDropdownOpenInvoice(inv);
  };

  const handlePrevMonth = () => withViewTransition(() => {
    if (activeMonth === 1) {
      setActiveMonth(12);
      setActiveYear(prev => prev - 1);
    } else {
      setActiveMonth(prev => prev - 1);
    }
  });

  const handleNextMonth = () => withViewTransition(() => {
    if (activeMonth === 12) {
      setActiveMonth(1);
      setActiveYear(prev => prev + 1);
    } else {
      setActiveMonth(prev => prev + 1);
    }
  });

  const activeMonthStr = `${activeYear}-${activeMonth.toString().padStart(2, '0')}`;

  // Filter invoices
  const filteredInvoices = invoices.filter(inv => {
    const invDate = normalizeDateToYmd(inv.issueDate || '');
    const matchesMonth = invDate.startsWith(activeMonthStr);
    
    if (!matchesMonth) return false;

    const searchClean = searchTerm.trim().toLowerCase();
    const searchDigits = searchTerm.replace(/[^0-9]/g, '');
    const buyerNipDigits = String(inv.buyer?.nip || '').replace(/[^0-9]/g, '');
    const sellerNipDigits = String(inv.seller?.nip || '').replace(/[^0-9]/g, '');

    const matchesSearch = !searchClean ||
      (inv.invoiceNumber || '').toLowerCase().includes(searchClean) ||
      (inv.buyer?.name || '').toLowerCase().includes(searchClean) ||
      (inv.seller?.name || '').toLowerCase().includes(searchClean) ||
      String(inv.buyer?.nip || '').toLowerCase().includes(searchClean) ||
      String(inv.seller?.nip || '').toLowerCase().includes(searchClean) ||
      (searchDigits.length >= 3 && (buyerNipDigits.includes(searchDigits) || sellerNipDigits.includes(searchDigits))) ||
      inv.items?.some(item => (item.name || '').toLowerCase().includes(searchClean));

    if (!matchesSearch) return false;

    if (statusFilter === 'paid') return inv.isPaid;
    if (statusFilter === 'unpaid') return !inv.isPaid;

    return true;
  });

  // Sort invoices
  const sortedInvoices = [...filteredInvoices].sort((a, b) => {
    let comparison = 0;
    switch (sortColumn) {
      case 'invoiceNumber':
        comparison = compareLocaleStrings(a.invoiceNumber, b.invoiceNumber);
        break;
      case 'description': {
        const descA = a.items?.map(i => i.name).filter(Boolean).join(', ') || a.description || '';
        const descB = b.items?.map(i => i.name).filter(Boolean).join(', ') || b.description || '';
        comparison = compareLocaleStrings(descA, descB);
        break;
      }
      case 'ksefStatus': {
        const ka = (a.ksefStatus === 'sent' || a.isSendKsef) ? 1 : 0;
        const kb = (b.ksefStatus === 'sent' || b.isSendKsef) ? 1 : 0;
        comparison = ka - kb;
        break;
      }
      case 'buyer':
        comparison = compareLocaleStrings(a.buyer?.name, b.buyer?.name);
        break;
      case 'net':
        comparison = (a.summaryPln?.net || a.summary?.net || 0) - (b.summaryPln?.net || b.summary?.net || 0);
        break;
      case 'vat':
        comparison = (a.summaryPln?.vat || a.summary?.vat || 0) - (b.summaryPln?.vat || b.summary?.vat || 0);
        break;
      case 'gross':
        comparison = (a.summaryPln?.gross || a.summary?.gross || 0) - (b.summaryPln?.gross || b.summary?.gross || 0);
        break;
      case 'issueDate':
        comparison = normalizeDateToYmd(a.issueDate || '').localeCompare(normalizeDateToYmd(b.issueDate || ''));
        break;
      case 'deliveryDate':
        comparison = normalizeDateToYmd(a.saleDate || a.issueDate || '').localeCompare(normalizeDateToYmd(b.saleDate || b.issueDate || ''));
        break;
      case 'dueDate':
        comparison = normalizeDateToYmd(a.dueDate || a.issueDate || '').localeCompare(normalizeDateToYmd(b.dueDate || b.issueDate || ''));
        break;
      case 'remainingToPay':
        const remA = getRemainingToPay(a);
        const remB = getRemainingToPay(b);
        comparison = remA - remB;
        break;
      case 'payment':
        comparison = (a.isPaid ? 1 : 0) - (b.isPaid ? 1 : 0);
        break;
      default:
        comparison = 0;
    }
    if (comparison !== 0) return sortDirection === 'asc' ? comparison : -comparison;
    return compareLocaleStrings(a.invoiceNumber, b.invoiceNumber);
  });

  const handleSort = (columnKey) => {
    let nextDir = 'asc';
    if (sortColumn === columnKey) {
      nextDir = sortDirection === 'asc' ? 'desc' : 'asc';
    }
    setSortColumn(columnKey);
    setSortDirection(nextDir);
    persistUiPrefs({ sortColumn: columnKey, sortDirection: nextDir });
  };

  const selectedKeys = Object.keys(selectedInvoices).filter(k => selectedInvoices[k]);
  const selectedCount = selectedKeys.length;
  const selectedInvoicesList = invoices.filter(inv => selectedInvoices[inv.invoiceNumber]);

  const selectedNetPln = selectedInvoicesList.reduce((sum, inv) => sum + (inv.summaryPln?.net || inv.summary?.net || 0), 0);
  const selectedVatPln = selectedInvoicesList.reduce((sum, inv) => sum + (inv.summaryPln?.vat || inv.summary?.vat || 0), 0);
  const selectedGrossPln = selectedInvoicesList.reduce((sum, inv) => sum + (inv.summaryPln?.gross || inv.summary?.gross || 0), 0);

  const totalNetPln = filteredInvoices.reduce((sum, inv) => sum + (inv.summaryPln?.net || inv.summary?.net || 0), 0);
  const totalVatPln = filteredInvoices.reduce((sum, inv) => sum + (inv.summaryPln?.vat || inv.summary?.vat || 0), 0);
  const totalGrossPln = filteredInvoices.reduce((sum, inv) => sum + (inv.summaryPln?.gross || inv.summary?.gross || 0), 0);

  const recurringTemplates = (invoices || []).filter(inv => inv.isRecurring && inv.recurringConfig);

  const scheduledInvoicesForMonth = recurringTemplates.filter(tmpl => {
    const alreadyIssued = invoices.some(inv => {
      const invDate = normalizeDateToYmd(inv.issueDate || "");
      return invDate.startsWith(activeMonthStr) && (
        inv.recurringTemplateId === tmpl.invoiceNumber || 
        (!inv.isRecurring && inv.buyer?.name && inv.buyer.name.trim().toLowerCase() === (tmpl.buyer?.name || "").trim().toLowerCase())
      );
    });
    return !alreadyIssued;
  }).map(tmpl => {
    const day = String(tmpl.recurringConfig?.dayOfMonth || 1).padStart(2, "0");
    const scheduledDate = `${activeMonthStr}-${day}`;
    return {
      ...tmpl,
      isScheduledPlaceholder: true,
      scheduledDate,
      scheduledDay: tmpl.recurringConfig?.dayOfMonth || 1
    };
  });

  const handleDownloadKsefXml = async (inv) => {
    try {
      // Invoices already sent: download the exact archived file (matches the KSeF hash); drafts: generate.
      let sentBlob = null;
      if (inv.ksefNumber || inv.ksefStatus === 'pending_confirmation') {
        const r = await fetch(`${API_BASE_URL}/api/ksef/sent-xml/${encodeURIComponent(inv.invoiceNumber)}`, { credentials: 'include' }).catch(() => null);
        if (r?.ok) sentBlob = await r.blob();
      }
      // An invoice that is in KSeF is only ever handed out as the original file, never rebuilt from current data
      if (inv.ksefNumber && !sentBlob) {
        toast.error(settings?.language === 'pl'
          ? 'Brak zapisanego oryginału XML tej faktury. Uruchom synchronizację KSeF i spróbuj ponownie.'
          : 'The original XML of this invoice is not stored. Run a KSeF sync and try again.');
        return;
      }
      const blob = sentBlob || new Blob([generateKsefXml(inv, settings)], { type: 'text/xml' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const filename = `${inv.invoiceNumber.replace(/\//g, '_')}_ksef.xml`;
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      const history = inv.history || [];
      const updatedInv = {
        ...inv,
        history: [
          ...history,
          { action: 'KSeF XML Generated & Downloaded', date: new Date().toLocaleString() }
        ]
      };
      onUpdateInvoice?.(updatedInv);
      toast.success('KSeF XML Generated & Downloaded!');
    } catch (err) {
      toast.error('Error generating KSeF XML: ' + err.message);
    }
  };

  const handleDownloadPdf = (inv) => {
    try {
      downloadInvoicePdf(inv, settings, lang);
    } catch (err) {
      toast.error('Error downloading PDF: ' + err.message);
    }
  };

  const handleDuplicateInvoice = (inv) => {
    if (onIssueForBuyer) {
      onIssueForBuyer(inv.buyer);
    } else if (onNewInvoice) {
      onNewInvoice();
    }
  };

  const sendEmailRequest = async (inv, emailTo, rawSubject, rawBody, taskKey, successActionName, attachPdf = true) => {
    const mailLang = recipientLang ? recipientLang(inv) : null;
    const { subject, body } = toSingleLanguageEmail(rawSubject, rawBody, mailLang);
    if (!settings?.smtpHost || !settings?.smtpUser || !settings?.smtpPass) {
      toast.error('Please configure your SMTP Outgoing Mail settings in the Settings tab first!');
      return false;
    }

    setSendingEmailMap(prev => ({ ...prev, [taskKey]: true }));

    try {
      let attachment = undefined;
      if (attachPdf) {
        const pdfBase64 = generateInvoicePdf(inv, settings, mailLang || lang);
        const websiteSuffix = settings?.website ? `_${settings.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : '';
        const filename = inv.filename || `${inv.invoiceNumber.replace(/\//g, '_')}${websiteSuffix}.pdf`;
        attachment = {
          filename: filename,
          content: pdfBase64,
          contentType: 'application/pdf'
        };
      }

      const response = await fetch(`${API_BASE_URL}/api/send-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          smtp: {
            host: settings.smtpHost,
            port: settings.smtpPort,
            secure: settings.smtpSecure,
            user: settings.smtpUser,
            pass: settings.smtpPass,
            from: settings.smtpFrom,
            bcc: settings.smtpBcc
          },
          to: emailTo,
          cc: '',
          bcc: settings.smtpBcc || settings.companyEmail || '',
          subject: subject,
          body: body,
          attachment: attachment
        })
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'Failed to send email.');
      }

      toast.success(`${successActionName} sent successfully to ${emailTo}!`);

      const history = inv.history || [];
      const updatedInv = {
        ...inv,
        history: [
          ...history,
          { action: `${successActionName} sent to ${emailTo}`, date: new Date().toLocaleString() }
        ]
      };
      
      const timestamp = getFormattedTimestamp();
      if (taskKey.endsWith('invoice')) {
        updatedInv.emailSentDate = timestamp;
      } else if (taskKey.endsWith('reminder')) {
        updatedInv.reminderSentDate = timestamp;
      } else if (taskKey.endsWith('call')) {
        updatedInv.callSentDate = timestamp;
      } else if (taskKey.endsWith('thankyou')) {
        updatedInv.thankYouSentDate = timestamp;
      }

      onUpdateInvoice?.(updatedInv);
      return true;
    } catch (err) {
      console.error(err);
      toast.error(`Error sending email: ${err.message}`);
      return false;
    } finally {
      setSendingEmailMap(prev => ({ ...prev, [taskKey]: false }));
    }
  };

  const triggerSendInvoice = async (inv) => {
    let emailTo = inv.buyer?.email;
    if (!emailTo) {
      emailTo = prompt("Buyer email is missing. Please enter the email address to send the invoice to:");
      if (!emailTo) return;
    }

    const { subject, body } = buildInvoiceEmail('invoice', inv, settings);
    await sendEmailRequest(inv, emailTo, subject, body, `${inv.invoiceNumber}-invoice`, "Invoice document");
  };

  const triggerSendReminder = async (inv) => {
    let emailTo = inv.buyer?.email;
    if (!emailTo) {
      emailTo = prompt("Buyer email is missing. Please enter the email address to send the reminder to:");
      if (!emailTo) return;
    }

    const { subject, body } = buildInvoiceEmail('reminder', inv, settings);
    await sendEmailRequest(inv, emailTo, subject, body, `${inv.invoiceNumber}-reminder`, "Payment reminder");
  };

  const triggerSendCallForPayment = async (inv) => {
    let emailTo = inv.buyer?.email;
    if (!emailTo) {
      emailTo = prompt("Buyer email is missing. Please enter the email address to send the call for payment to:");
      if (!emailTo) return;
    }

    const { subject, body } = buildInvoiceEmail('call', inv, settings);
    await sendEmailRequest(inv, emailTo, subject, body, `${inv.invoiceNumber}-call`, "Final call for payment");
  };

  const triggerSendThankYou = async (inv, paymentAmount) => {
    let emailTo = inv.buyer?.email;
    if (!emailTo) {
      emailTo = prompt("Buyer email is missing. Please enter the email address to send the thank-you email to:");
      if (!emailTo) return false;
    }

    const { subject, body } = buildInvoiceEmail('thankyou', inv, settings, { amount: paymentAmount });
    return await sendEmailRequest(inv, emailTo, subject, body, `${inv.invoiceNumber}-thankyou`, "Thank-you email", false);
  };

  const handleToggleRecurring = async (inv) => {
    const newActive = inv.recurringConfig?.active === false ? true : false;
    try {
      const res = await fetch(`${API_BASE_URL}/api/toggle-recurring-invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Username': localStorage.getItem('username') || ''
        },
        body: JSON.stringify({ invoiceNumber: inv.invoiceNumber, active: newActive })
      });
      if (res.ok) {
        inv.recurringConfig = inv.recurringConfig || {};
        inv.recurringConfig.active = newActive;
        setDropdownOpenInvoice(null);
        if (onUpdateInvoice) onUpdateInvoice(inv);
      }
    } catch (e) {
      console.error('Error toggling recurring status:', e);
    }
  };

  const handleIssueScheduledNow = (tmpl, skipConfirm = false) => {
    const buyerName = tmpl.buyer?.name || "Client";
    if (!skipConfirm) {
      setConfirmModal({
        title: lang === 'pl' ? 'Wystawić fakturę cykliczną?' : 'Issue scheduled invoice?',
        message: lang === 'pl'
          ? `Czy chcesz natychmiast wystawić fakturę dla ${buyerName} na miesiąc ${activeMonthStr}?`
          : `Issue scheduled cyclic invoice now for ${buyerName} for ${activeMonthStr}?`,
        confirmLabel: lang === 'pl' ? 'Wystaw teraz' : 'Issue Now',
        danger: false,
        onConfirm: () => handleIssueScheduledNow(tmpl, true)
      });
      return;
    }

    const [yStr, mStr] = activeMonthStr.split("-");
    const day = String(tmpl.scheduledDay || 1).padStart(2, "0");
    const issueDateStr = `${activeMonthStr}-${day}`;

    const seqNum = invoices.filter(x => (x.issueDate || "").startsWith(activeMonthStr)).length + 1;
    const newInvoiceNumber = `${seqNum}/${mStr}/${yStr}`;

    const shouldAutoKsef = tmpl.recurringConfig?.autoKsef !== false;

    const newInvoice = {
      ...tmpl,
      invoiceNumber: newInvoiceNumber,
      issueDate: issueDateStr,
      saleDate: issueDateStr,
      dueDate: new Date(new Date(issueDateStr).getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
      isPaid: false,
      isRecurring: false,
      recurringConfig: null,
      recurringTemplateId: tmpl.invoiceNumber,
      ksefStatus: shouldAutoKsef ? 'pending' : 'draft',
      isSendKsef: shouldAutoKsef,
      ksefNumber: null,
      ksef_ref: undefined,
      invoiceHash: undefined,
      ksefQrUrl: undefined,
      createdAt: new Date().toISOString(),
      history: [
        {
          action: `Manually generated from Cyclic Schedule template ${tmpl.invoiceNumber} for ${activeMonthStr}${shouldAutoKsef ? ' [Queued for KSeF transmission]' : ''}`,
          date: new Date().toLocaleString()
        }
      ]
    };

    if (onAddInvoice) {
      onAddInvoice(newInvoice);
    } else if (onUpdateInvoice) {
      onUpdateInvoice(newInvoice);
      if (shouldAutoKsef && onSendToKsef) {
        setTimeout(() => {
          onSendToKsef(newInvoiceNumber);
        }, 300);
      }
    }
  };

  const handleRegisterPayment = async (sendEmail) => {
    if (!depositDate || !depositAmount) {
      toast.error('Please fill in both Date of deposit and Deposit amount.');
      return;
    }

    const amtCheck = parseStrictNumber(depositAmount, { allowNegative: false });
    if (!amtCheck.valid || amtCheck.value <= 0) {
      toast.error(lang === 'pl' ? 'Wpisz poprawną kwotę wpłaty (tylko cyfry).' : 'Please enter a valid deposit amount (numbers only).');
      return;
    }
    const parsedAmount = amtCheck.value;

    const inv = paymentModalInvoice;
    const history = inv.history || [];
    const newHistory = [
      ...history,
      { 
        action: `Payment registered: ${formatPolishAmount(parsedAmount)} ${inv.currency || 'PLN'} (Date of deposit: ${formatDate(depositDate)})`, 
        date: new Date().toLocaleString() 
      }
    ];

    const timestamp = getFormattedTimestamp();
    // Partial payments add up; the invoice counts as paid once deposits cover the gross amount.
    const priorPayments = Array.isArray(inv.payments) && inv.payments.length
      ? inv.payments
      : (Number(inv.paidAmount) > 0 ? [{ date: inv.paymentDate || '', amount: Number(inv.paidAmount), timestamp: inv.paymentTimestamp || '' }] : []);
    const payments = [...priorPayments, { date: normalizeDateToYmd(depositDate), amount: parsedAmount, timestamp }];
    const paidTotal = Math.round(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0) * 100) / 100;
    const gross = Number(inv.summary?.gross ?? inv.summaryPln?.gross ?? 0) || 0;
    const updatedInv = {
      ...inv,
      payments,
      isPaid: paidTotal >= gross - 0.005,
      paymentDate: normalizeDateToYmd(depositDate),
      paymentTimestamp: timestamp,
      paidAmount: paidTotal,
      history: newHistory
    };

    if (sendEmail) {
      const emailSuccess = await triggerSendThankYou(updatedInv, parsedAmount);
      if (!emailSuccess) {
        onUpdateInvoice?.(updatedInv);
      }
    } else {
      onUpdateInvoice?.(updatedInv);
    }

    setPaymentModalInvoice(null);
  };

  const handleBulkSelectAll = (e) => {
    if (e.target.checked) {
      const selected = {};
      filteredInvoices.forEach(inv => {
        selected[inv.invoiceNumber] = true;
      });
      setSelectedInvoices(selected);
    } else {
      setSelectedInvoices({});
    }
  };

  const handleBulkSelectRow = (invoiceNumber, checked) => {
    setSelectedInvoices(prev => ({
      ...prev,
      [invoiceNumber]: checked
    }));
  };

  const handleBulkDownloadPdf = () => {
    selectedKeys.forEach(invoiceNumber => {
      const inv = invoices.find(i => i.invoiceNumber === invoiceNumber);
      if (inv) handleDownloadPdf(inv);
    });
    setBulkDownloadDropdownOpen(false);
  };

  const handleBulkDownloadXml = () => {
    selectedKeys.forEach(invoiceNumber => {
      const inv = invoices.find(i => i.invoiceNumber === invoiceNumber);
      if (inv) handleDownloadKsefXml(inv);
    });
    setBulkDownloadDropdownOpen(false);
  };

  const handleBulkMarkPaid = (isPaid) => {
    const timestamp = getFormattedTimestamp();
    const today = new Date();
    const d = String(today.getDate()).padStart(2, '0');
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const y = today.getFullYear();

    let updatedCount = 0;
    let skippedCount = 0;

    selectedKeys.forEach(invoiceNumber => {
      const inv = invoices.find(i => i.invoiceNumber === invoiceNumber);
      if (!inv) return;

      const isAlreadyPaid = Boolean(
        inv.isPaid || 
        inv.paymentStatus === 'paid' || 
        inv.status === 'paid' ||
        (inv.paidAmount && Number(inv.paidAmount) >= (inv.summary?.gross || inv.summaryPln?.gross || 0)) ||
        (inv.paymentDate && String(inv.paymentDate).trim() !== '')
      );

      if (isPaid) {
        // Skip already paid invoices to avoid overriding existing payment date, amount, and timestamp
        if (isAlreadyPaid) {
          skippedCount++;
          return;
        }

        const updated = {
          ...inv,
          isPaid: true,
          paymentDate: `${y}-${m}-${d}`,
          paymentTimestamp: timestamp,
          // Paid amount is kept in the invoice currency (same unit as the payment dialog).
          paidAmount: inv.summary?.gross || inv.summaryPln?.gross || 0,
          paymentSource: 'manual',
          history: [
            ...(inv.history || []),
            { action: `Marked as paid: ${timestamp}`, date: new Date().toLocaleString() }
          ]
        };
        onUpdateInvoice?.(updated);
        updatedCount++;
      } else {
        // Mark as unpaid
        if (isAlreadyPaid) {
          onUpdateInvoice?.({
            ...inv,
            isPaid: false,
            paymentDate: null,
            paymentTimestamp: null,
            paidAmount: 0,
            payments: [],
            history: [
              ...(inv.history || []),
              { action: `Marked as unpaid: ${timestamp}`, date: new Date().toLocaleString() }
            ]
          });
          updatedCount++;
        } else {
          skippedCount++;
        }
      }
    });

    if (isPaid) {
      if (updatedCount > 0 && skippedCount > 0) {
        toast.success(lang === 'pl' ? `Oznaczono jako opłacone: ${updatedCount}. Pominięto już opłacone: ${skippedCount}.` : `Marked ${updatedCount} as paid. Skipped ${skippedCount} already paid.`);
      } else if (updatedCount > 0) {
        toast.success(lang === 'pl' ? `Oznaczono jako opłacone: ${updatedCount}.` : `Marked ${updatedCount} as paid.`);
      } else if (skippedCount > 0) {
        toast.info(lang === 'pl' ? `Wszystkie wybrane faktury (${skippedCount}) były już opłacone — zachowano istniejące dane płatności.` : `All selected invoices (${skippedCount}) were already paid — preserved existing payment data.`);
      }
    } else {
      if (updatedCount > 0) {
        toast.success(lang === 'pl' ? `Oznaczono jako nieopłacone: ${updatedCount}.` : `Marked ${updatedCount} as unpaid.`);
      }
    }

    setBulkChangesDropdownOpen(false);
    setSelectedInvoices({});
  };

  const isInvoiceInKsef = (inv) => Boolean(inv && (inv.ksefStatus === 'sent' || inv.isSendKsef || inv.ksefId || inv.ksefNumber));
  const anySelectedInKsef = selectedKeys.some(k => isInvoiceInKsef(invoices.find(i => i.invoiceNumber === k)));

  const handleBulkSendToKsef = () => {
    if (anySelectedInKsef) {
      toast.warning(lang === 'pl'
        ? 'Co najmniej jedna wybrana faktura została już wysłana do KSeF.'
        : 'Cannot send: one or more selected invoices are already in KSeF.');
      return;
    }
    selectedKeys.forEach(invoiceNumber => {
      const inv = invoices.find(i => i.invoiceNumber === invoiceNumber);
      if (inv && !isInvoiceInKsef(inv)) {
        onSendToKsef?.(invoiceNumber);
      }
    });
    setSelectedInvoices({});
  };

  const handleBulkIssueSimilar = () => {
    if (selectedCount > 0) {
      const firstInv = invoices.find(i => i.invoiceNumber === selectedKeys[0]);
      if (firstInv) {
        onIssueForBuyer?.(firstInv.buyer);
      }
    }
  };

  const activeFiltersCount = (searchTerm ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', position: 'relative' }}>
      
      {/* High-density refined accounting styles */}
      <style dangerouslySetInnerHTML={{__html: `
        .compact-invoice-table {
          width: 100%;
          border-collapse: collapse;
          font-size: var(--app-font-size, 12px) !important;
          line-height: 1.35;
          font-family: var(--font-system);
          letter-spacing: -0.01em;
        }
        .compact-invoice-table th {
          background-color: transparent;
          color: hsl(var(--text-secondary));
          font-size: 0.9em !important;
          font-weight: 600;
          padding: 0.55rem 0.5rem;
          border-top: 1px solid hsla(var(--border-color) / 0.5);
          border-bottom: 1px solid hsl(var(--border-color));
          white-space: nowrap;
          text-align: left;
          user-select: none;
          text-transform: none !important;
          letter-spacing: normal !important;
        }
        .compact-invoice-table th.sortable-th {
          cursor: pointer;
          transition: background-color 0.15s;
        }
        .compact-invoice-table th.sortable-th:hover {
          background-color: hsla(var(--text-primary) / 0.08);
          color: hsl(var(--text-primary));
        }
        .compact-invoice-table th.active-sort-th {
          background-color: hsla(var(--text-primary) / 0.1);
          color: hsl(var(--text-primary));
        }
        .compact-invoice-table td {
          padding: 0.42rem 0.45rem;
          border-bottom: 1px solid hsla(var(--border-color) / 0.5);
          vertical-align: middle;
          white-space: nowrap;
          font-size: 1em !important;
        }
        .compact-invoice-table tbody tr:hover {
          background-color: hsla(var(--text-primary) / 0.035);
        }
        .type-badge-f {
          background-color: hsla(var(--accent-primary) / 0.15);
          color: hsl(var(--accent-primary));
          width: 1.6em;
          height: 1.6em;
          border-radius: 50%;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-weight: 800;
          font-size: 0.88em;
        }
        .buyer-pill-tag {
          background-color: hsla(var(--text-primary) / 0.07);
          color: hsl(var(--text-primary));
          padding: 0.15rem 0.45rem;
          border-radius: 4px;
          font-size: 0.9em;
          font-weight: 600;
          display: inline-block;
          max-width: 150px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          border: 1px solid hsla(var(--border-color) / 0.6);
          cursor: default;
        }
        /* Refined Native Controls */
        .pro-control-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.45rem;
          height: 36px;
          padding: 0 0.85rem;
          border-radius: var(--radius-sm);
          font-size: 0.82rem;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s var(--ease-spring);
          border: 1px solid hsl(var(--border-color) / 0.8);
          background-color: hsla(var(--bg-panel) / 0.6);
          color: hsl(var(--text-primary));
          backdrop-filter: blur(10px);
        }
        .pro-control-btn:hover {
          background-color: hsla(var(--text-primary) / 0.08);
          border-color: hsla(var(--accent-primary) / 0.5);
          color: hsl(var(--accent-primary));
          transform: translateY(-1px);
        }
        .pro-control-btn.active-primary {
          background-color: hsla(var(--accent-primary) / 0.15);
          color: hsl(var(--accent-primary));
          border-color: hsla(var(--accent-primary) / 0.4);
        }
        .pro-filter-badge {
          background-color: hsl(var(--accent-warning));
          color: #000;
          font-size: 10px;
          font-weight: 800;
          border-radius: 999px;
          padding: 1px 6px;
          line-height: 1.2;
        }
        .pro-icon-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 36px;
          height: 36px;
          border-radius: var(--radius-sm);
          background-color: hsla(var(--bg-panel) / 0.6);
          color: hsl(var(--text-secondary));
          border: 1px solid hsl(var(--border-color) / 0.8);
          cursor: pointer;
          transition: all 0.2s var(--ease-spring);
          backdrop-filter: blur(10px);
        }
        .pro-icon-btn:hover {
          background-color: hsla(var(--text-primary) / 0.08);
          color: hsl(var(--text-primary));
          border-color: hsla(var(--accent-primary) / 0.5);
        }
        .payment-solid-blue-btn {
          background-color: hsl(var(--accent-primary));
          color: #ffffff;
          border: none;
          padding: 0.22rem 0.55rem;
          border-radius: 4px;
          font-weight: 700;
          font-size: 11px;
          cursor: pointer;
          transition: filter 0.15s;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .payment-solid-blue-btn:hover {
          filter: brightness(1.15);
        }
        .payment-solid-blue-btn.paid {
          background-color: hsl(var(--accent-success));
        }
        .issue-plus-sq-btn {
          width: 22px;
          height: 22px;
          border-radius: 4px;
          background-color: hsla(var(--accent-primary) / 0.15);
          color: hsl(var(--accent-primary));
          border: 1px solid hsla(var(--accent-primary) / 0.3);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          padding: 0;
          transition: all 0.15s;
        }
        .issue-plus-sq-btn:hover {
          background-color: hsla(var(--accent-primary) / 0.28);
          transform: scale(1.05);
        }
        .compact-invoice-table tbody tr:hover {
          position: relative;
          z-index: 40;
        }
        .action-icon-subtle {
          background: none;
          border: 1px solid transparent;
          padding: 0.25rem;
          color: hsl(var(--text-secondary));
          cursor: pointer;
          border-radius: 4px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: all 0.15s;
          opacity: 1 !important;
        }
        .action-icon-subtle:hover:not(:disabled) {
          background-color: hsla(var(--text-primary) / 0.08);
          color: hsl(var(--text-primary));
          border-color: hsla(var(--border-color) / 0.8);
        }
        .action-icon-subtle:hover {
          z-index: 99999;
        }
        .action-icon-subtle.green-active {
          color: hsl(var(--accent-success));
        }
        .action-icon-subtle.blue-active {
          color: hsl(var(--accent-primary));
        }
        .action-icon-subtle:disabled {
          cursor: not-allowed;
          opacity: 1 !important;
        }
        .action-icon-subtle.ruled-out {
          color: hsl(var(--text-muted));
          cursor: not-allowed;
          background: linear-gradient(
            135deg,
            transparent 45%,
            hsla(var(--text-muted) / 0.85) 47%,
            hsla(var(--text-muted) / 0.85) 53%,
            transparent 55%
          );
          border-color: hsla(var(--border-color) / 0.45);
          background-color: hsla(var(--text-primary) / 0.03);
        }
        .action-icon-subtle.ruled-out svg {
          opacity: 0.65;
        }
        .action-icon-subtle.green-active:disabled {
          cursor: not-allowed;
        }
        .bulk-banner-bar {
          background-color: hsl(var(--accent-primary));
          color: #ffffff;
          padding: 0.45rem 1rem;
          border-radius: var(--radius-sm);
          display: flex;
          align-items: center;
          gap: 1rem;
          font-size: 12px;
          font-weight: 600;
          flex-wrap: wrap;
          box-shadow: 0 8px 20px -4px hsla(var(--accent-primary) / 0.4);
        }
        .bulk-badge-white {
          background-color: #ffffff;
          color: #0f172a;
          padding: 0.2rem 0.5rem;
          border-radius: 4px;
          font-weight: 700;
          font-size: 11.5px;
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
        }
        .bulk-link-btn {
          color: #ffffff;
          background: none;
          border: none;
          cursor: pointer;
          font-weight: 600;
          padding: 0.25rem 0.5rem;
          border-radius: 4px;
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          font-size: 12px;
          transition: background-color 0.15s;
        }
        .bulk-link-btn:hover {
          background-color: rgba(255, 255, 255, 0.2);
        }
        .dropdown-item-compact {
          background: none;
          border: none;
          padding: 0.5rem 0.85rem;
          text-align: left;
          font-size: 11.5px;
          color: hsl(var(--text-primary));
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 0.45rem;
          width: 100%;
          transition: background-color 0.12s;
        }
        .dropdown-item-compact:hover {
          background-color: hsla(var(--text-primary) / 0.08);
          color: hsl(var(--accent-primary));
        }
        .tooltip-wrap {
          position: relative;
          display: inline-flex;
          align-items: center;
        }
        .tooltip-wrap .tooltip-bubble {
          visibility: hidden;
          opacity: 0;
          position: absolute;
          bottom: 125%;
          left: 50%;
          transform: translateX(-50%);
          background-color: #0f172a;
          color: #ffffff;
          text-align: left;
          padding: 6px 10px;
          border-radius: 6px;
          font-size: 11px;
          line-height: 1.3;
          white-space: nowrap;
          z-index: 9999;
          box-shadow: 0 8px 24px rgba(0,0,0,0.5);
          pointer-events: none;
          transition: opacity 0.15s ease-in-out;
          border: 1px solid rgba(255,255,255,0.15);
        }
        .tooltip-wrap:hover .tooltip-bubble {
          visibility: visible;
          opacity: 1;
        }
        .tooltip-bubble::after {
          content: "";
          position: absolute;
          top: 100%;
          left: 50%;
          margin-left: -5px;
          border-width: 5px;
          border-style: solid;
          border-color: #0f172a transparent transparent transparent;
        }
      `}} />

      {/* Header & Month Navigation */}
      <div className="tab-page-header">
        <div className="tab-header-left">
          <h2 className="tab-header-title">{t('invoiceListTitle', lang)}</h2>
          <p className="tab-header-subtitle">
            {t('invoiceListSub', lang)}
          </p>
        </div>

        <div className="tab-header-actions">
          {themeToggle}
        </div>
      </div>

      {/* Main Glass Panel Card */}
      <div className="glass-panel" style={{ padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        
        {/* Top Control Strip */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          
          {/* Left: Summary Icon Button */}
          <div>
            <button
              type="button"
              className={`pro-icon-btn ${showSummaryModal ? 'active-primary' : ''}`}
              onClick={() => setShowSummaryModal(!showSummaryModal)}
              aria-label={lang === 'pl' ? 'Podsumowanie finansowe' : 'Financial Summary'}
              data-tooltip={lang === 'pl' ? 'Podsumowanie finansowe' : 'Financial Summary'}
            >
              <TrendingUp size={16} />
            </button>
          </div>

          {/* Right: Month Selector, + Issue Invoice, and Bundled ⋮ Menu */}
          <div className="month-toolbar">
            <div className="period-selector-pill">
              <button onClick={handlePrevMonth} aria-label="Previous month">
                <ChevronLeft size={16} />
              </button>
              <span className="dv-period-label">
                {lang === 'pl' ? months[activeMonth - 1].namePl : months[activeMonth - 1].name} {activeYear}
              </span>
              <button onClick={handleNextMonth} aria-label="Next month">
                <ChevronRight size={16} />
              </button>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={onNewInvoice}
              aria-label={lang === 'pl' ? 'Wystaw fakturę' : 'Issue Invoice'}
              data-tooltip={lang === 'pl' ? 'Wystaw fakturę' : 'Issue Invoice'}
              style={{ width: '36px', height: '36px', minHeight: '36px', padding: 0, borderRadius: 'var(--radius-sm)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <Plus size={18} />
            </button>

            <div className={`toolbar-more-wrap ${showSettingsModal ? 'is-open' : ''}`}>
              <button
                type="button"
                className={`pro-icon-btn ${showFiltersPanel || activeFiltersCount > 0 || isExpandedView || showSettingsModal ? 'active-primary' : ''}`}
                aria-label={lang === 'pl' ? 'Więcej opcji' : 'More options'}
                onClick={() => setShowSettingsModal(false)}
              >
                <MoreVertical size={16} />
                {activeFiltersCount > 0 && <span className="pro-icon-badge">{activeFiltersCount}</span>}
              </button>

              <div className="toolbar-more-menu">
                <div className="toolbar-more-card">
                  <button
                    type="button"
                    className={`toolbar-more-item ${showFiltersPanel || activeFiltersCount > 0 ? 'is-active' : ''}`}
                    onClick={() => {
                      const nextVal = !showFiltersPanel;
                      setShowFiltersPanel(nextVal);
                      persistUiPrefs({ showFiltersPanel: nextVal });
                    }}
                  >
                    <Filter size={14} />
                    <span>{lang === 'pl' ? 'Filtry i szukanie' : 'Filters & search'}</span>
                    {activeFiltersCount > 0 && (
                      <span className="pro-filter-badge" style={{ marginLeft: 'auto' }}>{activeFiltersCount}</span>
                    )}
                  </button>

                  <button
                    type="button"
                    className={`toolbar-more-item ${isExpandedView ? 'is-active' : ''}`}
                    onClick={toggleTableDensity}
                  >
                    {isExpandedView ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    <span>{isExpandedView ? (lang === 'pl' ? 'Widok kompaktowy' : 'Compact view') : (lang === 'pl' ? 'Rozwiń wiersze' : 'Expand rows')}</span>
                  </button>

                  <button
                    type="button"
                    className={`toolbar-more-item ${showSettingsModal ? 'is-active' : ''}`}
                    onClick={() => setShowSettingsModal(prev => !prev)}
                  >
                    <SettingsIcon size={14} />
                    <span>{lang === 'pl' ? 'Dostosuj kolumny' : 'Customize columns'}</span>
                  </button>

                  {(searchTerm || statusFilter !== 'all') && (
                    <button
                      type="button"
                      className="toolbar-more-item"
                      onClick={() => {
                        setSearchTerm('');
                        setStatusFilter('all');
                        persistUiPrefs({ statusFilter: 'all' });
                      }}
                      style={{ color: 'hsl(var(--accent-danger))' }}
                    >
                      <X size={14} />
                      <span>{lang === 'pl' ? 'Wyczyść filtry' : 'Clear filters'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Column customizer popover */}
              {showSettingsModal && (
                <div 
                  className="animate__animated animate__fadeIn"
                  style={{
                    position: 'absolute',
                    top: '110%',
                    right: 0,
                    zIndex: 195,
                    backgroundColor: 'hsl(var(--bg-surface))',
                    border: '1px solid hsl(var(--border-color))',
                    borderRadius: 'var(--radius-sm)',
                    boxShadow: '0 12px 28px rgba(0, 0, 0, 0.25)',
                    padding: '0.75rem',
                    minWidth: '210px'
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.8rem', marginBottom: '0.5rem', borderBottom: '1px solid hsl(var(--border-color))', paddingBottom: '0.35rem' }}>
                    Configure Columns
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: '240px', overflowY: 'auto' }}>
                    {Object.keys(visibleColumns).map(col => (
                      <label key={col} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '11px', cursor: 'pointer' }}>
                        <input 
                          type="checkbox" 
                          checked={visibleColumns[col]} 
                          onChange={(e) => handleToggleColumn(col, e.target.checked)}
                        />
                        <span style={{ textTransform: 'capitalize' }}>{col.replace(/([A-Z])/g, ' $1')}</span>
                      </label>
                    ))}
                  </div>
                  <div style={{ marginTop: '0.5rem', borderTop: '1px solid hsl(var(--border-color))', paddingTop: '0.4rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <button 
                      type="button"
                      className="btn btn-primary" 
                      style={{ 
                        fontSize: '11px', 
                        padding: '0.22rem 0.65rem', 
                        backgroundColor: '#2563eb', 
                        color: '#ffffff', 
                        border: 'none', 
                        borderRadius: '4px',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }} 
                      onClick={handleResetColumns}
                      title="Reset all columns to default view"
                    >
                      Reset
                    </button>
                    <button 
                      type="button"
                      className="btn btn-secondary" 
                      style={{ fontSize: '11px', padding: '0.22rem 0.65rem' }} 
                      onClick={() => setShowSettingsModal(false)}
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* In-Flow Financial Summary Banner (Pushes table down, does NOT block/overlap invoices or checkboxes) */}
        {showSummaryModal && (
          <div 
            className="animate__animated animate__fadeIn"
            style={{
              borderBottom: '1px solid hsl(var(--border-color) / 0.45)',
              padding: '0.5rem 0 1rem',
              color: 'hsl(var(--text-primary))',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.4)', paddingBottom: '0.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <TrendingUp size={15} style={{ color: 'hsl(var(--accent-primary))' }} /> {lang === 'pl' ? 'Podsumowanie finansowe' : 'Financial Summary'}
              </h3>
              <button 
                onClick={() => setShowSummaryModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'hsl(var(--text-muted))', padding: '0.2rem', display: 'flex', alignItems: 'center' }}
                title={lang === 'pl' ? 'Zamknij podsumowanie' : 'Close summary'}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', alignItems: 'stretch' }}>
              
              {/* Left Column: Sum of checked */}
              <div style={{ 
                display: 'flex', 
                flexDirection: 'column', 
                gap: '0.35rem', 
                padding: '0.25rem 0'
              }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', display: 'flex', justifyContent: 'space-between' }}>
                  <span>{lang === 'pl' ? 'Suma zaznaczonych:' : 'Sum of checked:'}</span>
                  <strong style={{ color: 'hsl(var(--accent-primary))' }}>{selectedCount > 0 ? `${selectedCount} ${lang === 'pl' ? 'faktur' : 'invoices'}` : (lang === 'pl' ? 'Brak wyboru' : 'None selected')}</strong>
                </div>

                {selectedCount === 0 ? (
                  <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-muted))', padding: '0.75rem 0', fontStyle: 'italic', textAlign: 'center' }}>
                    {lang === 'pl' ? 'Zaznacz checkboxy przy fakturach na liście poniżej, aby przeliczyć sumę' : 'Select invoice checkboxes below to calculate total'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.25rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                      <span style={{ fontWeight: 600 }}>{formatPolishAmount(selectedNetPln)}</span>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>net</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                      <span style={{ fontWeight: 600 }}>{formatPolishAmount(selectedVatPln)}</span>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>VAT</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.92rem', fontWeight: 800, color: 'hsl(var(--accent-primary))' }}>
                      <span>{formatPolishAmount(selectedGrossPln)}</span>
                      <span>PLN</span>
                    </div>

                    <div style={{ borderTop: '1px solid hsla(var(--accent-primary) / 0.3)', marginTop: '0.35rem', paddingTop: '0.35rem', display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 700 }}>
                      <span>{formatPolishAmount(selectedGrossPln)}</span>
                      <span style={{ color: 'hsl(var(--text-primary))' }}>{lang === 'pl' ? 'Zaznaczone do zapłaty' : 'Checked for payment'}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: Sum: Total count */}
              <div style={{ 
                display: 'flex', 
                flexDirection: 'column', 
                gap: '0.35rem', 
                padding: '0.25rem 0'
              }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', display: 'flex', justifyContent: 'space-between' }}>
                  <span>{lang === 'pl' ? 'Wszystkie na liście:' : 'Sum (All displayed):'}</span>
                  <strong style={{ color: 'hsl(var(--text-primary))' }}>{filteredInvoices.length} {lang === 'pl' ? 'faktur' : 'invoices'}</strong>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                    <span style={{ fontWeight: 600 }}>{formatPolishAmount(totalNetPln)}</span>
                    <span style={{ color: 'hsl(var(--text-secondary))' }}>net</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                    <span style={{ fontWeight: 600 }}>{formatPolishAmount(totalVatPln)}</span>
                    <span style={{ color: 'hsl(var(--text-secondary))' }}>VAT</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.92rem', fontWeight: 800, color: 'hsl(var(--accent-primary))' }}>
                    <span>{formatPolishAmount(totalGrossPln)}</span>
                    <span>PLN</span>
                  </div>

                  <div style={{ borderTop: '1px solid hsl(var(--border-color) / 0.4)', marginTop: '0.35rem', paddingTop: '0.35rem', display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 700 }}>
                    <span>{formatPolishAmount(totalGrossPln)}</span>
                    <span style={{ color: 'hsl(var(--text-primary))' }}>{lang === 'pl' ? 'Razem do zapłaty' : 'Total to be paid'}</span>
                  </div>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* Collapsible Filter Panel */}
        {showFiltersPanel && (
          <div 
            className="animate__animated animate__fadeIn"
            style={{ 
              display: 'flex', 
              gap: '0.75rem', 
              flexWrap: 'wrap', 
              alignItems: 'center', 
              padding: '0.35rem 0 0.75rem', 
              borderBottom: '1px solid hsl(var(--border-color) / 0.45)' 
            }}
          >
            <div style={{ flexGrow: 1, minWidth: '220px' }}>
              <input 
                type="text" 
                className="form-input" 
                placeholder={lang === 'pl' ? 'Szukaj po numerze faktury, nazwie nabywcy, NIP lub usłudze...' : 'Search by invoice number, buyer name, NIP or service...'} 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ fontSize: '12px', padding: '0.35rem 0.65rem' }}
              />
            </div>
            <div style={{ width: '150px' }}>
              <select 
                className="form-input" 
                value={statusFilter}
                onChange={(e) => {
                  const v = e.target.value;
                  setStatusFilter(v);
                  persistUiPrefs({ statusFilter: v });
                }}
                style={{ fontSize: '12px', padding: '0.35rem 0.65rem' }}
              >
                <option value="all">{lang === 'pl' ? 'Wszystkie statusy' : 'All Statuses'}</option>
                <option value="paid">{lang === 'pl' ? 'Zapłacone' : 'Paid'}</option>
                <option value="unpaid">{lang === 'pl' ? 'Niezapłacone' : 'Unpaid'}</option>
              </select>
            </div>
          </div>
        )}

        {/* Bulk Actions Bar */}
        {selectedCount > 0 && (
          <div className="bulk-banner-bar animate__animated animate__fadeIn" style={{ position: 'relative' }}>
            <span className="bulk-badge-white">
              Checked: {selectedCount}
              <button 
                onClick={() => setSelectedInvoices({})} 
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', color: '#64748b' }}
                title="Clear selection"
              >
                <X size={13} />
              </button>
            </span>

            {/* 1. Download Dropdown */}
            <div style={{ position: 'relative' }}>
              <button 
                className="bulk-link-btn" 
                onClick={() => { setBulkDownloadDropdownOpen(!bulkDownloadDropdownOpen); setBulkChangesDropdownOpen(false); setBulkDraftsDropdownOpen(false); }}
              >
                Download <span style={{ fontSize: '9px' }}>▼</span>
              </button>
              {bulkDownloadDropdownOpen && (
                <>
                  <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 140 }} onClick={() => setBulkDownloadDropdownOpen(false)} />
                  <div className="portal-action-menu" style={{ position: 'absolute', top: '110%', left: 0 }}>
                    <button className="dropdown-item-compact" onClick={handleBulkDownloadPdf}>
                      <Download size={13} /> {lang === 'pl' ? 'Pobierz PDF' : 'Download PDFs'}
                    </button>
                    <button className="dropdown-item-compact" onClick={handleBulkDownloadXml}>
                      <FileSpreadsheet size={13} /> {lang === 'pl' ? 'Pobierz XML KSeF' : 'Download KSeF XMLs'}
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* 2. Bulk actions Dropdown */}
            <div style={{ position: 'relative' }}>
              <button 
                className="bulk-link-btn" 
                onClick={() => { setBulkChangesDropdownOpen(!bulkChangesDropdownOpen); setBulkDownloadDropdownOpen(false); setBulkDraftsDropdownOpen(false); }}
              >
                Bulk actions <span style={{ fontSize: '9px' }}>▼</span>
              </button>
              {bulkChangesDropdownOpen && (
                <>
                  <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 140 }} onClick={() => setBulkChangesDropdownOpen(false)} />
                  <div className="portal-action-menu" style={{ position: 'absolute', top: '110%', left: 0 }}>
                    <button className="dropdown-item-compact" onClick={() => handleBulkMarkPaid(true)}>
                      <Check size={13} style={{ color: 'hsl(var(--accent-success))' }} /> Mark as Paid
                    </button>
                    <button className="dropdown-item-compact" onClick={() => handleBulkMarkPaid(false)}>
                      <X size={13} style={{ color: 'hsl(var(--accent-danger))' }} /> Mark as Unpaid
                    </button>
                    <button className="dropdown-item-compact" onClick={() => {
                      setBulkChangesDropdownOpen(false);
                      setConfirmModal({
                        title: lang === 'pl' ? 'Usunąć zaznaczone faktury?' : 'Delete selected invoices?',
                        message: lang === 'pl'
                          ? `Czy na pewno chcesz trwale usunąć wybrane faktury (${selectedCount})?`
                          : `Are you sure you want to permanently delete ${selectedCount} selected invoices?`,
                        confirmLabel: lang === 'pl' ? 'Usuń' : 'Delete',
                        danger: true,
                        onConfirm: () => {
                          selectedKeys.forEach(k => onDeleteInvoice?.(k));
                          setSelectedInvoices({});
                        }
                      });
                    }}>
                      <Trash2 size={13} style={{ color: 'hsl(var(--accent-danger))' }} /> Delete selected
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* 3. Issue from drafts Dropdown */}
            <div style={{ position: 'relative' }}>
              <button 
                className="bulk-link-btn" 
                onClick={() => { setBulkDraftsDropdownOpen(!bulkDraftsDropdownOpen); setBulkDownloadDropdownOpen(false); setBulkChangesDropdownOpen(false); }}
              >
                Issue from drafts <span style={{ fontSize: '9px' }}>▼</span>
              </button>
              {bulkDraftsDropdownOpen && (
                <>
                  <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 140 }} onClick={() => setBulkDraftsDropdownOpen(false)} />
                  <div className="portal-action-menu" style={{ position: 'absolute', top: '110%', left: 0 }}>
                    <button className="dropdown-item-compact" onClick={() => { toast.info('Issuing selected drafts...'); setBulkDraftsDropdownOpen(false); }}>
                      <FileText size={13} /> Issue Invoice Documents
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* 4. Issue similar */}
            <button className="bulk-link-btn" onClick={handleBulkIssueSimilar}>
              Issue similar
            </button>

            {/* 5. Send to ksef */}
            <button
              type="button"
              className="bulk-link-btn"
              onClick={handleBulkSendToKsef}
              disabled={anySelectedInKsef}
              style={anySelectedInKsef ? { opacity: 0.42, cursor: 'not-allowed' } : undefined}
              title={anySelectedInKsef
                ? (lang === 'pl' ? 'Wyłączono: co najmniej jedna wybrana faktura jest już w KSeF' : 'Disabled: one or more selected invoices are already in KSeF')
                : (lang === 'pl' ? 'Wyślij zaznaczone faktury do KSeF' : 'Send selected invoices to KSeF')}
            >
              Send to ksef
            </button>
          </div>
        )}

        {sortedInvoices.length === 0 && scheduledInvoicesForMonth.length === 0 ? (
          <div 
            style={{ 
              padding: '3.5rem 1.5rem', 
              textAlign: 'center', 
              color: 'hsl(var(--text-secondary))',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <FileText size={48} style={{ opacity: 0.25, marginBottom: '0.75rem' }} />
            <div style={{ fontSize: '1rem', fontWeight: 600, color: 'hsl(var(--text-primary))', marginBottom: '0.35rem' }}>
              {searchTerm 
                ? (lang === 'pl' ? 'Nie znaleziono pasujących faktur' : 'No matching invoices found')
                : (lang === 'pl' 
                    ? `Brak faktur za okres ${months[activeMonth - 1]?.namePl || months[activeMonth - 1]?.name || activeMonth} ${activeYear}`
                    : `No invoices found for ${months[activeMonth - 1]?.name || activeMonth} ${activeYear}`)
              }
            </div>
            <div style={{ fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
              {searchTerm
                ? (lang === 'pl' ? 'Spróbuj zmienić filtry lub wyszukiwaną frazę.' : 'Try changing your search query or status filter.')
                : (lang === 'pl'
                    ? 'W tym miesiącu nie wystawiono jeszcze żadnych faktur sprzedaży.'
                    : 'No sales invoices have been issued for this billing period yet.')
              }
            </div>
          </div>
        ) : (
          <>
            {/* Responsive Table Scroll Container - Seamless */}
            <div style={{ overflowX: 'auto' }}>
              <table className={`compact-invoice-table ${isExpandedView ? 'table-view-expanded' : 'table-view-compact'}`}>
                <thead>
              <tr>
                {/* 1. Checkbox */}
                <th style={{ width: '28px', textAlign: 'center' }}>
                  <input 
                    type="checkbox" 
                    onChange={handleBulkSelectAll}
                    checked={filteredInvoices.length > 0 && filteredInvoices.every(inv => selectedInvoices[inv.invoiceNumber])}
                  />
                </th>

                {/* 2. No. */}
                {visibleColumns.no && <th style={{ width: '28px', textAlign: 'center' }}>{lang === 'pl' ? 'Lp.' : 'No.'}</th>}

                {/* 3. Type */}
                {visibleColumns.type && <th style={{ width: '100px', textAlign: 'left' }} data-tooltip={lang === 'pl' ? 'Faktura podstawowa VAT lub faktura korygująca (KOR)' : 'Standard VAT invoice or corrective invoice (KOR)'}>{lang === 'pl' ? 'Rodzaj faktury' : 'Type'}</th>}

                {/* 4. Invoice number */}
                {visibleColumns.invoiceNumber && (
                  <th 
                    className={`sortable-th ${sortColumn === 'invoiceNumber' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('invoiceNumber')}
                    data-tooltip={lang === 'pl' ? 'Kliknij niebieską ikonę, aby podejrzeć PDF i XML KSeF' : 'Click blue icon to inspect PDF & KSeF XML'}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      {lang === 'pl' ? 'Numer faktury' : 'Invoice number'}
                      {sortColumn === 'invoiceNumber' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 5. Description */}
                {visibleColumns.description && (
                  <th
                    className={`sortable-th ${sortColumn === 'description' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('description')}
                    style={{ minWidth: '120px', maxWidth: '240px' }}
                    data-tooltip={lang === 'pl' ? 'Nazwa sprzedanej usługi lub towaru' : 'Sold service or product line summary'}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      {lang === 'pl' ? 'Opis' : 'Description'}
                      {sortColumn === 'description' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 6. Ksef status */}
                {visibleColumns.ksefStatus && (
                  <th
                    className={`sortable-th ${sortColumn === 'ksefStatus' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('ksefStatus')}
                    style={{ width: '65px', textAlign: 'center' }}
                    data-tooltip={lang === 'pl' ? 'Status rejestracji e-Faktury w Ministerstwie Finansów (KSeF 2.0)' : 'Official Ministry of Finance KSeF 2.0 submission status'}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'center' }}>
                      {lang === 'pl' ? 'Status KSeF' : 'KSeF status'}
                      {sortColumn === 'ksefStatus' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 7. Buyer */}
                {visibleColumns.buyer && (
                  <th 
                    className={`sortable-th ${sortColumn === 'buyer' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('buyer')}
                    data-tooltip={lang === 'pl' ? 'Nazwa nabywcy oraz NIP / VAT-UE' : 'Buyer legal name and NIP / EU VAT ID'}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      {lang === 'pl' ? 'Kontrahent' : 'Buyer'}
                      {sortColumn === 'buyer' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 8. Net value */}
                {visibleColumns.net && (
                  <th 
                    className={`sortable-th ${sortColumn === 'net' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('net')}
                    style={{ textAlign: 'right' }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'flex-end', width: '100%' }}>
                      {lang === 'pl' ? 'Kwota netto' : 'Net value'}
                      {sortColumn === 'net' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 9. VAT value */}
                {visibleColumns.vat && (
                  <th 
                    className={`sortable-th ${sortColumn === 'vat' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('vat')}
                    style={{ textAlign: 'right' }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'flex-end', width: '100%' }}>
                      {lang === 'pl' ? 'Kwota VAT' : 'VAT value'}
                      {sortColumn === 'vat' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 10. Gross value */}
                {visibleColumns.gross && (
                  <th 
                    className={`sortable-th ${sortColumn === 'gross' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('gross')}
                    style={{ textAlign: 'right' }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'flex-end', width: '100%' }}>
                      {lang === 'pl' ? 'Kwota brutto' : 'Gross value'}
                      {sortColumn === 'gross' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 11. Date of issuance */}
                {visibleColumns.issueDate && (
                  <th 
                    className={`sortable-th ${sortColumn === 'issueDate' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('issueDate')}
                    style={{ textAlign: 'center' }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'center' }}>
                      {lang === 'pl' ? 'Data wystawienia' : 'Date of issuance'}
                      {sortColumn === 'issueDate' ? (sortDirection === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />) : <ArrowUpDown size={11} style={{ opacity: 0.4 }} />}
                    </div>
                  </th>
                )}

                {/* 12. Delivery date */}
                {visibleColumns.deliveryDate && (
                  <th 
                    className={`sortable-th ${sortColumn === 'deliveryDate' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('deliveryDate')}
                    style={{ textAlign: 'center' }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'center' }}>
                      Delivery date
                      {sortColumn === 'deliveryDate' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 13. Payment deadline */}
                {visibleColumns.dueDate && (
                  <th 
                    className={`sortable-th ${sortColumn === 'dueDate' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('dueDate')}
                    style={{ textAlign: 'center' }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'center' }}>
                      Payment deadline
                      {sortColumn === 'dueDate' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 14. Remaining to pay */}
                {visibleColumns.remainingToPay && (
                  <th 
                    className={`sortable-th ${sortColumn === 'remainingToPay' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('remainingToPay')}
                    style={{ textAlign: 'right' }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'flex-end', width: '100%' }}>
                      Remaining to pay
                      {sortColumn === 'remainingToPay' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 15. Currency */}
                {visibleColumns.currency && <th style={{ width: '40px', textAlign: 'center' }}>Currency</th>}

                {/* 16. Payment */}
                {visibleColumns.payment && (
                  <th
                    className={`sortable-th ${sortColumn === 'payment' ? 'active-sort-th' : ''}`}
                    onClick={() => handleSort('payment')}
                    style={{ width: '70px', textAlign: 'center' }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'center' }}>
                      {lang === 'pl' ? 'Płatność' : 'Payment'}
                      {sortColumn === 'payment' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </div>
                  </th>
                )}

                {/* 17. Issue */}
                {visibleColumns.issue && <th style={{ width: '35px', textAlign: 'center' }}>Issue</th>}

                {/* 18. Send */}
                {visibleColumns.send && <th style={{ width: '80px', textAlign: 'center' }}>Send</th>}

                {/* 19. Actions */}
                {visibleColumns.actions && <th style={{ width: '90px', textAlign: 'center' }}>Actions</th>}
              </tr>
            </thead>

            <tbody>
              {sortedInvoices.map((inv, index) => {
                  const ksefSent = inv.ksefStatus === 'sent' || inv.isSendKsef;
                  const ksefTooltipNum = getKsefTooltipNumber(inv);
                  
                  const isRemReminderLoading = sendingEmailMap[`${inv.invoiceNumber}-reminder`];
                  const isCallLoading = sendingEmailMap[`${inv.invoiceNumber}-call`];
                  const isInvoiceLoading = sendingEmailMap[`${inv.invoiceNumber}-invoice`];
                  const isThankYouLoading = sendingEmailMap[`${inv.invoiceNumber}-thankyou`];
                  
                  const dueDateYmd = normalizeDateToYmd(inv.dueDate || inv.issueDate);
                  const todayYmd = getWarsawDateParts(new Date()).ymd;
                  const isOverdue = !inv.isPaid && dueDateYmd && dueDateYmd < todayYmd;
                  
                  const remainingAmount = getRemainingToPay(inv);

                  return (
                    <tr key={inv.invoiceNumber || index}>
                      
                      {/* 1. Checkbox */}
                      <td style={{ textAlign: 'center' }}>
                        <input 
                          type="checkbox" 
                          checked={!!selectedInvoices[inv.invoiceNumber]}
                          onChange={(e) => handleBulkSelectRow(inv.invoiceNumber, e.target.checked)}
                        />
                      </td>

                      {/* 2. No. */}
                      {visibleColumns.no && (
                        <td style={{ textAlign: 'center', color: 'hsl(var(--text-muted))', fontWeight: 500 }}>
                          {index + 1}
                        </td>
                      )}

                      {/* 3. Type */}
                      {visibleColumns.type && (() => {
                        const isCorrection = Boolean(
                          inv.isCorrection || 
                          inv.type === 'KOR' || 
                          inv.type === 'K' || 
                          inv.type === 'correction' ||
                          inv.correctedInvoiceNumber || 
                          String(inv.invoiceNumber || '').toUpperCase().includes('/KOR') || 
                          String(inv.invoiceNumber || '').toUpperCase().endsWith('KOR')
                        );
                        return (
                          <td style={{ verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                            {isCorrection ? (
                              <span style={{ color: '#c2410c', fontWeight: 600, fontSize: '0.84rem' }}>
                                {lang === 'pl' ? 'Korekta faktury' : 'Corrective invoice'}
                              </span>
                            ) : (
                              <span style={{ color: 'hsl(var(--text-secondary))', fontWeight: 500, fontSize: '0.84rem' }}>
                                {lang === 'pl' ? 'Faktura VAT' : 'VAT Invoice'}
                              </span>
                            )}
                          </td>
                        );
                      })()}

                      {/* 4. Invoice number (Invoice number & KSeF number stacked) */}
                      {visibleColumns.invoiceNumber && (() => {
                        const isCorrection = Boolean(
                          inv.isCorrection || 
                          inv.type === 'KOR' || 
                          inv.type === 'K' || 
                          inv.type === 'correction' ||
                          inv.correctedInvoiceNumber || 
                          String(inv.invoiceNumber || '').toUpperCase().includes('/KOR') || 
                          String(inv.invoiceNumber || '').toUpperCase().endsWith('KOR')
                        );
                        
                        // Find related original or correction
                        const originalNum = inv.correctedInvoiceNumber || (isCorrection ? String(inv.invoiceNumber || '').replace(/\/KOR.*$/i, '') : null);
                        const relatedOriginal = originalNum ? invoices.find(i => i.invoiceNumber === originalNum) : null;
                        
                        const relatedCorrection = !isCorrection 
                          ? invoices.find(i => (
                              (i.isCorrection || i.type === 'KOR' || String(i.invoiceNumber || '').includes('KOR')) && 
                              (i.correctedInvoiceNumber === inv.invoiceNumber || String(i.invoiceNumber || '').startsWith(`${inv.invoiceNumber}/KOR`))
                            ))
                          : null;

                        const ksefNum = inv.ksefNumber || inv.ksefReferenceNumber || inv.ksefId;

                        return (
                          <td style={{ verticalAlign: 'middle' }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
                              {/* KSeF blue badge button matching screenshot */}
                              <button
                                type="button"
                                onClick={() => setPreviewModalInvoice(inv)}
                                title={lang === 'pl' ? 'Szczegóły i podgląd faktury' : 'Invoice details & preview'}
                                style={{
                                  width: '26px',
                                  height: '26px',
                                  borderRadius: '50%',
                                  backgroundColor: '#2563eb',
                                  color: '#ffffff',
                                  border: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                  marginTop: '2px',
                                  boxShadow: '0 2px 4px rgba(37, 99, 235, 0.25)'
                                }}
                              >
                                <FileText size={13} />
                              </button>

                              <div style={{ display: 'flex', flexDirection: 'column' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                  <button 
                                    onClick={() => setPreviewModalInvoice(inv)}
                                    style={{ 
                                      background: 'none', 
                                      border: 'none', 
                                      padding: 0, 
                                      color: 'hsl(var(--text-primary))', 
                                      fontWeight: 700, 
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                      fontSize: '0.92rem',
                                      textDecoration: 'none'
                                    }}
                                    onMouseEnter={(e) => e.currentTarget.style.color = 'hsl(var(--accent-primary))'}
                                    onMouseLeave={(e) => e.currentTarget.style.color = 'hsl(var(--text-primary))'}
                                  >
                                    {inv.invoiceNumber}
                                  </button>
                                  {inv.isAutoDraft && (
                                    <span style={{ backgroundColor: 'hsla(var(--accent-warning) / 0.15)', color: 'hsl(var(--accent-warning))', fontSize: '0.75em', fontWeight: 700, padding: '1px 4px', borderRadius: '3px' }}>
                                      Draft
                                    </span>
                                  )}
                                </div>

                                <div className="list-phone-meta">
                                  <span>{inv.buyer?.name || (typeof inv.buyer === 'string' ? inv.buyer : '') || inv.buyerName || '—'}</span>
                                  {visibleColumns.gross && <strong>{formatPolishAmount(inv.summary?.gross ?? inv.summaryPln?.gross ?? 0)} {inv.currency || 'PLN'}</strong>}
                                </div>

                                {/* Numer KSeF stacked below matching screenshot */}
                                {ksefNum ? (
                                  <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 500, marginTop: '0.15rem', fontFamily: 'monospace' }}>
                                    <span style={{ color: '#94a3b8' }}>Numer KSeF: </span>{ksefNum}
                                  </div>
                                ) : (inv.ksefStatus === 'sent' || inv.isSendKsef) ? (
                                  <div style={{ fontSize: '0.74rem', color: '#16a34a', fontWeight: 600, marginTop: '0.15rem' }}>
                                    ✓ Zarejestrowana w KSeF
                                  </div>
                                ) : null}

                                {/* Cross-link to related original invoice */}
                                {isCorrection && (originalNum || relatedOriginal) && (
                                  <div style={{ marginTop: '0.15rem', fontSize: '0.74rem', color: 'hsl(var(--text-muted))', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                                    <span>•</span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (relatedOriginal) setPreviewModalInvoice(relatedOriginal);
                                      }}
                                      style={{
                                        background: 'none',
                                        border: 'none',
                                        padding: 0,
                                        color: 'hsl(var(--accent-primary))',
                                        fontSize: 'inherit',
                                        fontWeight: 600,
                                        cursor: relatedOriginal ? 'pointer' : 'default',
                                        textDecoration: relatedOriginal ? 'underline' : 'none'
                                      }}
                                      title={lang === 'pl' ? `Faktura pierwotna: ${originalNum || relatedOriginal?.invoiceNumber}` : `Original invoice: ${originalNum || relatedOriginal?.invoiceNumber}`}
                                    >
                                      {originalNum || relatedOriginal?.invoiceNumber}
                                    </button>
                                  </div>
                                )}

                                {/* Cross-link to related corrective invoice */}
                                {!isCorrection && relatedCorrection && (
                                  <div style={{ marginTop: '0.15rem', fontSize: '0.74rem', color: 'hsl(var(--text-muted))', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                                    <span>•</span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPreviewModalInvoice(relatedCorrection);
                                      }}
                                      style={{
                                        background: 'none',
                                        border: 'none',
                                        padding: 0,
                                        color: 'hsl(var(--accent-primary))',
                                        fontSize: 'inherit',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        textDecoration: 'underline'
                                      }}
                                      title={lang === 'pl' ? `Faktura korygująca: ${relatedCorrection.invoiceNumber}` : `Corrective invoice: ${relatedCorrection.invoiceNumber}`}
                                    >
                                      {relatedCorrection.invoiceNumber}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        );
                      })()}

                      {/* 5. Description */}
                      {visibleColumns.description && (() => {
                        const fullDesc = inv.items?.map(i => i.name).filter(Boolean).join(', ') || inv.description || '';
                        return (
                          <td 
                            className="density-wrap-cell"
                            style={{ 
                              color: 'hsl(var(--text-secondary))', 
                              maxWidth: '220px', 
                              overflow: 'hidden', 
                              textOverflow: 'ellipsis', 
                              whiteSpace: 'nowrap' 
                            }}
                            title={fullDesc || undefined}
                          >
                            {fullDesc || '—'}
                          </td>
                        );
                      })()}

                      {/* 6. Ksef status with Tooltip */}
                      {visibleColumns.ksefStatus && (
                        <td style={{ textAlign: 'center' }}>
                          <div className="tooltip-wrap" style={{ cursor: 'pointer', display: 'inline-flex' }}>
                            {ksefSent ? (
                              <span className="status-icon-circle status-icon-success" aria-label="KSeF">
                                <CheckCircle2 size={15} />
                              </span>
                            ) : inv.isB2C ? (
                              <span className="status-icon-circle status-icon-info" aria-label="B2C">
                                <CheckCircle2 size={15} />
                              </span>
                            ) : (
                              <span className="status-icon-circle status-icon-neutral" aria-label={lang === 'pl' ? 'Szkic' : 'Draft'}>
                                <Clock size={15} />
                              </span>
                            )}
                            <div className="tooltip-bubble">
                              {ksefTooltipNum}
                            </div>
                          </div>
                        </td>
                      )}

                      {/* 7. Buyer (Business name & NIP on top of each other) */}
                      {visibleColumns.buyer && (() => {
                        const buyerName = inv.buyer?.name || (typeof inv.buyer === 'string' ? inv.buyer : '') || inv.buyerName || '—';
                        const taxId = formatBuyerTaxId(inv.buyer);
                        const isForeignTaxId = taxId && /^[A-Z]{2}/i.test(taxId) && !taxId.toUpperCase().startsWith('PL');

                        return (
                          <td style={{ verticalAlign: 'middle' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                              <div 
                                className="density-wrap-cell"
                                style={{ 
                                  fontWeight: 600, 
                                  color: 'hsl(var(--text-primary))', 
                                  maxWidth: '300px', 
                                  overflow: 'hidden', 
                                  textOverflow: 'ellipsis', 
                                  whiteSpace: 'nowrap',
                                  fontSize: '0.88rem'
                                }} 
                                title={buyerName}
                              >
                                {buyerName}
                              </div>
                              {taxId ? (
                                <div style={{ fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                  <span style={{ color: 'hsl(var(--text-muted))', fontWeight: 500 }}>NIP:</span>
                                  <span style={{ 
                                    color: isForeignTaxId ? '#2563eb' : 'hsl(var(--text-secondary))', 
                                    fontWeight: 600,
                                    fontFamily: 'monospace'
                                  }}>
                                    {taxId}
                                  </span>
                                </div>
                              ) : (
                                <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))' }}>
                                  {lang === 'pl' ? 'Brak NIP' : 'No Tax ID'}
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      })()}

                      {/* 8. Net value (Original currency on top, PLN below for foreign) */}
                      {visibleColumns.net && (() => {
                        const isForeign = inv.currency && inv.currency !== 'PLN';
                        const originalNet = inv.summary?.net ?? inv.summaryPln?.net ?? 0;
                        const plnNet = inv.summaryPln?.net ?? (isForeign && inv.exchangeRate ? (originalNet * inv.exchangeRate) : originalNet);
                        const curr = inv.currency || 'PLN';

                        return (
                          <td style={{ textAlign: 'right', verticalAlign: 'middle' }}>
                            <div style={{ fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                              {formatPolishAmount(originalNet)} <span style={{ fontSize: '0.8em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>{curr}</span>
                            </div>
                            {isForeign && (
                              <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 500, marginTop: '0.1rem' }}>
                                ~{formatPolishAmount(plnNet)} <span style={{ fontSize: '0.82em' }}>PLN</span>
                              </div>
                            )}
                          </td>
                        );
                      })()}

                      {/* 9. VAT value (Original currency on top, PLN below for foreign) */}
                      {visibleColumns.vat && (() => {
                        const isForeign = inv.currency && inv.currency !== 'PLN';
                        const originalVat = inv.summary?.vat ?? inv.summaryPln?.vat ?? 0;
                        const plnVat = inv.summaryPln?.vat ?? (isForeign && inv.exchangeRate ? (originalVat * inv.exchangeRate) : originalVat);
                        const curr = inv.currency || 'PLN';

                        return (
                          <td style={{ textAlign: 'right', verticalAlign: 'middle', color: 'hsl(var(--text-secondary))' }}>
                            <div style={{ fontWeight: 600 }}>
                              {formatPolishAmount(originalVat)} <span style={{ fontSize: '0.8em', color: 'hsl(var(--text-muted))', fontWeight: 500 }}>{curr}</span>
                            </div>
                            {isForeign && (
                              <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 400, marginTop: '0.1rem' }}>
                                ~{formatPolishAmount(plnVat)} <span style={{ fontSize: '0.82em' }}>PLN</span>
                              </div>
                            )}
                          </td>
                        );
                      })()}

                      {/* 10. Gross value (Original currency on top, PLN below for foreign) */}
                      {visibleColumns.gross && (() => {
                        const isForeign = inv.currency && inv.currency !== 'PLN';
                        const originalGross = inv.summary?.gross ?? inv.summaryPln?.gross ?? 0;
                        const plnGross = inv.summaryPln?.gross ?? (isForeign && inv.exchangeRate ? (originalGross * inv.exchangeRate) : originalGross);
                        const curr = inv.currency || 'PLN';

                        return (
                          <td style={{ textAlign: 'right', verticalAlign: 'middle' }}>
                            <div style={{ fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                              {formatPolishAmount(originalGross)} <span style={{ fontSize: '0.8em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>{curr}</span>
                            </div>
                            {isForeign && (
                              <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 500, marginTop: '0.1rem' }}>
                                ~{formatPolishAmount(plnGross)} <span style={{ fontSize: '0.82em' }}>PLN</span>
                              </div>
                            )}
                          </td>
                        );
                      })()}

                      {/* 11. Date of issuance */}
                      {visibleColumns.issueDate && (
                        <td style={{ textAlign: 'center' }}>
                          {formatDate(inv.issueDate)}
                        </td>
                      )}

                      {/* 12. Delivery date */}
                      {visibleColumns.deliveryDate && (
                        <td style={{ textAlign: 'center' }}>
                          {formatDate(inv.saleDate || inv.issueDate)}
                        </td>
                      )}

                      {/* 13. Payment deadline */}
                      {visibleColumns.dueDate && (
                        <td style={{ textAlign: 'center' }}>
                          <span style={{ color: isOverdue ? 'hsl(var(--accent-danger))' : 'inherit', fontWeight: isOverdue ? 700 : 'normal' }}>
                            {formatDate(inv.dueDate || inv.issueDate)}
                          </span>
                        </td>
                      )}

                      {/* 14. Remaining to pay */}
                      {visibleColumns.remainingToPay && (
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>
                          {formatPolishAmount(remainingAmount)}
                        </td>
                      )}

                      {/* 15. Currency */}
                      {visibleColumns.currency && (
                        <td style={{ textAlign: 'center', color: 'hsl(var(--text-secondary))', fontWeight: 500 }}>
                          {inv.currency || 'PLN'}
                        </td>
                      )}

                      {/* 16. Payment */}
                      {visibleColumns.payment && (
                        <td style={{ textAlign: 'center' }}>
                          {inv.isPaid ? (
                            <button
                              type="button"
                              className="status-icon-circle status-icon-success"
                              onClick={() => setPaymentModalInvoice(inv)}
                              aria-label={lang === 'pl' ? 'Opłacona' : 'Paid'}
                              title={inv.paymentDate ? (lang === 'pl' ? `Opłacono: ${inv.paymentDate}` : `Paid: ${inv.paymentDate}`) : (lang === 'pl' ? 'Opłacona - kliknij, aby sprawdzić' : 'Paid - click to view')}
                            >
                              <CheckCircle2 size={15} />
                            </button>
                          ) : isOverdue ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                              <button
                                type="button"
                                className="status-icon-circle status-icon-danger"
                                onClick={() => setPaymentModalInvoice(inv)}
                                aria-label={lang === 'pl' ? 'Zaległa' : 'Overdue'}
                                title={lang === 'pl' ? 'Zaległa płatność - kliknij, aby zarejestrować' : 'Overdue payment - click to register'}
                              >
                                <AlertCircle size={15} />
                              </button>
                              <div style={{ position: 'relative', display: 'inline-flex' }}>
                                <button
                                  type="button"
                                  className="action-icon-subtle"
                                  aria-label={lang === 'pl' ? 'Wezwanie do zapłaty (PL / EN)' : 'Payment Demand (PL / EN)'}
                                  title={lang === 'pl' ? 'Wezwanie do zapłaty (PL / EN)' : 'Payment Demand (PL / EN)'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const key = inv.invoiceNumber || inv.id;
                                    setDemandMenu(prev =>
                                      prev && (prev.inv.invoiceNumber || prev.inv.id) === key
                                        ? null
                                        : {
                                            inv,
                                            top: rect.bottom + 6,
                                            left: Math.min(window.innerWidth - 170, Math.max(8, rect.right - 155))
                                          }
                                    );
                                  }}
                                  style={{ color: 'hsl(var(--accent-danger))' }}
                                >
                                  <FileText size={12} />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="status-icon-circle status-icon-warning"
                              onClick={() => setPaymentModalInvoice(inv)}
                              aria-label={lang === 'pl' ? 'Do zapłaty' : 'Pending'}
                              title={lang === 'pl' ? 'Oczekuje na płatność - kliknij, aby zarejestrować' : 'Pending payment - click to register'}
                            >
                              <Clock size={15} />
                            </button>
                          )}
                        </td>
                      )}

                      {/* 17. Issue (+) */}
                      {visibleColumns.issue && (
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className="issue-plus-sq-btn"
                            aria-label={lang === 'pl' ? 'Wystaw kolejną fakturę lub korektę' : 'Issue invoice or Korekta'}
                            onMouseEnter={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              setIssueRowMenu({
                                inv,
                                top: rect.bottom + 4,
                                left: Math.min(window.innerWidth - 195, Math.max(8, rect.right - 180))
                              });
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              const key = inv.invoiceNumber || inv.id;
                              setIssueRowMenu(prev =>
                                prev && (prev.inv.invoiceNumber || prev.inv.id) === key
                                  ? null
                                  : {
                                      inv,
                                      top: rect.bottom + 4,
                                      left: Math.min(window.innerWidth - 195, Math.max(8, rect.right - 180))
                                    }
                              );
                            }}
                          >
                            <Plus size={13} />
                          </button>
                        </td>
                      )}

                      {/* 18. Send (Email, Bell, Chat icons) */}
                      {visibleColumns.send && (
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', gap: '0.15rem', alignItems: 'center', justifyContent: 'center' }}>
                            {inv.isPaid ? (
                              <button 
                                className={`action-icon-subtle ${inv.thankYouSentDate ? 'ruled-out' : 'green-active'}`}
                                data-tooltip={inv.thankYouSentDate 
                                  ? (lang === 'pl' ? `Podziękowanie już wysłane: ${inv.thankYouSentDate}` : `Thank-you note already sent: ${inv.thankYouSentDate}`) 
                                  : (lang === 'pl' ? 'Wyślij podziękowanie' : 'Send thank you note')}
                                data-tooltip-pos="left"
                                onClick={() => !inv.thankYouSentDate && triggerSendThankYou(inv, getInvoicePaidTotal(inv) || inv.summary?.gross || inv.summaryPln?.gross || 0, inv.paymentDate)}
                                disabled={!!inv.thankYouSentDate || isThankYouLoading}
                              >
                                {isThankYouLoading ? (
                                  <div style={{ width: '12px', height: '12px', border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                                ) : (
                                  <Mail size={13} />
                                )}
                              </button>
                            ) : (
                              <button 
                                className={`action-icon-subtle ${inv.emailSentDate ? 'blue-active' : ''}`}
                                data-tooltip={inv.emailSentDate 
                                  ? (lang === 'pl' ? `Faktura wysłana: ${inv.emailSentDate}` : `Invoice sent: ${inv.emailSentDate}`) 
                                  : (lang === 'pl' ? 'Wyślij fakturę e-mailem' : 'Send invoice via email')}
                                data-tooltip-pos="left"
                                onClick={() => triggerSendInvoice(inv)}
                                disabled={isInvoiceLoading}
                              >
                                {isInvoiceLoading ? (
                                  <div style={{ width: '12px', height: '12px', border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                                ) : (
                                  <Mail size={13} />
                                )}
                              </button>
                            )}

                            <button 
                              className={`action-icon-subtle ${inv.isPaid ? 'ruled-out' : (inv.reminderSentDate ? 'green-active' : '')}`}
                              data-tooltip={inv.isPaid 
                                ? (lang === 'pl' ? 'Faktura jest opłacona' : 'Invoice is already paid') 
                                : (inv.reminderSentDate ? (lang === 'pl' ? `Przypomnienie wysłane: ${inv.reminderSentDate}` : `Reminder sent: ${inv.reminderSentDate}`) : (lang === 'pl' ? 'Wyślij przypomnienie o płatności' : 'Send payment reminder'))}
                              data-tooltip-pos="left"
                              onClick={() => !inv.isPaid && triggerSendReminder(inv)}
                              disabled={inv.isPaid || isRemReminderLoading}
                            >
                              {isRemReminderLoading ? (
                                <div style={{ width: '12px', height: '12px', border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                              ) : (
                                <Bell size={13} />
                              )}
                            </button>

                            <button 
                              className={`action-icon-subtle ${inv.isPaid ? 'ruled-out' : (inv.callSentDate ? 'green-active' : '')}`}
                              data-tooltip={inv.isPaid 
                                ? (lang === 'pl' ? 'Faktura jest opłacona' : 'Invoice is already paid') 
                                : (inv.callSentDate ? (lang === 'pl' ? `Wezwanie wysłane: ${inv.callSentDate}` : `Call sent: ${inv.callSentDate}`) : (lang === 'pl' ? 'Wyślij wezwanie do zapłaty' : 'Send call for payment'))}
                              data-tooltip-pos="left"
                              onClick={() => !inv.isPaid && triggerSendCallForPayment(inv)}
                              disabled={inv.isPaid || isCallLoading}
                            >
                              {isCallLoading ? (
                                <div style={{ width: '12px', height: '12px', border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                              ) : (
                                <MessageSquare size={13} />
                              )}
                            </button>

                            {(() => {
                              const attKey = `inv_attachments_${settings?.nip || 'default'}`;
                              let existingAtt = null;
                              try {
                                const map = JSON.parse(localStorage.getItem(attKey) || '{}');
                                existingAtt = map[inv.invoiceNumber] || null;
                              } catch {}
                              return (
                                <label
                                  className={`action-icon-subtle ${existingAtt ? 'blue-active' : ''}`}
                                  style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                                  aria-label={existingAtt
                                    ? (lang === 'pl' ? `Załącznik: ${existingAtt.name}` : `Attachment: ${existingAtt.name}`)
                                    : (lang === 'pl' ? 'Podepnij załącznik PDF/obraz' : 'Attach PDF/image')}
                                  data-tooltip={existingAtt
                                    ? (lang === 'pl'
                                        ? `${existingAtt.name} — Klik: otwórz • Shift+Klik: zmień • Alt+Klik: usuń`
                                        : `${existingAtt.name} — Click: open • Shift+Click: replace • Alt+Click: delete`)
                                    : (lang === 'pl' ? 'Kliknij, aby podpiąć PDF/obraz' : 'Click to attach PDF/image')}
                                  data-tooltip-pos="left"
                                  onClick={(e) => {
                                    if (existingAtt && e.altKey) {
                                      e.preventDefault();
                                      try {
                                        const map = JSON.parse(localStorage.getItem(attKey) || '{}');
                                        delete map[inv.invoiceNumber];
                                        localStorage.setItem(attKey, JSON.stringify(map));
                                        setAttachmentVersion(v => v + 1);
                                        toast.info(lang === 'pl' ? `Usunięto załącznik: ${existingAtt.name}` : `Removed attachment: ${existingAtt.name}`);
                                      } catch {
                                        toast.error(lang === 'pl' ? 'Nie udało się usunąć załącznika' : 'Failed to remove attachment');
                                      }
                                      return;
                                    }
                                    if (existingAtt && !e.shiftKey) {
                                      e.preventDefault();
                                      const safeDataUrl = String(existingAtt.dataUrl || '');
                                      if (!/^data:(application\/pdf|image\/(png|jpeg|jpg|webp|gif));base64,/i.test(safeDataUrl)) {
                                        toast.error(lang === 'pl' ? 'Nieprawidłowy format załącznika' : 'Invalid attachment format');
                                        return;
                                      }
                                      // data: PDFs can't be framed/navigated (CSP + browser policy): decode to a Blob and open its URL
                                      const [meta, b64] = safeDataUrl.split(',');
                                      const mime = (meta.match(/^data:([^;]+)/i) || [])[1] || 'application/octet-stream';
                                      const bytes = Uint8Array.from(atob(b64 || ''), c => c.charCodeAt(0));
                                      const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
                                      window.open(blobUrl, '_blank', 'noopener,noreferrer');
                                      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
                                    }
                                  }}
                                >
                                  <Paperclip size={13} />
                                  <input
                                    type="file"
                                    accept=".pdf,image/*"
                                    style={{ display: 'none' }}
                                    onChange={(e) => {
                                      const file = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!file) return;
                                      const reader = new FileReader();
                                      reader.onload = () => {
                                        try {
                                          const map = JSON.parse(localStorage.getItem(attKey) || '{}');
                                          map[inv.invoiceNumber] = { name: file.name, dataUrl: reader.result };
                                          localStorage.setItem(attKey, JSON.stringify(map));
                                          setAttachmentVersion(v => v + 1);
                                          toast.success(lang === 'pl' ? `Podpięto: ${file.name}` : `Attached: ${file.name}`);
                                        } catch {
                                          toast.error(lang === 'pl' ? 'Plik jest za duży do zapisu w przeglądarce' : 'File too large for browser storage');
                                        }
                                      };
                                      reader.readAsDataURL(file);
                                    }}
                                  />
                                </label>
                              );
                            })()}
                          </div>
                        </td>
                      )}

                      {/* 19. Actions (Pencil, Download, Copy, More) */}
                      {visibleColumns.actions && (
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', gap: '0.15rem', alignItems: 'center', position: 'relative' }}>
                            {/* Edit (Pencil / Lock) */}
                            <button 
                              className={`action-icon-subtle ${(inv.isPaid || ksefSent) ? 'ruled-out' : ''}`}
                              data-tooltip={
                                inv.isPaid 
                                  ? 'Invoice is locked — paid invoices cannot be edited' 
                                  : ksefSent 
                                    ? 'Sent to KSeF — registered invoices cannot be edited directly (requires Korekta)' 
                                    : 'Edit Invoice'
                              }
                              data-tooltip-pos="left"
                              onClick={() => { if (!inv.isPaid && !ksefSent) onEditInvoice(inv); }}
                              disabled={inv.isPaid || ksefSent}
                            >
                              {(inv.isPaid || ksefSent) ? <Lock size={13} /> : <Edit2 size={13} />}
                            </button>

                            <button 
                              className="action-icon-subtle" 
                              data-tooltip={lang === 'pl' ? 'Pobierz PDF' : 'Download PDF'}
                              data-tooltip-pos="left"
                              onClick={() => handleDownloadPdf(inv)}
                            >
                              <Download size={13} />
                            </button>

                            <button 
                              className="action-icon-subtle" 
                              data-tooltip="Duplicate invoice"
                              data-tooltip-pos="left"
                              onClick={() => handleDuplicateInvoice(inv)}
                            >
                              <Copy size={13} />
                            </button>

                            {/* 3-Dots Button */}
                            <button 
                              className="action-icon-subtle" 
                              data-tooltip="More options"
                              data-tooltip-pos="left"
                              onClick={(e) => handleOpenActionDropdown(e, inv)}
                            >
                              <MoreVertical size={13} />
                            </button>

                          </div>
                        </td>
                      )}

                    </tr>
                  );
                })}

              {/* Scheduled Recurring Invoices */}
              {scheduledInvoicesForMonth.map((tmpl, sIdx) => {
                const gross = tmpl.summaryPln?.gross || tmpl.summary?.gross || 0;
                const net = tmpl.summaryPln?.net || tmpl.summary?.net || 0;
                const vat = tmpl.summaryPln?.vat || tmpl.summary?.vat || 0;

                return (
                  <tr 
                    key={`sched-${sIdx}`}
                    style={{ 
                      backgroundColor: 'hsla(265, 85%, 65%, 0.06)',
                      borderBottom: '1px dashed hsla(265, 85%, 65%, 0.3)'
                    }}
                  >
                    <td style={{ textAlign: 'center', color: 'hsl(var(--accent-purple))' }}>⏳</td>
                    {visibleColumns.no && <td style={{ textAlign: 'center', color: 'hsl(var(--text-muted))' }}>{sortedInvoices.length + sIdx + 1}</td>}
                    {visibleColumns.type && <td style={{ textAlign: 'center' }}><span className="type-badge-f" style={{ backgroundColor: 'hsla(var(--accent-purple) / 0.15)', color: 'hsl(var(--accent-purple))' }}>R</span></td>}
                    {visibleColumns.invoiceNumber && (
                      <td style={{ fontWeight: 600 }}>
                        <span style={{ color: 'hsl(var(--text-primary))' }}>{tmpl.invoiceNumber}</span>
                        <span style={{ marginLeft: '0.35rem', backgroundColor: 'hsla(var(--accent-purple) / 0.15)', color: 'hsl(var(--accent-purple))', fontSize: '9px', fontWeight: 700, padding: '1px 4px', borderRadius: '3px' }}>
                          Day {tmpl.scheduledDay}
                        </span>
                      </td>
                    )}
                    {visibleColumns.description && (
                      <td 
                        style={{ color: 'hsl(var(--text-muted))', maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        title={lang === 'pl' ? 'Zaplanowana faktura cykliczna' : 'Scheduled cyclic invoice'}
                      >
                        {lang === 'pl' ? 'Faktura cykliczna' : 'Scheduled Cyclic'}
                      </td>
                    )}
                    {visibleColumns.ksefStatus && <td style={{ textAlign: 'center' }}></td>}
                    {visibleColumns.buyer && <td><span className="buyer-pill-tag">{tmpl.buyer?.name || 'Client'}</span></td>}
                    {visibleColumns.net && <td style={{ textAlign: 'right', color: 'hsl(var(--text-muted))' }}>{formatPolishAmount(net)}</td>}
                    {visibleColumns.vat && <td style={{ textAlign: 'right', color: 'hsl(var(--text-muted))' }}>{formatPolishAmount(vat)}</td>}
                    {visibleColumns.gross && <td style={{ textAlign: 'right', fontWeight: 700, color: 'hsl(var(--accent-purple))' }}>{formatPolishAmount(gross)}</td>}
                    {visibleColumns.issueDate && <td style={{ textAlign: 'center' }}>{formatDate(tmpl.scheduledDate)}</td>}
                    {visibleColumns.deliveryDate && <td style={{ textAlign: 'center', color: 'hsl(var(--text-muted))' }}>{formatDate(tmpl.scheduledDate)}</td>}
                    {visibleColumns.dueDate && <td style={{ textAlign: 'center', color: 'hsl(var(--text-muted))' }}>Auto (+14d)</td>}
                    {visibleColumns.remainingToPay && <td style={{ textAlign: 'right', color: 'hsl(var(--text-muted))' }}>{formatPolishAmount(gross)}</td>}
                    {visibleColumns.currency && <td style={{ textAlign: 'center' }}>{tmpl.currency || 'PLN'}</td>}
                    {visibleColumns.payment && (
                      <td style={{ textAlign: 'center' }}>
                        <button 
                          className="status-pill status-pill-info interactive-pill"
                          onClick={() => handleIssueScheduledNow(tmpl)}
                          title={lang === 'pl' ? 'Wystaw zaplanowaną fakturę teraz' : 'Issue scheduled invoice now'}
                        >
                          <Plus size={11} /> {lang === 'pl' ? 'Wystaw teraz' : 'Issue Now'}
                        </button>
                      </td>
                    )}
                    {visibleColumns.issue && <td style={{ textAlign: 'center' }}>—</td>}
                    {visibleColumns.send && <td style={{ textAlign: 'center' }}>—</td>}
                    {visibleColumns.actions && (
                      <td style={{ textAlign: 'center' }}>
                        <button className="action-icon-subtle" onClick={() => onEditInvoice && onEditInvoice(tmpl)} title="Edit Template">
                          <Edit2 size={13} />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer & Pagination — only shown when there are many invoices */}
        {(sortedInvoices.length > 20 || sortedInvoices.length > pageSize) && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.5rem', fontSize: '11.5px', color: 'hsl(var(--text-secondary))' }}>
            <div>
              1–{sortedInvoices.length} {lang === 'pl' ? 'z' : 'of'} {sortedInvoices.length}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span>{t('onPage', lang)}:</span>
              <select 
                className="form-input" 
                style={{ width: '70px', padding: '0.15rem 0.35rem', minHeight: 'auto', fontSize: '11.5px', margin: 0 }} 
                value={pageSize}
                onChange={(e) => {
                  const nextSize = Number(e.target.value);
                  setPageSize(nextSize);
                  persistUiPrefs({ pageSize: nextSize });
                }}
              >
                <option value="10">10</option>
                <option value="20">20</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </select>
            </div>
          </div>
        )}
      </>
    )}

      </div>

      {/* PORTAL: Unified System Confirmation Modal (replaces native browser confirm) */}
      {confirmModal && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setConfirmModal(null)}>
          <div
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '420px', padding: '1.4rem', display: 'flex', flexDirection: 'column', gap: '1rem', borderRadius: 'var(--radius-md)' }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                {confirmModal.title}
              </h3>
              <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.84rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
                {confirmModal.message}
              </p>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem', paddingTop: '0.35rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmModal(null)}>
                {lang === 'pl' ? 'Anuluj' : 'Cancel'}
              </button>
              <button
                type="button"
                className={confirmModal.danger ? 'btn btn-danger' : 'btn btn-primary'}
                onClick={() => {
                  const fn = confirmModal.onConfirm;
                  setConfirmModal(null);
                  fn?.();
                }}
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* PORTAL: Per-Row Issue (+) Menu (New Invoice for Buyer / Issue Korekta) */}
      {issueRowMenu && typeof document !== 'undefined' && createPortal(
        <>
          <div
            style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 99998 }}
            onClick={() => setIssueRowMenu(null)}
          />
          <div
            className="portal-action-menu"
            style={{
              top: issueRowMenu.top,
              left: issueRowMenu.left,
              minWidth: '185px',
              zIndex: 99999
            }}
            onMouseLeave={() => setIssueRowMenu(null)}
          >
            <button
              type="button"
              className="dropdown-item-compact"
              onClick={() => {
                const targetInv = issueRowMenu.inv;
                setIssueRowMenu(null);
                onIssueForBuyer?.(targetInv.buyer);
              }}
            >
              <Plus size={13} style={{ color: 'hsl(var(--accent-primary))' }} />
              {lang === 'pl' ? 'Nowa faktura (ten klient)' : 'New Invoice (this buyer)'}
            </button>
            <button
              type="button"
              className="dropdown-item-compact"
              onClick={() => {
                const targetInv = issueRowMenu.inv;
                setIssueRowMenu(null);
                onIssueCorrectiveInvoice?.(targetInv);
              }}
            >
              <Edit2 size={13} style={{ color: 'hsl(var(--accent-warning))' }} />
              {lang === 'pl' ? 'Wystaw korektę (KOR)' : 'Issue Korekta (KOR)'}
            </button>
          </div>
        </>,
        document.body
      )}

      {/* PORTAL: 3-Dots Action Dropdown Menu (Guaranteed to be above window edge & unclipped) */}
      {dropdownOpenInvoice && typeof document !== 'undefined' && createPortal(
        <>
          <div 
            style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 99998 }} 
            onClick={() => setDropdownOpenInvoice(null)} 
          />
          <div 
            className="portal-action-menu" 
            style={{ 
              top: `${dropdownPosition.top}px`, 
              left: `${dropdownPosition.left}px` 
            }}
          >
            {!isInvoiceInKsef(dropdownOpenInvoice) ? (
              <button
                className="dropdown-item-compact"
                onClick={() => { onSendToKsef?.(dropdownOpenInvoice.invoiceNumber); setDropdownOpenInvoice(null); }}
              >
                <Send size={13} style={{ color: 'hsl(var(--accent-info))' }} /> Send to KSeF
              </button>
            ) : (
              <button
                className="dropdown-item-compact"
                onClick={() => { onIssueCorrectiveInvoice?.(dropdownOpenInvoice); setDropdownOpenInvoice(null); }}
              >
                <Plus size={13} style={{ color: 'hsl(var(--accent-warning))' }} /> Issue Korekta
              </button>
            )}
            <button 
              className="dropdown-item-compact" 
              onClick={() => { handleDownloadKsefXml(dropdownOpenInvoice); setDropdownOpenInvoice(null); }}
            >
              <FileSpreadsheet size={13} /> Download KSeF XML
            </button>
            <button 
              className="dropdown-item-compact" 
              onClick={() => { setHistoryModalInvoice(dropdownOpenInvoice); setDropdownOpenInvoice(null); }}
            >
              <Clock size={13} /> History log
            </button>
            {dropdownOpenInvoice.isRecurring && (
              <button
                className="dropdown-item-compact"
                onClick={() => handleToggleRecurring(dropdownOpenInvoice)}
                style={{ borderTop: '1px solid hsl(var(--border-color) / 0.5)' }}
              >
                <RefreshCw size={13} style={{ color: dropdownOpenInvoice.recurringConfig?.active !== false ? "hsl(var(--accent-danger))" : "hsl(var(--accent-success))" }} />
                {dropdownOpenInvoice.recurringConfig?.active !== false ? (lang === "pl" ? "Wstrzymaj cykl" : "Pause Cyclic Schedule") : (lang === "pl" ? "Wznów cykl" : "Resume Cyclic Schedule")}
              </button>
            )}
            {!(dropdownOpenInvoice.ksefStatus === 'sent' || dropdownOpenInvoice.isSendKsef) && !dropdownOpenInvoice.isPaid && (
              <button 
                className="dropdown-item-compact" 
                onClick={() => {
                  const targetNum = dropdownOpenInvoice.invoiceNumber;
                  setDropdownOpenInvoice(null);
                  setConfirmModal({
                    title: lang === 'pl' ? 'Usunąć fakturę?' : 'Delete invoice?',
                    message: lang === 'pl'
                      ? `Czy na pewno chcesz usunąć fakturę ${targetNum}?`
                      : `Are you sure you want to delete invoice ${targetNum}?`,
                    confirmLabel: lang === 'pl' ? 'Usuń' : 'Delete',
                    danger: true,
                    onConfirm: () => onDeleteInvoice?.(targetNum)
                  });
                }}
                style={{ color: 'hsl(var(--accent-danger))', borderTop: '1px solid hsl(var(--border-color) / 0.5)' }}
              >
                <Trash2 size={13} /> Delete Invoice
              </button>
            )}
          </div>
        </>,
        document.body
      )}

      {/* MODAL 1: Invoice History Log */}
      {historyModalInvoice && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setHistoryModalInvoice(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: '540px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Clock size={16} /> History Log — Invoice {historyModalInvoice.invoiceNumber}
              </h3>
              <button onClick={() => setHistoryModalInvoice(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}>
                <X size={18} />
              </button>
            </div>
            
            <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '380px', overflowY: 'auto' }}>
              {(!historyModalInvoice.history || historyModalInvoice.history.length === 0) ? (
                <div style={{ color: 'hsl(var(--text-muted))', textAlign: 'center', padding: '1.5rem', fontSize: '12px' }}>
                  No logged history events for this invoice yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', borderLeft: '2px solid hsl(var(--border-color))', paddingLeft: '1rem', marginLeft: '0.5rem' }}>
                  {historyModalInvoice.history.map((log, idx) => (
                    <div key={idx} style={{ position: 'relative' }}>
                      <div style={{ 
                        position: 'absolute', 
                        left: '-21px', 
                        top: '3px', 
                        width: '8px', 
                        height: '8px', 
                        borderRadius: '50%', 
                        backgroundColor: 'hsl(var(--accent-primary))',
                        border: '2px solid hsl(var(--bg-surface))'
                      }} />
                      <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-secondary))', fontWeight: 600 }}>{log.date}</div>
                      <div style={{ fontSize: '0.82rem', color: 'hsl(var(--text-primary))', marginTop: '0.1rem' }}>{log.action}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ padding: '0.75rem 1rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', display: 'flex', justifyContent: 'flex-end', backgroundColor: 'hsla(var(--bg-panel) / 0.2)' }}>
              <button className="btn btn-secondary" style={{ fontSize: '12px', padding: '0.35rem 0.75rem' }} onClick={() => setHistoryModalInvoice(null)}>Close</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 2: Interactive PDF Preview Inspector */}
      <DocumentViewer
        open={Boolean(previewModalInvoice)}
        onClose={() => setPreviewModalInvoice(null)}
        title={lang === 'pl' ? 'Faktury sprzedaży' : 'Sales invoices'}
        periods={buildMonthPeriods(invoices, (inv) => inv.saleDate || inv.issueDate, lang)}
        period={docMonthKey(previewModalInvoice?.saleDate || previewModalInvoice?.issueDate)}
        onPeriodChange={(m) => {
          const first = [...invoices]
            .filter(inv => docMonthKey(inv.saleDate || inv.issueDate) === m)
            .sort((x, y) => String(x.issueDate).localeCompare(String(y.issueDate)))[0];
          if (first) setPreviewModalInvoice(first);
        }}
        items={(() => {
          const m = docMonthKey(previewModalInvoice?.saleDate || previewModalInvoice?.issueDate);
          const list = [...invoices]
            .filter(inv => docMonthKey(inv.saleDate || inv.issueDate) === m)
            .sort((x, y) => String(x.issueDate).localeCompare(String(y.issueDate)));
          return list.map(inv => ({
            key: inv.invoiceNumber,
            title: inv.invoiceNumber,
            subtitle: inv.buyer?.name || inv.buyerName || '',
            amount: formatPLN(inv.summaryPln?.gross ?? inv.summary?.gross ?? 0),
            date: inv.issueDate,
            status: docPaymentStatus(inv, lang),
            doc: inv
          }));
        })()}
        activeKey={previewModalInvoice?.invoiceNumber}
        onSelect={(k) => {
          const inv = invoices.find(x => x.invoiceNumber === k);
          if (inv) setPreviewModalInvoice(inv);
        }}
        settings={settings}
        lang={lang}
        details={previewModalInvoice ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div>
                  <h4 style={{ margin: '0 0 0.4rem 0', textTransform: 'uppercase', fontSize: '0.7rem', letterSpacing: '0.05em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>
                    {lang === 'pl' ? 'Szczegóły dokumentu' : 'Document Details'}
                  </h4>
                  <div style={{ fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    <div><strong>{lang === 'pl' ? 'Numer:' : 'Number:'}</strong> {previewModalInvoice.invoiceNumber}</div>
                    {(previewModalInvoice.ksefNumber || previewModalInvoice.ksefReferenceNumber) && (
                      <div style={{ wordBreak: 'break-all' }}>
                        <strong>Numer KSeF:</strong> <span style={{ fontFamily: 'monospace', fontSize: '0.78rem', color: '#2563eb' }}>{previewModalInvoice.ksefNumber || previewModalInvoice.ksefReferenceNumber}</span>
                      </div>
                    )}
                    <div><strong>Status:</strong> {previewModalInvoice.isPaid ? (lang === 'pl' ? 'Opłacona' : 'Paid') : (lang === 'pl' ? 'Do zapłaty' : 'Unpaid')}</div>
                    <div><strong>KSeF Status:</strong> {previewModalInvoice.ksefStatus === 'pending_confirmation'
                      ? (lang === 'pl' ? 'Przesłana — oczekuje na numer KSeF' : 'Submitted — awaiting KSeF number')
                      : (previewModalInvoice.ksefStatus === 'sent' || previewModalInvoice.isSendKsef ? (lang === 'pl' ? 'Wysłana do KSeF' : 'Sent') : (lang === 'pl' ? 'Szkic roboczy' : 'Draft'))}</div>
                    {previewModalInvoice.ksefNumber && (
                      <div style={{ marginTop: '0.35rem' }}>
                        <button type="button" className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                          disabled={ksefVerify?.loading}
                          onClick={() => handleVerifyInKsef(previewModalInvoice.ksefNumber)}>
                          {ksefVerify?.loading && ksefVerify.ksefNumber === previewModalInvoice.ksefNumber
                            ? (lang === 'pl' ? 'Sprawdzanie w KSeF…' : 'Checking KSeF…')
                            : (lang === 'pl' ? 'Sprawdź w KSeF' : 'Verify in KSeF')}
                        </button>
                        {previewModalInvoice.ksefSessionRef && (
                          <button type="button" className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem', marginLeft: '0.4rem' }}
                            onClick={() => handleDownloadUpo(previewModalInvoice)}>
                            {lang === 'pl' ? 'Pobierz UPO' : 'Download UPO'}
                          </button>
                        )}
                        {ksefVerify?.ksefNumber === previewModalInvoice.ksefNumber && !ksefVerify.loading && (
                          <div style={{ marginTop: '0.35rem', fontSize: '0.75rem', lineHeight: 1.4 }}>
                            {ksefVerify.error && <span style={{ color: '#dc2626' }}>{ksefVerify.error}</span>}
                            {ksefVerify.result && (
                              <>
                                <div style={{ fontWeight: 700, color: ksefVerify.result.verified ? '#16a34a' : '#dc2626' }}>
                                  {ksefVerify.result.verified
                                    ? (lang === 'pl' ? '✓ Faktura zgodna z KSeF (MF)' : '✓ Matches the invoice stored in KSeF (MF)')
                                    : (lang === 'pl' ? '✗ Niezgodność z KSeF' : '✗ Differs from KSeF')}
                                </div>
                                <div>{lang === 'pl' ? 'Skrót pliku (hash)' : 'File hash'}: {ksefVerify.result.checks.hashMatches === null ? '—' : (ksefVerify.result.checks.hashMatches ? '✓' : '✗')}
                                  {' · '}{lang === 'pl' ? 'Numer' : 'Number'}: {ksefVerify.result.checks.invoiceNumberMatches === null ? '—' : (ksefVerify.result.checks.invoiceNumberMatches ? '✓' : '✗')}
                                  {' · '}{lang === 'pl' ? 'Brutto' : 'Gross'}: {ksefVerify.result.checks.grossMatches === null ? '—' : (ksefVerify.result.checks.grossMatches ? '✓' : '✗')}</div>
                                {ksefVerify.result.officialQrUrl && (
                                  <a href={ksefVerify.result.officialQrUrl} target="_blank" rel="noopener noreferrer">
                                    {lang === 'pl' ? 'Otwórz weryfikację MF (KOD I)' : 'Open MF verification page (KOD I)'}
                                  </a>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <h4 style={{ margin: '0 0 0.4rem 0', textTransform: 'uppercase', fontSize: '0.7rem', letterSpacing: '0.05em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>
                    {lang === 'pl' ? 'Daty' : 'Dates'}
                  </h4>
                  <div style={{ fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}><Calendar size={12} /> <strong>{lang === 'pl' ? 'Wystawiono:' : 'Issued:'}</strong> {formatDate(previewModalInvoice.issueDate)}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}><Calendar size={12} /> <strong>{lang === 'pl' ? 'Data sprzedaży:' : 'Sale Date:'}</strong> {formatDate(previewModalInvoice.saleDate || previewModalInvoice.issueDate)}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}><Calendar size={12} /> <strong>{lang === 'pl' ? 'Termin płatności:' : 'Due Date:'}</strong> {formatDate(previewModalInvoice.dueDate || previewModalInvoice.issueDate)}</div>
                  </div>
                </div>

                <div>
                  <h4 style={{ margin: '0 0 0.4rem 0', textTransform: 'uppercase', fontSize: '0.7rem', letterSpacing: '0.05em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>
                    {lang === 'pl' ? 'Kontrahent (Nabywca)' : 'Recipient (Buyer)'}
                  </h4>
                  <div style={{ fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                    <div><strong>{lang === 'pl' ? 'Nazwa:' : 'Name:'}</strong> {previewModalInvoice.buyer?.name}</div>
                    {previewModalInvoice.buyer && (
                      <div><strong>NIP:</strong> <span style={{ fontFamily: 'monospace', color: '#2563eb' }}>{formatBuyerTaxId(previewModalInvoice.buyer) || previewModalInvoice.buyer.nip}</span></div>
                    )}
                    {previewModalInvoice.buyer?.email && <div><strong>Email:</strong> {previewModalInvoice.buyer.email}</div>}
                  </div>
                </div>

                {/* NBP Currency Conversion Details Card matching screenshot requirement */}
                {previewModalInvoice.currency && previewModalInvoice.currency !== 'PLN' && (
                  <div>
                    <h4 style={{ margin: '0 0 0.4rem 0', textTransform: 'uppercase', fontSize: '0.7rem', letterSpacing: '0.05em', color: '#1d4ed8', fontWeight: 700 }}>
                      {lang === 'pl' ? 'Przeliczenie walutowe NBP' : 'NBP Currency Conversion'}
                    </h4>
                    <div style={{
                      fontSize: '0.82rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.35rem',
                      backgroundColor: '#eff6ff',
                      padding: '0.75rem',
                      borderRadius: '8px',
                      border: '1px solid #bfdbfe',
                      color: '#0f172a'
                    }}>
                      <div>
                        <span style={{ color: '#64748b' }}>{lang === 'pl' ? 'Waluta faktury:' : 'Invoice Currency:'} </span>
                        <strong>{previewModalInvoice.currency}</strong>
                      </div>
                      <div>
                        <span style={{ color: '#64748b' }}>{lang === 'pl' ? 'Tabela NBP:' : 'NBP Table:'} </span>
                        <strong>{previewModalInvoice.exchangeRateTable || previewModalInvoice.nbpTable || (lang === 'pl' ? 'Tabela A NBP z dnia roboczego poprzedzającego' : 'Table A NBP')}</strong>
                      </div>
                      <div>
                        <span style={{ color: '#64748b' }}>{lang === 'pl' ? 'Data kursu:' : 'Rate Date:'} </span>
                        <strong>{formatDate(previewModalInvoice.exchangeRateDate || previewModalInvoice.exchangeDate || previewModalInvoice.saleDate || previewModalInvoice.issueDate)}</strong>
                      </div>
                      <div style={{ color: '#1d4ed8', fontWeight: 700, fontSize: '0.92rem', marginTop: '0.2rem', paddingTop: '0.3rem', borderTop: '1px dashed #bfdbfe' }}>
                        1 {previewModalInvoice.currency} = {Number(previewModalInvoice.exchangeRate || (previewModalInvoice.summaryPln?.gross && previewModalInvoice.summary?.gross ? (previewModalInvoice.summaryPln.gross / previewModalInvoice.summary.gross) : 1)).toFixed(4)} PLN
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.1rem' }}>
                        {formatPolishAmount(previewModalInvoice.summary?.gross)} {previewModalInvoice.currency} × {Number(previewModalInvoice.exchangeRate || 1).toFixed(4)} = <strong>{formatPLN(previewModalInvoice.summaryPln?.gross || previewModalInvoice.summary?.gross)}</strong>
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <h4 style={{ margin: '0 0 0.4rem 0', textTransform: 'uppercase', fontSize: '0.7rem', letterSpacing: '0.05em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>
                    {lang === 'pl' ? 'Kwoty' : 'Amounts'}
                  </h4>
                  <div style={{ fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Net:</span>
                      <strong>{formatPolishAmount(previewModalInvoice.summary?.net)} {previewModalInvoice.currency || 'PLN'}</strong>
                    </div>
                    {previewModalInvoice.currency && previewModalInvoice.currency !== 'PLN' && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '0.76rem' }}>
                        <span>Net (PLN):</span>
                        <span>{formatPLN(previewModalInvoice.summaryPln?.net)}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>VAT:</span>
                      <strong>{formatPolishAmount(previewModalInvoice.summary?.vat)} {previewModalInvoice.currency || 'PLN'}</strong>
                    </div>
                    {previewModalInvoice.currency && previewModalInvoice.currency !== 'PLN' && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: '0.76rem' }}>
                        <span>VAT (PLN):</span>
                        <span>{formatPLN(previewModalInvoice.summaryPln?.vat)}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'hsl(var(--accent-primary))' }}>
                      <span>Gross:</span>
                      <strong style={{ fontSize: '0.92rem' }}>{formatPolishAmount(previewModalInvoice.summary?.gross)} {previewModalInvoice.currency || 'PLN'}</strong>
                    </div>
                    {previewModalInvoice.currency && previewModalInvoice.currency !== 'PLN' && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#1d4ed8', fontWeight: 600, fontSize: '0.78rem' }}>
                        <span>Gross (PLN):</span>
                        <span>{formatPLN(previewModalInvoice.summaryPln?.gross)}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <button className="btn btn-secondary" style={{ fontSize: '12px' }} onClick={() => handleDownloadPdf(previewModalInvoice)}>
                    <Download size={13} /> {lang === 'pl' ? 'Pobierz PDF' : 'Download PDF'}
                  </button>
                  <button className="btn btn-secondary" style={{ fontSize: '12px' }} onClick={() => triggerSendInvoice(previewModalInvoice)}>
                    <Mail size={13} /> {lang === 'pl' ? 'Wyślij e-mailem' : 'Email Document'}
                  </button>
                </div>
          </div>
        ) : null}
      />

      {/* MODAL 3: Mark as paid */}
      {demandMenu && typeof document !== 'undefined' && createPortal(
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 99998 }}
          onClick={() => setDemandMenu(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: demandMenu.top,
              left: demandMenu.left,
              minWidth: '160px',
              padding: '0.35rem',
              borderRadius: '10px',
              backgroundColor: 'hsl(var(--bg-surface))',
              border: '1px solid hsla(var(--text-primary) / 0.14)',
              boxShadow: '0 14px 32px rgba(0,0,0,0.45)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.2rem'
            }}
          >
            {[
              { l: 'pl', d: 7, text: 'Polski (7 dni)' },
              { l: 'pl', d: 14, text: 'Polski (14 dni)' },
              { l: 'en', d: 7, text: 'English (7 days)' },
              { l: 'en', d: 14, text: 'English (14 days)' }
            ].map((opt) => (
              <button
                key={`${opt.l}-${opt.d}`}
                type="button"
                onClick={() => {
                  const targetInv = demandMenu.inv;
                  setDemandMenu(null);
                  const docTitle = opt.l === 'en'
                    ? `Pre-Litigation Payment Demand - ${targetInv.invoiceNumber || ''}`
                    : `Przedsądowe Wezwanie do Zapłaty - ${targetInv.invoiceNumber || ''}`;
                  generateBusinessDocumentPdf(
                    docTitle,
                    buildOverduePaymentDemandText(targetInv, settings, opt.l, opt.d),
                    settings,
                    `${opt.l === 'en' ? 'demand_EN' : 'wezwanie_PL'}_${targetInv.invoiceNumber || 'faktura'}.pdf`
                  );
                }}
                style={{
                  textAlign: 'left',
                  padding: '0.38rem 0.65rem',
                  borderRadius: '6px',
                  border: 'none',
                  background: 'transparent',
                  color: 'hsl(var(--text-primary))',
                  fontSize: '0.78rem',
                  fontWeight: 500,
                  cursor: 'pointer'
                }}
              >
                {opt.text}
              </button>
            ))}
          </div>
        </div>,
        document.body
      )}
      {paymentModalInvoice && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setPaymentModalInvoice(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: '580px', padding: '1.25rem', backgroundColor: 'hsl(var(--bg-panel))' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.65rem', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                {lang === 'pl' ? 'Płatność za fakturę' : 'Payment for the invoice'}
              </h3>
              <button onClick={() => setPaymentModalInvoice(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'hsl(var(--text-secondary))' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.9rem' }}>
                <span>{lang === 'pl' ? 'Faktura nr' : 'Invoice No.'}: <strong>{paymentModalInvoice.invoiceNumber}</strong></span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="form-group" style={{ position: 'relative' }}>
                  <label className="form-label" style={{ display: 'block', marginBottom: '0.3rem', fontSize: '0.8rem' }}>
                    {lang === 'pl' ? 'Data wpłaty' : 'Date of deposit'} <span style={{ color: 'hsl(var(--accent-danger))' }}>*</span>
                  </label>
                  <div style={{ display: 'flex', gap: '0.4rem', position: 'relative' }}>
                    <input
                      type="text"
                      className="form-input"
                      value={depositDate}
                      onChange={e => setDepositDate(e.target.value)}
                      placeholder="DD-MM-YYYY"
                      required
                      style={{ flexGrow: 1, fontSize: '12px' }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0 0.6rem', display: 'flex', alignItems: 'center', justifyContent: 'center', height: '34px' }}
                      onClick={() => {
                        if (invoiceDateInputRef.current) {
                          try { invoiceDateInputRef.current.showPicker(); } catch { invoiceDateInputRef.current.focus(); }
                        }
                      }}
                      title="Open calendar picker"
                    >
                      <Calendar size={16} />
                    </button>
                    <input
                      type="date"
                      ref={invoiceDateInputRef}
                      style={{ position: 'absolute', width: 0, height: 0, opacity: 0, pointerEvents: 'none', right: 0, bottom: 0 }}
                      value={normalizeDateToYmd(depositDate)}
                      onChange={e => {
                        if (e.target.value) {
                          const parts = e.target.value.split('-');
                          if (parts.length === 3) {
                            setDepositDate(`${parts[2]}-${parts[1]}-${parts[0]}`);
                          }
                        }
                      }}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ display: 'block', marginBottom: '0.3rem', fontSize: '0.8rem' }}>
                    {lang === 'pl' ? 'Kwota wpłaty' : 'Deposit amount'} <span style={{ color: 'hsl(var(--accent-danger))' }}>*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="form-input"
                    value={depositAmount}
                    onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang, onReject: (msg) => toast.warning(msg) })}
                    onChange={e => setDepositAmount(sanitizeDecimalInput(e.target.value, { allowNegative: false, maxDecimals: 2, lang, onReject: (msg) => toast.warning(msg) }))}
                    required
                    style={{ fontSize: '12px' }}
                  />
                </div>
              </div>

              <div style={{ fontSize: '0.85rem', color: 'hsl(var(--text-primary))' }}>
                {lang === 'pl' ? 'Dotychczasowe wpłaty' : 'Previous deposits'}: <strong>{formatPolishAmount(getInvoicePaidTotal(paymentModalInvoice))} {paymentModalInvoice.currency || 'PLN'}</strong>
              </div>

              <details style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
                <summary style={{ cursor: 'pointer', color: 'hsl(var(--accent-info))' }}>
                  {lang === 'pl' ? 'Podgląd podziękowania' : 'Preview thank-you email'}
                </summary>
                <EmailPreview
                  email={buildInvoiceEmail('thankyou', paymentModalInvoice, settings, { amount: parseStrictNumber(depositAmount, { allowNegative: false }).value || 0 })}
                  lang={recipientLang ? recipientLang(paymentModalInvoice) : null}
                  to={paymentModalInvoice.buyer?.email}
                />
              </details>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.75rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '0.75rem' }}>
                <button className="btn btn-secondary" style={{ fontSize: '12px' }} onClick={() => setPaymentModalInvoice(null)}>
                  {lang === 'pl' ? 'Anuluj' : 'Cancel'}
                </button>
                <button className="btn btn-secondary" style={{ fontSize: '12px', color: 'hsl(var(--accent-info))' }} onClick={() => handleRegisterPayment(true)}>
                  {lang === 'pl' ? 'Dodaj wpłatę i wyślij podziękowanie' : 'Add payment and send thank-you'}
                </button>
                <button className="btn btn-primary" style={{ fontSize: '12px' }} onClick={() => handleRegisterPayment(false)}>
                  {lang === 'pl' ? 'Dodaj wpłatę' : 'Add payment'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}

