import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { getIdleCountdown, isAppTabActive, IDLE_LIMIT_MS, ACTIVITY_WRITE_THROTTLE_MS } from './utils/idleSession';
import SessionTimer from './components/SessionTimer';
import DemoBanner from './components/DemoBanner';
import { Toaster, toast } from 'sonner';
import { API_BASE_URL } from './utils/config';

// Restore active session user across page refreshes unless locked by inactivity sign-out or explicit logout
const getInitialSessionUser = () => {
  try {
    if (typeof window !== 'undefined') {
      const isLocked = localStorage.getItem('inactivity_locked') === 'true';
      if (isLocked) return null;
      const savedUser = localStorage.getItem('username');
      if (!savedUser) return null;
      const lastActiveStr = localStorage.getItem('last_user_activity');
      if (lastActiveStr && getIdleCountdown(Date.now() - Number(lastActiveStr)).expired) {
        localStorage.removeItem('username');
        localStorage.setItem('inactivity_locked', 'true');
        localStorage.setItem('last_accountant_user', savedUser);
        return null;
      }
      return savedUser;
    }
  } catch (e) {
    console.warn('localStorage not accessible:', e);
  }
  return null;
};

let activeSessionUser = getInitialSessionUser();

// Override window.fetch to automatically include x-user-username in headers (Safari-compatible)
if (typeof window !== 'undefined' && window.fetch) {
  const originalFetch = window.fetch.bind(window);
  window.fetch = function (url, options = {}) {
    try {
      if (typeof url === 'string' && url.startsWith(API_BASE_URL)) {
        options = { ...options, credentials: options.credentials || 'include' };
        if (activeSessionUser) {
          const headers = { ...options.headers };
          // Case-insensitive check for x-user-username
          const hasUserHeader = Object.keys(headers).some(
            k => k.toLowerCase() === 'x-user-username'
          );
          if (!hasUserHeader) {
            headers['x-user-username'] = activeSessionUser;
          }
          options.headers = headers;
        }
      }
    } catch (err) {
      console.warn('Fetch header interceptor error:', err);
    }
    const pending = originalFetch(url, options);
    if (activeSessionUser !== 'demo') return pending;
    return pending.then((res) => {
      if (res.status === 403) {
        res.clone().json().then((body) => {
          if (body?.code !== 'DEMO_READ_ONLY') return;
          const pl = (localStorage.getItem('app_ui_lang') || 'pl') === 'pl';
          toast.info(pl ? 'To jest demo: zmiany nie są zapisywane. Załóż konto, aby z tego korzystać.' : 'This is a demo: changes are not saved. Create an account to use this.', { id: 'demo-read-only' });
        }).catch(() => {});
      }
      return res;
    });
  };
}

const lazyWithRetry = (importer, chunkKey) =>
  lazy(() =>
    importer().catch((err) => {
      if (typeof window !== 'undefined') {
        const flagKey = `chunk_reload_${chunkKey}`;
        const alreadyReloaded = sessionStorage.getItem(flagKey);
        if (!alreadyReloaded) {
          sessionStorage.setItem(flagKey, '1');
          window.location.reload();
          return new Promise(() => {});
        }
        sessionStorage.removeItem(flagKey);
      }
      throw err;
    })
  );

const Dashboard = lazyWithRetry(() => import('./components/Dashboard'), 'Dashboard');
import ErrorBoundary from './components/ErrorBoundary';
const InvoiceCreator = lazyWithRetry(() => import('./components/InvoiceCreator'), 'InvoiceCreator');
const InvoiceList = lazyWithRetry(() => import('./components/InvoiceList'), 'InvoiceList');
import { generateKsefXml } from './utils/ksefXml';
import { formatKsefReferenceNumber } from './utils/ksefUtils';
const ExpenseTracker = lazyWithRetry(() => import('./components/ExpenseTracker'), 'ExpenseTracker');
const TaxOptimizer = lazyWithRetry(() => import('./components/TaxOptimizer'), 'TaxOptimizer');
const JointPitCalculator = lazyWithRetry(() => import('./components/JointPitCalculator'), 'JointPitCalculator');
const Settings = lazyWithRetry(() => import('./components/Settings'), 'Settings');
const PartnersTab = lazyWithRetry(() => import('./components/PartnersTab'), 'PartnersTab');
const TaxFilingsTab = lazyWithRetry(() => import('./components/TaxFilingsTab'), 'TaxFilingsTab');
import NotificationBell from './components/NotificationBell';
import HelpVideoButton from './components/HelpVideoButton';
import MaintenanceBanner from './components/MaintenanceBanner';
const NotificationsPage = lazyWithRetry(() => import('./components/NotificationsPage'), 'NotificationsPage');
const AccountantPortal = lazyWithRetry(() => import('./components/AccountantPortal'), 'AccountantPortal');
const DataSafetyModal = lazyWithRetry(() => import('./components/DataSafetyModal'), 'DataSafetyModal');
const SystemGuideModal = lazyWithRetry(() => import('./components/SystemGuideModal'), 'SystemGuideModal');
const GettingStartedModal = lazyWithRetry(() => import('./components/GettingStartedModal'), 'GettingStartedModal');
const OnboardingModal = lazyWithRetry(() => import('./components/OnboardingModal'), 'OnboardingModal');
const KsefConnectModal = lazyWithRetry(() => import('./components/KsefConnectModal'), 'KsefConnectModal');
const BetaFeedbackModal = lazyWithRetry(() => import('./components/BetaFeedbackModal'), 'BetaFeedbackModal');
import AuthLogoAnimation from './components/AuthLogoAnimation';
const LandingPage = lazyWithRetry(() => import('./components/LandingPage'), 'LandingPage');
const AuthResetViews = lazyWithRetry(() => import('./components/AuthResetViews'), 'AuthResetViews');
const PublicLegalView = lazyWithRetry(() => import('./components/PublicLegalView'), 'PublicLegalView');
import { LayoutDashboard, FileText, FileSpreadsheet, Receipt, TrendingUp, Users, Contact, LogOut, Sun, Moon, Check, Lock, X, AlertTriangle, WifiOff, ShieldCheck, Key, Smartphone, Copy, ArrowLeft, Menu, Fingerprint, Settings as SettingsIcon, ChevronRight, ChevronDown, Search, PlusCircle, Bug, RefreshCw, BookOpen } from 'lucide-react';
import { getSettingsSearchItems } from './utils/appSearchIndex';
import { startAuthentication, browserSupportsWebAuthnAutofill, WebAuthnAbortService } from '@simplewebauthn/browser';
import { t } from './utils/translations';
import { normalizeDateToYmd } from './utils/accountantExport';
import { useNetworkStatus } from './utils/useNetworkStatus';
import { getCanonicalPaymentKey } from './utils/paymentKeys';
import { withViewTransition } from './utils/viewTransition';


// Helper for generating unique canonical identity key for each document (P1-19)
const getExpenseKey = (exp) => {
  if (!exp) return '';
  if (typeof exp === 'string') return exp;
  return getCanonicalPaymentKey({ ...exp, direction: 'purchase' }) || exp.filename || String(exp.id || exp._id || '');
};

// List of valid top-level tabs for persistent routing
const VALID_TABS = ['dashboard', 'invoice', 'tax_filings', 'partners', 'expense', 'optimizer', 'joint-pit', 'settings', 'notifications'];

const getInitialTab = () => {
  try {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.replace(/^#\/?/, '').trim();
      if (VALID_TABS.includes(hash)) return hash;
      const saved = localStorage.getItem('polish_accountant_active_tab');
      if (VALID_TABS.includes(saved)) return saved;
    }
  } catch (e) {
    console.warn('Error reading initial tab:', e);
  }
  return 'dashboard';
};

