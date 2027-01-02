import EmailPreview from './EmailPreview';
import { buildInvoiceEmail } from '../utils/invoiceEmails';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { User, Building2, Landmark, ShieldCheck, Bell, Sparkles, FileText, Save, Mail, CheckCircle, Plus, Trash2, Key, RefreshCw, Download, Upload, AlertTriangle, Sun, Moon, Lock, Palette, Check, WifiOff, Smartphone, Copy, Zap, ChevronUp, ChevronDown, Fingerprint } from 'lucide-react';
import { startRegistration } from '@simplewebauthn/browser';

import { API_BASE_URL } from '../utils/config';
import { APP_PALETTES } from '../utils/palettes';
import { validateNIP, formatNIP, validateIBAN, formatIBAN, validatePESEL, generateTaxMicroaccount, generateZusAccount } from '../utils/validation';
import { decodeBirthDateFromPesel } from '../utils/jpkGenerator';
import { normalizeBankAccounts, formatPolishIban, resolvePolishBankInfo } from '../utils/polishBanks';
import { getZusScheme, getActiveDaysInYear, getIkzeEligibility, getStatutoryParams } from '../utils/taxCalculator';

// Pension-account limits shown in the labels follow the current calendar year.
const LIMITS_YEAR = new Date().getFullYear();
const LIMITS = getStatutoryParams(LIMITS_YEAR);
import InfoTooltip from './InfoTooltip';
import DataSafetyModal from './DataSafetyModal';
import UplModal from './UplModal';
import VatRChangeModal from './VatRChangeModal';
import SickLeaveEzlaSection from './SickLeaveEzlaSection';
import BillingPanel from './BillingPanel';
import { getWarsawDateParts } from '../utils/taxBaseline';
import {
  MASKED_SECRET,
  isValidEmail,
  validateAccountantAutoSendPrereqs,
  guardNumericKeyDown,
  sanitizeDecimalInput,
  sanitizeDigitsInput
} from '../utils/inputValidation';

const CollapsibleHoverContext = React.createContext(null);

function CollapsiblePanel({ id, title, subtitle, headerRight, openSections, onToggle, style, children }) {
  const hoverCtx = React.useContext(CollapsibleHoverContext);
  const isPinnedOpen = Boolean(openSections[id]);
  const isOpen = isPinnedOpen;

  return (
    <div
      id={`settings-section-${id}`}
      ref={(el) => hoverCtx?.registerPanel?.(id, el)}
      className="glass-panel"
      style={{
        padding: isOpen ? '1.5rem 1.75rem' : '1.05rem 1.75rem',
        borderRadius: '12px',
        border: '1px solid hsla(var(--text-primary) / 0.08)',
        ...style
      }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        onClick={() => {
          onToggle(id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            hoverCtx?.onPanelToggle?.(id, isPinnedOpen);
            onToggle(id);
          }
        }}
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          cursor: 'pointer',
          userSelect: 'none',
          borderBottom: isOpen ? '1px solid hsla(var(--text-primary) / 0.08)' : 'none',
          paddingBottom: isOpen ? '0.65rem' : 0,
          marginBottom: isOpen ? '1.15rem' : 0,
          flexWrap: 'wrap'
        }}
      >
        <div style={{ minWidth: 0, flex: '1 1 auto' }}>
          <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'hsl(var(--text-primary))', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            {title}
          </h3>
          {subtitle && isOpen && (
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
              {subtitle}
            </p>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0, flexWrap: 'wrap' }} onClick={(e) => e.stopPropagation()}>
          {isOpen && headerRight}
          <button
            type="button"
            aria-label={isOpen ? 'Collapse section' : 'Expand section'}
            onClick={() => {
              hoverCtx?.onPanelToggle?.(id, isPinnedOpen);
              onToggle(id);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '28px',
              height: '28px',
              border: 'none',
              background: 'transparent',
              color: 'hsl(var(--text-secondary))',
              cursor: 'pointer',
              padding: 0
            }}
          >
            {isOpen ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
          </button>
        </div>
      </div>
      {isOpen && children}
    </div>
  );
}

