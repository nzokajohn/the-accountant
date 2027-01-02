import React, { useState, useEffect } from 'react';
import DocumentViewer from './DocumentViewer';
import { useEscapeKey } from '../utils/useEscapeKey';
import { buildMonthPeriods, docMonthKey, docPaymentStatus } from '../utils/docPeriods';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { FileText, CheckCircle, Trash2, AlertTriangle, ArrowLeft, Check, ChevronLeft, ChevronRight, Search, Clock, X, Calendar, CheckCircle2, Plus, Maximize2, Minimize2, MoreVertical, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';

import { normalizeDateToYmd } from '../utils/accountantExport';
import { explainBookkeepingStatus } from '../utils/handoffPreflight';
import { formatIBAN } from '../utils/validation';
import { formatKsefReferenceNumber } from '../utils/ksefUtils';
import { API_BASE_URL } from '../utils/config';
import { isSellerPrepaid, upsertPrepaidSeller, removePrepaidSeller, getSellerIdentity } from '../utils/prepaidSellers';
import { getWarsawDateParts } from '../utils/taxBaseline';
import { defaultVehicleDeduction } from '../utils/taxCalculator';
import { getCanonicalPaymentKey } from '../utils/paymentKeys';
import { sortExpensesList } from '../utils/invoiceSort';
import { guardNumericKeyDown, sanitizeDecimalInput, validateExpenseAmounts } from '../utils/inputValidation';
import { withViewTransition } from '../utils/viewTransition';
import { formatPLN } from '../utils/formatMoney';


export default function ExpenseTracker({ 
  expenses, 
  navigationTarget,
  onAddExpense, 
  onDeleteExpense, 
  onUpdateExpenseCategory,
  onUpdateExpense,
  onToggleExpensePayment,
  onSaveSettings,
  onSync: _onSync,
  currentUser: _currentUser,
  settings,
  isOnline: _isOnline = true,
  themeToggle,
  clientAccountant = null,
  clientClosing = null
}) {
  const lang = settings?.language || 'en';
  const [parsedData, setParsedData] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortColumn, setSortColumn] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('expense_tracker_sort_prefs_v1') || '{}');
      return saved.sortColumn || 'issueDate';
    } catch { return 'issueDate'; }
  });
  const [sortDirection, setSortDirection] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('expense_tracker_sort_prefs_v1') || '{}');
      return saved.sortDirection === 'asc' ? 'asc' : 'desc';
    } catch { return 'desc'; }
  });
  const persistExpenseSort = (col, dir) => {
    setSortColumn(col);
    setSortDirection(dir);
    try { localStorage.setItem('expense_tracker_sort_prefs_v1', JSON.stringify({ sortColumn: col, sortDirection: dir })); } catch {}
  };
  const handleExpenseSort = (columnKey) => {
    const nextDir = sortColumn === columnKey
      ? (sortDirection === 'asc' ? 'desc' : 'asc')
      : (['issueDate', 'gross', 'net', 'vat', 'payment', 'ksef'].includes(columnKey) ? 'desc' : 'asc');
    persistExpenseSort(columnKey, nextDir);
  };
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [showScannerDropdown, setShowScannerDropdown] = useState(false);
  const [markSellerPrepaidInput, setMarkSellerPrepaidInput] = useState(false);

  const createEmptyManualExpense = () => {
    const today = getWarsawDateParts(new Date()).ymd;
    return {
      sellerName: '',
      sellerNip: '',
      sellerCountry: 'PL',
      sellerAddress: '',
      buyerName: settings?.companyName || '',
      buyerNip: settings?.nip || '',
      buyerAddress: [settings?.street, settings?.postalCode, settings?.city].filter(Boolean).join(', '),
      invoiceNumber: '',
      issueDate: today,
      saleDate: today,
      dueDate: today,
      netAmount: '',
      vatAmount: '',
      grossAmount: '',
      originalNet: '',
      originalVat: '',
      originalGross: '',
      exchangeRate: 1,
      vatRate: 23,
      currency: 'PLN',
      category: 'Other',
      description: '',
      items: [],
      bankAccount: '',
      isPaid: true,
      paidAmount: 0,
      paymentMethod: 'transfer',
      splitPayment: false,
      cashAccounting: false,
      reverseCharge: false,
      filename: ''
    };
  };

  const openEntryPanel = () => {
    setShowScannerDropdown(true);
    setParsedData(prev => prev || createEmptyManualExpense());
    setTimeout(() => {
      const el = document.getElementById('expense-scanner-card');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 80);
  };

  // Detail View State
  const [selectedExpenseIndex, setSelectedExpenseIndex] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [, setActionsOpen] = useState(false);
  
  // Inline Preview State
  const [selectedPreviewExpense, setSelectedPreviewExpense] = useState(null);

  // Payment Modal State
  const [paymentModalExpense, setPaymentModalExpense] = useState(null);
  const [paymentDateInput, setPaymentDateInput] = useState('');
  const [paidAmountInput, setPaidAmountInput] = useState('');

  // Bulk Selection State for Cost Invoices
  const [selectedExpenses, setSelectedExpenses] = useState({});
  const [bulkChangesDropdownOpen, setBulkChangesDropdownOpen] = useState(false);
  const [isExpandedView, setIsExpandedView] = useState(() => {
    try { return localStorage.getItem('cost_table_density') !== 'compact'; } catch { return true; }
  });
  const toggleTableDensity = () => {
    setIsExpandedView(prev => {
      const next = !prev;
      try { localStorage.setItem('cost_table_density', next ? 'expanded' : 'compact'); } catch {}
      return next;
    });
  };

  const getExpUniqueKey = (exp, idx) => {
    return exp.id || exp.filename || exp.ksef_ref || exp.ksefNumber || `${exp.sellerName || ''}_${exp.invoiceNumber || ''}_${exp.issueDate || idx}`;
  };

  const handleBulkSelectAll = (e) => {
    if (e.target.checked) {
      const next = {};
      sortedExpenses.forEach((exp, idx) => {
        next[getExpUniqueKey(exp, idx)] = true;
      });
      setSelectedExpenses(next);
    } else {
      setSelectedExpenses({});
    }
  };

  const handleBulkSelectRow = (key, checked) => {
    setSelectedExpenses(prev => {
      const next = { ...prev };
      if (checked) next[key] = true;
      else delete next[key];
      return next;
    });
  };

  const handleBulkMarkPaid = (isPaid) => {
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const y = now.getFullYear();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const timestamp = `${d}-${m}-${y} ${hh}:${mm}:${ss}`;
    const defaultYmd = `${y}-${m}-${d}`;

    let updatedCount = 0;
    let skippedCount = 0;

    const selectedKeys = Object.keys(selectedExpenses);
    if (selectedKeys.length === 0) return;

    selectedKeys.forEach(key => {
      const exp = sortedExpenses.find((e, idx) => getExpUniqueKey(e, idx) === key)
        || expenses.find((e, idx) => getExpUniqueKey(e, idx) === key);
      if (!exp) return;
      const originalIdx = expenses.indexOf(exp);
      if (originalIdx === -1) return;

      const isAlreadyPaid = Boolean(
        exp.isPaid || 
        exp.paymentStatus === 'paid' || 
        (exp.paidAmount && Number(exp.paidAmount) >= Number(exp.grossAmount || exp.originalGross || 0)) ||
        (exp.paymentDate && String(exp.paymentDate).trim() !== '')
      );

      if (isPaid) {
        // Skip already paid cost invoices to preserve existing payment date and data!
        if (isAlreadyPaid) {
          skippedCount++;
          return;
        }

        const gross = Number(exp.grossAmount || exp.originalGross || exp.summary?.gross || 0);
        const updated = {
          ...exp,
          isPaid: true,
          paymentDate: defaultYmd,
          paymentTimestamp: timestamp,
          paymentSource: 'manual',
          paidAmount: gross
        };

        if (onUpdateExpense) {
          onUpdateExpense(originalIdx, updated);
        } else if (onToggleExpensePayment) {
          onToggleExpensePayment(exp, {
            isPaid: true,
            paymentDate: defaultYmd,
            paymentTimestamp: timestamp,
            paidAmount: gross
          });
        }
        updatedCount++;
      } else {
        // Mark as unpaid (skip invoices already marked paid in KSeF XML)
        if (isAlreadyPaid && exp.paymentSource !== 'ksef') {
          if (onUpdateExpense) {
            onUpdateExpense(originalIdx, {
              ...exp,
              isPaid: false,
              paymentDate: null,
              paymentTimestamp: null,
              paidAmount: 0
            });
          } else if (onToggleExpensePayment) {
            onToggleExpensePayment(exp, {
              isPaid: false,
              paymentDate: null,
              paymentTimestamp: null,
              paidAmount: 0
            });
          }
          updatedCount++;
        } else {
          skippedCount++;
        }
      }
    });

    if (isPaid) {
      if (updatedCount > 0 && skippedCount > 0) {
        toast.success(lang === 'pl' ? `Oznaczono koszty jako opłacone: ${updatedCount}. Pominięto już opłacone: ${skippedCount}.` : `Marked ${updatedCount} cost invoices as paid. Skipped ${skippedCount} already paid.`);
      } else if (updatedCount > 0) {
        toast.success(lang === 'pl' ? `Oznaczono koszty jako opłacone: ${updatedCount}.` : `Marked ${updatedCount} cost invoices as paid.`);
      } else if (skippedCount > 0) {
        toast.info(lang === 'pl' ? `Wszystkie wybrane koszty (${skippedCount}) były już opłacone — zachowano istniejące dane płatności.` : `All selected cost invoices (${skippedCount}) were already paid — preserved existing payment data.`);
      }
    } else {
      if (updatedCount > 0) {
        toast.success(lang === 'pl' ? `Oznaczono koszty jako nieopłacone: ${updatedCount}.` : `Marked ${updatedCount} cost invoices as unpaid.`);
      } else if (skippedCount > 0) {
        toast.info(lang === 'pl' ? `Pominięto koszty (${skippedCount}) — nieopłacone lub zablokowane statusem KSeF.` : `Skipped ${skippedCount} cost invoices — already unpaid or KSeF-settled.`);
      }
    }

    setBulkChangesDropdownOpen(false);
    setSelectedExpenses({});
  };

  // One transfer for several KSeF invoices of the same seller: MF collective identifier as the transfer title.
  const handleBulkCollectiveIdentifier = async () => {
    const pl = lang === 'pl';
    const picked = Object.keys(selectedExpenses)
      .map(key => sortedExpenses.find((e, idx) => getExpUniqueKey(e, idx) === key))
      .filter(Boolean);
    const ksefNumbers = [...new Set(picked.map(formatKsefReferenceNumber).filter(Boolean))];
    setBulkChangesDropdownOpen(false);
    if (ksefNumbers.length !== picked.length || ksefNumbers.length < 2) {
      toast.error(pl ? 'Zaznacz co najmniej dwie faktury z numerem KSeF.' : 'Select at least two invoices that have a KSeF number.');
      return;
    }
    if (new Set(ksefNumbers.map(n => n.slice(0, 10))).size > 1) {
      toast.error(pl ? 'Identyfikator zbiorczy obejmuje faktury jednego sprzedawcy.' : 'A collective identifier covers invoices from one seller only.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/ksef/collective-identifier`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-User-Username': localStorage.getItem('username') || '' },
        body: JSON.stringify({ ksefNumbers })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.collectiveIdentifier) {
        toast.error(data.error === 'no_ksef_auth'
          ? (pl ? 'Połącz KSeF w Ustawieniach, aby wygenerować identyfikator zbiorczy.' : 'Connect KSeF in Settings to generate a collective identifier.')
          : (pl ? `KSeF nie wygenerował identyfikatora zbiorczego. ${data.detail || ''}` : `KSeF did not generate a collective identifier. ${data.detail || ''}`));
        return;
      }
      try { await navigator.clipboard.writeText(data.collectiveIdentifier); } catch {}
      toast.success(pl
        ? `Identyfikator zbiorczy (${ksefNumbers.length} faktur): ${data.collectiveIdentifier} — skopiowano, wklej w tytule przelewu.`
        : `Collective identifier (${ksefNumbers.length} invoices): ${data.collectiveIdentifier} — copied, paste it as the transfer title.`,
        { duration: 20000 });
    } catch {
      toast.error(pl ? 'Brak połączenia z serwerem.' : 'Could not reach the server.');
    }
  };

  const handleBulkDelete = () => {
    const selectedKeys = Object.keys(selectedExpenses);
    if (selectedKeys.length === 0 || !onDeleteExpense) return;
    const indicesToDelete = selectedKeys
      .map(key => {
        const exp = sortedExpenses.find((e, idx) => getExpUniqueKey(e, idx) === key)
          || expenses.find((e, idx) => getExpUniqueKey(e, idx) === key);
        return exp ? expenses.indexOf(exp) : -1;
      })
      .filter(idx => idx !== -1)
      .sort((a, b) => b - a);
    if (indicesToDelete.length === 0) return;
    indicesToDelete.forEach(idx => onDeleteExpense(idx));
    toast.success(lang === 'pl' ? `Usunięto wybrane koszty: ${indicesToDelete.length}.` : `Deleted ${indicesToDelete.length} cost invoices.`);
    setBulkChangesDropdownOpen(false);
    setSelectedExpenses({});
  };

  // Month Selection State for pagination
  const today = new Date();
  const [activeYear, setActiveYear] = useState(today.getFullYear());
  const [activeMonth, setActiveMonth] = useState(today.getMonth() + 1);

  // Auto jump to target month/year when navigated from an alert
  useEffect(() => {
    if (navigationTarget) {
      if (navigationTarget.year) setActiveYear(Number(navigationTarget.year));
      if (navigationTarget.month) setActiveMonth(Number(navigationTarget.month));
      if (navigationTarget.search) setSearchTerm(navigationTarget.search);
      
      if (navigationTarget.expenseId || navigationTarget.search) {
        const targetId = navigationTarget.expenseId;
        const targetSearch = navigationTarget.search;
        const idx = expenses.findIndex(e => 
          (targetId && (e.id === targetId || e.filename === targetId)) || 
          (targetSearch && (e.invoiceNumber === targetSearch || e.filename === targetSearch || e.sellerName === targetSearch))
        );
        if (idx !== -1) {
          setSelectedExpenseIndex(idx);
          setEditForm({ ...expenses[idx] });
        }
      }
    }
  }, [navigationTarget, expenses]);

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

  const handleOpenPaymentModal = (exp) => {
    if (!exp) return;
    if (exp.paymentSource === 'ksef' && exp.isPaid) return;
    setPaymentModalExpense(exp);
    const gross = Number(exp.originalGross !== undefined ? exp.originalGross : (exp.grossAmount !== undefined ? exp.grossAmount : exp.summary?.gross || 0));
    const existingDate = exp.paymentDate 
      ? normalizeDateToYmd(exp.paymentDate) 
      : (exp.issueDate ? normalizeDateToYmd(exp.issueDate) : getWarsawDateParts(new Date()).ymd);
    setPaymentDateInput(existingDate);
    const existingAmount = (exp.paidAmount !== null && exp.paidAmount !== undefined) 
      ? String(exp.paidAmount) 
      : String(gross);
    setPaidAmountInput(existingAmount);
    setMarkSellerPrepaidInput(isSellerPrepaid(exp, settings?.prepaidSellers));
  };

  const handleToggleSellerPrepaidRule = (targetExpense, enablePrepaid) => {
    if (!targetExpense || !onSaveSettings) return;
    const currentList = settings?.prepaidSellers || [];
    const nextList = enablePrepaid
      ? upsertPrepaidSeller(currentList, targetExpense)
      : removePrepaidSeller(currentList, targetExpense);

    onSaveSettings({
      ...settings,
      prepaidSellers: nextList
    });

    const sellerLabel = getSellerIdentity(targetExpense).name || targetExpense.sellerNip || (lang === 'pl' ? 'Sprzedawca' : 'Seller');

    if (enablePrepaid && onToggleExpensePayment) {
      let settledCount = 0;
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const timeSuffix = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      for (const item of (expenses || [])) {
        if (item.isPaid) continue;
        if (!isSellerPrepaid(item, [nextList[nextList.length - 1]])) continue;
        const itemDate = normalizeDateToYmd(item.saleDate || item.issueDate) || getWarsawDateParts(new Date()).ymd;
        const itemGross = Number(item.originalGross ?? item.grossAmount ?? item.summary?.gross ?? 0);
        onToggleExpensePayment(item, {
          isPaid: true,
          paymentDate: itemDate,
          paymentTimestamp: `${itemDate} ${timeSuffix}`,
          paidAmount: itemGross,
          paymentSource: 'prepaid_seller'
        });
        settledCount++;
      }
      toast.success(
        lang === 'pl'
          ? `Dodano "${sellerLabel}" do sprzedawców przedpłaconych (Prepaid)${settledCount > 0 ? ` — rozliczono ${settledCount} faktur(y)` : ''}.`
          : `Saved "${sellerLabel}" as Prepaid seller${settledCount > 0 ? ` — auto-settled ${settledCount} invoice(s)` : ''}.`
      );
    } else if (!enablePrepaid) {
      toast.info(
        lang === 'pl'
          ? `Usunięto "${sellerLabel}" z listy sprzedawców przedpłaconych (Prepaid).`
          : `Removed "${sellerLabel}" from Prepaid sellers.`
      );
    }
  };

  const handleConfirmPayment = (e) => {
    e.preventDefault();
    if (!paymentModalExpense) return;

    const chosenDate = paymentDateInput || getWarsawDateParts(new Date()).ymd;
    const totalGross = Number(paymentModalExpense.originalGross !== undefined ? paymentModalExpense.originalGross : (paymentModalExpense.grossAmount !== undefined ? paymentModalExpense.grossAmount : paymentModalExpense.summary?.gross || 0));
    const parsedAmt = parseFloat(String(paidAmountInput).replace(',', '.'));
    const enteredAmt = Number.isFinite(parsedAmt) ? parsedAmt : totalGross;
    const isFullyPaid = totalGross < 0 ? enteredAmt <= totalGross : enteredAmt >= totalGross;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const timestamp = `${chosenDate} ${hh}:${mm}:${ss}`;

    const paymentDetails = {
      paymentDate: chosenDate,
      paidAmount: enteredAmt,
      paymentTimestamp: timestamp,
      isPaid: isFullyPaid,
      paymentSource: markSellerPrepaidInput ? 'prepaid_seller' : 'manual'
    };

    if (onToggleExpensePayment) {
      onToggleExpensePayment(paymentModalExpense, paymentDetails);
    }

    const wasAlreadyPrepaid = isSellerPrepaid(paymentModalExpense, settings?.prepaidSellers);
    if (markSellerPrepaidInput !== wasAlreadyPrepaid) {
      handleToggleSellerPrepaidRule(paymentModalExpense, markSellerPrepaidInput);
    }

    if (selectedPreviewExpense && (selectedPreviewExpense.invoiceNumber === paymentModalExpense.invoiceNumber || selectedPreviewExpense.filename === paymentModalExpense.filename)) {
      setSelectedPreviewExpense(prev => ({
        ...prev,
        isPaid: isFullyPaid,
        paymentDate: chosenDate,
        paymentTimestamp: timestamp,
        paidAmount: enteredAmt
      }));
    }

    setPaymentModalExpense(null);
  };

  const formatDate = (dStr) => {
    if (!dStr) return '';
    const ymd = normalizeDateToYmd(dStr);
    const p = ymd.split('-');
    if (p.length === 3 && p[0].length === 4) {
      return `${p[2]}-${p[1]}-${p[0]}`;
    }
    return dStr;
  };

  // Filter expenses matching the active month/year based on issueDate and search term
  const filteredExpenses = expenses.filter(exp => {
    const rawDate = exp.issueDate || exp.date_issued;
    if (!rawDate) return false;
    
    // Check search term
    if (searchTerm && searchTerm.trim()) {
      const searchClean = searchTerm.trim().toLowerCase();
      const searchDigits = searchTerm.replace(/[^0-9]/g, '');
      const sellerNipDigits = String(exp.sellerNip || '').replace(/[^0-9]/g, '');

      const matches = 
        (exp.sellerName || '').toLowerCase().includes(searchClean) ||
        (exp.description || '').toLowerCase().includes(searchClean) ||
        (exp.invoiceNumber || '').toLowerCase().includes(searchClean) ||
        String(exp.sellerNip || '').toLowerCase().includes(searchClean) ||
        (searchDigits.length >= 3 && sellerNipDigits.includes(searchDigits));

      if (!matches) return false;
    }

    const ymd = normalizeDateToYmd(rawDate);
    if (!ymd) return false;
    const parts = ymd.split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      return y === activeYear && m === activeMonth;
    }

    return false;
  });

  const sortedExpenses = sortExpensesList(filteredExpenses, sortColumn, sortDirection);
  const renderExpenseSortIcon = (colKey, showIdleHint = false) => {
    if (sortColumn === colKey) {
      return sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />;
    }
    return showIdleHint ? <ArrowUpDown size={11} style={{ opacity: 0.4 }} /> : null;
  };

  // Click-away listener
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (selectedPreviewExpense) {
        const previewPanel = document.getElementById('inline-pdf-preview-panel');
        const previewButtons = document.querySelectorAll('.preview-btn-trigger');
        
        let clickedButton = false;
        previewButtons.forEach(btn => {
          if (btn.contains(e.target)) clickedButton = true;
        });

        if (previewPanel && !previewPanel.contains(e.target) && !clickedButton) {
          setSelectedPreviewExpense(null);
        }
      }
    };
    
    document.addEventListener('click', handleOutsideClick);
    return () => {
      document.removeEventListener('click', handleOutsideClick);
    };
  }, [selectedPreviewExpense]);
  
  // Collapsible accordion states for sidebar
  const [panels, setPanels] = useState({
    basicData: true,
    dimensions: true,
    heading: true,
    partner: true,
    summary: true
  });

  const togglePanel = (key) => {
    setPanels(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleParsedDataChange = (e) => {
    const { name, value } = e.target;
    const isNumeric = ['netAmount', 'vatAmount', 'grossAmount', 'vatRate'].includes(name);
    const cleanedNumeric = isNumeric
      ? sanitizeDecimalInput(value, { allowNegative: name !== 'vatRate', maxDecimals: name === 'vatRate' ? 2 : 2, lang, onReject: (msg) => toast.warning(msg) })
      : value;

    setParsedData(prev => {
      const updated = { ...prev, [name]: isNumeric ? cleanedNumeric : value };

      if (name === 'description') {
        updated.description = value;
        if (Array.isArray(updated.items) && updated.items.length > 0) {
          updated.items = [{ ...updated.items[0], name: value }];
        }
      }

      if (name === 'netAmount' || name === 'vatRate') {
        const net = name === 'netAmount' ? (parseFloat(cleanedNumeric) || 0) : (parseFloat(prev.netAmount) || 0);
        const rate = name === 'vatRate' ? (parseFloat(cleanedNumeric) || 0) : (parseFloat(prev.vatRate) || 0);
        const vat = Math.round((net * (rate / 100)) * 100) / 100;
        updated.vatAmount = vat;
        updated.grossAmount = Math.round((net + vat) * 100) / 100;
      } else if (name === 'vatAmount') {
        const net = parseFloat(prev.netAmount) || 0;
        const vat = parseFloat(cleanedNumeric) || 0;
        updated.grossAmount = Math.round((net + vat) * 100) / 100;
        if (net > 0) {
          updated.vatRate = Math.round((vat / net) * 100);
        }
      }
      return updated;
    });
  };

  const handleSaveExpense = () => {
    if (!parsedData) return;
    const myNipClean = String(settings?.nip || '').replace(/[^0-9]/g, '');
    const sellerNipClean = String(parsedData.sellerNip || '').replace(/[^0-9]/g, '');
    if (myNipClean && sellerNipClean && myNipClean === sellerNipClean) {
      toast.error(lang === 'pl'
        ? 'Nie można zapisać jako koszt: NIP sprzedawcy jest taki sam jak Twój NIP (to Twoja własna faktura sprzedaży).'
        : 'Cannot save as cost: Seller NIP matches your own NIP (this looks like your own sales invoice).');
      return;
    }
    if (!String(parsedData.sellerName || '').trim()) {
      toast.error(lang === 'pl' ? 'Podaj nazwę sprzedawcy przed zapisaniem kosztu.' : 'Seller name is required before saving this expense.');
      return;
    }
    const cleanInvNum = String(parsedData.invoiceNumber || '').trim();
    if (!cleanInvNum || /^nr:?$/i.test(cleanInvNum)) {
      toast.error(lang === 'pl' ? 'Podaj prawidłowy numer faktury kosztowej.' : 'Please enter a valid cost invoice number.');
      return;
    }
    const amtCheck = validateExpenseAmounts(parsedData, { lang });
    if (!amtCheck.valid) {
      toast.error(amtCheck.error);
      return;
    }
    const normalizedExpense = {
      ...parsedData,
      netAmount: Number(String(parsedData.netAmount).replace(',', '.')) || 0,
      vatAmount: Number(String(parsedData.vatAmount || 0).replace(',', '.')) || 0,
      grossAmount: Number(String(parsedData.grossAmount || 0).replace(',', '.')) || 0,
      vatRate: Number(String(parsedData.vatRate ?? 23).replace(',', '.')) || 0
    };
    // The list shows original-currency amounts when present: an empty form value must not read as 0,00.
    for (const [orig, pln] of [['originalNet', 'netAmount'], ['originalVat', 'vatAmount'], ['originalGross', 'grossAmount']]) {
      if (normalizedExpense[orig] === '' || normalizedExpense[orig] === undefined || normalizedExpense[orig] === null) {
        normalizedExpense[orig] = normalizedExpense[pln];
      }
    }
    onAddExpense(normalizedExpense);
    setParsedData(null);
    toast.success(lang === 'pl' ? 'Wydatek został pomyślnie dodany do kosztów!' : 'Expense confirmed and added to costs!');
  };


  const formatCurrency = (val, curr) => {
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: curr || 'PLN' }).format(val || 0);
  };

  // Open Detail View
  const handleOpenDetail = (idx) => {
    setSelectedExpenseIndex(idx);
    setEditForm({ ...expenses[idx] });
    setActionsOpen(false);
  };

  const handleEditFormChange = (e) => {
    const { name, value, type, checked } = e.target;
    const isNumField = ['netAmount', 'vatAmount', 'grossAmount', 'originalNet', 'originalVat', 'originalGross', 'exchangeRate'].includes(name);
    const cleanedNum = isNumField
      ? sanitizeDecimalInput(value, { allowNegative: name !== 'exchangeRate', maxDecimals: name === 'exchangeRate' ? 4 : 2, lang, onReject: (msg) => toast.warning(msg) })
      : value;

    setEditForm(prev => {
      const val = type === 'checkbox' ? checked : (isNumField ? cleanedNum : value);
      const updated = { ...prev, [name]: val };
      
      // Auto-recalculate if values change
      if (name === 'originalNet' || name === 'originalVat' || name === 'exchangeRate' || name === 'currency') {
        const rate = parseFloat(name === 'exchangeRate' ? cleanedNum : updated.exchangeRate) || 1.0;
        const oNet = parseFloat(name === 'originalNet' ? cleanedNum : updated.originalNet) || 0.0;
        const oVat = parseFloat(name === 'originalVat' ? cleanedNum : updated.originalVat) || 0.0;
        
        updated.originalGross = Math.round((oNet + oVat) * 100) / 100;
        updated.netAmount = Math.round(oNet * rate * 100) / 100;
        updated.vatAmount = Math.round(oVat * rate * 100) / 100;
        updated.grossAmount = Math.round(updated.originalGross * rate * 100) / 100;
      }
      return updated;
    });
  };

  const handleSaveChanges = () => {
    if (selectedExpenseIndex === null || !editForm) return;
    const amtCheck = validateExpenseAmounts(editForm, { lang });
    if (!amtCheck.valid) {
      toast.error(amtCheck.error);
      return;
    }
    const normalized = {
      ...editForm,
      exchangeRate: Number(String(editForm.exchangeRate || 1).replace(',', '.')) || 1,
      originalNet: Number(String(editForm.originalNet ?? editForm.netAmount ?? 0).replace(',', '.')) || 0,
      originalVat: Number(String(editForm.originalVat ?? editForm.vatAmount ?? 0).replace(',', '.')) || 0,
      netAmount: Number(String(editForm.netAmount ?? 0).replace(',', '.')) || 0,
      vatAmount: Number(String(editForm.vatAmount ?? 0).replace(',', '.')) || 0,
      grossAmount: Number(String(editForm.grossAmount ?? 0).replace(',', '.')) || 0
    };
    onUpdateExpense(selectedExpenseIndex, normalized);
    toast.success(lang === 'pl' ? 'Zmiany zostały pomyślnie zapisane!' : 'Changes saved successfully!');
  };

  // Esc returns to the list, same as the "Return to list" button
  useEscapeKey(selectedExpenseIndex !== null && Boolean(editForm), () => setSelectedExpenseIndex(null));

  if (selectedExpenseIndex !== null && editForm) {
    const exp = editForm;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '85vh' }}>
        {/* Detail Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '1rem' }}>
          <div>
            <h2 style={{ fontSize: '1.4rem', margin: 0, fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
              {exp.filename || `${exp.invoiceNumber.replace(/\//g, '_')}.xml`}
            </h2>
          </div>
          
          <div>
            <button className="btn btn-secondary" onClick={() => setSelectedExpenseIndex(null)} style={{ padding: '0.35rem 0.75rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
              <ArrowLeft size={14} /> {lang === 'pl' ? 'Powrót do listy' : 'Return to list'}
            </button>
          </div>
        </div>

        {/* Detail Layout */}
        <div style={{ maxWidth: '650px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          
          {/* Form Content */}
          {exp.filename?.startsWith('ksef_') && (
            <div style={{
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: '#ef4444',
              padding: '0.75rem 1rem',
              borderRadius: '4px',
              fontSize: '0.85rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              marginBottom: '0.5rem'
            }}>
              <span></span>
              <span>
                {lang === 'pl' 
                  ? 'Faktura kosztowa KSeF (Tylko do odczytu). Dokumenty zarejestrowane w KSeF nie mogą być modyfikowane.'
                  : 'KSeF Cost Invoice (Read-only). Registered KSeF documents cannot be modified.'}
              </span>
            </div>
          )}
          <fieldset 
            disabled={exp.filename?.startsWith('ksef_')} 
            style={{ 
              border: 'none', 
              padding: 0, 
              margin: 0, 
              display: 'flex', 
              flexDirection: 'column', 
              gap: '1rem' 
            }}
          >
            {/* Save Button */}
            {!exp.filename?.startsWith('ksef_') && (
              <button className="btn btn-primary" onClick={handleSaveChanges} style={{ width: '100%', padding: '0.75rem', fontSize: '0.95rem', fontWeight: 700, backgroundColor: '#0284c7', borderColor: '#0284c7' }}>
                {lang === 'pl' ? 'Zapisz zmiany' : 'Save Changes'}
              </button>
            )}

            {/* 1. Basic Data Panel */}
            <div className="accordion-panel" style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.45)', overflow: 'hidden' }}>
              <div onClick={() => togglePanel('basicData')} style={{ backgroundColor: '#1e3a8a', color: '#ffffff', padding: '0.5rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>
                <span>{lang === 'pl' ? 'Dane podstawowe' : 'Basic Data'}</span>
                <span>{panels.basicData ? '▲' : '▼'}</span>
              </div>
              {panels.basicData && (
                <div style={{ padding: '1rem', backgroundColor: 'hsl(var(--bg-panel))', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
                    <input type="checkbox" name="isMarkedKsef" checked={exp.isMarkedKsef || false} onChange={handleEditFormChange} />
                    {lang === 'pl' ? 'Oznaczenie faktury z KSeF' : 'Marked as KSeF invoice'}
                  </label>
                  
                  <div className="form-group">
                    <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Komentarz' : 'Comment'}</label>
                    <textarea name="comment" className="form-input" rows={2} value={exp.comment || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                  </div>

                  <label
                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: (exp.paymentSource === 'ksef' && exp.isPaid) ? 'not-allowed' : 'pointer', opacity: (exp.paymentSource === 'ksef' && exp.isPaid) ? 0.75 : 1 }}
                    title={(exp.paymentSource === 'ksef' && exp.isPaid) ? (lang === 'pl' ? `Opłacono w XML KSeF (${exp.paymentTimestamp || exp.paymentDate || 'Tak'}) — zablokowane` : `Paid in KSeF XML (${exp.paymentTimestamp || exp.paymentDate || 'Yes'}) — locked`) : undefined}
                  >
                    <input type="checkbox" name="isPaid" checked={exp.isPaid || false} onChange={handleEditFormChange} disabled={exp.paymentSource === 'ksef' && exp.isPaid} />
                    {lang === 'pl' ? 'Dokument opłacony' : 'Document paid'}
                    {exp.paymentSource === 'ksef' && exp.isPaid && (
                      <span style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))' }}>(KSeF XML)</span>
                    )}
                  </label>

                  {Boolean(getSellerIdentity(exp).key) && onSaveSettings && (
                    <label
                      style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', cursor: 'pointer', color: 'hsl(var(--text-secondary))' }}
                      title={lang === 'pl' ? 'Automatycznie oznaczaj obecne i przyszłe faktury z KSeF od tego sprzedawcy jako opłacone' : 'Automatically mark current & future KSeF invoices from this seller as Paid'}
                    >
                      <input
                        type="checkbox"
                        checked={isSellerPrepaid(exp, settings?.prepaidSellers)}
                        onChange={(e) => handleToggleSellerPrepaidRule(exp, e.target.checked)}
                      />
                      <span>
                        {lang === 'pl'
                          ? 'Usługa przedpłacona / subskrypcja (automatycznie oznaczaj faktury od tego sprzedawcy jako opłacone)'
                          : 'Prepaid / Auto-Charged Seller (auto-mark invoices from this seller as Paid)'}
                      </span>
                    </label>
                  )}

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Typ dokumentu' : 'Document Type'}</label>
                      <input type="text" name="docType" className="form-input" value={exp.docType || (lang === 'pl' ? 'Faktura kosztowa' : 'Cost Invoice')} onChange={handleEditFormChange} disabled style={{ fontSize: '0.85rem' }} />
                    </div>
                    <div className="form-group" style={{ maxWidth: '140px' }}>
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Data księgowania' : 'Posting Date'}</label>
                      <input type="date" name="issueDate" className="form-input" value={normalizeDateToYmd(exp.issueDate) || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Kategoria' : 'Category'}</label>
                      <select name="category" className="form-input" value={exp.category} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }}>
                        <option value="Software">{lang === 'pl' ? 'Oprogramowanie / IT' : 'Software & IT'}</option>
                        <option value="Car">{lang === 'pl' ? 'Paliwo / Samochód' : 'Fuel & Vehicle'}</option>
                        <option value="Office">{lang === 'pl' ? 'Biuro / Materiały' : 'Office & Supplies'}</option>
                        <option value="Utilities">{lang === 'pl' ? 'Telekomunikacja / Media' : 'Telecom & Utilities'}</option>
                        <option value="Equipment">{lang === 'pl' ? 'Sprzęt / Elektronika' : 'Equipment & Hardware'}</option>
                        <option value="Services">{lang === 'pl' ? 'Usługi / Szkolenia' : 'Services & Training'}</option>
                        <option value="Marketing">{lang === 'pl' ? 'Marketing / Reklama' : 'Marketing & Advertising'}</option>
                        <option value="Other">{lang === 'pl' ? 'Inne koszty' : 'Other'}</option>
                      </select>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', marginTop: '0.35rem', cursor: 'pointer' }}>
                        <input type="checkbox" name="isFixedAsset" checked={Boolean(exp.isFixedAsset)} onChange={handleEditFormChange} />
                        <span>
                          {lang === 'pl'
                            ? 'Środek trwały (> 10 000 zł netto) — amortyzacja, nie jednorazowy koszt (JPK K_40)'
                            : 'Fixed asset (> 10,000 PLN net) — depreciated, not a one-off cost (JPK K_40)'}
                        </span>
                      </label>
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Metoda płatności' : 'Payment Method'}</label>
                      <select name="paymentMethod" className="form-input" value={exp.paymentMethod || 'transfer'} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }}>
                        <option value="transfer">{lang === 'pl' ? 'Przelew' : 'Transfer'}</option>
                        <option value="card">{lang === 'pl' ? 'Karta' : 'Card'}</option>
                        <option value="cash">{lang === 'pl' ? 'Gotówka' : 'Cash'}</option>
                      </select>
                    </div>
                  </div>

                  {exp.category === 'Car' && (
                    <div className="form-group" style={{ marginBottom: '0.85rem' }}>
                      <label className="form-label" style={{ fontSize: '0.8rem', color: 'hsl(var(--accent-primary))', fontWeight: 600 }}>
                        {lang === 'pl' ? 'Odliczenie kosztów pojazdu (PIT / VAT)' : 'Vehicle Deduction Rate (PIT / VAT)'}
                      </label>
                      <select
                        name="vehicleDeduction"
                        className="form-input"
                        value={defaultVehicleDeduction(exp, settings)}
                        onChange={handleEditFormChange}
                        style={{ fontSize: '0.85rem', borderColor: 'hsla(var(--accent-primary) / 0.5)' }}
                      >
                        <option value="company_mixed">
                          {lang === 'pl' ? '75% PIT / 50% VAT — Samochód firmowy (użytek mieszany / Art. 23 ust. 1 pkt 46a)' : '75% PIT / 50% VAT — Company car (mixed use)'}
                        </option>
                        <option value="private_mixed">
                          {lang === 'pl' ? '20% PIT / 50% VAT — Samochód prywatny w działalności (Art. 23 ust. 1 pkt 46)' : '20% PIT / 50% VAT — Private car in business'}
                        </option>
                        <option value="company_full">
                          {lang === 'pl' ? '100% PIT / 100% VAT — Wyłącznie służbowy (VAT-26 + kilometrówka)' : '100% PIT / 100% VAT — 100% Business (VAT-26 log)'}
                        </option>
                      </select>
                    </div>
                  )}

                  {((parseFloat(exp.grossAmount) > 15000) || (parseFloat(exp.netAmount) > 15000)) && exp.paymentMethod === 'cash' && (
                    <div style={{
                      marginBottom: '0.85rem',
                      padding: '0.65rem 0.85rem',
                      borderRadius: '6px',
                      backgroundColor: 'hsla(var(--accent-danger) / 0.12)',
                      border: '1px solid hsla(var(--accent-danger) / 0.35)',
                      color: 'hsl(var(--accent-danger))',
                      fontSize: '0.8rem',
                      lineHeight: 1.4,
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.5rem'
                    }}>
                      <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                      <div>
                        <strong>{lang === 'pl' ? 'Limit gotówkowy 15 000 zł (Art. 19 Prawo Przedsiębiorców / Art. 22p PIT)' : 'Statutory Cash Limit (15,000 PLN)'}:</strong>{' '}
                        {lang === 'pl'
                          ? 'Transakcje B2B powyżej 15 000 zł brutto muszą być regulowane za pośrednictwem rachunku płatniczego. Płatność gotówką wyklucza zaliczenie wydatku do kosztów uzyskania przychodów (KUP)!'
                          : 'B2B transactions exceeding 15,000 PLN gross must be paid via bank transfer. Cash payments above this limit are legally excluded from tax-deductible costs (KUP)!'}
                      </div>
                    </div>
                  )}

                  <div className="form-group">
                    <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Opis zdarzenia' : 'Description'}</label>
                    <input type="text" name="description" className="form-input" value={exp.description || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                  </div>
                </div>
              )}
            </div>

            {/* 2. Dimensions Panel */}
            <div className="accordion-panel" style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.45)', overflow: 'hidden' }}>
              <div onClick={() => togglePanel('dimensions')} style={{ backgroundColor: '#1e3a8a', color: '#ffffff', padding: '0.5rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>
                <span>{lang === 'pl' ? 'Wymiary analityczne' : 'Dimensions'}</span>
                <span>{panels.dimensions ? '▲' : '▼'}</span>
              </div>
              {panels.dimensions && (
                <div style={{ padding: '0.75rem', backgroundColor: 'hsl(var(--bg-panel))', fontSize: '0.8rem' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid hsl(var(--border-color))' }}>
                        <th style={{ textAlign: 'left', padding: '0.25rem 0' }}>{lang === 'pl' ? 'Wymiar' : 'Dimension'}</th>
                        <th style={{ textAlign: 'left', padding: '0.25rem 0' }}>{lang === 'pl' ? 'Wartość' : 'Value'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td style={{ padding: '0.5rem 0' }}>{lang === 'pl' ? 'Pracownicy...' : 'Staff...'}</td>
                        <td style={{ padding: '0.5rem 0' }}>
                          <input type="text" className="form-input" style={{ padding: '0.15rem 0.35rem', fontSize: '0.75rem' }} defaultValue={lang === 'pl' ? 'Pracownik' : 'Employee'} />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 3. Heading Panel */}
            <div className="accordion-panel" style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.45)', overflow: 'hidden' }}>
              <div onClick={() => togglePanel('heading')} style={{ backgroundColor: '#1e3a8a', color: '#ffffff', padding: '0.5rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>
                <span>{lang === 'pl' ? 'Nagłówek' : 'Heading'}</span>
                <span>{panels.heading ? '▲' : '▼'}</span>
              </div>
              {panels.heading && (
                <div style={{ padding: '1rem', backgroundColor: 'hsl(var(--bg-panel))', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <div className="form-group">
                    <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Numer dokumentu' : 'Document Number'}</label>
                    <input type="text" name="invoiceNumber" className="form-input" value={exp.invoiceNumber || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                  </div>
                  
                  <div className="form-group">
                    <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Numer KSeF' : 'KSeF Reference'}</label>
                    <input type="text" name="ksefReference" className="form-input" value={exp.ksefReference || exp.ksef_ref || exp.ksefNumber || ''} placeholder={lang === 'pl' ? 'Brak numeru KSeF (poza KSeF)' : 'No KSeF reference (outside KSeF)'} onChange={handleEditFormChange} style={{ fontSize: '0.85rem', fontFamily: 'monospace' }} />
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Data wystawienia' : 'Date of Issuance'}</label>
                      <input type="date" name="issueDate" className="form-input" value={normalizeDateToYmd(exp.issueDate) || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Data sprzedaży' : 'Date of Sale'}</label>
                      <input type="date" name="saleDate" className="form-input" value={normalizeDateToYmd(exp.saleDate || exp.issueDate) || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Termin płatności' : 'Payment Due Date'}</label>
                    <input type="date" name="dueDate" className="form-input" value={normalizeDateToYmd(exp.dueDate || exp.issueDate) || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                  </div>
                </div>
              )}
            </div>

            {/* 4. Business Partner Panel */}
            <div className="accordion-panel" style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.45)', overflow: 'hidden' }}>
              <div onClick={() => togglePanel('partner')} style={{ backgroundColor: '#1e3a8a', color: '#ffffff', padding: '0.5rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>
                <span>{lang === 'pl' ? 'Kontrahent' : 'Business Partner'}</span>
                <span>{panels.partner ? '▲' : '▼'}</span>
              </div>
              {panels.partner && (
                <div style={{ padding: '1rem', backgroundColor: 'hsl(var(--bg-panel))', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <div className="form-group">
                    <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Nazwa firmy' : 'Company Name'}</label>
                    <input type="text" name="sellerName" className="form-input" value={exp.sellerName || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'NIP / VAT ID kontrahenta' : 'Partner NIP / VAT ID'}</label>
                      <input type="text" name="sellerNip" className="form-input" value={exp.sellerNip || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem', fontWeight: 600 }} />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Kraj sprzedawcy (ISO, np. PL, DE, AE, US)' : 'Seller Country (ISO, e.g. PL, DE, AE, US)'}</label>
                      <input type="text" name="sellerCountry" maxLength={2} className="form-input" value={exp.sellerCountry || ''} onChange={(e) => handleEditFormChange({ target: { name: 'sellerCountry', value: e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) } })} placeholder="PL" style={{ fontSize: '0.85rem', fontFamily: 'monospace' }} />
                    </div>
                  </div>
                  <div className="form-group" style={{ marginBottom: '0.6rem' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', cursor: 'pointer', color: 'hsl(var(--text-secondary))' }}>
                      <input
                        type="checkbox"
                        name="reverseCharge"
                        checked={Boolean(exp.reverseCharge)}
                        onChange={(e) => handleEditFormChange({ target: { name: 'reverseCharge', value: e.target.checked } })}
                      />
                      <span>{lang === 'pl' ? 'Import usług / Odwrotne obciążenie (K_27/K_28 lub K_29/K_30 + K_42/K_43)' : 'Import of Services / Reverse Charge (K_27/K_28 or K_29/K_30 + K_42/K_43)'}</span>
                    </label>
                  </div>

                  <div className="form-group">
                    <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Adres' : 'Address'}</label>
                    <input type="text" name="sellerAddress" className="form-input" value={exp.sellerAddress || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                  </div>

                  <div className="form-group">
                    <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Konto bankowe' : 'Bank Account'}</label>
                    <input type="text" name="bankAccount" className="form-input" value={formatIBAN(exp.bankAccount) || exp.bankAccount || ''} onChange={handleEditFormChange} style={{ fontSize: '0.85rem', fontFamily: 'monospace' }} />
                  </div>
                </div>
              )}
            </div>

            {/* 5. Summary Panel */}
            <div className="accordion-panel" style={{ borderBottom: '1px solid hsl(var(--border-color) / 0.45)', overflow: 'hidden' }}>
              <div onClick={() => togglePanel('summary')} style={{ backgroundColor: '#1e3a8a', color: '#ffffff', padding: '0.5rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>
                <span>{lang === 'pl' ? 'Podsumowanie' : 'Summary'}</span>
                <span>{panels.summary ? '▲' : '▼'}</span>
              </div>
              {panels.summary && (
                <div style={{ padding: '1rem', backgroundColor: 'hsl(var(--bg-panel))', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Waluta' : 'Currency'}</label>
                      <input type="text" name="currency" className="form-input" value={exp.currency || 'PLN'} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Kurs waluty' : 'Exchange Rate'}</label>
                      <input type="text" inputMode="decimal" name="exchangeRate" className="form-input" value={exp.exchangeRate ?? 1} onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang, onReject: (msg) => toast.warning(msg) })} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                    </div>
                  </div>

                  <div className="form-row" style={{ marginTop: '0.5rem' }}>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Wartość netto' : 'Net Amount'} ({exp.currency || 'PLN'})</label>
                      <input type="text" inputMode="decimal" name="originalNet" className="form-input" value={exp.originalNet !== undefined ? exp.originalNet : exp.netAmount} onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: true, lang, onReject: (msg) => toast.warning(msg) })} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{lang === 'pl' ? 'Wartość VAT' : 'VAT Amount'} ({exp.currency || 'PLN'})</label>
                      <input type="text" inputMode="decimal" name="originalVat" className="form-input" value={exp.originalVat !== undefined ? exp.originalVat : exp.vatAmount} onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: true, lang, onReject: (msg) => toast.warning(msg) })} onChange={handleEditFormChange} style={{ fontSize: '0.85rem' }} />
                    </div>
                  </div>

                  <div style={{ fontSize: '0.85rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '0.5rem', marginTop: '0.5rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed hsl(var(--border-color) / 0.3)', paddingTop: '0.25rem', color: 'hsl(var(--accent-danger))' }}>
                      <span>{lang === 'pl' ? 'Brutto' : 'Gross'} ({exp.currency}):</span>
                      <strong>{formatCurrency(exp.originalGross, exp.currency)}</strong>
                    </div>
                    {exp.currency !== 'PLN' && (
                      <div style={{ marginTop: '0.5rem', padding: '0.5rem', backgroundColor: 'hsla(var(--accent-primary) / 0.05)', borderRadius: '4px', border: '1px solid hsl(var(--border-color) / 0.3)' }}>
                        <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>{lang === 'pl' ? 'Równowartość w PLN:' : 'PLN Equivalents:'}</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                          <span>{lang === 'pl' ? 'Netto:' : 'Net:'}</span>
                          <span>{formatPLN(exp.netAmount)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                          <span>{lang === 'pl' ? 'Brutto:' : 'Gross:'}</span>
                          <span style={{ fontWeight: 600, color: 'hsl(var(--accent-danger))' }}>{formatPLN(exp.grossAmount)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

          </fieldset>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', width: '100%' }}>
      <div className="tab-page-header">
          <div className="tab-header-left">
            <h2 className="tab-header-title">{lang === 'pl' ? 'Koszty i wydatki firmowe' : 'Cost Invoices & Expenses'}</h2>
            <p className="tab-header-subtitle">
              {lang === 'pl' 
                ? 'Przeglądaj faktury kosztowe pobrane z KSeF oraz wydatki operacyjne firmy.' 
                : 'Review cost invoices synchronized from KSeF and operational business expenses.'
              }
            </p>
          </div>
          <div className="tab-header-actions">
            {themeToggle}
          </div>
        </div>

        {/* 1. Primary: Expense Log List (Cost Invoices Table) */}
        <div className="glass-panel" style={{ padding: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.15rem' }}>{lang === 'pl' ? 'Zarejestrowane faktury kosztowe' : 'Cost Invoices & Expenses'}</h3>
            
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
                onClick={openEntryPanel}
                className="btn btn-primary"
                aria-label={lang === 'pl' ? 'Dodaj wydatek ręcznie' : 'Add manual expense'}
                title={lang === 'pl' ? 'Dodaj wydatek ręcznie' : 'Add manual expense'}
                style={{ width: '36px', height: '36px', minHeight: '36px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--radius-sm)' }}
              >
                <Plus size={18} />
              </button>

              <div className="toolbar-more-wrap">
                <button
                  type="button"
                  className={`pro-icon-btn ${showSearchBar || searchTerm || isExpandedView ? 'active-primary' : ''}`}
                  aria-label={lang === 'pl' ? 'Więcej opcji' : 'More options'}
                >
                  <MoreVertical size={16} />
                </button>
                <div className="toolbar-more-menu">
                  <div className="toolbar-more-card">
                    <button
                      type="button"
                      className={`toolbar-more-item ${showSearchBar || searchTerm ? 'is-active' : ''}`}
                      onClick={() => setShowSearchBar(prev => !prev)}
                    >
                      <Search size={14} />
                      <span>{lang === 'pl' ? 'Szukaj wydatku' : 'Search expenses'}</span>
                    </button>
                    <button
                      type="button"
                      className={`toolbar-more-item ${isExpandedView ? 'is-active' : ''}`}
                      onClick={toggleTableDensity}
                    >
                      {isExpandedView ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                      <span>{isExpandedView ? (lang === 'pl' ? 'Widok kompaktowy' : 'Compact view') : (lang === 'pl' ? 'Rozwiń wiersze' : 'Expand rows')}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {(showSearchBar || searchTerm) && (
            <div className="animate__animated animate__fadeIn" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: 1 }}>
                <Search size={15} style={{ position: 'absolute', left: '0.7rem', color: 'hsl(var(--text-muted))', pointerEvents: 'none' }} />
                <input
                  type="text"
                  autoFocus
                  placeholder={lang === 'pl' ? 'Szukaj wydatku (sprzedawca, NIP, opis)...' : 'Search expense (seller, NIP, description)...'}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="form-input"
                  style={{ paddingLeft: '2.2rem', paddingRight: '2rem', height: '36px', borderRadius: 'var(--radius-sm)', fontSize: '0.85rem', width: '100%' }}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label={lang === 'pl' ? 'Wyczyść' : 'Clear'}
                    style={{ position: 'absolute', right: '0.5rem', background: 'none', border: 'none', cursor: 'pointer', color: 'hsl(var(--text-muted))', display: 'flex', alignItems: 'center' }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          )}

        {expenses.length > 0 ? (
          filteredExpenses.length > 0 ? (
            <>
              {/* Bulk Actions Bar for Cost Invoices */}
              {Object.keys(selectedExpenses).length > 0 && (
                <div className="bulk-banner-bar animate__animated animate__fadeIn" style={{ position: 'relative', marginBottom: '0.85rem' }}>
                  <span className="bulk-badge-white">
                    {Object.keys(selectedExpenses).length}
                  </span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'white', marginRight: '0.5rem' }}>
                    {lang === 'pl' ? 'wybrano' : 'selected'}
                  </span>

                  <div style={{ position: 'relative', display: 'inline-block' }}>
                    <button 
                      type="button"
                      className="bulk-link-btn" 
                      onClick={() => setBulkChangesDropdownOpen(!bulkChangesDropdownOpen)}
                    >
                      {lang === 'pl' ? 'Akcje masowe' : 'Bulk actions'} <span style={{ fontSize: '9px' }}>▼</span>
                    </button>
                    {bulkChangesDropdownOpen && (
                      <>
                        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 140 }} onClick={() => setBulkChangesDropdownOpen(false)} />
                        <div className="bulk-dropdown-menu">
                          <button type="button" className="dropdown-item-compact" onClick={() => handleBulkMarkPaid(true)}>
                            <CheckCircle2 size={13} style={{ color: 'hsl(var(--accent-success))' }} /> {lang === 'pl' ? 'Oznacz jako opłacone' : 'Mark as paid'}
                          </button>
                          <button type="button" className="dropdown-item-compact" onClick={() => handleBulkMarkPaid(false)}>
                            <X size={13} style={{ color: 'hsl(var(--text-muted))' }} /> {lang === 'pl' ? 'Oznacz jako nieopłacone' : 'Mark as unpaid'}
                          </button>
                          <button type="button" className="dropdown-item-compact" onClick={handleBulkCollectiveIdentifier}>
                            <FileText size={13} /> {lang === 'pl' ? 'Identyfikator zbiorczy KSeF (tytuł przelewu)' : 'KSeF collective identifier (transfer title)'}
                          </button>
                          {onDeleteExpense && (
                            <button type="button" className="dropdown-item-compact" onClick={handleBulkDelete} style={{ color: 'hsl(var(--accent-danger))' }}>
                              <Trash2 size={13} /> {lang === 'pl' ? 'Usuń wybrane' : 'Delete selected'}
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  <button 
                    type="button"
                    className="bulk-link-btn" 
                    onClick={() => setSelectedExpenses({})}
                    style={{ marginLeft: 'auto', opacity: 0.8 }}
                  >
                    {lang === 'pl' ? 'Odznacz wszystkie' : 'Clear selection'}
                  </button>
                </div>
              )}

              <div className="table-container">
                <table className={isExpandedView ? 'table-view-expanded' : 'table-view-compact'}>
                  <thead>
                    <tr>
                      <th style={{ width: '40px', textAlign: 'center' }}>
                        <input 
                          type="checkbox" 
                          checked={sortedExpenses.length > 0 && Object.keys(selectedExpenses).length === sortedExpenses.length}
                          onChange={handleBulkSelectAll}
                          aria-label="Select all cost invoices"
                        />
                      </th>
                      <th className={`sortable-th ${sortColumn === 'issueDate' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('issueDate')} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować wg daty wystawienia' : 'Click to sort by issue date'}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          {lang === 'pl' ? 'Data wystawienia' : 'Issue Date'}
                          {renderExpenseSortIcon('issueDate', true)}
                        </div>
                      </th>
                      <th className={`sortable-th ${sortColumn === 'seller' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('seller')} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować A–Z wg sprzedawcy' : 'Click to sort A–Z by seller'}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          {lang === 'pl' ? 'Sprzedawca' : 'Seller'}
                          {renderExpenseSortIcon('seller')}
                        </div>
                      </th>
                      <th className={`sortable-th ${sortColumn === 'nip' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('nip')} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować wg NIP' : 'Click to sort by NIP'}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          NIP
                          {renderExpenseSortIcon('nip')}
                        </div>
                      </th>
                      <th className={`sortable-th ${sortColumn === 'description' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('description')} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować A–Z wg opisu' : 'Click to sort A–Z by description'}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          {lang === 'pl' ? 'Opis' : 'Description'}
                          {renderExpenseSortIcon('description')}
                        </div>
                      </th>
                      <th className={`sortable-th ${sortColumn === 'ksef' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('ksef')} style={{ width: '64px', textAlign: 'center' }} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować wg statusu KSeF' : 'Click to sort by KSeF status'}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'center' }}>
                          {lang === 'pl' ? 'KSeF' : 'KSeF'}
                          {renderExpenseSortIcon('ksef')}
                        </div>
                      </th>
                      <th className={`sortable-th ${sortColumn === 'payment' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('payment')} style={{ width: '74px', textAlign: 'center' }} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować wg statusu płatności' : 'Click to sort by payment status'}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', justifyContent: 'center' }}>
                          {lang === 'pl' ? 'Płatność' : 'Payment'}
                          {renderExpenseSortIcon('payment')}
                        </div>
                      </th>
                      <th className={`sortable-th ${sortColumn === 'category' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('category')} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować wg kategorii' : 'Click to sort by category'}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          {lang === 'pl' ? 'Kategoria' : 'Category'}
                          {renderExpenseSortIcon('category')}
                        </div>
                      </th>
                      <th className={`sortable-th ${sortColumn === 'net' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('net')} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować wg kwoty netto' : 'Click to sort by net amount'}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          {lang === 'pl' ? 'Wartość netto' : 'Net Value'}
                          {renderExpenseSortIcon('net')}
                        </div>
                      </th>
                      <th className={`sortable-th ${sortColumn === 'vat' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('vat')} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować wg kwoty VAT' : 'Click to sort by VAT amount'}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          {lang === 'pl' ? 'Wartość VAT' : 'VAT Value'}
                          {renderExpenseSortIcon('vat')}
                        </div>
                      </th>
                      <th className={`sortable-th ${sortColumn === 'gross' ? 'active-sort-th' : ''}`} onClick={() => handleExpenseSort('gross')} data-tooltip={lang === 'pl' ? 'Kliknij, aby posortować wg kwoty brutto' : 'Click to sort by gross amount'} data-tooltip-pos="left">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          {lang === 'pl' ? 'Wartość brutto' : 'Gross Value'}
                          {renderExpenseSortIcon('gross')}
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedExpenses.map((exp, expIdx) => {
                      const originalIdx = expenses.indexOf(exp);
                      const expKey = getExpUniqueKey(exp, expIdx);
                      const isSelected = Boolean(selectedExpenses[expKey]);
                      const displayNet = (exp.originalNet ?? "") !== "" ? exp.originalNet : (exp.netAmount !== undefined ? exp.netAmount : exp.grossAmount);
                      const displayVat = (exp.originalVat ?? "") !== "" ? exp.originalVat : (exp.vatAmount !== undefined ? exp.vatAmount : (exp.grossAmount - displayNet));
                      const displayGross = (exp.originalGross ?? "") !== "" ? exp.originalGross : exp.grossAmount;
                      const currency = exp.currency || 'PLN';

                      return (
                        <tr key={originalIdx} className={`clickable-row ${isSelected ? 'row-selected' : ''}`} style={{ cursor: 'pointer' }}>
                          <td style={{ width: '40px', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                            <input 
                              type="checkbox" 
                              checked={isSelected}
                              onChange={(e) => handleBulkSelectRow(expKey, e.target.checked)}
                              aria-label={`Select invoice ${exp.invoiceNumber || expIdx}`}
                            />
                          </td>
                        <td onClick={() => handleOpenDetail(originalIdx)}>{formatDate(exp.issueDate)}</td>
                        <td onClick={() => handleOpenDetail(originalIdx)}>
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem' }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedPreviewExpense(exp);
                              }}
                              data-tooltip={lang === 'pl' ? 'Szczegóły i podgląd faktury' : 'Invoice details & preview'}
                              aria-label={lang === 'pl' ? 'Szczegóły i podgląd faktury' : 'Invoice details & preview'}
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
                            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPreviewExpense(exp);
                                  }}
                                  style={{
                                    background: 'none',
                                    border: 'none',
                                    padding: 0,
                                    color: 'hsl(var(--text-primary))',
                                    fontWeight: 700,
                                    fontSize: '0.9rem',
                                    cursor: 'pointer',
                                    textAlign: 'left'
                                  }}
                                  onMouseEnter={(e) => { e.currentTarget.style.color = 'hsl(var(--accent-primary))'; }}
                                  onMouseLeave={(e) => { e.currentTarget.style.color = 'hsl(var(--text-primary))'; }}
                                >
                                  {exp.invoiceNumber || (lang === 'pl' ? 'Bez numeru' : 'No number')}
                                </button>
                                {Boolean(exp.isCorrection || exp.invoice_type === 'KOR' || exp.type === 'KOR' || String(exp.invoiceNumber || '').toUpperCase().includes('KOR')) && (
                                  <span
                                    style={{
                                      backgroundColor: '#ffedd5',
                                      color: '#c2410c',
                                      padding: '0.05rem 0.35rem',
                                      borderRadius: '3px',
                                      fontSize: '0.68rem',
                                      fontWeight: 800,
                                      border: '1px solid #fed7aa'
                                    }}
                                    title={lang === 'pl' ? `Faktura korygująca kosztowa (KOR)${exp.correctedInvoiceNumber ? ` do: ${exp.correctedInvoiceNumber}` : ''}` : `Corrective cost invoice (KOR)${exp.correctedInvoiceNumber ? ` for: ${exp.correctedInvoiceNumber}` : ''}`}
                                  >
                                    KOR
                                  </span>
                                )}
                                {clientAccountant?.linked && (() => {
                                  const mKey = String(exp.issueDate || exp.date || '').slice(0, 7);
                                  const canonicalK = getCanonicalPaymentKey({ ...exp, direction: 'purchase' }) || exp.filename || String(exp.id || '');
                                  const docNote = clientClosing?.[mKey]?.docNotes?.[canonicalK];
                                  if (docNote?.flag === 'needs_info') {
                                    return (
                                      <span
                                        className="badge-unified badge-unified-warning"
                                        style={{ fontSize: '0.65rem', padding: '0.05rem 0.38rem' }}
                                        title={docNote.note || (lang === 'pl' ? 'Księgowy prosi o wyjaśnienie' : 'Accountant requested clarification')}
                                      >
                                        {lang === 'pl' ? 'Uwaga księgowego' : 'Needs info'}
                                      </span>
                                    );
                                  }
                                  if (exp.accountantApproved) {
                                    return (
                                      <span
                                        className="badge-unified badge-unified-success"
                                        style={{ fontSize: '0.65rem', padding: '0.05rem 0.38rem' }}
                                        title={lang === 'pl' ? 'Zatwierdzone przez księgowego' : 'Approved by accountant'}
                                      >
                                        ✓ {lang === 'pl' ? 'Zatwierdzone' : 'Approved'}
                                      </span>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                              <div className="density-wrap-cell" style={{ fontSize: '0.78rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', marginTop: '0.1rem', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }} title={exp.sellerName}>
                                <span>{exp.sellerName}</span>
                                {isSellerPrepaid(exp, settings?.prepaidSellers) && (
                                  <span
                                    style={{
                                      fontSize: '0.64rem',
                                      fontWeight: 700,
                                      padding: '0.06rem 0.38rem',
                                      borderRadius: '999px',
                                      backgroundColor: 'hsla(var(--accent-info) / 0.14)',
                                      color: 'hsl(var(--accent-info))'
                                    }}
                                    title={lang === 'pl' ? 'Sprzedawca przedpłacony (Prepaid) — faktury KSeF bez znacznika Zapłacono są automatycznie rozliczane' : 'Prepaid seller — incoming KSeF invoices without Zaplacono are auto-marked Paid'}
                                  >
                                    Prepaid
                                  </span>
                                )}
                              </div>
                              <div className="list-phone-meta"><strong>{formatCurrency(displayGross, currency)}</strong></div>
                              {(exp.ksef_ref || exp.ksefNumber) && (
                                <div className="density-secondary-meta" style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 500, marginTop: '0.1rem', fontFamily: 'monospace' }}>
                                  <span style={{ color: '#94a3b8' }}>Numer KSeF: </span>{exp.ksef_ref || exp.ksefNumber}
                                </div>
                              )}
                              {exp.correctedInvoiceNumber && (
                                <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-muted))', marginTop: '0.1rem' }}>
                                  • {lang === 'pl' ? 'Koryguje:' : 'Corrects:'} {exp.correctedInvoiceNumber}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td onClick={() => handleOpenDetail(originalIdx)} style={{ fontWeight: 600, color: 'hsl(var(--accent-info))' }}>
                          {exp.sellerNip || '—'}
                        </td>
                        {(() => {
                          const fullDesc = exp.items?.map(i => i.name).filter(Boolean).join(', ') || exp.description || '';
                          return (
                            <td
                              className="density-wrap-cell"
                              onClick={() => handleOpenDetail(originalIdx)}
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
                        <td style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          {(() => {
                            const isFromKsef = Boolean(
                              exp.ksef_ref ||
                              exp.ksefNumber ||
                              exp.filename?.startsWith('ksef_') ||
                              exp.source === 'ksef'
                            );
                            const ksefRefNum =
                              exp.ksef_ref ||
                              exp.ksefNumber ||
                              (exp.filename?.startsWith('ksef_')
                                ? exp.filename.replace(/^ksef_/, '').replace(/\.xml$/i, '').replace(/_/g, '-')
                                : '');

                            if (isFromKsef) {
                              return (
                                <span
                                  className="status-icon-circle status-icon-success"
                                  style={{ cursor: 'default' }}
                                  aria-label="KSeF"
                                  data-tooltip={
                                    ksefRefNum
                                      ? `KSeF ID: ${ksefRefNum}`
                                      : (lang === 'pl' ? 'Faktura kosztowa pobrana z KSeF' : 'Cost invoice synced from KSeF')
                                  }
                                >
                                  <CheckCircle2 size={15} />
                                </span>
                              );
                            }

                            return (
                              <span
                                className="status-icon-circle status-icon-info"
                                style={{ cursor: 'default' }}
                                aria-label="JPK / Ewidencja"
                                data-tooltip={
                                  lang === 'pl'
                                    ? 'Wprowadzono ręcznie — ujęto w JPK_V7M i KPiR (faktur zakupowych zagranicznych i spoza KSeF nabywca nie wysyła do KSeF zgodnie z art. 106ga ustawy o VAT)'
                                    : 'Entered manually — included in JPK_V7M & KPiR (foreign & non-KSeF purchase invoices are not uploaded to KSeF by the buyer under Art. 106ga VAT Act)'
                                }
                              >
                                <CheckCircle2 size={15} />
                              </span>
                            );
                          })()}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {exp.isPaid ? (() => {
                            const isKsefAutoPaid = exp.paymentSource === 'ksef';
                            const ts = exp.paymentTimestamp || exp.paymentDate;
                            return (
                              <button
                                type="button"
                                className="status-icon-circle status-icon-success"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!isKsefAutoPaid) {
                                    handleOpenPaymentModal(exp);
                                  }
                                }}
                                style={{ cursor: isKsefAutoPaid ? 'help' : 'pointer' }}
                                aria-label={lang === 'pl' ? 'Opłacone' : 'Paid'}
                                title={
                                  lang === 'pl'
                                    ? (isKsefAutoPaid ? `Opłacono wg XML KSeF: ${ts || 'Tak'} (zablokowane przed edycją)` : `Opłacono: ${ts || 'Tak'}. Kliknij, aby zmienić datę lub kwotę.`)
                                    : (isKsefAutoPaid ? `Paid in KSeF XML: ${ts || 'Yes'} (locked)` : `Paid on: ${ts || 'Yes'}. Click to change date.`)
                                }
                              >
                                <CheckCircle2 size={15} />
                              </button>
                            );
                          })() : (
                            <button
                              type="button"
                              className="status-icon-circle status-icon-warning"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenPaymentModal(exp);
                              }}
                              aria-label={lang === 'pl' ? 'Nieopłacone' : 'Unpaid'}
                              title={lang === 'pl' ? 'Nieopłacone — kliknij, aby zarejestrować płatność' : 'Unpaid — click to register payment'}
                            >
                              <Clock size={15} />
                            </button>
                          )}
                        </td>
                        <td>
                          <select 
                            value={exp.category} 
                            onChange={(e) => onUpdateExpenseCategory(originalIdx, e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            className="form-input" 
                            style={{ padding: '0.15rem 0.35rem', fontSize: '0.8rem', width: 'auto', display: 'inline-block' }}
                          >
                            <option value="Software">{lang === 'pl' ? 'Oprogramowanie / IT' : 'Software & IT'}</option>
                            <option value="Car">{lang === 'pl' ? 'Paliwo / Samochód' : 'Fuel & Vehicle'}</option>
                            <option value="Office">{lang === 'pl' ? 'Biuro / Materiały' : 'Office & Supplies'}</option>
                            <option value="Utilities">{lang === 'pl' ? 'Telekomunikacja / Media' : 'Telecom & Utilities'}</option>
                            <option value="Equipment">{lang === 'pl' ? 'Sprzęt / Elektronika' : 'Equipment & Hardware'}</option>
                            <option value="Services">{lang === 'pl' ? 'Usługi / Szkolenia' : 'Services & Training'}</option>
                            <option value="Marketing">{lang === 'pl' ? 'Marketing / Reklama' : 'Marketing & Advertising'}</option>
                            <option value="Other">{lang === 'pl' ? 'Inne koszty' : 'Other'}</option>
                          </select>
                          {(() => {
                            const info = explainBookkeepingStatus(exp, 'expense', settings, lang);
                            if (!info.includedInTaxBook) return null;
                            return (
                              <span
                                title={info.reason}
                                style={{
                                  marginLeft: '0.35rem',
                                  fontSize: '0.68rem',
                                  fontWeight: 700,
                                  padding: '0.12rem 0.4rem',
                                  borderRadius: '4px',
                                  backgroundColor: info.includedInTaxBook ? 'hsla(var(--accent-success) / 0.14)' : 'hsla(var(--accent-warning) / 0.14)',
                                  color: info.includedInTaxBook ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-warning))',
                                  cursor: 'help'
                                }}
                              >
                                {info.badge}
                              </span>
                            );
                          })()}
                        </td>
                        <td onClick={() => handleOpenDetail(originalIdx)} style={{ fontWeight: 600 }}>
                          {formatCurrency(displayNet, currency)}
                        </td>
                        <td onClick={() => handleOpenDetail(originalIdx)} style={{ color: 'hsl(var(--text-secondary))' }}>
                          {formatCurrency(displayVat, currency)}
                        </td>
                        <td onClick={() => handleOpenDetail(originalIdx)} style={{ fontWeight: 600, color: 'hsl(var(--accent-danger))' }}>
                          {formatCurrency(displayGross, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          ) : (
            <div style={{ textAlign: 'center', padding: '3.5rem 1.5rem', color: 'hsl(var(--text-secondary))' }}>
              <FileText size={44} style={{ opacity: 0.22, marginBottom: '0.6rem' }} />
              <div style={{ fontSize: '0.92rem', fontWeight: 600, color: 'hsl(var(--text-primary))', marginBottom: '0.25rem' }}>
                {lang === 'pl' 
                  ? `Brak wydatków za okres ${months[activeMonth - 1]?.namePl || months[activeMonth - 1]?.name || activeMonth} ${activeYear}`
                  : `No expense records found for ${months[activeMonth - 1]?.name || activeMonth} ${activeYear}`}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))' }}>
                {lang === 'pl'
                  ? 'Zeskanuj paragon lub wprowadź nową fakturę kosztową'
                  : 'Scan a receipt or add a new cost invoice to reduce your tax base'}
              </div>
            </div>
          )
        ) : (
          <div style={{ textAlign: 'center', padding: '3.5rem 1.5rem', color: 'hsl(var(--text-secondary))' }}>
            <FileText size={44} style={{ opacity: 0.22, marginBottom: '0.6rem' }} />
            <div style={{ fontSize: '0.92rem', fontWeight: 600, color: 'hsl(var(--text-primary))', marginBottom: '0.25rem' }}>
              {lang === 'pl' ? 'Brak wprowadzonych wydatków' : 'No expense records logged yet'}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))' }}>
              {lang === 'pl'
                ? 'Dodaj pierwszy wydatek, aby odliczyć VAT i koszty uzyskania przychodów'
                : 'Add your first expense to track deductible costs and VAT deductions'}
            </div>
          </div>
        )}
      </div>

      {/* 2. On-demand Manual Cost Entry Panel */}
      {showScannerDropdown && (
      <div id="expense-scanner-card" className="glass-panel animate__animated animate__fadeIn" style={{ padding: '1.25rem 1.5rem', marginTop: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', paddingBottom: '0.9rem', borderBottom: '1px solid hsl(var(--border-color) / 0.4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              width: '32px', height: '32px', borderRadius: '8px',
              backgroundColor: 'hsla(var(--accent-primary) / 0.15)', color: 'hsl(var(--accent-primary))',
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
            }}>
              <FileText size={16} />
            </div>
            <div>
              <div style={{ fontSize: '0.98rem', fontWeight: 700, fontFamily: 'var(--font-heading)' }}>
                {lang === 'pl' ? 'Dodaj wydatek — Wprowadzanie ręczne' : 'Add Cost Expense — Manual Input'}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))' }}>
                {lang === 'pl'
                  ? 'Dla dokumentów spoza KSeF (np. zagraniczne usługi, paragony). Trafia bezpośrednio do JPK_V7M i KPiR.'
                  : 'For non-KSeF invoices (foreign services, receipts). Recorded directly into JPK_V7M and KPiR.'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowScannerDropdown(false)}
            className="btn btn-secondary"
            style={{ padding: '0.35rem 0.6rem', minHeight: '36px', fontSize: '0.8rem' }}
            aria-label={lang === 'pl' ? 'Zamknij' : 'Close'}
            title={lang === 'pl' ? 'Zamknij' : 'Close'}
          >
            ✕
          </button>
        </div>

        <div style={{ marginTop: '1.1rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '1.5rem' }}>
              {/* Manual Form Section */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <h4 style={{ fontSize: '1.05rem', margin: 0, fontWeight: 700 }}>
                  {lang === 'pl' ? 'Wprowadź dane faktury kosztowej / paragonu' : 'Enter Cost Invoice / Receipt Details'}
                </h4>
                
                {parsedData ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    {String(parsedData.issueDate || '') >= '2027-01-01' && (parsedData.sellerCountry || 'PL') === 'PL' && Number(String(parsedData.vatAmount || 0).replace(',', '.')) > 0 && (
                      <div role="note" style={{ fontSize: '0.8rem', lineHeight: 1.45, padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid hsl(var(--accent-warning) / 0.4)', background: 'hsl(var(--accent-warning) / 0.1)', color: 'hsl(var(--text-primary))' }}>
                        {lang === 'pl'
                          ? 'Od 1 stycznia 2027 r. paragon z NIP (do 450 zł) nie jest już fakturą, a polscy sprzedawcy wystawiają faktury w KSeF. VAT odliczysz tylko z faktury — pobierz ją synchronizacją KSeF zamiast wpisywać ręcznie. Wpis ręczny zostaw dla dokumentów spoza KSeF.'
                          : 'From 1 January 2027 a receipt with NIP (up to 450 PLN) no longer counts as an invoice, and Polish sellers issue invoices in KSeF. VAT can be deducted only from an invoice — fetch it with KSeF sync instead of typing it in. Keep manual entry for documents outside KSeF.'}
                      </div>
                    )}
                    <div className="form-group">
                      <label className="form-label">{lang === 'pl' ? 'Nazwa sprzedawcy' : 'Seller Name'}</label>
                      <input
                        type="text"
                        name="sellerName"
                        className="form-input"
                        value={parsedData.sellerName || ''}
                        onChange={handleParsedDataChange}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label">{lang === 'pl' ? 'Nazwa / Opis pozycji (towar / usługa)' : 'Item Description / Name'}</label>
                      <input
                        type="text"
                        name="description"
                        className="form-input"
                        value={parsedData.description || ''}
                        onChange={handleParsedDataChange}
                        placeholder={lang === 'pl' ? 'np. Sprzęt biurowy / Licencja oprogramowania...' : 'e.g. Office equipment / Software license...'}
                      />
                    </div>

                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">{lang === 'pl' ? 'NIP / VAT ID sprzedawcy' : 'Seller NIP / VAT ID'}</label>
                        <input
                          type="text"
                          name="sellerNip"
                          className="form-input"
                          value={parsedData.sellerNip || ''}
                          onChange={handleParsedDataChange}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{lang === 'pl' ? 'Kraj sprzedawcy (ISO, np. PL, DE, AE, US)' : 'Seller Country (ISO, e.g. PL, DE, AE, US)'}</label>
                        <input
                          type="text"
                          name="sellerCountry"
                          maxLength={2}
                          className="form-input"
                          value={parsedData.sellerCountry || ''}
                          onChange={(e) => handleParsedDataChange({ target: { name: 'sellerCountry', value: e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) } })}
                          placeholder="PL"
                          style={{ fontFamily: 'monospace' }}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{lang === 'pl' ? 'Numer faktury' : 'Invoice Number'}</label>
                        <input
                          type="text"
                          name="invoiceNumber"
                          className="form-input"
                          value={parsedData.invoiceNumber || ''}
                          onChange={handleParsedDataChange}
                        />
                      </div>
                    </div>

                    <div className="form-group" style={{ marginBottom: '0.65rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', cursor: 'pointer', color: 'hsl(var(--text-secondary))' }}>
                        <input
                          type="checkbox"
                          name="reverseCharge"
                          checked={Boolean(parsedData.reverseCharge)}
                          onChange={(e) => handleParsedDataChange({ target: { name: 'reverseCharge', value: e.target.checked } })}
                        />
                        <span>{lang === 'pl' ? 'Import usług / Odwrotne obciążenie (zagraniczna faktura bez polskiego VAT)' : 'Import of Services / Reverse Charge (foreign invoice without Polish VAT)'}</span>
                      </label>
                    </div>

                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">{lang === 'pl' ? 'Data wystawienia' : 'Issue Date'}</label>
                        <input
                          type="date"
                          name="issueDate"
                          className="form-input"
                          value={parsedData.issueDate || ''}
                          onChange={handleParsedDataChange}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{lang === 'pl' ? 'Kategoria kosztu' : 'Category'}</label>
                        <select
                          name="category"
                          className="form-input"
                          value={parsedData.category || 'Software'}
                          onChange={handleParsedDataChange}
                        >
                          <option value="Software">{lang === 'pl' ? 'Oprogramowanie / IT' : 'Software & IT'}</option>
                          <option value="Car">{lang === 'pl' ? 'Paliwo / Samochód' : 'Fuel & Vehicle'}</option>
                          <option value="Office">{lang === 'pl' ? 'Biuro / Materiały' : 'Office & Supplies'}</option>
                          <option value="Utilities">{lang === 'pl' ? 'Telekomunikacja / Media' : 'Telecom & Utilities'}</option>
                          <option value="Equipment">{lang === 'pl' ? 'Sprzęt / Elektronika' : 'Equipment & Hardware'}</option>
                          <option value="Services">{lang === 'pl' ? 'Usługi / Szkolenia' : 'Services & Training'}</option>
                          <option value="Marketing">{lang === 'pl' ? 'Marketing / Reklama' : 'Marketing & Advertising'}</option>
                          <option value="Other">{lang === 'pl' ? 'Inne koszty' : 'Other'}</option>
                        </select>
                      </div>
                    </div>

                    {parsedData.category === 'Car' && (
                      <div className="form-group" style={{ marginBottom: '0.85rem' }}>
                        <label className="form-label" style={{ fontSize: '0.8rem', color: 'hsl(var(--accent-primary))', fontWeight: 600 }}>
                          {lang === 'pl' ? 'Odliczenie kosztów pojazdu (PIT / VAT)' : 'Vehicle Deduction Rate (PIT / VAT)'}
                        </label>
                        <select
                          name="vehicleDeduction"
                          className="form-input"
                          value={defaultVehicleDeduction(parsedData, settings)}
                          onChange={handleParsedDataChange}
                          style={{ fontSize: '0.85rem', borderColor: 'hsla(var(--accent-primary) / 0.5)' }}
                        >
                          <option value="company_mixed">
                            {lang === 'pl' ? '75% PIT / 50% VAT — Samochód firmowy (użytek mieszany / Art. 23 ust. 1 pkt 46a)' : '75% PIT / 50% VAT — Company car (mixed use)'}
                          </option>
                          <option value="private_mixed">
                            {lang === 'pl' ? '20% PIT / 50% VAT — Samochód prywatny w działalności (Art. 23 ust. 1 pkt 46)' : '20% PIT / 50% VAT — Private car in business'}
                          </option>
                          <option value="company_full">
                            {lang === 'pl' ? '100% PIT / 100% VAT — Wyłącznie służbowy (VAT-26 + kilometrówka)' : '100% PIT / 100% VAT — 100% Business (VAT-26 log)'}
                          </option>
                        </select>
                      </div>
                    )}

                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">{lang === 'pl' ? 'Waluta' : 'Currency'}</label>
                        <select
                          name="currency"
                          className="form-input"
                          value={parsedData.currency || 'PLN'}
                          onChange={handleParsedDataChange}
                        >
                          <option value="PLN">PLN</option>
                          <option value="EUR">EUR</option>
                          <option value="USD">USD</option>
                          <option value="GBP">GBP</option>
                          <option value="CHF">CHF</option>
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">{lang === 'pl' ? 'Wartość netto' : 'Net Amount'}</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          name="netAmount"
                          className="form-input"
                          value={parsedData.netAmount ?? ''}
                          onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: true, lang, onReject: (msg) => toast.warning(msg) })}
                          onChange={handleParsedDataChange}
                        />
                      </div>
                    </div>

                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">VAT Rate (%)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          name="vatRate"
                          className="form-input"
                          value={parsedData.vatRate !== undefined ? parsedData.vatRate : 23}
                          onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang, onReject: (msg) => toast.warning(msg) })}
                          onChange={handleParsedDataChange}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">{lang === 'pl' ? 'Kwota VAT' : 'VAT Amount'}</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          name="vatAmount"
                          className="form-input"
                          value={parsedData.vatAmount ?? ''}
                          onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: true, lang, onReject: (msg) => toast.warning(msg) })}
                          onChange={handleParsedDataChange}
                        />
                      </div>
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 700 }}>{lang === 'pl' ? 'Kwota brutto' : 'Gross Amount'}</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        name="grossAmount"
                        className="form-input"
                        value={parsedData.grossAmount ?? ''}
                        onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: true, lang, onReject: (msg) => toast.warning(msg) })}
                        onChange={handleParsedDataChange}
                        style={{ fontWeight: 'bold', borderColor: 'hsl(var(--accent-primary))' }}
                      />
                    </div>

                    <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ flex: 1, padding: '0.65rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'hsl(var(--accent-danger))' }}
                        onClick={() => {
                          setParsedData(null);
                          setShowScannerDropdown(false);
                        }}
                        title={lang === 'pl' ? 'Anuluj bez zapisywania' : 'Cancel without saving'}
                      >
                        <Trash2 size={15} /> {lang === 'pl' ? 'Odrzuć' : 'Discard'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ flex: 2, padding: '0.65rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}
                        onClick={() => {
                          handleSaveExpense();
                          setShowScannerDropdown(false);
                        }}
                      >
                        <CheckCircle size={16} /> {lang === 'pl' ? 'Zatwierdź i dodaj do kosztów' : 'Confirm & Save Expense'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{
                    flexGrow: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'hsl(var(--text-muted))',
                    padding: '2rem',
                    minHeight: '200px'
                  }}>
                    <FileText size={32} style={{ marginBottom: '0.5rem', opacity: 0.4 }} />
                    <p style={{ margin: 0, fontSize: '0.85rem' }}>{lang === 'pl' ? 'Brak aktywnego formularza.' : 'No expense form open.'}</p>
                    <p style={{ fontSize: '0.75rem', marginTop: '0.25rem', color: 'hsl(var(--text-secondary))', textAlign: 'center' }}>
                      {lang === 'pl' 
                        ? 'Kliknij przycisk „+”, aby dodać fakturę kosztową ręcznie.' 
                        : 'Click the "+" button to enter a cost invoice manually.'
                      }
                    </p>
                  </div>
                )}
              </div>

            </div>
          </div>
      </div>
      )}
      
      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        .spin-animation {
          animation: spin 1s linear infinite;
        }
        .clickable-row:hover {
          background-color: hsla(var(--text-primary) / 0.03);
        }
        .dropdown-item {
          padding: 0.5rem 1rem;
          background: none;
          border: none;
          color: hsl(var(--text-primary));
          text-align: left;
          font-size: 0.85rem;
          cursor: pointer;
          width: 100%;
        }
        .dropdown-item:hover {
          background-color: hsla(var(--accent-primary) / 0.15);
          color: hsl(var(--accent-primary));
        }
        .dropdown-item-link {
          padding: 0.5rem 1rem;
          color: hsl(var(--text-primary));
          text-align: left;
          font-size: 0.85rem;
          display: block;
        }
        .dropdown-item-link:hover {
          background-color: hsla(var(--accent-primary) / 0.15);
          color: hsl(var(--accent-primary));
        }
        .custom-file-upload:hover {
          border-color: hsl(var(--accent-primary)) !important;
          background-color: hsla(var(--accent-primary) / 0.05) !important;
        }
      `}</style>

      {/* Full-Screen Dark Blur Overlay PDF Preview Modal via Portal */}
      <DocumentViewer
        open={Boolean(selectedPreviewExpense)}
        onClose={() => setSelectedPreviewExpense(null)}
        title={lang === 'pl' ? 'Faktury kosztowe' : 'Cost invoices'}
        periods={buildMonthPeriods(expenses, (e) => normalizeDateToYmd(e.issueDate || e.date_issued), lang)}
        period={docMonthKey(normalizeDateToYmd(selectedPreviewExpense?.issueDate || selectedPreviewExpense?.date_issued))}
        onPeriodChange={(m) => {
          const first = expenses
            .filter(e => docMonthKey(normalizeDateToYmd(e.issueDate || e.date_issued)) === m)
            .sort((x, y) => normalizeDateToYmd(x.issueDate).localeCompare(normalizeDateToYmd(y.issueDate)))[0];
          if (first) setSelectedPreviewExpense(first);
        }}
        items={(() => {
          const keyOf = (e) => e.filename || e.invoiceNumber || e.id || '';
          const m = docMonthKey(normalizeDateToYmd(selectedPreviewExpense?.issueDate || selectedPreviewExpense?.date_issued));
          const list = expenses
            .filter(e => docMonthKey(normalizeDateToYmd(e.issueDate || e.date_issued)) === m)
            .sort((x, y) => normalizeDateToYmd(x.issueDate).localeCompare(normalizeDateToYmd(y.issueDate)));
          return list.map(e => ({
            key: keyOf(e),
            title: e.invoiceNumber || e.filename || (lang === 'pl' ? 'Faktura kosztowa' : 'Cost invoice'),
            subtitle: e.sellerName || (typeof e.seller === 'object' ? e.seller?.name : e.seller) || '',
            amount: formatPLN(e.grossAmount ?? 0),
            date: formatDate(e.issueDate),
            status: docPaymentStatus(e, lang),
            doc: e
          }));
        })()}
        activeKey={selectedPreviewExpense ? (selectedPreviewExpense.filename || selectedPreviewExpense.invoiceNumber || selectedPreviewExpense.id || '') : null}
        onSelect={(k) => {
          const e = expenses.find(x => (x.filename || x.invoiceNumber || x.id || '') === k);
          if (e) setSelectedPreviewExpense(e);
        }}
        settings={settings}
        lang={lang}
        details={selectedPreviewExpense ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', fontSize: '0.82rem' }}>
            <div>
              <div className="dv-group" style={{ padding: '0 0 0.3rem' }}>{lang === 'pl' ? 'Szczegóły dokumentu' : 'Document details'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <div><strong>{lang === 'pl' ? 'Numer:' : 'Number:'}</strong> {selectedPreviewExpense.invoiceNumber || '—'}</div>
                <div><strong>{lang === 'pl' ? 'Sprzedawca:' : 'Seller:'}</strong> {selectedPreviewExpense.sellerName || '—'}</div>
                {selectedPreviewExpense.sellerNip && <div><strong>NIP:</strong> {selectedPreviewExpense.sellerNip}</div>}
                <div><strong>{lang === 'pl' ? 'Data wystawienia:' : 'Issue date:'}</strong> {formatDate(selectedPreviewExpense.issueDate)}</div>
                <div><strong>{lang === 'pl' ? 'Brutto:' : 'Gross:'}</strong> <span className="dv-num">{formatPLN(selectedPreviewExpense.grossAmount ?? 0)}</span></div>
                {(selectedPreviewExpense.ksefNumber || selectedPreviewExpense.ksef_ref) && (
                  <div style={{ wordBreak: 'break-all' }}><strong>Numer KSeF:</strong> <span style={{ fontFamily: 'monospace', fontSize: '0.76rem' }}>{selectedPreviewExpense.ksefNumber || selectedPreviewExpense.ksef_ref}</span></div>
                )}
              </div>
            </div>
            {(selectedPreviewExpense.splitPayment || selectedPreviewExpense.cashAccounting || selectedPreviewExpense.reverseCharge) && (
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                {selectedPreviewExpense.splitPayment && <span className="badge" title={lang === 'pl' ? 'Mechanizm podzielonej płatności' : 'Split payment'}>MPP</span>}
                {selectedPreviewExpense.cashAccounting && <span className="badge">{lang === 'pl' ? 'Metoda kasowa' : 'Cash accounting'}</span>}
                {selectedPreviewExpense.reverseCharge && <span className="badge">{lang === 'pl' ? 'Odwrotne obciążenie' : 'Reverse charge'}</span>}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <button
                type="button"
                className="btn"
                onClick={() => handleOpenPaymentModal(selectedPreviewExpense)}
                style={{ justifyContent: 'center', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#fff', border: 'none', backgroundColor: selectedPreviewExpense.isPaid ? '#16a34a' : '#e11d48' }}
              >
                {selectedPreviewExpense.isPaid
                  ? `✓ ${lang === 'pl' ? 'Opłacono' : 'Paid'} (${selectedPreviewExpense.paymentDate || (lang === 'pl' ? 'Tak' : 'Yes')})`
                  : <><Clock size={13} /> {lang === 'pl' ? 'Zarejestruj płatność' : 'Register payment'}</>}
              </button>
              {selectedPreviewExpense.bankAccount && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    navigator.clipboard.writeText(selectedPreviewExpense.bankAccount.replace(/\s+/g, ''));
                    toast.success(lang === 'pl' ? `Skopiowano IBAN: ${selectedPreviewExpense.bankAccount}` : `Copied IBAN: ${selectedPreviewExpense.bankAccount}`);
                  }}
                  style={{ justifyContent: 'center' }}
                >
                  {lang === 'pl' ? 'Kopiuj IBAN' : 'Copy IBAN'}
                </button>
              )}
              {formatKsefReferenceNumber(selectedPreviewExpense) && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      const ksefNo = formatKsefReferenceNumber(selectedPreviewExpense);
                      navigator.clipboard.writeText(ksefNo);
                      toast.success(lang === 'pl' ? `Skopiowano numer KSeF: ${ksefNo}` : `Copied KSeF number: ${ksefNo}`);
                    }}
                    style={{ justifyContent: 'center' }}
                  >
                    {lang === 'pl' ? 'Kopiuj numer KSeF (tytuł przelewu)' : 'Copy KSeF number (transfer title)'}
                  </button>
                  <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.4 }}>
                    {lang === 'pl'
                      ? 'Od 1 stycznia 2027 r. czynny podatnik VAT, płacąc przelewem innemu czynnemu podatnikowi VAT za fakturę z KSeF, podaje w tytule jej numer KSeF (także w MPP).'
                      : 'From 1 January 2027 an active VAT payer paying another active VAT payer by transfer for a KSeF invoice must put its KSeF number in the transfer title (split payment included).'}
                  </div>
                </>
              )}
            </div>
          </div>
        ) : null}
      />

      {/* Payment Registration Modal */}
      {paymentModalExpense && createPortal(
        <div 
          className="modal-backdrop" 
          style={{ 
            position: 'fixed', 
            inset: 0, 
            backgroundColor: 'rgba(0,0,0,0.65)', 
            backdropFilter: 'blur(4px)', 
            zIndex: 10000, 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => setPaymentModalExpense(null)}
        >
          <div 
            className="glass-panel" 
            style={{ 
              maxWidth: '460px', 
              width: '100%', 
              backgroundColor: 'hsl(var(--bg-surface))', 
              borderRadius: 'var(--radius-lg, 12px)', 
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.4)',
              padding: '1.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1.15rem',
              border: '1px solid hsl(var(--border-color))'
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Clock size={20} style={{ color: 'hsl(var(--accent-primary))' }} />
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>
                  {lang === 'pl' ? 'Rejestracja płatności kosztu' : 'Register Cost Payment'}
                </h3>
              </div>
              <button 
                type="button" 
                onClick={() => setPaymentModalExpense(null)}
                style={{ background: 'none', border: 'none', color: 'hsl(var(--text-secondary))', cursor: 'pointer', padding: '0.25rem' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Document Info Summary */}
            <div style={{ 
              padding: '0.25rem 0 0.75rem', 
              borderBottom: '1px solid hsl(var(--border-color) / 0.5)',
              fontSize: '0.83rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.35rem'
            }}>
              <div>
                <span style={{ color: 'hsl(var(--text-secondary))' }}>{lang === 'pl' ? 'Faktura:' : 'Invoice:'} </span>
                <strong>{paymentModalExpense.invoiceNumber || '—'}</strong>
              </div>
              <div>
                <span style={{ color: 'hsl(var(--text-secondary))' }}>{lang === 'pl' ? 'Sprzedawca:' : 'Seller:'} </span>
                <span style={{ fontWeight: 500 }}>{paymentModalExpense.sellerName || '—'}</span>
              </div>
              <div>
                <span style={{ color: 'hsl(var(--text-secondary))' }}>{lang === 'pl' ? 'Wartość brutto:' : 'Total Gross:'} </span>
                <strong style={{ color: 'hsl(var(--accent-danger))' }}>
                  {formatCurrency(paymentModalExpense.originalGross !== undefined ? paymentModalExpense.originalGross : (paymentModalExpense.grossAmount !== undefined ? paymentModalExpense.grossAmount : paymentModalExpense.summary?.gross || 0), paymentModalExpense.currency)}
                </strong>
              </div>
            </div>

            {/* Form inputs */}
            <form onSubmit={handleConfirmPayment} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.35rem', fontSize: '0.82rem', fontWeight: 600 }}>
                  <Calendar size={14} /> {lang === 'pl' ? 'Rzeczywista data płatności' : 'Actual Payment Date'} <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input 
                  type="date"
                  className="form-input"
                  required
                  value={paymentDateInput}
                  onChange={e => setPaymentDateInput(e.target.value)}
                  style={{ fontSize: '0.88rem' }}
                />
                <span style={{ fontSize: '0.72rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem' }}>
                  {lang === 'pl' ? 'Wybierz dzień, w którym przelew został faktycznie zrealizowany.' : 'Select the exact date when the payment was actually completed.'}
                </span>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.35rem', fontSize: '0.82rem', fontWeight: 600 }}>
                  {lang === 'pl' ? 'Zapłacona kwota' : 'Amount Paid'} ({paymentModalExpense.currency || 'PLN'}) <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input 
                  type="text"
                  inputMode="decimal"
                  className="form-input"
                  required
                  value={paidAmountInput}
                  onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: Number(paymentModalExpense.originalGross ?? paymentModalExpense.grossAmount ?? paymentModalExpense.summary?.gross ?? 0) < 0, lang, onReject: (msg) => toast.warning(msg) })}
                  onChange={e => setPaidAmountInput(sanitizeDecimalInput(e.target.value, { allowNegative: Number(paymentModalExpense.originalGross ?? paymentModalExpense.grossAmount ?? paymentModalExpense.summary?.gross ?? 0) < 0, maxDecimals: 2, lang, onReject: (msg) => toast.warning(msg) }))}
                  style={{ fontSize: '0.88rem' }}
                />
              </div>

              {/* Balance preview */}
              {(() => {
                const totalGross = Number(paymentModalExpense.originalGross !== undefined ? paymentModalExpense.originalGross : (paymentModalExpense.grossAmount !== undefined ? paymentModalExpense.grossAmount : paymentModalExpense.summary?.gross || 0));
                const parsedPreview = parseFloat(String(paidAmountInput).replace(',', '.'));
                const enteredAmt = Number.isFinite(parsedPreview) ? parsedPreview : 0;
                const remaining = totalGross < 0 ? Math.min(0, totalGross - enteredAmt) : Math.max(0, totalGross - enteredAmt);
                const curr = paymentModalExpense.currency || 'PLN';
                const isSettledPreview = totalGross < 0 ? enteredAmt <= totalGross : (enteredAmt >= totalGross && totalGross > 0);

                if (isSettledPreview) {
                  return (
                    <div style={{
                      padding: '0.6rem 0.8rem',
                      borderRadius: '6px',
                      backgroundColor: 'hsla(var(--accent-success) / 0.12)',
                      border: '1px solid hsla(var(--accent-success) / 0.3)',
                      color: 'hsl(var(--accent-success))',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem'
                    }}>
                      <CheckCircle2 size={16} />
                      {lang === 'pl' ? `Opłacono w całości (Pozostało: 0,00 ${curr})` : `Fully paid (Remaining balance: 0.00 ${curr})`}
                    </div>
                  );
                }
                return (
                  <div style={{
                    padding: '0.6rem 0.8rem',
                    borderRadius: '6px',
                    backgroundColor: 'hsla(var(--accent-warning) / 0.12)',
                    border: '1px solid hsla(var(--accent-warning) / 0.3)',
                    color: 'hsl(var(--accent-warning))',
                    fontSize: '0.82rem',
                    fontWeight: 600
                  }}>
                    {lang === 'pl' ? `Pozostało do zapłaty: ${formatCurrency(remaining, curr)}` : `Remaining to be paid: ${formatCurrency(remaining, curr)}`}
                  </div>
                );
              })()}

              {/* Prepaid / Auto-Charged Seller Rule Checkbox */}
              {Boolean(getSellerIdentity(paymentModalExpense).key) && onSaveSettings && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.55rem',
                    padding: '0.65rem 0.8rem',
                    borderRadius: '8px',
                    backgroundColor: markSellerPrepaidInput ? 'hsla(var(--accent-info) / 0.1)' : 'hsla(var(--text-primary) / 0.03)',
                    border: `1px solid ${markSellerPrepaidInput ? 'hsla(var(--accent-info) / 0.4)' : 'hsla(var(--border-color) / 0.6)'}`,
                    cursor: 'pointer',
                    fontSize: '0.8rem',
                    lineHeight: 1.4
                  }}
                >
                  <input
                    type="checkbox"
                    checked={markSellerPrepaidInput}
                    onChange={(e) => setMarkSellerPrepaidInput(e.target.checked)}
                    style={{ marginTop: '0.18rem', flexShrink: 0 }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                      {lang === 'pl'
                        ? 'Oznacz tego sprzedawcę jako usługę przedpłaconą (Prepaid / Auto-płatność)'
                        : 'Mark this seller as a Prepaid / Auto-Charged service'}
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                      {lang === 'pl'
                        ? 'Wszystkie obecne nieopłacone oraz przyszłe faktury z KSeF od tego sprzedawcy będą automatycznie oznaczane jako opłacone w dacie wystawienia/sprzedaży.'
                        : 'All current unpaid & future KSeF invoices from this seller will automatically be marked Paid on their issue/sale date.'}
                    </div>
                  </div>
                </label>
              )}

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem', gap: '0.75rem' }}>
                {paymentModalExpense.isPaid ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ color: 'hsl(var(--accent-danger))', borderColor: 'hsla(var(--accent-danger) / 0.3)', fontSize: '0.78rem', padding: '0.4rem 0.65rem' }}
                    onClick={() => {
                      if (onToggleExpensePayment) {
                        onToggleExpensePayment(paymentModalExpense, {
                          isPaid: false,
                          paidAmount: 0,
                          paymentDate: null,
                          paymentTimestamp: null
                        });
                      }
                      if (selectedPreviewExpense && (selectedPreviewExpense.invoiceNumber === paymentModalExpense.invoiceNumber || selectedPreviewExpense.filename === paymentModalExpense.filename)) {
                        setSelectedPreviewExpense(prev => ({
                          ...prev,
                          isPaid: false,
                          paidAmount: 0,
                          paymentDate: null,
                          paymentTimestamp: null
                        }));
                      }
                      setPaymentModalExpense(null);
                      toast.info(lang === 'pl' ? 'Oznaczono jako nieopłacone' : 'Marked as unpaid');
                    }}
                  >
                    {lang === 'pl' ? 'Cofnij opłacenie' : 'Revert to Unpaid'}
                  </button>
                ) : <div />}

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button 
                    type="button" 
                    className="btn btn-secondary"
                    onClick={() => setPaymentModalExpense(null)}
                    style={{ fontSize: '0.82rem' }}
                  >
                    {lang === 'pl' ? 'Anuluj' : 'Cancel'}
                  </button>
                  <button 
                    type="submit" 
                    className="btn btn-primary"
                    style={{ fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                  >
                    <Check size={14} /> {lang === 'pl' ? 'Zatwierdź płatność' : 'Confirm Payment'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