export default function App() {
  const isOnline = useNetworkStatus();
  const [maintenanceBanner, setMaintenanceBanner] = useState(null);
  const [demoEnabled, setDemoEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/platform-status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.maintenance) setMaintenanceBanner(data.maintenance);
        if (!cancelled) setDemoEnabled(data?.demoEnabled === true);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  // Detect standalone public legal paths (/terms, /privacy, /dpa) and auth email action tokens (?verify_email= / ?reset_password=)
  const [publicLegalSection, setPublicLegalSection] = useState(() => {
    try {
      const p = String(window.location.pathname || '').replace(/\/+$/, '').toLowerCase();
      if (p === '/terms') return 'terms';
      if (p === '/privacy') return 'privacy';
      if (p === '/dpa') return 'dpa';
    } catch {}
    return '';
  });
  const [urlAuthTokens, setUrlAuthTokens] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search || '');
      return {
        verify: params.get('verify_email') || '',
        reset: params.get('reset_password') || ''
      };
    } catch {
      return { verify: '', reset: '' };
    }
  });
  // Restore logged-in user across page refresh unless explicitly logged out or inactivity-locked
  const [currentUser, setCurrentUser] = useState(getInitialSessionUser);
  const [userRole, setUserRole] = useState(() => {
    try {
      return localStorage.getItem('user_role') === 'accountant' ? 'accountant' : 'jdg';
    } catch {
      return 'jdg';
    }
  });
  const [authRole, setAuthRole] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        if (params.get('portal') === 'accountant') return 'accountant';
        if (localStorage.getItem('inactivity_locked') === 'true' && localStorage.getItem('last_accountant_role') === 'accountant') {
          return 'accountant';
        }
      }
    } catch {}
    return 'jdg';
  });
  const [authPracticeName, setAuthPracticeName] = useState('');
  const [roleMismatchHint, setRoleMismatchHint] = useState(null);
  const [inviteToken, setInviteToken] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        return new URLSearchParams(window.location.search).get('invite') || '';
      }
    } catch {}
    return '';
  });
  const [invitePreview, setInvitePreview] = useState(null);
  const [clientAccountant, setClientAccountant] = useState({ linked: null, pendingInvites: [], outgoingCeidgRequests: [] });
  const [clientClosing, setClientClosing] = useState({});
  const [loginMode, setLoginMode] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const hash = window.location.hash.toLowerCase();
        const params = new URLSearchParams(window.location.search);
        if (hash === '#register' || params.get('auth') === 'register' || params.get('invite')) return 'register';
      }
    } catch {}
    return 'login';
  }); // 'login' or 'register'
  const [showAuthView, setShowAuthView] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        if (localStorage.getItem('inactivity_locked') === 'true') return true;
        const hash = window.location.hash.toLowerCase();
        const params = new URLSearchParams(window.location.search);
        if (hash === '#login' || hash === '#register' || params.get('auth') === 'login' || params.get('auth') === 'register' || params.get('invite') || params.get('portal') === 'accountant') {
          return true;
        }
      }
    } catch {}
    return false;
  });
  // Public pages (landing, sign-in, legal) are always light: clean white look, no theme switch.
  const landingTheme = 'light';
  const [authLang, setAuthLang] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const urlLang = new URLSearchParams(window.location.search).get('lang')?.toLowerCase();
        if (urlLang === 'pl' || urlLang === 'en') return urlLang;
      }
      const saved = localStorage.getItem('app_ui_lang');
      if (saved === 'pl' || saved === 'en') return saved;
      // First visit: visitors in Poland (Warsaw time zone) or with a Polish browser start in Polish.
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const browserLangs = navigator.languages?.length ? navigator.languages : [navigator.language || ''];
      return timeZone === 'Europe/Warsaw' || browserLangs.some((l) => /^pl\b/i.test(l)) ? 'pl' : 'en';
    } catch {
      return 'en';
    }
  });
  const isAuthPl = authLang === 'pl';
  const [authUsername, setAuthUsername] = useState(() => {
    try {
      return localStorage.getItem('last_accountant_user') || '';
    } catch {
      return '';
    }
  });
  const [authPassword, setAuthPassword] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [twoFactorChallenge, setTwoFactorChallenge] = useState({
    active: false,
    username: '',
    code: '',
    recoveryKey: '',
    useRecoveryKey: false
  });
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryForm, setRecoveryForm] = useState({
    identifier: '',
    method: 'key', // 'totp' | 'key'
    code: '',
    recoveryKey: '',
    newPassword: ''
  });
  const [registeredRecoveryKey, setRegisteredRecoveryKey] = useState(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showKsefModal, setShowKsefModal] = useState(false);
  const [ksefModalInitialView, setKsefModalInitialView] = useState('choices');
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [showDataSafetyModal, setShowDataSafetyModal] = useState(false);
  const [showSystemGuideModal, setShowSystemGuideModal] = useState(false);
  const [showGettingStartedModal, setShowGettingStartedModal] = useState(false);
  const gettingStartedAutoShownRef = useRef('');
  const [needsRiskWaiver, setNeedsRiskWaiver] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [inactivityLocked, setInactivityLocked] = useState(() => {
    try {
      return localStorage.getItem('inactivity_locked') === 'true';
    } catch {
      return false;
    }
  });
  const usernameInputRef = useRef(null);
  const passwordInputRef = useRef(null);
  const loginFormRef = useRef(null);
  const autoSubmitTimerRef = useRef(null);
  const autoSubmitAttemptedPairRef = useRef('');
  const pendingRoleSwitchSubmitRef = useRef(false);

  const [currentTab, setCurrentTab] = useState(getInitialTab);
  const [sessionRemainingSec, setSessionRemainingSec] = useState(IDLE_LIMIT_MS / 1000);
  const [hoveredNavTab, setHoveredNavTab] = useState(null);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [sidebarDockVisible, setSidebarDockVisible] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [sidebarSearchFocused, setSidebarSearchFocused] = useState(false);
  const [expandedNavGroup, setExpandedNavGroup] = useState(null);
  const [expandToggleHovered, setExpandToggleHovered] = useState(false);
  const [sidebarHoverPill, setSidebarHoverPill] = useState({
    visible: false,
    top: 0,
    left: 0,
    width: 0,
    height: 0,
    isSub: false
  });
  const [settingsNavTarget, setSettingsNavTarget] = useState(null);
  const [dashboardNavTarget, setDashboardNavTarget] = useState(null);
  const sidebarRef = useRef(null);
  const sidebarNavRef = useRef(null);
  const sidebarSearchInputRef = useRef(null);
  const ignoreEdgeHoverUntilRef = useRef(0);

  const updateSidebarHoverPill = useCallback((el) => {
    const nav = sidebarNavRef.current;
    if (!nav || !el) return;
    const navRect = nav.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    setSidebarHoverPill({
      visible: true,
      top: elRect.top - navRect.top + nav.scrollTop,
      left: elRect.left - navRect.left,
      width: elRect.width,
      height: elRect.height,
      isSub: el.classList.contains('sidebar-subnav-btn')
    });
  }, []);

  const hideSidebarHoverPill = useCallback(() => {
    setSidebarHoverPill(prev => (prev.visible ? { ...prev, visible: false } : prev));
  }, []);

  useEffect(() => {
    hideSidebarHoverPill();
  }, [sidebarExpanded, hideSidebarHoverPill]);

  // Ensure sidebar starts cleanly in collapsed floating pill rail on login/account switch
  useEffect(() => {
    ignoreEdgeHoverUntilRef.current = Date.now() + 600;
    setSidebarExpanded(false);
    setSidebarDockVisible(false);
    setHoveredNavTab(null);
    setExpandToggleHovered(false);
    setMobileNavOpen(false);
    setProfileMenuOpen(false);
    setSidebarSearch('');
    setSidebarSearchFocused(false);
    setExpandedNavGroup(null);
    hideSidebarHoverPill();
  }, [currentUser?.username, hideSidebarHoverPill]);

  // Global Cmd+K / Ctrl+K shortcut to open & focus sidebar search; Esc collapses expanded sidebar
  useEffect(() => {
    if (!currentUser) return;
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSidebarDockVisible(true);
        setSidebarExpanded(true);
        setTimeout(() => sidebarSearchInputRef.current?.focus(), 60);
      } else if (e.key === 'Escape' && sidebarExpanded && !sidebarSearchFocused) {
        setSidebarExpanded(false);
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentUser, sidebarExpanded, sidebarSearchFocused]);

  // Close the sidebar dock when clicking/tapping anywhere outside it on the page
  useEffect(() => {
    if (!sidebarDockVisible && !sidebarExpanded && !hoveredNavTab && !profileMenuOpen) return;
    const handleOutsidePointerDown = (e) => {
      if (sidebarRef.current && !sidebarRef.current.contains(e.target)) {
        setSidebarExpanded(false);
        setHoveredNavTab(null);
        setSidebarDockVisible(false);
        setProfileMenuOpen(false);
        setSidebarSearchFocused(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [sidebarDockVisible, sidebarExpanded, hoveredNavTab, profileMenuOpen]);
  const [selectedPartnerForInvoice, setSelectedPartnerForInvoice] = useState(null);
  const [invoiceSubView, setInvoiceSubView] = useState(() => {
    try {
      return localStorage.getItem('polish_accountant_invoice_subview') || 'list';
    } catch {
      return 'list';
    }
  });
  const [invoiceToEdit, setInvoiceToEdit] = useState(null);
  const [invoiceNavTarget, setInvoiceNavTarget] = useState(null);
  const [expenseNavTarget, setExpenseNavTarget] = useState(null);
  const [taxFilingsSubTab, setTaxFilingsSubTab] = useState('jpk');
  const [optimizerSubTab, setOptimizerSubTab] = useState('regimes');
  const [previousTab, setPreviousTab] = useState('dashboard');
  const [accountantTab, setAccountantTab] = useState('dashboard');
  const [pendingTab, setPendingTab] = useState(null);
  const [isSettingsDirty, setIsSettingsDirty] = useState(false);
  const [showUnsavedPrompt, setShowUnsavedPrompt] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const saveSettingsRef = useRef(null);
  const isPopStateRef = useRef(false);
  // Latest values for the popstate listener (registered once)
  const navStateRef = useRef({ currentTab, isSettingsDirty });
  navStateRef.current = { currentTab, isSettingsDirty };
  // Kept fresh by the effect placed after the `settings` state declaration below (avoids TDZ on first render).
  const settingsRef = useRef(null);

  const resetInMemoryTenantState = () => {
    setInvoices([]);
    setExpenses([]);
    setCustomPartners([]);
    setKsefSyncStatus({ status: 'idle', count: 0, lastSync: null, error: null });
    setSettings({
      companyName: '', nip: '', street: '', postalCode: '', city: '',
      companyEmail: '', bankAccount: '', bankAccounts: [], bankName: '', swift: '',
      zusAccount: '', taxMicroaccount: '', openingDate: '', companyLogo: '',
      invertLogoInDarkMode: false,
      taxScheme: '', ryczaltRate: 0.085,
      sicknessOptIn: false, socialExempt: false,
      employmentStartDate: '', employmentEndDate: '', uopIncome: '',
      geminiApiKey: '', gusApiKey: '',
      smtpHost: '', smtpPort: '587', smtpSecure: false,
      smtpUser: '', smtpPass: '', smtpFrom: '', smtpBcc: '',
      ksefToken: '', language: 'en', theme: 'system', pkd: ''
    });
  };

  const handleTabSwitch = (targetTab, extraActions, skipPush = false) => {
    setMobileNavOpen(false);
    if (currentTab === 'settings' && targetTab !== 'settings') {
      if (isSettingsDirty) {
        setPendingTab({ tab: targetTab, extra: extraActions });
        setShowUnsavedPrompt(true);
        return;
      }
    }
    commitTabSwitch(targetTab, extraActions, skipPush);
  };

  // Switch without the unsaved-settings check (used after the user answered the prompt)
  const commitTabSwitch = (targetTab, extraActions, skipPush = false) => {
    withViewTransition(() => {
      if (currentTab !== 'settings') {
        setPreviousTab(currentTab);
      }
      setCurrentTab(targetTab);
      setSettingsNavTarget(null);
      if (extraActions) extraActions();
    });

    // Push new history state so browser Back/Forward buttons and mobile swipe gestures work naturally
    if (!skipPush && !isPopStateRef.current && typeof window !== 'undefined') {
      try {
        const hashTarget = `#${targetTab}`;
        if (window.location.pathname && window.location.pathname !== '/') {
          window.history.replaceState({ tab: targetTab }, '', `/${hashTarget}`);
        } else if (window.location.hash !== hashTarget) {
          window.history.pushState({ tab: targetTab }, '', hashTarget);
        }
      } catch (err) {
        console.warn('History pushState error:', err);
      }
    }
  };

  const handleAppNavigate = (dest, payload) => {
    if (dest === 'new_invoice') {
      setInvoiceToEdit(null);
      setSelectedPartnerForInvoice(null);
      setInvoiceSubView('creator');
      handleTabSwitch('invoice');
    } else if (dest === 'new_expense' || dest === 'expense') {
      if (payload && typeof payload === 'object') {
        setExpenseNavTarget(payload);
      }
      handleTabSwitch('expense');
    } else if (dest === 'invoice' || dest === 'invoices') {
      if (payload && typeof payload === 'object') {
        const inv = payload.invoice || payload;
        const rawDate = String(inv.issueDate || inv.saleDate || '').trim();
        const parts = rawDate.split('-');
        let y = new Date().getFullYear();
        let m = new Date().getMonth() + 1;
        if (parts.length === 3) {
          if (parts[0].length === 4) {
            y = Number(parts[0]);
            m = Number(parts[1]);
          } else if (parts[2].length === 4) {
            y = Number(parts[2]);
            m = Number(parts[1]);
          }
        }
        setInvoiceNavTarget({
          year: y,
          month: m,
          search: payload.search || inv.invoiceNumber || '',
          invoiceNumber: inv.invoiceNumber || '',
          ts: Date.now()
        });
      } else {
        setInvoiceNavTarget(null);
      }
      setInvoiceSubView('list');
      handleTabSwitch('invoice');
    } else if (dest === 'tax_filings') {
      if (payload && payload.section) {
        setTaxFilingsSubTab(payload.section);
      }
      handleTabSwitch('tax_filings');
    } else {
      handleTabSwitch(dest);
    }
  };
  
  // Custom business partners saved by the user (loaded per user in useEffect)
  const [customPartners, setCustomPartners] = useState([]);

  // Auto-focus password input only when resuming a locked session
  useEffect(() => {
    if (inactivityLocked && passwordInputRef.current) {
      passwordInputRef.current.focus();
    }
  }, [inactivityLocked]);

  // Set initial browser history entry on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const initialHash = window.location.hash.replace(/^#\/?/, '').trim();
      let storedTab = '';
      try { storedTab = localStorage.getItem('accountant_active_tab') || ''; } catch {}
      const tabToUse = VALID_TABS.includes(initialHash)
        ? initialHash
        : (VALID_TABS.includes(storedTab) ? storedTab : 'dashboard');
      if (!window.history.state || window.history.state.tab !== tabToUse) {
        window.history.replaceState({ tab: tabToUse }, '', `#${tabToUse}`);
      }
    }
  }, []);

  // Synchronize active tab with localStorage (persists across Ctrl+R / F5 refresh and session unlock)
  useEffect(() => {
    try {
      if (currentTab && VALID_TABS.includes(currentTab)) {
        localStorage.setItem('polish_accountant_active_tab', currentTab);
        if (currentUser) {
          localStorage.setItem(`polish_accountant_active_tab_${currentUser}`, currentTab);
        }
      }
    } catch (e) {
      console.warn('Error saving active tab:', e);
    }
  }, [currentTab, currentUser]);

  useEffect(() => {
    try {
      localStorage.setItem('polish_accountant_invoice_subview', invoiceSubView);
    } catch {}
  }, [invoiceSubView]);

  // Handle browser Back/Forward navigation buttons and phone swipe gestures
  useEffect(() => {
    const handlePopState = (event) => {
      isPopStateRef.current = true;
      const state = event.state;
      let targetTab = state?.tab;

      if (!targetTab) {
        const hash = window.location.hash.replace(/^#\/?/, '').trim();
        const parts = hash.split('/');
        if (VALID_TABS.includes(parts[0])) {
          targetTab = parts[0];
        }
      }

      if (targetTab && VALID_TABS.includes(targetTab)) {
        setMobileNavOpen(false);
        const { currentTab: fromTab, isSettingsDirty: dirty } = navStateRef.current;
        if (fromTab === 'settings' && dirty && targetTab !== 'settings') {
          // Back/Forward must not silently drop unsaved settings: stay on #settings and ask first
          window.history.pushState({ tab: 'settings' }, '', '#settings');
          setPendingTab({ tab: targetTab });
          setShowUnsavedPrompt(true);
          setTimeout(() => { isPopStateRef.current = false; }, 50);
          return;
        }
        withViewTransition(() => setCurrentTab(targetTab));
        try {
          localStorage.setItem('polish_accountant_active_tab', targetTab);
        } catch {}
      }

      setTimeout(() => {
        isPopStateRef.current = false;
      }, 50);
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, []);

  // Inactivity logout: the countdown only runs while the user is idle; only activity in a visible, focused app tab resets it
  useEffect(() => {
    if (!currentUser) return;

    const markActive = () => {
      if (!isAppTabActive()) return;
      try {
        const last = Number(localStorage.getItem('last_user_activity') || 0);
        if (Date.now() - last > ACTIVITY_WRITE_THROTTLE_MS) localStorage.setItem('last_user_activity', Date.now().toString());
      } catch {}
    };
    markActive();
    const activityEvents = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'];
    activityEvents.forEach(ev => window.addEventListener(ev, markActive, { passive: true, capture: true }));

    const triggerSessionTimeoutLogout = () => {
      const lockedUser = currentUser;
      activeSessionUser = null;
      setCurrentUser(null);
      try {
        localStorage.removeItem('username');
        localStorage.setItem('inactivity_locked', 'true');
        localStorage.setItem('last_accountant_user', lockedUser);
        localStorage.setItem('last_accountant_role', userRole);
      } catch {}
      setInactivityLocked(true);
      setAuthRole(userRole);
      setAuthUsername(lockedUser);
      setAuthPassword('');
      setAuthError('');
      toast.info(`Signed out after ${IDLE_LIMIT_MS / 60000} minutes of inactivity for your security. Sign in to continue where you left off.`);
    };

    const checkSessionExpiry = () => {
      try {
        const lastActive = Number(localStorage.getItem('last_user_activity') || Date.now());
        const { remainingSec, expired } = getIdleCountdown(Date.now() - lastActive);
        setSessionRemainingSec(remainingSec);
        if (expired) triggerSessionTimeoutLogout();
      } catch (err) {
        console.warn('Session timer check error:', err);
      }
    };

    checkSessionExpiry();
    const intervalTimer = setInterval(checkSessionExpiry, 1000);

    // Also check immediately when tab regains focus or visibility (e.g. laptop wake or switching tabs)
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkSessionExpiry();
      }
    };
    window.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', checkSessionExpiry);

    return () => {
      clearInterval(intervalTimer);
      activityEvents.forEach(ev => window.removeEventListener(ev, markActive, { capture: true }));
      window.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', checkSessionExpiry);
    };
  }, [currentUser]);

  // Verify whether current user has accepted the latest Legal Liability & Risk Waiver
  useEffect(() => {
    if (!currentUser) {
      setNeedsRiskWaiver(false);
      return;
    }
    fetch(`${API_BASE_URL}/api/consent/status?username=${encodeURIComponent(currentUser)}`)
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data && !data.accepted) {
          setNeedsRiskWaiver(true);
        }
      })
      .catch(() => {});
  }, [currentUser]);

  const handleAcceptRiskWaiver = async () => {
    if (!currentUser) return;
    try {
      await fetch(`${API_BASE_URL}/api/consent/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: currentUser })
      });
    } catch {
      // Ignore network error and allow dismissal in UI
    }
    setNeedsRiskWaiver(false);
    setShowDataSafetyModal(false);
  };

  // Preview accountant invitation link (?invite=<token>) when unauthenticated or logged in
  useEffect(() => {
    if (!inviteToken) {
      setInvitePreview(null);
      return;
    }
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/invites/preview/${encodeURIComponent(inviteToken)}`)
      .then(r => r.json())
      .then((data) => {
        if (!cancelled && data?.valid) setInvitePreview(data);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [inviteToken]);

  // Authoritative session role check on mount/user change
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/session`)
      .then(r => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || (!data?.authenticated && !data?.username)) return;
        const resolvedRole = data.role === 'accountant' ? 'accountant' : 'jdg';
        setUserRole(resolvedRole);
        try { localStorage.setItem('user_role', resolvedRole); } catch {}
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [currentUser]);

  // Fetch JDG accountant link, pending invites, CEIDG outgoing requests & accountant-verified monthly closing
  const refreshClientAccountantState = React.useCallback(async () => {
    if (!currentUser || userRole !== 'jdg') return;
    try {
      const [accRes, closeRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/client/accountant`),
        fetch(`${API_BASE_URL}/api/client/closing`)
      ]);
      if (accRes.ok) {
        const accData = await accRes.json();
        setClientAccountant({
          linked: accData.linked || null,
          pendingInvites: Array.isArray(accData.pendingInvites) ? accData.pendingInvites : [],
          outgoingCeidgRequests: Array.isArray(accData.outgoingCeidgRequests) ? accData.outgoingCeidgRequests : []
        });
      }
      if (closeRes.ok) {
        const closeData = await closeRes.json();
        setClientClosing(closeData.closing && typeof closeData.closing === 'object' ? closeData.closing : {});
      }
    } catch {}
  }, [currentUser, userRole]);

  useEffect(() => {
    if (!currentUser || userRole !== 'jdg') {
      setClientAccountant({ linked: null, pendingInvites: [], outgoingCeidgRequests: [] });
      setClientClosing({});
      return;
    }
    refreshClientAccountantState();
  }, [currentUser, userRole, refreshClientAccountantState]);

  // One click into the shared read-only demo workspace (fictional data).
  const startDemo = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/demo/login`, { method: 'POST', credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.username) throw new Error(data.error || 'Demo is not available.');
      resetInMemoryTenantState();
      setUserRole('jdg');
      localStorage.setItem('user_role', 'jdg');
      activeSessionUser = data.username;
      setCurrentUser(data.username);
      localStorage.setItem('username', data.username);
      localStorage.setItem('last_user_activity', Date.now().toString());
      setCurrentTab('dashboard');
      setInvoiceSubView('list');
      window.location.hash = '#dashboard';
      window.scrollTo({ top: 0 });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthError('');
    setRoleMismatchHint(null);

    // If 2FA challenge is active
    if (twoFactorChallenge.active) {
      if (!twoFactorChallenge.useRecoveryKey && !twoFactorChallenge.code.trim()) {
        setAuthError('Please enter your 6-digit Authenticator code.');
        return;
      }
      if (twoFactorChallenge.useRecoveryKey && !twoFactorChallenge.recoveryKey.trim()) {
        setAuthError('Please enter your Emergency Recovery Key.');
        return;
      }
      setAuthLoading(true);
      try {
        const res = await fetch(`${API_BASE_URL}/api/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: twoFactorChallenge.username,
            password: twoFactorChallenge.passwordless ? undefined : authPassword,
            passwordless: Boolean(twoFactorChallenge.passwordless),
            expectedRole: authRole,
            code: twoFactorChallenge.useRecoveryKey ? undefined : twoFactorChallenge.code.trim(),
            recoveryKey: twoFactorChallenge.useRecoveryKey ? twoFactorChallenge.recoveryKey.trim() : undefined
          })
        });
        const data = await res.json();
        if (!res.ok) {
          if (data?.code === 'ROLE_MISMATCH' && data.actualRole) {
            setRoleMismatchHint({ actualRole: data.actualRole });
          }
          throw new Error(data.error || 'Two-Factor verification failed');
        }

        const loggedUser = data.username;
        const resolvedRole = data.role === 'accountant' ? 'accountant' : 'jdg';
        const prevUser = localStorage.getItem('last_accountant_user');
        const wasInactivityLocked = inactivityLocked;

        if (prevUser && prevUser !== loggedUser) {
          resetInMemoryTenantState();
        }
        setUserRole(resolvedRole);
        localStorage.setItem('user_role', resolvedRole);
        setCurrentUser(loggedUser);
        activeSessionUser = loggedUser;
        localStorage.setItem('username', loggedUser);
        localStorage.setItem('last_accountant_user', loggedUser);
        localStorage.setItem('last_user_activity', Date.now().toString());
        localStorage.removeItem('inactivity_locked');
        setInactivityLocked(false);
        setAuthPassword('');
        setTwoFactorChallenge({ active: false, username: '', code: '', recoveryKey: '', useRecoveryKey: false });

        const applyPostLoginTab = (u, prevU, isResuming) => {
          if (isResuming && (!prevU || prevU === u)) {
            const saved = localStorage.getItem(`polish_accountant_active_tab_${u}`);
            if (saved && VALID_TABS.includes(saved)) {
              setCurrentTab(saved);
              window.location.hash = `#${saved}`;
              return;
            }
          }
          setCurrentTab('dashboard');
          setInvoiceSubView('list');
          window.location.hash = '#dashboard';
        };
        applyPostLoginTab(loggedUser, prevUser, wasInactivityLocked);
        if (!wasInactivityLocked) {
          sessionStorage.removeItem(`ksef_cleared_session_${loggedUser}`);
        }
        toast.success(`Signed in as ${loggedUser}`);
      } catch (err) {
        setAuthError(err.message);
      } finally {
        setAuthLoading(false);
      }
      return;
    }

    const effectiveUsername = String(usernameInputRef.current?.value || authUsername || '').trim();
    const effectivePassword = String(passwordInputRef.current?.value || authPassword || '');
    if (effectiveUsername && effectiveUsername !== authUsername) setAuthUsername(effectiveUsername);
    if (effectivePassword && effectivePassword !== authPassword) setAuthPassword(effectivePassword);

    if (!effectiveUsername || !effectivePassword) {
      setAuthError('Please fill in all fields.');
      return;
    }

    if (loginMode === 'register' && !acceptedTerms) {
      setAuthError('Please accept the Data Safety Policy (RODO) and Tax Calculation Disclaimer to register.');
      return;
    }

    setAuthLoading(true);
    try {
      const endpoint = loginMode === 'login' ? '/api/login' : '/api/register';
      const payload = loginMode === 'login'
        ? { username: effectiveUsername, password: effectivePassword, expectedRole: authRole }
        : {
            username: effectiveUsername,
            email: authEmail.trim() || undefined,
            password: effectivePassword,
            language: authLang,
            theme: landingTheme,
            role: authRole,
            practiceName: authRole === 'accountant' ? (authPracticeName.trim() || undefined) : undefined,
            inviteToken: authRole === 'jdg' && inviteToken ? inviteToken : undefined
          };

      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        if (data?.code === 'ROLE_MISMATCH' && data.actualRole) {
          setRoleMismatchHint({ actualRole: data.actualRole });
        }
        throw new Error(data.error || 'Authentication failed');
      }

      if (loginMode === 'login') {
        if (data.require2FA) {
          setTwoFactorChallenge({
            active: true,
            username: data.username,
            code: '',
            recoveryKey: '',
            useRecoveryKey: false
          });
          setAuthLoading(false);
          return;
        }

        const loggedUser = data.username;
        const resolvedRole = data.role === 'accountant' ? 'accountant' : 'jdg';
        const prevUser = localStorage.getItem('last_accountant_user');
        const wasInactivityLocked = inactivityLocked;

        if (prevUser && prevUser !== loggedUser) {
          resetInMemoryTenantState();
        }
        setUserRole(resolvedRole);
        localStorage.setItem('user_role', resolvedRole);
        setCurrentUser(loggedUser);
        activeSessionUser = loggedUser;
        localStorage.setItem('username', loggedUser);
        localStorage.setItem('last_accountant_user', loggedUser);
        localStorage.setItem('last_user_activity', Date.now().toString());
        localStorage.removeItem('inactivity_locked');
        setInactivityLocked(false);
        setAuthPassword('');

        // If JDG signed in via an ?invite=<token> link, automatically accept the invite
        if (resolvedRole === 'jdg' && inviteToken) {
          try {
            const accRes = await fetch(`${API_BASE_URL}/api/client/accountant/accept`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-user-username': loggedUser },
              body: JSON.stringify({ token: inviteToken })
            });
            if (accRes.ok) {
              toast.success(isAuthPl ? 'Połączono konto JDG z biurem rachunkowym!' : 'Connected your JDG workspace to your accountant!');
            }
          } catch {}
          setInviteToken('');
          if (typeof window !== 'undefined' && window.location.search.includes('invite=')) {
            window.history.replaceState(null, '', window.location.pathname + window.location.hash);
          }
        }

        // If logging in as a different user (not resuming), start on dashboard
        const applyPostLoginTab = (u, prevU, isResuming) => {
          if (isResuming && (!prevU || prevU === u)) {
            const saved = localStorage.getItem(`polish_accountant_active_tab_${u}`);
            if (saved && VALID_TABS.includes(saved)) {
              setCurrentTab(saved);
              window.location.hash = `#${saved}`;
              return;
            }
          }
          setCurrentTab('dashboard');
          setInvoiceSubView('list');
          window.location.hash = '#dashboard';
        };
        applyPostLoginTab(loggedUser, prevUser, wasInactivityLocked);

        if (!wasInactivityLocked) {
          sessionStorage.removeItem(`ksef_cleared_session_${loggedUser}`);
        }

        if (wasInactivityLocked) {
          toast.success(`Welcome back, ${loggedUser}! Resumed where you left off.`);
        } else {
          toast.success(`Signed in as ${loggedUser}`);
        }

        if (data.hasNip === false) {
          setShowOnboarding(true);
        }
        if (!data.isOAuth && !data.twoFactorEnabled) {
          toast.info('Security reminder: Connect your Authenticator App (2FA) in Settings → Security.');
        }
      } else {
        if (data.linkedAccountant) {
          toast.success(isAuthPl
            ? `Połączono z biurem: ${data.linkedAccountant.accountantFirmName}`
            : `Linked with accounting office: ${data.linkedAccountant.accountantFirmName}`);
          setInviteToken('');
          if (typeof window !== 'undefined' && window.location.search.includes('invite=')) {
            window.history.replaceState(null, '', window.location.pathname + '#login');
          }
        }
        if (data.recoveryKey) {
          setRegisteredRecoveryKey({ username: data.username, recoveryKey: data.recoveryKey });
        } else {
          toast.success('Registration successful! Please log in.');
        }
        setLoginMode('login');
        setAuthPassword('');
        setAuthEmail('');
        setAuthPracticeName('');
      }
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const completePasskeySession = async (verData) => {
    const loggedUser = verData.username;
    const resolvedRole = verData.role === 'accountant' ? 'accountant' : 'jdg';
    const prevUser = localStorage.getItem('last_accountant_user');
    const wasInactivityLocked = inactivityLocked;

    if (prevUser && prevUser !== loggedUser) {
      resetInMemoryTenantState();
    }
    setUserRole(resolvedRole);
    localStorage.setItem('user_role', resolvedRole);
    setCurrentUser(loggedUser);
    activeSessionUser = loggedUser;
    localStorage.setItem('username', loggedUser);
    localStorage.setItem('last_accountant_user', loggedUser);
    localStorage.setItem('last_user_activity', Date.now().toString());
    localStorage.removeItem('inactivity_locked');
    setInactivityLocked(false);
    setAuthPassword('');

    if (wasInactivityLocked && (!prevUser || prevUser === loggedUser)) {
      const savedUserTab = localStorage.getItem(`polish_accountant_active_tab_${loggedUser}`);
      if (savedUserTab && VALID_TABS.includes(savedUserTab)) {
        setCurrentTab(savedUserTab);
        window.location.hash = `#${savedUserTab}`;
      }
    } else {
      setCurrentTab('dashboard');
      setInvoiceSubView('list');
      window.location.hash = '#dashboard';
    }
    if (!wasInactivityLocked) {
      sessionStorage.removeItem(`ksef_cleared_session_${loggedUser}`);
    }
    if (resolvedRole === 'jdg' && inviteToken) {
      try {
        const accRes = await fetch(`${API_BASE_URL}/api/client/accountant/accept`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-username': loggedUser },
          body: JSON.stringify({ token: inviteToken })
        });
        if (accRes.ok) {
          toast.success(isAuthPl ? 'Połączono konto JDG z biurem rachunkowym!' : 'Connected your JDG workspace to your accountant!');
        }
      } catch {}
      setInviteToken('');
    }
    if (!verData.hasNip) {
      setShowOnboarding(true);
    } else {
      toast.success(isAuthPl ? `Witaj ponownie, ${loggedUser}!` : `Welcome back, ${loggedUser}!`);
    }
  };

  // Automatic Touch ID / Password Manager autofill sign-in (Safari iCloud Keychain, Chrome, Edge, 1Password)
  const scheduleAutofillLoginCheck = React.useCallback((overrideUser, overridePass) => {
    if (loginMode !== 'login' || authLoading || twoFactorChallenge.active || recoveryMode || registeredRecoveryKey) {
      return;
    }
    if (autoSubmitTimerRef.current) clearTimeout(autoSubmitTimerRef.current);
    autoSubmitTimerRef.current = setTimeout(() => {
      const u = String(overrideUser ?? usernameInputRef.current?.value ?? authUsername ?? '').trim();
      const p = String(overridePass ?? passwordInputRef.current?.value ?? authPassword ?? '');
      if (u.length < 2 || p.length < 6) return;
      const pairKey = `${u}\0${p}`;
      if (autoSubmitAttemptedPairRef.current === pairKey) return;
      autoSubmitAttemptedPairRef.current = pairKey;
      // Sync DOM values into React state before requesting form submit
      if (u !== authUsername) setAuthUsername(u);
      if (p !== authPassword) setAuthPassword(p);
      setTimeout(() => {
        loginFormRef.current?.requestSubmit?.();
      }, 30);
    }, 160);
  }, [loginMode, authLoading, twoFactorChallenge.active, recoveryMode, registeredRecoveryKey, authUsername, authPassword]);

  const handleAutofillAnimation = React.useCallback((e) => {
    if (e.animationName === 'onAutoFillStart' && loginMode === 'login') {
      scheduleAutofillLoginCheck();
    }
  }, [loginMode, scheduleAutofillLoginCheck]);

  // Auto-submit immediately after 1-click ROLE_MISMATCH portal switch when credentials are already filled
  useEffect(() => {
    if (!pendingRoleSwitchSubmitRef.current) return;
    pendingRoleSwitchSubmitRef.current = false;
    if (loginMode === 'login' && authUsername.trim() && authPassword) {
      loginFormRef.current?.requestSubmit?.();
    }
  }, [authRole, loginMode, authUsername, authPassword]);

  // Native WebAuthn Conditional UI (Passkey Touch ID right inside the username autofill popup -> instant sign-in)
  useEffect(() => {
    if (currentUser || !showAuthView || loginMode !== 'login' || recoveryMode || twoFactorChallenge.active || registeredRecoveryKey) {
      return undefined;
    }
    let cancelled = false;

    const armConditionalPasskey = async () => {
      try {
        const supported = await browserSupportsWebAuthnAutofill();
        if (!supported || cancelled) return;
        const optRes = await fetch(`${API_BASE_URL}/api/passkeys/login/options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        if (!optRes.ok || cancelled) return;
        const optData = await optRes.json();
        if (cancelled || !optData?.options) return;

        const assertion = await startAuthentication({
          optionsJSON: optData.options,
          useBrowserAutofill: true
        });
        if (cancelled) return;

        setAuthLoading(true);
        const verRes = await fetch(`${API_BASE_URL}/api/passkeys/login/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ challengeId: optData.challengeId, response: assertion })
        });
        const verData = await verRes.json();
        if (!verRes.ok) throw new Error(verData.error || 'Passkey verification failed');
        if (!cancelled) {
          await completePasskeySession(verData);
        }
      } catch (err) {
        if (!cancelled && err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') {
          setAuthError(err?.message || 'Passkey sign-in failed.');
        }
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    };

    armConditionalPasskey();
    return () => {
      cancelled = true;
      try { WebAuthnAbortService.cancelCeremony(); } catch {}
    };
  }, [currentUser, showAuthView, loginMode, recoveryMode, twoFactorChallenge.active, registeredRecoveryKey]);

  const handlePasskeyLogin = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      try { WebAuthnAbortService.cancelCeremony(); } catch {}
      const optRes = await fetch(`${API_BASE_URL}/api/passkeys/login/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: authUsername.trim() || undefined })
      });
      const optData = await optRes.json();
      if (!optRes.ok) throw new Error(optData.error || 'Failed to start passkey sign-in');

      const assertion = await startAuthentication({ optionsJSON: optData.options });

      const verRes = await fetch(`${API_BASE_URL}/api/passkeys/login/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId: optData.challengeId, response: assertion })
      });
      const verData = await verRes.json();
      if (!verRes.ok) throw new Error(verData.error || 'Passkey verification failed');

      await completePasskeySession(verData);
    } catch (err) {
      if (err?.name !== 'NotAllowedError' && err?.name !== 'AbortError') {
        setAuthError(err?.message || 'Passkey sign-in failed.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleOnboardingComplete = async (completedSettings) => {
    try {
      await handleSaveSettings(completedSettings);
      setShowOnboarding(false);
      gettingStartedAutoShownRef.current = currentUser || '__shown__';
      if (userRole !== 'accountant') setShowGettingStartedModal(true); // JDG-only guide (KSeF download, costs, ZUS)
      toast.success(settings?.language === 'pl' ? 'Dane firmy zostały pomyślnie skonfigurowane!' : 'Company data successfully configured!');
    } catch (err) {
      console.error('[Onboarding Complete Error]:', err);
      setShowOnboarding(false);
    }
  };


  const handlePasswordRecovery = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!recoveryForm.identifier.trim() || !recoveryForm.newPassword) {
      setAuthError('Please fill in identifier and new password.');
      return;
    }
    if (recoveryForm.newPassword.length < 12) {
      setAuthError('New password must be at least 12 characters.');
      return;
    }
    if (recoveryForm.method === 'totp' && !recoveryForm.code.trim()) {
      setAuthError('Please enter your 6-digit Authenticator code.');
      return;
    }
    if (recoveryForm.method === 'key' && !recoveryForm.recoveryKey.trim()) {
      setAuthError('Please enter your Emergency Recovery Key.');
      return;
    }

    setAuthLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/recover-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: recoveryForm.identifier.trim(),
          newPassword: recoveryForm.newPassword,
          code: recoveryForm.method === 'totp' ? recoveryForm.code.trim() : undefined,
          recoveryKey: recoveryForm.method === 'key' ? recoveryForm.recoveryKey.trim() : undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Password recovery failed');

      setRecoveryMode(false);
      setAuthUsername(data.username || recoveryForm.identifier.trim());
      setAuthPassword('');
      setRecoveryForm({ identifier: '', method: 'key', code: '', recoveryKey: '', newPassword: '' });
      if (data.newRecoveryKey) {
        // The used key is rotated server-side — the user must save the new one.
        setRegisteredRecoveryKey({ username: data.username || recoveryForm.identifier.trim(), recoveryKey: data.newRecoveryKey, afterReset: true });
      } else {
        toast.success(isAuthPl ? 'Hasło zmienione. Zaloguj się nowym hasłem.' : 'Password reset. Sign in with your new password.');
      }
      setLoginMode('login');
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    fetch(`${API_BASE_URL}/api/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
    if (currentUser) {
      sessionStorage.removeItem(`ksef_cleared_session_${currentUser}`);
      sessionStorage.removeItem(`ksef_auto_synced_${currentUser}`);
      localStorage.removeItem(`polish_accountant_active_tab_${currentUser}`);
      // P2-04 & P3-04: Wipe ALL cached PII/financial data for this user on explicit logout
      const nipDigits = String(settingsRef.current?.nip || settings?.nip || '').replace(/\D/g, '');
      localStorage.removeItem(`settings_${currentUser}`);
      localStorage.removeItem(`invoices_${currentUser}`);
      localStorage.removeItem(`expenses_${currentUser}`);
      localStorage.removeItem(`custom_partners_${currentUser}`);
      localStorage.removeItem(`last_ksef_sync_time_${currentUser}`);
      localStorage.removeItem(`last_ksef_sync_count_${currentUser}`);
      localStorage.removeItem(`last_ksef_sync_sales_${currentUser}`);
      localStorage.removeItem(`last_ksef_sync_costs_${currentUser}`);
      localStorage.removeItem(`invoice_item_catalog_${currentUser}`);
      localStorage.removeItem(`polish_accountant_invoice_ui_${currentUser}`);
      localStorage.removeItem('polish_accountant_deleted_partners');
      if (nipDigits) {
        localStorage.removeItem(`inv_attachments_${nipDigits}`);
        localStorage.removeItem(`templates_vault_${nipDigits}`);
      }
      try {
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith('last_notifications_read_at_')) localStorage.removeItem(k);
        });
      } catch {}
    }
    localStorage.removeItem('polish_accountant_active_tab');
    setCurrentTab('dashboard');
    setInvoiceSubView('list');
    if (typeof window !== 'undefined') window.location.hash = '#dashboard';
    activeSessionUser = null;
    setCurrentUser(null);
    setUserRole('jdg');
    setClientAccountant({ linked: null, pendingInvites: [], outgoingCeidgRequests: [] });
    setClientClosing({});
    localStorage.removeItem('username');
    localStorage.removeItem('user_role');
    localStorage.removeItem('inactivity_locked');
    setInactivityLocked(false);
    setShowOnboarding(false);
    setShowKsefModal(false);
    setShowFeedbackModal(false);
    setRoleMismatchHint(null);
    autoSubmitAttemptedPairRef.current = '';
    setTwoFactorChallenge({ active: false, username: '', code: '', recoveryKey: '', useRecoveryKey: false });
    resetInMemoryTenantState();
    setAuthPassword('');
  };

  const handleUpdateCustomPartners = async (updated) => {
    setCustomPartners(updated);
    if (currentUser) {
      localStorage.setItem(`custom_partners_${currentUser}`, JSON.stringify(updated));
      try {
        const headers = { 
          'Content-Type': 'application/json',
          'X-User-Username': currentUser 
        };
        await fetch(`${API_BASE_URL}/api/custom-partners`, {
          method: 'POST',
          headers,
          body: JSON.stringify(updated)
        });
      } catch (err) {
        console.error('Failed to save custom partners to backend:', err);
      }
    }
  };

  const handleAddCustomPartner = (newPartner) => {
    // Avoid duplicates
    if (customPartners.some(p => p.name === newPartner.name)) return;
    const updated = [newPartner, ...customPartners];
    handleUpdateCustomPartners(updated);
  };
  
  // Application Data States
  const [invoices, setInvoices] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [settings, setSettings] = useState({
    companyName: '',
    nip: '',
    street: '',
    postalCode: '',
    city: '',
    companyEmail: '',
    website: '',
    bankAccount: '',
    bankAccounts: [],
    bankName: '',
    swift: '',
    companyLogo: '',
    invertLogoInDarkMode: false,
    zusAccount: '',
    taxMicroaccount: '',
    openingDate: '',
    taxScheme: '',
    ryczaltRate: 0.085,
    sicknessOptIn: false,
    socialExempt: false,
    employmentStartDate: '',
    employmentEndDate: '',
    uopIncome: '',
    geminiApiKey: '',
    gusApiKey: '',
    smtpHost: '',
    smtpPort: '587',
    smtpSecure: false,
    smtpUser: '',
    smtpPass: '',
    smtpFrom: '',
    smtpBcc: '',
    ksefToken: '',
    language: 'en',
    theme: 'light',
    palette: 'original',
    fontSize: 'compact',
    pkd: ''
  });

  // Auto-open GettingStartedModal once per session for new users who finished onboarding but haven't connected KSeF or added docs yet
  useEffect(() => {
    if (!currentUser || userRole === 'accountant' || showOnboarding || !settings?.onboardingCompleted) return;
    if (settings?.gettingStartedDismissed) return;
    if (gettingStartedAutoShownRef.current === currentUser) return;
    const hasKsef = Boolean(settings?.ksefConnected || settings?.ksefSessionActive || (settings?.ksefToken && String(settings.ksefToken).trim()));
    const hasDocs = (Array.isArray(invoices) && invoices.length > 0) || (Array.isArray(expenses) && expenses.length > 0);
    if (!hasKsef && !hasDocs) {
      gettingStartedAutoShownRef.current = currentUser;
      setShowGettingStartedModal(true);
    }
  }, [currentUser, userRole, showOnboarding, settings?.onboardingCompleted, settings?.gettingStartedDismissed, settings?.ksefConnected, settings?.ksefSessionActive, settings?.ksefToken, invoices, expenses]);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  // Handle Theme (light/dark), Color Palette, Invert Logo, and Font Size attributes (6px - 16px)
  const rawTheme = settings?.theme || localStorage.getItem('app_theme') || 'light';
  const currentTheme = rawTheme === 'dark' ? 'dark' : 'light';
  const currentPalette = settings?.palette || localStorage.getItem('app_palette') || 'original';
  
  const parseFontSize = (val) => {
    if (!val) return 13;
    if (val === 'compact') return 12;
    if (val === 'standard') return 14;
    if (val === 'comfortable') return 16;
    const num = parseFloat(val);
    if (isNaN(num)) return 13;
    return Math.min(16, Math.max(6, num));
  };

  const currentFontSize = parseFontSize(settings?.fontSize || localStorage.getItem('app_font_size'));
  
  useEffect(() => {
    const activeTheme = currentUser ? currentTheme : landingTheme;
    const activePalette = currentUser ? currentPalette : 'original';
    document.documentElement.setAttribute('data-theme', activeTheme);
    document.documentElement.setAttribute('data-palette', activePalette);
    if (currentUser) {
      localStorage.setItem('app_theme', currentTheme);
      localStorage.setItem('app_palette', currentPalette);
    }
    document.documentElement.style.fontSize = `${currentFontSize}px`;
    document.documentElement.style.setProperty('--app-font-size', `${currentFontSize}px`);
    document.documentElement.setAttribute('data-font-size', String(currentFontSize));
    localStorage.setItem('app_font_size', String(currentFontSize));
    document.documentElement.setAttribute('data-invert-user-logo', settings?.invertLogoInDarkMode ? 'true' : 'false');

    // Dynamically match mobile browser status/address bar theme
    const themeColor = activeTheme === 'dark' ? '#141720' : (currentUser ? '#e6ecf4' : '#ffffff');
    document.querySelectorAll('meta[name="theme-color"]').forEach(el => {
      el.setAttribute('content', themeColor);
    });
  }, [currentTheme, currentPalette, currentFontSize, settings?.invertLogoInDarkMode, currentUser, showAuthView, landingTheme]);

  // Auto-redirect if Joint PIT tab is active but user tax scheme does not permit joint filing
  useEffect(() => {
    if (settings?.taxScheme !== 'scale' && currentTab === 'joint-pit') {
      setCurrentTab('dashboard');
    }
  }, [settings?.taxScheme, currentTab]);

  const toggleTheme = () => {
    const next = currentTheme === 'dark' ? 'light' : 'dark';
    handleSaveSettings({ theme: next });
    localStorage.setItem('app_theme', next);
    document.documentElement.setAttribute('data-theme', next);
  };

  // KSeF sync status: idle | syncing | done | error
  const [ksefSyncStatus, setKsefSyncStatus] = useState({ status: 'idle', count: 0, lastSync: null, error: null });

  // Load data from LocalStorage on mount and fetch from backend
  const fetchDocuments = async () => {
    try {
      const headers = currentUser ? { 'X-User-Username': currentUser } : {};
      let activeSettings = settings;
      
      // Load user settings from backend
      try {
        const settingsRes = await fetch(`${API_BASE_URL}/api/settings`, { headers });
        if (settingsRes.ok) {
          const backendSettings = await settingsRes.json();
          if (backendSettings && Object.keys(backendSettings).length > 0) {
            setSettings(backendSettings);
            activeSettings = backendSettings;
            localStorage.setItem(`settings_${currentUser}`, JSON.stringify(backendSettings));
          }
        }
      } catch (settingsErr) {
        console.error('Failed to load settings from backend:', settingsErr);
      }

      // Load custom partners from backend
      try {
        const partnersRes = await fetch(`${API_BASE_URL}/api/custom-partners`, { headers });
        if (partnersRes.ok) {
          const backendPartners = await partnersRes.json();
          if (Array.isArray(backendPartners)) {
            setCustomPartners(backendPartners);
            localStorage.setItem(`custom_partners_${currentUser}`, JSON.stringify(backendPartners));
          }
        }
      } catch (partnersErr) {
        console.error('Failed to load custom partners from backend:', partnersErr);
      }

      const res = await fetch(`${API_BASE_URL}/api/documents`, { headers });
      if (!res.ok) throw new Error('Failed to fetch documents');
      const data = await res.json();
      
      const buyerInvoices = data
        .filter(doc => doc.category === 'Buyer Invoice')
        .map(doc => {
          if (doc.richData) {
            return {
              ...doc.richData,
              issueDate: normalizeDateToYmd(doc.richData.issueDate || doc.date_issued),
              saleDate: normalizeDateToYmd(doc.richData.saleDate || doc.date_delivery || doc.richData.issueDate || doc.date_issued),
              dueDate: normalizeDateToYmd(doc.richData.dueDate || doc.richData.saleDate || doc.date_delivery || doc.date_issued),
              isPaid: doc.isPaid !== undefined ? doc.isPaid : (doc.richData.isPaid !== undefined ? doc.richData.isPaid : false),
              paymentDate: doc.paymentDate || doc.richData.paymentDate || null,
              paymentTimestamp: doc.paymentTimestamp || doc.richData.paymentTimestamp || null,
              paidAmount: doc.paidAmount || doc.richData.paidAmount || null,
              emailSentDate: doc.emailSentDate || doc.richData.emailSentDate || null,
              reminderSentDate: doc.reminderSentDate || doc.richData.reminderSentDate || null,
              callSentDate: doc.callSentDate || doc.richData.callSentDate || null,
              thankYouSentDate: doc.thankYouSentDate || doc.richData.thankYouSentDate || null,
              history: doc.history || doc.richData.history || [],
              pdfExists: doc.pdfExists !== false,
              filename: doc.filename,
              type: 'invoice'
            };
          }

          const parseDate = (dStr) => normalizeDateToYmd(dStr);
          
          const isCorrection = Boolean(doc.isCorrection || String(doc.invoice_type || '').toUpperCase().startsWith('KOR'));
          
          return {
            invoiceNumber: doc.invoice_num,
            invoiceType: doc.invoice_type || (isCorrection ? 'KOR' : 'VAT'),
            isCorrection,
            correctedInvoiceNumber: doc.correctedInvoiceNumber || '',
            correctedIssueDate: doc.correctedIssueDate || '',
            correctedKsefId: doc.correctedKsefId || '',
            correctionReason: doc.correctionReason || '',
            issueDate: parseDate(doc.date_issued),
            saleDate: parseDate(doc.date_delivery) || parseDate(doc.date_issued),
            dueDate: parseDate(doc.date_delivery) || parseDate(doc.date_issued),
            seller: {
              name: doc.seller || "",
              nip: doc.seller_nip || "",
              address: doc.seller_address || ""
            },
            buyer: {
              name: doc.buyer,
              nip: doc.buyer_nip || "",
              address: doc.buyer_address || "",
              email: doc.buyer_email || doc.buyer?.email || ""
            },
            items: doc.items && doc.items.length > 0 ? doc.items.map(item => {
              const rawRate = String(item.vatRate ?? '23').trim();
              const isNumericRate = /^\d+(\.\d+)?$/.test(rawRate);
              const numericPct = isNumericRate ? Number(rawRate) : 0;
              const lineNet = Number(item.netAmount ?? 0) || 0;
              const lineVat = item.vatAmount !== undefined && item.vatAmount !== null
                ? Number(item.vatAmount)
                : Math.round(lineNet * numericPct) / 100;
              const lineGross = item.grossAmount !== undefined && item.grossAmount !== null
                ? Number(item.grossAmount)
                : Math.round((lineNet + lineVat) * 100) / 100;
              return {
                name: item.name,
                pkwiu: item.pkwiu || "",
                qty: item.qty || 1,
                unit: item.unit || "szt.",
                netPrice: item.unitPrice ?? item.netAmount ?? 0,
                vatRate: rawRate, // P1-09: preserve raw FA(3) TStawkaPodatku codes (np I, np II, 0 KR, 0 WDT, zw, oo)
                stanPrzed: Boolean(item.stanPrzed), // P1-06: preserve before-state marker so JPK computes KOR delta
                net: lineNet,
                vat: lineVat,
                gross: lineGross
              };
            }) : [
              { 
                name: doc.description, 
                pkwiu: "", 
                qty: 1, 
                unit: "service", 
                netPrice: doc.net_val !== undefined && doc.net_val !== null ? doc.net_val : doc.gross_amount / 1.23, 
                vatRate: doc.vat_val === 0 ? '0%' : (isCorrection ? '0%' : '23%'),
                net: doc.net_val !== undefined && doc.net_val !== null ? doc.net_val : doc.gross_amount / 1.23,
                vat: doc.vat_val !== undefined && doc.vat_val !== null ? doc.vat_val : doc.gross_amount - (doc.gross_amount / 1.23),
                gross: doc.gross_amount
              }
            ],
            currency: doc.currency,
            exchangeRate: doc.gross_amount_pln && doc.gross_amount ? doc.gross_amount_pln / doc.gross_amount : 1,
            exchangeDate: parseDate(doc.date_issued),
            summary: { 
              net: doc.net_val !== undefined && doc.net_val !== null ? doc.net_val : doc.gross_amount / 1.23, 
              vat: doc.vat_val !== undefined && doc.vat_val !== null ? doc.vat_val : doc.gross_amount - (doc.gross_amount / 1.23), 
              gross: doc.gross_amount 
            },
            summaryPln: { 
              net: doc.net_pln !== undefined && doc.net_pln !== null ? doc.net_pln : doc.gross_amount_pln / 1.23, 
              vat: doc.vat_pln !== undefined && doc.vat_pln !== null ? doc.vat_pln : doc.gross_amount_pln - (doc.gross_amount_pln / 1.23), 
              gross: doc.gross_amount_pln 
            },
            paymentMethod: doc.payment_method || doc.richData?.paymentMethod || "transfer",
            isPaid: doc.isPaid !== undefined ? doc.isPaid : false,
            paymentDate: doc.paymentDate || null,
            paymentTimestamp: doc.paymentTimestamp || null,
            paymentSource: doc.paymentSource || (doc.isPaid ? 'manual' : null),
            paidAmount: doc.paidAmount || null,
            emailSentDate: doc.emailSentDate || null,
            reminderSentDate: doc.reminderSentDate || null,
            callSentDate: doc.callSentDate || null,
            thankYouSentDate: doc.thankYouSentDate || null,
            splitPayment: doc.splitPayment || doc.richData?.splitPayment || false,
            cashAccounting: doc.cashAccounting || doc.richData?.cashAccounting || false,
            reverseCharge: doc.reverseCharge || doc.richData?.reverseCharge || false,
            vatExempt: doc.vatExempt || doc.richData?.vatExempt || false,
            history: doc.history || [],
            filename: doc.filename,
            pdfExists: doc.pdfExists !== false,
            type: 'invoice'
          };
        });

      const myNipClean = String(activeSettings?.nip || '').replace(/[^0-9]/g, '');
      const accountantExpenses = data
        .filter(doc => {
          if (doc.category === 'Buyer Invoice') return false;
          const invNumClean = String(doc.invoice_num || '').trim();
          const hasSeller = Boolean(String(doc.seller || '').trim());
          // Drop corrupted/orphan PDF parse artifacts (e.g. "Nr:" with no seller)
          if (!hasSeller && (!invNumClean || /^nr:?$/i.test(invNumClean))) return false;
          // Never classify user's own sales invoice as a cost invoice
          const docSellerNip = String(doc.seller_nip || '').replace(/[^0-9]/g, '');
          if (myNipClean && docSellerNip && myNipClean === docSellerNip) return false;
          return true;
        })
        .map(doc => {
          const parseDate = (dStr) => normalizeDateToYmd(dStr);
          
          const isPit = doc.description && doc.description.toLowerCase().includes('pit');
          const sellerNip = doc.seller_nip || "";
          const sellerAddress = doc.seller_address || "";

          const cur = (doc.currency || 'PLN').toUpperCase();
          const parsedRate = doc.gross_amount_pln && doc.gross_amount ? doc.gross_amount_pln / doc.gross_amount : 0;
          const isUnconvertedForeign = cur !== 'PLN' && (!parsedRate || Math.abs(parsedRate - 1) < 0.0001);
          const fxMissing = Boolean(doc.fxMissing || isUnconvertedForeign);
          const rate = cur === 'PLN' ? 1 : (!fxMissing ? parsedRate : 0);

          const originalNet = doc.net_val !== null && doc.net_val !== undefined ? doc.net_val : doc.gross_amount;
          const originalVat = doc.vat_val !== null && doc.vat_val !== undefined ? doc.vat_val : (doc.gross_amount - originalNet);
          const netAmount = !fxMissing && doc.net_pln !== null && doc.net_pln !== undefined && doc.net_pln !== 0 ? doc.net_pln : (fxMissing ? 0 : originalNet * rate);
          const vatAmount = !fxMissing && doc.vat_pln !== null && doc.vat_pln !== undefined && doc.vat_pln !== 0 ? doc.vat_pln : (fxMissing ? 0 : originalVat * rate);
          const grossAmount = !fxMissing && doc.gross_amount_pln !== null && doc.gross_amount_pln !== undefined && doc.gross_amount_pln !== 0 ? doc.gross_amount_pln : (fxMissing ? 0 : doc.gross_amount * rate);
          
          const isExpenseCorrection = Boolean(doc.isCorrection || String(doc.invoice_type || '').toUpperCase().startsWith('KOR'));

          return {
            invoiceNumber: doc.invoice_num,
            type: isExpenseCorrection ? 'KOR' : 'VAT',
            invoiceType: doc.invoice_type || (isExpenseCorrection ? 'KOR' : 'VAT'),
            isCorrection: isExpenseCorrection,
            fxMissing,
            correctedInvoiceNumber: doc.correctedInvoiceNumber || '',
            correctedKsefId: doc.correctedKsefId || '',
            correctionReason: doc.correctionReason || '',
            issueDate: parseDate(doc.date_issued),
            saleDate: parseDate(doc.date_delivery) || parseDate(doc.date_issued),
            sellerName: doc.seller,
            sellerNip,
            sellerAddress,
            buyerName: doc.buyer || activeSettings.companyName || "Your Company",
            buyerNip: doc.buyer_nip || activeSettings.nip || "",
            buyerAddress: doc.buyer_address || [activeSettings.street, activeSettings.postalCode, activeSettings.city].filter(Boolean).join(', ') || "Your Address",
            dueDate: doc.due_date ? parseDate(doc.due_date) : (parseDate(doc.date_delivery) || parseDate(doc.date_issued)),
            bankAccount: doc.bank_account || doc.richData?.bankAccount || "",
            swift: doc.swift || doc.richData?.swift || "",
            bankName: doc.bank_name || doc.richData?.bankName || "",
            paymentMethod: doc.payment_method || doc.richData?.paymentMethod || "transfer",
            sellerEmail: doc.seller_email || "",
            buyerEmail: doc.buyer_email || "",
            currency: doc.currency,
            originalNet,
            originalVat,
            originalGross: doc.gross_amount,
            exchangeRate: rate,
            netAmount,
            vatAmount,
            grossAmount,
            category: (doc.expense_category && doc.expense_category !== 'Other')
              ? doc.expense_category 
              : (doc.category && ['Software', 'Equipment', 'Office', 'Car', 'Utilities', 'Services', 'Marketing'].includes(doc.category) 
                  ? doc.category 
                  : (doc.expense_category || (isPit ? 'Other' : 'Office'))),
            description: doc.description,
            items: doc.items || doc.richData?.items || [],
            splitPayment: doc.splitPayment || doc.richData?.splitPayment || false,
            cashAccounting: doc.cashAccounting || doc.richData?.cashAccounting || false,
            reverseCharge: doc.reverseCharge || doc.richData?.reverseCharge || false,
            vatExempt: doc.vatExempt || doc.richData?.vatExempt || false,
            filename: doc.filename,
            manualId: doc.manualId || undefined,
            rawXml: doc.rawXml || doc.richData?.rawXml || "",
            richData: doc.richData || null,
            ksef_ref: doc.ksef_ref || doc.ksefNumber || "",
            ksefNumber: doc.ksefNumber || doc.ksef_ref || "",
            invoiceHash: doc.invoiceHash || doc.hash || "",
            ksefQrUrl: doc.ksefQrUrl || "",
            isPaid: doc.isPaid !== undefined ? doc.isPaid : false,
            paymentDate: doc.paymentDate || null,
            paymentTimestamp: doc.paymentTimestamp || null,
            paymentSource: doc.paymentSource || (doc.isPaid ? 'manual' : null),
            paidAmount: doc.paidAmount || null,
            vehicleDeduction: doc.vehicleDeduction || '',
            carUsageMode: doc.carUsageMode || '',
            carExpenseType: doc.carExpenseType || '',
            vatDeductibility: doc.vatDeductibility,
            sellerCountry: doc.sellerCountry || doc.seller_country || 'PL',
            accountantApproved: Boolean(doc.accountantApproved),
            accountantReviewedBy: doc.accountantReviewedBy || null,
            accountantReviewedAt: doc.accountantReviewedAt || null,
            history: doc.history || []
          };
        });

      // Server response is authoritative over localStorage first-paint cache (P1-20)
      if (buyerInvoices.length > 0) {
        const finalInvoices = buyerInvoices.map(inv => ({
          ...inv,
          paymentKey: getCanonicalPaymentKey({ ...inv, direction: 'sales' }),
          issueDate: normalizeDateToYmd(inv.issueDate || inv.date_issued),
          saleDate: normalizeDateToYmd(inv.saleDate || inv.date_delivery || inv.issueDate),
          dueDate: normalizeDateToYmd(inv.dueDate || inv.due_date || inv.issueDate),
          paymentDate: inv.paymentDate ? normalizeDateToYmd(inv.paymentDate) : null
        }));
        if (currentUser) {
          localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(finalInvoices));
        }
        setInvoices(finalInvoices);
      } else {
        if (currentUser) localStorage.removeItem(`invoices_${currentUser}`);
        setInvoices([]);
      }
      if (accountantExpenses.length > 0) {
        const finalExpenses = accountantExpenses.map(exp => ({
          ...exp,
          paymentKey: getCanonicalPaymentKey({ ...exp, direction: 'purchase' }),
          issueDate: normalizeDateToYmd(exp.issueDate || exp.date_issued),
          saleDate: normalizeDateToYmd(exp.saleDate || exp.date_delivery || exp.issueDate),
          dueDate: normalizeDateToYmd(exp.dueDate || exp.due_date || exp.issueDate),
          paymentDate: exp.paymentDate ? normalizeDateToYmd(exp.paymentDate) : null
        }));
        if (currentUser) {
          localStorage.setItem(`expenses_${currentUser}`, JSON.stringify(finalExpenses));
        }
        setExpenses(finalExpenses);
      } else {
        if (currentUser) localStorage.removeItem(`expenses_${currentUser}`);
        setExpenses([]);
      }
    } catch (err) {
      console.error('Error fetching documents from backend:', err);
    }
  };

  const handleSync = async () => {
    try {
      const headers = currentUser ? { 'X-User-Username': currentUser } : {};
      const res = await fetch(`${API_BASE_URL}/api/refresh`, { method: 'POST', headers });
      if (!res.ok) throw new Error('Sync failed');
      await fetchDocuments();
      return true;
    } catch (err) {
      console.error('Sync failed:', err);
      toast.error('Failed to sync invoices and payments: ' + err.message);
      return false;
    }
  };

  // Load cached KSeF sync status without triggering a live KSeF sync on page refresh
  const loadCachedKsefStatus = async (user) => {
    if (!user) return;
    try {
      const statusRes = await fetch(`${API_BASE_URL}/api/ksef-sync`, {
        headers: { 'X-User-Username': user }
      });
      const statusData = await statusRes.json();
      if (statusData && statusData.lastSync) {
        setKsefSyncStatus({
          status: 'done',
          count: statusData.count ?? 0,
          newSales: statusData.newSales ?? 0,
          newCosts: statusData.newCosts ?? 0,
          lastSync: statusData.lastSync,
          error: null,
          isCached: true
        });
      }
    } catch {}
  };

  // KSeF sync: runs on background timer, credential save, or manual user click. Non-blocking.
  const triggerKsefSync = async (user, currentSettings, force = false) => {
    const effectiveSettings = currentSettings || settingsRef.current || settings;
    const token = effectiveSettings?.ksefToken || '';
    const nip   = (effectiveSettings?.nip || '').replace(/[^0-9]/g, '');
    // A Profil Zaufany connection may hold only a server-side refresh token (no ksefToken in the browser)
    const hasKsefCredentials = Boolean(token || effectiveSettings?.ksefConnected || effectiveSettings?.ksefSessionActive);
    if (!hasKsefCredentials || !nip || !user) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setKsefSyncStatus({
        status: 'error',
        count: 0,
        lastSync: null,
        error: effectiveSettings?.language === 'pl'
          ? 'Brak połączenia z internetem (KSeF wymaga dostępu do sieci)'
          : 'No internet connection (KSeF requires network access)'
      });
      return;
    }

    const now = Date.now();
    const lastSyncTimeKey = `last_ksef_sync_time_${user}`;
    const lastSyncCountKey = `last_ksef_sync_count_${user}`;
    const lastSyncSalesKey = `last_ksef_sync_sales_${user}`;
    const lastSyncCostsKey = `last_ksef_sync_costs_${user}`;
    const sessionSyncKey   = `ksef_auto_synced_${user}`;

    const lastSyncTime = localStorage.getItem(lastSyncTimeKey);
    const lastSyncCount = localStorage.getItem(lastSyncCountKey);
    const lastSyncSales = localStorage.getItem(lastSyncSalesKey);
    const lastSyncCosts = localStorage.getItem(lastSyncCostsKey);

    // Rate limiting: strict 15-minute cooldown across logins/logouts and reloads
    const COOLDOWN_MS = 15 * 60 * 1000;

    // Also check backend ksef_sync_<user>.json timestamp so logging out/in never resets the 15-min timer
    let effectiveLastSyncMs = lastSyncTime ? Number(lastSyncTime) : 0;
    let cachedSales = lastSyncSales !== null ? Number(lastSyncSales) : undefined;
    let cachedCosts = lastSyncCosts !== null ? Number(lastSyncCosts) : undefined;
    let cachedCount = lastSyncCount !== null ? Number(lastSyncCount) : 0;

    if (!force) {
      try {
        const statusRes = await fetch(`${API_BASE_URL}/api/ksef-sync`, {
          headers: { 'X-User-Username': user }
        });
        const statusData = await statusRes.json();
        if (statusData && statusData.lastSync) {
          const serverSyncMs = new Date(statusData.lastSync).getTime();
          if (!isNaN(serverSyncMs) && serverSyncMs > effectiveLastSyncMs) {
            effectiveLastSyncMs = serverSyncMs;
            localStorage.setItem(lastSyncTimeKey, String(serverSyncMs));
          }
          if (statusData.newSales !== undefined) {
            cachedSales = statusData.newSales;
            localStorage.setItem(lastSyncSalesKey, String(cachedSales));
          }
          if (statusData.newCosts !== undefined) {
            cachedCosts = statusData.newCosts;
            localStorage.setItem(lastSyncCostsKey, String(cachedCosts));
          }
          if (statusData.count !== undefined) {
            cachedCount = statusData.count;
            localStorage.setItem(lastSyncCountKey, String(cachedCount));
          }
        }
      } catch {}
    }

    if (!force && effectiveLastSyncMs > 0 && (now - effectiveLastSyncMs < COOLDOWN_MS)) {
      const lastSyncIso = new Date(effectiveLastSyncMs).toISOString();
      setKsefSyncStatus({
        status: 'done',
        count: cachedCount,
        newSales: cachedSales ?? 0,
        newCosts: cachedCosts ?? 0,
        lastSync: lastSyncIso,
        error: null,
        isCached: true
      });
      sessionStorage.setItem(sessionSyncKey, 'true');
      return;
    }

    setKsefSyncStatus({ status: 'syncing', count: 0, lastSync: null, error: null });
    try {
      const syncUrl = force ? `${API_BASE_URL}/api/ksef-sync?force=true` : `${API_BASE_URL}/api/ksef-sync`;
      const syncHeaders = {
        'Content-Type': 'application/json',
        'X-User-Username': user,
        'X-User-Nip': nip
      };
      // Never put masked secret ('••••••••', U+2022) in HTTP headers — fetch throws ByteString TypeError; backend resolves stored token
      if (token && token !== '••••••••' && [...token].every(ch => ch.charCodeAt(0) <= 0xFF)) {
        syncHeaders['X-KSeF-Token'] = token;
      }
      const res = await fetch(syncUrl, {
        method: 'POST',
        headers: syncHeaders,
        body: JSON.stringify({
          ksefSyncCosts: effectiveSettings?.ksefSyncCosts !== false,
          ksefSyncSales: effectiveSettings?.ksefSyncSales !== false,
          ksefSyncFromDate: effectiveSettings?.ksefSyncFromDate || ''
        })
      });
      const data = await res.json();
      if (data.skipped) {
        setKsefSyncStatus({ status: 'idle', count: 0, lastSync: null, error: null });
        sessionStorage.setItem(sessionSyncKey, 'true');
        return;
      }
      if (!res.ok || data.success === false) throw new Error(data.error || 'KSeF sync failed');
      
      const syncTimeMs = data.lastSync ? new Date(data.lastSync).getTime() : now;
      localStorage.setItem(lastSyncTimeKey, String(syncTimeMs));
      localStorage.setItem(lastSyncCountKey, String(data.synced || 0));
      localStorage.setItem(lastSyncSalesKey, String(data.newSales !== undefined ? data.newSales : 0));
      localStorage.setItem(lastSyncCostsKey, String(data.newCosts !== undefined ? data.newCosts : 0));
      sessionStorage.setItem(sessionSyncKey, 'true');

      setKsefSyncStatus({ 
        status: 'done', 
        count: data.synced || 0, 
        newSales: data.newSales, 
        newCosts: data.newCosts, 
        lastSync: data.lastSync || new Date(syncTimeMs).toISOString(), 
        error: null, 
        isCached: Boolean(data.cached) 
      });
      if (data.synced > 0 && !data.cached) await fetchDocuments(); // reload only if new data arrived
      if (force && !data.cached) {
        const isPlSync = effectiveSettings?.language === 'pl';
        toast.success(isPlSync
          ? `KSeF: pobrano ${data.newSales || 0} faktur sprzedaży i ${data.newCosts || 0} kosztowych`
          : `KSeF: downloaded ${data.newSales || 0} sales and ${data.newCosts || 0} cost invoices`);
      }
    } catch (err) {
      console.warn('[KSeF] Sync notice:', err.message);
      // Lock the 15-minute cooldown even on rate-limit / 429 so it never hammers KSeF
      localStorage.setItem(lastSyncTimeKey, String(now));
      localStorage.setItem(lastSyncCountKey, '0');
      if (String(err.message || '').includes('429')) {
        setKsefSyncStatus({
          status: 'done',
          count: cachedCount,
          newSales: cachedSales ?? 0,
          newCosts: cachedCosts ?? 0,
          lastSync: new Date(now).toISOString(),
          error: null,
          isCached: true
        });
      } else {
        setKsefSyncStatus({ status: 'error', count: 0, lastSync: null, error: err.message });
      }
    }
  };

  useEffect(() => {
    if (!currentUser) return;

    // All keys are scoped per user to prevent data leaking between accounts
    const savedSettings = localStorage.getItem(`settings_${currentUser}`);
    const savedInvoices = localStorage.getItem(`invoices_${currentUser}`);
    const savedExpenses = localStorage.getItem(`expenses_${currentUser}`);
    const savedPartners = localStorage.getItem(`custom_partners_${currentUser}`);

    if (savedSettings) {
      const parsed = JSON.parse(savedSettings);
      setSettings(parsed);
    }
    // If no settings saved, leave as empty defaults (state is already reset on login)

    const cleanBlankAutoDrafts = (list) => {
      if (!Array.isArray(list)) return [];
      return list.filter(inv => !inv.isAutoDraft && inv.invoiceNumber !== 'DRAFT-TEMP');
    };

    if (savedInvoices) {
      try {
        const parsed = JSON.parse(savedInvoices);
        const cleaned = cleanBlankAutoDrafts(parsed);
        setInvoices(cleaned);
        localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(cleaned));
      } catch (e) {
        console.error(e);
      }
    }

    if (savedExpenses) {
      setExpenses(JSON.parse(savedExpenses));
    }

    if (savedPartners) {
      setCustomPartners(JSON.parse(savedPartners));
    }

    // Fetch live user data and documents from backend on start
    fetchDocuments().then(() => {
      fetch(`${API_BASE_URL}/api/settings`, {
        headers: { 'X-User-Username': currentUser }
      })
        .then(r => r.json())
        .then(liveSettings => {
          if (liveSettings && Object.keys(liveSettings).length > 0) {
            setSettings(liveSettings);
            localStorage.setItem(`settings_${currentUser}`, JSON.stringify(liveSettings));
            if (liveSettings?.ksefToken && liveSettings?.nip) {
              loadCachedKsefStatus(currentUser);
            }
          }
        })
        .catch(err => {
          console.warn('[Settings] Live fetch error:', err.message);
          loadCachedKsefStatus(currentUser);
        });
    });

    // Background KSeF auto-sync every 15 minutes while app stays open (P2-05: read live ref, never stale closure)
    const ksefIntervalId = setInterval(() => {
      const latestSettings = settingsRef.current || (() => {
        try {
          const raw = localStorage.getItem(`settings_${currentUser}`);
          return raw ? JSON.parse(raw) : null;
        } catch { return null; }
      })();
      if (latestSettings?.autoKsefSync !== false) {
        triggerKsefSync(currentUser, latestSettings, false);
      }
    }, 15 * 60 * 1000);

    return () => clearInterval(ksefIntervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser]);


  // Setters with server-authoritative delta POST and rollback on failure (P1-18, P1-20)
  const handleSaveSettings = async (newSettings) => {
    const prevSnapshot = settings;
    const merged = {
      ...settings,
      ...newSettings,
      paidStatus: {
        ...(settings?.paidStatus || {}),
        ...(newSettings?.paidStatus || {})
      },
      sentAlerts: {
        ...(settings?.sentAlerts || {}),
        ...(newSettings?.sentAlerts || {})
      }
    };
    setSettings(merged);
    // Demo workspace is read-only on the server: keep changes (night mode, language…) for this visit only.
    if (currentUser === 'demo') return;
    if (currentUser) {
      const prevNip = String(settings?.nip || '').replace(/\D/g, '');
      const nextNip = newSettings.nip !== undefined ? String(newSettings.nip || '').replace(/\D/g, '') : prevNip;
      if (nextNip && nextNip !== prevNip && settings?.ksefConnected) {
        triggerKsefSync(currentUser, merged, false);
      }
      try {
        localStorage.setItem(`settings_${currentUser}`, JSON.stringify(merged));
      } catch (e) {
        console.warn('localStorage error:', e);
      }
      try {
        const res = await fetch(`${API_BASE_URL}/api/settings`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-Username': currentUser
          },
          body: JSON.stringify(newSettings)
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson?.error || `HTTP ${res.status}`);
        }
        const data = await res.json();
        if (data?.settings) {
          setSettings(data.settings);
          try {
            localStorage.setItem(`settings_${currentUser}`, JSON.stringify(data.settings));
          } catch {}
        }
      } catch (err) {
        console.error('Failed to save settings on backend:', err);
        setSettings(prevSnapshot);
        try { localStorage.setItem(`settings_${currentUser}`, JSON.stringify(prevSnapshot)); } catch {}
        toast.error(settings?.language === 'pl' ? `Błąd zapisu ustawień: ${err.message}` : `Failed to save settings: ${err.message}`);
      }
    }
  };

  const handleAutoSaveDraft = (draftInv) => {
    const hasContent = Boolean(
      (draftInv.buyer?.name && draftInv.buyer.name.trim()) ||
      (draftInv.buyer?.nip && draftInv.buyer.nip.trim()) ||
      (draftInv.items && draftInv.items.some(it => (it.name && it.name.trim()) || (it.netPrice && it.netPrice > 0))) ||
      (draftInv.summary?.gross && draftInv.summary.gross > 0)
    );
    if (!hasContent) return;

    setInvoices(prev => {
      const filtered = prev.filter(inv => 
        inv.invoiceNumber !== draftInv.invoiceNumber &&
        (draftInv.invoiceNumber === 'DRAFT-TEMP' || inv.invoiceNumber !== 'DRAFT-TEMP')
      );
      
      const updated = [draftInv, ...filtered];
      localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
      return updated;
    });
  };

  const handleDiscardDraft = (invoiceNumber) => {
    setInvoices(prev => {
      const updated = prev.filter(inv => inv.invoiceNumber !== invoiceNumber && inv.invoiceNumber !== 'DRAFT-TEMP');
      localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
      return updated;
    });
  };

  const handleSaveOrUpdateInvoice = (newInvoice) => {
    let finalInvoice = { ...newInvoice };
    delete finalInvoice.isAutoDraft;

    const existingRealKsef = formatKsefReferenceNumber(finalInvoice, settings);
    const shouldQueueKsef = Boolean(finalInvoice.isSendKsef && !existingRealKsef);
    if (shouldQueueKsef) {
      finalInvoice.ksefStatus = 'pending';
      finalInvoice.ksefNumber = null;
    } else if (!existingRealKsef && !finalInvoice.isSendKsef && finalInvoice.isB2C && !String(finalInvoice.buyer?.nip || '').trim()) {
      finalInvoice.ksefStatus = 'outside_ksef';
    }

    setInvoices(prev => {
      const exists = prev.some(inv => inv.invoiceNumber === newInvoice.invoiceNumber);
      let updated;
      
      const cleanedPrev = prev.filter(inv => 
        inv.invoiceNumber !== newInvoice.invoiceNumber && 
        inv.invoiceNumber !== 'DRAFT-TEMP'
      );
      
      if (exists) {
        const existing = prev.find(inv => inv.invoiceNumber === newInvoice.invoiceNumber);
        const history = existing?.history || [];
        const newHistory = [
          ...history,
          { action: 'Invoice edited/updated', date: new Date().toLocaleString() }
        ];
        finalInvoice = { ...finalInvoice, history: newHistory };
        updated = [finalInvoice, ...cleanedPrev];
      } else {
        const history = [
          ...(Array.isArray(finalInvoice.history) ? finalInvoice.history : []),
          { action: 'Invoice created', date: new Date().toLocaleString() }
        ];
        finalInvoice = { ...finalInvoice, history };
        updated = [finalInvoice, ...cleanedPrev];
      }
      localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
      return updated;
    });

    // Generate PDF lazily on demand and save to backend
    import('./utils/pdfGenerator')
      .then(({ generateInvoicePdf }) => {
        const pdfBase64 = generateInvoicePdf(finalInvoice, settings);
        return fetch(`${API_BASE_URL}/api/save-invoice`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            invoice: finalInvoice,
            pdfBase64
          })
        });
      })
      .then(res => {
        if (!res.ok) throw new Error('Backend failed to save invoice');
        return res.json();
      })
      .then(data => {
        console.log('Saved invoice to backend folder & DB:', data);
        fetchDocuments(); // Refresh backend documents cache
        if (shouldQueueKsef) {
          handleSendToKsef(finalInvoice.invoiceNumber, finalInvoice);
        }
      })
      .catch(err => {
        console.error('Error generating/saving invoice PDF to backend:', err);
      });

    setInvoiceSubView('list');
    setInvoiceToEdit(null);
  };

  const handleStartEditInvoice = (invoice) => {
    setInvoiceToEdit(invoice);
    setInvoiceSubView('creator');
  };

  const handleIssueForBuyer = (buyerOrInvoice) => {
    const buyerObj = buyerOrInvoice?.buyer
      ? buyerOrInvoice.buyer
      : (buyerOrInvoice?.invoiceNumber
        ? { name: buyerOrInvoice.buyerName || '', nip: buyerOrInvoice.buyerNip || '' }
        : buyerOrInvoice);
    setSelectedPartnerForInvoice(buyerObj);
    setInvoiceToEdit(null);
    setInvoiceSubView('creator');
    handleTabSwitch('invoice');
  };

  const handleIssueCorrectiveInvoice = (originalInvoice) => {
    const nextNum = originalInvoice.invoiceNumber.includes('KOR')
      ? `${originalInvoice.invoiceNumber}-COR`
      : `${originalInvoice.invoiceNumber}/KOR`;
    
    const isPl = settings?.language === 'pl';
    const notesTemplate = isPl 
      ? `Korekta do faktury nr ${originalInvoice.invoiceNumber}. Przyczyna korekty: `
      : `Correction to invoice no. ${originalInvoice.invoiceNumber}. Reason for correction: `;
    
    const draftCorrection = {
      invoiceNumber: nextNum,
      type: 'KOR',
      isCorrection: true,
      correctedInvoiceNumber: originalInvoice.invoiceNumber,
      correctedIssueDate: originalInvoice.issueDate || '',
      correctedKsefId: formatKsefReferenceNumber(originalInvoice, settings) || '',
      beforeItems: (originalInvoice.items || []).map(item => ({ ...item })),
      buyer: originalInvoice.buyer,
      currency: originalInvoice.currency || 'PLN',
      paymentMethod: originalInvoice.paymentMethod || 'transfer',
      issueDate: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }),
      saleDate: originalInvoice.saleDate || originalInvoice.issueDate || '',
      dueDate: originalInvoice.dueDate,
      items: (originalInvoice.items || []).map(item => ({ ...item })),
      notes: notesTemplate,
    };
    
    setInvoiceToEdit(draftCorrection);
    setInvoiceSubView('creator');
  };

  const handleTogglePayment = (invoiceNumber) => {
    setInvoices(prev => {
      let updatedInv = null;
      const now = new Date();
      const d = String(now.getDate()).padStart(2, '0');
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const y = now.getFullYear();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      const formattedTimestamp = `${d}-${m}-${y} ${hh}:${mm}:${ss}`;
      const defaultYmd = `${y}-${m}-${d}`;

      const updated = prev.map(inv => {
        if (inv.invoiceNumber === invoiceNumber) {
          if (inv.isPaid) {
            // Irreversible: already paid
            return inv;
          }
          const history = inv.history || [];
          const newHistory = [
            ...history,
            { action: `Marked as Paid: ${formattedTimestamp}`, date: new Date().toLocaleString() }
          ];
          updatedInv = { 
            ...inv, 
            isPaid: true, 
            paymentDate: defaultYmd,
            paymentTimestamp: formattedTimestamp,
            paymentSource: 'manual',
            paidAmount: inv.paidAmount || (inv.summaryPln?.gross || inv.summary?.gross || 0),
            history: newHistory 
          };
          return updatedInv;
        }
        return inv;
      });

      if (updatedInv) {
        const prevList = prev;
        const payKey = getCanonicalPaymentKey({ ...updatedInv, direction: 'sales' });
        const headers = currentUser ? { 'Content-Type': 'application/json', 'X-User-Username': currentUser } : { 'Content-Type': 'application/json' };
        fetch(`${API_BASE_URL}/api/payment-status`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            paymentKey: payKey,
            direction: 'sales',
            buyerNip: updatedInv.buyer?.nip || updatedInv.buyerNip || '',
            ksefNumber: updatedInv.ksefNumber || updatedInv.ksef_ref || '',
            invoiceNumber: updatedInv.invoiceNumber,
            isPaid: true,
            paymentDate: updatedInv.paymentDate || null,
            paymentTimestamp: updatedInv.paymentTimestamp || null,
            paymentSource: 'manual',
            paidAmount: updatedInv.paidAmount || null,
            history: updatedInv.history
          })
        })
          .then(async (res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            toast.success(
              settings?.language === 'pl'
                ? `Oznaczono jako opłacone: ${updatedInv.paymentTimestamp}`
                : `Marked as paid: ${updatedInv.paymentTimestamp}`
            );
          })
          .catch(err => {
            console.error('Failed to sync payment status to backend:', err);
            setInvoices(prevList);
            if (currentUser) localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(prevList));
            toast.error(settings?.language === 'pl' ? 'Błąd zapisu statusu płatności' : 'Failed to save payment status');
          });
      }

      localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
      return updated;
    });
  };

  const handleToggleExpensePayment = (expenseOrIdentifier, paymentDetails = null) => {
    setExpenses(prev => {
      const targetKey = getExpenseKey(expenseOrIdentifier);
      const now = new Date();
      const d = String(now.getDate()).padStart(2, '0');
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const y = now.getFullYear();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');

      let updatedExp = null;
      let targetFound = false;

      const updated = prev.map((exp, idx) => {
        const expKey = getExpenseKey(exp);
        const isTarget = !targetFound && (
          (typeof expenseOrIdentifier === 'number' && idx === expenseOrIdentifier) ||
          (expKey && targetKey && expKey === targetKey) ||
          (exp === expenseOrIdentifier)
        );

        if (isTarget) {
          targetFound = true;
          if (exp.paymentSource === 'ksef' && exp.isPaid) {
            return exp;
          }
          const gross = Number(exp.grossAmount || exp.originalGross || exp.summary?.gross || 0);

          if (paymentDetails) {
            const isFullyPaid = paymentDetails.isPaid !== undefined 
              ? paymentDetails.isPaid 
              : (paymentDetails.paidAmount !== undefined ? Number(paymentDetails.paidAmount) >= gross : true);
            
            const newPaymentDate = isFullyPaid || (Number(paymentDetails.paidAmount) > 0)
              ? (paymentDetails.paymentDate ? normalizeDateToYmd(paymentDetails.paymentDate) : `${y}-${m}-${d}`)
              : null;

            const newPaidAmount = paymentDetails.paidAmount !== undefined 
              ? Number(paymentDetails.paidAmount) 
              : (isFullyPaid ? gross : 0);

            const newTimestamp = isFullyPaid || newPaidAmount > 0
              ? (paymentDetails.paymentTimestamp || `${newPaymentDate} ${hh}:${mm}:${ss}`)
              : null;

            updatedExp = {
              ...exp,
              isPaid: isFullyPaid,
              paymentDate: newPaymentDate,
              paymentTimestamp: newTimestamp,
              paymentSource: 'manual',
              paidAmount: newPaidAmount
            };
            return updatedExp;
          }

          if (exp.isPaid) {
            return exp;
          }
          const defaultYmd = `${y}-${m}-${d}`;
          const formattedTimestamp = `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
          updatedExp = {
            ...exp,
            isPaid: true,
            paymentDate: defaultYmd,
            paymentTimestamp: formattedTimestamp,
            paymentSource: 'manual',
            paidAmount: gross
          };
          return updatedExp;
        }
        return exp;
      });

      if (updatedExp) {
        const prevList = prev;
        const statusKey = getCanonicalPaymentKey({ ...updatedExp, direction: 'purchase' });
        const headers = currentUser ? { 'Content-Type': 'application/json', 'X-User-Username': currentUser } : { 'Content-Type': 'application/json' };
        fetch(`${API_BASE_URL}/api/payment-status`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            paymentKey: statusKey,
            direction: 'purchase',
            sellerNip: updatedExp.seller_nip || updatedExp.sellerNip || updatedExp.seller?.nip || '',
            ksef_ref: updatedExp.ksef_ref || updatedExp.ksefNumber || '',
            invoiceNumber: updatedExp.invoiceNumber || updatedExp.invoice_num || statusKey,
            isPaid: updatedExp.isPaid,
            paymentDate: updatedExp.paymentDate || null,
            paymentTimestamp: updatedExp.paymentTimestamp || null,
            paymentSource: 'manual',
            paidAmount: updatedExp.paidAmount || null
          })
        })
          .then(async (res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            toast.success(
              settings?.language === 'pl'
                ? (updatedExp.isPaid ? `Zarejestrowano płatność (${updatedExp.paymentDate || updatedExp.paymentTimestamp})` : `Oznaczono jako nieopłacone`)
                : (updatedExp.isPaid ? `Payment registered (${updatedExp.paymentDate || updatedExp.paymentTimestamp})` : `Marked as unpaid`)
            );
          })
          .catch(err => {
            console.error('Failed to sync expense payment status to backend:', err);
            setExpenses(prevList);
            if (currentUser) localStorage.setItem(`expenses_${currentUser}`, JSON.stringify(prevList));
            toast.error(settings?.language === 'pl' ? 'Błąd zapisu statusu płatności kosztu' : 'Failed to save expense payment status');
          });
      }

      if (currentUser) localStorage.setItem(`expenses_${currentUser}`, JSON.stringify(updated));
      return updated;
    });
  };

  const handleSendToKsef = (invoiceNumber, invOverride = null) => {
    const inv = invOverride || invoices.find(i => i.invoiceNumber === invoiceNumber);
    if (!inv) return;

    let xml = '';
    try {
      xml = generateKsefXml(inv, settings);
    } catch (xmlErr) {
      console.error('Failed to generate KSeF XML before send:', xmlErr);
      toast.error(xmlErr.message || 'Failed to generate KSeF FA(3) XML');
      setInvoices(prev => {
        const updated = prev.map(item => item.invoiceNumber === invoiceNumber ? {
          ...item,
          ksefStatus: 'failed',
          isSendKsef: false,
          ksefError: xmlErr.message
        } : item);
        if (currentUser) localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
        return updated;
      });
      return;
    }

    const todayYmd = new Date().toLocaleDateString('sv-SE');
    const issueYmd = normalizeDateToYmd(inv.issueDate || '');
    if (issueYmd && issueYmd < todayYmd) {
      toast.info(settings?.language === 'pl'
        ? 'Data wystawienia jest wcześniejsza niż dzisiejsza: KSeF może oznaczyć fakturę jako wystawioną w trybie offline. Taką fakturę przesyła się najpóźniej następnego dnia roboczego po dacie wystawienia.'
        : 'The issue date is earlier than today: KSeF may mark the invoice as issued offline. Such an invoice must be sent by the next working day after its issue date.');
    }

    fetch(`${API_BASE_URL}/api/send-to-ksef`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(currentUser ? { 'X-User-Username': currentUser } : {})
      },
      body: JSON.stringify({ invoiceNumber, xml })
    })
    .then(async res => {
      const data = await res.json().catch(() => ({}));
      if (res.status === 202 && data?.pending) return data;
      if (!res.ok || !data?.success || !data?.ksefNumber) {
        throw new Error(data?.error || `KSeF transmission failed (HTTP ${res.status})`);
      }
      return data;
    })
    .then(data => {
      if (data.pending) {
        // Submitted to MF but no KSeF number yet: confirmed automatically by the next KSeF sync. Do not re-send.
        toast(settings?.language === 'pl'
          ? 'Faktura przesłana do KSeF — oczekuje na nadanie numeru (potwierdzenie przy następnej synchronizacji).'
          : 'Invoice submitted to KSeF — waiting for the KSeF number (confirmed on next sync).');
        setInvoices(prev => {
          const updated = prev.map(item => item.invoiceNumber === invoiceNumber
            ? { ...item, ksefStatus: 'pending_confirmation', isSendKsef: true, ksefError: null }
            : item);
          if (currentUser) localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
          return updated;
        });
        return;
      }
      const ksefNo = data.ksefNumber;
      toast.success(settings?.language === 'pl' ? `Wysłano do KSeF: ${ksefNo}` : `Transmitted to KSeF: ${ksefNo}`);
      setInvoices(prev => {
        const updated = prev.map(item => {
          if (item.invoiceNumber === invoiceNumber) {
            const history = item.history || [];
            const newHistory = [
              ...history,
              { action: `Transmitted to KSeF. ID: ${ksefNo}`, date: new Date().toLocaleString() }
            ];
            return { 
              ...item, 
              ksefStatus: 'sent', 
              isSendKsef: true, 
              ksefNumber: ksefNo,
              ksefError: null,
              invoiceHash: data.invoiceHash || item.invoiceHash,
              ksefQrUrl: data.ksefQrUrl || item.ksefQrUrl,
              ksefSessionRef: data.ksefSessionRef || item.ksefSessionRef,
              history: newHistory 
            };
          }
          return item;
        });
        if (currentUser) localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
        return updated;
      });
    })
    .catch(err => {
      console.error('Failed to transmit to KSeF backend:', err);
      toast.error(err.message || (settings?.language === 'pl' ? 'Błąd wysyłki do KSeF' : 'KSeF transmission failed'));
      setInvoices(prev => {
        const updated = prev.map(item => {
          if (item.invoiceNumber === invoiceNumber) {
            const history = item.history || [];
            const newHistory = [
              ...history,
              { action: `KSeF transmission failed: ${err.message}`, date: new Date().toLocaleString() }
            ];
            return { 
              ...item, 
              ksefStatus: 'failed', 
              isSendKsef: false, 
              ksefError: err.message,
              history: newHistory 
            };
          }
          return item;
        });
        if (currentUser) localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
        return updated;
      });
    });
  };

  const handleDeleteInvoice = async (invoiceNumber) => {
    const prevSnapshot = invoices;
    setInvoices(prev => {
      const updated = prev.filter(inv => inv.invoiceNumber !== invoiceNumber);
      if (currentUser) localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
      return updated;
    });
    try {
      const headers = currentUser ? { 'X-User-Username': currentUser } : {};
      const res = await fetch(`${API_BASE_URL}/api/invoices/${encodeURIComponent(invoiceNumber)}`, {
        method: 'DELETE',
        headers
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || `HTTP ${res.status}`);
      }
    } catch (err) {
      setInvoices(prevSnapshot);
      if (currentUser) localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(prevSnapshot));
      toast.error(err.message || (settings?.language === 'pl' ? 'Nie udało się usunąć faktury.' : 'Failed to delete invoice.'));
    }
  };

  const handleUpdateInvoice = (updatedInvoice) => {
    setInvoices(prev => {
      const prevList = prev;
      const updated = prev.map(inv => inv.invoiceNumber === updatedInvoice.invoiceNumber ? updatedInvoice : inv);
      const payKey = getCanonicalPaymentKey({ ...updatedInvoice, direction: 'sales' });
      const headers = currentUser ? { 'Content-Type': 'application/json', 'X-User-Username': currentUser } : { 'Content-Type': 'application/json' };
      fetch(`${API_BASE_URL}/api/payment-status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          paymentKey: payKey,
          direction: 'sales',
          buyerNip: updatedInvoice.buyer?.nip || updatedInvoice.buyerNip || '',
          ksefNumber: updatedInvoice.ksefNumber || updatedInvoice.ksef_ref || '',
          invoiceNumber: updatedInvoice.invoiceNumber,
          isPaid: updatedInvoice.isPaid,
          paymentDate: updatedInvoice.paymentDate || null,
          paymentTimestamp: updatedInvoice.paymentTimestamp || null,
          paidAmount: updatedInvoice.paidAmount || null,
          emailSentDate: updatedInvoice.emailSentDate || null,
          reminderSentDate: updatedInvoice.reminderSentDate || null,
          callSentDate: updatedInvoice.callSentDate || null,
          thankYouSentDate: updatedInvoice.thankYouSentDate || null,
          history: updatedInvoice.history
        })
      })
        .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); })
        .catch(err => {
          console.error('Failed to sync payment status to backend:', err);
          setInvoices(prevList);
          if (currentUser) localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(prevList));
          toast.error(settings?.language === 'pl' ? 'Błąd zapisu statusu faktury' : 'Failed to save invoice status');
        });

      if (currentUser) localStorage.setItem(`invoices_${currentUser}`, JSON.stringify(updated));
      return updated;
    });
  };

  const handleAddExpense = (newExpense) => {
    if (newExpense.filename) {
      fetch(`${API_BASE_URL}/api/save-expense`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: newExpense.filename, category: newExpense.category })
      })
      .then(res => res.json())
      .then(data => {
        console.log('Expense PDF organized on backend:', data);
        fetchDocuments();
      })
      .catch(err => console.error('Failed to organize expense PDF:', err));
    } else {
      persistManualExpense(newExpense, true);
    }

    const updated = [newExpense, ...expenses];
    setExpenses(updated);
    if (currentUser) localStorage.setItem(`expenses_${currentUser}`, JSON.stringify(updated));
  };

  // Manual costs have no source file: save them in the server vault so JPK, PIT and the accountant see them after reload.
  const persistManualExpense = (expense, refreshAfter = false) => {
    fetch(`${API_BASE_URL}/api/expenses/manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expense })
    })
      .then(async res => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
        if (refreshAfter) fetchDocuments();
      })
      .catch(err => {
        if (currentUser === 'demo') return;
        toast.error(settings?.language === 'pl' ? `Nie zapisano kosztu na serwerze: ${err.message}` : `Expense not saved on the server: ${err.message}`);
      });
  };

  const handleUpdateExpenseCategory = (idx, newCategory) => {
    const exp = expenses[idx];
    if (!exp) return;
    
    if (exp.filename) {
      fetch(`${API_BASE_URL}/api/save-expense`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: exp.filename, category: newCategory })
      })
      .then(res => res.json())
      .then(data => {
        console.log('Expense PDF organized on backend:', data);
        fetchDocuments();
      })
      .catch(err => console.error('Failed to organize expense PDF:', err));
    } else if (exp.manualId) {
      persistManualExpense({ ...exp, category: newCategory });
    }

    setExpenses(prev => {
      const updated = prev.map((item, i) => i === idx ? { ...item, category: newCategory } : item);
      if (currentUser) localStorage.setItem(`expenses_${currentUser}`, JSON.stringify(updated));
      return updated;
    });
  };

  const handleUpdateExpense = (idx, updatedExpense) => {
    const exp = expenses[idx];
    if (!exp) return;
    
    if (exp.filename && exp.category !== updatedExpense.category) {
      fetch(`${API_BASE_URL}/api/save-expense`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: exp.filename, category: updatedExpense.category })
      })
      .then(res => res.json())
      .then(data => {
        console.log('Expense PDF organized on backend:', data);
        fetchDocuments();
      })
      .catch(err => console.error('Failed to organize expense PDF:', err));
    }

    if (exp.manualId) persistManualExpense({ ...updatedExpense, manualId: exp.manualId });

    setExpenses(prev => {
      const prevList = prev;
      const updated = prev.map((item, i) => i === idx ? updatedExpense : item);
      const payKey = getCanonicalPaymentKey({ ...updatedExpense, direction: 'purchase' });
      const headers = currentUser ? { 'Content-Type': 'application/json', 'X-User-Username': currentUser } : { 'Content-Type': 'application/json' };
      fetch(`${API_BASE_URL}/api/payment-status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          paymentKey: payKey,
          direction: 'purchase',
          sellerNip: updatedExpense.seller_nip || updatedExpense.sellerNip || updatedExpense.seller?.nip || '',
          ksef_ref: updatedExpense.ksef_ref || updatedExpense.ksefNumber || '',
          invoiceNumber: updatedExpense.invoiceNumber || updatedExpense.invoice_num || payKey,
          isPaid: updatedExpense.isPaid,
          paymentDate: updatedExpense.paymentDate || null,
          paidAmount: updatedExpense.paidAmount || null,
          history: updatedExpense.history || []
        })
      })
        .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); })
        .catch(err => {
          console.error('Failed to sync payment status to backend:', err);
          setExpenses(prevList);
          if (currentUser) localStorage.setItem(`expenses_${currentUser}`, JSON.stringify(prevList));
          toast.error(settings?.language === 'pl' ? 'Błąd zapisu kosztu' : 'Failed to save expense update');
        });

      if (currentUser) localStorage.setItem(`expenses_${currentUser}`, JSON.stringify(updated));
      return updated;
    });
  };

  const handleDeleteExpense = (idx) => {
    const target = expenses[idx];
    if (target?.manualId) {
      fetch(`${API_BASE_URL}/api/expenses/manual/${encodeURIComponent(target.manualId)}`, { method: 'DELETE' })
        .catch(err => console.error('Failed to delete manual expense:', err));
    } else if (formatKsefReferenceNumber(target)) {
      // Fetched from KSeF: delete on the server too, which also stops the sync from bringing it back
      fetch(`${API_BASE_URL}/api/expenses/ksef/${encodeURIComponent(formatKsefReferenceNumber(target))}`, { method: 'DELETE' })
        .catch(err => console.error('Failed to delete KSeF expense:', err));
    }
    setExpenses(prev => {
      const updated = prev.filter((_, i) => i !== idx);
      if (currentUser) localStorage.setItem(`expenses_${currentUser}`, JSON.stringify(updated));
      return updated;
    });
  };

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.body.classList.toggle('hide-hover-hints', settings?.showHoverHints === false);
    }
  }, [settings?.showHoverHints]);

  // Global top-level actions (Bell, Theme, Settings/User)
  const renderTopBarActions = () => (
    <div className="global-top-actions no-print">
      {!isOnline && (
        <div 
          className="badge-unified badge-unified-danger"
          title={
            settings?.language === 'pl'
              ? 'Brak połączenia z internetem. Usługi sieciowe (KSeF, kursy walut NBP, GUS REGON) są wstrzymane. Wszystkie lokalne obliczenia, faktury i JPK działają w pełni offline.'
              : 'No internet connection. Online services (KSeF, NBP rates, GUS lookup) are paused. All local calculations, invoices, and JPK generation work fully offline.'
          }
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.35rem 0.65rem',
            fontSize: '0.78rem',
            fontWeight: 600,
            cursor: 'help'
          }}
        >
          <WifiOff size={14} />
          <span>{settings?.language === 'pl' ? 'Offline' : 'Offline'}</span>
        </div>
      )}

      <button
        type="button"
        className="pro-icon-btn"
        onClick={() => setShowFeedbackModal(true)}
        data-tooltip={
          settings?.language === 'pl'
            ? 'Zgłoś błąd lub sugestię (Wersja Beta)'
            : 'Report a bug or suggestion (Beta)'
        }
        data-tooltip-pos="bottom"
        aria-label={settings?.language === 'pl' ? 'Zgłoś błąd' : 'Report a bug'}
      >
        <Bug size={16} />
      </button>

      {/* ponytail: no accountant help video yet (portal layout changed); add role="accountant" back once recorded */}
      {userRole !== 'accountant' && <HelpVideoButton role="jdg" lang={settings?.language || 'en'} currentTab={currentTab} />}

      <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
        <NotificationBell 
          currentUser={currentUser}
          invoices={invoices} 
          expenses={userRole === 'accountant' ? [] : expenses} 
          settings={settings} 
          ksefSyncStatus={userRole === 'accountant' ? {} : ksefSyncStatus}
          onNavigate={userRole === 'accountant' ? (tab) => setAccountantTab(tab === 'invoice' ? 'billing' : (tab === 'clients' ? 'clients' : 'dashboard')) : handleAppNavigate}
          lang={settings?.language || 'en'}
          audience={userRole === 'accountant' ? 'accountant' : 'jdg'}
        />

        <SessionTimer
          remainingSec={sessionRemainingSec}
          lang={settings?.language || 'en'}
          style={{ position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)', marginTop: '4px', pointerEvents: 'none' }}
        />
      </div>
    </div>
  );

  // Render correct sub-view
  const renderView = () => {
    const topBarActions = renderTopBarActions();

    switch (currentTab) {
      case 'dashboard':
        return (
          <Dashboard 
            invoices={invoices} 
            expenses={expenses} 
            settings={settings} 
            isOnline={isOnline}
            onSync={handleSync} 
            onSaveSettings={handleSaveSettings} 
            ksefSyncStatus={ksefSyncStatus} 
            onKsefSync={() => triggerKsefSync(currentUser, settings, true)} 
            onOpenKsefConnect={(initialView) => {
              setKsefModalInitialView(typeof initialView === 'string' ? initialView : 'choices');
              setShowKsefModal(true);
            }}
            onTogglePayment={handleTogglePayment}
            onToggleExpensePayment={handleToggleExpensePayment}
            onUpdateExpense={handleUpdateExpense}
            onUpdateInvoice={handleUpdateInvoice}
            onIssueForBuyer={handleIssueForBuyer}
            themeToggle={topBarActions}
            onNavigate={handleAppNavigate}
            navigationTarget={dashboardNavTarget}
            clientAccountant={clientAccountant}
            clientClosing={clientClosing}
            onRefreshAccountantState={refreshClientAccountantState}
          />
        );
      case 'invoice':
        if (invoiceSubView === 'creator') {
          return (
            <InvoiceCreator 
              settings={settings} 
              isOnline={isOnline}
              onAddInvoice={handleSaveOrUpdateInvoice} 
              selectedPartner={selectedPartnerForInvoice}
              invoices={invoices}
              customPartners={customPartners}
              onAddCustomPartner={handleAddCustomPartner}
              invoiceToEdit={invoiceToEdit}
              onCancel={() => {
                setInvoiceSubView('list');
                setInvoiceToEdit(null);
                setSelectedPartnerForInvoice(null);
              }}
              onAutoSaveDraft={handleAutoSaveDraft}
              onDiscardDraft={handleDiscardDraft}
              themeToggle={topBarActions}
            />
          );
        } else {
          return (
            <InvoiceList 
              invoices={invoices}
              isOnline={isOnline}
              navigationTarget={invoiceNavTarget}
              onAddInvoice={handleSaveOrUpdateInvoice}
              onEditInvoice={handleStartEditInvoice}
              onIssueForBuyer={handleIssueForBuyer}
              onIssueCorrectiveInvoice={handleIssueCorrectiveInvoice}
              onNewInvoice={() => {
                setInvoiceToEdit(null);
                setSelectedPartnerForInvoice(null);
                setInvoiceSubView('creator');
              }}
              onTogglePayment={handleTogglePayment}
              onSendToKsef={handleSendToKsef}
              onDeleteInvoice={handleDeleteInvoice}
              onUpdateInvoice={handleUpdateInvoice}
              settings={settings}
              onSaveSettings={handleSaveSettings}
              themeToggle={topBarActions}
            />
          );
        }
      case 'expense':
        return (
          <ExpenseTracker 
            expenses={expenses} 
            isOnline={isOnline}
            navigationTarget={expenseNavTarget}
            onAddExpense={handleAddExpense} 
            onDeleteExpense={handleDeleteExpense} 
            onUpdateExpenseCategory={handleUpdateExpenseCategory}
            onUpdateExpense={handleUpdateExpense}
            onToggleExpensePayment={handleToggleExpensePayment}
            onSync={handleSync}
            currentUser={currentUser}
            settings={settings}
            onSaveSettings={handleSaveSettings}
            themeToggle={topBarActions}
            clientAccountant={clientAccountant}
            clientClosing={clientClosing}
          />
        );
      case 'tax_filings':
        return <TaxFilingsTab invoices={invoices} expenses={expenses} settings={settings} onSaveSettings={handleSaveSettings} onTogglePayment={handleTogglePayment} onToggleExpensePayment={handleToggleExpensePayment} themeToggle={topBarActions} initialSubTab={taxFilingsSubTab} />;
      case 'optimizer':
        return (
          <TaxOptimizer
            settings={settings}
            invoices={invoices}
            expenses={expenses}
            onSaveSettings={handleSaveSettings}
            onOpenSettings={() => {
              handleTabSwitch('settings', () => {
                setSettingsNavTarget({ tab: 'company', section: 'taxZus', selector: '#settings-ikze-ike-section', nonce: Date.now() });
              });
            }}
            initialSubTab={optimizerSubTab}
            themeToggle={topBarActions}
          />
        );
      case 'joint-pit':
        if (settings?.taxScheme !== 'scale') return null;
        return <JointPitCalculator settings={settings} invoices={invoices} expenses={expenses} themeToggle={topBarActions} />;
      case 'partners':
        return (
          <PartnersTab 
            invoices={invoices} 
            expenses={expenses} 
            customPartners={customPartners}
            settings={settings}
            onUpdateCustomPartners={handleUpdateCustomPartners}
            onSelectPartnerForInvoice={(partner) => {
              setInvoiceToEdit(null);
              setSelectedPartnerForInvoice(partner);
              setInvoiceSubView('creator');
              handleTabSwitch('invoice');
            }} 
            themeToggle={topBarActions}
          />
        );
      case 'notifications':
        return (
          <NotificationsPage 
            invoices={invoices} 
            expenses={expenses} 
            settings={settings}
            onNavigate={handleAppNavigate}
            onTogglePayment={handleTogglePayment}
            themeToggle={topBarActions}
            lang={settings?.language || 'en'}
          />
        );
      case 'settings':
        return (
          <Settings 
            settings={settings} 
            invoices={invoices}
            expenses={expenses}
            isOnline={isOnline}
            onSaveSettings={handleSaveSettings} 
            themeToggle={topBarActions}
            onDirtyChange={setIsSettingsDirty}
            onOpenKsefConnect={(initialView) => {
              setKsefModalInitialView(typeof initialView === 'string' ? initialView : 'choices');
              setShowKsefModal(true);
            }}
            navigationTarget={settingsNavTarget}
            clientAccountant={clientAccountant}
            onRefreshAccountantState={refreshClientAccountantState}
            onRegisterSave={(saveFn) => {
              saveSettingsRef.current = saveFn;
            }}
          />
        );
      default:
        return <Dashboard invoices={invoices} expenses={expenses} settings={settings} isOnline={isOnline} onSync={handleSync} onSaveSettings={handleSaveSettings} ksefSyncStatus={ksefSyncStatus} onKsefSync={() => triggerKsefSync(currentUser, settings, true)} onOpenKsefConnect={(initialView) => { setKsefModalInitialView(typeof initialView === 'string' ? initialView : 'choices'); setShowKsefModal(true); }} navigationTarget={dashboardNavTarget} themeToggle={topBarActions} clientAccountant={clientAccountant} clientClosing={clientClosing} onRefreshAccountantState={refreshClientAccountantState} />;
    }
  };

  if (publicLegalSection) {
    return (
      <Suspense fallback={null}>
        <PublicLegalView
          section={publicLegalSection}
          lang={settings?.language || authLang || 'en'}
          onBack={() => {
            setPublicLegalSection('');
            try { window.history.replaceState({}, '', '/'); } catch {}
          }}
        />
      </Suspense>
    );
  }

  if (urlAuthTokens.verify || urlAuthTokens.reset) {
    return (
      <Suspense fallback={null}>
        <AuthResetViews
          verifyToken={urlAuthTokens.verify}
          resetToken={urlAuthTokens.reset}
          lang={settings?.language || authLang || 'en'}
          onDone={() => {
            setUrlAuthTokens({ verify: '', reset: '' });
            try { window.history.replaceState({}, '', '/'); } catch {}
            if (!currentUser) {
              setShowAuthView(true);
              setLoginMode('login');
            }
          }}
        />
      </Suspense>
    );
  }

  if (!currentUser) {
    if (!showAuthView && !inactivityLocked && !recoveryMode && !twoFactorChallenge.active && !registeredRecoveryKey) {
      return (
        <Suspense fallback={<div style={{ minHeight: '100vh', background: 'hsl(var(--bg-base))' }} />}>
        <LandingPage
          lang={authLang}
          onChangeLang={(next) => {
            setAuthLang(next);
            try { localStorage.setItem('app_ui_lang', next); } catch {}
          }}
          theme={landingTheme}
          onSignIn={() => {
            setAuthRole('jdg');
            setLoginMode('login');
            setRecoveryMode(false);
            setAuthError('');
            setRoleMismatchHint(null);
            setShowAuthView(true);
            if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
          }}
          onRegister={() => {
            setAuthRole('jdg');
            setLoginMode('register');
            setAuthUsername('');
            setAuthPassword('');
            setAuthEmail('');
            setRecoveryMode(false);
            setAuthError('');
            setRoleMismatchHint(null);
            setShowAuthView(true);
            if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
          }}
          onStartDemo={demoEnabled ? startDemo : null}
          onOpenAccountantPortal={() => {
            setAuthRole('accountant');
            setLoginMode('login');
            setRecoveryMode(false);
            setAuthError('');
            setRoleMismatchHint(null);
            setShowAuthView(true);
            if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
          }}
        />
        </Suspense>
      );
    }

    const isAuthDark = landingTheme === 'dark';

    return (
      <div 
        data-theme={landingTheme}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '100vh',
          backgroundColor: 'hsl(var(--bg-base))',
          padding: '2rem',
          color: 'hsl(var(--text-primary))',
          fontFamily: 'var(--font-body)',
          colorScheme: isAuthDark ? 'dark' : 'light',
          transition: 'background-color 220ms ease, color 220ms ease'
        }}
      >
        <div className="glass-panel" style={{
          width: '100%',
          maxWidth: '430px',
          padding: '2.5rem 2rem',
          boxShadow: isAuthDark
            ? '0 24px 48px -12px rgba(0, 0, 0, 0.55), 0 1px 0 hsla(0 0% 100% / 0.08) inset'
            : '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
          border: '1px solid hsla(var(--border-color) / 0.85)',
          borderRadius: '16px',
          backgroundColor: 'hsl(var(--bg-surface))',
          position: 'relative'
        }}>
          {/* Back to public landing page */}
          {!registeredRecoveryKey && (
            <div style={{ position: 'absolute', top: '1rem', left: '1.1rem' }}>
              <button
                type="button"
                onClick={() => {
                  // Also leaves the "session locked" screen, so the public pages stay reachable.
                  setInactivityLocked(false);
                  try { localStorage.removeItem('inactivity_locked'); } catch {}
                  setShowAuthView(false);
                  setRecoveryMode(false);
                  setAuthError('');
                  if (typeof window !== 'undefined' && (window.location.hash === '#login' || window.location.hash === '#register')) {
                    window.history.replaceState(null, '', window.location.pathname);
                  }
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '0.24rem 0.55rem',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  borderRadius: '6px',
                  border: '1px solid hsla(var(--border-color) / 0.9)',
                  backgroundColor: 'transparent',
                  color: 'hsl(var(--text-secondary))',
                  cursor: 'pointer'
                }}
              >
                <ArrowLeft size={13} />
                <span>{isAuthPl ? 'Strona główna' : 'Home'}</span>
              </button>
            </div>
          )}
          {/* Language switcher on Sign In / Register */}
          <div style={{ position: 'absolute', top: '1rem', right: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <button
              type="button"
              onClick={() => {
                const next = isAuthPl ? 'en' : 'pl';
                setAuthLang(next);
                try { localStorage.setItem('app_ui_lang', next); } catch {}
              }}
              style={{
                padding: '0.22rem 0.5rem',
                fontSize: '0.72rem',
                fontWeight: 700,
                borderRadius: '6px',
                border: '1px solid hsla(var(--accent-primary) / 0.35)',
                backgroundColor: 'hsla(var(--accent-primary) / 0.12)',
                color: 'hsl(var(--accent-primary))',
                cursor: 'pointer'
              }}
              title={isAuthPl ? 'Switch to English' : 'Przełącz na polski'}
            >
              {isAuthPl ? 'EN' : 'PL'}
            </button>
          </div>
          <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
            <AuthLogoAnimation animate={loginMode === 'register' && !recoveryMode && !twoFactorChallenge.active && !registeredRecoveryKey} lang={authLang} />
            <h1 style={{ fontSize: '1.75rem', fontWeight: 700, letterSpacing: '-0.03em', color: 'hsl(var(--text-primary))', margin: '0 0 0.35rem 0', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <span>The Accountant</span>
              <span style={{
                fontSize: '0.65rem',
                fontWeight: 800,
                letterSpacing: '0.06em',
                padding: '0.16rem 0.48rem',
                borderRadius: '999px',
                backgroundColor: 'hsla(var(--accent-primary) / 0.14)',
                color: 'hsl(var(--accent-primary))',
                border: '1px solid hsla(var(--accent-primary) / 0.32)',
                textTransform: 'uppercase'
              }}>
                BETA
              </span>
            </h1>
            <p style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.86rem', letterSpacing: '-0.01em' }}>
              {recoveryMode 
                ? (isAuthPl ? 'Odzyskiwanie konta bez SMTP' : 'Zero-SMTP Account Recovery')
                : twoFactorChallenge.active 
                  ? (isAuthPl ? 'Wymagana weryfikacja dwuetapowa (2FA)' : 'Two-Factor Authentication Required')
                  : registeredRecoveryKey
                    ? (isAuthPl ? 'Zapisz swój klucz odzyskiwania' : 'Save Your Emergency Recovery Key')
                    : loginMode === 'login' 
                      ? (isAuthPl ? 'Zaloguj się do swojego konta' : 'Sign in to your workspace')
                      : (isAuthPl ? 'Utwórz nowe konto' : 'Create your account')}
            </p>
          </div>

          {/* Newly registered user: Emergency Recovery Key prompt */}
          {registeredRecoveryKey && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{
                padding: '1rem',
                backgroundColor: 'rgba(16, 185, 129, 0.08)',
                border: '1px solid rgba(16, 185, 129, 0.25)',
                borderRadius: '12px',
                color: '#065f46',
                fontSize: '0.86rem',
                lineHeight: 1.5
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, marginBottom: '0.35rem', color: '#047857' }}>
                  <ShieldCheck size={18} />
                  <span>{registeredRecoveryKey.afterReset
                    ? (isAuthPl ? `Hasło zmienione: ${registeredRecoveryKey.username}` : `Password reset: ${registeredRecoveryKey.username}`)
                    : (isAuthPl ? `Konto utworzone: ${registeredRecoveryKey.username}` : `Account Registered: ${registeredRecoveryKey.username}`)}</span>
                </div>
                <div>
                  {registeredRecoveryKey.afterReset ? (
                    isAuthPl
                      ? <>Użyty klucz przestał działać. Zapisz <strong>nowy Klucz Odzyskiwania</strong> — będzie potrzebny przy kolejnym resecie hasła.</>
                      : <>The key you used no longer works. Save your <strong>new Recovery Key</strong> — you will need it for the next password reset.</>
                  ) : isAuthPl ? (
                    <>
                      Zapisz ten <strong>Klucz Odzyskiwania Awaryjnego</strong> teraz. Ponieważ system działa <strong>bez zewnętrznego serwera SMTP</strong>, klucz ten pozwala odzyskać konto lub zresetować hasło w razie utraty hasła lub aplikacji Authenticator.
                    </>
                  ) : (
                    <>
                      Save this <strong>Emergency Recovery Key</strong> now. Because this system operates with <strong>zero external SMTP dependency</strong>, this key allows you to recover your account or reset your password if you ever lose your credentials or Authenticator.
                    </>
                  )}
                </div>
              </div>

              <div style={{
                padding: '0.85rem 1rem',
                backgroundColor: '#f1f5f9',
                border: '1px dashed #94a3b8',
                borderRadius: '8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontFamily: 'monospace',
                fontSize: '0.95rem',
                fontWeight: 700,
                color: '#0f172a',
                letterSpacing: '0.05em'
              }}>
                <span>{registeredRecoveryKey.recoveryKey}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(registeredRecoveryKey.recoveryKey);
                    setCopiedKey(true);
                    toast.success(isAuthPl ? 'Klucz odzyskiwania skopiowany do schowka!' : 'Recovery key copied to clipboard!');
                    setTimeout(() => setCopiedKey(false), 2500);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    background: 'none',
                    border: 'none',
                    color: 'hsl(var(--accent-primary))',
                    cursor: 'pointer',
                    fontWeight: 600,
                    fontSize: '0.8rem'
                  }}
                >
                  {copiedKey ? <Check size={16} /> : <Copy size={16} />}
                  <span>{copiedKey ? (isAuthPl ? 'Skopiowano' : 'Copied') : (isAuthPl ? 'Kopiuj' : 'Copy')}</span>
                </button>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', padding: '0.75rem', fontWeight: 600 }}
                onClick={() => {
                  if (registeredRecoveryKey.afterReset) {
                    setRegisteredRecoveryKey(null);
                    setLoginMode('login');
                    toast.success(isAuthPl ? 'Zaloguj się nowym hasłem.' : 'Sign in with your new password.');
                    return;
                  }
                  const regUser = registeredRecoveryKey.username;
                  setRegisteredRecoveryKey(null);
                  setCurrentUser(regUser);
                  activeSessionUser = regUser;
                  localStorage.setItem('username', regUser);
                  localStorage.setItem('last_accountant_user', regUser);
        localStorage.setItem('last_user_activity', Date.now().toString());
                  localStorage.removeItem('inactivity_locked');
                  setInactivityLocked(false);
                  setShowOnboarding(true);
                  toast.success(isAuthPl ? 'Konto utworzone! Skonfigurujmy dane Twojej firmy.' : `Account registered! Let's set up your business details.`);
                }}
              >
                {registeredRecoveryKey.afterReset
                  ? (isAuthPl ? 'Zapisałem(-am) nowy klucz → Zaloguj się' : 'I Have Saved My New Key → Sign In')
                  : (isAuthPl ? 'Zapisałem(-am) klucz odzyskiwania → Przejdź do konfiguracji' : 'I Have Saved My Recovery Key → Continue to Setup')}
              </button>
            </div>
          )}

          {/* 2FA Challenge View */}
          {!registeredRecoveryKey && twoFactorChallenge.active && (
            <div>
              <div style={{
                padding: '0.9rem',
                backgroundColor: 'hsla(var(--accent-primary) / 0.08)',
                border: '1px solid hsla(var(--accent-primary) / 0.25)',
                borderRadius: '10px',
                fontSize: '0.85rem',
                color: 'hsl(var(--text-primary))',
                marginBottom: '1.25rem',
                display: 'flex',
                gap: '0.65rem',
                alignItems: 'flex-start'
              }}>
                {twoFactorChallenge.useRecoveryKey ? <Key size={20} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0 }} /> : <Smartphone size={20} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0 }} />}
                <div>
                  <div style={{ fontWeight: 600, marginBottom: '0.2rem' }}>
                    {twoFactorChallenge.useRecoveryKey 
                      ? (isAuthPl ? 'Klucz odzyskiwania awaryjnego' : 'Emergency Recovery Key')
                      : (twoFactorChallenge.passwordless
                          ? (isAuthPl ? 'Logowanie bez hasła' : 'Passwordless Sign-In')
                          : (isAuthPl ? 'Weryfikacja Authenticator' : 'Authenticator Verification'))}
                  </div>
                  <div style={{ color: '#64748b', fontSize: '0.8rem' }}>
                    {twoFactorChallenge.useRecoveryKey 
                      ? (isAuthPl ? 'Wpisz klucz odzyskiwania ACC-, aby ominąć 2FA.' : 'Enter your ACC- emergency recovery key to bypass 2FA.')
                      : (twoFactorChallenge.passwordless
                          ? (isAuthPl ? 'Wpisz 6-cyfrowy kod z aplikacji Authenticator, aby zalogować się bez hasła.' : 'Enter the 6-digit code from your Authenticator app to sign in without typing a password.')
                          : (isAuthPl ? 'Wpisz 6-cyfrowy kod z Google Authenticator, Apple Passwords lub 1Password.' : 'Enter the 6-digit code from Google Authenticator, Apple Passwords, or 1Password.'))}
                  </div>
                </div>
              </div>

              {authError && (
                <div style={{
                  padding: '0.75rem 1rem',
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  borderRadius: 'var(--radius-sm)',
                  color: '#dc2626',
                  fontSize: '0.85rem',
                  marginBottom: '1.25rem',
                  fontWeight: 500
                }}>
                  {authError}
                </div>
              )}

              <form ref={loginFormRef} onSubmit={handleAuth} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                {!twoFactorChallenge.useRecoveryKey ? (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ color: '#334155' }}>{isAuthPl ? '6-cyfrowy kod Authenticator' : '6-Digit Authenticator Code'}</label>
                    <input
                      type="text"
                      name="one-time-code"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      className="form-input"
                      placeholder="123456"
                      autoFocus
                      style={{ textAlign: 'center', fontSize: '1.35rem', letterSpacing: '0.3em', fontWeight: 700 }}
                      value={twoFactorChallenge.code}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setTwoFactorChallenge(prev => ({ ...prev, code: digits }));
                        if (digits.length === 6 && !authLoading) {
                          setTimeout(() => loginFormRef.current?.requestSubmit?.(), 60);
                        }
                      }}
                      disabled={authLoading}
                      required
                    />
                  </div>
                ) : (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ color: '#334155' }}>{isAuthPl ? 'Klucz odzyskiwania awaryjnego' : 'Emergency Recovery Key'}</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="ACC-XXXX-XXXX-XXXX-XXXX"
                      autoFocus
                      style={{ fontFamily: 'monospace', letterSpacing: '0.05em' }}
                      value={twoFactorChallenge.recoveryKey}
                      onChange={(e) => setTwoFactorChallenge(prev => ({ ...prev, recoveryKey: e.target.value.toUpperCase() }))}
                      disabled={authLoading}
                      required
                    />
                  </div>
                )}

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: '100%', padding: '0.75rem', fontWeight: 600 }}
                  disabled={authLoading}
                >
                  {authLoading
                    ? (isAuthPl ? 'Weryfikowanie...' : 'Verifying...')
                    : (isAuthPl ? 'Zweryfikuj i wejdź' : 'Verify & Enter Workspace')}
                </button>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setTwoFactorChallenge(prev => ({
                        ...prev,
                        useRecoveryKey: !prev.useRecoveryKey,
                        code: '',
                        recoveryKey: ''
                      }));
                      setAuthError('');
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'hsl(var(--accent-primary))',
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                      fontWeight: 600,
                      textDecoration: 'underline'
                    }}
                  >
                    {twoFactorChallenge.useRecoveryKey
                      ? (isAuthPl ? 'Użyj kodu Authenticator' : 'Use Authenticator Code Instead')
                      : (isAuthPl ? 'Brak Authenticator? Użyj klucza odzyskiwania' : 'Lost Authenticator? Use Recovery Key')}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTwoFactorChallenge({ active: false, username: '', code: '', recoveryKey: '', useRecoveryKey: false });
                      setAuthError('');
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#64748b',
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    {isAuthPl ? 'Anuluj' : 'Cancel'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Zero-SMTP Password Recovery View */}
          {!registeredRecoveryKey && !twoFactorChallenge.active && recoveryMode && (
            <div>
              <div style={{
                padding: '0.9rem',
                backgroundColor: 'rgba(99, 102, 241, 0.08)',
                border: '1px solid rgba(99, 102, 241, 0.25)',
                borderRadius: '10px',
                fontSize: '0.83rem',
                color: '#334155',
                marginBottom: '1.25rem',
                lineHeight: 1.45
              }}>
                {isAuthPl ? (
                  <>
                    <strong>Bezpieczne odzyskiwanie bez SMTP:</strong> Zresetuj hasło za pomocą 6-cyfrowego kodu Authenticator lub Klucza Odzyskiwania Awaryjnego. Nie wymaga serwera pocztowego.
                  </>
                ) : (
                  <>
                    <strong>Zero-SMTP Safe Recovery:</strong> Reset your password using either your 6-digit Authenticator code or your Emergency Recovery Key. No email server or internet delivery needed.
                  </>
                )}
              </div>

              {authError && (
                <div style={{
                  padding: '0.75rem 1rem',
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  borderRadius: 'var(--radius-sm)',
                  color: '#dc2626',
                  fontSize: '0.85rem',
                  marginBottom: '1.25rem',
                  fontWeight: 500
                }}>
                   {authError}
                </div>
              )}

              <form onSubmit={handlePasswordRecovery} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ color: '#334155' }}>{isAuthPl ? 'Nazwa użytkownika lub e-mail' : 'Username or Registered Email'}</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder={isAuthPl ? 'Wpisz nazwę użytkownika lub e-mail' : 'Enter username or email'}
                    value={recoveryForm.identifier}
                    onChange={(e) => setRecoveryForm(prev => ({ ...prev, identifier: e.target.value }))}
                    disabled={authLoading}
                    required
                  />
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ color: '#334155' }}>{isAuthPl ? 'Metoda weryfikacji' : 'Recovery Verification Method'}</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => setRecoveryForm(prev => ({ ...prev, method: 'totp' }))}
                      style={{
                        padding: '0.5rem',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: recoveryForm.method === 'totp' ? '2px solid hsl(var(--accent-primary))' : '1px solid #cbd5e1',
                        backgroundColor: recoveryForm.method === 'totp' ? 'hsla(var(--accent-primary) / 0.1)' : '#ffffff',
                        color: recoveryForm.method === 'totp' ? 'hsl(var(--accent-primary))' : '#64748b',
                        cursor: 'pointer'
                      }}
                    >
                      {isAuthPl ? 'Aplikacja Authenticator' : 'Authenticator App'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecoveryForm(prev => ({ ...prev, method: 'key' }))}
                      style={{
                        padding: '0.5rem',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: recoveryForm.method === 'key' ? '2px solid hsl(var(--accent-primary))' : '1px solid #cbd5e1',
                        backgroundColor: recoveryForm.method === 'key' ? 'hsla(var(--accent-primary) / 0.1)' : '#ffffff',
                        color: recoveryForm.method === 'key' ? 'hsl(var(--accent-primary))' : '#64748b',
                        cursor: 'pointer'
                      }}
                    >
                      {isAuthPl ? 'Klucz odzyskiwania' : 'Recovery Key'}
                    </button>
                  </div>
                </div>

                {recoveryForm.method === 'totp' ? (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ color: '#334155' }}>{isAuthPl ? '6-cyfrowy kod Authenticator' : '6-Digit Authenticator Code'}</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      className="form-input"
                      placeholder="123456"
                      style={{ textAlign: 'center', fontSize: '1.2rem', letterSpacing: '0.25em', fontWeight: 700 }}
                      value={recoveryForm.code}
                      onChange={(e) => setRecoveryForm(prev => ({ ...prev, code: e.target.value.replace(/\D/g, '') }))}
                      disabled={authLoading}
                      required
                    />
                  </div>
                ) : (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ color: '#334155' }}>{isAuthPl ? 'Klucz odzyskiwania awaryjnego' : 'Emergency Recovery Key'}</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="ACC-XXXX-XXXX-XXXX-XXXX"
                      style={{ fontFamily: 'monospace', letterSpacing: '0.05em' }}
                      value={recoveryForm.recoveryKey}
                      onChange={(e) => setRecoveryForm(prev => ({ ...prev, recoveryKey: e.target.value.toUpperCase() }))}
                      disabled={authLoading}
                      required
                    />
                  </div>
                )}

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ color: '#334155' }}>{isAuthPl ? 'Nowe hasło' : 'New Password'}</label>
                  <input
                    type="password"
                    className="form-input"
                    placeholder={isAuthPl ? 'Wpisz nowe hasło (min. 12 znaków)' : 'Enter new password (min. 12 chars)'}
                    value={recoveryForm.newPassword}
                    onChange={(e) => setRecoveryForm(prev => ({ ...prev, newPassword: e.target.value }))}
                    disabled={authLoading}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: '100%', padding: '0.75rem', fontWeight: 600, marginTop: '0.5rem' }}
                  disabled={authLoading}
                >
                  {authLoading
                    ? (isAuthPl ? 'Resetowanie hasła...' : 'Resetting Password...')
                    : (isAuthPl ? 'Zresetuj hasło i kontynuuj' : 'Reset Password & Proceed')}
                </button>

                <div style={{ textAlign: 'center', marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setRecoveryMode(false);
                      setAuthError('');
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      background: 'none',
                      border: 'none',
                      color: 'hsl(var(--accent-primary))',
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      fontWeight: 600
                    }}
                  >
                    <ArrowLeft size={14} /> {isAuthPl ? 'Powrót do logowania' : 'Back to Sign In'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Default Sign In / Register View */}
          {!registeredRecoveryKey && !twoFactorChallenge.active && !recoveryMode && (
            <div>
              {inactivityLocked && (
                <div style={{
                  padding: '0.85rem 1rem',
                  backgroundColor: 'hsla(var(--accent-primary) / 0.1)',
                  border: '1px solid hsla(var(--accent-primary) / 0.25)',
                  borderRadius: '10px',
                  color: 'hsl(var(--accent-primary))',
                  fontSize: '0.84rem',
                  marginBottom: '1.25rem',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.65rem',
                  lineHeight: 1.45
                }}>
                  <Lock size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <div style={{ fontWeight: 700, marginBottom: '0.15rem' }}>
                      {isAuthPl ? 'Sesja zablokowana dla bezpieczeństwa' : 'Session Locked for Security'}
                    </div>
                    <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.8rem' }}>
                      {isAuthPl
                        ? 'Sesja wygasła po okresie bezczynności. Wpisz hasło, aby kontynuować pracę.'
                        : `Session expired after ${IDLE_LIMIT_MS / 60000} minutes of inactivity for security. Enter your password to continue where you left off.`}
                    </div>
                  </div>
                </div>
              )}

              {invitePreview?.valid && (
                <div style={{
                  padding: '0.78rem 0.95rem',
                  backgroundColor: 'rgba(16, 185, 129, 0.08)',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  borderRadius: '10px',
                  color: '#065f46',
                  fontSize: '0.82rem',
                  marginBottom: '1rem',
                  lineHeight: 1.45
                }}>
                  <strong>{invitePreview.accountantFirmName}</strong>{' '}
                  {isAuthPl
                    ? 'zaprasza Cię do połączenia konta JDG. Zaloguj się lub utwórz konto JDG poniżej, aby połączyć się automatycznie.'
                    : 'invited you to connect your JDG workspace. Sign in or create your JDG account below to link automatically.'}
                </div>
              )}

              {/* Dual-Portal Role Selector (JDG Business Owner vs Accounting Office / Biuro Rachunkowe) */}
              {!inactivityLocked && (
                <div
                  role="tablist"
                  aria-label={isAuthPl ? 'Wybierz typ portalu' : 'Choose portal type'}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '0.3rem',
                    padding: '0.28rem',
                    borderRadius: '10px',
                    backgroundColor: 'hsl(var(--bg-panel))',
                    border: '1px solid hsla(var(--border-color) / 0.85)',
                    marginBottom: '1.1rem'
                  }}
                >
                  {[
                    { id: 'jdg', en: 'JDG Business', pl: 'Firma JDG' },
                    { id: 'accountant', en: 'Accountant Portal', pl: 'Biuro Rachunkowe' }
                  ].map((opt) => {
                    const active = authRole === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setAuthRole(opt.id);
                          setAuthError('');
                          setRoleMismatchHint(null);
                        }}
                        style={{
                          padding: '0.5rem 0.65rem',
                          borderRadius: '8px',
                          border: 'none',
                          fontSize: '0.8rem',
                          fontWeight: active ? 700 : 500,
                          cursor: 'pointer',
                          backgroundColor: active ? 'hsl(var(--bg-surface))' : 'transparent',
                          color: active ? 'hsl(var(--text-primary))' : 'hsl(var(--text-secondary))',
                          boxShadow: active ? '0 1px 3px rgba(15, 23, 42, 0.16)' : 'none',
                          transition: 'background-color 0.15s ease, color 0.15s ease'
                        }}
                      >
                        {isAuthPl ? opt.pl : opt.en}
                      </button>
                    );
                  })}
                </div>
              )}

              {authError && (
                <div style={{
                  padding: '0.75rem 1rem',
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  borderRadius: 'var(--radius-sm)',
                  color: '#dc2626',
                  fontSize: '0.85rem',
                  marginBottom: '1.25rem',
                  fontWeight: 500
                }}>
                  <div>{authError}</div>
                  {roleMismatchHint?.actualRole && (
                    <button
                      type="button"
                      onClick={() => {
                        pendingRoleSwitchSubmitRef.current = Boolean(authUsername.trim() && authPassword);
                        autoSubmitAttemptedPairRef.current = '';
                        setAuthRole(roleMismatchHint.actualRole);
                        setAuthError('');
                        setRoleMismatchHint(null);
                      }}
                      style={{
                        marginTop: '0.5rem',
                        padding: '0.32rem 0.7rem',
                        borderRadius: '6px',
                        border: '1px solid rgba(220, 38, 38, 0.35)',
                        backgroundColor: 'hsl(var(--bg-surface))',
                        color: 'hsl(var(--accent-danger))',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      {roleMismatchHint.actualRole === 'accountant'
                        ? (isAuthPl ? 'Przełącz na Biuro Rachunkowe →' : 'Switch to Accountant Portal →')
                        : (isAuthPl ? 'Przełącz na Firma JDG →' : 'Switch to JDG Business →')}
                    </button>
                  )}
                </div>
              )}

              <form ref={loginFormRef} onSubmit={handleAuth} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                {loginMode === 'register' && authRole === 'accountant' && (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ color: 'hsl(var(--text-primary))' }}>
                      {isAuthPl ? 'Nazwa biura rachunkowego' : 'Accounting Office / Practice Name'}
                    </label>
                    <input
                      type="text"
                      name="organization"
                      autoComplete="organization"
                      className="form-input"
                      placeholder={isAuthPl ? 'np. Biuro Rachunkowe Kowalski Sp. z o.o.' : 'e.g. Kowalski Tax & Accounting'}
                      value={authPracticeName}
                      onChange={(e) => setAuthPracticeName(e.target.value)}
                      disabled={authLoading}
                      required
                    />
                  </div>
                )}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ color: 'hsl(var(--text-primary))' }}>
                    {loginMode === 'login'
                      ? (isAuthPl ? 'Nazwa użytkownika lub e-mail' : 'Username or Email')
                      : (isAuthPl ? 'Nazwa użytkownika' : 'Username')}
                  </label>
                  <input
                    ref={usernameInputRef}
                    type="text"
                    name="username"
                    autoComplete={loginMode === 'login' ? 'username webauthn' : 'username'}
                    spellCheck={false}
                    autoCapitalize="none"
                    autoCorrect="off"
                    className="form-input"
                    placeholder={loginMode === 'login'
                      ? (isAuthPl ? 'np. nazwa lub user@example.com' : 'e.g. username or user@example.com')
                      : (isAuthPl ? 'np. nazwafirmy' : 'e.g. username')}
                    value={authUsername}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setAuthUsername(nextVal);
                      const inputType = e.nativeEvent?.inputType;
                      if (loginMode === 'login' && (!inputType || inputType === 'insertReplacementText')) {
                        scheduleAutofillLoginCheck(nextVal, undefined);
                      } else {
                        autoSubmitAttemptedPairRef.current = '';
                      }
                    }}
                    onAnimationStart={handleAutofillAnimation}
                    disabled={authLoading}
                    required
                  />
                </div>

                {loginMode === 'register' && (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ color: 'hsl(var(--text-primary))' }}>
                      {isAuthPl ? 'Adres e-mail' : 'Email Address'}{' '}
                      <span style={{ color: '#94a3b8', fontWeight: 400 }}>
                        {isAuthPl ? '(opcjonalnie — do logowania i odzyskiwania)' : '(optional - for login identifier & recovery)'}
                      </span>
                    </label>
                    <input
                      type="email"
                      className="form-input"
                      placeholder={isAuthPl ? 'np. jan@firma.pl' : 'e.g. user@example.com'}
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      disabled={authLoading}
                    />
                  </div>
                )}

                <div className="form-group" style={{ margin: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="form-label" style={{ color: 'hsl(var(--text-primary))', margin: 0 }}>{isAuthPl ? 'Hasło' : 'Password'}</label>
                    {loginMode === 'login' && !inactivityLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryMode(true);
                          setAuthError('');
                          if (authUsername) {
                            setRecoveryForm(prev => ({ ...prev, identifier: authUsername }));
                          }
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'hsl(var(--accent-primary))',
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                          fontWeight: 500,
                          padding: 0
                        }}
                      >
                        {isAuthPl ? 'Zapomniałeś hasła?' : 'Forgot password?'}
                      </button>
                    )}
                  </div>
                  <input
                    ref={passwordInputRef}
                    type="password"
                    name="password"
                    autoComplete={loginMode === 'login' ? 'current-password' : 'new-password'}
                    className="form-input"
                    placeholder="••••••••"
                    value={authPassword}
                    onChange={(e) => {
                      const prevLen = authPassword.length;
                      const nextVal = e.target.value;
                      setAuthPassword(nextVal);
                      const inputType = e.nativeEvent?.inputType;
                      // Touch ID / Keychain / Password Manager programmatic fill -> sign in automatically
                      if (
                        loginMode === 'login' &&
                        prevLen === 0 &&
                        nextVal.length >= 6 &&
                        (!inputType || inputType === 'insertReplacementText')
                      ) {
                        scheduleAutofillLoginCheck(undefined, nextVal);
                      } else {
                        autoSubmitAttemptedPairRef.current = '';
                      }
                    }}
                    onAnimationStart={handleAutofillAnimation}
                    disabled={authLoading}
                    required
                    style={{ marginTop: '0.35rem' }}
                  />
                </div>

                {loginMode === 'register' && (
                  <div style={{
                    padding: '0.65rem 0.85rem',
                    backgroundColor: 'rgba(99, 102, 241, 0.06)',
                    border: '1px solid rgba(99, 102, 241, 0.2)',
                    borderRadius: '8px',
                    fontSize: '0.77rem',
                    color: 'hsl(var(--text-secondary))',
                    lineHeight: 1.45
                  }}>
                    {isAuthPl ? (
                      <>
                        <strong>Uwaga bezpieczeństwa:</strong> Konta z e-mailem i hasłem wymagają później podłączenia aplikacji <strong>Authenticator (2FA)</strong> w <strong>Ustawienia → Bezpieczeństwo</strong>.
                      </>
                    ) : (
                      <>
                        <strong>Security note:</strong> Email &amp; password accounts require connecting an <strong>Authenticator App (2FA)</strong> later in <strong>Settings → Security</strong>.
                      </>
                    )}
                  </div>
                )}

                {loginMode === 'register' && (
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45, cursor: 'pointer', marginTop: '0.15rem' }}>
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      style={{ marginTop: '3px', flexShrink: 0 }}
                    />
                    <span>
                      {isAuthPl ? 'Zapoznałem(-am) się i akceptuję ' : 'I have read and accept the '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setShowDataSafetyModal(true);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'hsl(var(--accent-primary))',
                          fontWeight: 600,
                          fontSize: '0.78rem',
                          padding: 0,
                          cursor: 'pointer',
                          textDecoration: 'underline'
                        }}
                      >
                        {isAuthPl
                          ? 'Regulamin Wersji Beta, Politykę RODO i Powierzenie Danych (Art. 28)'
                          : 'Beta Terms, GDPR Policy & Contractor DPA (Art. 28)'}
                      </button>
                      .
                    </span>
                  </label>
                )}

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    fontSize: '0.92rem',
                    fontWeight: 600,
                    marginTop: '0.5rem',
                    cursor: 'pointer'
                  }}
                  disabled={authLoading}
                >
                  {authLoading
                    ? (isAuthPl ? 'Proszę czekać...' : 'Please wait...')
                    : (inactivityLocked
                        ? (isAuthPl ? 'Odblokuj i wznów' : 'Unlock & Resume')
                        : (loginMode === 'login'
                            ? (isAuthPl ? 'Zaloguj się' : 'Sign In')
                            : (isAuthPl ? 'Utwórz konto' : 'Register Account')))}
                </button>

                {!inactivityLocked && loginMode === 'login' && (
                  <>
                    <div style={{ position: 'relative', margin: '0.45rem 0', textAlign: 'center' }}>
                      <div style={{ borderTop: '1px solid hsl(var(--border-color))', position: 'absolute', top: '50%', left: 0, right: 0 }} />
                      <span style={{ position: 'relative', backgroundColor: 'hsl(var(--bg-surface))', padding: '0 0.65rem', color: 'hsl(var(--text-muted))', fontSize: '0.75rem', fontWeight: 600, letterSpacing: '0.05em' }}>
                        {isAuthPl ? 'LUB' : 'OR'}
                      </span>
                    </div>

                    {loginMode === 'login' && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem', marginTop: '0.25rem' }}>
                        <button
                          type="button"
                          onClick={handlePasskeyLogin}
                          className="btn btn-secondary"
                          style={{
                            width: '100%',
                            padding: '0.68rem 0.5rem',
                            fontSize: '0.84rem',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.45rem',
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                            borderColor: 'hsla(var(--accent-primary) / 0.35)',
                            backgroundColor: 'hsla(var(--accent-primary) / 0.04)',
                            color: 'hsl(var(--accent-primary))'
                          }}
                          disabled={authLoading}
                        >
                          <Fingerprint size={16} />
                          Passkey
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setAuthError('');
                            if (!authUsername.trim()) {
                              setAuthError(isAuthPl ? 'Najpierw wpisz powyżej nazwę użytkownika lub e-mail.' : 'Please enter your username or email above first.');
                              return;
                            }
                            setTwoFactorChallenge({
                              active: true,
                              username: authUsername.trim(),
                              code: '',
                              recoveryKey: '',
                              useRecoveryKey: false,
                              passwordless: true
                            });
                          }}
                          className="btn btn-secondary"
                          style={{
                            width: '100%',
                            padding: '0.68rem 0.5rem',
                            fontSize: '0.84rem',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.45rem',
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                            borderColor: 'hsla(var(--accent-primary) / 0.35)',
                            backgroundColor: 'hsla(var(--accent-primary) / 0.04)',
                            color: 'hsl(var(--accent-primary))'
                          }}
                          disabled={authLoading}
                        >
                          <Smartphone size={16} />
                          Authenticator
                        </button>
                      </div>
                    )}
                  </>
                )}

                {inactivityLocked && (
                  <div style={{ textAlign: 'center', marginTop: '0.25rem' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setInactivityLocked(false);
                        try {
                          localStorage.removeItem('inactivity_locked');
                        } catch {}
                        setAuthUsername('');
                        setAuthPassword('');
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'hsl(var(--text-secondary))',
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                        textDecoration: 'underline'
                      }}
                    >
                      Sign in with a different account
                    </button>
                  </div>
                )}
              </form>

              <div style={{ textAlign: 'center', marginTop: '1.75rem', borderTop: '1px solid rgba(226, 232, 240, 0.8)', paddingTop: '1.25rem' }}>
                <span style={{ color: '#64748b', fontSize: '0.85rem' }}>
                  {loginMode === 'login'
                    ? (isAuthPl ? 'Nie masz jeszcze konta?' : "Don't have an account?")
                    : (isAuthPl ? 'Masz już konto?' : 'Already have an account?')}
                </span>{' '}
                <button
                  onClick={() => {
                    setLoginMode(loginMode === 'login' ? 'register' : 'login');
                    setAuthError('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'hsl(var(--accent-primary))',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    padding: 0,
                    textDecoration: 'underline'
                  }}
                >
                  {loginMode === 'login'
                    ? (isAuthPl ? 'Zarejestruj się' : 'Register here')
                    : (isAuthPl ? 'Zaloguj się' : 'Sign in here')}
                </button>
              </div>
            </div>
          )}

          {/* Footer Data Safety & RODO Link */}
          <div style={{ textAlign: 'center', marginTop: '1rem' }}>
            <button
              type="button"
              onClick={() => setShowDataSafetyModal(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                background: 'none',
                border: 'none',
                color: '#64748b',
                fontSize: '0.76rem',
                fontWeight: 500,
                cursor: 'pointer',
                padding: '0.25rem 0.5rem'
              }}
            >
              <ShieldCheck size={14} style={{ color: 'hsl(var(--accent-primary))' }} />
              <span>{isAuthPl ? 'Prywatność i zasady' : 'Privacy & Terms'}</span>
            </button>
            <a
              href={isAuthPl ? '/kalkulatory/' : '/en/calculators/'}
              style={{ color: '#64748b', fontSize: '0.76rem', fontWeight: 500, padding: '0.25rem 0.5rem' }}
            >
              {isAuthPl ? 'Kalkulatory' : 'Calculators'}
            </a>
          </div>
          <Suspense fallback={null}>
            {showDataSafetyModal && (
              <DataSafetyModal
                isOpen={showDataSafetyModal}
                onClose={() => setShowDataSafetyModal(false)}
                onOpenSystemGuide={() => {
                  setShowDataSafetyModal(false);
                  setShowSystemGuideModal(true);
                }}
                lang={authLang}
              />
            )}
            {showSystemGuideModal && (
              <SystemGuideModal
                isOpen={showSystemGuideModal}
                onClose={() => setShowSystemGuideModal(false)}
                onBackToPrivacy={() => {
                  setShowSystemGuideModal(false);
                  setShowDataSafetyModal(true);
                }}
                lang={authLang}
              />
            )}
          </Suspense>
        </div>
      </div>
    );
  }

  const activeSidebarTab = userRole === 'accountant' ? accountantTab : currentTab;
  const switchSidebarTab = (tabId, afterFn) => {
    if (userRole === 'accountant') {
      withViewTransition(() => {
        setAccountantTab(tabId);
        if (typeof afterFn === 'function') afterFn();
      });
      return;
    }
    handleTabSwitch(tabId, afterFn);
  };

  return (
    <div className="app-container" style={{ display: 'flex', minHeight: '100vh', backgroundColor: 'hsl(var(--bg-canvas))' }}>
      
      {/* Mobile Top Header (<= 768px) */}
      <header className="mobile-header no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <button 
            type="button"
            className="mobile-menu-toggle"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            aria-label="Toggle navigation menu"
          >
            {mobileNavOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
          <div className="mobile-brand" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <img
              src="/logo.png"
              alt="Logo"
              className="app-logo-theme"
              onClick={() => switchSidebarTab('dashboard')}
              style={{ height: '28px', width: 'auto', cursor: 'pointer' }}
              title="Dashboard"
            />
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
              <span
                onClick={() => switchSidebarTab('dashboard')}
                style={{ fontWeight: 700, fontSize: '0.92rem', color: 'hsl(var(--text-primary))', whiteSpace: 'nowrap', cursor: 'pointer' }}
              >
                The Accountant
              </span>
            </div>
          </div>
        </div>
        <div className="mobile-header-actions">
          {renderTopBarActions()}
        </div>
      </header>

      {/* Mobile Backdrop Overlay */}
      {mobileNavOpen && (
        <div 
          className="mobile-nav-backdrop"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Frosted Glass Floating Pill Sidebar (hidden when printing) */}
      <aside
        ref={sidebarRef}
        className={`sidebar no-print ${mobileNavOpen ? 'mobile-open' : ''} ${sidebarExpanded ? 'sidebar-expanded' : ''} sidebar-dock-visible`}
        onMouseLeave={() => {
          hideSidebarHoverPill();
          setHoveredNavTab(null);
          setExpandToggleHovered(false);
        }}
      >
        {/* Circular Rim Expand / Collapse Toggle */}
        <button
          type="button"
          className="sidebar-expand-toggle"
          onClick={() => {
            setSidebarExpanded(prev => !prev);
            setExpandToggleHovered(false);
            hideSidebarHoverPill();
          }}
          onMouseEnter={() => setExpandToggleHovered(true)}
          onMouseLeave={() => setExpandToggleHovered(false)}
          aria-label={sidebarExpanded
            ? (settings?.language === 'pl' ? 'Zwiń menu' : 'Collapse sidebar')
            : (settings?.language === 'pl' ? 'Rozwiń menu' : 'Expand sidebar')}
          aria-expanded={sidebarExpanded}
        >
          <ChevronRight size={14} className="sidebar-expand-chevron" />
          {expandToggleHovered && (
            <span className="sidebar-tooltip-pill">
              {sidebarExpanded
                ? (settings?.language === 'pl' ? 'Zwiń' : 'Collapse')
                : (settings?.language === 'pl' ? 'Rozwiń' : 'Expand')}
            </span>
          )}
        </button>
        <div
          className="sidebar-logo-container"
          style={{ borderBottom: '1px solid hsla(var(--text-primary) / 0.08)', marginBottom: '0.55rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <div className="sidebar-logo-link">
            <img
              src="/logo.png"
              alt="Logo"
              className="sidebar-logo app-logo-theme"
              onClick={() => handleTabSwitch('dashboard')}
              style={{ height: '34px', cursor: 'pointer' }}
              title="Dashboard"
            />
            <div className="sidebar-brand-info">
              <span
                className="sidebar-brand-title"
                onClick={() => handleTabSwitch('dashboard')}
                style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <span>The Accountant</span>
                <span
                  data-tooltip={settings?.language === 'pl' ? 'Bezpłatna publiczna wersja testowa (Beta)' : 'Free public test release (Beta)'}
                  data-tooltip-pos="bottom"
                  style={{
                    fontSize: '0.58rem',
                    fontWeight: 800,
                    padding: '0.1rem 0.36rem',
                    borderRadius: '999px',
                    backgroundColor: 'hsla(var(--accent-primary) / 0.16)',
                    color: 'hsl(var(--accent-primary))',
                    letterSpacing: '0.05em'
                  }}
                >
                  BETA
                </span>
              </span>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-mobile-close-btn"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
        </div>

        {(() => {
          const isAccountant = userRole === 'accountant';
          const isPl = (settings?.language || authLang) === 'pl';
          const isDark = currentTheme === 'dark';
          const closeSidebarAfterNav = () => {
            setProfileMenuOpen(false);
            setSidebarSearch('');
            setSidebarSearchFocused(false);
            setMobileNavOpen(false);
            hideSidebarHoverPill();
          };

          const unpaidInvoicesCount = Array.isArray(invoices)
            ? invoices.filter(inv => !inv?.isPaid && Number(inv?.summaryPln?.gross ?? inv?.summary?.gross ?? 0) > 0).length
            : 0;

          const currentDashboardMode = dashboardNavTarget?.mode || 'settlement';

          const mainItems = isAccountant ? [
            { id: 'dashboard', label: isPl ? 'Pulpit' : 'Dashboard', icon: LayoutDashboard },
            { id: 'clients', label: isPl ? 'Klienci' : 'Clients', icon: Users },
            { id: 'billing', label: isPl ? 'Moje faktury' : 'My Billings', icon: FileText },
            { id: 'kis', label: isPl ? 'Interpretacje KIS' : 'KIS Rulings', icon: BookOpen }
          ] : [
            {
              id: 'dashboard',
              label: t('dashboard', settings.language),
              icon: LayoutDashboard,
              onClick: () => {
                setDashboardNavTarget({ mode: 'settlement', nonce: Date.now() });
                handleTabSwitch('dashboard');
              },
              children: [
                {
                  id: 'dash_settlement',
                  label: isPl ? 'Podsumowanie Rozliczeń' : 'Settlement Summary',
                  dotColor: 'hsl(var(--accent-primary))',
                  isActive: currentTab === 'dashboard' && currentDashboardMode !== 'ledger',
                  onClick: () => {
                    setDashboardNavTarget({ mode: 'settlement', nonce: Date.now() });
                    handleTabSwitch('dashboard');
                    closeSidebarAfterNav();
                  }
                },
                {
                  id: 'dash_ledger',
                  label: isPl ? 'Księga Operacyjna' : 'Operational Ledger',
                  dotColor: 'hsl(var(--accent-info))',
                  isActive: currentTab === 'dashboard' && currentDashboardMode === 'ledger',
                  onClick: () => {
                    setDashboardNavTarget({ mode: 'ledger', nonce: Date.now() });
                    handleTabSwitch('dashboard');
                    closeSidebarAfterNav();
                  }
                }
              ]
            },
            {
              id: 'invoice',
              label: t('invoices', settings.language),
              icon: FileText,
              badge: unpaidInvoicesCount > 0 ? unpaidInvoicesCount : null,
              onClick: () => handleTabSwitch('invoice', () => {
                setInvoiceSubView('list');
                setInvoiceToEdit(null);
              }),
              children: [
                {
                  id: 'invoice_list',
                  label: isPl ? 'Wszystkie faktury' : 'All Invoices',
                  dotColor: 'hsl(var(--accent-primary))',
                  isActive: currentTab === 'invoice' && invoiceSubView !== 'creator',
                  onClick: () => handleTabSwitch('invoice', () => {
                    setInvoiceNavTarget(null);
                    setInvoiceSubView('list');
                    setInvoiceToEdit(null);
                    closeSidebarAfterNav();
                  })
                },
                {
                  id: 'invoice_new',
                  label: isPl ? 'Wystaw nową fakturę' : 'Issue Invoice',
                  dotColor: 'hsl(var(--accent-success))',
                  icon: PlusCircle,
                  isActive: currentTab === 'invoice' && invoiceSubView === 'creator' && !invoiceToEdit,
                  onClick: () => handleTabSwitch('invoice', () => {
                    setInvoiceToEdit(null);
                    setInvoiceSubView('creator');
                    closeSidebarAfterNav();
                  })
                },
                ...(settings?.ksefToken && String(settings.ksefToken).trim().length > 0 ? [{
                  id: 'invoice_ksef_sync',
                  label: isPl ? 'Synchronizuj z KSeF' : 'Sync KSeF Invoices',
                  dotColor: 'hsl(var(--accent-info))',
                  onClick: () => {
                    triggerKsefSync(currentUser, settings, true);
                    handleTabSwitch('invoice', () => {
                      setInvoiceSubView('list');
                      setInvoiceToEdit(null);
                      closeSidebarAfterNav();
                    });
                  }
                }] : [])
              ]
            },
            {
              id: 'tax_filings',
              label: t('taxFilings', settings.language),
              icon: FileSpreadsheet,
              children: [
                {
                  id: 'tf_jpk',
                  label: isPl ? 'JPK_V7M i VAT' : 'JPK_V7M & VAT',
                  dotColor: 'hsl(var(--accent-primary))',
                  isActive: currentTab === 'tax_filings' && taxFilingsSubTab === 'jpk',
                  onClick: () => { setTaxFilingsSubTab('jpk'); handleTabSwitch('tax_filings'); closeSidebarAfterNav(); }
                },
                {
                  id: 'tf_zus',
                  label: isPl ? 'Asystent ZUS DRA' : 'ZUS DRA Assistant',
                  dotColor: 'hsl(var(--accent-warning))',
                  isActive: currentTab === 'tax_filings' && taxFilingsSubTab === 'zus_dra',
                  onClick: () => { setTaxFilingsSubTab('zus_dra'); handleTabSwitch('tax_filings'); closeSidebarAfterNav(); }
                },
                {
                  id: 'tf_pit',
                  label: isPl ? 'Rozliczenie Roczne PIT' : 'Annual PIT',
                  dotColor: 'hsl(var(--accent-purple))',
                  isActive: currentTab === 'tax_filings' && taxFilingsSubTab === 'annual_pit',
                  onClick: () => { setTaxFilingsSubTab('annual_pit'); handleTabSwitch('tax_filings'); closeSidebarAfterNav(); }
                },
                {
                  id: 'tf_pack',
                  label: isPl ? 'Paczka dla Księgowego (ZIP)' : 'Accountant Pack (ZIP)',
                  dotColor: 'hsl(var(--accent-success))',
                  isActive: currentTab === 'tax_filings' && taxFilingsSubTab === 'accountant_hub',
                  onClick: () => { setTaxFilingsSubTab('accountant_hub'); handleTabSwitch('tax_filings'); closeSidebarAfterNav(); }
                },
                {
                  id: 'tf_tasks',
                  label: isPl ? 'Zadania i Terminy' : 'Tasks & Deadlines',
                  dotColor: 'hsl(var(--accent-info))',
                  isActive: currentTab === 'tax_filings' && taxFilingsSubTab === 'period_tasks',
                  onClick: () => { setTaxFilingsSubTab('period_tasks'); handleTabSwitch('tax_filings'); closeSidebarAfterNav(); }
                }
              ]
            },
            { id: 'partners', label: t('partners', settings.language), icon: Contact }
          ];

          const financeItems = isAccountant ? [] : [
            { id: 'expense', label: t('expense', settings.language), icon: Receipt },
            {
              id: 'optimizer',
              label: t('optimizer', settings.language),
              icon: TrendingUp,
              children: [
                {
                  id: 'opt_regimes',
                  label: isPl ? 'Optymalizator PIT/ZUS' : 'Tax Regime Optimizer',
                  dotColor: 'hsl(var(--accent-primary))',
                  isActive: currentTab === 'optimizer' && optimizerSubTab === 'regimes',
                  onClick: () => { setOptimizerSubTab('regimes'); handleTabSwitch('optimizer'); closeSidebarAfterNav(); }
                },
                {
                  id: 'opt_wealth',
                  label: isPl ? 'IKE & IKZE (30+ lat)' : 'IKE & IKZE Wealth (30+ Yrs)',
                  dotColor: 'hsl(var(--accent-success))',
                  isActive: currentTab === 'optimizer' && optimizerSubTab === 'wealth',
                  onClick: () => { setOptimizerSubTab('wealth'); handleTabSwitch('optimizer'); closeSidebarAfterNav(); }
                }
              ]
            },
            ...(settings?.taxScheme === 'scale'
              ? [{ id: 'joint-pit', label: t('jointPit', settings.language), icon: Users }]
              : [])
          ];

          const q = sidebarSearch.trim().toLowerCase();
          const globalSearchResults = (() => {
            if (!q) return [];
            const tokens = q.split(/\s+/).filter(Boolean);
            const matches = (hay) => tokens.every(tok => String(hay || '').toLowerCase().includes(tok));
            const out = [];

            const quickActions = isAccountant ? [
              { title: isPl ? 'Pulpit' : 'Dashboard', badge: isPl ? 'Zakładka' : 'Tab', keywords: 'dashboard pulpit glowna', action: () => switchSidebarTab('dashboard') },
              { title: isPl ? 'Klienci' : 'Clients', badge: isPl ? 'Zakładka' : 'Tab', keywords: 'clients klienci jdg gus ceidg', action: () => switchSidebarTab('clients') },
              { title: isPl ? 'Moje faktury' : 'My Billings', badge: isPl ? 'Zakładka' : 'Tab', keywords: 'billing faktury invoices', action: () => switchSidebarTab('billing') },
              { title: t('settings', settings?.language || authLang), badge: isPl ? 'Zakładka' : 'Tab', keywords: 'settings ustawienia smtp ksef', action: () => switchSidebarTab('settings') },
              { title: isPl ? 'Przełącz tryb nocny' : 'Toggle Night Mode', badge: isPl ? 'Wygląd' : 'Theme', keywords: 'night dark light mode theme motyw nocny', action: () => toggleTheme() }
            ] : [
              { title: t('dashboard', settings.language), badge: isPl ? 'Zakładka' : 'Tab', keywords: 'dashboard pulpit glowna', action: () => handleTabSwitch('dashboard') },
              { title: isPl ? 'Podsumowanie Rozliczeń' : 'Settlement Summary', badge: isPl ? 'Pulpit' : 'Dashboard', keywords: 'settlement summary podsumowanie rozliczen dashboard', action: () => { setDashboardNavTarget({ mode: 'settlement', nonce: Date.now() }); handleTabSwitch('dashboard'); } },
              { title: isPl ? 'Księga Operacyjna' : 'Operational Ledger', badge: isPl ? 'Pulpit' : 'Dashboard', keywords: 'operational ledger ksiega operacyjna dashboard', action: () => { setDashboardNavTarget({ mode: 'ledger', nonce: Date.now() }); handleTabSwitch('dashboard'); } },
              { title: isPl ? 'Wystaw nową fakturę' : 'Issue Invoice', badge: isPl ? 'Szybka akcja' : 'Quick Action', keywords: 'issue create new invoice wystaw fakture', action: () => handleTabSwitch('invoice', () => { setInvoiceToEdit(null); setInvoiceSubView('creator'); }) },
              { title: isPl ? 'Wszystkie faktury' : 'All Invoices', badge: isPl ? 'Zakładka' : 'Tab', keywords: 'invoices lista faktury', action: () => handleTabSwitch('invoice', () => { setInvoiceToEdit(null); setInvoiceSubView('list'); }) },
              ...(settings?.ksefToken && String(settings.ksefToken).trim().length > 0
                ? [{ title: isPl ? 'Synchronizuj z KSeF' : 'Sync KSeF Invoices', badge: isPl ? 'Szybka akcja' : 'Quick Action', keywords: 'ksef sync faktury', action: () => triggerKsefSync(currentUser, settings, true) }]
                : []),
              { title: 'JPK_V7M & VAT', badge: isPl ? 'Podatki' : 'Tax Filings', keywords: 'jpk vat deklaracja', action: () => { setTaxFilingsSubTab('jpk'); handleTabSwitch('tax_filings'); } },
              { title: isPl ? 'Asystent ZUS DRA' : 'ZUS DRA Assistant', badge: isPl ? 'Podatki' : 'Tax Filings', keywords: 'zus dra skladki', action: () => { setTaxFilingsSubTab('zus_dra'); handleTabSwitch('tax_filings'); } },
              { title: isPl ? 'Rozliczenie Roczne PIT' : 'Annual PIT Summary', badge: isPl ? 'Podatki' : 'Tax Filings', keywords: 'annual pit 28 36 36l roczne', action: () => { setTaxFilingsSubTab('annual_pit'); handleTabSwitch('tax_filings'); } },
              { title: isPl ? 'Paczka dla Księgowego (ZIP)' : 'Accountant Pack (ZIP)', badge: isPl ? 'Podatki' : 'Tax Filings', keywords: 'zip accountant pack paczka ksiegowy', action: () => { setTaxFilingsSubTab('accountant_hub'); handleTabSwitch('tax_filings'); } },
              { title: t('partners', settings.language), badge: isPl ? 'Zakładka' : 'Tab', keywords: 'partners kontrahenci klienci', action: () => handleTabSwitch('partners') },
              { title: t('expense', settings.language), badge: isPl ? 'Zakładka' : 'Tab', keywords: 'expenses koszty wydatki', action: () => handleTabSwitch('expense') },
              { title: t('optimizer', settings.language), badge: isPl ? 'Zakładka' : 'Tab', keywords: 'tax optimizer optymalizator', action: () => handleTabSwitch('optimizer') },
              ...(settings?.taxScheme === 'scale' ? [{ title: t('jointPit', settings.language), badge: isPl ? 'Zakładka' : 'Tab', keywords: 'joint pit malzonkowie', action: () => handleTabSwitch('joint-pit') }] : []),
              { title: isPl ? 'Powiadomienia' : 'Notifications', badge: isPl ? 'Zakładka' : 'Tab', keywords: 'notifications powiadomienia alerts', action: () => handleTabSwitch('notifications') },
              { title: isPl ? 'Przewodnik startowy (krok po kroku)' : 'Quick Start Guide (step by step)', badge: isPl ? 'Pomoc' : 'Guide', keywords: 'start guide onboarding help instrukcja krok po kroku ksef', action: () => setShowGettingStartedModal(true) },
              { title: isPl ? 'Przełącz tryb nocny' : 'Toggle Night Mode', badge: isPl ? 'Wygląd' : 'Theme', keywords: 'night dark light mode theme motyw nocny', action: () => toggleTheme() },
            ];
            for (const qa of quickActions) {
              if (matches(`${qa.title} ${qa.badge} ${qa.keywords}`)) {
                out.push({ key: `qa-${qa.title}`, title: qa.title, subtitle: qa.badge, action: qa.action });
              }
            }

            for (const sItem of (isAccountant ? [] : getSettingsSearchItems(isPl))) {
              if (matches(`${sItem.title} ${sItem.sectionLabel} ${sItem.tabLabel} ${sItem.keywords}`)) {
                out.push({
                  key: `set-${sItem.section}-${sItem.title}`,
                  title: sItem.title,
                  subtitle: `${isPl ? 'Ustawienia' : 'Settings'} · ${sItem.tabLabel}`,
                  action: () => {
                    handleTabSwitch('settings', () => {
                      setSettingsNavTarget({ tab: sItem.tab, section: sItem.section, selector: sItem.selector, nonce: Date.now() });
                    });
                  }
                });
              }
            }

            for (const inv of (!isAccountant && Array.isArray(invoices) ? invoices : [])) {
              const num = inv?.invoiceNumber || '';
              const buyer = typeof inv?.buyer === 'object' ? (inv?.buyer?.name || '') : (inv?.buyer || inv?.buyerName || '');
              if (matches(`${num} ${buyer}`)) {
                out.push({
                  key: `inv-${inv.id || num}`,
                  title: num || (isPl ? 'Faktura' : 'Invoice'),
                  subtitle: `${isPl ? 'Faktura' : 'Invoice'} · ${buyer || '—'}`,
                  action: () => handleTabSwitch('invoice', () => { setInvoiceToEdit(null); setInvoiceSubView('list'); })
                });
              }
              if (out.length >= 12) break;
            }

            for (const exp of (Array.isArray(expenses) ? expenses : [])) {
              if (out.length >= 12) break;
              const desc = exp?.description || exp?.title || '';
              const vendor = exp?.vendor || exp?.sellerName || '';
              if (matches(`${desc} ${vendor}`)) {
                out.push({
                  key: `exp-${exp.id || desc}`,
                  title: desc || vendor,
                  subtitle: `${isPl ? 'Koszt' : 'Expense'} · ${vendor || (exp.date_issued || '')}`,
                  action: () => handleTabSwitch('expense')
                });
              }
            }

            for (const p of (Array.isArray(customPartners) ? customPartners : [])) {
              if (out.length >= 12) break;
              const name = p?.name || p?.companyName || '';
              const nip = p?.nip || '';
              if (matches(`${name} ${nip}`)) {
                out.push({
                  key: `partner-${p.id || nip || name}`,
                  title: name,
                  subtitle: `${isPl ? 'Kontrahent' : 'Partner'}${nip ? ` · ${nip}` : ''}`,
                  action: () => handleTabSwitch('partners')
                });
              }
            }

            return out.slice(0, 10);
          })();

          const renderNavBtn = (item) => {
            const Icon = item.icon;
            const hasChildren = Array.isArray(item.children) && item.children.length > 0;
            const isGroupExpanded = expandedNavGroup === item.id || (expandedNavGroup === null && activeSidebarTab === item.id && hasChildren);
            const isActive = activeSidebarTab === item.id;
            const isHovered = hoveredNavTab === item.id;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  className={`sidebar-btn ${isActive ? 'active-glass' : ''}`}
                  onMouseEnter={(e) => {
                    setHoveredNavTab(item.id);
                    updateSidebarHoverPill(e.currentTarget);
                  }}
                  onFocus={(e) => {
                    setHoveredNavTab(item.id);
                    updateSidebarHoverPill(e.currentTarget);
                  }}
                  onClick={() => {
                    setProfileMenuOpen(false);
                    if (item.onClick) item.onClick();
                    else switchSidebarTab(item.id);
                    closeSidebarAfterNav();
                  }}
                  aria-label={item.label}
                >
                  <Icon size={18} className="sidebar-icon" />
                  <span className="sidebar-text" style={{ flex: 1, textAlign: 'left' }}>{item.label}</span>
                  {item.badge && sidebarExpanded && (
                    <span className="sidebar-badge-pill">{item.badge}</span>
                  )}
                  {hasChildren && sidebarExpanded && (
                    <span
                      role="button"
                      tabIndex={0}
                      className={`sidebar-group-chevron ${isGroupExpanded ? 'open' : ''}`}
                      aria-label={isGroupExpanded ? `Collapse ${item.label}` : `Expand ${item.label}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedNavGroup(prev => (prev === item.id ? '__none__' : item.id));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          setExpandedNavGroup(prev => (prev === item.id ? '__none__' : item.id));
                        }
                      }}
                    >
                      <ChevronDown size={14} />
                    </span>
                  )}
                  {isHovered && !sidebarExpanded && (
                    <span className="sidebar-tooltip-pill">
                      {item.label}
                      {item.badge ? <span className="sidebar-tooltip-count">{item.badge}</span> : null}
                    </span>
                  )}
                </button>

                {hasChildren && sidebarExpanded && (
                  <div className={`sidebar-subnav-wrap ${isGroupExpanded ? 'open' : ''}`}>
                    <div className="sidebar-subnav-inner">
                      <div className="sidebar-subnav">
                        {item.children.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            className={`sidebar-subnav-btn ${sub.isActive ? 'active' : ''}`}
                            onMouseEnter={(e) => updateSidebarHoverPill(e.currentTarget)}
                            onFocus={(e) => updateSidebarHoverPill(e.currentTarget)}
                            onClick={sub.onClick}
                          >
                            <span
                              className="sidebar-subnav-dot"
                              style={{ backgroundColor: sub.dotColor || 'hsl(var(--accent-primary))' }}
                              aria-hidden="true"
                            />
                            <span>{sub.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          };

          const displayName = settings?.fullName || currentUser?.fullName || currentUser?.username || settings?.companyName || 'Account';
          const usernameStr = currentUser?.username || settings?.username || '';
          const initials = String(displayName)
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(w => w[0])
            .join('')
            .toUpperCase() || 'U';
          const userLogo = settings?.companyLogo || '';
          const renderProfileAvatar = (sizePx) => (
            <span style={{
              width: `${sizePx}px`,
              height: `${sizePx}px`,
              borderRadius: '50%',
              background: userLogo
                ? 'hsla(var(--text-primary) / 0.08)'
                : 'linear-gradient(135deg, hsl(var(--accent-primary)), hsl(var(--accent-secondary, var(--accent-primary))))',
              border: userLogo ? '1px solid hsla(var(--text-primary) / 0.14)' : 'none',
              color: '#ffffff',
              fontSize: sizePx >= 32 ? '0.74rem' : '0.72rem',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              overflow: 'hidden',
              padding: userLogo ? '3px' : 0,
              boxShadow: userLogo ? '0 2px 8px rgba(0, 0, 0, 0.18)' : '0 2px 8px hsla(var(--accent-primary) / 0.35)'
            }}>
              {userLogo ? (
                <img
                  src={userLogo}
                  alt={displayName}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    filter: isDark && settings?.invertLogoInDarkMode ? 'invert(1)' : 'none'
                  }}
                />
              ) : initials}
            </span>
          );

          return (
            <>
              {/* Global Search Bar (visible when sidebar expanded) */}
              {sidebarExpanded ? (
                <div className="sidebar-search-box">
                  <Search size={14} style={{ color: 'hsl(var(--text-muted))', flexShrink: 0 }} />
                  <input
                    ref={sidebarSearchInputRef}
                    type="text"
                    className="sidebar-search-input"
                    value={sidebarSearch}
                    onChange={(e) => setSidebarSearch(e.target.value)}
                    onFocus={() => setSidebarSearchFocused(true)}
                    onBlur={() => setSidebarSearchFocused(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && globalSearchResults.length > 0) {
                        e.preventDefault();
                        globalSearchResults[0].action();
                        closeSidebarAfterNav();
                      } else if (e.key === 'Escape') {
                        setSidebarSearch('');
                        sidebarSearchInputRef.current?.blur();
                      }
                    }}
                    placeholder={isPl ? 'Szukaj w aplikacji...' : 'Search anything...'}
                    aria-label={isPl ? 'Szukaj w aplikacji' : 'Search app'}
                  />
                  {sidebarSearch ? (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setSidebarSearch('')}
                      style={{ background: 'none', border: 'none', color: 'hsl(var(--text-muted))', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                      aria-label="Clear search"
                    >
                      <X size={13} />
                    </button>
                  ) : (
                    <span className="sidebar-search-kbd">⌘K</span>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  className="sidebar-btn"
                  style={{ marginBottom: '0.35rem' }}
                  onMouseEnter={() => setHoveredNavTab('search')}
                  onMouseLeave={() => setHoveredNavTab(null)}
                  onClick={() => {
                    setSidebarExpanded(true);
                    setHoveredNavTab(null);
                    setTimeout(() => sidebarSearchInputRef.current?.focus(), 60);
                  }}
                  aria-label="Search"
                >
                  <Search size={17} className="sidebar-icon" />
                  {hoveredNavTab === 'search' && !sidebarExpanded && (
                    <span className="sidebar-tooltip-pill">{isPl ? 'Szukaj (⌘K)' : 'Search (⌘K)'}</span>
                  )}
                </button>
              )}

              <nav
                ref={sidebarNavRef}
                className="sidebar-nav-scroll"
                style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}
                onMouseLeave={() => {
                  hideSidebarHoverPill();
                  setHoveredNavTab(null);
                }}
              >
                <div
                  className={`sidebar-hover-indicator ${sidebarHoverPill.isSub ? 'is-sub' : ''}`}
                  style={{
                    opacity: sidebarHoverPill.visible ? 1 : 0,
                    width: `${sidebarHoverPill.width}px`,
                    height: `${sidebarHoverPill.height}px`,
                    transform: `translate3d(${sidebarHoverPill.left}px, ${sidebarHoverPill.top}px, 0)`
                  }}
                  aria-hidden="true"
                />
                {q ? (
                  <div className="sidebar-search-results">
                    {globalSearchResults.length === 0 ? (
                      <div style={{ padding: '0.6rem 0.5rem', fontSize: '0.78rem', color: 'hsl(var(--text-muted))' }}>
                        {isPl ? 'Brak wyników' : 'No matching results'}
                      </div>
                    ) : (
                      globalSearchResults.map((res) => (
                        <button
                          key={res.key}
                          type="button"
                          className="sidebar-search-result-btn"
                          onClick={() => {
                            res.action();
                            setSidebarSearch('');
                            closeSidebarAfterNav();
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '0.79rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {res.title}
                            </div>
                            <div style={{ fontSize: '0.68rem', color: 'hsl(var(--text-muted))', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {res.subtitle}
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                ) : (
                  <>
                    <div className="sidebar-section-label">{isPl ? 'GŁÓWNE' : 'MAIN'}</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                      {mainItems.map(renderNavBtn)}
                    </div>

                    {financeItems.length > 0 && (
                      <>
                        <div className="sidebar-divider" />
                        <div className="sidebar-section-label">{isPl ? 'FINANSE' : 'FINANCE'}</div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                          {financeItems.map(renderNavBtn)}
                        </div>
                      </>
                    )}
                  </>
                )}

                {/* Bottom Controls: Settings + Night Mode + Profile */}
                <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '0.2rem', paddingTop: '0.35rem' }}>
                  <div className="sidebar-divider" />

                  <button
                    type="button"
                    className={`sidebar-btn ${activeSidebarTab === 'settings' ? 'active-glass' : ''}`}
                    onMouseEnter={(e) => {
                      setHoveredNavTab('settings');
                      updateSidebarHoverPill(e.currentTarget);
                    }}
                    onFocus={(e) => {
                      setHoveredNavTab('settings');
                      updateSidebarHoverPill(e.currentTarget);
                    }}
                    onClick={() => {
                      setProfileMenuOpen(false);
                      switchSidebarTab('settings');
                      closeSidebarAfterNav();
                    }}
                    aria-label={t('settings', settings?.language || authLang)}
                  >
                    <SettingsIcon size={18} className="sidebar-icon" />
                    <span className="sidebar-text">{t('settings', settings?.language || authLang)}</span>
                    {hoveredNavTab === 'settings' && !sidebarExpanded && (
                      <span className="sidebar-tooltip-pill">{t('settings', settings?.language || authLang)}</span>
                    )}
                  </button>

                  <button
                    type="button"
                    className="sidebar-btn"
                    onMouseEnter={(e) => {
                      setHoveredNavTab('night_mode');
                      updateSidebarHoverPill(e.currentTarget);
                    }}
                    onFocus={(e) => {
                      setHoveredNavTab('night_mode');
                      updateSidebarHoverPill(e.currentTarget);
                    }}
                    onClick={toggleTheme}
                    aria-label={settings.language === 'pl' ? 'Tryb nocny' : 'Night mode'}
                  >
                    {isDark ? <Moon size={18} className="sidebar-icon" /> : <Sun size={18} className="sidebar-icon" />}
                    <span className="sidebar-text">{settings.language === 'pl' ? 'Tryb nocny' : 'Night mode'}</span>
                    {sidebarExpanded && (
                      <span className={`sidebar-switch ${isDark ? 'on' : ''}`} aria-hidden="true">
                        <span className="sidebar-switch-thumb" />
                      </span>
                    )}
                    {hoveredNavTab === 'night_mode' && !sidebarExpanded && (
                      <span className="sidebar-tooltip-pill">{settings.language === 'pl' ? 'Tryb nocny' : 'Night mode'}</span>
                    )}
                  </button>

                  <div className="sidebar-divider" />

                  {/* Profile Avatar + Click Popover (User Name & Log Out) */}
                  <div style={{ position: 'relative' }}>
                    <button
                      type="button"
                      className="sidebar-btn"
                      style={sidebarExpanded ? { paddingTop: '0.45rem', paddingBottom: '0.45rem' } : undefined}
                      onMouseEnter={(e) => {
                        setHoveredNavTab('profile');
                        updateSidebarHoverPill(e.currentTarget);
                      }}
                      onFocus={(e) => {
                        setHoveredNavTab('profile');
                        updateSidebarHoverPill(e.currentTarget);
                      }}
                      onClick={() => setProfileMenuOpen(prev => !prev)}
                      aria-label={displayName}
                      aria-expanded={profileMenuOpen}
                    >
                      {renderProfileAvatar(30)}
                      <span className="sidebar-text" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.2 }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>{displayName}</span>
                        {usernameStr && (
                          <span style={{ fontSize: '0.68rem', fontWeight: 500, color: 'hsl(var(--text-muted))' }}>@{usernameStr}</span>
                        )}
                      </span>
                      {hoveredNavTab === 'profile' && !sidebarExpanded && !profileMenuOpen && (
                        <span className="sidebar-tooltip-pill">{displayName}</span>
                      )}
                    </button>

                    {profileMenuOpen && (
                      <div className="sidebar-profile-popover">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', paddingBottom: '0.5rem', borderBottom: '1px solid hsla(var(--text-primary) / 0.08)' }}>
                          {renderProfileAvatar(32)}
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'hsl(var(--text-primary))', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {displayName}
                            </div>
                            {usernameStr && (
                              <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))' }}>@{usernameStr}</div>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            handleLogout();
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.55rem',
                            width: '100%',
                            padding: '0.5rem 0.65rem',
                            borderRadius: '10px',
                            border: 'none',
                            backgroundColor: 'hsla(var(--accent-danger) / 0.12)',
                            color: 'hsl(var(--accent-danger))',
                            fontSize: '0.82rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          <LogOut size={15} />
                          <span>{t('logout', settings.language)}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </nav>
            </>
          );
        })()}
      </aside>

      <div className={`sidebar-edge-blur no-print ${(sidebarDockVisible || hoveredNavTab) && !sidebarExpanded ? 'visible' : ''}`} />

      {/* Main Content Area */}
      <main className="main-content">
        <Toaster position="top-right" richColors closeButton />
        <MaintenanceBanner maintenance={maintenanceBanner} lang={settings?.language || authLang || 'en'} />
        {currentUser === 'demo' && (
          <DemoBanner
            lang={settings?.language || authLang || 'pl'}
            onCreateAccount={() => {
              handleLogout();
              setAuthRole('jdg');
              setLoginMode('register');
              setShowAuthView(true);
            }}
          />
        )}
        <div key={userRole === 'accountant' ? `acc-${accountantTab}` : currentTab === 'invoice' ? `invoice-${invoiceSubView}` : currentTab} className="animate-tab-enter">
          <ErrorBoundary>
            <Suspense fallback={<div style={{ padding: '2.5rem', textAlign: 'center', color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Loading workspace...</div>}>
              {userRole === 'accountant' ? (
                <AccountantPortal
                  activeTab={accountantTab}
                  onChangeTab={setAccountantTab}
                  currentUser={currentUser}
                  topBarActions={renderTopBarActions()}
                  settings={settings}
                  onSaveSettings={handleSaveSettings}
                  lang={settings?.language || authLang || 'en'}
                  onChangeLang={(nextLang) => {
                    setAuthLang(nextLang);
                    try { localStorage.setItem('app_ui_lang', nextLang); } catch {}
                    handleSaveSettings({ ...(settings || {}), language: nextLang });
                  }}
                  theme={currentTheme}
                  onToggleTheme={toggleTheme}
                  onLogout={handleLogout}
                  invoices={invoices}
                  onInvoiceCreated={handleSaveOrUpdateInvoice}
                  onDeleteInvoice={handleDeleteInvoice}
                  onTogglePayment={handleTogglePayment}
                  onSendToKsef={handleSendToKsef}
                  onUpdateInvoice={handleUpdateInvoice}
                  onAddCustomPartner={handleAddCustomPartner}
                  customPartners={customPartners}
                />
              ) : renderView()}
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>

      {/* Unsaved Changes Confirmation Modal */}
      {showUnsavedPrompt && (
        <div 
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 999999,
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => {
            setShowUnsavedPrompt(false);
            setPendingTab(null);
          }}
        >
          <div 
            style={{
              backgroundColor: 'hsl(var(--bg-surface))',
              borderRadius: '14px',
              border: '1px solid hsl(var(--border-color))',
              boxShadow: '0 24px 48px -12px rgba(0,0,0,0.35)',
              width: '480px',
              maxWidth: '96vw',
              padding: '1.6rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1.15rem',
              animation: 'fadeIn 0.15s ease-out'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
              <div 
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '12px',
                  backgroundColor: 'hsla(var(--accent-warning) / 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <AlertTriangle size={24} style={{ color: 'hsl(var(--accent-warning))' }} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'hsl(var(--text-primary))', letterSpacing: '-0.01em' }}>
                  {settings?.language === 'pl' ? 'Niezapisane zmiany' : 'Unsaved Changes'}
                </h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
                  {settings?.language === 'pl' ? 'Wprowadziłeś zmiany w ustawieniach profilu.' : 'You have unsaved edits in your profile settings.'}
                </p>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: '0.88rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5 }}>
              {settings?.language === 'pl' 
                ? 'Czy chcesz zapisać zmiany przed wyjściem, czy wyjść bez zapisywania?' 
                : 'Would you like to save your changes before leaving, or discard them and quit anyway?'}
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  setShowUnsavedPrompt(false);
                  setPendingTab(null);
                }}
                className="btn btn-secondary"
                style={{ fontSize: '0.85rem', padding: '0.5rem 1rem' }}
              >
                {settings?.language === 'pl' ? 'Anuluj' : 'Cancel'}
              </button>

              <button
                type="button"
                onClick={() => {
                  const dest = pendingTab?.tab || previousTab || 'dashboard';
                  const extra = pendingTab?.extra;
                  setIsSettingsDirty(false);
                  setShowUnsavedPrompt(false);
                  setPendingTab(null);
                  commitTabSwitch(dest, extra);
                  toast.info(settings?.language === 'pl' ? 'Odrzucono niezapisane zmiany' : 'Changes discarded');
                }}
                className="btn btn-secondary"
                style={{ 
                  fontSize: '0.85rem', 
                  padding: '0.5rem 1rem',
                  borderColor: 'hsla(var(--accent-danger) / 0.35)',
                  color: 'hsl(var(--accent-danger))'
                }}
              >
                {settings?.language === 'pl' ? 'Opuść bez zapisywania' : 'Quit Anyway'}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (saveSettingsRef.current) {
                    saveSettingsRef.current();
                  }
                  const dest = pendingTab?.tab || previousTab || 'dashboard';
                  const extra = pendingTab?.extra;
                  setIsSettingsDirty(false);
                  setShowUnsavedPrompt(false);
                  setPendingTab(null);
                  commitTabSwitch(dest, extra);
                  toast.success(settings?.language === 'pl' ? 'Ustawienia zostały zapisane' : 'Settings saved successfully');
                }}
                className="btn btn-primary"
                style={{ fontSize: '0.85rem', padding: '0.5rem 1.15rem' }}
              >
                {settings?.language === 'pl' ? 'Zapisz i wyjdź' : 'Save & Exit'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {(showDataSafetyModal || needsRiskWaiver) && (
          <DataSafetyModal
            isOpen={showDataSafetyModal || needsRiskWaiver}
            onClose={() => setShowDataSafetyModal(false)}
            onOpenSystemGuide={() => {
              setShowDataSafetyModal(false);
              setShowSystemGuideModal(true);
            }}
            lang={settings?.language || 'en'}
            requireAcceptance={needsRiskWaiver}
            onAccept={handleAcceptRiskWaiver}
          />
        )}

        {showSystemGuideModal && (
          <SystemGuideModal
            isOpen={showSystemGuideModal}
            onClose={() => setShowSystemGuideModal(false)}
            onBackToPrivacy={() => {
              setShowSystemGuideModal(false);
              setShowDataSafetyModal(true);
            }}
            lang={settings?.language || 'en'}
          />
        )}

        {showGettingStartedModal && (
          <GettingStartedModal
            isOpen={showGettingStartedModal}
            onClose={() => setShowGettingStartedModal(false)}
            onDismissForever={() => {
              setShowGettingStartedModal(false);
              handleSaveSettings({ ...settings, gettingStartedDismissed: true });
            }}
            settings={settings}
            invoices={invoices}
            expenses={expenses}
            onOpenKsef={() => {
              setKsefModalInitialView('profil_zaufany');
              setShowKsefModal(true);
            }}
            onOpenSettings={() => handleTabSwitch('settings')}
            onOpenInvoices={() => handleTabSwitch('invoice', () => {
              setInvoiceToEdit(null);
              setInvoiceSubView('creator');
            })}
            onOpenExpenses={() => handleTabSwitch('expense')}
            onOpenTaxFilings={() => handleTabSwitch('tax_filings')}
            lang={settings?.language || 'en'}
          />
        )}

        {showOnboarding && (
          <OnboardingModal
            isOpen={showOnboarding}
            currentUser={currentUser}
            initialSettings={settings}
            lang={settings?.language || 'pl'}
            onComplete={handleOnboardingComplete}
            role={userRole === 'accountant' ? 'accountant' : 'jdg'}
            onClose={() => {
              setShowOnboarding(false);
              toast.info(
                settings?.language === 'pl'
                  ? 'Pominięto konfigurację — możesz wpisać NIP i pobrać dane z CEIDG później w Ustawieniach → Firma.'
                  : 'Setup skipped — you can enter your NIP and fetch CEIDG data anytime in Settings → Company.'
              );
            }}
          />
        )}

        {showKsefModal && (
          <KsefConnectModal
            isOpen={showKsefModal}
            onClose={() => setShowKsefModal(false)}
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onSyncKsef={(fresh) => triggerKsefSync(currentUser, fresh ? { ...settingsRef.current, ...fresh } : settings, true)}
            lang={settings?.language || 'pl'}
            initialView={ksefModalInitialView}
          />
        )}

        {showFeedbackModal && (
          <BetaFeedbackModal
            isOpen={showFeedbackModal}
            onClose={() => setShowFeedbackModal(false)}
            currentTab={currentTab}
            userEmail={settings?.companyEmail || ''}
            lang={settings?.language || 'en'}
            maintenanceBanner={maintenanceBanner}
            onMaintenanceChanged={(nextMaint) => setMaintenanceBanner(nextMaint)}
          />
        )}
      </Suspense>

      {ksefSyncStatus?.status === 'syncing' && (
        <div className="ksef-sync-indicator no-print" role="status" aria-live="polite">
          <div className="ksef-sync-bar" />
          <div className="ksef-sync-chip">
            <RefreshCw size={13} className="ksef-sync-spin" />
            <span>{settings?.language === 'pl'
              ? 'Pobieranie dokumentów z KSeF… może to potrwać kilka minut'
              : 'Downloading documents from KSeF… this can take a few minutes'}</span>
          </div>
        </div>
      )}

    </div>
  );
}
