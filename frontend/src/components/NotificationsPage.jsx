import React, { useState, useEffect, useMemo } from 'react';
import { Bell, AlertTriangle, CheckCircle2, Clock, ExternalLink, ArrowLeft, Search, Check, CheckCheck, X, Mail, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { 
  getClearedNotificationIds, 
  clearNotificationIds 
} from '../utils/notificationsStorage';
import { normalizeDateToYmd } from '../utils/accountantExport';
import { isObligationSettled, getWarsawDateParts } from '../utils/taxBaseline';


export default function NotificationsPage({
  invoices = [],
  expenses = [],
  settings = {},
  onNavigate,
  onTogglePayment,
  themeToggle,
  lang = 'en'
}) {
  const isEn = lang === 'en';
  const username = localStorage.getItem('username') || 'default';
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'overdue' | 'taxes' | 'expenses'
  const today = getWarsawDateParts(new Date()).ymd;
  const currentDate = new Date();
  const currentDay = currentDate.getDate();
  const currentYear = currentDate.getFullYear();
  const currentMonth = String(currentDate.getMonth() + 1).padStart(2, '0');
  const monthKey = `${currentYear}_${currentMonth}`;

  // Persistent cleared notification IDs
  const [clearedIds, setClearedIds] = useState(() => getClearedNotificationIds(username));

  useEffect(() => {
    const handleSync = (e) => {
      if (e.detail?.username === username) {
        setClearedIds(e.detail.updated || []);
      }
    };
    window.addEventListener('notifications-cleared-sync', handleSync);
    return () => window.removeEventListener('notifications-cleared-sync', handleSync);
  }, [username]);

  // Compile all raw notifications
  const rawNotifications = useMemo(() => {
    const formatPLN = (amount) => {
      const num = Number(amount) || 0;
      return num.toLocaleString(isEn ? 'en-US' : 'pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł';
    };
    const list = [];

    // 1. All Overdue Unpaid Invoices
    invoices.forEach(inv => {
      const dueYmd = normalizeDateToYmd(inv.dueDate || inv.due_date);
      if (!inv.isPaid && dueYmd && dueYmd < today) {
        const gross = inv.summaryPln?.gross || inv.summary?.gross || inv.grossAmount || inv.total || 0;
        const buyerName = typeof inv.buyer === 'object' ? inv.buyer?.name : (inv.buyer || inv.buyerName || 'Klient');
        list.push({
          id: `overdue_${inv.id || inv.invoiceNumber}`,
          category: 'overdue',
          severity: 'high',
          tab: 'invoice',
          title: isEn ? `Overdue Sales Invoice: ${inv.invoiceNumber}` : `Faktura przeterminowana: ${inv.invoiceNumber}`,
          dueDate: inv.dueDate,
          amount: gross,
          currency: inv.currency || 'PLN',
          counterparty: buyerName,
          detail: isEn 
            ? `Due: ${inv.dueDate} · Outstanding: ${formatPLN(gross)} · ${buyerName}`
            : `Termin: ${inv.dueDate} · Kwota: ${formatPLN(gross)} · ${buyerName}`,
          rawInvoice: inv,
          payload: { search: inv.invoiceNumber }
        });
      }
    });

    // 2. Statutory Tax & ZUS Deadlines (respecting paid status and registration-date 20th/25th baseline)
    const prevDate = new Date(currentYear, Number(currentMonth) - 2, 1);
    const prevMonthStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const isZusSettled = isObligationSettled(prevMonthStr, 'zus', settings);
    const isPitSettled = isObligationSettled(prevMonthStr, 'pit', settings);
    const isZusDraSent = isObligationSettled(prevMonthStr, 'zus_dra_sent', settings);
    const isVatSettled = isObligationSettled(prevMonthStr, 'vat', settings);
    const isJpkSent = isObligationSettled(prevMonthStr, 'jpk_sent', settings);

    // ZUS DRA & PIT Advance (20th)
    const isZusPast = currentDay > 20;
    if (!isZusSettled || !isPitSettled || !isZusDraSent) {
      list.push({
        id: `deadline_zus_pit_${monthKey}`,
        category: 'taxes',
        severity: isZusPast ? 'high' : 'medium',
        tab: 'tax_filings',
        payload: { section: 'zus_dra' },
        title: isEn ? 'ZUS DRA & PIT Advance Payment' : 'Płatność ZUS DRA i Zaliczka PIT',
        detail: isEn 
          ? (isZusPast ? 'Payment deadline passed on the 20th. Submit declaration and execute payment.' : 'Monthly ZUS declaration & PIT advance transfer due by the 20th.')
          : (isZusPast ? 'Termin płatności minął 20-go. Złóż deklarację i wykonaj przelew.' : 'Miesięczna deklaracja ZUS DRA i zaliczka PIT płatne do 20-go.'),
        dueDate: `20.${currentMonth}.${currentYear}`
      });
    }

    // VAT JPK_V7M (25th)
    const isVatPast = currentDay > 25;
    if (settings?.vatStatus !== 'exempt' && (!isVatSettled || !isJpkSent)) {
      list.push({
        id: `deadline_vat_jpk_${monthKey}`,
        category: 'taxes',
        severity: isVatPast ? 'high' : 'medium',
        tab: 'tax_filings',
        payload: { section: 'jpk' },
        title: isEn ? 'VAT JPK_V7M Filing & Payment' : 'Deklaracja VAT JPK_V7M i Płatność',
        detail: isEn 
          ? (isVatPast ? 'VAT filing & payment deadline passed on the 25th.' : 'Monthly JPK_V7M XML filing and VAT payment due by the 25th.')
          : (isVatPast ? 'Termin złożenia JPK_V7M i płatności VAT minął 25-go.' : 'Miesięczny plik JPK_V7M i podatek VAT płatne do 25-go.'),
        dueDate: `25.${currentMonth}.${currentYear}`
      });
    }

    // e-Doręczenia Official Inbox Check (monthly reminder)
    const ade = String(settings?.eDeliveryAddress || '').trim();
    list.push({
      id: `edoreczenia_check_${monthKey}`,
      category: 'taxes',
      severity: 'medium',
      tab: 'notifications',
      title: isEn ? 'Check e-Doręczenia Official Inbox' : 'Sprawdź skrzynkę e-Doręczeń',
      detail: ade
        ? (isEn
            ? `ADE: ${ade} — verify official letters from Urząd Skarbowy, ZUS, or CEIDG (14-day legal delivery window).`
            : `ADE: ${ade} — sprawdź korespondencję urzędową z US, ZUS lub CEIDG (14 dni na odbiór).`)
        : (isEn
            ? 'Verify or activate your JDG electronic delivery address (ADE) at edoreczenia.gov.pl.'
            : 'Sprawdź lub aktywuj adres do doręczeń elektronicznych (ADE) JDG na edoreczenia.gov.pl.'),
      dueDate: `${currentMonth}.${currentYear}`
    });

    // 3. Foreign Expenses missing NBP FX rate
    expenses.forEach(exp => {
      if (exp.currency && exp.currency !== 'PLN' && (!exp.exchangeRate || exp.exchangeRate === 1)) {
        let targetMonth = null;
        let targetYear = null;
        const dateStr = exp.issueDate || exp.date || exp.expenseDate || '';
        if (dateStr && dateStr.includes('-')) {
          const parts = dateStr.split('-');
          targetYear = parseInt(parts[0], 10);
          targetMonth = parseInt(parts[1], 10);
        }
        const invNum = exp.invoiceNumber && exp.invoiceNumber !== 'Nr:' ? exp.invoiceNumber : (exp.sellerName || exp.filename || 'Expense');
        list.push({
          id: `fx_${exp.id || exp.filename}`,
          category: 'expenses',
          severity: 'medium',
          tab: 'expense',
          payload: {
            month: targetMonth,
            year: targetYear,
            search: invNum
          },
          title: isEn ? `Missing NBP FX Rate: ${invNum}` : `Brak kursu NBP dla kosztu: ${invNum}`,
          detail: isEn 
            ? `Foreign currency invoice in ${exp.currency} requires NBP Table A conversion.`
            : `Faktura w walucie ${exp.currency} wymaga przeliczenia wg tabeli NBP.`,
          counterparty: exp.sellerName || exp.vendor || 'Dostawca'
        });
      }
    });

    return list;
  }, [invoices, expenses, today, currentDay, currentMonth, currentYear, monthKey, isEn, settings]);

  // Active (uncleared) notifications
  const activeNotifications = useMemo(() => {
    return rawNotifications.filter(item => !clearedIds.includes(item.id));
  }, [rawNotifications, clearedIds]);

  // Counts
  const overdueCount = activeNotifications.filter(n => n.category === 'overdue').length;
  const taxesCount = activeNotifications.filter(n => n.category === 'taxes').length;
  const expensesCount = activeNotifications.filter(n => n.category === 'expenses').length;

  // Filter & search
  const filteredNotifications = useMemo(() => {
    return activeNotifications.filter(item => {
      if (activeFilter === 'overdue' && item.category !== 'overdue') return false;
      if (activeFilter === 'taxes' && item.category !== 'taxes') return false;
      if (activeFilter === 'expenses' && item.category !== 'expenses') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchDetail = item.detail.toLowerCase().includes(q);
        const matchPartner = item.counterparty ? item.counterparty.toLowerCase().includes(q) : false;
        return matchTitle || matchDetail || matchPartner;
      }
      return true;
    });
  }, [activeNotifications, activeFilter, searchQuery]);

  const handleClearAll = () => {
    const allIds = rawNotifications.map(n => n.id);
    clearNotificationIds(username, allIds);
    toast.success(isEn ? 'All notifications cleared' : 'Wszystkie powiadomienia wyczyszczone');
  };

  const handleClearSingle = (id, e) => {
    e?.stopPropagation();
    clearNotificationIds(username, [id]);
  };

  const handleItemClick = (item) => {
    // Clear notification upon opening/resolving it
    clearNotificationIds(username, [item.id]);
    setClearedIds(prev => prev.includes(item.id) ? prev : [...prev, item.id]);
    if (onNavigate && item.tab) {
      onNavigate(item.tab, item.payload);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', paddingBottom: '4rem' }}>
      {/* Top Header */}
      <div className="tab-page-header">
        <div className="tab-header-left">
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('dashboard')}
            style={{
              background: 'none',
              border: 'none',
              color: 'hsl(var(--accent-primary))',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              cursor: 'pointer',
              fontSize: '0.85rem',
              fontWeight: 600,
              padding: 0,
              marginBottom: '0.5rem'
            }}
          >
            <ArrowLeft size={15} />
            <span>{isEn ? 'Back to Dashboard' : 'Powrót do Pulpitu'}</span>
          </button>

          <h2 style={{ 
            color: 'hsl(var(--text-primary))', 
            fontSize: '1.5rem', 
            fontWeight: 700, 
            margin: 0,
            letterSpacing: '-0.02em',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}>
            <Bell size={24} style={{ color: 'hsl(var(--accent-primary))' }} />
            <span>{isEn ? 'Notifications & Action Items' : 'Powiadomienia i zadania do wykonania'}</span>
          </h2>
        </div>

        <div className="tab-header-actions">
          {activeNotifications.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="btn btn-secondary"
              style={{
                fontSize: '0.82rem',
                padding: '0.45rem 0.95rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem'
              }}
            >
              <CheckCheck size={15} />
              <span>{isEn ? 'Clear all notifications' : 'Wyczyść wszystkie'}</span>
            </button>
          )}

          {themeToggle}
        </div>
      </div>

      {/* e-Doręczenia Quick-Access Card */}
      {(() => {
        const ade = String(settings?.eDeliveryAddress || '').trim();
        return (
          <div className="glass-panel" style={{
            padding: '0.9rem 1.15rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            borderLeft: '3px solid hsl(var(--accent-primary))'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
              <Mail size={18} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                  {isEn ? 'e-Doręczenia (Official Electronic Delivery)' : 'e-Doręczenia (Oficjalna skrzynka urzędowa)'}
                </div>
                <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', wordBreak: 'break-all' }}>
                  {ade
                    ? (isEn ? `Registered ADE: ${ade}` : `Zarejestrowany adres ADE: ${ade}`)
                    : (isEn ? 'No ADE synced from CEIDG yet — check your status on edoreczenia.gov.pl' : 'Brak adresu ADE z CEIDG — sprawdź status na edoreczenia.gov.pl')}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
              {ade && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '0.76rem', padding: '0.35rem 0.65rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                  onClick={() => {
                    navigator.clipboard?.writeText(ade);
                    toast.success(isEn ? 'ADE address copied' : 'Skopiowano adres ADE');
                  }}
                >
                  <Copy size={13} />
                  <span>{isEn ? 'Copy ADE' : 'Kopiuj ADE'}</span>
                </button>
              )}
              <a
                href="https://edoreczenia.gov.pl/"
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
                style={{ fontSize: '0.76rem', padding: '0.38rem 0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', textDecoration: 'none' }}
              >
                <span>{isEn ? 'Open Inbox' : 'Otwórz skrzynkę'}</span>
                <ExternalLink size={13} />
              </a>
            </div>
          </div>
        );
      })()}

      {/* Filter and Search Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
        {/* Filter Pills */}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            style={{
              padding: '0.4rem 1rem',
              borderRadius: '9999px',
              border: '1px solid hsl(var(--border-color))',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
              backgroundColor: activeFilter === 'all' ? 'hsl(var(--accent-primary))' : 'hsl(var(--bg-surface))',
              color: activeFilter === 'all' ? '#ffffff' : 'hsl(var(--text-primary))',
              transition: 'all 0.15s ease'
            }}
          >
            {isEn ? 'All' : 'Wszystkie'} ({activeNotifications.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('overdue')}
            style={{
              padding: '0.4rem 1rem',
              borderRadius: '9999px',
              border: '1px solid hsl(var(--border-color))',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
              backgroundColor: activeFilter === 'overdue' ? 'hsl(var(--accent-danger))' : 'hsl(var(--bg-surface))',
              color: activeFilter === 'overdue' ? '#ffffff' : 'hsl(var(--text-primary))',
              transition: 'all 0.15s ease'
            }}
          >
            {isEn ? 'Overdue Invoices' : 'Zaległe faktury'} ({overdueCount})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('taxes')}
            style={{
              padding: '0.4rem 1rem',
              borderRadius: '9999px',
              border: '1px solid hsl(var(--border-color))',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
              backgroundColor: activeFilter === 'taxes' ? 'hsl(var(--accent-warning))' : 'hsl(var(--bg-surface))',
              color: activeFilter === 'taxes' ? '#ffffff' : 'hsl(var(--text-primary))',
              transition: 'all 0.15s ease'
            }}
          >
            {isEn ? 'Taxes & ZUS' : 'Podatki i ZUS'} ({taxesCount})
          </button>

          {expensesCount > 0 && (
            <button
              type="button"
              onClick={() => setActiveFilter('expenses')}
              style={{
                padding: '0.4rem 1rem',
                borderRadius: '9999px',
                border: '1px solid hsl(var(--border-color))',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: activeFilter === 'expenses' ? 'hsl(var(--accent-info))' : 'hsl(var(--bg-surface))',
                color: activeFilter === 'expenses' ? '#ffffff' : 'hsl(var(--text-primary))',
                transition: 'all 0.15s ease'
              }}
            >
              {isEn ? 'Foreign Currency (FX)' : 'Koszty walutowe (NBP)'} ({expensesCount})
            </button>
          )}
        </div>

        {/* Search Input */}
        <div style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'hsl(var(--text-muted))' }} />
          <input
            type="text"
            placeholder={isEn ? 'Search notifications...' : 'Szukaj powiadomień...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              padding: '6px 12px 6px 32px',
              fontSize: '0.84rem',
              borderRadius: '6px',
              border: '1px solid hsl(var(--border-color))',
              backgroundColor: 'hsl(var(--bg-surface))',
              color: 'hsl(var(--text-primary))',
              width: '240px'
            }}
          />
        </div>
      </div>

      {/* Notifications List Container */}
      <div 
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem'
        }}
      >
        {filteredNotifications.length === 0 ? (
          <div 
            style={{
              padding: '3.5rem 2rem',
              backgroundColor: 'hsl(var(--bg-surface))',
              borderRadius: '12px',
              border: '1px solid hsl(var(--border-color))',
              textAlign: 'center'
            }}
          >
            <CheckCircle2 size={42} style={{ color: 'hsl(var(--accent-success))', margin: '0 auto 0.75rem auto' }} />
            <h4 style={{ margin: 0, color: 'hsl(var(--text-primary))', fontSize: '1.15rem' }}>
              {isEn ? 'All notifications cleared!' : 'Wszystkie powiadomienia wyczyszczone!'}
            </h4>
            <p style={{ margin: '0.35rem 0 0', color: 'hsl(var(--text-secondary))', fontSize: '0.85rem' }}>
              {isEn 
                ? 'You have addressed all pending items. New notifications will appear as they arise.' 
                : 'Rozliczono wszystkie zaległe sprawy. Nowe powiadomienia pojawią się automatycznie.'}
            </p>
          </div>
        ) : (
          filteredNotifications.map((item) => {
            let leftBorder = 'hsl(var(--accent-primary))';
            let IconComponent = Clock;

            if (item.severity === 'high') {
              leftBorder = 'hsl(var(--accent-danger))';
              IconComponent = AlertTriangle;
            } else if (item.severity === 'medium') {
              leftBorder = 'hsl(var(--accent-warning))';
              IconComponent = Clock;
            }

            return (
              <div
                key={item.id}
                onClick={() => handleItemClick(item)}
                style={{
                  backgroundColor: 'hsl(var(--bg-surface))',
                  borderRadius: '8px',
                  border: '1px solid hsl(var(--border-color))',
                  borderLeft: `4px solid ${leftBorder}`,
                  padding: '1rem 1.25rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  cursor: 'pointer',
                  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
                  transition: 'transform 0.1s ease, box-shadow 0.1s ease',
                  position: 'relative'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.08)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.boxShadow = '0 1px 3px rgba(0, 0, 0, 0.04)';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem', flex: 1, minWidth: 0 }}>
                  <IconComponent size={20} style={{ color: leftBorder, marginTop: '2px', flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'hsl(var(--text-primary))' }}>
                      {item.title}
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem' }}>
                      {item.detail}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0 }}>
                  {/* Inline Mark Paid button for overdue invoices */}
                  {item.category === 'overdue' && item.rawInvoice && onTogglePayment && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePayment(item.rawInvoice.invoiceNumber);
                        clearNotificationIds(username, [item.id]);
                      }}
                      style={{
                        backgroundColor: 'hsla(var(--accent-success) / 0.15)',
                        color: 'hsl(var(--accent-success))',
                        border: '1px solid hsla(var(--accent-success) / 0.3)',
                        borderRadius: '6px',
                        padding: '0.35rem 0.75rem',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      <Check size={13} />
                      <span>{isEn ? 'Mark Paid' : 'Oznacz jako opłacone'}</span>
                    </button>
                  )}

                  <span style={{ 
                    fontSize: '0.82rem', 
                    color: 'hsl(var(--accent-primary))', 
                    fontWeight: 600, 
                    display: 'inline-flex', 
                    alignItems: 'center', 
                    gap: '0.25rem',
                    whiteSpace: 'nowrap' 
                  }}>
                    <span>{isEn ? 'View' : 'Przejdź'}</span>
                    <ExternalLink size={13} />
                  </span>

                  {/* Dismiss X button */}
                  <button
                    type="button"
                    onClick={(e) => handleClearSingle(item.id, e)}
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
                    title={isEn ? 'Dismiss notification' : 'Odrzuć powiadomienie'}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
