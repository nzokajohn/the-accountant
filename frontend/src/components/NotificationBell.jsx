import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Bell, AlertTriangle, CheckCircle2, Clock, X, ArrowRight, FileCheck2, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import {
  getClearedNotificationIds,
  clearNotificationIds
} from '../utils/notificationsStorage';
import { normalizeDateToYmd } from '../utils/accountantExport';
import { isObligationSettled, getWarsawDateParts, getEbookFilingReminder } from '../utils/taxBaseline';
import { buildAccountantNotifications, previousMonth } from '../utils/accountantNotifications';
import { API_BASE_URL } from '../utils/config';


export default function NotificationBell({
  currentUser,
  invoices = [],
  expenses = [],
  settings = {},
  ksefSyncStatus = {},
  onNavigate,
  lang = 'en',
  audience = 'jdg' // 'accountant': own fee-invoice + client-roster notifications, no JDG tax/ZUS/KSeF items
}) {
  const isEn = lang === 'en';
  const userKey = currentUser || localStorage.getItem('username') || 'default';
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('notifications'); // 'notifications' | 'ksef'
  const dropdownRef = useRef(null);
  const bellWrapperRef = useRef(null);
  const dropdownPortalRef = useRef(null);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' && window.innerWidth <= 768);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Accountant: client roster (current + previous month) feeds the bell
  const isAccountant = audience === 'accountant';
  const [accountantRoster, setAccountantRoster] = useState({ current: {}, previous: {} });
  const loadAccountantRoster = useCallback(async () => {
    const month = getWarsawDateParts(new Date()).monthStr;
    try {
      const [current, previous] = await Promise.all([month, previousMonth(month)].map(async (m) => {
        const res = await fetch(`${API_BASE_URL}/api/accountant/clients?month=${encodeURIComponent(m)}`);
        return res.ok ? res.json() : {};
      }));
      setAccountantRoster({ current, previous });
    } catch {
      // offline: keep the last roster
    }
  }, []);
  useEffect(() => {
    if (!isAccountant) return undefined;
    loadAccountantRoster();
    const timer = setInterval(loadAccountantRoster, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [isAccountant, loadAccountantRoster]);
  useEffect(() => {
    if (isAccountant && isOpen) loadAccountantRoster();
  }, [isAccountant, isOpen, loadAccountantRoster]);

  // Persistent cleared notification IDs
  const [clearedIds, setClearedIds] = useState(() => getClearedNotificationIds(userKey));

  // Memory of when user last reviewed notifications
  const [lastReadAt, setLastReadAt] = useState(() => {
    try {
      const saved = localStorage.getItem(`last_notifications_read_at_${userKey}`);
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });

  // KSeF session clearance state
  const [hasViewedKsefTab, setHasViewedKsefTab] = useState(false);
  const [isKsefClearedForSession, setIsKsefClearedForSession] = useState(() => {
    try {
      return sessionStorage.getItem(`ksef_cleared_session_${userKey}`) === 'true';
    } catch {
      return false;
    }
  });

  // Track if user viewed KSeF tab while open
  useEffect(() => {
    if (isOpen && activeTab === 'ksef') {
      setHasViewedKsefTab(true);
    }
  }, [isOpen, activeTab]);

  // Reset session clearance if new KSeF sync completes
  useEffect(() => {
    if (ksefSyncStatus?.status === 'done' && ksefSyncStatus?.count > 0) {
      try {
        sessionStorage.removeItem(`ksef_cleared_session_${userKey}`);
      } catch (e) {
        console.warn(e);
      }
      setIsKsefClearedForSession(false);
    }
  }, [ksefSyncStatus?.status, ksefSyncStatus?.lastSync, ksefSyncStatus?.count, userKey]);

  useEffect(() => {
    const handleSync = (e) => {
      if (e.detail?.username === userKey) {
        setClearedIds(e.detail.updated || []);
      }
    };
    window.addEventListener('notifications-cleared-sync', handleSync);
    return () => window.removeEventListener('notifications-cleared-sync', handleSync);
  }, [userKey]);

  // Centralized close dropdown logic
  const closeDropdown = useCallback(() => {
    if (hasViewedKsefTab) {
      setIsKsefClearedForSession(true);
      try {
        sessionStorage.setItem(`ksef_cleared_session_${userKey}`, 'true');
      } catch (e) {
        console.warn(e);
      }
      setHasViewedKsefTab(false);
    }
    const now = Date.now();
    setLastReadAt(now);
    try {
      localStorage.setItem(`last_notifications_read_at_${userKey}`, String(now));
    } catch (e) {
      console.warn(e);
    }
    setIsOpen(false);
  }, [hasViewedKsefTab, userKey]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      const inBell = bellWrapperRef.current && bellWrapperRef.current.contains(event.target);
      const inDropdown = (dropdownPortalRef.current && dropdownPortalRef.current.contains(event.target)) ||
                         (dropdownRef.current && dropdownRef.current.contains(event.target));
      if (!inBell && !inDropdown) {
        closeDropdown();
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isOpen, closeDropdown]);

  const formatPLN = (amount) => {
    const num = Number(amount) || 0;
    return num.toLocaleString(isEn ? 'en-US' : 'pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł';
  };

  // Build the full raw list of notifications
  const rawNotifications = [];
  const today = getWarsawDateParts(new Date()).ymd;
  const currentDate = new Date();
  const currentDay = currentDate.getDate();
  const currentYear = currentDate.getFullYear();
  const currentMonth = String(currentDate.getMonth() + 1).padStart(2, '0');
  const monthKey = `${currentYear}_${currentMonth}`;

  // 1. All Overdue Unpaid Invoices
  invoices.forEach(inv => {
    const dueYmd = normalizeDateToYmd(inv.dueDate || inv.due_date);
    if (!inv.isPaid && dueYmd && dueYmd < today) {
      const gross = inv.summaryPln?.gross || inv.summary?.gross || inv.grossAmount || inv.total || 0;
      const partnerName = typeof inv.buyer === 'object' ? inv.buyer?.name : (inv.buyer || inv.buyerName || 'Klient');
      const invDueDateMs = new Date(dueYmd).getTime();
      rawNotifications.push({
        id: `overdue_${inv.id || inv.invoiceNumber}`,
        severity: 'high',
        category: 'invoice',
        isUrgent: true,
        dueDateMs: invDueDateMs,
        createdAtMs: invDueDateMs,
        tab: 'invoice',
        title: isEn ? `Overdue Sales Invoice: ${inv.invoiceNumber}` : `Faktura przeterminowana: ${inv.invoiceNumber}`,
        detail: isEn 
          ? `Due: ${inv.dueDate} · Amount: ${formatPLN(gross)}`
          : `Termin minął ${inv.dueDate}. Należność: ${formatPLN(gross)}`,
        counterparty: partnerName,
        payload: { search: inv.invoiceNumber, invoice: inv }
      });
    }
  });

  // 2. Statutory Tax & ZUS Deadlines for preceding settlement period (e.g. August settled in September)
  const prevDate = new Date(currentYear, currentDate.getMonth() - 1, 1);
  const prevMonthYear = prevDate.getFullYear();
  const prevMonthNum = String(prevDate.getMonth() + 1).padStart(2, '0');
  const prevMonthStr = `${prevMonthYear}-${prevMonthNum}`;

  const isZusSettled = isObligationSettled(prevMonthStr, 'zus', settings);
  const isPitSettled = isObligationSettled(prevMonthStr, 'pit', settings);
  const isVatSettled = isObligationSettled(prevMonthStr, 'vat', settings);
  const isJpkSent = isObligationSettled(prevMonthStr, 'jpk_sent', settings);
  const isZusDraSent = isObligationSettled(prevMonthStr, 'zus_dra_sent', settings);

  // ZUS DRA & PIT Advance is due on the 20th (or shifted to next business day)
  const isZusClosingIn = currentDay >= 15 && currentDay <= 21;
  const isZusOverdue = currentDay > 21;
  if (!isZusSettled || !isPitSettled || !isZusDraSent) {
    const missingParts = [];
    if (!isZusDraSent) missingParts.push(isEn ? 'submit ZUS DRA' : 'deklaracja ZUS DRA');
    if (!isZusSettled) missingParts.push(isEn ? 'pay ZUS' : 'przelew ZUS');
    if (!isPitSettled) missingParts.push(isEn ? 'pay PIT advance' : 'zaliczka PIT');

    rawNotifications.push({
      id: `deadline_zus_pit_${monthKey}`,
      severity: isZusOverdue ? 'high' : (isZusClosingIn ? 'high' : 'medium'),
      category: 'tax',
      isImminent: isZusClosingIn || isZusOverdue,
      isUrgent: isZusClosingIn || isZusOverdue,
      createdAtMs: new Date(currentYear, currentDate.getMonth(), 15).getTime(),
      tab: 'tax_filings',
      payload: { section: 'zus_dra' },
      title: isEn ? 'ZUS DRA & PIT Advance' : 'ZUS DRA i Zaliczka PIT',
      detail: isEn 
        ? (isZusOverdue 
            ? `Deadline passed on 20th/21st. Pending: ${missingParts.join(', ')}.` 
            : (isZusClosingIn ? `Urgent: Due by 20th/21st. Pending: ${missingParts.join(', ')}.` : `Monthly ZUS declaration & PIT transfer due by 20th. Pending: ${missingParts.join(', ')}.`))
        : (isZusOverdue 
            ? `Termin minął 20/21-go. Do zrobienia: ${missingParts.join(', ')}.` 
            : (isZusClosingIn ? `Pilne: Termin upływa 20/21-go. Do zrobienia: ${missingParts.join(', ')}.` : `Termin do 20-go. Do zrobienia: ${missingParts.join(', ')}.`))
    });
  }

  // VAT JPK_V7M is due on the 25th (only for active VAT taxpayers, exempt under Art. 113 are skipped)
  const isVatExempt = settings?.vatStatus === 'exempt';
  const isVatClosingIn = currentDay >= 20 && currentDay <= 25;
  const isVatOverdue = currentDay > 25;
  if (!isVatExempt && (!isVatSettled || !isJpkSent)) {
    const vatMissing = [];
    if (!isJpkSent) vatMissing.push(isEn ? 'submit JPK_V7M XML' : 'wysyłka JPK_V7M');
    if (!isVatSettled) vatMissing.push(isEn ? 'pay VAT' : 'zapłata VAT');

    rawNotifications.push({
      id: `deadline_vat_jpk_${monthKey}`,
      severity: isVatOverdue ? 'high' : (isVatClosingIn ? 'high' : 'medium'),
      category: 'tax',
      isImminent: isVatClosingIn || isVatOverdue,
      isUrgent: isVatClosingIn || isVatOverdue,
      createdAtMs: new Date(currentYear, currentDate.getMonth(), 20).getTime(),
      tab: 'tax_filings',
      payload: { section: 'jpk' },
      title: isEn ? 'VAT JPK_V7M Return & Tax' : 'VAT JPK_V7M i Podatek',
      detail: isEn 
        ? (isVatOverdue 
            ? `Deadline passed on 25th. Pending: ${vatMissing.join(', ')}.` 
            : (isVatClosingIn ? `Urgent: VAT filing & payment due by the 25th. Pending: ${vatMissing.join(', ')}.` : `Monthly JPK_V7M filing & VAT payment due by 25th. Pending: ${vatMissing.join(', ')}.`))
        : (isVatOverdue 
            ? `Termin minął 25-go. Do zrobienia: ${vatMissing.join(', ')}.` 
            : (isVatClosingIn ? `Pilne: Deklaracja i płatność VAT do 25-go. Do zrobienia: ${vatMissing.join(', ')}.` : `Plik JPK_V7M i podatek VAT płatne do 25-go. Do zrobienia: ${vatMissing.join(', ')}.`))
    });
  }

  // Annual e-book file (JPK_PKPIR / JPK_EWP), sent with the annual return by 30 April
  const ebook = getEbookFilingReminder(today, settings);
  if (ebook) {
    const ebookDueMs = new Date(ebook.deadlineYmd).getTime();
    const ebookSoon = ebook.overdue || ebookDueMs - new Date(today).getTime() <= 14 * 86400000;
    rawNotifications.push({
      id: `deadline_ebook_${ebook.fiscalYear}`,
      severity: ebookSoon ? 'high' : 'medium',
      category: 'tax',
      isImminent: ebookSoon,
      isUrgent: true, // stays listed until the user clears it (yearly, easy to miss)
      dueDateMs: ebookDueMs,
      createdAtMs: new Date(`${ebook.fiscalYear + 1}-03-01`).getTime(),
      tab: 'tax_filings',
      payload: { section: 'jpk' },
      title: isEn ? `${ebook.form} for ${ebook.fiscalYear}` : `${ebook.form} za ${ebook.fiscalYear} r.`,
      detail: isEn
        ? (ebook.overdue
            ? `Deadline passed on ${ebook.deadlineYmd}. Send the yearly ${ebook.form} file for ${ebook.fiscalYear} to the tax office.`
            : `Send the yearly ${ebook.form} file for ${ebook.fiscalYear} to the tax office by ${ebook.deadlineYmd}, together with the annual return.`)
        : (ebook.overdue
            ? `Termin minął ${ebook.deadlineYmd}. Wyślij roczny plik ${ebook.form} za ${ebook.fiscalYear} r. do urzędu skarbowego.`
            : `Wyślij roczny plik ${ebook.form} za ${ebook.fiscalYear} r. do urzędu skarbowego do ${ebook.deadlineYmd}, razem z zeznaniem rocznym.`)
    });
  }

  // 3. Foreign Expenses with missing FX rate
  const issuedInvSet = new Set((invoices || []).map(i => i.invoiceNumber).concat((invoices || []).map(i => i.filename)).filter(Boolean));
  expenses.forEach(exp => {
    if (exp.filename?.includes('1_06_2026') || exp.invoiceNumber === '1/06/2026') return;
    if (issuedInvSet.has(exp.invoiceNumber) || (exp.filename && issuedInvSet.has(exp.filename))) return;

    if (exp.currency && exp.currency !== 'PLN' && (!exp.exchangeRate || exp.exchangeRate === 1)) {
      const invNum = exp.invoiceNumber && exp.invoiceNumber !== 'Nr:' ? exp.invoiceNumber : (exp.sellerName || exp.filename || 'Expense');
      rawNotifications.push({
        id: `fx_${exp.id || exp.filename}`,
        severity: 'medium',
        category: 'fx',
        isUrgent: false,
        createdAtMs: exp.date ? new Date(exp.date).getTime() : Date.now(),
        tab: 'expense',
        payload: { search: invNum, id: exp.id },
        title: isEn ? `Missing FX Rate: ${invNum}` : `Brak kursu NBP: ${invNum}`,
        detail: isEn 
          ? `Foreign expense in ${exp.currency} requires NBP exchange rate table.`
          : `Wydatek w walucie ${exp.currency} wymaga przeliczenia kursem NBP.`,
        counterparty: exp.sellerName || exp.vendor
      });
    }
  });

  const now = Date.now();
  if (isAccountant) {
    rawNotifications.push(...buildAccountantNotifications({ ...accountantRoster, today, nowMs: now, isEn }));
  }
  const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

  // Filter out notifications:
  // 1. Manually cleared notifications
  // 2. Non-urgent notifications older than 3 days (72 hours)
  // 3. Urgent notifications (overdue invoices, imminent tax deadlines) persist until resolved
  const activeNotifications = rawNotifications.filter(item => {
    if (isAccountant && item.category !== 'invoice' && item.category !== 'clients') return false;
    if (clearedIds.includes(item.id)) return false;
    const itemCreated = item.createdAtMs || now;
    const age = now - itemCreated;
    if (!item.isUrgent && age > THREE_DAYS_MS) {
      return false;
    }
    return true;
  });

  // Telemetry: Determine which notifications should light up the bell badge
  // An item appears as a new badge alert if:
  // 1. User has never opened/closed notifications (lastReadAt === 0), OR
  // 2. Notification was created AFTER user last reviewed notifications (item.createdAtMs > lastReadAt), OR
  // 3. Item is URGENT, and >= 3 days elapsed since user last reviewed notifications (now - lastReadAt > THREE_DAYS_MS), so it reappears.
  const badgeAlerts = activeNotifications.filter(item => {
    if (lastReadAt === 0) return true;
    if (item.createdAtMs && item.createdAtMs > lastReadAt) {
      return true;
    }
    if (item.isUrgent && (now - lastReadAt > THREE_DAYS_MS)) {
      return true;
    }
    return false;
  });

  // Dynamic KSeF calculations directly from sync status
  const newCount = (ksefSyncStatus?.count !== undefined && ksefSyncStatus.count > 0)
    ? ksefSyncStatus.count
    : 0;

  // Breakdown of newly downloaded invoices
  const newSales = ksefSyncStatus?.newSales !== undefined && ksefSyncStatus?.newSales !== null
    ? ksefSyncStatus.newSales
    : null;

  const newCosts = ksefSyncStatus?.newCosts !== undefined && ksefSyncStatus?.newCosts !== null
    ? ksefSyncStatus.newCosts
    : null;

  // Badge Display Calculation (shows 10+ if more than 10 alerts)
  let badgeColor = null;
  let badgeText = '';

  if (badgeAlerts.length > 0) {
    badgeColor = 'hsl(var(--accent-danger))';
    badgeText = badgeAlerts.length > 10 ? '10+' : String(badgeAlerts.length);
  }

  const handleToggleOpen = () => {
    if (isOpen) {
      closeDropdown();
    } else {
      setIsOpen(true);
      // Save memory that user checked notifications
      const now = Date.now();
      setLastReadAt(now);
      try {
        localStorage.setItem(`last_notifications_read_at_${userKey}`, String(now));
      } catch (e) {
        console.warn(e);
      }
    }
  };

  const handleClearAll = (e) => {
    e?.stopPropagation();
    const allIds = rawNotifications.map(n => n.id);
    clearNotificationIds(userKey, allIds);
    const now = Date.now();
    setLastReadAt(now);
    try {
      localStorage.setItem(`last_notifications_read_at_${userKey}`, String(now));
    } catch (err) {
      console.warn(err);
    }
    toast.success(isEn ? 'All notifications cleared' : 'Wszystkie powiadomienia wyczyszczone');
  };

  const handleClearSingle = (id, e) => {
    e?.stopPropagation();
    clearNotificationIds(userKey, [id]);
  };

  const handleItemClick = (item) => {
    clearNotificationIds(userKey, [item.id]);
    setClearedIds(prev => prev.includes(item.id) ? prev : [...prev, item.id]);
    closeDropdown();
    if (onNavigate && item.tab) {
      onNavigate(item.tab, item.payload);
    }
  };

  const handleKsefClick = () => {
    setIsKsefClearedForSession(true);
    try {
      sessionStorage.setItem(`ksef_cleared_session_${userKey}`, 'true');
    } catch (e) {
      console.warn(e);
    }
    closeDropdown();
    if (onNavigate) {
      if (newSales && newSales > 0) {
        onNavigate('invoice');
      } else if (newCosts && newCosts > 0) {
        onNavigate('expense');
      } else {
        onNavigate('invoice');
      }
    }
  };

  // Up to 5 items shown in dropdown
  const topFiveNotifications = activeNotifications.slice(0, 5);

  const dropdownContentJSX = (
    <>
      {/* Top Pill Tabs: "Notification" & "Ksef" */}
      <div 
        style={{ 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'space-between',
          padding: '0.85rem 1rem 0.65rem 1rem',
              borderBottom: '1px solid hsl(var(--border-color) / 0.5)'
            }}
          >
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setActiveTab('notifications')}
                style={{
                  padding: '0.38rem 1.15rem',
                  borderRadius: '9999px',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  cursor: 'pointer',
                  backgroundColor: activeTab === 'notifications' ? 'hsla(var(--accent-primary) / 0.16)' : 'hsla(var(--text-primary) / 0.06)',
                  color: activeTab === 'notifications' ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-secondary))',
                  transition: 'all 0.15s ease'
                }}
              >
                {isEn ? 'Notification' : 'Powiadomienia'}
                {activeNotifications.length > 0 && (
                  <span style={{ marginLeft: '0.35rem', fontSize: '0.74rem', opacity: 0.85 }}>
                    ({activeNotifications.length})
                  </span>
                )}
              </button>

              {audience !== 'accountant' && <button
                type="button"
                aria-pressed={activeTab === 'ksef'}
                onClick={() => setActiveTab('ksef')}
                style={{
                  padding: '0.38rem 1.15rem',
                  borderRadius: '9999px',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  cursor: 'pointer',
                  backgroundColor: activeTab === 'ksef' ? 'hsla(var(--accent-primary) / 0.16)' : 'hsla(var(--text-primary) / 0.06)',
                  color: activeTab === 'ksef' ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-secondary))',
                  transition: 'all 0.15s ease'
                }}
              >
                KSeF
                {!isKsefClearedForSession && newCount > 0 && (
                  <span style={{ marginLeft: '0.35rem', fontSize: '0.74rem', opacity: 0.85 }}>
                    ({newCount})
                  </span>
                )}
              </button>}
            </div>

            {/* Clear All action button in header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {activeTab === 'notifications' && activeNotifications.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'hsl(var(--accent-primary))',
                    cursor: 'pointer',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    padding: '3px 6px',
                    borderRadius: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem'
                  }}
                  title={isEn ? 'Clear all notifications' : 'Wyczyść wszystkie powiadomienia'}
                >
                  <CheckCheck size={13} />
                  <span>{isEn ? 'Clear all' : 'Wyczyść'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={closeDropdown}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'hsl(var(--text-muted))',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  borderRadius: '4px'
                }}
                title={isEn ? 'Close' : 'Zamknij'}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* TAB 1: NOTIFICATIONS (Max 5 items, click navigates to issue, More -> opens full list) */}
          {activeTab === 'notifications' && (
            <div>
              <div 
                style={{ 
                  maxHeight: '360px', 
                  overflowY: 'auto', 
                  padding: '0.65rem 0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.6rem'
                }}
              >
                {activeNotifications.length === 0 ? (
                  <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: 'hsl(var(--text-secondary))' }}>
                    <CheckCircle2 size={36} style={{ color: 'hsl(var(--accent-success))', margin: '0 auto 0.5rem auto' }} />
                    <div style={{ fontWeight: 600, fontSize: '0.88rem', color: 'hsl(var(--text-primary))' }}>
                      {isEn ? 'No pending notifications' : 'Brak nowych powiadomień'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-muted))', marginTop: '0.25rem' }}>
                      {isAccountant
                        ? (isEn
                          ? 'All caught up. You will be alerted about client requests, invitations, months to review and closing deadlines.'
                          : 'Wszystko przejrzane. Powiadomimy Cię o zgłoszeniach klientów, zaproszeniach, miesiącach do weryfikacji i terminach.')
                        : (isEn
                          ? 'All issues reviewed. New alerts will notify you when tax/ZUS deadlines approach.'
                          : 'Wszystkie sprawy przejrzane. Nowy alert pojawi się, gdy zbliży się termin ZUS/podatku.')}
                    </div>
                  </div>
                ) : (
                  topFiveNotifications.map((item) => {
                    let borderLeftColor = 'hsl(var(--accent-primary))';
                    let IconComponent = Clock;

                    if (item.severity === 'high') {
                      borderLeftColor = 'hsl(var(--accent-danger))';
                      IconComponent = AlertTriangle;
                    } else if (item.severity === 'medium') {
                      borderLeftColor = 'hsl(var(--accent-warning))';
                      IconComponent = Clock;
                    }

                    return (
                      <div
                        key={item.id}
                        onClick={() => handleItemClick(item)}
                        style={{
                          padding: '0.65rem 0.85rem',
                          borderRadius: '8px',
                          backgroundColor: 'hsl(var(--bg-panel))',
                          borderLeft: `3px solid ${borderLeftColor}`,
                          borderTop: '1px solid hsl(var(--border-color) / 0.6)',
                          borderRight: '1px solid hsl(var(--border-color) / 0.6)',
                          borderBottom: '1px solid hsl(var(--border-color) / 0.6)',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                          position: 'relative'
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = 'hsla(var(--text-primary) / 0.04)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = 'hsl(var(--bg-panel))';
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.5rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0, flex: 1 }}>
                            <IconComponent size={14} style={{ color: borderLeftColor, flexShrink: 0 }} />
                            <span style={{ fontWeight: 700, fontSize: '0.82rem', color: 'hsl(var(--text-primary))', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {item.title}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <ArrowRight size={13} style={{ color: 'hsl(var(--accent-primary))', opacity: 0.75 }} />
                            <button
                              type="button"
                              onClick={(e) => handleClearSingle(item.id, e)}
                              style={{
                                background: 'none',
                                border: 'none',
                                color: 'hsl(var(--text-muted))',
                                cursor: 'pointer',
                                padding: '2px',
                                display: 'flex',
                                alignItems: 'center',
                                borderRadius: '3px'
                              }}
                              title={isEn ? 'Dismiss notification' : 'Odrzuć powiadomienie'}
                            >
                              <X size={13} />
                            </button>
                          </div>
                        </div>

                        <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem', lineHeight: 1.35 }}>
                          {item.detail}
                        </div>

                        {item.counterparty && (
                          <div style={{ fontSize: '0.7rem', color: 'hsl(var(--accent-primary))', marginTop: '0.2rem', fontWeight: 600 }}>
                            • {item.counterparty}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Bottom Footer with More -> Link */}
              <div 
                style={{
                  padding: '0.65rem 1rem',
                  borderTop: '1px solid hsl(var(--border-color) / 0.6)',
                  backgroundColor: 'hsl(var(--bg-surface))',
                  display: 'flex',
                  justifyContent: activeNotifications.length > 5 ? 'space-between' : 'flex-end',
                  alignItems: 'center',
                  fontSize: '0.8rem'
                }}
              >
                {activeNotifications.length > 5 && (
                  <span style={{ color: 'hsl(var(--text-muted))', fontSize: '0.75rem' }}>
                    {isEn ? `Showing 5 of ${activeNotifications.length} items` : `Pokazano 5 z ${activeNotifications.length} pozycji`}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    closeDropdown();
                    if (onNavigate) {
                      onNavigate('notifications');
                    }
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'hsl(var(--accent-primary))',
                    fontWeight: 700,
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.2rem 0.35rem',
                    transition: 'opacity 0.15s ease'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.textDecoration = 'underline'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.textDecoration = 'none'; }}
                >
                  <span>{isEn ? 'More' : 'Więcej'}</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: KSEF (Pure Info, auto-clears when closed after viewing, refreshes in next session) */}
          {activeTab === 'ksef' && (
            <div style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {isKsefClearedForSession ? (
                <div style={{ padding: '1.75rem 1rem', textAlign: 'center', color: 'hsl(var(--text-secondary))', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                  <CheckCircle2 size={34} style={{ color: 'hsl(var(--accent-success))' }} />
                  <div style={{ fontWeight: 600, fontSize: '0.88rem', color: 'hsl(var(--text-primary))' }}>
                    {isEn ? 'KSeF notifications reviewed' : 'Powiadomienia KSeF przejrzane'}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-muted))', lineHeight: 1.4 }}>
                    {isEn
                      ? 'All synchronized XML documents reviewed. New notifications will appear on next sync or session.'
                      : 'Wszystkie pobrane dokumenty XML zostały przejrzane. Nowe powiadomienia pojawią się przy kolejnej synchronizacji lub w nowej sesji.'}
                  </div>
                  <button
                    type="button"
                    onClick={handleKsefClick}
                    className="btn btn-secondary"
                    style={{ marginTop: '0.35rem', fontSize: '0.78rem', padding: '0.38rem 0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                  >
                    <span>{isEn ? 'Open KSeF invoices' : 'Przejdź do faktur KSeF'}</span>
                    <ArrowRight size={13} />
                  </button>
                </div>
              ) : (
                <div
                  onClick={handleKsefClick}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleKsefClick(); } }}
                  role="button"
                  tabIndex={0}
                  style={{
                    padding: '0.85rem 1rem',
                    borderRadius: '8px',
                    backgroundColor: 'hsla(var(--accent-success) / 0.1)',
                    border: '1px solid hsla(var(--accent-success) / 0.25)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.75rem',
                    cursor: 'pointer',
                    userSelect: 'none',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'hsla(var(--accent-success) / 0.16)';
                    e.currentTarget.style.borderColor = 'hsla(var(--accent-success) / 0.45)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'hsla(var(--accent-success) / 0.1)';
                    e.currentTarget.style.borderColor = 'hsla(var(--accent-success) / 0.25)';
                  }}
                >
                  <FileCheck2 size={20} style={{ color: 'hsl(var(--accent-success))', marginTop: '2px', flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'hsl(var(--accent-success))' }}>
                        {newCount > 0 
                          ? (isEn 
                              ? `${newCount} new KSeF invoice${newCount === 1 ? '' : 's'} synchronized` 
                              : `${newCount} ${newCount === 1 ? 'nowa faktura pobrana' : 'nowe faktury pobrane'} z KSeF`)
                          : (isEn ? 'All documents up to date' : 'Wszystkie dokumenty są aktualne')}
                      </div>
                      <ArrowRight size={14} style={{ color: 'hsl(var(--accent-success))', flexShrink: 0 }} />
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.25rem', lineHeight: 1.4 }}>
                      {newCount > 0 ? (
                        (newSales !== null && newCosts !== null) ? (
                          isEn 
                            ? `Downloaded: ${newSales} sales invoice${newSales === 1 ? '' : 's'} and ${newCosts} cost invoice${newCosts === 1 ? '' : 's'}. Click to view.`
                            : `Pobrano: ${newSales} ${newSales === 1 ? 'fakturę sprzedaży' : 'faktury sprzedaży'} oraz ${newCosts} ${newCosts === 1 ? 'fakturę kosztową' : 'faktury kosztowe'}. Kliknij, aby przejść.`
                        ) : (
                          isEn 
                            ? `Synchronized ${newCount} new document${newCount === 1 ? '' : 's'}. Click to view.`
                            : `Zsynchronizowano ${newCount} nowych dokumentów. Kliknij, aby przejść.`
                        )
                      ) : (
                        isEn 
                          ? 'No new invoices found in KSeF.'
                          : 'Brak nowych faktur w KSeF.'
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
    </>
  );

  return (
    <div className="notification-bell-wrapper" ref={bellWrapperRef} style={{ position: 'relative', display: 'inline-flex' }}>
      {/* Bell Trigger Button */}
      <button
        type="button"
        onClick={handleToggleOpen}
        className="btn btn-secondary no-print"
        style={{
          width: '36px',
          height: '36px',
          minWidth: '36px',
          padding: 0,
          borderRadius: 'var(--radius-sm)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          border: isOpen ? '1px solid hsl(var(--accent-primary))' : '1px solid hsla(var(--text-primary) / 0.12)',
          backgroundColor: isOpen ? 'hsla(var(--accent-primary) / 0.1)' : 'hsl(var(--bg-surface))',
          boxShadow: 'var(--shadow-sm)',
          position: 'relative',
          transition: 'all 0.15s ease'
        }}
        title={isEn ? 'Notifications & Tax Alerts' : 'Powiadomienia i Alerty'}
      >
        <Bell size={17} style={{ color: isOpen ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-primary))' }} />

        {badgeColor && (
          <span 
            style={{
              position: 'absolute',
              top: '-4px',
              right: '-4px',
              minWidth: '16px',
              height: '16px',
              padding: '0 4px',
              borderRadius: '8px',
              backgroundColor: badgeColor,
              color: '#ffffff',
              fontSize: '0.65rem',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: `0 0 8px ${badgeColor}`,
              lineHeight: 1,
              border: '2px solid hsl(var(--bg-surface))'
            }}
          >
            {badgeText}
          </span>
        )}
      </button>

      {/* Notification Dropdown */}
      {isOpen && (
        isMobile && typeof document !== 'undefined' ? (
          createPortal(
            <>
              <div
                className="mobile-notification-backdrop no-print"
                onClick={closeDropdown}
                style={{
                  position: 'fixed',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  backgroundColor: 'rgba(0, 0, 0, 0.5)',
                  backdropFilter: 'blur(3px)',
                  WebkitBackdropFilter: 'blur(3px)',
                  zIndex: 99998
                }}
              />
              <div
                ref={dropdownPortalRef}
                className="notification-dropdown-menu notification-mobile-sheet"
                style={{
                  position: 'fixed',
                  top: 'calc(58px + env(safe-area-inset-top, 0px))',
                  left: '10px',
                  right: '10px',
                  width: 'auto',
                  maxWidth: 'calc(100vw - 20px)',
                  maxHeight: 'calc(82dvh - 55px)',
                  backgroundColor: 'hsl(var(--bg-surface))',
                  borderRadius: '16px',
                  border: '1px solid hsl(var(--border-color))',
                  boxShadow: '0 16px 48px rgba(0, 0, 0, 0.45)',
                  zIndex: 99999,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  boxSizing: 'border-box',
                  animation: 'fadeIn 0.15s ease-out'
                }}
              >
                {dropdownContentJSX}
              </div>
            </>,
            document.body
          )
        ) : (
          <div 
            ref={dropdownRef}
            style={{
              position: 'absolute',
              top: 'calc(100% + 8px)',
              right: 0,
              width: '390px',
              maxWidth: '92vw',
              backgroundColor: 'hsl(var(--bg-surface))',
              borderRadius: '12px',
              border: '1px solid hsl(var(--border-color))',
              boxShadow: '0 12px 36px -4px rgba(0, 0, 0, 0.22), 0 0 0 1px hsl(var(--border-color) / 0.4)',
              zIndex: 99999,
              overflow: 'hidden',
              animation: 'fadeIn 0.15s ease-out'
            }}
            className="notification-dropdown-menu"
          >
            {dropdownContentJSX}
          </div>
        )
      )}
    </div>
  );
}