export default function Settings({
  settings,
  invoices: _invoices = [],
  expenses: _expenses = [],
  onSaveSettings,
  themeToggle,
  onDirtyChange,
  onRegisterSave,
  onOpenKsefConnect,
  isOnline = true,
  navigationTarget = null,
  clientAccountant = null,
  onRefreshAccountantState = null,
  isAccountant = false
}) {
  const [showTerminationForm, setShowTerminationForm] = useState(false);
  const [terminationMessage, setTerminationMessage] = useState('');
  const [terminationBusy, setTerminationBusy] = useState(false);
  const [activeTab, setActiveTab] = useState('user'); // 'user' | 'company' | 'invoicing' | 'bank' | 'security' | 'notifications' | 'automation'
  const [openSections, setOpenSections] = useState({});
  const toggleSection = (sectionId) => {
    setOpenSections(prev => ({ ...prev, [sectionId]: !prev[sectionId] }));
  };
  const settingsTabsRef = useRef(null);

  useEffect(() => {
    if (settingsTabsRef.current) {
      const activeBtn = settingsTabsRef.current.querySelector('.settings-tab-btn.active');
      if (activeBtn) {
        activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    }
  }, [activeTab]);

  const [formData, setFormData] = useState({
    // User data
    firstName: '',
    lastName: '',
    pesel: '',
    birthDate: '',
    username: localStorage.getItem('username') || '',
    companyEmail: '',
    supervisor: '',
    language: 'en',
    theme: 'system',

    // Company data
    companyName: '',
    shortName: '',
    nip: '',
    street: '',
    postalCode: '',
    city: '',
    country: 'Poland',
    voivodeship: '',
    county: '',
    commune: '',
    regon: '',
    eDeliveryAddress: '',
    citizenship: '',
    ceidgStatus: '',
    pkd: '',
    mainPkd: '',
    pkdCodes: [],
    taxOffice: '',
    taxOfficeCode: '',
    bdoNumber: '',
    taxMicroaccount: '',
    zusAccount: '',
    contactPerson: '',
    accountantName: '',
    accountantContact: '',
    accountantNip: '',
    accountantCitizenship: '',
    accountantEmail: '',
    accountantWebsite: '',
    accountantPhone: '',
    accountantAddress: '',
    accountantGrantedAt: '',
    accountantGeneralScope: '',
    accountantScope: [],
    hrContact: '',
    phoneNumber: '',
    website: '',
    companyLogo: '',
    invertLogoInDarkMode: false,

    // Tax & ZUS Scheme
    openingDate: '',
    taxScheme: '',
    ryczaltRate: 0.085,
    vatStatus: 'active',
    sicknessOptIn: false,
    sickLeavePeriods: [],
    zusEzlaEnabled: false,
    zusEzlaLogin: '',
    zusEzlaServicePass: '',
    zusEzlaZipPass: '',
    zusEzlaLastSyncAt: '',
    zusEzlaLastSyncStatus: '',
    zusEzlaLastSyncMessage: '',
    zusEzlaLastSyncCount: 0,
    socialExempt: false,
    wakacjeSkladkoweMonth: '',
    malyZusPlus: false,
    priorYearIncome: '',
    kasowyPit: false,
    hasCompanyCar: false,
    carUsageDefault: 'mixed',
    carCo2Tier: 'ice_100k',
    carValuePln: '',
    carInRegisterBefore2026: false,
    ikzeEnabled: false,
    ikzeActivityType: 'auto',
    ikzeFrequency: 'monthly',
    ikzeAmountPerDeposit: '',
    ikzeContributions: [],
    ikeEnabled: false,
    ikeFrequency: 'monthly',
    ikeAmountPerDeposit: '',
    ikeContributions: [],
    employmentStartDate: '',
    employmentEndDate: '',
    uopIncome: '',

    // Bank accounts
    bankAccount: '',
    bankAccounts: [],
    bankName: '',
    swift: '',

    // Security & API keys
    geminiApiKey: '',
    gusApiKey: '',
    ksefToken: '',
    ksefEnv: 'prod',
    showHoverHints: true,
    twoFactorEnabled: false,

    // Notifications
    notificationSettings: {
      emailAccountingOffice: false,
      emailNewEmployees: false,
      emailUnpaidTaxes: true,
      emailNewAdvances: false,
      emailTaskChanges: false,
      emailAssignedTasks: true,
      pushEnabled: true,
      pushSettlementAmount: true,
      pushSettlementDeadline: true,
      pushAssignedDoc: true,
      pushAssignedTask: true,
      pushTaskDeadline: true
    },
    taxAlertsEnabled: true,
    smtpHost: '',
    smtpPort: '587',
    smtpSecure: false,
    smtpUser: '',
    smtpPass: '',
    smtpFrom: '',
    smtpBcc: '',

    // Automation & KSeF Sync Filters
    autoKsefSync: true,
    ksefSyncInterval: 'startup', // 'startup' | 'hourly' | 'daily' | 'manual'
    autoExpenseCategorize: true,
    autoCyclicInvoices: true,
    ksefSyncCosts: true,
    ksefSyncSales: true,
    ksefSyncFromDate: '',

    // Invoicing & Templates
    numberingScheme: 'monthly', // 'monthly' | 'yearly' | 'continuous'
    numberingPrefix: '',
    numberingSuffix: '',
    defaultPaymentMethod: 'transfer',
    defaultPaymentDueDays: 14,
    defaultInvoiceNote: '',
    defaultEmailInvoiceToContractor: true,
    invoiceTemplate: 'modern_blue' // 'modern_blue' | 'minimal_slate' | 'classic_tabular' | 'executive_dark'
  });
  // Form defaults, so a field the server never stores (e.g. ksefEnv) is not mistaken for an unsaved edit.
  const formDefaultsRef = useRef(formData);

  const [validationErrors, setValidationErrors] = useState({});
  const [newBankEntry, setNewBankEntry] = useState({
    nickname: '',
    iban: '',
    bankName: '',
    swift: '',
    currency: 'PLN',
    autoSettle: true
  });
  const [showAddBank, setShowAddBank] = useState(false);

  // Security password fields
  const [pwdData, setPwdData] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });

  // 2FA & Zero-SMTP Recovery Key states
  const [twoFactorStatus, setTwoFactorStatus] = useState({ enabled: false, hasRecoveryKey: false, recoveryKey: null });
  const [twoFactorModalOpen, setTwoFactorModalOpen] = useState(false);
  const [twoFactorSetupData, setTwoFactorSetupData] = useState(null);
  const [twoFactorVerifyCode, setTwoFactorVerifyCode] = useState('');
  const [twoFactorLoading, setTwoFactorLoading] = useState(false);
  const [twoFactorError, setTwoFactorError] = useState('');
  const [showDisable2FaModal, setShowDisable2FaModal] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [showRecoveryKeyModal, setShowRecoveryKeyModal] = useState(false);
  const [showDataSafetyModal, setShowDataSafetyModal] = useState(false);
  const [showUplModal, setShowUplModal] = useState(false);
  const [showVatRModal, setShowVatRModal] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');


  const [saveSuccess, setSaveSuccess] = useState(false);
  const [gusLoading, setGusLoading] = useState(false);
  const [gusStatus, setGusStatus] = useState(null);
  const [testAlertLoading, setTestAlertLoading] = useState(false);
  const [ceidgBaseline, setCeidgBaseline] = useState(null);
  const [editedGovFields, setEditedGovFields] = useState({});
  const [hoveredTab, setHoveredTab] = useState(null);

  const lang = formData.language || 'en';
  const isPl = lang === 'pl';
  const isOpeningDateLocked = Boolean(
    (settings?.openingDate && settings?.openingDateSource === 'ceidg') ||
    (formData.openingDate && formData.openingDateSource === 'ceidg') ||
    (ceidgBaseline?.openingDate && ceidgBaseline?.openingDateSource === 'ceidg')
  );

  // Support jumping directly to a Settings tab + section from global sidebar search
  useEffect(() => {
    if (!navigationTarget?.tab) return;
    setActiveTab(navigationTarget.tab);
    if (navigationTarget.section) {
      setOpenSections(prev => ({ ...prev, [navigationTarget.section]: true }));
    }
    let restoreTimer;
    const timer = setTimeout(() => {
      const targetEl = (navigationTarget.selector && document.querySelector(navigationTarget.selector))
        || (navigationTarget.section && document.getElementById(`settings-section-${navigationTarget.section}`));
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (typeof targetEl.focus === 'function' && ['INPUT', 'SELECT', 'TEXTAREA'].includes(targetEl.tagName)) {
          targetEl.focus({ preventScroll: true });
        }
        const prevShadow = targetEl.style.boxShadow;
        const prevBg = targetEl.style.backgroundColor;
        const prevTransition = targetEl.style.transition;
        targetEl.style.transition = prevTransition || 'box-shadow 0.4s ease, background-color 0.4s ease';
        targetEl.style.boxShadow = '0 0 0 3px hsla(var(--accent-primary) / 0.5)';
        targetEl.style.backgroundColor = 'hsla(var(--accent-primary) / 0.12)';
        restoreTimer = setTimeout(() => {
          targetEl.style.boxShadow = prevShadow;
          targetEl.style.backgroundColor = prevBg;
        }, 2200);
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      if (restoreTimer) clearTimeout(restoreTimer);
    };
  }, [navigationTarget]);

  // Fetch official CEIDG / GUS / White List baseline for NIP to verify consistency & auto-fill missing openingDate
  useEffect(() => {
    const cleanNip = String(settings?.nip || formData.nip || '').replace(/\D/g, '');
    if (cleanNip.length !== 10 || !validateNIP(cleanNip)) return;
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/gus-lookup?nip=${cleanNip}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data || !data.companyName) return;
        const snap = {
          companyName: data.companyName || '',
          shortName: data.shortName || '',
          regon: data.regon || '',
          firstName: data.firstName || '',
          lastName: data.lastName || '',
          companyEmail: data.email || '',
          phoneNumber: data.phone || '',
          website: data.website || '',
          street: data.street || '',
          postalCode: data.postalCode || '',
          city: data.city || '',
          voivodeship: data.voivodeship || '',
          county: data.county || '',
          commune: data.commune || '',
          eDeliveryAddress: data.eDeliveryAddress || '',
          citizenship: data.citizenship || '',
          ceidgStatus: data.ceidgStatus || '',
          suspensionDate: data.suspensionDate || '',
          resumptionDate: data.resumptionDate || '',
          suspensionPeriods: Array.isArray(data.suspensionPeriods) ? data.suspensionPeriods : [],
          openingDate: data.openingDate || '',
          openingDateSource: data.openingDateSource || '',
          mainPkd: data.mainPkd || data.pkd || '',
          vatStatus: data.vatStatus || '',
          accountantName: data.accountantName || '',
          accountantNip: data.accountantNip || '',
          accountantCitizenship: data.accountantCitizenship || '',
          accountantEmail: data.accountantEmail || '',
          accountantWebsite: data.accountantWebsite || '',
          accountantPhone: data.accountantPhone || '',
          accountantAddress: data.accountantAddress || '',
          accountantGrantedAt: data.accountantGrantedAt || '',
          accountantGeneralScope: data.accountantGeneralScope || '',
          accountantScope: data.accountantScope || []
        };
        setCeidgBaseline(snap);
        const normalizedWlBanks = normalizeBankAccounts(data.bankAccounts || [], data.companyName || '');
        setFormData(prev => {
          const normalizedPrevBanks = normalizeBankAccounts(prev.bankAccounts || [], prev.companyName || data.companyName || '');
          const shouldUpgradeOpeningDate = Boolean(
            (data.openingDateSource === 'ceidg' && data.openingDate) || !prev.openingDate
          );
          const proxySwitched = Boolean(
            data.accountantName &&
            prev.accountantName &&
            prev.accountantName.toLowerCase() !== data.accountantName.toLowerCase()
          );
          const proxyRevoked = Boolean(
            data.ceidgProxiesAuthoritative &&
            !data.accountantName &&
            prev.accountantSource === 'ceidg'
          );
          const pickProxy = (field) => {
            if (proxyRevoked) return '';
            if (proxySwitched) return data[field] || '';
            return data[field] || prev[field] || '';
          };
          const resolvedFirst = prev.firstName?.trim() || data.firstName || '';
          const resolvedLast = prev.lastName?.trim() || data.lastName || '';
          const resolvedContact = prev.contactPerson?.trim() || data.contactPerson || [resolvedFirst, resolvedLast].filter(Boolean).join(' ').trim();
          return {
            ...prev,
            firstName: resolvedFirst,
            lastName: resolvedLast,
            contactPerson: resolvedContact,
            companyEmail: prev.companyEmail?.trim() || data.email || data.companyEmail || '',
            phoneNumber: prev.phoneNumber?.trim() || data.phone || data.phoneNumber || '',
            website: prev.website?.trim() || data.website || '',
            companyName: (data.companyName && data.companyName.length > (prev.companyName || '').length) ? data.companyName : prev.companyName,
            openingDate: shouldUpgradeOpeningDate ? (data.openingDate || prev.openingDate || '') : prev.openingDate,
            openingDateSource: (data.openingDateSource === 'ceidg' && data.openingDate)
              ? 'ceidg'
              : (prev.openingDateSource || data.openingDateSource || ''),
            ceidgStatus: data.ceidgStatus || prev.ceidgStatus || '',
            suspensionDate: data.suspensionDate || prev.suspensionDate || '',
            resumptionDate: data.resumptionDate || prev.resumptionDate || '',
            suspensionPeriods: (Array.isArray(prev.suspensionPeriods) && prev.suspensionPeriods.length > 0)
              ? prev.suspensionPeriods
              : (Array.isArray(data.suspensionPeriods) ? data.suspensionPeriods : []),
            mainPkd: prev.mainPkd || data.mainPkd || data.pkd || '',
            pkdCodes: (Array.isArray(prev.pkdCodes) && prev.pkdCodes.length > 0)
              ? prev.pkdCodes
              : (Array.isArray(data.pkdCodes) ? data.pkdCodes : []),
            taxMicroaccount: prev.taxMicroaccount || formatIBAN(generateTaxMicroaccount(cleanNip)),
            zusAccount: prev.zusAccount || formatIBAN(generateZusAccount(cleanNip)),
            bankAccounts: normalizedPrevBanks.length > 0
              ? normalizedPrevBanks
              : (normalizedWlBanks.length > 0 ? normalizedWlBanks : prev.bankAccounts),
            shortName: prev.shortName || data.shortName || '',
            eDeliveryAddress: prev.eDeliveryAddress || data.eDeliveryAddress || '',
            accountantName: proxyRevoked ? '' : (data.accountantName || prev.accountantName || prev.accountantContact || ''),
            accountantContact: proxyRevoked ? '' : (data.accountantName || prev.accountantContact || prev.accountantName || ''),
            accountantSource: proxyRevoked ? '' : (data.accountantName ? 'ceidg' : (prev.accountantSource || '')),
            accountantNip: pickProxy('accountantNip'),
            accountantCitizenship: pickProxy('accountantCitizenship'),
            accountantEmail: pickProxy('accountantEmail'),
            accountantWebsite: pickProxy('accountantWebsite'),
            accountantPhone: pickProxy('accountantPhone'),
            accountantAddress: pickProxy('accountantAddress'),
            accountantGrantedAt: pickProxy('accountantGrantedAt'),
            accountantGeneralScope: pickProxy('accountantGeneralScope'),
            accountantScope: proxyRevoked
              ? []
              : (proxySwitched
                  ? (Array.isArray(data.accountantScope) ? data.accountantScope : [])
                  : ((Array.isArray(data.accountantScope) && data.accountantScope.length > 0) ? data.accountantScope : (prev.accountantScope || [])))
          };
        });
      })
      .catch(() => { });
    return () => { cancelled = true; };
  }, [settings?.nip, formData.nip]);

  useEffect(() => {
    if (settings) {
      setFormData(prev => {
        const merged = { ...prev, ...settings };
        if (merged.nip) merged.nip = formatNIP(merged.nip);
        if (merged.taxMicroaccount) merged.taxMicroaccount = formatIBAN(merged.taxMicroaccount);
        if (merged.zusAccount) merged.zusAccount = formatIBAN(merged.zusAccount);
        if ((!merged.bankAccounts || merged.bankAccounts.length === 0) && merged.bankAccount) {
          merged.bankAccounts = [{
            nickname: 'Main PLN Account',
            iban: formatIBAN(merged.bankAccount),
            bankName: merged.bankName || '',
            swift: merged.swift || '',
            currency: 'PLN',
            autoSettle: true,
            isPrimary: true
          }];
        }
        return merged;
      });
    }
  }, [settings]);

  const GOV_REGISTRY_FIELDS = ['companyName', 'regon', 'street', 'postalCode', 'city', 'pkd', 'vatStatus'];

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (name === 'openingDate' && isOpeningDateLocked) {
      toast.warning(
        isPl
          ? 'Data rozpoczęcia działalności (JDG) została już zapisana z CEIDG i nie może być zmieniona.'
          : 'JDG Opening Date is already locked to your CEIDG registration and cannot be changed.'
      );
      return;
    }

    let updatedValue = type === 'checkbox' ? checked : (name === 'ryczaltRate' ? parseFloat(value) : value);
    const activeLang = formData.language || 'en';
    if (name === 'smtpPort') {
      updatedValue = sanitizeDigitsInput(value, { maxLength: 5, lang: activeLang, onReject: (msg) => toast.warning(msg) });
    } else if (name === 'taxOfficeCode') {
      updatedValue = sanitizeDigitsInput(value, { maxLength: 4, lang: activeLang, onReject: (msg) => toast.warning(msg) });
    } else if (name === 'regon') {
      updatedValue = sanitizeDigitsInput(value, { maxLength: 14, lang: activeLang, onReject: (msg) => toast.warning(msg) });
    } else if (name === 'bdoNumber') {
      updatedValue = sanitizeDigitsInput(value, { maxLength: 9, lang: activeLang, onReject: (msg) => toast.warning(msg) });
    } else if (name === 'nip') {
      updatedValue = sanitizeDigitsInput(value, { maxLength: 13, allowSeparators: true, lang: activeLang, onReject: (msg) => toast.warning(msg) });
    } else if (name === 'priorYearIncome') {
      updatedValue = sanitizeDecimalInput(value, { allowNegative: false, maxDecimals: 2, lang: activeLang, onReject: (msg) => toast.warning(msg) });
    }

    if (GOV_REGISTRY_FIELDS.includes(name) && (ceidgBaseline || formData.nip)) {
      if (!editedGovFields[name]) {
        toast.warning(
          isPl
            ? 'Uwaga: Zmieniasz dane pobrane z rejestrów rządowych (CEIDG / GUS / Biała Lista MF). Upewnij się, że dane są zgodne z wpisem w CEIDG, aby uniknąć rozbieżności w KSeF, JPK_V7M i ZUS.'
            : 'Notice: You are editing data from official government registers (CEIDG / GUS / MF White List). Ensure it matches your official CEIDG record to avoid KSeF, JPK_V7M, and ZUS discrepancies.',
          { duration: 5000 }
        );
      }
      setEditedGovFields(prev => ({ ...prev, [name]: true }));
    }

    setFormData(prev => {
      const updated = { ...prev, [name]: updatedValue };
      if (name === 'language' || name === 'theme' || name === 'palette' || name === 'fontSize' || name === 'invertLogoInDarkMode') {
        onSaveSettings(updated);
      }
      return updated;
    });
  };

  // Detect discrepancies between current formData and official CEIDG / GUS / White List MF baseline
  const ceidgDiscrepancies = React.useMemo(() => {
    if (!ceidgBaseline) return [];
    const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const diffs = [];
    const checks = [
      { key: 'companyName', labelPl: 'Pełna nazwa firmy', labelEn: 'Company Name' },
      { key: 'regon', labelPl: 'REGON', labelEn: 'REGON' },
      { key: 'street', labelPl: 'Ulica i numer', labelEn: 'Street & Number' },
      { key: 'postalCode', labelPl: 'Kod pocztowy', labelEn: 'Postal Code' },
      { key: 'city', labelPl: 'Miejscowość', labelEn: 'City' },
      { key: 'vatStatus', labelPl: 'Status VAT (Biała Lista MF)', labelEn: 'VAT Status (MF White List)' }
    ];
    for (const c of checks) {
      const officialVal = ceidgBaseline[c.key];
      const currentVal = formData[c.key];
      if (officialVal && norm(officialVal) !== norm(currentVal)) {
        diffs.push({
          key: c.key,
          label: isPl ? c.labelPl : c.labelEn,
          official: officialVal,
          current: currentVal || '—'
        });
      }
    }
    return diffs;
  }, [ceidgBaseline, formData, isPl]);

  const handleRestoreCeidgData = () => {
    if (!ceidgBaseline) return;
    setFormData(prev => ({
      ...prev,
      firstName: ceidgBaseline.firstName || prev.firstName,
      lastName: ceidgBaseline.lastName || prev.lastName,
      contactPerson: prev.contactPerson || [ceidgBaseline.firstName, ceidgBaseline.lastName].filter(Boolean).join(' ').trim(),
      companyEmail: ceidgBaseline.companyEmail || prev.companyEmail,
      phoneNumber: ceidgBaseline.phoneNumber || prev.phoneNumber,
      website: ceidgBaseline.website || prev.website,
      companyName: ceidgBaseline.companyName || prev.companyName,
      shortName: ceidgBaseline.shortName || prev.shortName,
      regon: ceidgBaseline.regon || prev.regon,
      street: ceidgBaseline.street || prev.street,
      postalCode: ceidgBaseline.postalCode || prev.postalCode,
      city: ceidgBaseline.city || prev.city,
      voivodeship: ceidgBaseline.voivodeship || prev.voivodeship,
      county: ceidgBaseline.county || prev.county,
      commune: ceidgBaseline.commune || prev.commune,
      eDeliveryAddress: ceidgBaseline.eDeliveryAddress || prev.eDeliveryAddress,
      openingDate: ceidgBaseline.openingDate || prev.openingDate,
      openingDateSource: ceidgBaseline.openingDateSource || prev.openingDateSource,
      vatStatus: ceidgBaseline.vatStatus || prev.vatStatus,
      accountantName: ceidgBaseline.accountantName || prev.accountantName,
      accountantContact: ceidgBaseline.accountantName || prev.accountantContact,
      accountantNip: ceidgBaseline.accountantNip || prev.accountantNip,
      accountantCitizenship: ceidgBaseline.accountantCitizenship || prev.accountantCitizenship,
      accountantEmail: ceidgBaseline.accountantEmail || prev.accountantEmail,
      accountantWebsite: ceidgBaseline.accountantWebsite || prev.accountantWebsite,
      accountantPhone: ceidgBaseline.accountantPhone || prev.accountantPhone,
      accountantAddress: ceidgBaseline.accountantAddress || prev.accountantAddress,
      accountantGrantedAt: ceidgBaseline.accountantGrantedAt || prev.accountantGrantedAt,
      accountantGeneralScope: ceidgBaseline.accountantGeneralScope || prev.accountantGeneralScope,
      accountantScope: (ceidgBaseline.accountantScope && ceidgBaseline.accountantScope.length > 0) ? ceidgBaseline.accountantScope : prev.accountantScope
    }));
    setEditedGovFields({});
    toast.success(
      isPl
        ? 'Przywrócono oficjalne dane rejestrowe z CEIDG / GUS / Białej Listy MF.'
        : 'Restored official registry data from CEIDG / GUS / MF White List.'
    );
  };

  const handleNotificationChange = (key, value) => {
    setFormData(prev => ({
      ...prev,
      notificationSettings: {
        ...(prev.notificationSettings || {}),
        [key]: value
      }
    }));
  };

  const handleNipBlur = async (e) => {
    const rawValue = e.target.value;
    const cleanNip = rawValue.replace(/[^0-9]/g, '');

    if (cleanNip.length === 0) {
      setValidationErrors(prev => ({ ...prev, nip: null }));
      setGusStatus(null);
      return;
    }

    const isValid = validateNIP(cleanNip);
    setValidationErrors(prev => ({
      ...prev,
      nip: isValid ? null : (isPl ? 'Niepoprawny NIP (wymagane 10 cyfr i poprawna suma kontrolna)' : 'Invalid NIP (10 digits & valid checksum required)')
    }));

    if (!isValid) {
      setGusStatus('error');
      return;
    }

    if (!isOnline) {
      toast.warning(
        isPl
          ? 'Brak połączenia z internetem: pobieranie z rejestrów CEIDG / GUS wymaga sieci. Wprowadź dane ręcznie.'
          : 'No internet connection: CEIDG / GUS lookup requires internet. Please enter data manually.'
      );
      return;
    }

    setFormData(prev => ({ ...prev, nip: formatNIP(cleanNip) }));
    setGusLoading(true);
    setGusStatus(null);

    try {
      const headers = formData.gusApiKey ? { 'X-Gus-Key': formData.gusApiKey } : {};
      const res = await fetch(`${API_BASE_URL}/api/gus-lookup?nip=${cleanNip}`, { headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'GUS lookup failed');

      // Automatically derive statutory Tax Microaccount and ZUS Account from NIP
      const generatedMicro = generateTaxMicroaccount(cleanNip);
      const generatedZus = generateZusAccount(cleanNip);

      // Suggest optimal Ryczałt rate based on main PKD code if not manually customized
      const suggestRyczaltRateByPkd = (pkdStr) => {
        const clean = String(pkdStr || '').trim();
        if (/^(62\.|63\.1)/.test(clean)) return 0.12; // IT & Software (12%)
        if (/^(70\.2|69\.|71\.1|73\.1)/.test(clean)) return 0.15; // Consulting / Legal / Accounting / Ads (15%)
        if (/^(41\.|42\.|43\.|10\.|11\.|13\.|14\.|15\.|16\.|17\.|18\.|20\.|22\.|23\.|24\.|25\.|26\.|27\.|28\.|29\.|30\.|31\.|32\.)/.test(clean)) return 0.055; // Construction & Manufacturing (5.5%)
        if (/^(45\.|46\.|47\.|56\.)/.test(clean)) return 0.03; // Trade & Gastronomy (3.0%)
        return 0.085; // General Services including 59.11.Z Film/Video Production (8.5%)
      };

      const mainPkdCode = data.mainPkd || data.pkd || formData.mainPkd || formData.pkd;
      const suggestedRate = suggestRyczaltRateByPkd(mainPkdCode);

      setCeidgBaseline({
        firstName: data.firstName || '',
        lastName: data.lastName || '',
        companyEmail: data.email || '',
        phoneNumber: data.phone || '',
        website: data.website || '',
        companyName: data.companyName || '',
        shortName: data.shortName || '',
        regon: data.regon || '',
        street: data.street || '',
        postalCode: data.postalCode || '',
        city: data.city || '',
        voivodeship: data.voivodeship || '',
        county: data.county || '',
        commune: data.commune || '',
        eDeliveryAddress: data.eDeliveryAddress || '',
        citizenship: data.citizenship || '',
        ceidgStatus: data.ceidgStatus || '',
        openingDate: data.openingDate || '',
        openingDateSource: data.openingDateSource || '',
        mainPkd: data.mainPkd || data.pkd || '',
        vatStatus: data.vatStatus || '',
        accountantName: data.accountantName || '',
        accountantNip: data.accountantNip || '',
        accountantCitizenship: data.accountantCitizenship || '',
        accountantEmail: data.accountantEmail || '',
        accountantWebsite: data.accountantWebsite || '',
        accountantPhone: data.accountantPhone || '',
        accountantAddress: data.accountantAddress || '',
        accountantGrantedAt: data.accountantGrantedAt || '',
        accountantGeneralScope: data.accountantGeneralScope || '',
        accountantScope: data.accountantScope || []
      });

      setFormData(prev => {
        const proxySwitched = Boolean(
          data.accountantName &&
          prev.accountantName &&
          prev.accountantName.toLowerCase() !== data.accountantName.toLowerCase()
        );
        const proxyRevoked = Boolean(
          data.ceidgProxiesAuthoritative &&
          !data.accountantName &&
          prev.accountantSource === 'ceidg'
        );
        const pickProxy = (field) => {
          if (proxyRevoked) return '';
          if (proxySwitched) return data[field] || '';
          return data[field] || prev[field];
        };
        const resolvedFirst = data.firstName || prev.firstName;
        const resolvedLast = data.lastName || prev.lastName;
        const resolvedContact = prev.contactPerson?.trim() || data.contactPerson || [resolvedFirst, resolvedLast].filter(Boolean).join(' ').trim();
        return {
          ...prev,
          firstName: resolvedFirst,
          lastName: resolvedLast,
          contactPerson: resolvedContact,
          companyEmail: data.email || data.companyEmail || prev.companyEmail,
          phoneNumber: data.phone || data.phoneNumber || prev.phoneNumber,
          website: data.website || prev.website,
          companyName: data.companyName || prev.companyName,
          shortName: data.shortName || prev.shortName,
          street: data.street || prev.street,
          postalCode: data.postalCode || prev.postalCode,
          city: data.city || prev.city,
          voivodeship: data.voivodeship || prev.voivodeship,
          county: data.county || prev.county,
          commune: data.commune || prev.commune,
          eDeliveryAddress: data.eDeliveryAddress || prev.eDeliveryAddress,
          citizenship: data.citizenship || prev.citizenship,
          ceidgStatus: data.ceidgStatus || prev.ceidgStatus,
          openingDate: (data.openingDateSource === 'ceidg' && data.openingDate) ? data.openingDate : (prev.openingDate || data.openingDate),
          openingDateSource: (data.openingDateSource === 'ceidg' && data.openingDate) ? 'ceidg' : (prev.openingDateSource || data.openingDateSource || ''),
          pkd: data.pkd || prev.pkd,
          regon: data.regon || prev.regon,
          vatStatus: data.vatStatus || prev.vatStatus,
          ryczaltRate: prev.ryczaltRate || suggestedRate,
          taxMicroaccount: generatedMicro ? formatIBAN(generatedMicro) : prev.taxMicroaccount,
          zusAccount: generatedZus ? formatIBAN(generatedZus) : prev.zusAccount,
          bankAccounts: (Array.isArray(prev.bankAccounts) && prev.bankAccounts.length > 0)
            ? prev.bankAccounts
            : (Array.isArray(data.bankAccounts) && data.bankAccounts.length > 0
                ? data.bankAccounts.map((iban, idx) => ({
                    nickname: idx === 0 ? 'Main PLN Account (MF White List)' : `PLN Account #${idx + 1} (MF White List)`,
                    iban: formatIBAN(iban),
                    bankName: '',
                    swift: '',
                    currency: 'PLN',
                    autoSettle: idx === 0,
                    isPrimary: idx === 0
                  }))
                : prev.bankAccounts),
          pkdCodes: (data.pkdCodes && data.pkdCodes.length > 0) ? data.pkdCodes : prev.pkdCodes,
          mainPkd: data.mainPkd || prev.mainPkd,
          accountantName: proxyRevoked ? '' : (data.accountantName || prev.accountantName || prev.accountantContact),
          accountantContact: proxyRevoked ? '' : (data.accountantName || prev.accountantContact),
          accountantSource: proxyRevoked ? '' : (data.accountantName ? 'ceidg' : (prev.accountantSource || '')),
          accountantNip: pickProxy('accountantNip'),
          accountantCitizenship: pickProxy('accountantCitizenship'),
          accountantEmail: pickProxy('accountantEmail'),
          accountantWebsite: pickProxy('accountantWebsite'),
          accountantPhone: pickProxy('accountantPhone'),
          accountantAddress: pickProxy('accountantAddress'),
          accountantGrantedAt: pickProxy('accountantGrantedAt'),
          accountantGeneralScope: pickProxy('accountantGeneralScope'),
          accountantScope: proxyRevoked
            ? []
            : (proxySwitched
                ? (Array.isArray(data.accountantScope) ? data.accountantScope : [])
                : ((data.accountantScope && data.accountantScope.length > 0) ? data.accountantScope : prev.accountantScope))
        };
      });
      setValidationErrors(prev => ({
        ...prev,
        nip: null,
        regon: null,
        openingDate: null,
        taxMicroaccount: null,
        zusAccount: null
      }));
      setGusStatus('ok');
    } catch (err) {
      console.error('[GUS]', err.message);
      setGusStatus('error');
    } finally {
      setGusLoading(false);
    }
  };

  const handleSaveAll = (e) => {
    if (e) e.preventDefault();
    const activeLang = formData.language || 'en';
    if (formData.smtpPort !== undefined && String(formData.smtpPort).trim() !== '') {
      const portStr = String(formData.smtpPort).trim();
      const portNum = Number(portStr);
      if (!/^\d+$/.test(portStr) || portNum < 1 || portNum > 65535) {
        toast.error(isPl ? 'Port SMTP musi być liczbą całkowitą z zakresu 1–65535.' : 'SMTP port must be a valid integer between 1 and 65535.');
        return;
      }
    }
    if (formData.accountantEmail && String(formData.accountantEmail).trim() !== '' && !isValidEmail(formData.accountantEmail)) {
      toast.error(isPl ? 'Podaj poprawny adres e-mail księgowego.' : 'Please enter a valid accountant email address.');
      return;
    }
    if (formData.companyEmail && String(formData.companyEmail).trim() !== '' && !isValidEmail(formData.companyEmail)) {
      toast.error(isPl ? 'Podaj poprawny firmowy adres e-mail.' : 'Please enter a valid company email address.');
      return;
    }
    if (formData.autoSendAccountantPack) {
      const prereqs = validateAccountantAutoSendPrereqs(formData, { lang: activeLang });
      if (!prereqs.ok) {
        toast.warning(prereqs.message);
        return;
      }
    }
    onSaveSettings({
      ...settings,
      ...formData
    });
    if (onDirtyChange) onDirtyChange(false);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  // Register external save trigger for close confirmation modal
  useEffect(() => {
    if (onRegisterSave) {
      onRegisterSave(() => {
        onSaveSettings({
          ...settings,
          ...formData
        });
        if (onDirtyChange) onDirtyChange(false);
      });
    }
  }, [onRegisterSave, onSaveSettings, onDirtyChange, settings, formData]);

  // Track if any form value was changed compared to saved settings
  useEffect(() => {
    if (!onDirtyChange) return;
    const isDirty = Object.keys(formData).some(key => {
      const original = settings ? settings[key] : undefined;
      const current = formData[key];
      if (original === undefined && (current === '' || current === false || current === null
        || JSON.stringify(current) === JSON.stringify(formDefaultsRef.current[key]))) {
        return false;
      }
      return JSON.stringify(original) !== JSON.stringify(current);
    });
    onDirtyChange(isDirty);
  }, [formData, settings, onDirtyChange]);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!pwdData.newPassword) {
      toast.error(isPl ? 'Wprowadź nowe hasło.' : 'Please enter a new password.');
      return;
    }
    if (pwdData.newPassword !== pwdData.confirmPassword) {
      toast.error(isPl ? 'Nowe hasła nie są identyczne.' : 'New passwords do not match.');
      return;
    }

    try {
      const username = localStorage.getItem('username') || '';
      const response = await fetch(`${API_BASE_URL}/api/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          currentPassword: pwdData.currentPassword,
          newPassword: pwdData.newPassword
        })
      });
      const data = await response.json();
      if (response.ok && data.success) {
        toast.success(isPl ? 'Hasło zostało zmienione!' : 'Password changed successfully!');
        setPwdData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        toast.error(data.error || (isPl ? 'Błąd zmiany hasła.' : 'Failed to change password.'));
      }
    } catch (err) {
      toast.error(err.message || 'Error');
    }
  };

  const [passkeys, setPasskeys] = useState([]);
  const [sessionsBusy, setSessionsBusy] = useState(false);
  const [regenKeyOpen, setRegenKeyOpen] = useState(false);
  const [regenKeyPassword, setRegenKeyPassword] = useState('');
  const [regenKeyBusy, setRegenKeyBusy] = useState(false);
  const [exportBundleBusy, setExportBundleBusy] = useState(false);

  const handleRevokeAllOtherSessions = async () => {
    setSessionsBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/revoke-all-sessions`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ includeCurrent: false })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed');
      toast.success(isPl ? 'Wylogowano wszystkie inne urządzenia i sesje.' : 'Signed out all other devices and active sessions.');
    } catch (err) {
      toast.error(err?.message || (isPl ? 'Nie udało się unieważnić sesji.' : 'Could not revoke sessions.'));
    } finally {
      setSessionsBusy(false);
    }
  };

  const handleRegenerateRecoveryKey = async (e) => {
    e.preventDefault();
    setRegenKeyBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/account/recovery-key/regenerate`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: regenKeyPassword })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(res.status === 401 ? (isPl ? 'Nieprawidłowe hasło.' : 'Incorrect password.') : (data.error || 'Failed'));
      setTwoFactorStatus(prev => ({ ...prev, hasRecoveryKey: true, recoveryKey: data.recoveryKey }));
      setRegenKeyOpen(false);
      setRegenKeyPassword('');
      setShowRecoveryKeyModal(true);
    } catch (err) {
      toast.error(err?.message || (isPl ? 'Nie udało się wygenerować klucza.' : 'Could not generate key.'));
    } finally {
      setRegenKeyBusy(false);
    }
  };

  const handleDownloadRodoBundle = async () => {
    setExportBundleBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/account/export-bundle`, {
        method: 'GET',
        credentials: 'include'
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `the-accountant-rodo-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(isPl ? 'Pobrano pełny eksport danych RODO (Art. 20).' : 'Downloaded full GDPR Art. 20 data export.');
    } catch (err) {
      toast.error(err?.message || (isPl ? 'Błąd eksportu danych.' : 'Data export failed.'));
    } finally {
      setExportBundleBusy(false);
    }
  };
  const [passkeyLoading, setPasskeyLoading] = useState(false);

  const fetch2FaStatus = useCallback(async () => {
    try {
      const username = formData.username || localStorage.getItem('username') || '';
      if (!username) return;
      const [res2fa, resPk] = await Promise.all([
        fetch(`${API_BASE_URL}/api/2fa/status?username=${encodeURIComponent(username)}`),
        fetch(`${API_BASE_URL}/api/passkeys/list?username=${encodeURIComponent(username)}`)
      ]);
      if (res2fa.ok) {
        const data = await res2fa.json();
        setTwoFactorStatus(data);
      }
      if (resPk.ok) {
        const pkData = await resPk.json();
        setPasskeys(pkData.passkeys || []);
      }
    } catch (e) {
      console.warn('Failed to load 2FA status:', e);
    }
  }, [formData.username]);

  const handleAddPasskey = async () => {
    const username = formData.username || localStorage.getItem('username') || '';
    if (!username) return;
    setPasskeyLoading(true);
    try {
      const optRes = await fetch(`${API_BASE_URL}/api/passkeys/register/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username })
      });
      const optData = await optRes.json();
      if (!optRes.ok) throw new Error(optData.error || 'Failed to initialize passkey');

      const attResp = await startRegistration({ optionsJSON: optData.options });

      const verRes = await fetch(`${API_BASE_URL}/api/passkeys/register/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          challengeId: optData.challengeId,
          response: attResp,
          deviceName: navigator.platform || 'Passkey'
        })
      });
      const verData = await verRes.json();
      if (!verRes.ok) throw new Error(verData.error || 'Passkey registration failed');

      setPasskeys(verData.passkeys || []);
      toast.success(isPl ? 'Klucz Passkey został dodany!' : 'Passkey added successfully!');
    } catch (err) {
      if (err?.name !== 'NotAllowedError') {
        toast.error(err?.message || (isPl ? 'Nie udało się dodać Passkey' : 'Failed to add passkey'));
      }
    } finally {
      setPasskeyLoading(false);
    }
  };

  const handleRemovePasskey = async (id) => {
    const username = formData.username || localStorage.getItem('username') || '';
    if (!username) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/passkeys/${encodeURIComponent(id)}?username=${encodeURIComponent(username)}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (res.ok) {
        setPasskeys(data.passkeys || []);
        toast.success(isPl ? 'Usunięto klucz Passkey' : 'Passkey removed');
      }
    } catch (err) {
      toast.error(err?.message || 'Error');
    }
  };

  useEffect(() => {
    if (activeTab === 'security') {
      fetch2FaStatus();
    }
  }, [activeTab, fetch2FaStatus]);

  const handleStart2FaSetup = async () => {
    setTwoFactorLoading(true);
    setTwoFactorError('');
    try {
      const username = formData.username || localStorage.getItem('username') || '';
      const res = await fetch(`${API_BASE_URL}/api/2fa/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate 2FA setup');
      setTwoFactorSetupData(data);
      setTwoFactorVerifyCode('');
      setTwoFactorModalOpen(true);
    } catch (err) {
      toast.error(err.message || 'Error generating 2FA');
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const handleConfirm2Fa = async (e) => {
    e.preventDefault();
    if (!twoFactorVerifyCode || twoFactorVerifyCode.trim().length !== 6) {
      setTwoFactorError(isPl ? 'Wprowadź 6-cyfrowy kod z aplikacji.' : 'Please enter the 6-digit code from your authenticator app.');
      return;
    }
    setTwoFactorLoading(true);
    setTwoFactorError('');
    try {
      const username = formData.username || localStorage.getItem('username') || '';
      const res = await fetch(`${API_BASE_URL}/api/2fa/enable`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, code: twoFactorVerifyCode.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid 2FA code');
      toast.success(isPl ? 'Uwierzytelnianie dwuskładnikowe (2FA) zostało włączone!' : 'Two-factor authentication successfully enabled!');
      setTwoFactorModalOpen(false);
      setTwoFactorStatus({ enabled: true, hasRecoveryKey: true, recoveryKey: data.recoveryKey });
    } catch (err) {
      setTwoFactorError(err.message || 'Verification failed');
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const handleDisable2Fa = async (e) => {
    e.preventDefault();
    setTwoFactorLoading(true);
    try {
      const username = formData.username || localStorage.getItem('username') || '';
      const res = await fetch(`${API_BASE_URL}/api/2fa/disable`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: disablePassword })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to disable 2FA');
      toast.success(isPl ? 'Uwierzytelnianie dwuskładnikowe zostało wyłączone.' : 'Two-factor authentication disabled.');
      setShowDisable2FaModal(false);
      setDisablePassword('');
      setTwoFactorStatus(prev => ({ ...prev, enabled: false }));
    } catch (err) {
      toast.error(err.message || 'Error');
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    const targetUsername = (formData.username || localStorage.getItem('username') || '').toLowerCase();
    if (deleteConfirmText.trim().toLowerCase() !== targetUsername) {
      toast.error(isPl ? `Wpisz dokładną nazwę użytkownika (${targetUsername}), aby potwierdzić.` : `Please type your exact username (${targetUsername}) to confirm.`);
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/users/me`, {
        method: 'DELETE',
        headers: { 'x-user-username': targetUsername, 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: deletePassword })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete account');
      }
      toast.success(isPl ? 'Konto i wszystkie dane zostały trwale usunięte.' : 'Account and all associated data permanently deleted.');
      localStorage.removeItem('username');
      localStorage.removeItem('last_accountant_user');
      localStorage.removeItem('inactivity_locked');
      window.location.reload();
    } catch (err) {
      toast.error(err.message || 'Error deleting account');
    }
  };

  const handleSendTestAlert = async () => {
    if (!formData.smtpHost || !formData.smtpUser || !formData.smtpPass) {
      toast.error(isPl ? 'Najpierw skonfiguruj host SMTP, użytkownika i hasło.' : 'Please configure SMTP host, username, and password first.');
      return;
    }
    setTestAlertLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/test-tax-alert`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Username': localStorage.getItem('username') || ''
        },
        body: JSON.stringify(formData)
      });
      const result = await response.json();
      if (response.ok && result.success) {
        toast.success(isPl ? 'Testowa wiadomość e-mail została wysłana! Sprawdź skrzynkę odbiorczą.' : 'Test email sent successfully! Please check your inbox.');
      } else {
        toast.error((isPl ? 'Błąd: ' : 'Error: ') + (result.error || 'Failed'));
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setTestAlertLoading(false);
    }
  };

  const handleExportData = () => {
    const username = localStorage.getItem('username') || 'default';
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(
      JSON.stringify({
        invoices: JSON.parse(localStorage.getItem(`invoices_${username}`) || '[]'),
        expenses: JSON.parse(localStorage.getItem(`expenses_${username}`) || '[]'),
        settings: formData
      }, null, 2)
    );
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `accountant_backup_${username}_${getWarsawDateParts(new Date()).ymd}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportData = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const confirmed = window.confirm(
      isPl
        ? 'UWAGA: Ta operacja zastąpi Twoje bieżące dane faktur, wydatków i ustawień danymi z wybranego pliku kopii zapasowej.\n\nCzy na pewno chcesz kontynuować?'
        : 'WARNING: This will replace your current invoices, expenses, and settings with the contents of this backup file.\n\nAre you sure you want to continue?'
    );
    if (!confirmed) {
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        if (parsed.settings) {
          onSaveSettings(parsed.settings);
          setFormData(parsed.settings);
        }
        const user = localStorage.getItem('username') || 'default';
        if (parsed.invoices) localStorage.setItem(`invoices_${user}`, JSON.stringify(parsed.invoices));
        if (parsed.expenses) localStorage.setItem(`expenses_${user}`, JSON.stringify(parsed.expenses));
        toast.success(isPl ? 'Kopia zapasowa zaimportowana!' : 'Data backup successfully imported!');
        setTimeout(() => window.location.reload(), 1000);
      } catch {
        toast.error('Invalid backup JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const [hoverOpenSections, setHoverOpenSections] = useState({});
  const activeHoverIdRef = useRef(null);
  const panelElementsRef = useRef({});
  const enterTimerRef = useRef(null);
  const leaveTimersRef = useRef({});
  const deferredCollapseRef = useRef(new Set());

  const tryCollapsePanel = useCallback((id) => {
    const activeId = activeHoverIdRef.current;
    if (activeId === id) return;

    const panelEl = panelElementsRef.current[id];
    const activeEl = activeId ? panelElementsRef.current[activeId] : null;
    if (panelEl && activeEl && (panelEl.compareDocumentPosition(activeEl) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      const approxDelta = Math.max(0, panelEl.getBoundingClientRect().height - 62);
      if (window.scrollY < approxDelta) {
        // Near top of page: collapsing an upper panel would yank the lower hovered panel out from under the cursor.
        deferredCollapseRef.current.add(id);
        return;
      }
      const topBefore = activeEl.getBoundingClientRect().top;
      deferredCollapseRef.current.delete(id);
      setHoverOpenSections(prev => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      requestAnimationFrame(() => {
        const topAfter = activeEl.getBoundingClientRect().top;
        if (Math.abs(topAfter - topBefore) > 1) {
          window.scrollBy(0, topAfter - topBefore);
        }
      });
      return;
    }

    deferredCollapseRef.current.delete(id);
    setHoverOpenSections(prev => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const hoverContextValue = useMemo(() => ({
    hoverOpenSections,
    registerPanel: (id, el) => {
      if (el) panelElementsRef.current[id] = el;
      else delete panelElementsRef.current[id];
    },
    onPanelEnter: (id) => {
      activeHoverIdRef.current = id;
      clearTimeout(leaveTimersRef.current[id]);
      delete leaveTimersRef.current[id];
      deferredCollapseRef.current.delete(id);
      clearTimeout(enterTimerRef.current);
      enterTimerRef.current = setTimeout(() => {
        setHoverOpenSections(prev => (prev[id] ? prev : { ...prev, [id]: true }));
      }, 80);
    },
    onPanelLeave: (id) => {
      clearTimeout(enterTimerRef.current);
      if (activeHoverIdRef.current === id) {
        activeHoverIdRef.current = null;
      }
      clearTimeout(leaveTimersRef.current[id]);
      leaveTimersRef.current[id] = setTimeout(() => {
        delete leaveTimersRef.current[id];
        tryCollapsePanel(id);
        if (!activeHoverIdRef.current && deferredCollapseRef.current.size > 0) {
          Array.from(deferredCollapseRef.current).forEach(defId => tryCollapsePanel(defId));
        }
      }, 1400);
    },
    onPanelToggle: (id, wasPinnedOpen) => {
      clearTimeout(enterTimerRef.current);
      clearTimeout(leaveTimersRef.current[id]);
      delete leaveTimersRef.current[id];
      deferredCollapseRef.current.delete(id);
      if (wasPinnedOpen) {
        setHoverOpenSections(prev => {
          if (!prev[id]) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    }
  }), [hoverOpenSections, tryCollapsePanel]);

  useEffect(() => () => {
    clearTimeout(enterTimerRef.current);
    Object.values(leaveTimersRef.current).forEach(clearTimeout);
  }, []);

  return (
    <CollapsibleHoverContext.Provider value={hoverContextValue}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%', minWidth: 0, maxWidth: '100%' }}>

      {/* Top Header Bar */}
      <div className="tab-page-header">
        <div className="tab-header-left">
          <h2 className="tab-header-title" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Building2 size={24} style={{ color: 'hsl(var(--accent-primary))' }} />
            <span>{isPl ? 'Konto i Ustawienia' : 'Account'}</span>
          </h2>
          <p className="tab-header-subtitle">
            {isPl ? 'Zarządzaj danymi użytkownika, firmy, kontami bankowymi, bezpieczeństwem i automatyzacją.' : 'Manage user data, company credentials, bank accounts, security, and automation settings.'}
          </p>
        </div>

        <div className="tab-header-actions">
          <button
            type="button"
            onClick={handleSaveAll}
            className="btn btn-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1.15rem', fontSize: '0.85rem' }}
          >
            <Save size={15} />
            {isPl ? 'Zapisz zmiany' : 'Save Changes'}
          </button>
          {themeToggle}
        </div>
      </div>

      {/* Minimalist Icon-Only Dock + Floating Label Above Icon (Desktop: active or hovered label above icon; Mobile: icons only) */}
      {(() => {
        const settingsTabs = [
          { id: 'user', label: isPl ? 'Użytkownik' : 'User', icon: User },
          { id: 'company', label: isPl ? 'Firma' : 'Company', icon: Building2 },
          { id: 'invoicing', label: isPl ? 'Faktury i Szablony' : 'Invoices & Templates', icon: FileText },
          { id: 'bank', label: isPl ? 'Rachunki bankowe' : 'Bank accounts', icon: Landmark },
          { id: 'security', label: isPl ? 'Bezpieczeństwo' : 'Security', icon: ShieldCheck },
          { id: 'notifications', label: isPl ? 'Powiadomienia' : 'Notifications', icon: Bell },
          { id: 'automation', label: isPl ? 'Automatyzacja i KSeF' : 'Automation & KSeF', icon: Sparkles },
        ];

        return (
          <div className="settings-tabs-container">
            <div
              ref={settingsTabsRef}
              className="settings-glass-dock"
              onMouseLeave={() => setHoveredTab(null)}
            >
              {settingsTabs.map(tab => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                const isHovered = hoveredTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    onMouseEnter={() => setHoveredTab(tab.id)}
                    onMouseLeave={() => setHoveredTab(null)}
                    onFocus={() => setHoveredTab(tab.id)}
                    onBlur={() => setHoveredTab(null)}
                    aria-label={tab.label}
                    className={`settings-tab-btn settings-glass-btn ${isActive ? 'active' : ''}`}
                  >
                    {isHovered && (
                      <span className="settings-glass-tooltip">{tab.label}</span>
                    )}
                    <Icon size={18} />
                  </button>
                );
              })}
            </div>
            <div className="settings-active-label" aria-hidden="true">{settingsTabs.find(tab => tab.id === activeTab)?.label}</div>
          </div>
        );
      })()}

      {/* TAB 1: USER DATA & AVAILABLE MODULES */}
      {activeTab === 'user' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

          {/* User Data Card */}
          <CollapsiblePanel
            id="userData"
            title={isPl ? 'Dane użytkownika' : 'User data'}
            openSections={openSections}
            onToggle={toggleSection}
          >

            <div className="settings-form-grid">
              <div className="form-group">
                <label className="form-label">{isPl ? 'Imię *' : 'Name *'}</label>
                <input
                  type="text"
                  name="firstName"
                  className="form-input"
                  value={formData.firstName || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. Jan' : 'e.g. Jan'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Nazwisko *' : 'Surname *'}</label>
                <input
                  type="text"
                  name="lastName"
                  className="form-input"
                  value={formData.lastName || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. Kowalski' : 'e.g. Kowalski'}
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                  <span>{isPl ? 'PESEL (do JPK OsobaFizyczna)' : 'PESEL (for JPK OsobaFizyczna)'}</span>
                  {formData.pesel && String(formData.pesel).replace(/\D/g, '').length === 11 && (
                    <span style={{
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      color: validatePESEL(formData.pesel) ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-danger))'
                    }}>
                      {validatePESEL(formData.pesel)
                        ? (isPl ? '✓ Poprawny PESEL' : '✓ Valid PESEL')
                        : (isPl ? 'Niepoprawna suma kontrolna' : 'Invalid checksum')}
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  name="pesel"
                  inputMode="numeric"
                  maxLength={11}
                  className="form-input"
                  value={formData.pesel || ''}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 11);
                    const decodedDob = digits.length === 11 && validatePESEL(digits) ? decodeBirthDateFromPesel(digits) : '';
                    setFormData((prev) => ({
                      ...prev,
                      pesel: digits,
                      ...(decodedDob ? { birthDate: decodedDob } : {})
                    }));
                  }}
                  placeholder={isPl ? '11 cyfr (automatycznie uzupełni datę urodzenia)' : '11 digits (auto-fills Date of Birth)'}
                  style={{ fontFamily: 'monospace', letterSpacing: '0.04em' }}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Data urodzenia (do JPK_V7M) *' : 'Date of Birth (for JPK_V7M) *'}</label>
                <input
                  type="date"
                  name="birthDate"
                  className="form-input"
                  value={formData.birthDate || ''}
                  onChange={handleChange}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Login (do logowania w systemie)' : 'Login (for logging into the system)'}</label>
                <input
                  type="text"
                  name="username"
                  className="form-input"
                  value={formData.username || ''}
                  disabled
                  style={{ backgroundColor: 'hsla(var(--text-primary) / 0.04)', cursor: 'not-allowed' }}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'E-mail' : 'E-mail'}</label>
                <input
                  type="email"
                  name="companyEmail"
                  className="form-input"
                  value={formData.companyEmail || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. kontakt@twojafirma.pl' : 'e.g. contact@company.pl'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Język platformy *' : 'Language *'}</label>
                <select
                  name="language"
                  className="form-input"
                  value={formData.language || 'en'}
                  onChange={handleChange}
                >
                  <option value="en">EN — English (International)</option>
                  <option value="pl">PL — Polski (Standard)</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">
                  {isPl ? 'Podpowiedzi po najechaniu kursorem' : 'Interactive Hover Instructions'}
                </label>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    minHeight: '38px',
                    padding: '0.4rem 0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid hsl(var(--border-color))',
                    backgroundColor: 'hsla(var(--bg-panel) / 0.35)',
                    cursor: 'pointer',
                    fontSize: '0.83rem'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={formData.showHoverHints !== false}
                    onChange={(e) => setFormData(prev => ({ ...prev, showHoverHints: e.target.checked }))}
                    style={{ accentColor: 'hsl(var(--accent-primary))' }}
                  />
                  <span>
                    {formData.showHoverHints !== false
                      ? (isPl ? 'Włączone — pokazuj wyjaśnienia przycisków i terminów' : 'Enabled — show helpful tooltips on controls & tax terms')
                      : (isPl ? 'Ukryte — wyłącz dymki pomocy' : 'Hidden — hide hover guidance tooltips')}
                  </span>
                </label>
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                  <label className="form-label" style={{ margin: 0 }}>
                    {isPl ? 'Rozmiar czcionki interfejsu' : 'Interface Font Size'}
                  </label>
                  <span className="badge-unified badge-unified-info" style={{ fontSize: '0.82rem', padding: '0.2rem 0.65rem' }}>
                    {typeof formData.fontSize === 'number' || !isNaN(parseFloat(formData.fontSize))
                      ? `${parseFloat(formData.fontSize)} px`
                      : formData.fontSize === 'compact' ? '12 px' : formData.fontSize === 'comfortable' ? '16 px' : '13.5 px'}
                  </span>
                </div>

                <div className="font-size-slider-container" style={{ padding: '1rem 1.25rem' }}>
                  {/* Slider Track with padding for thumb travel */}
                  <div style={{ position: 'relative', width: '100%', padding: '0.5rem 0' }}>
                    <input
                      type="range"
                      min="6"
                      max="16"
                      step="0.5"
                      name="fontSize"
                      className="font-slider"
                      value={
                        typeof formData.fontSize === 'number' || !isNaN(parseFloat(formData.fontSize))
                          ? parseFloat(formData.fontSize)
                          : formData.fontSize === 'compact' ? 12 : formData.fontSize === 'comfortable' ? 16 : 13.5
                      }
                      onInput={(e) => {
                        const val = parseFloat(e.target.value);
                        document.documentElement.style.fontSize = `${val}px`;
                        document.documentElement.style.setProperty('--app-font-size', `${val}px`);
                        document.documentElement.setAttribute('data-font-size', String(val));
                        localStorage.setItem('app_font_size', String(val));
                        setFormData(prev => ({ ...prev, fontSize: val }));
                      }}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        handleChange({ target: { name: 'fontSize', value: val, type: 'number' } });
                      }}
                      style={{ width: '100%', display: 'block', margin: 0 }}
                    />

                    {/* Non-colliding Positional Ticks & Labels (min=6, max=16) */}
                    <div style={{ position: 'relative', width: '100%', height: '36px', marginTop: '0.65rem' }}>
                      {[
                        { label: isPl ? '6px (Min)' : '6px (Min)', val: 6, align: 'left' },
                        { label: isPl ? '8.5px (Mikro)' : '8.5px (Micro)', val: 8.5, align: 'center' },
                        { label: isPl ? '11px (Kompakt)' : '11px (Compact)', val: 11, align: 'center' },
                        { label: isPl ? '13.5px (Standard)' : '13.5px (Standard)', val: 13.5, align: 'center' },
                        { label: isPl ? '16px (Max)' : '16px (Max)', val: 16, align: 'right' }
                      ].map(p => {
                        const pct = ((p.val - 6) / 10) * 100;
                        const currentVal = typeof formData.fontSize === 'number' || !isNaN(parseFloat(formData.fontSize))
                          ? parseFloat(formData.fontSize)
                          : formData.fontSize === 'compact' ? 12 : formData.fontSize === 'comfortable' ? 16 : 13.5;
                        const isActive = Math.abs(currentVal - p.val) < 0.3;
                        const transform = p.align === 'left' ? 'translateX(0%)' : p.align === 'right' ? 'translateX(-100%)' : 'translateX(-50%)';

                        return (
                          <div
                            key={p.val}
                            onClick={() => {
                              document.documentElement.style.fontSize = `${p.val}px`;
                              document.documentElement.style.setProperty('--app-font-size', `${p.val}px`);
                              document.documentElement.setAttribute('data-font-size', String(p.val));
                              localStorage.setItem('app_font_size', String(p.val));
                              setFormData(prev => ({ ...prev, fontSize: p.val }));
                              handleChange({ target: { name: 'fontSize', value: p.val, type: 'number' } });
                            }}
                            style={{
                              position: 'absolute',
                              left: `${pct}%`,
                              transform,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: p.align === 'left' ? 'flex-start' : p.align === 'right' ? 'flex-end' : 'center',
                              cursor: 'pointer',
                              userSelect: 'none',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {/* Tick Pip */}
                            <div
                              style={{
                                width: '2px',
                                height: '5px',
                                backgroundColor: isActive ? 'hsl(var(--accent-primary))' : 'hsla(var(--text-primary) / 0.2)',
                                marginBottom: '4px',
                                transition: 'all 0.15s ease'
                              }}
                            />
                            {/* Text label */}
                            <span
                              style={{
                                fontSize: '0.72rem',
                                fontWeight: isActive ? 700 : 500,
                                color: isActive ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-secondary))',
                                transition: 'all 0.15s ease'
                              }}
                            >
                              {p.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <span style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', marginTop: '0.35rem', display: 'block' }}>
                  {isPl
                    ? 'Płynnie dopasuj wielkość tekstu i gęstość danych w całym systemie w czasie rzeczywistym (6px - 16px).'
                    : 'Smoothly adjust text size and data density across the entire system in real time (6px - 16px).'}
                </span>
              </div>

              {/* Theme Mode & Color Palette Studio */}
              <div className="form-group" style={{ gridColumn: '1 / -1', marginTop: '0.35rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <label className="form-label" style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Palette size={15} style={{ color: 'hsl(var(--accent-primary))' }} />
                    <span>{isPl ? 'Styl motywu i paleta kolorów' : 'Theme Style & Color Palette'}</span>
                  </label>
                  <div style={{ display: 'inline-flex', gap: '0.35rem', background: 'hsla(var(--text-primary) / 0.06)', padding: '3px', borderRadius: '8px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        document.documentElement.setAttribute('data-theme', 'light');
                        localStorage.setItem('app_theme', 'light');
                        const updated = { ...formData, theme: 'light' };
                        setFormData(updated);
                        onSaveSettings(updated);
                      }}
                      style={{
                        border: 'none',
                        padding: '0.3rem 0.7rem',
                        borderRadius: '6px',
                        fontSize: '0.76rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        backgroundColor: (formData.theme || 'light') === 'light' ? 'hsl(var(--bg-surface))' : 'transparent',
                        color: (formData.theme || 'light') === 'light' ? 'hsl(var(--text-primary))' : 'hsl(var(--text-muted))'
                      }}
                    >
                      <Sun size={13} />
                      <span>{isPl ? 'Tryb Jasny' : 'Light Mode'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        document.documentElement.setAttribute('data-theme', 'dark');
                        localStorage.setItem('app_theme', 'dark');
                        const updated = { ...formData, theme: 'dark' };
                        setFormData(updated);
                        onSaveSettings(updated);
                      }}
                      style={{
                        border: 'none',
                        padding: '0.3rem 0.7rem',
                        borderRadius: '6px',
                        fontSize: '0.76rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        backgroundColor: formData.theme === 'dark' ? 'hsl(var(--bg-surface))' : 'transparent',
                        color: formData.theme === 'dark' ? 'hsl(var(--text-primary))' : 'hsl(var(--text-muted))'
                      }}
                    >
                      <Moon size={13} />
                      <span>{isPl ? 'Tryb Ciemny' : 'Dark Mode'}</span>
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.65rem' }}>
                  {(APP_PALETTES || []).map(pal => {
                    const activePal = formData.palette || localStorage.getItem('app_palette') || 'original';
                    const isSelected = activePal === pal.id;
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() => {
                          document.documentElement.setAttribute('data-palette', pal.id);
                          localStorage.setItem('app_palette', pal.id);
                          const updated = { ...formData, palette: pal.id };
                          setFormData(updated);
                          onSaveSettings(updated);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.75rem',
                          padding: '0.75rem 0.9rem',
                          borderRadius: '10px',
                          border: isSelected
                            ? '1.5px solid hsl(var(--accent-primary))'
                            : '1px solid hsla(var(--text-primary) / 0.08)',
                          backgroundColor: isSelected
                            ? 'hsla(var(--accent-primary) / 0.09)'
                            : 'hsla(var(--text-primary) / 0.02)',
                          cursor: 'pointer',
                          textAlign: 'left',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'hsl(var(--text-primary))', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <span>{isPl ? pal.namePl : pal.nameEn}</span>
                            {isSelected && <Check size={14} style={{ color: 'hsl(var(--accent-primary))' }} />}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', marginTop: '0.15rem' }}>
                            {isPl ? pal.descPl : pal.descEn}
                          </div>
                        </div>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                          {pal.swatches.map((hex, i) => (
                            <span
                              key={i}
                              style={{
                                width: '14px',
                                height: '14px',
                                borderRadius: '50%',
                                backgroundColor: hex,
                                border: '1px solid rgba(128, 128, 128, 0.4)'
                              }}
                            />
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>

          {/* Available Modules Card (Matching Screenshot) */}
          {!isAccountant && (
          <CollapsiblePanel
            id="availableModules"
            title={isPl ? 'Dostępne moduły' : 'Available modules'}
            subtitle={isPl
              ? 'W tej sekcji możesz sprawdzić, do których modułów masz dostęp oraz jakie uprawnienia zostały Ci przyznane w systemie.'
              : 'In this section, you can easily check which modules you have access to and what permissions have been granted to you.'}
            openSections={openSections}
            onToggle={toggleSection}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
              {[
                { name: isPl ? 'Wystawianie faktur i rejestr sprzedaży' : 'Sales Invoices & Revenue Registry' },
                { name: isPl ? 'Rejestr faktur kosztowych i wydatków' : 'Cost Invoices & Expense Ledger' },
                { name: isPl ? 'Integracja z KSeF (Pobieranie i Wysyłka)' : 'KSeF Integration (Import & Export)' },
                { name: isPl ? 'Raporty podatkowe i pliki JPK_V7' : 'Accounting Reports & JPK_V7 Filings' },
                { name: isPl ? 'Rozliczenia ZUS DRA i Składka Zdrowotna' : 'ZUS DRA & Health Contribution Settlements' },
                { name: isPl ? 'Kalkulator podatkowy (Ryczałt / Liniowy / Skala)' : 'Tax Optimizer & Scheme Forecaster' },
                { name: isPl ? 'Wyciągi bankowe i automatyczne parowanie' : 'Bank Statements & Settlement Automation' },
                { name: isPl ? 'Wspólne rozliczenie PIT z małżonkiem' : 'Joint PIT Spousal Tax Settlement' },
                { name: isPl ? 'Automatyczne faktury cykliczne' : 'Automated Cyclic Invoicing' },
                { name: isPl ? 'Przypomnienia e-mail o terminach podatkowych' : 'Tax & ZUS Deadline Reminders' },
              ].map((mod, idx) => (
                <span
                  key={idx}
                  className="badge-unified badge-unified-success"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    padding: '0.45rem 0.75rem',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    fontWeight: 500
                  }}
                >
                  <span style={{ fontSize: '0.88rem' }}>✓</span>
                  <span>{mod.name}</span>
                </span>
              ))}
            </div>
          </CollapsiblePanel>
          )}

          {/* Unified Legal Disclaimer, Self-Verification & Data Safety Alert in User Account Settings */}
          <div style={{
            padding: '1rem 1.25rem',
            borderRadius: '10px',
            backgroundColor: 'rgba(245, 158, 11, 0.05)',
            border: '1px solid rgba(245, 158, 11, 0.22)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', flex: '1 1 520px' }}>
              <AlertTriangle size={17} style={{ color: '#f59e0b', flexShrink: 0, marginTop: '2px' }} />
              <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5 }}>
                <strong style={{ color: '#f59e0b' }}>
                  {isPl
                    ? 'Asystent księgowy i weryfikacja danych: '
                    : 'Accounting Assistant & Verification Note: '}
                </strong>
                {isPl
                  ? 'Narzędzie stworzone, aby ułatwić fakturowanie JDG, synchronizację z KSeF oraz wyliczenia ZUS i PIT. Twoje dane są szyfrowane (AES-256-GCM) na bezpiecznych serwerach w UE. Aplikacja pełni funkcję pomocniczą i nie zastępuje licencjonowanego doradcy podatkowego ani systemów MF/ZUS — przed wysłaniem deklaracji JPK_V7M, ZUS DRA lub PIT sprawdź wyliczenia.'
                  : 'Built to simplify your JDG invoicing, KSeF sync, ZUS, and tax calculations. Your workspace is encrypted (AES-256-GCM) on secure EU servers. Because this is an assistive tool rather than a licensed tax advisor or official MF/ZUS portal, please review your JPK_V7M, ZUS DRA, and PIT figures before filing.'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowDataSafetyModal(true)}
              style={{
                padding: '0.42rem 0.85rem',
                fontSize: '0.76rem',
                fontWeight: 600,
                borderRadius: '8px',
                backgroundColor: 'hsla(var(--bg-surface) / 0.8)',
                border: '1px solid hsla(var(--border-subtle) / 0.8)',
                color: 'hsl(var(--text-primary))',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                whiteSpace: 'nowrap',
                flexShrink: 0
              }}
            >
              <ShieldCheck size={14} style={{ color: 'hsl(var(--accent-primary))' }} />
              <span>{isPl ? 'Pełna Nota Prawna i Bezpieczeństwo Danych' : 'Legal Disclaimer & Data Safety'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: COMPANY INFORMATION & REGISTRATION */}
      {activeTab === 'company' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

          {/* Company Information Card */}
          <CollapsiblePanel
            id="companyInfo"
            title={isPl ? 'Informacje o firmie (Dane Rejestrowe CEIDG / GUS / MF)' : 'Company Information (CEIDG / GUS / MF Registry)'}
            openSections={openSections}
            onToggle={toggleSection}
            headerRight={(
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                {gusLoading && <span style={{ fontSize: '0.78rem', color: 'hsl(var(--accent-info))' }}>{isPl ? 'Pobieranie z CEIDG / GUS...' : 'Looking up CEIDG / GUS...'}</span>}
                {!gusLoading && gusStatus === 'ok' && <span style={{ fontSize: '0.78rem', color: 'hsl(var(--accent-success))' }}>✓ {isPl ? 'Zsynchronizowano z CEIDG / GUS' : 'Synced with CEIDG / GUS'}</span>}
                {!gusLoading && gusStatus === 'error' && <span style={{ fontSize: '0.78rem', color: 'hsl(var(--accent-danger))' }}> {isPl ? 'Błąd GUS' : 'GUS lookup failed'}</span>}
                <button
                  type="button"
                  onClick={() => handleNipBlur({ target: { value: formData.nip || '' } })}
                  disabled={gusLoading || !isOnline}
                  className="btn btn-secondary"
                  style={{
                    fontSize: '0.74rem',
                    padding: '0.28rem 0.65rem',
                    border: '1px solid hsla(var(--accent-primary) / 0.4)',
                    color: 'hsl(var(--accent-primary))',
                    ...(!isOnline ? { opacity: 0.6, cursor: 'not-allowed', textDecoration: 'line-through' } : {})
                  }}
                  title={!isOnline ? (isPl ? 'Brak połączenia z internetem: pobieranie z GUS / CEIDG wymaga sieci' : 'No internet connection: GUS / CEIDG lookup requires internet') : ''}
                >
                  {!isOnline ? <WifiOff size={12} style={{ display: 'inline', marginRight: '4px' }} /> : null}
                  {isPl ? 'Pobierz dane z CEIDG / GUS' : 'Fetch from CEIDG / GUS'}
                </button>
              </div>
            )}
          >

            {/* Government Registry Consistency / Discrepancy Alert Banner */}
            {(ceidgDiscrepancies.length > 0 || Object.keys(editedGovFields).length > 0) && (
              <div
                style={{
                  marginBottom: '1.25rem',
                  padding: '0.9rem 1.05rem',
                  borderRadius: '10px',
                  backgroundColor: 'hsla(var(--accent-warning) / 0.1)',
                  border: '1px solid hsla(var(--accent-warning) / 0.4)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', flex: 1 }}>
                    <AlertTriangle size={17} style={{ color: 'hsl(var(--accent-warning))', flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'hsl(var(--text-primary))', marginBottom: '0.2rem' }}>
                        {isPl
                          ? 'Ostrzeżenie zgodności z rejestrami rządowymi (CEIDG / GUS / Biała Lista MF)'
                          : 'Official Government Registry Consistency Notice (CEIDG / GUS / MF White List)'}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
                        {isPl
                          ? 'Zmodyfikowano dane rejestrowe pobrane z oficjalnych baz państwowych. Dane firmy (Nazwa, NIP, REGON, Adres, Data rozpoczęcia, PKD, Status VAT) powinny być identyczne z wpisem w CEIDG / GUS / Białej Liście MF, aby uniknąć odrzucenia plików JPK_V7M, faktur KSeF oraz rozbieżności w ZUS.'
                          : 'You modified company details fetched from official government registers. Registration data (Name, NIP, REGON, Address, Opening Date, PKD, VAT Status) must match your official CEIDG / GUS / MF White List records to prevent JPK_V7M, KSeF, and ZUS filing discrepancies.'}
                      </div>
                    </div>
                  </div>
                  {ceidgBaseline && (
                    <button
                      type="button"
                      onClick={handleRestoreCeidgData}
                      className="btn btn-secondary"
                      style={{
                        fontSize: '0.74rem',
                        padding: '0.32rem 0.7rem',
                        border: '1px solid hsla(var(--accent-warning) / 0.5)',
                        color: 'hsl(var(--text-primary))',
                        flexShrink: 0
                      }}
                    >
                      {isPl ? '↺ Przywróć dane z CEIDG' : '↺ Restore CEIDG Data'}
                    </button>
                  )}
                </div>

                {ceidgDiscrepancies.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.22rem', paddingTop: '0.35rem', borderTop: '1px solid hsla(var(--accent-warning) / 0.2)', fontSize: '0.74rem' }}>
                    {ceidgDiscrepancies.map(d => (
                      <div key={d.key} style={{ color: 'hsl(var(--text-secondary))' }}>
                        • <strong>{d.label}</strong>: {isPl ? 'Wpisano' : 'Current'}: <code style={{ color: 'hsl(var(--accent-warning))' }}>{d.current}</code> | {isPl ? 'W CEIDG/GUS' : 'Official CEIDG/GUS'}: <code style={{ color: 'hsl(var(--accent-success))' }}>{d.official}</code>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="settings-form-grid">
              <div className="form-group">
                <label className="form-label">{isPl ? 'Pełna nazwa firmy *' : 'Full name *'}</label>
                <input
                  type="text"
                  name="companyName"
                  className="form-input"
                  value={formData.companyName || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. ABC SERVICES SP. Z O.O.' : 'e.g. ACME SERVICES SP. Z O.O.'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Nazwa skrócona *' : 'Short name *'}</label>
                <input
                  type="text"
                  name="shortName"
                  className="form-input"
                  value={formData.shortName || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. ABC' : 'e.g. ACME'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  <InfoTooltip term="nip" lang={formData.language || 'en'}>
                    {isPl ? 'NIP (Identyfikator podatkowy) *' : 'Tax ID (NIP) *'}
                  </InfoTooltip>
                </label>
                <input
                  type="text"
                  name="nip"
                  className="form-input"
                  value={formData.nip || ''}
                  onChange={handleChange}
                  onBlur={handleNipBlur}
                  placeholder="0000000000"
                />
                {validationErrors.nip && (
                  <span style={{ color: 'hsl(var(--accent-danger))', fontSize: '0.75rem', marginTop: '0.25rem', display: 'block' }}>
                    {validationErrors.nip}
                  </span>
                )}
              </div>

              <div className="form-group">
                <label className="form-label">
                  <InfoTooltip term="regon" lang={formData.language || 'en'}>
                    {isPl ? 'REGON' : 'REGON'}
                  </InfoTooltip>
                </label>
                <input
                  type="text"
                  name="regon"
                  className="form-input"
                  value={formData.regon || ''}
                  onChange={handleChange}
                  placeholder="000000000"
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Ulica i numer *' : 'Street and number *'}</label>
                <input
                  type="text"
                  name="street"
                  className="form-input"
                  value={formData.street || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. ul. Przykładowa 10/2' : 'e.g. Example Street 10/2'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Kod pocztowy *' : 'Postal code *'}</label>
                <input
                  type="text"
                  name="postalCode"
                  className="form-input"
                  value={formData.postalCode || ''}
                  onChange={handleChange}
                  placeholder="00-001"
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Miejscowość *' : 'Town / City *'}</label>
                <input
                  type="text"
                  name="city"
                  className="form-input"
                  value={formData.city || ''}
                  onChange={handleChange}
                  placeholder="Warszawa"
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Kraj *' : 'Country *'}</label>
                <input
                  type="text"
                  name="country"
                  className="form-input"
                  value={formData.country || 'Poland'}
                  onChange={handleChange}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Województwo' : 'Voivodeship'}</label>
                <input
                  type="text"
                  name="voivodeship"
                  className="form-input"
                  value={formData.voivodeship || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. Mazowieckie' : 'e.g. Mazowieckie'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Powiat' : 'County'}</label>
                <input
                  type="text"
                  name="county"
                  className="form-input"
                  value={formData.county || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. Warszawa' : 'e.g. Warsaw'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Gmina' : 'Commune'}</label>
                <input
                  type="text"
                  name="commune"
                  className="form-input"
                  value={formData.commune || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. Śródmieście' : 'e.g. Srodmiescie'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Urząd Skarbowy' : 'Tax office'}</label>
                <input
                  type="text"
                  name="taxOffice"
                  className="form-input"
                  value={formData.taxOffice || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. Pierwszy Urząd Skarbowy Warszawa-Śródmieście' : 'e.g. First Tax Office Warsaw-Center'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Kod Urzędu Skarbowego' : 'Tax office code'}</label>
                <input
                  type="text"
                  name="taxOfficeCode"
                  className="form-input"
                  value={formData.taxOfficeCode || ''}
                  onChange={handleChange}
                  placeholder="e.g. 1435"
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  <InfoTooltip term="bdo" lang={formData.language || 'en'}>
                    {isPl ? 'Numer BDO' : 'BDO number'}
                  </InfoTooltip>
                </label>
                <input
                  type="text"
                  name="bdoNumber"
                  className="form-input"
                  value={formData.bdoNumber || ''}
                  onChange={handleChange}
                  placeholder="e.g. 000012345"
                />
              </div>

              {!isAccountant && (
              <>
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                  <InfoTooltip term="mikrorachunek" lang={formData.language || 'en'}>
                    {isPl ? 'Mikrorachunek podatkowy (PIT / VAT)' : 'Tax micro-account'}
                  </InfoTooltip>
                </label>
                <input
                  type="text"
                  name="taxMicroaccount"
                  className="form-input"
                  value={formData.taxMicroaccount || ''}
                  onChange={handleChange}
                  placeholder="PL00 1010 0071 2222 0000 0000 0000"
                  style={{ fontFamily: 'monospace' }}
                />
              </div>

              {/* ZUS Contribution Account (NRS) */}
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <InfoTooltip term="zus" lang={formData.language || 'en'}>
                      {isPl ? 'Indywidualny Rachunek Składkowy ZUS (NRS)' : 'ZUS Contribution Account (NRS)'}
                    </InfoTooltip>
                    <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.4rem', borderRadius: '4px', backgroundColor: 'hsla(142, 76%, 36%, 0.15)', color: '#10b981', fontWeight: 600 }}>
                      {isPl ? '✓ Ustawa o SUS (art. 43a)' : '✓ Statutory NRS (Art. 43a SUS)'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <a
                      href="https://www.eskladka.pl"
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: '0.72rem', color: 'hsl(var(--accent-primary))', textDecoration: 'underline' }}
                    >
                      {isPl ? 'Weryfikuj na eskladka.pl ↗' : 'Verify on eskladka.pl ↗'}
                    </a>
                  </div>
                </label>
                <input
                  type="text"
                  name="zusAccount"
                  className="form-input"
                  value={formData.zusAccount || ''}
                  onChange={handleChange}
                  placeholder="PL00 6000 0002 0260 0000 0000 0000"
                  style={{ fontFamily: 'monospace' }}
                />
                <span style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', marginTop: '0.25rem', display: 'block' }}>
                  {isPl
                    ? 'Indywidualny numer rachunku składkowego ZUS generowany deterministycznie z NIP (NBP Warszawa 60000002, typ 0260, płatnik NIP 01). Służy do opłacania składek społecznych i zdrowotnych.'
                    : 'Statutory Individual Contribution Account Number (NRS) generated deterministically from NIP (NBP Warsaw 60000002, type 0260, payer NIP 01). Used for all ZUS payments.'}
                </span>
              </div>
              </>
              )}

              <div className="form-group">
                <label className="form-label">{isPl ? 'Osoba kontaktowa' : 'Contact person'}</label>
                <input
                  type="text"
                  name="contactPerson"
                  className="form-input"
                  value={formData.contactPerson || ''}
                  onChange={handleChange}
                  placeholder={isPl ? 'np. Jan Kowalski' : 'e.g. John Doe'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Telefon kontaktowy' : 'Phone number'}</label>
                <input
                  type="text"
                  name="phoneNumber"
                  className="form-input"
                  value={formData.phoneNumber || ''}
                  onChange={handleChange}
                  placeholder="+48 000 000 000"
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Strona internetowa (CEIDG)' : 'Company website (CEIDG)'}</label>
                <input
                  type="text"
                  name="website"
                  className="form-input"
                  value={formData.website || ''}
                  onChange={handleChange}
                  placeholder="https://example.pl"
                />
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">
                  {isPl ? 'Adres do doręczeń elektronicznych (e-Doręczenia AE:PL w CEIDG)' : 'Electronic Delivery Address (CEIDG e-Doręczenia AE:PL)'}
                </label>
                <input
                  type="text"
                  name="eDeliveryAddress"
                  className="form-input"
                  value={formData.eDeliveryAddress || ''}
                  onChange={handleChange}
                  placeholder="AE:PL-00000-00000-XXXXX-00"
                  style={{ fontFamily: 'monospace' }}
                />
              </div>

              {/* Accountant & CEIDG Authorized Representative Section */}
              {!isAccountant && (
              <div
                style={{
                  gridColumn: '1 / -1',
                  marginTop: '0.75rem',
                  paddingTop: '1.25rem',
                  borderTop: '1px solid hsla(var(--text-primary) / 0.08)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.85rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'hsl(var(--text-primary))' }}>
                      {isPl ? 'Księgowy / Pełnomocnik Przedsiębiorcy w CEIDG' : 'Accountant & CEIDG Authorized Representative'}
                    </span>
                    {(formData.accountantName || formData.accountantContact) && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          padding: '0.12rem 0.45rem',
                          borderRadius: '4px',
                          backgroundColor: 'hsla(142, 76%, 36%, 0.15)',
                          color: '#10b981',
                          fontWeight: 600
                        }}
                      >
                        ✓ {isPl ? 'Pełnomocnik w CEIDG' : 'CEIDG Representative'}
                        {formData.accountantGrantedAt ? ` (${formData.accountantGrantedAt.split(' ')[0]})` : ''}
                      </span>
                    )}
                  </div>
                </div>

                {/* Live Connected Accountant Portal Status + Two-Step Controlled Termination & CEIDG Auto-Handoff */}
                {(clientAccountant?.linked || (clientAccountant?.outgoingCeidgRequests?.length > 0)) && (() => {
                  const linkedAcc = clientAccountant?.linked;
                  const outgoingReqs = Array.isArray(clientAccountant?.outgoingCeidgRequests) ? clientAccountant.outgoingCeidgRequests : [];

                  const handleSendTerminationNotice = async (e) => {
                    e.preventDefault();
                    setTerminationBusy(true);
                    try {
                      const res = await fetch(`${API_BASE_URL}/api/client/accountant/request-termination`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ message: terminationMessage.trim() })
                      });
                      const data = await res.json();
                      if (!res.ok) throw new Error(data.error || 'Failed to send termination notice');
                      toast.success(
                        isPl
                          ? 'Wysłano wypowiedzenie do obecnego biura. Po jego akceptacji i zmianie pełnomocnika w CEIDG, system automatycznie powiadomi nowe biuro.'
                          : 'Termination notice sent to your current accountant. Once they accept and CEIDG updates, your new accountant will be notified automatically.'
                      );
                      setShowTerminationForm(false);
                      setTerminationMessage('');
                      if (onRefreshAccountantState) onRefreshAccountantState();
                    } catch (err) {
                      toast.error(err.message);
                    } finally {
                      setTerminationBusy(false);
                    }
                  };

                  const handleCancelTermination = async () => {
                    setTerminationBusy(true);
                    try {
                      const res = await fetch(`${API_BASE_URL}/api/client/accountant/cancel-termination`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({})
                      });
                      const data = await res.json();
                      if (!res.ok) throw new Error(data.error || 'Failed to cancel termination request');
                      toast.success(isPl ? 'Wycofano prośbę o wypowiedzenie.' : 'Termination request withdrawn.');
                      if (onRefreshAccountantState) onRefreshAccountantState();
                    } catch (err) {
                      toast.error(err.message);
                    } finally {
                      setTerminationBusy(false);
                    }
                  };

                  return (
                    <div
                      style={{
                        padding: '0.9rem 1.05rem',
                        borderRadius: '10px',
                        border: linkedAcc?.terminationRequested
                          ? '1px solid hsla(var(--accent-warning) / 0.45)'
                          : '1px solid hsla(var(--accent-success) / 0.38)',
                        backgroundColor: linkedAcc?.terminationRequested
                          ? 'hsla(var(--accent-warning) / 0.06)'
                          : 'hsla(var(--accent-success) / 0.05)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.65rem'
                      }}
                    >
                      {linkedAcc ? (
                        <>
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.65rem' }}>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', fontWeight: 700, fontSize: '0.88rem' }}>
                                <span>{isPl ? 'Połączone biuro w aplikacji:' : 'Connected App Accounting Office:'}</span>
                                <span style={{ color: 'hsl(var(--accent-primary))' }}>{linkedAcc.accountantFirmName}</span>
                                {linkedAcc.ceidgVerified && (
                                  <span className="badge-unified badge-unified-info">CEIDG Verified</span>
                                )}
                              </div>
                              <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.18rem' }}>
                                {isPl
                                  ? 'Biuro widzi na żywo Twoje dane firmy, datę otwarcia, kody ZUS, kody PKD oraz faktury — nie musisz niczego ręcznie wysyłać.'
                                  : 'Your accountant sees your company details, opening date, ZUS codes, PKD codes & invoices live — no manual sending required.'}
                              </div>
                            </div>

                            {!linkedAcc.terminationRequested && !showTerminationForm && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                                onClick={() => setShowTerminationForm(true)}
                              >
                                {isPl ? 'Zmień / wypowiedz księgowego' : 'Switch / Terminate Accountant'}
                              </button>
                            )}
                          </div>

                          {linkedAcc.terminationRequested && (
                            <div style={{ paddingTop: '0.55rem', borderTop: '1px solid hsla(var(--border-color) / 0.7)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.65rem' }}>
                              <div style={{ fontSize: '0.8rem' }}>
                                <strong style={{ color: 'hsl(var(--accent-warning))' }}>
                                  {isPl ? 'Wypowiedzenie wysłane — oczekiwanie na akceptację biura.' : 'Termination notice sent — awaiting accountant acceptance.'}
                                </strong>
                                {linkedAcc.terminationMessage && (
                                  <div style={{ color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                                    “{linkedAcc.terminationMessage}”
                                  </div>
                                )}
                                <div style={{ color: 'hsl(var(--text-muted))', fontSize: '0.75rem', marginTop: '0.2rem' }}>
                                  {isPl
                                    ? 'Po akceptacji przez obecnego księgowego i zmianie pełnomocnika w CEIDG, system automatycznie wyśle zgłoszenie do Twojego nowego księgowego w aplikacji.'
                                    : 'Once accepted and CEIDG reflects your new accountant proxy, the system will automatically notify your new accountant to accept you.'}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '0.32rem 0.7rem', fontSize: '0.76rem' }}
                                disabled={terminationBusy}
                                onClick={handleCancelTermination}
                              >
                                {isPl ? 'Wycofaj wypowiedzenie' : 'Cancel Request'}
                              </button>
                            </div>
                          )}

                          {showTerminationForm && !linkedAcc.terminationRequested && (
                            <form onSubmit={handleSendTerminationNotice} style={{ paddingTop: '0.55rem', borderTop: '1px solid hsla(var(--border-color) / 0.7)', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                              <label className="form-label" style={{ fontSize: '0.76rem', margin: 0 }}>
                                {isPl
                                  ? 'Wiadomość o zakończeniu obsługi księgowej (wysyłana do obecnego biura przed zmianą)'
                                  : 'Termination notice message (sent to your current accountant so they can accept before you switch)'}
                              </label>
                              <textarea
                                rows={2}
                                className="form-input"
                                value={terminationMessage}
                                onChange={(e) => setTerminationMessage(e.target.value)}
                                placeholder={isPl ? 'np. Dziękujemy za współpracę — od przyszłego miesiąca przenosimy obsługę księgową.' : 'e.g. Thank you for your service — we are transitioning accounting starting next month.'}
                                required
                              />
                              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                                <button type="submit" className="btn btn-primary" disabled={terminationBusy} style={{ padding: '0.35rem 0.8rem', fontSize: '0.78rem' }}>
                                  {terminationBusy ? (isPl ? 'Wysyłanie...' : 'Sending...') : (isPl ? 'Wyślij wypowiedzenie' : 'Send Termination Notice')}
                                </button>
                                <button type="button" className="btn btn-secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }} onClick={() => setShowTerminationForm(false)}>
                                  {isPl ? 'Anuluj' : 'Cancel'}
                                </button>
                              </div>
                            </form>
                          )}
                        </>
                      ) : outgoingReqs.length > 0 && (
                        <div style={{ fontSize: '0.82rem' }}>
                          <strong>{isPl ? 'Automatyczne zgłoszenie CEIDG w toku:' : 'Automatic CEIDG Handoff Pending:'}</strong>{' '}
                          {isPl
                            ? `Wykryto pełnomocnika ${outgoingReqs[0].accountantFirmName} w CEIDG — wysłano automatyczne zgłoszenie. Gdy biuro zaakceptuje, połączycie się automatycznie.`
                            : `Detected proxy ${outgoingReqs[0].accountantFirmName} in CEIDG — automatic request sent. Once accepted, your account links automatically.`}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="settings-form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '0.85rem' }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.74rem' }}>
                      {isPl ? 'Imię i nazwisko księgowego / pełnomocnika' : 'Accountant / Representative Name'}
                    </label>
                    <input
                      type="text"
                      name="accountantName"
                      className="form-input"
                      value={formData.accountantName || formData.accountantContact || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormData(prev => ({ ...prev, accountantName: val, accountantContact: val }));
                      }}
                      placeholder={isPl ? 'np. Jan Kowalski / Biuro Rachunkowe' : 'e.g. John Doe / Accounting Office'}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.74rem' }}>
                      {isPl ? 'E-mail księgowego (do wysyłki paczki ZIP 1-kliknięciem)' : 'Accountant Email (for 1-click ZIP sending)'}
                    </label>
                    <input
                      type="email"
                      name="accountantEmail"
                      className="form-input"
                      value={formData.accountantEmail || ''}
                      onChange={handleChange}
                      placeholder={isPl ? 'np. ksiegowosc@biuro.pl' : 'e.g. accountant@office.pl'}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.74rem' }}>
                      {isPl ? 'Telefon do księgowego' : 'Accountant Phone'}
                    </label>
                    <input
                      type="text"
                      name="accountantPhone"
                      className="form-input"
                      value={formData.accountantPhone || ''}
                      onChange={handleChange}
                      placeholder={isPl ? 'np. +48 000 000 000' : 'e.g. +48 000 000 000'}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.74rem' }}>
                      {isPl ? 'Adres do doręczeń pełnomocnika' : 'Representative Delivery Address'}
                    </label>
                    <input
                      type="text"
                      name="accountantAddress"
                      className="form-input"
                      value={formData.accountantAddress || ''}
                      onChange={handleChange}
                      placeholder={isPl ? 'np. ul. Przykładowa 1, 00-001 Warszawa' : 'e.g. Example Street 1, 00-001 City'}
                    />
                  </div>
                </div>

                {Array.isArray(formData.accountantScope) && formData.accountantScope.length > 0 && (
                  <div style={{ fontSize: '0.72rem', color: 'hsl(var(--text-secondary))', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <strong style={{ color: 'hsl(var(--text-primary))' }}>
                      {isPl ? 'Zakres pełnomocnictwa w CEIDG:' : 'CEIDG Power of Attorney Scope:'}
                    </strong>
                    {formData.accountantScope.map((scopeItem, sIdx) => (
                      <span
                        key={sIdx}
                        style={{
                          padding: '0.1rem 0.45rem',
                          borderRadius: '4px',
                          backgroundColor: 'hsla(var(--text-primary) / 0.05)',
                          border: '1px solid hsla(var(--text-primary) / 0.1)',
                          fontSize: '0.69rem'
                        }}
                      >
                        {scopeItem}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              )}

              {/* Registered PKD Codes Section */}
              <div className="form-group" style={{ gridColumn: '1 / -1', marginTop: '0.5rem' }}>
                <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span>
                      {isPl ? 'Zarejestrowane kody działalności gospodarczej (PKD w CEIDG)' : 'Registered Business Activity Codes (CEIDG PKD)'}
                      {Array.isArray(formData.pkdCodes) && formData.pkdCodes.length > 0 && (
                        <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--accent-primary))', backgroundColor: 'hsla(var(--accent-primary) / 0.1)', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>
                          {formData.pkdCodes.length} {isPl ? 'kodów' : 'codes'}
                        </span>
                      )}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.72rem', color: 'hsl(var(--text-secondary))' }}>
                    {isPl ? 'Główny:' : 'Main:'} <strong>{formData.mainPkd || formData.pkd || '—'}</strong>
                  </span>
                </label>

                {Array.isArray(formData.pkdCodes) && formData.pkdCodes.length > 0 ? (
                  <div style={{
                    maxHeight: '220px',
                    overflowY: 'auto',
                    borderTop: '1px solid hsla(var(--text-primary) / 0.08)',
                    borderBottom: '1px solid hsla(var(--text-primary) / 0.08)',
                    padding: '0.4rem 0'
                  }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                      {formData.pkdCodes.map((pkdItem, pIdx) => (
                        <div
                          key={pIdx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '0.35rem 0.35rem',
                            borderBottom: '1px solid hsla(var(--text-primary) / 0.04)',
                            fontSize: '0.78rem'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{ fontFamily: 'monospace', fontWeight: 700, color: pkdItem.isMain ? 'hsl(var(--accent-primary))' : 'inherit' }}>
                              {pkdItem.code}
                            </span>
                            <span style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.75rem' }}>
                              {pkdItem.description}
                            </span>
                          </div>
                          {pkdItem.isMain && (
                            <span style={{
                              fontSize: '0.65rem',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              padding: '0.1rem 0.4rem',
                              borderRadius: '4px',
                              backgroundColor: 'hsl(var(--accent-primary))',
                              color: '#fff'
                            }}>
                              {isPl ? 'Główny' : 'Main'}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <input
                    type="text"
                    name="pkd"
                    className="form-input"
                    value={formData.pkd || ''}
                    onChange={handleChange}
                    placeholder="e.g. 62.01.Z, 70.22.Z"
                  />
                )}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>

          {/* Tax Scheme & ZUS Setup Card */}
          {!isAccountant && (
          <CollapsiblePanel
            id="taxZus"
            title={isPl ? 'Forma opodatkowania i składki ZUS' : 'Taxation Scheme & ZUS Setup'}
            openSections={openSections}
            onToggle={toggleSection}
          >

            <div className="settings-form-grid">
              <div className="form-group">
                <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                  <span>{isPl ? 'Data rozpoczęcia działalności (JDG)' : 'JDG Opening Date'}</span>
                  {isOpeningDateLocked ? (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '0.1rem 0.45rem',
                        borderRadius: '4px',
                        backgroundColor: 'hsla(var(--text-primary) / 0.08)',
                        color: 'hsl(var(--text-secondary))'
                      }}
                      title={isPl ? 'Data rozpoczęcia działalności jest stała i zablokowana po zapisaniu / pobraniu z CEIDG' : 'JDG Opening Date is permanent and locked once saved or fetched from CEIDG'}
                    >
                      <Lock size={11} />
                      <span>{isPl ? 'Stała (CEIDG)' : 'Locked (CEIDG)'}</span>
                    </span>
                  ) : null}
                </label>
                <input
                  type={formData.openingDate ? "date" : "text"}
                  onFocus={(e) => { if (!isOpeningDateLocked) e.target.type = "date"; }}
                  onBlur={(e) => { if (!e.target.value) e.target.type = "text"; }}
                  name="openingDate"
                  className="form-input"
                  value={formData.openingDate || ''}
                  onChange={handleChange}
                  disabled={isOpeningDateLocked}
                  readOnly={isOpeningDateLocked}
                  placeholder="--"
                  style={isOpeningDateLocked ? { backgroundColor: 'hsla(var(--text-primary) / 0.04)', cursor: 'not-allowed', opacity: 0.85 } : undefined}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  <InfoTooltip term="ryczalt" lang={formData.language || 'en'}>
                    {isPl ? 'Forma opodatkowania' : 'Tax Regime'}
                  </InfoTooltip>
                </label>
                <select
                  name="taxScheme"
                  className="form-input"
                  value={formData.taxScheme || ''}
                  onChange={handleChange}
                >
                  <option value="">--</option>
                  <option value="ryczalt">{isPl ? 'Ryczałt ewidencjonowany' : 'Lump-sum (Ryczałt)'}</option>
                  <option value="scale">{isPl ? 'Skala podatkowa (12% / 32%)' : 'Tax Scale (12% / 32%)'}</option>
                  <option value="flat">{isPl ? 'Podatek liniowy (19%)' : 'Flat Tax (19%)'}</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Status podatnika VAT' : 'VAT Payer Status'}</label>
                <select
                  name="vatStatus"
                  className="form-input"
                  value={formData.vatStatus || 'active'}
                  onChange={handleChange}
                >
                  <option value="active">{isPl ? 'Czynny podatnik VAT (Rozlicza JPK_V7)' : 'Active VAT Payer (Files JPK_V7)'}</option>
                  <option value="exempt">{isPl ? 'Zwolniony podmiotowo z VAT (Art. 113 ust. 1 do 240 tys. zł)' : 'VAT-Exempt (Art. 113 up to 240k PLN)'}</option>
                </select>
              </div>

              {formData.vatStatus === 'active' && (
                <div className="form-group">
                  <label className="form-label">{isPl ? 'Częstotliwość rozliczeń VAT' : 'VAT Settlement Frequency'}</label>
                  <select
                    name="vatFilingPeriod"
                    className="form-input"
                    value={formData.vatFilingPeriod || 'monthly'}
                    onChange={handleChange}
                  >
                    <option value="monthly">{isPl ? 'Miesięczny (JPK_V7M) — Domyślny' : 'Monthly (JPK_V7M) — Default'}</option>
                    <option value="quarterly">{isPl ? 'Kwartalny (JPK_V7K) — Dla małych podatników' : 'Quarterly (JPK_V7K) — Small Taxpayers'}</option>
                  </select>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.35rem', fontSize: '0.78rem', color: 'hsl(var(--text-muted))' }}>
                    <Lock size={12} style={{ color: 'hsl(var(--accent-primary))' }} />
                    <span>{isPl ? 'Ustawienie systemowe (zablokowane w widoku deklaracji)' : 'Master setting (locked in tax filings tab)'}</span>
                  </div>
                  {formData.vatFilingPeriod === 'quarterly' ? (
                    <div style={{ fontSize: '0.78rem', color: '#2563eb', marginTop: '0.35rem', lineHeight: 1.4, padding: '0.5rem 0.75rem', borderRadius: '6px', backgroundColor: 'hsla(var(--accent-info) / 0.08)', border: '1px solid hsla(var(--accent-info) / 0.2)' }}>
                      <strong>{isPl ? 'Zasady rozliczenia kwartalnego (JPK_V7K):' : 'Quarterly JPK_V7K Rules:'}</strong>
                      <ul style={{ margin: '0.25rem 0 0 1rem', padding: 0 }}>
                        <li>{isPl ? 'Miesiąc 1 i 2 kwartału: do MF wysyłana jest wyłącznie część ewidencyjna XML (zakupy i sprzedaż). Podatek do wpłaty wynosi 0 PLN.' : 'Months 1 & 2: only evidence XML sent. VAT to pay = 0 PLN.'}</li>
                        <li>{isPl ? 'Miesiąc 3 kwartału: wysyłana jest pełna deklaracja VAT-7K łącząca cały kwartał, z terminem płatności do 25. dnia.' : 'Month 3: full joint VAT-7K declaration aggregating all 3 months, payable by 25th.'}</li>
                        <li>{isPl ? 'Zgodnie z art. 99 ust. 5 ustawy o VAT, wybór trybu wiąże podatnika przez min. 12 miesięcy (4 kwartały).' : 'Per Art. 99 sec. 5 VAT Act, this choice binds the taxpayer for at least 12 months.'}</li>
                      </ul>
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.35rem', lineHeight: 1.4 }}>
                      {isPl
                        ? 'Domyślny tryb ustawowy (JPK_V7M): ewidencja i deklaracja wysyłane co miesiąc, podatek VAT płatny miesięcznie do 25. dnia następnego miesiąca.'
                        : 'Default statutory mode (JPK_V7M): both evidence and declaration submitted monthly, net VAT paid monthly by the 25th.'}
                    </div>
                  )}
                  {/* VAT-R Assistant Trigger Button */}
                  <div style={{ marginTop: '0.65rem', display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setShowVatRModal(true)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        fontSize: '0.8rem',
                        padding: '0.35rem 0.75rem',
                        fontWeight: 600,
                        backgroundColor: 'hsla(var(--accent-primary) / 0.08)',
                        border: '1px solid hsla(var(--accent-primary) / 0.25)',
                        color: 'hsl(var(--accent-primary))'
                      }}
                    >
                      <FileText size={13} />
                      <span>{isPl ? 'Asystent zmiany trybu VAT-R (2 min online)' : 'VAT-R Mode Change Assistant (2 mins online)'}</span>
                    </button>
                    {formData.vatFilingPeriodStartDate && (
                      <span style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))' }}>
                        {isPl ? `Obowiązuje od: ${formData.vatFilingPeriodStartDate}` : `Active since: ${formData.vatFilingPeriodStartDate}`}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {formData.taxScheme === 'ryczalt' && (
                <div className="form-group">
                  <label className="form-label">{isPl ? 'Domyślna stawka ryczałtu' : 'Default Lump-sum Rate'}</label>
                  <select
                    name="ryczaltRate"
                    className="form-input"
                    value={formData.ryczaltRate}
                    onChange={handleChange}
                  >
                    <option value={0.17}>17.0% (Free professions / wolne zawody)</option>
                    <option value={0.15}>15.0% (Consulting services / doradztwo)</option>
                    <option value={0.12}>12.0% (IT & Programming / oprogramowanie)</option>
                    <option value={0.085}>8.5% (General Services / usługi ogólne)</option>
                    <option value={0.055}>5.5% (Manufacturing / roboty budowlane)</option>
                    <option value={0.03}>3.0% (Trade & Gastronomy / handel)</option>
                  </select>
                </div>
              )}
            </div>

            <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {/* Live Automatic ZUS Stage & Opening-Date Assistant */}
              {formData.openingDate && (() => {
                const todayYmd = getWarsawDateParts(new Date()).ymd;
                const currentYear = new Date().getFullYear();
                const detectedScheme = getZusScheme(formData.openingDate, todayYmd, formData);
                const daysPriorYear = getActiveDaysInYear(formData.openingDate, currentYear - 1, formData);
                const openParts = String(formData.openingDate).split('-').map(Number);
                const [openY, openM, openD = 1] = openParts;
                const ulgaMonths = openD === 1 ? 6 : 7;
                // Inclusive last calendar month of each relief period (+ N - 1 months from opening month: P2-10)
                const ulgaEndDate = new Date(openY, openM - 1 + ulgaMonths - 1, 1);
                const prefEndDate = new Date(openY, openM - 1 + ulgaMonths + 24 - 1, 1);
                const fmtMonth = (d) => `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
                const schemeLabel = detectedScheme === 'start'
                  ? (isPl ? 'Ulga na Start (05 40 00 — 0 zł składek społecznych)' : 'Ulga na Start (code 05 40 00 — 0 PLN social ZUS)')
                  : detectedScheme === 'preferential'
                    ? (isPl ? 'Preferencyjny ZUS (05 70 00 — obniżona podstawa 1 441,80 zł)' : 'Preferential ZUS (code 05 70 00 — reduced base 1,441.80 PLN)')
                    : detectedScheme === 'maly_zus_plus'
                      ? (isPl ? 'Mały ZUS Plus (05 90 00 — od dochodu)' : 'Mały ZUS Plus (code 05 90 00 — income-based)')
                      : (isPl ? 'Standardowy Duży ZUS (05 10 00)' : 'Standard Full ZUS (code 05 10 00)');

                return (
                  <div style={{
                    padding: '0.45rem 0 0.45rem 0.75rem',
                    borderLeft: '3px solid hsl(var(--accent-info))',
                    fontSize: '0.82rem',
                    lineHeight: 1.45,
                    marginBottom: '0.5rem',
                    marginTop: '0.25rem'
                  }}>
                    <div style={{ fontWeight: 700, color: 'hsl(var(--accent-info))', marginBottom: '0.2rem' }}>
                      {isPl ? `Automatycznie wykryty etap ZUS (wg daty otwarcia ${formData.openingDate}):` : `Auto-detected ZUS Stage (from opening date ${formData.openingDate}):`}{' '}
                      <span style={{ color: 'hsl(var(--text-primary))' }}>{schemeLabel}</span>
                    </div>
                    <div style={{ color: 'hsl(var(--text-secondary))' }}>
                      {isPl
                        ? `• Ulga na Start do: ${fmtMonth(ulgaEndDate)} • Preferencyjny ZUS (24 mies.) do: ${fmtMonth(prefEndDate)} • Dni aktywności w ${currentYear - 1} r.: ${daysPriorYear} dni.`
                        : `• Ulga na Start until: ${fmtMonth(ulgaEndDate)} • Preferential ZUS (24 mo) until: ${fmtMonth(prefEndDate)} • Active days in ${currentYear - 1}: ${daysPriorYear} days.`}
                    </div>
                  </div>
                );
              })()}

              {/* Business Suspension / Pause Periods (CEIDG Zawieszenie) */}
              <div style={{
                padding: '0.65rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid hsla(var(--border-subtle) / 0.6)',
                backgroundColor: 'hsla(var(--bg-secondary) / 0.35)',
                fontSize: '0.82rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                    {isPl ? 'Okresy zawieszenia działalności (CEIDG / przerwy)' : 'Business Suspension / Pause Periods (CEIDG)'}
                    {formData.ceidgStatus ? ` — ${formData.ceidgStatus}` : ''}
                  </span>
                </div>
                <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.76rem', marginBottom: '0.45rem' }}>
                  {isPl
                    ? 'Pełne miesiące kalendarzowe zawieszenia: 0 zł ZUS i brak ZUS DRA. Uwaga: zawieszenie nie przedłuża 6-mies. Ulgi na Start ani 24-mies. Preferencyjnego ZUS, ale zmniejsza dni aktywności do Małego ZUS Plus (min. 60 dni w roku ubiegłym).'
                    : 'Full calendar months paused: 0 PLN ZUS & no ZUS DRA. Note: pausing does not extend the 6-month Ulga na Start or 24-month Preferential ZUS clock, but reduces active days for Mały ZUS Plus (min. 60 days in prior year).'}
                </div>
                {Array.isArray(formData.suspensionPeriods) && formData.suspensionPeriods.map((sp, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.35rem', flexWrap: 'wrap' }}>
                    <input
                      type="date"
                      value={sp?.start || ''}
                      onChange={(e) => {
                        const next = [...formData.suspensionPeriods];
                        next[idx] = { ...next[idx], start: e.target.value };
                        setFormData(prev => ({ ...prev, suspensionPeriods: next }));
                      }}
                      aria-label={isPl ? 'Data zawieszenia od' : 'Pause start date'}
                      style={{ padding: '0.25rem 0.45rem', fontSize: '0.8rem' }}
                    />
                    <span>→</span>
                    <input
                      type="date"
                      value={sp?.end || ''}
                      onChange={(e) => {
                        const next = [...formData.suspensionPeriods];
                        next[idx] = { ...next[idx], end: e.target.value };
                        setFormData(prev => ({ ...prev, suspensionPeriods: next }));
                      }}
                      aria-label={isPl ? 'Data wznowienia / końca zawieszenia' : 'Pause end date'}
                      style={{ padding: '0.25rem 0.45rem', fontSize: '0.8rem' }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem', color: 'hsl(var(--accent-danger))' }}
                      onClick={() => {
                        const next = formData.suspensionPeriods.filter((_, i) => i !== idx);
                        setFormData(prev => ({ ...prev, suspensionPeriods: next }));
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  name="sicknessOptIn"
                  checked={Boolean(formData.sicknessOptIn)}
                  onChange={handleChange}
                  style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                />
                <span>{isPl ? 'Dobrowolne ubezpieczenie chorobowe ZUS (2.45%)' : 'Opt-in to optional ZUS sickness insurance (2.45%)'}</span>
              </label>

              <SickLeaveEzlaSection
                formData={formData}
                setFormData={setFormData}
                isPl={isPl}
                activeUser={formData.username || localStorage.getItem('username') || ''}
                onImportedPeriods={(nextPeriods) => {
                  if (typeof onSaveSettings === 'function') {
                    onSaveSettings({ ...formData, sickLeavePeriods: nextPeriods });
                  }
                }}
              />

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  name="socialExempt"
                  checked={Boolean(formData.socialExempt)}
                  onChange={handleChange}
                  style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                />
                <InfoTooltip term="uop" lang={formData.language || 'en'}>
                  {isPl ? 'Zwolnienie ze składek społecznych ZUS (zatrudnienie na etacie UoP)' : 'Exempt from Social ZUS (employed elsewhere / UoP contract)'}
                </InfoTooltip>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  name="kasowyPit"
                  checked={Boolean(formData.kasowyPit)}
                  onChange={handleChange}
                  style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                />
                <span>
                  {isPl
                    ? 'Metoda kasowa PIT (Kasowy PIT — limit do 2 000 000 zł; przychód i koszt dopiero po opłaceniu faktury)'
                    : 'Cash-Basis PIT (Kasowy PIT — 2M PLN limit; revenue & costs recognized only when invoice is paid)'}
                </span>
              </label>

              {(() => {
                const currentYear = new Date().getFullYear();
                const daysPriorYear = getActiveDaysInYear(formData.openingDate, currentYear - 1);
                const todayScheme = getZusScheme(formData.openingDate, getWarsawDateParts(new Date()).ymd, { ...formData, malyZusPlus: false });
                const inUlgaOrPref = todayScheme === 'start' || todayScheme === 'preferential';
                const notEnoughDaysPrior = Boolean(formData.openingDate && daysPriorYear < 60);

                return (
                  <>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        name="malyZusPlus"
                        checked={Boolean(formData.malyZusPlus)}
                        onChange={handleChange}
                        style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                      />
                      <span>
                        {isPl
                          ? 'Mały ZUS Plus (kod 05 90 00 — po 30 mies. ulg, wymaga min. 60 dni działalności w poprzednim roku)'
                          : 'Mały ZUS Plus (code 05 90 00 — after 30 months of startup reliefs, requires ≥ 60 active days in prior year)'}
                      </span>
                    </label>

                    {formData.malyZusPlus && (inUlgaOrPref || notEnoughDaysPrior) && (
                      <div style={{ fontSize: '0.77rem', color: 'hsl(var(--accent-warning))', paddingLeft: '1.6rem' }}>
                        {inUlgaOrPref
                          ? (isPl
                            ? 'ℹ️ Twoja firma nadal korzysta z Ulgi na Start / Preferencyjnego ZUS (pierwsze 30 miesięcy). System automatycznie naliczy niższą ulgę, a Mały ZUS Plus włączy dopiero po zakończeniu 24 miesięcy Preferencyjnego ZUS.'
                            : 'ℹ️ Your company is still in its first 30 months (Ulga na Start / Preferential ZUS). The system automatically applies your lower startup relief first and only activates Mały ZUS Plus after Preferential ZUS ends.')
                          : (isPl
                            ? `ℹ️ W poprzednim roku (${currentYear - 1}) firma działała ${daysPriorYear} dni (wymagane min. 60 dni wg Art. 18c ustawy o sus).`
                            : `ℹ️ In the prior year (${currentYear - 1}) your company operated for ${daysPriorYear} days (minimum 60 days required by Art. 18c).`)}
                      </div>
                    )}

                    {formData.malyZusPlus && (
                      <div className="form-group" style={{ marginTop: '0.25rem', maxWidth: '380px', paddingLeft: '1.6rem' }}>
                        <label className="form-label">
                          {isPl ? 'Roczny dochód z poprzedniego roku dla Mały ZUS Plus (PLN)' : 'Prior-Year Annual Income for Mały ZUS Plus (PLN)'}
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          name="priorYearIncome"
                          className="form-input"
                          value={formData.priorYearIncome ?? ''}
                          onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang: formData.language || 'en', onReject: (msg) => toast.warning(msg) })}
                          onChange={handleChange}
                          placeholder="e.g. 60000"
                        />
                        <label className="form-label" style={{ marginTop: '0.5rem' }}>
                          {isPl ? 'Miesiąc rozpoczęcia Mały ZUS Plus (limit 36 mies. w 60)' : 'Mały ZUS Plus start month (36-in-60 month limit)'}
                        </label>
                        <input
                          type="month"
                          name="malyZusPlusStartDate"
                          className="form-input"
                          value={formData.malyZusPlusStartDate || ''}
                          onChange={handleChange}
                        />
                      </div>
                    )}
                  </>
                );
              })()}

              {/* Optional Company Car Checkbox — keeps Car VAT/KPiR & CO₂ settings hidden unless checked */}
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem', cursor: 'pointer', marginTop: '0.15rem' }}>
                <input
                  type="checkbox"
                  name="hasCompanyCar"
                  checked={Boolean(formData.hasCompanyCar)}
                  onChange={handleChange}
                  style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                />
                <span>
                  {isPl
                    ? 'Rozliczam samochód w firmie (włącz reguły 50%/100% VAT, 75% KUP i limity CO₂)'
                    : 'I use a car in my business (enable 50%/100% VAT, 75% KPiR cost & CO₂ limits)'}
                </span>
              </label>

              {formData.hasCompanyCar && (
                <div className="settings-form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid hsla(var(--text-primary) / 0.06)' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">
                      {isPl ? 'Rozliczanie samochodu w firmie (VAT / KUP)' : 'Company Car Tax Mode (VAT / KPiR)'}
                    </label>
                    <select
                      name="carUsageDefault"
                      className="form-input"
                      value={formData.carUsageDefault || 'mixed'}
                      onChange={handleChange}
                      style={{ fontSize: '0.84rem' }}
                    >
                      <option value="private_20">{isPl ? 'Samochód prywatny w firmie (50% VAT / 20% KUP — art. 23 ust. 1 pkt 46)' : 'Private Car in Business (50% VAT / 20% KPiR Cost)'}</option>
                      <option value="mixed">{isPl ? 'Samochód firmowy / leasing — mieszany (50% VAT / 75% KUP)' : 'Company Car / Lease — Mixed Use (50% VAT / 75% KPiR Cost)'}</option>
                      <option value="business_100">{isPl ? '100% działalność (100% VAT / 100% KUP — VAT-26 + kilometrówka)' : '100% Business (100% VAT / 100% KPiR — VAT-26 + Mileage Log)'}</option>
                    </select>
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label">
                      {isPl ? 'Limit CO₂ samochodu (Leasing / Amortyzacja)' : 'Car CO₂ Limit (Leasing / Depreciation)'}
                    </label>
                    <select
                      name="carCo2Tier"
                      className="form-input"
                      value={formData.carCo2Tier || 'ice_100k'}
                      onChange={handleChange}
                      style={{ fontSize: '0.84rem' }}
                    >
                      <option value="ice_100k">{isPl ? '100 000 zł (Spalinowy / Hybryda ≥ 50g/km CO₂ od 2026)' : '100,000 PLN (ICE / Hybrid ≥ 50g/km CO₂ from 2026)'}</option>
                      <option value="phev_150k">{isPl ? '150 000 zł (Niskoemisyjny < 50g/km CO₂)' : '150,000 PLN (Low-emission PHEV < 50g/km CO₂)'}</option>
                      <option value="ev_225k">{isPl ? '225 000 zł (Elektryczny EV / Wodór 0g/km CO₂)' : '225,000 PLN (Zero-emission EV / Hydrogen 0g/km CO₂)'}</option>
                    </select>
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" htmlFor="carValuePln">
                      {isPl ? 'Wartość samochodu (zł)' : 'Car value (PLN)'}
                    </label>
                    <input
                      id="carValuePln"
                      name="carValuePln"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="1000"
                      className="form-input"
                      value={formData.carValuePln ?? ''}
                      onChange={handleChange}
                      style={{ fontSize: '0.84rem' }}
                    />
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', marginTop: '0.3rem' }}>
                      {isPl
                        ? 'Bez tej kwoty limit nie zadziała. Gdy wartość przekracza limit, rata leasingu, amortyzacja i AC są zaliczane do kosztów proporcjonalnie.'
                        : 'Without it the limit is not applied. When the value is above the limit, lease instalments, depreciation and AC insurance are deducted in proportion.'}
                    </div>
                    {(formData.carCo2Tier || 'ice_100k') === 'ice_100k' && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', cursor: 'pointer', marginTop: '0.5rem' }}>
                        <input
                          type="checkbox"
                          name="carInRegisterBefore2026"
                          checked={Boolean(formData.carInRegisterBefore2026)}
                          onChange={handleChange}
                          style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                        />
                        <span>
                          {isPl
                            ? 'Samochód własny, w ewidencji środków trwałych przed 2026 r. (limit amortyzacji 150 000 zł)'
                            : 'Owned car, in the fixed-asset register before 2026 (depreciation limit 150,000 PLN)'}
                        </span>
                      </label>
                    )}
                  </div>
                </div>
              )}

              {(() => {
                const ikzeElig = getIkzeEligibility(formData, LIMITS_YEAR);
                const activeIkzeCap = ikzeElig.limit;
                const eligReasonLabel = (() => {
                  switch (ikzeElig.reason) {
                    case 'pkd_non_agricultural':
                      return isPl
                        ? `Wykryto pozarolniczą działalność (PKD ${ikzeElig.detectedPkd}) — wyższy limit 1,8×`
                        : `Detected non-agricultural business (PKD ${ikzeElig.detectedPkd}) — higher 1.8× cap`;
                    case 'pkd_agricultural_only':
                      return isPl
                        ? `Wykryto wyłącznie PKD rolnicze (${ikzeElig.detectedPkd}) — limit standardowy 1,2×`
                        : `Detected agricultural-only PKD (${ikzeElig.detectedPkd}) — standard 1.2× cap`;
                    case 'suspended_full_year':
                      return isPl
                        ? 'Działalność zawieszona przez cały rok — limit standardowy 1,2×'
                        : 'Business suspended all year — standard 1.2× cap';
                    case 'not_opened_in_year':
                      return isPl
                        ? 'Działalność otwarta po roku podatkowym — limit standardowy 1,2×'
                        : 'Business not yet opened in tax year — standard 1.2× cap';
                    case 'override_non_agricultural':
                      return isPl ? 'Ustawiono ręcznie: pozarolnicza działalność (1,8×)' : 'Manually set: non-agricultural business (1.8×)';
                    case 'override_standard':
                      return isPl ? 'Ustawiono ręcznie: standardowy / rolniczy (1,2×)' : 'Manually set: standard / agricultural (1.2×)';
                    default:
                      return isPl ? 'Aktywna JDG w CEIDG (pozarolnicza) — wyższy limit 1,8×' : 'Active CEIDG JDG (non-agricultural) — higher 1.8× cap';
                  }
                })();

                return (
                  <div
                    id="settings-ikze-ike-section"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.75rem',
                      borderRadius: '10px',
                      padding: '0.5rem 0.65rem',
                      margin: '-0.5rem -0.65rem',
                      transition: 'box-shadow 0.4s ease, background-color 0.4s ease'
                    }}
                  >
                  {[
                    {
                      id: 'ikze',
                      enabledField: 'ikzeEnabled',
                      checkboxLabel: isPl
                        ? `Wpłacam na IKZE (odliczenie od PIT-36 / PIT-36L / PIT-28; Twój limit ${LIMITS_YEAR}: ${activeIkzeCap.toLocaleString('pl-PL')} PLN)`
                        : `I contribute to IKZE (deductible in annual PIT-36 / PIT-36L / PIT-28; your ${LIMITS_YEAR} limit: ${activeIkzeCap.toLocaleString('en-US')} PLN)`
                    },
                    {
                      id: 'ike',
                      enabledField: 'ikeEnabled',
                      checkboxLabel: isPl
                        ? `Wpłacam na IKE (0% podatku Belki na emeryturze, bez odliczenia od bieżącego PIT; limit ${LIMITS.year}: ${LIMITS.ikeLimit.toLocaleString('pl-PL')} PLN)`
                        : `I contribute to IKE (0% Belka capital gains tax at retirement; ${LIMITS.year} limit: ${LIMITS.ikeLimit.toLocaleString('en-US')} PLN)`
                    }
                  ].map((acct) => (
                    <label key={acct.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', cursor: 'pointer', fontSize: '0.88rem', color: 'hsl(var(--text-primary))', lineHeight: 1.4 }}>
                      <input
                        type="checkbox"
                        name={acct.enabledField}
                        checked={Boolean(formData[acct.enabledField])}
                        onChange={handleChange}
                        style={{ width: '18px', height: '18px', minWidth: '18px', flexShrink: 0, marginTop: '2px', accentColor: 'hsl(var(--accent-primary))' }}
                      />
                      <span>{acct.checkboxLabel}</span>
                    </label>
                  ))}

                  {formData.ikzeEnabled && (
                    <div style={{
                      marginLeft: '1.75rem',
                      padding: '0.7rem 0.85rem',
                      borderRadius: '8px',
                      backgroundColor: 'hsla(var(--text-primary) / 0.03)',
                      border: '1px solid hsla(var(--text-primary) / 0.1)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.5rem'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem' }}>
                        <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'hsl(var(--text-primary))' }}>
                          {isPl ? 'Kategoria limitu IKZE (art. 13a ust. 1a ustawy o IKE/IKZE):' : 'IKZE Limit Category (Art. 13a(1a) IKE/IKZE Act):'}
                        </span>
                        <span style={{
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          padding: '0.14rem 0.55rem',
                          borderRadius: '999px',
                          backgroundColor: ikzeElig.isNonAgricultural ? 'hsla(var(--accent-success) / 0.15)' : 'hsla(38, 92%, 50%, 0.15)',
                          color: ikzeElig.isNonAgricultural ? 'hsl(var(--accent-success))' : 'hsl(38, 92%, 50%)'
                        }}>
                          {ikzeElig.isNonAgricultural
                            ? (isPl ? `Pozarolnicza JDG · ${activeIkzeCap.toLocaleString('pl-PL')} PLN` : `Non-agricultural JDG · ${activeIkzeCap.toLocaleString('en-US')} PLN`)
                            : (isPl ? `Standard / Rolnicza · ${activeIkzeCap.toLocaleString('pl-PL')} PLN` : `Standard / Agricultural · ${activeIkzeCap.toLocaleString('en-US')} PLN`)}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))' }}>{eligReasonLabel}</div>
                      <select
                        name="ikzeActivityType"
                        value={formData.ikzeActivityType || 'auto'}
                        onChange={handleChange}
                        className="form-input"
                        style={{ maxWidth: '420px', fontSize: '0.8rem', minHeight: '36px' }}
                      >
                        <option value="auto">
                          {isPl ? 'Wykrywaj automatycznie z CEIDG / PKD (Zalecane)' : 'Auto-detect from CEIDG / PKD (Recommended)'}
                        </option>
                        <option value="non_agricultural">
                          {isPl
                            ? `Pozarolnicza działalność gospodarcza — ${LIMITS.ikzeJdgLimit.toLocaleString('pl-PL')} PLN (1,8×)`
                            : `Non-agricultural business (JDG) — ${LIMITS.ikzeJdgLimit.toLocaleString('en-US')} PLN (1.8×)`}
                        </option>
                        <option value="standard">
                          {isPl
                            ? `Standardowy / działalność rolnicza (KRUS) — ${LIMITS.ikzeStandardLimit.toLocaleString('pl-PL')} PLN (1,2×)`
                            : `Standard / agricultural activity (KRUS) — ${LIMITS.ikzeStandardLimit.toLocaleString('en-US')} PLN (1.2×)`}
                        </option>
                      </select>
                    </div>
                  )}

                  {(formData.ikzeEnabled || formData.ikeEnabled) && (
                    <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', paddingLeft: '1.75rem' }}>
                      {isPl
                        ? 'Miesięczne wpłaty i prognozę 30+ lat rejestrujesz w zakładce Optymalizator Podatkowy → IKE & IKZE (Prognoza 30+ lat).'
                        : 'Log monthly deposits & view 30+ yr projections in Tax & Wealth Planner → IKE & IKZE Wealth (30+ Yrs).'}
                    </div>
                  )}
                  </div>
                );
              })()}

              {(() => {
                const now = new Date();
                const currentYear = now.getFullYear();
                const currentMonthNum = now.getMonth() + 1; // 1..12
                const nextYear = currentYear + 1;

                const monthsMeta = [
                  { id: '01', pl: 'Styczeń', en: 'January' },
                  { id: '02', pl: 'Luty', en: 'February' },
                  { id: '03', pl: 'Marzec', en: 'March' },
                  { id: '04', pl: 'Kwiecień', en: 'April' },
                  { id: '05', pl: 'Maj', en: 'May' },
                  { id: '06', pl: 'Czerwiec', en: 'June' },
                  { id: '07', pl: 'Lipiec', en: 'July' },
                  { id: '08', pl: 'Sierpień', en: 'August' },
                  { id: '09', pl: 'Wrzesień', en: 'September' },
                  { id: '10', pl: 'Październik', en: 'October' },
                  { id: '11', pl: 'Listopad', en: 'November' },
                  { id: '12', pl: 'Grudzień', en: 'December' }
                ];

                const getMonthName = (mNum) => {
                  const found = monthsMeta[mNum - 1];
                  return found ? (isPl ? found.pl : found.en) : '';
                };

                // Immediately next calendar month is the ONLY month whose RWS window is open right now
                const openTargetYear = currentMonthNum === 12 ? nextYear : currentYear;
                const openTargetMonthNum = currentMonthNum === 12 ? 1 : currentMonthNum + 1;
                const openTargetMonthId = String(openTargetMonthNum).padStart(2, '0');
                const openTargetValue = `${openTargetYear}-${openTargetMonthId}`;
                const openTargetLabel = `${openTargetMonthId} - ${getMonthName(openTargetMonthNum)} ${openTargetYear}`;

                const rawSelectedAll = String(formData.wakacjeSkladkoweMonth || '').trim();
                const savedHolidayTokens = rawSelectedAll
                  .split(',')
                  .map(s => s.trim())
                  .filter(Boolean)
                  .map(tok => (/^\d{2}$/.test(tok) ? `${currentYear}-${tok}` : tok))
                  .filter(tok => /^\d{4}-\d{2}$/.test(tok))
                  .sort();
                // Inspect most recently added / active token for the RWS guide below
                const rawSelected = savedHolidayTokens.find(t => t.startsWith(`${openTargetYear}-`))
                  || savedHolidayTokens[savedHolidayTokens.length - 1]
                  || '';
                let selYear = currentYear;
                let selMonthNum = 0;
                if (rawSelected) {
                  const [yP, mP] = rawSelected.split('-');
                  selYear = parseInt(yP, 10) || currentYear;
                  selMonthNum = parseInt(mP, 10) || 0;
                }

                const setHolidayForYear = (newVal) => {
                  if (!newVal) return;
                  const normalized = /^\d{2}$/.test(newVal) ? `${currentYear}-${newVal}` : newVal;
                  const targetYr = normalized.split('-')[0];
                  // Keep 1 chosen month per calendar year (e.g. 2026-12 AND 2027-01 preserved together!)
                  const others = savedHolidayTokens.filter(t => !t.startsWith(`${targetYr}-`));
                  const updatedList = [...others, normalized].sort();
                  setFormData(prev => ({ ...prev, wakacjeSkladkoweMonth: updatedList.join(', ') }));
                };

                const removeHolidayToken = (tokToRemove) => {
                  const remaining = savedHolidayTokens.filter(t => t !== tokToRemove);
                  setFormData(prev => ({ ...prev, wakacjeSkladkoweMonth: remaining.join(', ') }));
                };

                // RWS filing month is strictly 1 calendar month before (selYear, selMonthNum)
                const rwsFilingYear = selMonthNum === 1 ? selYear - 1 : selYear;
                const rwsFilingMonthNum = selMonthNum === 1 ? 12 : selMonthNum - 1;
                const rwsFilingMonthName = getMonthName(rwsFilingMonthNum);
                const selMonthName = getMonthName(selMonthNum);
                const currentMonthName = getMonthName(currentMonthNum);

                // Compare selected (selYear, selMonthNum) against openTarget (openTargetYear, openTargetMonthNum)
                const selTotalMonths = selYear * 12 + selMonthNum;
                const openTotalMonths = openTargetYear * 12 + openTargetMonthNum;

                const isWindowOpenNow = selMonthNum > 0 && selTotalMonths === openTotalMonths;
                const isPastDeadline = selMonthNum > 0 && selTotalMonths < openTotalMonths;
                const isFutureWindow = selMonthNum > 0 && selTotalMonths > openTotalMonths;

                // Check ZUS scheme during selected holiday month (e.g. Ulga na Start or Preferential or Mały ZUS Plus)
                const selDateMid = selMonthNum > 0 ? `${selYear}-${String(selMonthNum).padStart(2, '0')}-15` : '';
                const selMonthScheme = selDateMid && formData.openingDate
                  ? getZusScheme(formData.openingDate, selDateMid, formData)
                  : 'standard';
                const isBeforeOpening = selDateMid && formData.openingDate && `${selYear}-${String(selMonthNum).padStart(2, '0')}-31` < formData.openingDate;
                const rcaHolidayCode = selMonthScheme === 'maly_zus_plus'
                  ? '05 94 00'
                  : (selMonthScheme === 'preferential' ? '05 74 00' : '05 14 00');

                return (
                  <div className="form-group" style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid hsla(var(--text-primary) / 0.08)' }}>
                    <label className="form-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.35rem' }}>
                      <InfoTooltip term="rws" lang={formData.language || 'en'}>
                        <span style={{ fontWeight: 600 }}>
                          {isPl ? 'Wakacje składkowe ZUS (1 wybrany miesiąc w roku)' : 'ZUS Contribution Holiday (1 chosen month per calendar year)'}
                        </span>
                      </InfoTooltip>
                      <InfoTooltip term="rws" lang={formData.language || 'en'}>
                        <span style={{ fontSize: '0.72rem', color: 'hsl(var(--accent-primary))', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                          {isPl ? 'Wniosek RWS w PUE ZUS (Najedź po instrukcję)' : 'Requires RWS in PUE ZUS (Hover for guide)'}
                        </span>
                      </InfoTooltip>
                    </label>
                    <select
                      name="wakacjeSkladkoweMonthSelect"
                      className="form-input"
                      value={rawSelected}
                      onChange={(e) => {
                        if (!e.target.value) {
                          setFormData(prev => ({ ...prev, wakacjeSkladkoweMonth: '' }));
                        } else {
                          setHolidayForYear(e.target.value);
                        }
                      }}
                      style={{ fontSize: '0.86rem' }}
                    >
                      <option value="">{isPl ? '-- Dodaj / wybierz miesiąc wakacji składkowych (1 na rok) --' : '-- Select / add ZUS holiday month (1 per calendar year) --'}</option>
                      {Array.from({ length: 12 }, (_, offset) => {
                        const totalM = openTotalMonths + offset;
                        const y = Math.floor((totalM - 1) / 12);
                        const mNum = ((totalM - 1) % 12) + 1;
                        const mId = String(mNum).padStart(2, '0');
                        const mMeta = monthsMeta[mNum - 1];
                        const isOpen = offset === 0;
                        const prevMName = getMonthName(mNum === 1 ? 12 : mNum - 1);
                        const prevMYear = mNum === 1 ? y - 1 : y;
                        const canonicalVal = `${y}-${mId}`;
                        const alreadySaved = savedHolidayTokens.includes(canonicalVal);
                        const statusSuffix = isOpen
                          ? (isPl ? ` — OKNO RWS OTWARTE TERAZ (w: ${currentMonthName})!` : ` — RWS WINDOW OPEN NOW (in ${currentMonthName})!`)
                          : (isPl ? ` (złóż RWS w: ${prevMName} ${prevMYear})` : ` (file RWS in ${prevMName} ${prevMYear})`);
                        return (
                          <option key={canonicalVal} value={canonicalVal}>
                            {`${alreadySaved ? '✓ ' : ''}${mId} - ${isPl ? mMeta.pl : mMeta.en} ${y}${statusSuffix}`}
                          </option>
                        );
                      })}
                      {/* Months whose RWS window has closed: only for recording an application already filed
                          (e.g. with a previous accountant before joining). One month per calendar year still applies. */}
                      <optgroup label={isPl ? 'RWS już złożony wcześniej (np. u poprzedniej księgowej) — tylko zapis' : 'RWS already filed earlier (e.g. with a previous accountant) — record only'}>
                        {Array.from({ length: 12 }, (_, i) => {
                          const totalM = openTotalMonths - 1 - i;
                          const y = Math.floor((totalM - 1) / 12);
                          const mNum = ((totalM - 1) % 12) + 1;
                          const mId = String(mNum).padStart(2, '0');
                          const canonicalVal = `${y}-${mId}`;
                          const prevMName = getMonthName(mNum === 1 ? 12 : mNum - 1);
                          const prevMYear = mNum === 1 ? y - 1 : y;
                          return (
                            <option key={`filed-${canonicalVal}`} value={canonicalVal}>
                              {`${savedHolidayTokens.includes(canonicalVal) ? '✓ ' : ''}${mId} - ${getMonthName(mNum)} ${y} ${isPl ? `(RWS złożony w: ${prevMName} ${prevMYear})` : `(RWS filed in ${prevMName} ${prevMYear})`}`}
                            </option>
                          );
                        })}
                      </optgroup>
                      {isPastDeadline && selMonthNum > 0 && selTotalMonths < openTotalMonths - 12 && (
                        <option value={rawSelected}>
                          {`✓ ${String(selMonthNum).padStart(2, '0')} - ${selMonthName} ${selYear} (${isPl ? 'zapisany z wcześniejszego okresu' : 'saved from earlier period'})`}
                        </option>
                      )}
                    </select>

                    {savedHolidayTokens.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.55rem' }}>
                        {savedHolidayTokens.map(tok => {
                          const [tYr, tMo] = tok.split('-');
                          const tMoNum = parseInt(tMo, 10) || 1;
                          return (
                            <span
                              key={tok}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.4rem',
                                padding: '0.22rem 0.6rem',
                                borderRadius: '999px',
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                backgroundColor: 'hsla(var(--accent-success) / 0.15)',
                                color: 'hsl(var(--accent-success))',
                                border: '1px solid hsla(var(--accent-success) / 0.35)'
                              }}
                            >
                              <span>✓ {tYr}: {getMonthName(tMoNum)} ({tok})</span>
                              <button
                                type="button"
                                onClick={() => removeHolidayToken(tok)}
                                title={isPl ? `Usuń wakacje składkowe dla roku ${tYr}` : `Remove ZUS holiday for ${tYr}`}
                                style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, fontWeight: 800, lineHeight: 1 }}
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {selMonthNum > 0 && (
                      <div style={{ marginTop: '0.65rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {/* Statutory Deadline Validation Banner */}
                        {isPastDeadline && (
                          <div style={{ padding: '0.65rem 0.8rem', borderRadius: '6px', backgroundColor: 'hsla(38, 92%, 50%, 0.12)', border: '1px solid hsla(38, 92%, 50%, 0.35)', fontSize: '0.76rem', lineHeight: 1.45, color: 'hsl(var(--text-primary))' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                              <strong style={{ color: 'hsl(var(--accent-warning))' }}>
                                {isPl
                                  ? `Zapisano ${selMonthName} ${selYear} jako wakacje składkowe z wnioskiem RWS złożonym wcześniej (w: ${rwsFilingMonthName} ${rwsFilingYear})`
                                  : `${selMonthName} ${selYear} recorded as a contribution holiday with RWS filed earlier (in ${rwsFilingMonthName} ${rwsFilingYear})`}
                              </strong>
                              <button
                                type="button"
                                onClick={() => setFormData(prev => ({ ...prev, wakacjeSkladkoweMonth: openTargetValue }))}
                                style={{
                                  padding: '0.22rem 0.6rem',
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  borderRadius: '5px',
                                  border: '1px solid hsla(var(--accent-primary) / 0.5)',
                                  backgroundColor: 'hsla(var(--accent-primary) / 0.15)',
                                  color: 'hsl(var(--accent-primary))',
                                  cursor: 'pointer'
                                }}
                              >
                                {isPl ? `Przełącz na ${openTargetLabel}` : `Switch to ${openTargetLabel}`}
                              </button>
                            </div>
                            <div style={{ marginTop: '0.3rem', color: 'hsl(var(--text-secondary))' }}>
                              {isPl
                                ? `W miesiącu ${currentMonthName} ZUS przyjmuje wnioski RWS wyłącznie na ${getMonthName(openTargetMonthNum)} ${openTargetYear} (lub w kolejnych miesiącach na rok ${nextYear}). Zostaw ${selMonthName} ${selYear} wybrany TYLKO wtedy, gdy złożyłeś już wniosek RWS w PUE ZUS w miesiącu ${rwsFilingMonthName} ${rwsFilingYear}.`
                                : `In ${currentMonthName}, ZUS only accepts new RWS applications for ${getMonthName(openTargetMonthNum)} ${openTargetYear} (or in subsequent months for ${nextYear}). Keep ${selMonthName} ${selYear} selected ONLY if you already submitted RWS on PUE ZUS during ${rwsFilingMonthName} ${rwsFilingYear}.`}
                            </div>
                          </div>
                        )}

                        {isWindowOpenNow && (
                          <div style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', backgroundColor: 'hsla(142, 71%, 45%, 0.12)', border: '1px solid hsla(142, 71%, 45%, 0.35)', fontSize: '0.76rem', lineHeight: 1.45 }}>
                            <strong style={{ color: '#22c55e' }}>
                              {isPl
                                ? `Okno na złożenie wniosku RWS na ${selMonthName} ${selYear} jest OTWARTE TERAZ (do końca miesiąca ${currentMonthName} ${currentYear})!`
                                : `RWS filing window for ${selMonthName} ${selYear} is OPEN NOW (submit on PUE ZUS before the end of ${currentMonthName} ${currentYear})!`}
                            </strong>
                          </div>
                        )}

                        {isFutureWindow && (
                          <div style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', backgroundColor: 'hsla(217, 91%, 60%, 0.12)', border: '1px solid hsla(217, 91%, 60%, 0.35)', fontSize: '0.76rem', lineHeight: 1.45 }}>
                            <strong style={{ color: 'hsl(var(--accent-info))' }}>
                              {isPl
                                ? `Zaplanowano na ${selMonthName} ${selYear}: Wniosek RWS musisz wysłać w PUE ZUS w miesiącu ${rwsFilingMonthName} ${rwsFilingYear}.`
                                : `Planned for ${selMonthName} ${selYear}: You must submit RWS on PUE ZUS during ${rwsFilingMonthName} ${rwsFilingYear} (the month immediately prior).`}
                            </strong>
                            <div style={{ marginTop: '0.2rem', color: 'hsl(var(--text-secondary))' }}>
                              {isPl
                                ? 'Uwaga: ZUS odrzuca wnioski RWS złożone wcześniej niż 1 miesiąc przed wybranym miesiącem wakacji.'
                                : 'Note: ZUS automatically rejects RWS applications submitted more than 1 month in advance.'}
                            </div>
                          </div>
                        )}

                        {/* Ulga na Start / Opening Date Check */}
                        {isBeforeOpening && (
                          <div style={{ padding: '0.55rem 0.75rem', borderRadius: '6px', backgroundColor: 'hsla(0, 84%, 60%, 0.12)', border: '1px solid hsla(0, 84%, 60%, 0.35)', fontSize: '0.75rem', color: '#ef4444' }}>
                            {isPl
                              ? ` Wybrany miesiąc (${selMonthName} ${selYear}) przypada przed datą rozpoczęcia działalności (${formData.openingDate}).`
                              : ` Selected month (${selMonthName} ${selYear}) is prior to your JDG opening date (${formData.openingDate}).`}
                          </div>
                        )}

                        {!isBeforeOpening && selMonthScheme === 'start' && (
                          <div style={{ padding: '0.55rem 0.75rem', borderRadius: '6px', backgroundColor: 'hsla(38, 92%, 50%, 0.12)', border: '1px solid hsla(38, 92%, 50%, 0.35)', fontSize: '0.75rem', color: 'hsl(var(--text-secondary))' }}>
                            <strong style={{ color: '#f59e0b' }}>
                              {isPl ? 'Wskazówka (Ulga na Start): ' : 'Tip (Ulga na Start): '}
                            </strong>
                            {isPl
                              ? `W miesiącu ${selMonthName} ${selYear} korzystasz jeszcze z Ulgi na Start (05 40 00), więc Twoje składki społeczne już wynoszą 0 zł (wakacje składkowe nie zwalniają ze składki zdrowotnej). Lepiej wybrać miesiąc po przejściu na ZUS Preferencyjny (05 70 00).`
                              : `In ${selMonthName} ${selYear} you are still on Ulga na Start (05 40 00) where social ZUS is already 0 PLN (and health insurance is never exempted). Consider picking a month after you transition to Preferential ZUS (05 70 00).`}
                          </div>
                        )}

                        {/* Step-by-Step RWS Filing Assistant */}
                        <div style={{ padding: '0.65rem 0.8rem', borderRadius: '6px', backgroundColor: 'hsla(var(--bg-secondary) / 0.6)', border: '1px solid hsla(var(--border-color) / 0.6)', fontSize: '0.75rem', lineHeight: 1.5, color: 'hsl(var(--text-secondary))' }}>
                          <div style={{ fontWeight: 700, color: 'hsl(var(--text-primary))', marginBottom: '0.25rem' }}>
                            {isPl
                              ? `Instrukcja krok po kroku: Jak złożyć wniosek RWS na ${selMonthName} ${selYear} w PUE ZUS (eZUS)`
                              : `Step-by-Step Guide: How to file RWS for ${selMonthName} ${selYear} in PUE ZUS (eZUS)`}
                          </div>
                          <ol style={{ margin: 0, paddingLeft: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                            <li>
                              {isPl
                                ? <>Zaloguj się do <strong>PUE ZUS (eZUS)</strong> w miesiącu <strong>{rwsFilingMonthName} {rwsFilingYear}</strong> i przejdź do zakładki <strong>Płatnik</strong>.</>
                                : <>Log in to <strong>PUE ZUS (eZUS)</strong> during <strong>{rwsFilingMonthName} {rwsFilingYear}</strong> and switch to the <strong>Płatnik</strong> (Payer) tab.</>}
                            </li>
                            <li>
                              {isPl
                                ? <>Z menu bocznego wybierz <strong>„Kreator wniosku o zwolnienie z obowiązku opłacenia składek (RWS)”</strong> — kreator automatycznie wskaże miesiąc <strong>{selMonthName} {selYear}</strong>.</>
                                : <>In the left menu, open <strong>"Kreator wniosku o zwolnienie z obowiązku opłacenia składek (RWS)"</strong> — the wizard will target <strong>{selMonthName} {selYear}</strong>.</>}
                            </li>
                            <li>
                              {isPl
                                ? <>Potwierdź oświadczenia (przychód &le; 2 mln EUR, brak świadczenia usług na rzecz byłego pracodawcy oraz pomoc <em>de minimis</em>) i podpisz wniosek <strong>Profilem Zaufanym</strong>.</>
                                : <>Confirm the statutory declarations (revenue &le; 2M EUR, no services for a former employer, and <em>de minimis</em> public aid) and sign with <strong>Profil Zaufany</strong>.</>}
                            </li>
                            <li>
                              {isPl
                                ? <>Rozliczając deklarację za {selMonthName} {selYear} (do 20. dnia kolejnego miesiąca), dołącz <strong>ZUS RCA</strong> z kodem wakacyjnym <strong>{rcaHolidayCode}</strong> (składki społeczne finansowane z budżetu państwa) oraz <strong>ZUS DRA</strong> z samą składką zdrowotną.</>
                                : <>When filing ZUS for {selMonthName} {selYear} (by the 20th of the next month), attach <strong>ZUS RCA</strong> with holiday code <strong>{rcaHolidayCode}</strong> (state-financed social ZUS) plus <strong>ZUS DRA</strong> paying only Health Insurance.</>}
                            </li>
                          </ol>
                        </div>
                      </div>
                    )}

                    <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-secondary))', marginTop: '0.45rem', lineHeight: 1.45 }}>
                      {isPl
                        ? 'Przysługuje raz w roku (1 miesiąc po złożeniu wniosku RWS w PUE ZUS miesiąc wcześniej). Brak przychodu w danym miesiącu NIE zwalnia z ZUS — poza tym jednym miesiącem wakacji składkowych zwolnienie wymaga zawieszenia działalności w CEIDG.'
                        : 'Applies to 1 chosen month per year (requires filing RWS on PUE ZUS the month prior). Having 0 revenue or not working in a month does NOT exempt you from ZUS unless you formally suspend the JDG in CEIDG.'}
                    </div>
                  </div>
                );
              })()}


              {/* Business Suspension / Pause Periods (CEIDG Zawieszenie) */}
              <div style={{
                padding: '0.65rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid hsla(var(--border-subtle) / 0.6)',
                backgroundColor: 'hsla(var(--bg-secondary) / 0.35)',
                fontSize: '0.82rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                    {isPl ? 'Okresy zawieszenia działalności (CEIDG / przerwy)' : 'Business Suspension / Pause Periods (CEIDG)'}
                    {formData.ceidgStatus ? ` — ${formData.ceidgStatus}` : ''}
                  </span>
                </div>
                <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.76rem', marginBottom: '0.45rem' }}>
                  {isPl
                    ? 'Pełne miesiące kalendarzowe zawieszenia: 0 zł ZUS i brak ZUS DRA. Uwaga: zawieszenie nie przedłuża 6-mies. Ulgi na Start ani 24-mies. Preferencyjnego ZUS, ale zmniejsza dni aktywności do Małego ZUS Plus (min. 60 dni w roku ubiegłym).'
                    : 'Full calendar months paused: 0 PLN ZUS & no ZUS DRA. Note: pausing does not extend the 6-month Ulga na Start or 24-month Preferential ZUS clock, but reduces active days for Mały ZUS Plus (min. 60 days in prior year).'}
                </div>
                {Array.isArray(formData.suspensionPeriods) && formData.suspensionPeriods.map((sp, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.35rem', flexWrap: 'wrap' }}>
                    <input
                      type="date"
                      value={sp?.start || ''}
                      onChange={(e) => {
                        const next = [...formData.suspensionPeriods];
                        next[idx] = { ...next[idx], start: e.target.value };
                        setFormData(prev => ({ ...prev, suspensionPeriods: next }));
                      }}
                      aria-label={isPl ? 'Data zawieszenia od' : 'Pause start date'}
                      style={{ padding: '0.25rem 0.45rem', fontSize: '0.8rem' }}
                    />
                    <span>→</span>
                    <input
                      type="date"
                      value={sp?.end || ''}
                      onChange={(e) => {
                        const next = [...formData.suspensionPeriods];
                        next[idx] = { ...next[idx], end: e.target.value };
                        setFormData(prev => ({ ...prev, suspensionPeriods: next }));
                      }}
                      aria-label={isPl ? 'Data wznowienia / końca zawieszenia' : 'Pause end date'}
                      style={{ padding: '0.25rem 0.45rem', fontSize: '0.8rem' }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem', color: 'hsl(var(--accent-danger))' }}
                      onClick={() => {
                        const next = formData.suspensionPeriods.filter((_, i) => i !== idx);
                        setFormData(prev => ({ ...prev, suspensionPeriods: next }));
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>
          )}
        </div>
      )}

      {/* TAB: INVOICES & TEMPLATES */}
      {activeTab === 'invoicing' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Card 1: Invoice Numbering & Default Settings */}
          <CollapsiblePanel
            id="invoiceNumbering"
            title={isPl ? 'Numeracja dokumentów sprzedaży i opcje domyślne' : 'Sales Document Numbering & Default Options'}
            subtitle={isPl
              ? 'Skonfiguruj format numeracji faktur (miesięczny, roczny, serie) oraz parametry automatycznie wstawiane na nowych fakturach.'
              : 'Configure invoice numbering format (monthly, yearly, custom series) and default invoice parameters.'}
            openSections={openSections}
            onToggle={toggleSection}
          >

            <div className="settings-form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label">
                  {isPl ? 'Sposób numeracji faktur' : 'Invoice Numbering Scheme'}
                </label>
                <select
                  name="numberingScheme"
                  className="form-input"
                  value={formData.numberingScheme || 'monthly'}
                  onChange={handleChange}
                >
                  <option value="monthly">{isPl ? 'Miesięczna (np. 1/11/2026)' : 'Monthly (e.g. 1/11/2026)'}</option>
                  <option value="yearly">{isPl ? 'Roczna (np. 1/2026)' : 'Yearly (e.g. 1/2026)'}</option>
                  <option value="continuous">{isPl ? 'Ciągła (np. 1)' : 'Continuous (e.g. 1)'}</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">
                  {isPl ? 'Prefiks serii (opcjonalny)' : 'Series Prefix (Optional)'}
                </label>
                <input
                  type="text"
                  name="numberingPrefix"
                  className="form-input"
                  placeholder="np. FV"
                  value={formData.numberingPrefix || ''}
                  onChange={handleChange}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {isPl ? 'Sufiks / Oznaczenie serii (opcjonalny)' : 'Series Suffix (Optional)'}
                </label>
                <input
                  type="text"
                  name="numberingSuffix"
                  className="form-input"
                  placeholder="np. B2B, DEV, KONSULT"
                  value={formData.numberingSuffix || ''}
                  onChange={handleChange}
                />
              </div>
            </div>

            {/* Live Numbering Preview Badge */}
            <div style={{
              marginTop: '0.5rem',
              marginBottom: '1.25rem',
              padding: '0.85rem 1.1rem',
              borderRadius: '8px',
              backgroundColor: 'hsla(var(--accent-primary) / 0.06)',
              border: '1px solid hsla(var(--accent-primary) / 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}>
              <div>
                <span style={{ fontSize: '0.78rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase', fontWeight: 600 }}>
                  {isPl ? 'Podgląd formatu numeru faktury:' : 'Invoice number format preview:'}
                </span>
                <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'hsl(var(--accent-primary))', marginTop: '0.15rem' }}>
                  {(() => {
                    const now = new Date();
                    const y = now.getFullYear();
                    const m = String(now.getMonth() + 1).padStart(2, '0');
                    const scheme = formData.numberingScheme || 'monthly';
                    const pre = (formData.numberingPrefix || '').trim();
                    const suf = (formData.numberingSuffix || '').trim();
                    let base = `1/${m}/${y}`;
                    if (scheme === 'yearly') base = `1/${y}`;
                    else if (scheme === 'continuous') base = `1`;
                    if (pre && suf) return `${pre}/${base}/${suf}`;
                    if (pre) return `${pre}/${base}`;
                    if (suf) return `${base}/${suf}`;
                    return base;
                  })()}
                </div>
              </div>
              <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', maxWidth: '380px' }}>
                {isPl
                  ? 'System automatycznie inkrementuje numer kolejnej faktury w zdefiniowanej serii przy wystawianiu nowego dokumentu.'
                  : 'The system automatically increments the next sequence number in this series when drafting invoices.'}
              </div>
            </div>

            {/* Default Options Grid */}
            <div className="settings-form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.25rem', paddingTop: '1rem', borderTop: '1px solid hsla(var(--text-primary) / 0.08)' }}>
              <div className="form-group">
                <label className="form-label">{isPl ? 'Domyślna forma płatności' : 'Default Payment Method'}</label>
                <select
                  name="defaultPaymentMethod"
                  className="form-input"
                  value={formData.defaultPaymentMethod || 'transfer'}
                  onChange={handleChange}
                >
                  <option value="transfer">{isPl ? 'Przelew bankowy' : 'Bank Transfer'}</option>
                  <option value="card">{isPl ? 'Karta płatnicza' : 'Payment Card'}</option>
                  <option value="cash">{isPl ? 'Gotówka' : 'Cash'}</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Domyślny termin płatności (dni)' : 'Default Payment Terms (Days)'}</label>
                <select
                  name="defaultPaymentDueDays"
                  className="form-input"
                  value={formData.defaultPaymentDueDays || 14}
                  onChange={handleChange}
                >
                  <option value={7}>{isPl ? '7 dni' : '7 days'}</option>
                  <option value={14}>{isPl ? '14 dni (standardowy)' : '14 days (standard)'}</option>
                  <option value={21}>{isPl ? '21 dni' : '21 days'}</option>
                  <option value={30}>{isPl ? '30 dni' : '30 days'}</option>
                </select>
              </div>
            </div>

            <div className="form-group" style={{ marginTop: '0.75rem' }}>
              <label className="form-label">{isPl ? 'Domyślna adnotacja / uwagi na fakturze' : 'Default Invoice Note / Memo'}</label>
              <textarea
                name="defaultInvoiceNote"
                className="form-input"
                rows={2}
                placeholder={isPl ? 'np. Dziękujemy za terminową płatność. Numer rachunku do przelewu podany powyżej.' : 'e.g. Thank you for your business. Bank account details above.'}
                value={formData.defaultInvoiceNote || ''}
                onChange={handleChange}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid hsla(var(--text-primary) / 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', cursor: 'pointer', fontSize: '0.86rem' }}>
                <input
                  type="checkbox"
                  name="defaultEmailInvoiceToContractor"
                  checked={formData.defaultEmailInvoiceToContractor !== false}
                  onChange={handleChange}
                  style={{ width: '17px', height: '17px', accentColor: 'hsl(var(--accent-primary))', cursor: 'pointer' }}
                />
                <div>
                  <strong>{isPl ? 'Domyślnie zaznaczaj opcję wysyłki faktury e-mailem do kontrahenta' : 'Send invoice by email to contractor by default'}</strong>
                </div>
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>

          {/* Card 2: Company Logo & Visual Invoice Template Selection (Image 4) */}
          <CollapsiblePanel
            id="invoiceTemplates"
            title={isPl ? 'Logo firmy i szablon graficzny faktury' : 'Company Logo & Invoice Visual Template'}
            subtitle={isPl
              ? 'Wybierz styl graficzny faktur wystawianych dla klientów oraz dodaj logo Twojej działalności gospodarczej.'
              : 'Choose the visual layout for client invoices and upload your official business logo.'}
            openSections={openSections}
            onToggle={toggleSection}
          >

            {/* Logo Upload Box */}
            <div style={{ marginBottom: '1.75rem' }}>
              <label className="form-label" style={{ fontWeight: 700 }}>
                {isPl ? 'Logo firmy (PNG, JPG)' : 'Company Logo (PNG, JPG)'}
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                <input
                  type="file"
                  accept="image/*"
                  className="form-input"
                  style={{ padding: '0.4rem', maxWidth: '340px' }}
                  onChange={(e) => {
                    const file = e.target.files[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (event) => {
                        setFormData(prev => ({ ...prev, companyLogo: event.target.result }));
                      };
                      reader.readAsDataURL(file);
                    }
                  }}
                />
                {formData.companyLogo && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                    onClick={() => setFormData(prev => ({ ...prev, companyLogo: '' }))}
                  >
                    <Trash2 size={13} style={{ color: 'hsl(var(--accent-danger))' }} />
                    <span>{isPl ? 'Usuń logo' : 'Remove logo'}</span>
                  </button>
                )}
              </div>

              {formData.companyLogo && (
                <div style={{ marginTop: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '1rem', padding: '0.4rem 0' }}>
                  <img
                    src={formData.companyLogo}
                    alt="Logo Preview"
                    style={{ height: '42px', maxWidth: '160px', objectFit: 'contain' }}
                  />
                  <span style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))' }}>
                    ✓ {isPl ? 'Logo aktywne i widoczne na fakturach' : 'Logo active on client invoices'}
                  </span>
                </div>
              )}
            </div>

            {/* 4 Visual Template Selection Cards */}
            <div>
              <label className="form-label" style={{ fontWeight: 700, marginBottom: '0.75rem' }}>
                {isPl ? 'Wybierz szablon faktury PDF' : 'Select Invoice PDF Template'}
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                {[
                  {
                    id: 'modern_blue',
                    titlePl: 'Modern Blue',
                    titleEn: 'Modern Blue',
                    descPl: 'Profesjonalny niebieski akcent nagłówka, czytelny i nowoczesny.',
                    descEn: 'Clean modern layout with blue accent bar and crisp typography.',
                    accentColor: '#2563eb',
                    bgTint: 'rgba(37, 99, 235, 0.08)'
                  },
                  {
                    id: 'minimal_slate',
                    titlePl: 'Minimalist Slate',
                    titleEn: 'Minimalist Slate',
                    descPl: 'Monochromatyczny, stonowany styl bez jaskrawych kolorów.',
                    descEn: 'Monochrome slate gray styling, perfect for clean official billing.',
                    accentColor: '#64748b',
                    bgTint: 'rgba(100, 116, 139, 0.08)'
                  },
                  {
                    id: 'classic_tabular',
                    titlePl: 'Classic Polish Grid',
                    titleEn: 'Classic Polish Grid',
                    descPl: 'Tradycyjny układ księgowy z ramkami tabeli (zgodny z polską praktyką).',
                    descEn: 'Traditional bordered table grid familiar to Polish accountants.',
                    accentColor: '#0f172a',
                    bgTint: 'rgba(15, 23, 42, 0.08)'
                  },
                  {
                    id: 'executive_dark',
                    titlePl: 'Executive Dark',
                    titleEn: 'Executive Dark',
                    descPl: 'Prestiżowy ciemny nagłówek tabeli — dla usług doradczych i B2B.',
                    descEn: 'High-contrast dark table headers designed for executive B2B consulting.',
                    accentColor: '#1e293b',
                    bgTint: 'rgba(30, 41, 59, 0.12)'
                  }
                ].map((tmpl) => {
                  const isSelected = (formData.invoiceTemplate || 'modern_blue') === tmpl.id;
                  return (
                    <div
                      key={tmpl.id}
                      onClick={() => setFormData(prev => ({ ...prev, invoiceTemplate: tmpl.id }))}
                      style={{
                        padding: '1.15rem',
                        borderRadius: '10px',
                        border: isSelected ? '2px solid hsl(var(--accent-primary))' : '1px solid hsl(var(--border-color))',
                        backgroundColor: isSelected ? 'hsla(var(--accent-primary) / 0.05)' : 'hsl(var(--bg-canvas))',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.65rem'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span style={{
                            width: '12px',
                            height: '12px',
                            borderRadius: '50%',
                            backgroundColor: tmpl.accentColor,
                            display: 'inline-block'
                          }} />
                          <strong style={{ fontSize: '0.92rem' }}>{isPl ? tmpl.titlePl : tmpl.titleEn}</strong>
                        </div>
                        <input
                          type="radio"
                          name="invoiceTemplate"
                          checked={isSelected}
                          onChange={() => setFormData(prev => ({ ...prev, invoiceTemplate: tmpl.id }))}
                          style={{ accentColor: 'hsl(var(--accent-primary))', cursor: 'pointer' }}
                        />
                      </div>

                      {/* Mini visual mockup bar */}
                      <div style={{
                        height: '40px',
                        borderRadius: '4px',
                        backgroundColor: tmpl.bgTint,
                        border: `1px solid ${tmpl.accentColor}33`,
                        padding: '4px 6px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between'
                      }}>
                        <div style={{ height: '4px', width: '45%', backgroundColor: tmpl.accentColor, borderRadius: '2px' }} />
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <div style={{ height: '3px', width: '20%', backgroundColor: tmpl.accentColor, opacity: 0.6 }} />
                          <div style={{ height: '3px', width: '40%', backgroundColor: tmpl.accentColor, opacity: 0.4 }} />
                          <div style={{ height: '3px', width: '25%', backgroundColor: tmpl.accentColor, opacity: 0.6 }} />
                        </div>
                        <div style={{ height: '3px', width: '70%', backgroundColor: tmpl.accentColor, opacity: 0.3 }} />
                      </div>

                      <p style={{ margin: 0, fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.35 }}>
                        {isPl ? tmpl.descPl : tmpl.descEn}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.5rem' }}>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>
        </div>
      )}
      {activeTab === 'bank' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

          <CollapsiblePanel
            id="bankAccounts"
            title={isPl ? 'Rachunki bankowe' : 'Bank accounts'}
            openSections={openSections}
            onToggle={toggleSection}
            headerRight={(
              <button
                type="button"
                onClick={() => setShowAddBank(!showAddBank)}
                className="btn btn-secondary"
                aria-label={isPl ? 'Dodaj rachunek' : 'Add bank account'}
                title={isPl ? 'Dodaj rachunek' : 'Add bank account'}
                style={{ width: '32px', height: '32px', padding: 0, borderRadius: '999px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Plus size={15} />
              </button>
            )}
          >

            {/* List of configured bank accounts (Matching Screenshot 3) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {(formData.bankAccounts || []).map((rawAccount, idx) => {
                const rawIbanStr = typeof rawAccount === 'string' ? rawAccount : (rawAccount?.iban || rawAccount?.accountNumber || '');
                const resolvedIban = formatPolishIban(rawIbanStr);
                const detectedBank = resolvePolishBankInfo(rawIbanStr);
                const account = typeof rawAccount === 'string'
                  ? { iban: resolvedIban, bankName: detectedBank.bankName, swift: detectedBank.swift, currency: 'PLN' }
                  : {
                      ...rawAccount,
                      iban: resolvedIban || rawAccount?.iban || '',
                      bankName: (rawAccount?.bankName && rawAccount.bankName !== 'mBank / Bank komercyjny') ? rawAccount.bankName : detectedBank.bankName,
                      swift: rawAccount?.swift || detectedBank.swift || '',
                      currency: rawAccount?.currency || 'PLN'
                    };
                return (
                <div
                  key={idx}
                  style={{
                    border: '1px solid hsla(var(--text-primary) / 0.12)',
                    borderRadius: '10px',
                    padding: '1.25rem',
                    backgroundColor: 'hsla(var(--text-primary) / 0.02)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.75rem'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <span>{account.nickname || `Bank account ${idx + 1}`}</span>
                      <span style={{
                        fontSize: '0.7rem',
                        padding: '0.15rem 0.5rem',
                        borderRadius: '12px',
                        backgroundColor: 'hsla(var(--accent-success) / 0.15)',
                        color: 'hsl(var(--accent-success))',
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.2rem'
                      }}>
                        ✓ {isPl ? 'Aktywny' : 'Active'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={() => {
                          const updated = normalizeBankAccounts(
                            (formData.bankAccounts || []).filter((_, i) => i !== idx),
                            formData.companyName
                          );
                          setFormData(prev => ({
                            ...prev,
                            bankAccounts: updated,
                            bankAccount: updated[0]?.iban || '',
                            bankName: updated[0]?.bankName || '',
                            swift: updated[0]?.swift || ''
                          }));
                        }}
                        style={{ background: 'none', border: 'none', color: 'hsl(var(--accent-danger))', cursor: 'pointer', padding: '0.25rem' }}
                        title="Delete account"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.5rem', fontSize: '0.84rem' }}>
                    <div>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>{isPl ? 'Numer rachunku: ' : 'Account number: '}</span>
                      <strong style={{ fontFamily: 'monospace' }}>{account.iban || '—'}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>{isPl ? 'Nazwa konta: ' : 'Account name: '}</span>
                      <strong>{formData.companyName || (isPl ? 'Twoja Firma' : 'Your Company')}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>{isPl ? 'Bank: ' : 'Bank: '}</span>
                      <strong>{account.bankName || '—'}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>BIC/SWIFT: </span>
                      <strong style={{ fontFamily: 'monospace' }}>{account.swift || '—'}</strong>
                    </div>
                    <div>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>{isPl ? 'Waluta: ' : 'Currency: '}</span>
                      <strong>{account.currency || 'PLN'}</strong>
                    </div>
                  </div>

                  {/* Automation Checkbox matching screenshot */}
                  <div style={{ borderTop: '1px solid hsla(var(--text-primary) / 0.06)', paddingTop: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
                    <span style={{ color: 'hsl(var(--accent-success))' }}>✓</span>
                    <span>
                      {isPl
                        ? 'Zwiększ automatyzację rozliczeń — rozliczaj transakcje natychmiast po ich odczytaniu z wyciągu lub pobraniu z banku.'
                        : 'Increase settlement automation - settle transactions immediately after they are read from the statement or downloaded from the bank.'
                      }
                    </span>
                  </div>
                </div>
                );
              })}
            </div>

            {/* Add Bank Account Modal/Form */}
            {showAddBank && (
              <div style={{ marginTop: '1.25rem', padding: '1.25rem', backgroundColor: 'hsla(var(--text-primary) / 0.03)', borderRadius: '10px', border: '1px dashed hsla(var(--accent-primary) / 0.4)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>
                  {isPl ? 'Dodaj nowy rachunek bankowy' : 'Add New Bank Account'}
                </h4>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">{isPl ? 'Nazwa / Etykieta' : 'Account Nickname'}</label>
                    <input
                      type="text"
                      className="form-input"
                      value={newBankEntry.nickname}
                      onChange={e => setNewBankEntry(p => ({ ...p, nickname: e.target.value }))}
                      placeholder="e.g. EUR Main, Santander PLN"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">
                      <InfoTooltip term="iban" lang={formData.language || 'en'}>
                        {isPl ? 'IBAN / Numer konta *' : 'IBAN / Account number *'}
                      </InfoTooltip>
                    </label>
                    <input
                      type="text"
                      className="form-input"
                      value={newBankEntry.iban}
                      onChange={e => setNewBankEntry(p => ({ ...p, iban: e.target.value }))}
                      placeholder="PL00 0000 0000..."
                      style={{ fontFamily: 'monospace' }}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{isPl ? 'Nazwa Banku' : 'Bank Name'}</label>
                    <input
                      type="text"
                      className="form-input"
                      value={newBankEntry.bankName}
                      onChange={e => setNewBankEntry(p => ({ ...p, bankName: e.target.value }))}
                      placeholder="e.g. mBank Spółka Akcyjna"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">
                      <InfoTooltip term="swift" lang={formData.language || 'en'}>
                        BIC / SWIFT
                      </InfoTooltip>
                    </label>
                    <input
                      type="text"
                      className="form-input"
                      value={newBankEntry.swift}
                      onChange={e => setNewBankEntry(p => ({ ...p, swift: e.target.value }))}
                      placeholder="e.g. BREXPLPWMBK"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">{isPl ? 'Waluta' : 'Currency'}</label>
                    <select
                      className="form-input"
                      value={newBankEntry.currency}
                      onChange={e => setNewBankEntry(p => ({ ...p, currency: e.target.value }))}
                    >
                      <option value="PLN">PLN (Polski Złoty)</option>
                      <option value="EUR">EUR (Euro)</option>
                      <option value="USD">USD (US Dollar)</option>
                      <option value="GBP">GBP (British Pound)</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowAddBank(false)}>
                    {isPl ? 'Anuluj' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      if (!newBankEntry.iban.trim()) {
                        toast.error(isPl ? 'Podaj numer rachunku IBAN.' : 'Please enter IBAN account number.');
                        return;
                      }
                      const clean = newBankEntry.iban.replace(/[^A-Z0-9]/g, '').toUpperCase();
                      if (!validateIBAN(clean)) {
                        toast.error(isPl ? 'Niepoprawny numer IBAN (suma kontrolna).' : 'Invalid IBAN checksum.');
                        return;
                      }
                      const formatted = formatIBAN(clean);
                      const updated = [...(formData.bankAccounts || []), { ...newBankEntry, iban: formatted }];
                      setFormData(prev => ({
                        ...prev,
                        bankAccounts: updated,
                        bankAccount: updated[0]?.iban || '',
                        bankName: updated[0]?.bankName || '',
                        swift: updated[0]?.swift || ''
                      }));
                      setNewBankEntry({ nickname: '', iban: '', bankName: '', swift: '', currency: 'PLN', autoSettle: true });
                      setShowAddBank(false);
                      toast.success(isPl ? 'Dodano rachunek bankowy!' : 'Bank account added successfully!');
                    }}
                  >
                    {isPl ? 'Dodaj rachunek' : 'Add account'}
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.5rem' }}>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>
        </div>
      )}

      {/* TAB 4: SECURITY & CREDENTIALS */}
      {activeTab === 'security' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

          {/* Two-Factor Authentication (2FA) & Zero-SMTP Recovery Key Card */}
          <CollapsiblePanel
            id="twoFactorAuth"
            title={isPl ? 'Uwierzytelnianie dwuskładnikowe (2FA) i Odzyskiwanie Konta' : 'Two-Factor Authentication (2FA) & Account Recovery'}
            icon={ShieldCheck}
            openSections={openSections}
            onToggle={toggleSection}
            headerRight={(
              <span className={`status-pill ${twoFactorStatus.enabled ? 'status-pill-success' : 'status-pill-warning'}`} style={{ fontSize: '0.68rem', padding: '0.15rem 0.5rem' }}>
                {twoFactorStatus.enabled
                  ? (isPl ? 'Aktywne' : 'Active')
                  : (isPl ? 'Wyłączone' : 'Disabled')}
              </span>
            )}
          >

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {/* Row 1: Primary 2FA Setup / Status Action Row */}
              <div
                className="recent-invoice-item"
                onClick={() => {
                  if (!twoFactorStatus.enabled && !twoFactorLoading) {
                    handleStart2FaSetup();
                  } else if (twoFactorStatus.enabled && twoFactorStatus.recoveryKey) {
                    setShowRecoveryKeyModal(true);
                  }
                }}
                style={{ cursor: 'pointer', padding: '0.75rem 0.95rem' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                  <div className="invoice-icon-thumb">
                    <Smartphone size={16} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'hsl(var(--text-primary))', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span>
                        {twoFactorStatus.enabled
                          ? (isPl ? 'Aplikacja Authenticator połączona' : 'Authenticator App Connected')
                          : (isPl ? 'Połącz aplikację Authenticator i wygeneruj Klucz Odzyskiwania' : 'Connect Authenticator & Generate Recovery Key')}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textTransform: 'uppercase', letterSpacing: '0.02em', marginTop: '0.1rem' }}>
                      GOOGLE AUTHENTICATOR • APPLE PASSWORDS • 1PASSWORD • MICROSOFT AUTHENTICATOR
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                  {!twoFactorStatus.enabled ? (
                    <>
                      <button
                        type="button"
                        className="issue-plus-sq-btn"
                        onClick={handleStart2FaSetup}
                        disabled={twoFactorLoading}
                        title={isPl ? 'Skonfiguruj 2FA' : 'Configure 2FA'}
                      >
                        <Plus size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={handleStart2FaSetup}
                        disabled={twoFactorLoading}
                        style={{
                          padding: '0.35rem 0.75rem',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          borderRadius: '8px',
                          backgroundColor: 'hsla(var(--accent-primary) / 0.14)',
                          border: '1px solid hsla(var(--accent-primary) / 0.3)',
                          color: 'hsl(var(--accent-primary))',
                          cursor: twoFactorLoading ? 'wait' : 'pointer',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        {twoFactorLoading
                          ? (isPl ? 'Generowanie...' : 'Generating...')
                          : (isPl ? 'Włącz 2FA' : 'Enable 2FA')}
                      </button>
                    </>
                  ) : (
                    <>
                      {twoFactorStatus.recoveryKey && (
                        <button
                          type="button"
                          onClick={() => setShowRecoveryKeyModal(true)}
                          style={{
                            padding: '0.32rem 0.65rem',
                            fontSize: '0.74rem',
                            fontWeight: 600,
                            borderRadius: '7px',
                            backgroundColor: 'hsla(var(--accent-primary) / 0.12)',
                            border: '1px solid hsla(var(--accent-primary) / 0.28)',
                            color: 'hsl(var(--accent-primary))',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            cursor: 'pointer'
                          }}
                        >
                          <Key size={13} />
                          <span>{isPl ? 'Klucz' : 'Recovery Key'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowDisable2FaModal(true)}
                        style={{
                          padding: '0.32rem 0.65rem',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          borderRadius: '7px',
                          backgroundColor: 'hsla(var(--accent-danger) / 0.12)',
                          border: '1px solid hsla(var(--accent-danger) / 0.28)',
                          color: 'hsl(var(--accent-danger))',
                          cursor: 'pointer'
                        }}
                      >
                        {isPl ? 'Wyłącz' : 'Disable'}
                      </button>
                      <div style={{ textAlign: 'right' }}>
                        <span className="status-pill status-pill-success" style={{ fontSize: '0.66rem', padding: '0.12rem 0.45rem' }}>
                          {isPl ? 'Chronione' : 'Protected'}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Row 2: Passwordless Login Info Row */}
              <div className="recent-invoice-item" style={{ cursor: 'default', padding: '0.75rem 0.95rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                  <div className="invoice-icon-thumb">
                    <Zap size={16} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'hsl(var(--text-primary))' }}>
                      {isPl ? 'Logowanie bez wpisywania hasła (Passwordless)' : 'Sign in without entering a password (Passwordless)'}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))', marginTop: '0.1rem' }}>
                      {isPl
                        ? 'Zaloguj się natychmiast za pomocą samego 6-cyfrowego kodu z telefonu na ekranie logowania — bez wpisywania hasła.'
                        : 'Log into your workspace using only your 6-digit Authenticator code on the sign-in screen — no password needed.'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'hsl(var(--text-primary))', fontVariantNumeric: 'tabular-nums' }}>
                      6-Digit TOTP
                    </div>
                    <span className="status-pill status-pill-success" style={{ fontSize: '0.66rem', padding: '0.12rem 0.4rem' }}>
                      {isPl ? 'Bez hasła' : 'Passwordless'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Row 3: Zero-SMTP Password Recovery Info Row */}
              <div className="recent-invoice-item" style={{ cursor: 'default', padding: '0.75rem 0.95rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                  <div className="invoice-icon-thumb">
                    <Key size={16} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'hsl(var(--text-primary))' }}>
                      {isPl ? 'Odzyskiwanie konta w razie zapomnienia hasła' : 'Instant recovery if you forget your password'}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))', marginTop: '0.1rem' }}>
                      {isPl
                        ? 'Nie wymaga serwera pocztowego SMTP — kliknij „Nie pamiętasz hasła?” i zresetuj je kodem z aplikacji lub Kluczem Odzyskiwania.'
                        : 'No email/SMTP setup required — click "Forgot password?" on login and reset it instantly with your Authenticator app or Recovery Key.'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => { setRegenKeyOpen(v => !v); setRegenKeyPassword(''); }}
                    style={{ minHeight: '34px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                  >
                    <Key size={13} />
                    <span>{isPl ? 'Nowy klucz' : 'New Key'}</span>
                  </button>
                </div>
              </div>
              {regenKeyOpen && (
                <form
                  onSubmit={handleRegenerateRecoveryKey}
                  style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', padding: '0 0.95rem' }}
                >
                  <input
                    type="password"
                    className="form-input"
                    autoComplete="current-password"
                    value={regenKeyPassword}
                    onChange={e => setRegenKeyPassword(e.target.value)}
                    placeholder={isPl ? 'Potwierdź obecnym hasłem' : 'Confirm with current password'}
                    style={{ flex: '1 1 220px', minHeight: '38px' }}
                  />
                  <button type="submit" className="btn btn-primary" disabled={regenKeyBusy || !regenKeyPassword} style={{ minHeight: '38px', fontSize: '0.8rem' }}>
                    {regenKeyBusy ? (isPl ? 'Generowanie…' : 'Generating…') : (isPl ? 'Wygeneruj klucz' : 'Generate Key')}
                  </button>
                  <div style={{ flexBasis: '100%', fontSize: '0.72rem', color: 'hsl(var(--text-muted))' }}>
                    {isPl ? 'Poprzedni klucz przestanie działać.' : 'Your previous key will stop working.'}
                  </div>
                </form>
              )}
            </div>
          </CollapsiblePanel>

          {/* Passkeys (Touch ID / Face ID / Cross-Device Phone QR) */}
          <CollapsiblePanel
            id="passkeysAuth"
            title={isPl ? 'Klucze Passkey (Touch ID / Face ID / QR telefonu)' : 'Passkeys (Touch ID / Face ID / Phone QR)'}
            openSections={openSections}
            onToggle={toggleSection}
            headerRight={
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleAddPasskey}
                disabled={passkeyLoading}
                style={{ padding: '0.45rem 0.9rem', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <Plus size={14} />
                {passkeyLoading ? (isPl ? 'Rejestrowanie...' : 'Registering...') : (isPl ? 'Dodaj Passkey' : 'Add Passkey')}
              </button>
            }
          >
            <p style={{ margin: '0 0 1rem', fontSize: '0.83rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5 }}>
              {isPl
                ? 'Loguj się bez wpisywania hasła ani kodów — przez Touch ID / Face ID na tym urządzeniu lub skanując kod QR aparatem telefonu.'
                : 'Sign in without typing passwords or codes — using Touch ID / Face ID on this device, or by scanning a QR code with your phone camera.'}
            </p>
            {passkeys.length === 0 ? (
              <div style={{ padding: '0.9rem 1rem', borderRadius: '8px', border: '1px dashed hsl(var(--border-color))', fontSize: '0.82rem', color: 'hsl(var(--text-muted))' }}>
                {isPl ? 'Brak zarejestrowanych kluczy Passkey. Kliknij „Dodaj Passkey”, aby powiązać Touch ID, Face ID lub telefon.' : 'No passkeys registered yet. Click "Add Passkey" to link Touch ID, Face ID, or your phone.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {passkeys.map((pk) => (
                  <div key={pk.id} className="recent-invoice-item">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                      <div className="invoice-icon-thumb" style={{ backgroundColor: 'hsla(var(--accent-success) / 0.14)', color: 'hsl(var(--accent-success))' }}>
                        <Fingerprint size={16} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'hsl(var(--text-primary))' }}>
                          {pk.name || 'Passkey'}
                        </div>
                        <div style={{ fontSize: '0.73rem', color: 'hsl(var(--text-muted))' }}>
                          {pk.createdAt ? `${isPl ? 'Dodano' : 'Added'}: ${new Date(pk.createdAt).toLocaleDateString()}` : ''}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => handleRemovePasskey(pk.id)}
                      style={{ padding: '0.35rem 0.65rem', fontSize: '0.76rem', color: 'hsl(var(--accent-danger))' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </CollapsiblePanel>

          {/* Plan & Subscription (Stripe / Open Beta) */}
          <CollapsiblePanel
            id="planAndBilling"
            title={isPl ? 'Plan i subskrypcja' : 'Plan & Subscription'}
            openSections={openSections}
            onToggle={toggleSection}
          >
            <BillingPanel isPl={isPl} />
          </CollapsiblePanel>

          {/* Active Sessions & RODO Art. 20 Export */}
          <CollapsiblePanel
            id="sessionsAndPortability"
            title={isPl ? 'Sesje i eksport RODO' : 'Active Sessions & GDPR Export'}
            openSections={openSections}
            onToggle={toggleSection}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '0.83rem', color: 'hsl(var(--text-secondary))', maxWidth: '520px' }}>
                  {isPl
                    ? 'Wyloguj wszystkie inne przeglądarki i urządzenia natychmiast (rotacja wersji sesji po stronie serwera).'
                    : 'Sign out all other browsers and devices immediately via server-side session version rotation.'}
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={sessionsBusy}
                  onClick={handleRevokeAllOtherSessions}
                  style={{ minHeight: '38px', fontSize: '0.8rem' }}
                >
                  {sessionsBusy ? (isPl ? 'Wylogowywanie…' : 'Revoking…') : (isPl ? 'Wyloguj inne urządzenia' : 'Sign Out All Other Devices')}
                </button>
              </div>


              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', paddingTop: '0.65rem', borderTop: '1px solid hsl(var(--border-color))' }}>
                <div style={{ fontSize: '0.83rem', color: 'hsl(var(--text-secondary))', maxWidth: '520px' }}>
                  {isPl
                    ? 'Pobierz pełną kopię maszynową danych konta (ustawienia bez sekretów, faktury, wydatki, kontrahenci, statusy płatności) zgodnie z Art. 20 RODO.'
                    : 'Download a complete machine-readable archive of your account data (redacted settings, invoices, expenses, partners, payment statuses) per GDPR Art. 20.'}
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={exportBundleBusy}
                  onClick={handleDownloadRodoBundle}
                  style={{ minHeight: '38px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                >
                  <Download size={14} />
                  <span>{exportBundleBusy ? (isPl ? 'Eksportuję…' : 'Exporting…') : (isPl ? 'Eksportuj wszystkie dane (RODO)' : 'Export All My Data (GDPR)')}</span>
                </button>
              </div>
            </div>
          </CollapsiblePanel>

          {/* Change Password Card (Matching Screenshot 4) */}
          <CollapsiblePanel
            id="changePassword"
            title={isPl ? 'Zmień hasło' : 'Change password'}
            openSections={openSections}
            onToggle={toggleSection}
          >

            <form onSubmit={handleChangePassword} className="settings-form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label">{isPl ? 'Bieżące hasło *' : 'Current password *'}</label>
                <input
                  type="password"
                  className="form-input"
                  value={pwdData.currentPassword}
                  onChange={e => setPwdData(p => ({ ...p, currentPassword: e.target.value }))}
                  placeholder={isPl ? 'Wpisz bieżące hasło' : 'Enter current password'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Nowe hasło *' : 'New password *'}</label>
                <input
                  type="password"
                  className="form-input"
                  value={pwdData.newPassword}
                  onChange={e => setPwdData(p => ({ ...p, newPassword: e.target.value }))}
                  placeholder={isPl ? 'Wpisz nowe hasło' : 'Enter new password'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{isPl ? 'Powtórz nowe hasło *' : 'Repeat the new password *'}</label>
                <input
                  type="password"
                  className="form-input"
                  value={pwdData.confirmPassword}
                  onChange={e => setPwdData(p => ({ ...p, confirmPassword: e.target.value }))}
                  placeholder={isPl ? 'Powtórz nowe hasło' : 'Repeat new password'}
                />
              </div>

              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
                <button type="submit" className="btn btn-primary">
                  {isPl ? 'Zmień hasło' : 'Change password'}
                </button>
              </div>
            </form>
          </CollapsiblePanel>

          {/* KSeF & External Credentials Card */}
          <CollapsiblePanel
            id="apiKeys"
            title={isPl ? 'Autoryzacja KSeF i Poświadczenia Zewnętrzne' : 'KSeF Authorization & External Credentials'}
            openSections={openSections}
            onToggle={toggleSection}
          >

            <div className="settings-form-grid">
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <div className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.65rem' }}>
                  <InfoTooltip term="ksef" lang={formData.language || 'en'}>
                    {isPl ? 'Autoryzacja Ministerstwa Finansów KSeF 2.0' : 'Ministry of Finance KSeF 2.0 Authorization'}
                  </InfoTooltip>
                  {(formData.ksefSessionActive || (formData.ksefToken && formData.ksefToken.trim())) && (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.72rem', padding: '0.16rem 0.55rem', borderRadius: '999px', backgroundColor: 'hsla(var(--accent-success) / 0.15)', color: 'hsl(var(--accent-success))', fontWeight: 700 }}>
                        ● {isPl
                          ? `Połączono (${formData.ksefSignerName || 'Profil Zaufany'})`
                          : `Connected (${formData.ksefSignerName || 'Profil Zaufany'})`}
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ fontSize: '0.72rem', padding: '0.2rem 0.6rem', height: '28px' }}
                        onClick={async () => {
                          try {
                            const res = await fetch(`${API_BASE_URL}/api/ksef/disconnect`, {
                              method: 'POST',
                              credentials: 'include'
                            });
                            const data = await res.json().catch(() => ({}));
                            if (res.ok && data.settings) {
                              setFormData(prev => ({ ...prev, ...data.settings }));
                              if (onSaveSettings) onSaveSettings(data.settings);
                              toast.info(isPl ? 'Rozłączono autoryzację KSeF.' : 'KSeF authorization disconnected.');
                            }
                          } catch {
                            toast.error(isPl ? 'Nie udało się rozłączyć KSeF.' : 'Failed to disconnect KSeF.');
                          }
                        }}
                      >
                        {isPl ? 'Rozłącz' : 'Disconnect'}
                      </button>
                    </div>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.95rem' }}>
                  {/* OPTION 1: PROFIL ZAUFANY (PRIMARY / MOST TRUSTED) */}
                  <div
                    style={{
                      padding: '1.05rem 1.1rem',
                      borderRadius: '10px',
                      border: formData.ksefVerifiedMethod === 'profil_zaufany'
                        ? '1.5px solid hsl(var(--accent-success))'
                        : '1.5px solid hsla(var(--accent-primary) / 0.55)',
                      backgroundColor: 'hsla(var(--accent-primary) / 0.05)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '0.85rem'
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', marginBottom: '0.45rem' }}>
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '0.14rem 0.5rem',
                          borderRadius: '999px',
                          backgroundColor: 'hsla(var(--accent-success) / 0.16)',
                          color: 'hsl(var(--accent-success))',
                          textTransform: 'uppercase',
                          letterSpacing: '0.03em'
                        }}>
                          {isPl ? 'Oficjalna autoryzacja MF • Profil Zaufany' : 'Official MF Auth • Profil Zaufany'}
                        </span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: '0.28rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <ShieldCheck size={16} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0 }} />
                        <span>{isPl ? 'Profil Zaufany (podpis.gov.pl)' : 'Profil Zaufany (Official Gov.pl)'}</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.77rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.46 }}>
                        {isPl
                          ? 'Podpisz jednorazowe wyzwanie XML z Ministerstwa Finansów na podpis.gov.pl. System bezpiecznie nawiąże szyfrowaną sesję KSeF.'
                          : 'Sign a live 10-minute MF challenge XML free at podpis.gov.pl to establish a direct encrypted KSeF session.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenKsefConnect && onOpenKsefConnect('profil_zaufany')}
                      className="btn btn-primary"
                      data-tooltip={isPl ? 'Otwórz 3-krokowy kreator podpisu Profilem Zaufanym z MF' : 'Open 3-step live MF Profil Zaufany signing wizard'}
                      style={{ width: '100%', justifyContent: 'center', fontSize: '0.82rem', fontWeight: 600 }}
                    >
                      {formData.ksefVerifiedMethod === 'profil_zaufany'
                        ? (isPl ? 'Odśwież podpis Profilu Zaufanego' : 'Re-verify via Profil Zaufany')
                        : (isPl ? 'Połącz przez Profil Zaufany' : 'Connect via Profil Zaufany')}
                    </button>
                  </div>

                </div>
              </div>

            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>

          {/* Data Safety, RODO Privacy, Backup & Account Deletion Card */}
          <CollapsiblePanel
            id="dataSafety"
            title={
              <>
                <ShieldCheck size={17} style={{ color: 'hsl(var(--accent-primary))' }} />
                <span>{isPl ? 'Bezpieczeństwo danych (RODO), Kopia zapasowa i Usunięcie konta' : 'Data Safety (GDPR/RODO), Backup & Account Deletion'}</span>
              </>
            }
            headerRight={(
              <span className="status-pill status-pill-success" style={{ fontSize: '0.66rem', padding: '0.12rem 0.45rem' }}>
                {isPl ? 'RODO / GDPR' : 'GDPR Compliant'}
              </span>
            )}
            openSections={openSections}
            onToggle={toggleSection}
          >

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {/* Row 1: Data Safety & RODO Disclosure */}
              <div
                className="recent-invoice-item"
                onClick={() => setShowDataSafetyModal(true)}
                style={{ cursor: 'pointer', padding: '0.75rem 0.95rem' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                  <div className="invoice-icon-thumb">
                    <ShieldCheck size={16} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'hsl(var(--text-primary))' }}>
                      {isPl ? 'Karta Bezpieczeństwa Danych, RODO i Wyłączenie Odpowiedzialności' : 'Data Safety Disclosure, GDPR Privacy & Tax Liability Disclaimer'}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))', marginTop: '0.1rem' }}>
                      {isPl
                        ? 'Brak udostępniania danych podmiotom trzecim • Szyfrowanie scrypt/TLS • Klauzula informacyjna'
                        : 'No third-party data sharing • Encrypted in transit & scrypt hashed • Legal liability shield'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowDataSafetyModal(true);
                    }}
                    style={{
                      padding: '0.34rem 0.7rem',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      borderRadius: '7px',
                      backgroundColor: 'hsla(var(--accent-primary) / 0.12)',
                      border: '1px solid hsla(var(--accent-primary) / 0.28)',
                      color: 'hsl(var(--accent-primary))',
                      cursor: 'pointer'
                    }}
                  >
                    {isPl ? 'Szczegóły Data Safety' : 'View Data Safety'}
                  </button>
                </div>
              </div>

              {/* Row 2: Export / Import JSON Backup (GDPR Art. 20 Data Portability) */}
              <div className="recent-invoice-item" style={{ cursor: 'default', padding: '0.75rem 0.95rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                  <div className="invoice-icon-thumb">
                    <Download size={16} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'hsl(var(--text-primary))' }}>
                      {isPl ? 'Eksport i import pełnej kopii zapasowej (RODO Art. 20)' : 'Full Workspace Backup & Data Portability (GDPR Art. 20)'}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))', marginTop: '0.1rem' }}>
                      {isPl
                        ? 'Pobierz pełną kopię faktur, wydatków i ustawień do pliku JSON lub przywróć z archiwum.'
                        : 'Download a complete offline JSON archive of all invoices, expenses, and settings, or restore from file.'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={handleExportData}
                    style={{
                      padding: '0.34rem 0.7rem',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      borderRadius: '7px',
                      backgroundColor: 'hsla(var(--accent-primary) / 0.12)',
                      border: '1px solid hsla(var(--accent-primary) / 0.28)',
                      color: 'hsl(var(--accent-primary))',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      cursor: 'pointer'
                    }}
                  >
                    <Download size={13} />
                    <span>{isPl ? 'Eksportuj JSON' : 'Export JSON'}</span>
                  </button>
                  <label
                    style={{
                      padding: '0.34rem 0.7rem',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      borderRadius: '7px',
                      backgroundColor: 'hsla(var(--bg-surface) / 0.8)',
                      border: '1px solid hsla(var(--text-primary) / 0.14)',
                      color: 'hsl(var(--text-primary))',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      cursor: 'pointer'
                    }}
                  >
                    <Upload size={13} />
                    <span>{isPl ? 'Importuj' : 'Import'}</span>
                    <input type="file" accept=".json" onChange={handleImportData} style={{ display: 'none' }} />
                  </label>
                </div>
              </div>

              {/* Row 3: Permanent Account & Data Deletion (GDPR Art. 17 Right to Erasure) */}
              <div className="recent-invoice-item" style={{ cursor: 'default', padding: '0.75rem 0.95rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                  <div className="invoice-icon-thumb" style={{ backgroundColor: 'hsla(var(--accent-danger) / 0.14)', color: 'hsl(var(--accent-danger))' }}>
                    <Trash2 size={16} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'hsl(var(--text-primary))' }}>
                      {isPl ? 'Trwałe usunięcie konta i wszystkich danych (RODO Art. 17)' : 'Request Permanent Account & Data Deletion (GDPR Art. 17)'}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))', marginTop: '0.1rem' }}>
                      {isPl
                        ? 'Nieodwracalnie usuwa konto, wszystkie wgrane faktury PDF, koszty oraz ustawienia z serwera.'
                        : 'Irreversibly wipes your account, all uploaded PDF invoices, expenses, and settings from the server.'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteConfirmText('');
                      setShowDeleteAccountModal(true);
                    }}
                    style={{
                      padding: '0.34rem 0.7rem',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      borderRadius: '7px',
                      backgroundColor: 'hsla(var(--accent-danger) / 0.14)',
                      border: '1px solid hsla(var(--accent-danger) / 0.32)',
                      color: 'hsl(var(--accent-danger))',
                      cursor: 'pointer'
                    }}
                  >
                    {isPl ? 'Usuń konto i dane' : 'Delete Account & Data'}
                  </button>
                </div>
              </div>
            </div>
          </CollapsiblePanel>
        </div>
      )}

      {/* TAB 5: NOTIFICATIONS & EMAIL REMINDERS */}
      {activeTab === 'notifications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

          {/* Notification Settings Card */}
          <CollapsiblePanel
            id="notificationSettings"
            title={isPl ? 'Ustawienia powiadomień' : 'Notification settings'}
            openSections={openSections}
            onToggle={toggleSection}
          >

            {/* Email Notifications */}
            <div style={{ marginBottom: '1.5rem' }}>
              <h4 style={{ fontSize: '0.92rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', marginBottom: '0.75rem' }}>
                {isPl ? 'Powiadomienia e-mail:' : 'Email notifications:'}
              </h4>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', paddingLeft: '0.5rem' }}>
                {(isAccountant ? [
                  { key: 'emailOverdueReceivables', label: isPl ? 'Przeterminowane płatności od klientów (faktury za obsługę)' : 'Overdue customer invoice receivables (billing reminders)' },
                ] : [
                  { key: 'emailUnpaidTaxes', label: isPl ? 'Nadchodzące terminy płatności podatków i ZUS (20. dzień miesiąca)' : 'Upcoming tax & ZUS payment deadlines (20th of the month)' },
                  { key: 'emailJpkV7Filing', label: isPl ? 'Przypomnienie o terminie złożenia deklaracji JPK_V7 / VAT (25. dzień miesiąca)' : 'Monthly JPK_V7 / VAT declaration deadline reminder (25th of the month)' },
                  { key: 'emailKsefIncoming', label: isPl ? 'Nowe faktury kosztowe pobrane z KSeF' : 'New cost invoices downloaded from KSeF' },
                  { key: 'emailOverdueReceivables', label: isPl ? 'Przeterminowane płatności od klientów (należności)' : 'Overdue customer invoice receivables' },
                ]).map(item => (
                  <label key={item.key} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.86rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(formData.notificationSettings?.[item.key] !== false)}
                      onChange={e => handleNotificationChange(item.key, e.target.checked)}
                      style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
                {!isAccountant && (() => {
                  const autoAcctStatus = validateAccountantAutoSendPrereqs(formData, { lang: formData.language || 'en' });
                  const isAutoAcctChecked = Boolean(formData.autoSendAccountantPack) && autoAcctStatus.ok;
                  const showMissingWarning = !autoAcctStatus.ok;
                  return (
                    <div style={{ marginTop: '0.35rem', paddingTop: '0.55rem', borderTop: '1px dashed hsla(var(--text-primary) / 0.12)', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.86rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={isAutoAcctChecked}
                          onChange={e => {
                            if (e.target.checked && !autoAcctStatus.ok) {
                              toast.warning(autoAcctStatus.message, { duration: 5500 });
                              return;
                            }
                            setFormData(p => ({ ...p, autoSendAccountantPack: e.target.checked }));
                          }}
                          style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                        />
                        <span>
                          {isPl
                            ? 'Automatycznie wysyłaj miesięczne zestawienie do księgowego (1–5 dzień miesiąca)'
                            : 'Automatically email monthly tax summary to accountant (1st–5th of each month)'}
                        </span>
                      </label>

                      {showMissingWarning ? (
                        <div style={{
                          marginLeft: '1.5rem',
                          padding: '0.55rem 0.75rem',
                          borderRadius: '8px',
                          backgroundColor: 'hsla(38, 92%, 50%, 0.08)',
                          border: '1px solid hsla(38, 92%, 50%, 0.25)',
                          fontSize: '0.78rem',
                          color: 'hsl(var(--text-secondary))',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.4rem'
                        }}>
                          <div>
                            <strong style={{ color: 'hsl(38, 92%, 50%)' }}>
                              {isPl ? 'Wymagane przed włączeniem:' : 'Required before enabling:'}
                            </strong>{' '}
                            {autoAcctStatus.missing.join(isPl ? ' oraz ' : ' & ')}
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                            {autoAcctStatus.missingAccountantEmail && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ fontSize: '0.74rem', padding: '0.2rem 0.6rem', minHeight: '28px' }}
                                onClick={() => {
                                  setActiveTab('company');
                                  setOpenSections(prev => ({ ...prev, accountantData: true }));
                                }}
                              >
                                {isPl ? 'Dodaj e-mail księgowego →' : 'Add Accountant Email →'}
                              </button>
                            )}
                            {autoAcctStatus.missingSmtp && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ fontSize: '0.74rem', padding: '0.2rem 0.6rem', minHeight: '28px' }}
                                onClick={() => setOpenSections(prev => ({ ...prev, smtpConfig: true }))}
                              >
                                {isPl ? 'Skonfiguruj SMTP ↓' : 'Configure SMTP ↓'}
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div style={{ marginLeft: '1.5rem', fontSize: '0.76rem', color: 'hsl(var(--accent-success))' }}>
                          ✓ {isPl
                            ? `Gotowe — odbiorca: ${String(formData.accountantEmail).trim()} (SMTP: ${String(formData.smtpHost).trim()})`
                            : `Ready — recipient: ${String(formData.accountantEmail).trim()} (SMTP: ${String(formData.smtpHost).trim()})`}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Push Notifications */}
            {!isAccountant && (
            <div style={{ borderTop: '1px solid hsla(var(--text-primary) / 0.08)', paddingTop: '1.25rem' }}>
              <h4 style={{ fontSize: '0.92rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', marginBottom: '0.75rem' }}>
                {isPl ? 'Powiadomienia push w aplikacji:' : 'Push notifications:'}
              </h4>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', paddingLeft: '0.5rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.86rem', fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(formData.notificationSettings?.pushEnabled !== false)}
                    onChange={e => handleNotificationChange('pushEnabled', e.target.checked)}
                    style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))' }}
                  />
                  <span>{isPl ? 'Wysyłaj powiadomienia push' : 'Send push notifications'}</span>
                </label>

                {formData.notificationSettings?.pushEnabled !== false && (
                  <div style={{ paddingLeft: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.25rem' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(formData.notificationSettings?.pushSettlementAmount !== false)}
                        onChange={e => handleNotificationChange('pushSettlementAmount', e.target.checked)}
                        style={{ width: '14px', height: '14px', accentColor: 'hsl(var(--accent-primary))' }}
                      />
                      <span>{isPl ? 'Rozliczenia księgowe — Wprowadzona kwota podatku / ZUS do zapłaty' : 'Accounting settlement — Calculated tax/ZUS amount ready for payment'}</span>
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(formData.notificationSettings?.pushSettlementDeadline !== false)}
                        onChange={e => handleNotificationChange('pushSettlementDeadline', e.target.checked)}
                        style={{ width: '14px', height: '14px', accentColor: 'hsl(var(--accent-primary))' }}
                      />
                      <span>{isPl ? 'Nadchodzący termin płatności podatku / ZUS' : 'Upcoming tax/ZUS payment deadline'}</span>
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(formData.notificationSettings?.pushAssignedDoc !== false)}
                        onChange={e => handleNotificationChange('pushAssignedDoc', e.target.checked)}
                        style={{ width: '14px', height: '14px', accentColor: 'hsl(var(--accent-primary))' }}
                      />
                      <span>{isPl ? 'Dokumenty — Nowa faktura odebrana z KSeF' : 'Documents — New invoice received from KSeF'}</span>
                    </label>
                  </div>
                )}
              </div>
            </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>

          {/* Previews of every client email the app sends (same templates as InvoiceList / cyclic scheduler) */}
          {!isAccountant && (() => {
            const sample = {
              invoiceNumber: '1/12/2026', issueDate: '2026-12-01', dueDate: '2026-12-15', currency: 'PLN',
              summary: { gross: 1230 }, payments: [{ amount: 500 }], buyer: { email: 'client@example.com' }
            };
            const kinds = [
              ['invoice', isPl ? 'Wysłanie faktury' : 'Sending an invoice'],
              ['reminder', isPl ? 'Przypomnienie o płatności' : 'Payment reminder'],
              ['call', isPl ? 'Wezwanie do zapłaty' : 'Request for payment'],
              ['thankyou', isPl ? 'Podziękowanie za wpłatę' : 'Thank-you for payment'],
              ['cyclic', isPl ? 'Faktura cykliczna (automatycznie)' : 'Recurring invoice (automatic)']
            ];
            return (
              <CollapsiblePanel
                id="emailPreviews"
                title={isPl ? 'Podgląd e-maili do klientów' : 'Client email previews'}
                openSections={openSections}
                onToggle={toggleSection}
              >
                <p style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', margin: '0 0 0.5rem' }}>
                  {isPl ? 'Przykładowa faktura 1 230,00 PLN, wpłacone 500,00 PLN. Dane firmy z Twoich ustawień.' : 'Sample invoice 1,230.00 PLN with 500.00 PLN paid. Company details come from your settings.'}
                </p>
                {kinds.map(([kind, label]) => (
                  <details key={kind} style={{ marginBottom: '0.5rem' }}>
                    <summary style={{ cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>{label}</summary>
                    <EmailPreview email={buildInvoiceEmail(kind, sample, formData, kind === 'thankyou' ? { amount: 500 } : {})} to={sample.buyer.email} />
                  </details>
                ))}
              </CollapsiblePanel>
            );
          })()}

          {/* Email Reminder Status Card */}
          {!isAccountant && (() => {
            const isSmtpConfigured = Boolean(formData.smtpHost?.trim() && formData.smtpUser?.trim() && formData.smtpPass?.trim());
            return (
              <CollapsiblePanel
                id="emailReminders"
                title={isPl ? 'Przypomnienia e-mail o podatkach' : 'Email Tax & ZUS Reminders'}
                openSections={openSections}
                onToggle={toggleSection}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.5rem' }}>

                  {formData.taxAlertsEnabled && !isSmtpConfigured && (
                    <span style={{
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      padding: '0.25rem 0.65rem',
                      borderRadius: '20px',
                      backgroundColor: 'hsla(38, 92%, 50%, 0.15)',
                      color: 'hsl(38, 92%, 50%)',
                      border: '1px solid hsla(38, 92%, 50%, 0.3)'
                    }}>
                      {isPl ? 'Wymaga konfiguracji SMTP' : 'SMTP Configuration Required'}
                    </span>
                  )}

                  {formData.taxAlertsEnabled && isSmtpConfigured && (
                    <span style={{
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      padding: '0.25rem 0.65rem',
                      borderRadius: '20px',
                      backgroundColor: 'hsla(var(--accent-success) / 0.15)',
                      color: 'hsl(var(--accent-success))',
                      border: '1px solid hsla(var(--accent-success) / 0.3)'
                    }}>
                      ✓ {isPl ? 'Aktywne i gotowe do wysyłki' : 'Active & Ready'}
                    </span>
                  )}
                </div>

                <p style={{ fontSize: '0.86rem', color: 'hsl(var(--text-secondary))', margin: '0 0 1.25rem 0', lineHeight: 1.5 }}>
                  {isPl
                    ? 'Przypomnienia e-mail automatycznie informują o zbliżających się terminach płatności podatków (PIT, VAT-7) i składek ZUS. Są wysyłane na jeden dzień przed terminem oraz w dniu terminu.'
                    : 'Automated email reminders notify you about upcoming tax (PIT, VAT-7) and ZUS payment deadlines one day prior and on the due date.'
                  }
                </p>

                {formData.taxAlertsEnabled && !isSmtpConfigured && (
                  <div style={{
                    padding: '0.85rem 1rem',
                    borderRadius: '8px',
                    backgroundColor: 'hsla(38, 92%, 50%, 0.08)',
                    border: '1px solid hsla(38, 92%, 50%, 0.25)',
                    marginBottom: '1rem',
                    fontSize: '0.84rem',
                    lineHeight: 1.5,
                    color: 'hsl(var(--text-primary))'
                  }}>
                    <strong style={{ color: 'hsl(38, 92%, 50%)' }}>
                      {isPl ? 'Serwer pocztowy SMTP nie jest jeszcze podłączony:' : 'SMTP Server Not Connected Yet:'}
                    </strong>
                    <div style={{ marginTop: '0.25rem', color: 'hsl(var(--text-secondary))' }}>
                      {isPl
                        ? 'Wiadomości e-mail nie mogą zostać wysłane, dopóki nie uzupełnisz konfiguracji serwera SMTP w poniższej sekcji. Niezależnie od poczty e-mail, terminy podatków są zawsze monitorowane i widoczne na Twoim pulpicie oraz w Kalendarzu Podatkowym.'
                        : 'Outgoing emails cannot be dispatched until you fill in the SMTP server settings below. Regardless of SMTP, deadlines are always actively tracked in your Dashboard and Tax Calendar.'}
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.85rem 0', borderTop: '1px solid hsla(var(--text-primary) / 0.08)', borderBottom: '1px solid hsla(var(--text-primary) / 0.08)' }}>
                  <div style={{ fontSize: '0.9rem' }}>
                    <span>{isPl ? 'Aktualny stan przypomnień: ' : 'Currently, reminders are: '}</span>
                    <strong style={{
                      color: !formData.taxAlertsEnabled
                        ? 'hsl(var(--text-muted))'
                        : (isSmtpConfigured ? 'hsl(var(--accent-success))' : 'hsl(38, 92%, 50%)')
                    }}>
                      {!formData.taxAlertsEnabled
                        ? (isPl ? 'Nieaktywne' : 'Inactive')
                        : (isSmtpConfigured ? (isPl ? 'Aktywne (SMTP podłączony)' : 'Active (SMTP Connected)') : (isPl ? 'Włączone (Brak SMTP)' : 'Enabled (Missing SMTP)'))}
                    </strong>
                  </div>

                  <button
                    type="button"
                    onClick={() => setFormData(p => ({ ...p, taxAlertsEnabled: !p.taxAlertsEnabled }))}
                    className="btn btn-secondary"
                    style={{ fontSize: '0.8rem', padding: '0.35rem 0.8rem' }}
                  >
                    {formData.taxAlertsEnabled ? (isPl ? 'Dezaktywuj' : 'Deactivate') : (isPl ? 'Aktywuj' : 'Activate')}
                  </button>
                </div>
              </CollapsiblePanel>
            );
          })()}

          {/* Outgoing SMTP Configuration Card */}
          <CollapsiblePanel
            id="smtpConfig"
            title={isPl ? 'Konfiguracja serwera pocztowego SMTP' : 'Outgoing SMTP Server Configuration'}
            openSections={openSections}
            onToggle={toggleSection}
          >

            <div className="settings-form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label">SMTP Host</label>
                <input
                  type="text"
                  name="smtpHost"
                  className="form-input"
                  value={formData.smtpHost || ''}
                  onChange={handleChange}
                  placeholder="e.g. smtp.gmail.com"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Port</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  name="smtpPort"
                  className="form-input"
                  value={formData.smtpPort ?? '587'}
                  onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: false, allowNegative: false, lang: formData.language || 'en', onReject: (msg) => toast.warning(msg) })}
                  onChange={handleChange}
                  placeholder="587 / 465"
                />
              </div>

              <div className="form-group">
                <label className="form-label">SMTP Username / Email</label>
                <input
                  type="text"
                  name="smtpUser"
                  className="form-input"
                  value={formData.smtpUser || ''}
                  onChange={handleChange}
                  placeholder="e.g. invoice@company.com"
                />
              </div>

              <div className="form-group">
                <div className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <span>SMTP Password / App Password</span>
                  {formData.smtpPass === MASKED_SECRET && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.1rem 0.5rem', borderRadius: '999px', backgroundColor: 'hsla(var(--accent-success) / 0.15)', color: 'hsl(var(--accent-success))' }}>
                        ✓ {isPl ? 'Zapisane' : 'Saved'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFormData(p => ({ ...p, smtpPass: '' }))}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.72rem', color: 'hsl(var(--text-muted))', textDecoration: 'underline' }}
                      >
                        {isPl ? 'Wyczyść' : 'Clear'}
                      </button>
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  name="smtpPass"
                  autoComplete="new-password"
                  data-lpignore="true"
                  className="form-input"
                  value={formData.smtpPass === MASKED_SECRET ? '' : (formData.smtpPass || '')}
                  onChange={handleChange}
                  placeholder={formData.smtpPass === MASKED_SECRET
                    ? (isPl ? 'Zapisane (ukryte) — wpisz nowe hasło, aby zmienić' : 'Saved (hidden) — type a new password to replace')
                    : (isPl ? 'Wpisz hasło SMTP' : 'Enter SMTP password')}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.25rem' }}>
              <button
                type="button"
                onClick={handleSendTestAlert}
                disabled={testAlertLoading}
                className="btn btn-secondary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                {testAlertLoading ? <RefreshCw size={14} className="spin" /> : <Mail size={14} />}
                {isPl ? 'Wyślij testowy e-mail' : 'Send Test Alert'}
              </button>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>
        </div>
      )}

      {/* TAB 6: AUTOMATION & INTEGRATIONS */}
      {activeTab === 'automation' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <CollapsiblePanel
            id="automationRules"
            title={isPl ? 'Reguły automatyzacji' : 'Automation Rules'}
            openSections={openSections}
            onToggle={toggleSection}
          >

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {(() => {
                const isKsefEnabled = Boolean(formData.autoKsefSync);
                const hasKsefToken = Boolean((formData.ksefToken && formData.ksefToken.trim()) || formData.ksefSessionActive || formData.ksefConnected);
                const ksefBadgeClass = !isKsefEnabled
                  ? 'badge-unified-neutral'
                  : (hasKsefToken ? 'badge-unified-success' : 'badge-unified-warning');
                const ksefBadgeText = !isKsefEnabled
                  ? (isPl ? '○ Wyłączony' : '○ Inactive')
                  : (hasKsefToken ? (isPl ? '● Połączono z KSeF' : '● Connected') : (isPl ? ' Wymagana autoryzacja KSeF' : ' KSeF Auth Needed'));
                const ksefDesc = !isKsefEnabled
                  ? (isPl ? 'Brak zaplanowanych zadań w tle' : 'No background tasks scheduled')
                  : (hasKsefToken
                    ? (isPl
                        ? 'Aktywna metoda: Profil Zaufany (podpis.gov.pl)'
                        : 'Active method: Profil Zaufany (Gov.pl)')
                    : (isPl ? 'Kliknij, aby połączyć przez Profil Zaufany' : 'Click to connect via Profil Zaufany'));

                return (
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      name="autoKsefSync"
                      checked={isKsefEnabled}
                      onChange={handleChange}
                      style={{ width: '18px', height: '18px', accentColor: 'hsl(var(--accent-primary))', marginTop: '0.15rem' }}
                    />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                        {isPl ? 'Automatyczna synchronizacja z KSeF' : 'Automatic KSeF Synchronization'}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                        {isAccountant
                          ? (isPl
                            ? 'Automatycznie wysyłaj wystawione faktury za obsługę księgową do Krajowego Systemu e-Faktur (KSeF). Tylko wysyłka — faktury kosztowe klientów nie są pobierane.'
                            : 'Automatically transmit validated billing sales invoices to the National e-Invoice System (KSeF). Send-only — client cost invoices are not downloaded.')
                          : (isPl
                            ? 'Automatycznie pobieraj nowe faktury kosztowe oraz wysyłaj wystawione faktury do Krajowego Systemu e-Faktur.'
                            : 'Automatically fetch incoming cost invoices and transmit validated sales invoices to the National e-Invoice System.')
                        }
                      </div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.4rem', fontSize: '0.76rem' }}>
                        <span
                          className={`badge-unified ${ksefBadgeClass}`}
                          onClick={(e) => {
                            if (!hasKsefToken && isKsefEnabled) {
                              e.preventDefault();
                              setActiveTab('security');
                            }
                          }}
                          style={{ cursor: (!hasKsefToken && isKsefEnabled) ? 'pointer' : 'default' }}
                        >
                          {ksefBadgeText}
                        </span>
                        <span
                          style={{
                            color: (!hasKsefToken && isKsefEnabled) ? 'hsl(var(--accent-warning))' : 'hsl(var(--text-secondary))',
                            cursor: (!hasKsefToken && isKsefEnabled) ? 'pointer' : 'default'
                          }}
                          onClick={(e) => {
                            if (!hasKsefToken && isKsefEnabled) {
                              e.preventDefault();
                              setActiveTab('security');
                            }
                          }}
                        >
                          {ksefDesc}
                        </span>
                      </div>

                      {/* KSeF Granular Sync Rules (Screenshot 1 & 2 integration) */}
                      {!isAccountant && isKsefEnabled && (
                        <div style={{
                          marginTop: '0.85rem',
                          padding: '0.85rem 1rem',
                          borderRadius: '8px',
                          backgroundColor: 'hsla(var(--text-primary) / 0.03)',
                          border: '1px solid hsla(var(--text-primary) / 0.08)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.75rem'
                        }}>
                          <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'hsl(var(--text-primary))' }}>
                            {isPl ? 'Zakres pobierania e-Faktur z KSeF:' : 'KSeF invoice download scope:'}
                          </div>

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem' }}>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                name="ksefSyncCosts"
                                checked={formData.ksefSyncCosts !== false}
                                onChange={(e) => setFormData(prev => ({ ...prev, ksefSyncCosts: e.target.checked }))}
                                style={{ accentColor: 'hsl(var(--accent-primary))' }}
                              />
                              <span>{isPl ? 'Faktury kosztowe (zakupy)' : 'Cost invoices (purchases)'}</span>
                            </label>

                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                name="ksefSyncSales"
                                checked={formData.ksefSyncSales !== false}
                                onChange={(e) => setFormData(prev => ({ ...prev, ksefSyncSales: e.target.checked }))}
                                style={{ accentColor: 'hsl(var(--accent-primary))' }}
                              />
                              <span>{isPl ? 'Faktury sprzedażowe (wystawione)' : 'Sales invoices (issued)'}</span>
                            </label>
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', maxWidth: '300px' }}>
                            <label style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', fontWeight: 500 }}>
                              {isPl ? 'Pobieraj faktury wystawione od daty:' : 'Download invoices issued from date:'}
                            </label>
                            <input
                              type="date"
                              name="ksefSyncFromDate"
                              value={formData.ksefSyncFromDate || formData.openingDate || ''}
                              min={formData.openingDate || undefined}
                              onChange={(e) => setFormData(prev => ({ ...prev, ksefSyncFromDate: e.target.value }))}
                              className="form-input"
                              style={{ fontSize: '0.82rem', padding: '0.35rem 0.6rem' }}
                            />
                            {formData.openingDate && (
                              <span style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))' }}>
                                {isPl ? `Ograniczone datą założenia firmy: ${formData.openingDate}` : `Bounded by business registration: ${formData.openingDate}`}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </label>
                );
              })()}

              {!isAccountant && (() => {
                const isAutoCatEnabled = Boolean(formData.autoExpenseCategorize);
                const autoCatBadgeClass = !isAutoCatEnabled
                  ? 'badge-unified-neutral'
                  : 'badge-unified-success';
                const autoCatBadgeText = !isAutoCatEnabled
                  ? (isPl ? '○ Wyłączony' : '○ Inactive')
                  : (isPl ? '● Aktywny' : '● Active');
                const autoCatDesc = !isAutoCatEnabled
                  ? (isPl ? 'Ręczne wprowadzanie i przypisywanie kosztów' : 'Manual expense classification')
                  : (isPl ? 'Reguły deterministyczne • Gotowe (uruchamiane automatycznie)' : 'Deterministic Rule Engine • Ready (Triggered automatically)');

                return (
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      name="autoExpenseCategorize"
                      checked={isAutoCatEnabled}
                      onChange={handleChange}
                      style={{ width: '18px', height: '18px', accentColor: 'hsl(var(--accent-primary))', marginTop: '0.15rem' }}
                    />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                        {isPl ? 'Automatyczna kategoryzacja kosztów (reguły)' : 'Automatic Expense Categorization'}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                        {isPl
                          ? 'Automatycznie przypisuj faktury kosztowe do kategorii KUP, proporcji odliczenia VAT oraz stawek na podstawie opisów i kodów GTU.'
                          : 'Automatically classify KSeF and manual expenses into tax-deductible categories, VAT proportions, and vehicle rules.'
                        }
                      </div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.4rem', fontSize: '0.76rem' }}>
                        <span className={`badge-unified ${autoCatBadgeClass}`}>
                          {autoCatBadgeText}
                        </span>
                        <span style={{ color: 'hsl(var(--text-secondary))' }}>
                          {autoCatDesc}
                        </span>
                      </div>
                    </div>
                  </label>
                );
              })()}

              {(() => {
                const isCyclicEnabled = Boolean(formData.autoCyclicInvoices);
                return (
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      name="autoCyclicInvoices"
                      checked={isCyclicEnabled}
                      onChange={handleChange}
                      style={{ width: '18px', height: '18px', accentColor: 'hsl(var(--accent-primary))', marginTop: '0.15rem' }}
                    />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                        {isPl ? 'Automatyczne wystawianie faktur cyklicznych' : 'Automatic Cyclic Invoice Generation'}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
                        {isPl
                          ? 'Generuj i przygotowuj do wysyłki comiesięczne faktury cykliczne w zdefiniowanym dniu miesiąca.'
                          : 'Generate and queue recurring monthly invoices automatically on the configured billing cycle date.'
                        }
                      </div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.4rem', fontSize: '0.76rem' }}>
                        <span className={`badge-unified ${isCyclicEnabled ? 'badge-unified-success' : 'badge-unified-neutral'}`}>
                          {isCyclicEnabled ? (isPl ? '● Aktywny' : '● Active') : (isPl ? '○ Wyłączony' : '○ Inactive')}
                        </span>
                        <span style={{ color: 'hsl(var(--text-secondary))' }}>
                          {isCyclicEnabled
                            ? (isPl ? 'Harmonogram: Codzienny demon serwera • Aktywny' : 'Scheduler: Daily server daemon • Active')
                            : (isPl ? 'Faktury cykliczne wyłączone' : 'Cyclic invoicing disabled')
                          }
                        </span>
                      </div>
                    </div>
                  </label>
                );
              })()}


              {/* Business Suspension / Pause Periods (CEIDG Zawieszenie) */}
              {!isAccountant && (
              <div style={{
                padding: '0.65rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid hsla(var(--border-subtle) / 0.6)',
                backgroundColor: 'hsla(var(--bg-secondary) / 0.35)',
                fontSize: '0.82rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                    {isPl ? 'Okresy zawieszenia działalności (CEIDG / przerwy)' : 'Business Suspension / Pause Periods (CEIDG)'}
                    {formData.ceidgStatus ? ` — ${formData.ceidgStatus}` : ''}
                  </span>
                </div>
                <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.76rem', marginBottom: '0.45rem' }}>
                  {isPl
                    ? 'Pełne miesiące kalendarzowe zawieszenia: 0 zł ZUS i brak ZUS DRA. Uwaga: zawieszenie nie przedłuża 6-mies. Ulgi na Start ani 24-mies. Preferencyjnego ZUS, ale zmniejsza dni aktywności do Małego ZUS Plus (min. 60 dni w roku ubiegłym).'
                    : 'Full calendar months paused: 0 PLN ZUS & no ZUS DRA. Note: pausing does not extend the 6-month Ulga na Start or 24-month Preferential ZUS clock, but reduces active days for Mały ZUS Plus (min. 60 days in prior year).'}
                </div>
                {Array.isArray(formData.suspensionPeriods) && formData.suspensionPeriods.map((sp, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.35rem', flexWrap: 'wrap' }}>
                    <input
                      type="date"
                      value={sp?.start || ''}
                      onChange={(e) => {
                        const next = [...formData.suspensionPeriods];
                        next[idx] = { ...next[idx], start: e.target.value };
                        setFormData(prev => ({ ...prev, suspensionPeriods: next }));
                      }}
                      aria-label={isPl ? 'Data zawieszenia od' : 'Pause start date'}
                      style={{ padding: '0.25rem 0.45rem', fontSize: '0.8rem' }}
                    />
                    <span>→</span>
                    <input
                      type="date"
                      value={sp?.end || ''}
                      onChange={(e) => {
                        const next = [...formData.suspensionPeriods];
                        next[idx] = { ...next[idx], end: e.target.value };
                        setFormData(prev => ({ ...prev, suspensionPeriods: next }));
                      }}
                      aria-label={isPl ? 'Data wznowienia / końca zawieszenia' : 'Pause end date'}
                      style={{ padding: '0.25rem 0.45rem', fontSize: '0.8rem' }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem', color: 'hsl(var(--accent-danger))' }}
                      onClick={() => {
                        const next = formData.suspensionPeriods.filter((_, i) => i !== idx);
                        setFormData(prev => ({ ...prev, suspensionPeriods: next }));
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.5rem' }}>
              <button type="button" onClick={handleSaveAll} className="btn btn-primary" style={{ minWidth: '110px' }}>
                {isPl ? 'Zapisz' : 'Save'}
              </button>
            </div>
          </CollapsiblePanel>
        </div>
      )}

      {/* Success Modal */}
      {saveSuccess && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setSaveSuccess(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{
            padding: '2.25rem 2rem',
            maxWidth: '440px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '1.1rem',
            border: '1px solid hsla(var(--accent-success) / 0.4)',
            boxShadow: 'var(--shadow-lg)'
          }}>
            <div style={{
              width: '54px',
              height: '54px',
              borderRadius: '50%',
              backgroundColor: 'hsla(var(--accent-success) / 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'hsl(var(--accent-success))'
            }}>
              <CheckCircle size={32} />
            </div>
            <h3 style={{ fontSize: '1.35rem', fontWeight: 700, margin: 0 }}>
              {isPl ? 'Ustawienia zapisane!' : 'Settings Saved!'}
            </h3>
            <p style={{ fontSize: '0.92rem', color: 'hsl(var(--text-secondary))', margin: 0, lineHeight: 1.5 }}>
              {isPl
                ? 'Twoja konfiguracja została pomyślnie zaktualizowana i zapisana.'
                : 'Your configuration and settings have been successfully updated.'
              }
            </p>
            <button
              type="button"
              className="btn btn-primary"
              style={{ minWidth: '130px', marginTop: '0.5rem' }}
              onClick={() => setSaveSuccess(false)}
            >
              OK
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* 2FA Setup Modal */}
      {twoFactorModalOpen && twoFactorSetupData && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setTwoFactorModalOpen(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{
            padding: '2rem',
            maxWidth: '520px',
            width: '92%',
            border: '1px solid hsla(var(--accent-primary) / 0.3)',
            boxShadow: 'var(--shadow-lg)',
            maxHeight: '90vh',
            overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Smartphone size={22} style={{ color: 'hsl(var(--accent-primary))' }} />
                {isPl ? 'Konfiguracja 2FA i Klucza Odzyskiwania' : 'Setup 2FA & Emergency Recovery Key'}
              </h3>
              <button
                type="button"
                onClick={() => setTwoFactorModalOpen(false)}
                style={{ background: 'none', border: 'none', color: 'hsl(var(--text-secondary))', cursor: 'pointer', padding: '0.2rem' }}
              >
                ✕
              </button>
            </div>

            {/* Step 1: Scan QR Code */}
            <div style={{ marginBottom: '1.5rem', textAlign: 'center' }}>
              <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'hsl(var(--text-primary))', marginBottom: '0.5rem', textAlign: 'left' }}>
                {isPl ? '1. Zeskanuj kod QR aparatem w telefonie:' : '1. Scan this QR code with your phone camera:'}
              </div>
              <div style={{ padding: '0.75rem', backgroundColor: '#ffffff', borderRadius: '12px', display: 'inline-block', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}>
                <img src={twoFactorSetupData.qrCode} alt="2FA QR Code" style={{ width: '190px', height: '190px', display: 'block' }} />
              </div>
              <div style={{ marginTop: '0.6rem', fontSize: '0.78rem', color: 'hsl(var(--text-secondary))' }}>
                {isPl ? 'Google Authenticator • Apple Hasła • 1Password • Microsoft Authenticator' : 'Google Authenticator • Apple Passwords • 1Password • Microsoft Authenticator'}
              </div>
              <div style={{ marginTop: '0.4rem', fontSize: '0.75rem', fontFamily: 'monospace', color: 'hsl(var(--text-secondary))', userSelect: 'all' }}>
                {isPl ? 'Klucz tekstowy:' : 'Manual Secret:'} <strong>{twoFactorSetupData.secret}</strong>
              </div>
            </div>

            {/* Step 2: Emergency Recovery Key (Zero-SMTP) */}
            <div style={{
              marginBottom: '1.5rem',
              padding: '1rem',
              backgroundColor: 'hsla(var(--accent-warning) / 0.08)',
              border: '1px solid hsla(var(--accent-warning) / 0.3)',
              borderRadius: '10px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'hsl(var(--accent-warning))', fontWeight: 700, fontSize: '0.86rem', marginBottom: '0.35rem' }}>
                <Key size={16} />
                <span>{isPl ? '2. Twój Klucz Odzyskiwania (Zapisz teraz!)' : '2. Your Emergency Recovery Key (Save now!)'}</span>
              </div>
              <p style={{ margin: '0 0 0.6rem 0', fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.4 }}>
                {isPl
                  ? 'Zapisz ten klucz w bezpiecznym miejscu (Apple Notatki, menedżer haseł). Pozwoli Ci on zresetować hasło bez poczty SMTP, jeśli zgubisz telefon.'
                  : 'Store this key in Apple Notes or password manager. It allows you to reset your password without email/SMTP if you ever lose your phone.'}
              </p>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.55rem 0.85rem', backgroundColor: '#0f172a', color: '#f8fafc', borderRadius: '8px', fontFamily: 'monospace', fontWeight: 700, fontSize: '0.95rem' }}>
                <span>{twoFactorSetupData.recoveryKey}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(twoFactorSetupData.recoveryKey);
                    toast.success(isPl ? 'Skopiowano Klucz Odzyskiwania do schowka!' : 'Recovery Key copied to clipboard!');
                  }}
                  className="btn btn-secondary"
                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                >
                  <Copy size={13} />
                  <span>{isPl ? 'Kopiuj' : 'Copy'}</span>
                </button>
              </div>
            </div>

            {/* Step 3: Confirm with 6-digit code */}
            <form onSubmit={handleConfirm2Fa}>
              <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'hsl(var(--text-primary))', marginBottom: '0.4rem' }}>
                {isPl ? '3. Wpisz 6-cyfrowy kod z telefonu, aby zatwierdzić:' : '3. Enter the 6-digit code from your phone to verify:'}
              </div>
              <input
                type="text"
                maxLength={6}
                autoFocus
                placeholder="000000"
                className="form-input"
                style={{ textAlign: 'center', fontSize: '1.4rem', letterSpacing: '0.3em', fontWeight: 700, padding: '0.6rem' }}
                value={twoFactorVerifyCode}
                onChange={e => setTwoFactorVerifyCode(e.target.value.replace(/\D/g, ''))}
              />

              {twoFactorError && (
                <div style={{ color: 'hsl(var(--accent-danger))', fontSize: '0.82rem', marginTop: '0.5rem', fontWeight: 600 }}>
                  {twoFactorError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.25rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setTwoFactorModalOpen(false)}
                >
                  {isPl ? 'Anuluj' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={twoFactorLoading || twoFactorVerifyCode.length !== 6}
                >
                  {twoFactorLoading ? (isPl ? 'Weryfikacja...' : 'Verifying...') : (isPl ? 'Aktywuj 2FA' : 'Activate 2FA')}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* View Recovery Key Modal */}
      {showRecoveryKeyModal && twoFactorStatus.recoveryKey && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setShowRecoveryKeyModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{
            padding: '2rem',
            maxWidth: '460px',
            width: '92%',
            border: '1px solid hsla(var(--text-primary) / 0.15)',
            boxShadow: 'var(--shadow-lg)'
          }}>
            <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.2rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Key size={20} style={{ color: 'hsl(var(--accent-primary))' }} />
              {isPl ? 'Twój Klucz Odzyskiwania' : 'Your Emergency Recovery Key'}
            </h3>
            <p style={{ margin: '0 0 1rem 0', fontSize: '0.84rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
              {isPl
                ? 'Użyj tego klucza, jeśli zapomnisz hasła lub utracisz dostęp do telefonu. Działa w 100% offline bez serwera pocztowego.'
                : 'Use this key if you forget your password or lose access to your authenticator app. Works 100% offline without email.'}
            </p>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', backgroundColor: '#0f172a', color: '#f8fafc', borderRadius: '8px', fontFamily: 'monospace', fontWeight: 700, fontSize: '1.1rem', marginBottom: '1.25rem' }}>
              <span>{twoFactorStatus.recoveryKey}</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(twoFactorStatus.recoveryKey);
                  toast.success(isPl ? 'Skopiowano do schowka!' : 'Copied to clipboard!');
                }}
                className="btn btn-secondary"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.78rem' }}
              >
                {isPl ? 'Kopiuj' : 'Copy'}
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary" onClick={() => setShowRecoveryKeyModal(false)}>
                {isPl ? 'Zamknij' : 'Close'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Disable 2FA Modal */}
      {showDisable2FaModal && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setShowDisable2FaModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{
            padding: '2rem',
            maxWidth: '440px',
            width: '92%',
            border: '1px solid hsla(var(--accent-danger) / 0.3)',
            boxShadow: 'var(--shadow-lg)'
          }}>
            <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--accent-danger))' }}>
              {isPl ? 'Wyłączyć 2FA?' : 'Disable Two-Factor Authentication?'}
            </h3>
            <p style={{ margin: '0 0 1rem 0', fontSize: '0.84rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
              {isPl
                ? 'Wyłączenie 2FA obniży bezpieczeństwo Twojego konta. Wprowadź hasło, aby potwierdzić:'
                : 'Disabling 2FA lowers your account security. Please confirm with your current password:'}
            </p>
            <form onSubmit={handleDisable2Fa}>
              <input
                type="password"
                placeholder={isPl ? 'Wpisz swoje hasło' : 'Enter your password'}
                className="form-input"
                autoFocus
                value={disablePassword}
                onChange={e => setDisablePassword(e.target.value)}
                required
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.25rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowDisable2FaModal(false)}>
                  {isPl ? 'Anuluj' : 'Cancel'}
                </button>
                <button type="submit" className="btn btn-danger" disabled={twoFactorLoading || !disablePassword}>
                  {twoFactorLoading ? (isPl ? 'Wyłączanie...' : 'Disabling...') : (isPl ? 'Potwierdź wyłączenie' : 'Confirm Disable')}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Data Safety & RODO Disclosure Modal */}
      <DataSafetyModal
        isOpen={showDataSafetyModal}
        onClose={() => setShowDataSafetyModal(false)}
        lang={lang}
      />

      {/* UPL-1 Power of Attorney Helper Modal */}
      {showUplModal && (
        <UplModal
          settings={{ ...settings, ...formData }}
          onClose={() => setShowUplModal(false)}
          isPl={isPl}
        />
      )}

      {/* VAT-R Mode Change Assistant Modal */}
      {showVatRModal && (
        <VatRChangeModal
          settings={{ ...settings, ...formData }}
          currentPeriod={formData.vatFilingPeriod || 'monthly'}
          startDate={formData.vatFilingPeriodStartDate || formData.openingDate}
          onSaveModeChange={(updates) => {
            const nextData = { ...formData, ...updates };
            setFormData(nextData);
            if (onSaveSettings) {
              onSaveSettings({ ...settings, ...nextData });
            }
          }}
          onClose={() => setShowVatRModal(false)}
          isPl={isPl}
        />
      )}

      {/* Delete Account & Wipe Data Modal */}
      {showDeleteAccountModal && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setShowDeleteAccountModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{
            padding: '2rem',
            maxWidth: '460px',
            width: '92%',
            border: '1px solid hsla(var(--accent-danger) / 0.35)',
            boxShadow: 'var(--shadow-lg)'
          }}>
            <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--accent-danger))', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Trash2 size={20} />
              <span>{isPl ? 'Trwale usunąć konto i wszystkie dane?' : 'Permanently Delete Account & Data?'}</span>
            </h3>
            <p style={{ margin: '0 0 1rem 0', fontSize: '0.84rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5 }}>
              {isPl
                ? `Ta operacja jest nieodwracalna (RODO Art. 17). Wszystkie Twoje faktury, wydatki, pliki PDF oraz ustawienia zostaną trwale usunięte. Aby potwierdzić, wpisz poniżej swoją nazwę użytkownika (${(formData.username || localStorage.getItem('username') || '').toLowerCase()}):`
                : `This action is irreversible (GDPR Art. 17). All your invoices, expenses, PDF files, and settings will be permanently wiped. To confirm, type your exact username (${(formData.username || localStorage.getItem('username') || '').toLowerCase()}) below:`}
            </p>
            <form onSubmit={handleDeleteAccount}>
              <input
                type="text"
                placeholder={(formData.username || localStorage.getItem('username') || '').toLowerCase()}
                className="form-input"
                autoFocus
                value={deleteConfirmText}
                onChange={e => setDeleteConfirmText(e.target.value)}
                required
              />
              <input
                type="password"
                placeholder={isPl ? 'Hasło do konta' : 'Account password'}
                aria-label={isPl ? 'Hasło do konta' : 'Account password'}
                className="form-input"
                autoComplete="current-password"
                style={{ marginTop: '0.6rem' }}
                value={deletePassword}
                onChange={e => setDeletePassword(e.target.value)}
                required
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.25rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowDeleteAccountModal(false)}>
                  {isPl ? 'Anuluj' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="btn btn-danger"
                  disabled={deleteConfirmText.trim().toLowerCase() !== (formData.username || localStorage.getItem('username') || '').toLowerCase()}
                >
                  {isPl ? 'Usuń bezpowrotnie' : 'Permanently Delete'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

    </div>
    </CollapsibleHoverContext.Provider>
  );
}
