import React, { useState, useEffect, useMemo, useCallback, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { guardNumericKeyDown, sanitizeDecimalInput } from '../utils/inputValidation';
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  Building2,
  Car,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Flag,
  FolderArchive,
  LayoutDashboard,
  LayoutGrid,
  List,
  Link2,
  LogOut,
  MoreVertical,
  Mail,
  MapPin,
  Moon,
  PauseCircle,
  Phone,
  PiggyBank,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import { API_BASE_URL } from '../utils/config';
import {
  computeMonthlyZusBreakdown,
  computePriorDecemberSeed,
  createHealthIncomeTracker,
  defaultVehicleDeduction,
  getEffectiveExpenseTaxAmounts,
  getPitRevenueDateYmd,
  getPitExpenseDateYmd,
  getStatutoryParams,
  getZusScheme,
  isUopExemptForMonth
} from '../utils/taxCalculator';
import { generateJpkV7mXml, computeYearVatSchedule } from '../utils/jpkGenerator';
import { generateZusDraPdf } from '../utils/officialFormsPdf';
import { exportMonthAccountantZip, normalizeDateToYmd } from '../utils/accountantExport';
import { generateTaxMicroaccount, generateZusAccount, formatIBAN } from '../utils/validation';
import { getCanonicalPaymentKey } from '../utils/paymentKeys';
import { getWarsawDateParts } from '../utils/taxBaseline';
import { isClientFrozen } from '../utils/accountantNotifications';
import { withViewTransition } from '../utils/viewTransition';

const InvoiceCreator = lazy(() => import('./InvoiceCreator'));
const EurekaKisPanel = lazy(() => import('./EurekaKisPanel'));
const InvoiceList = lazy(() => import('./InvoiceList'));
const Settings = lazy(() => import('./Settings'));

const EXPENSE_CATEGORIES = [
  { id: 'Office', en: 'Office & Supplies', pl: 'Biuro i materiały' },
  { id: 'Software', en: 'Software & SaaS', pl: 'Oprogramowanie i SaaS' },
  { id: 'Marketing', en: 'Marketing & Ads', pl: 'Marketing i reklama' },
  { id: 'Services', en: 'Professional Services', pl: 'Usługi obce / doradztwo' },
  { id: 'Car', en: 'Company Car / Fuel', pl: 'Samochód / paliwo' },
  { id: 'Equipment', en: 'Hardware & Equipment', pl: 'Sprzęt i wyposażenie' },
  { id: 'Utilities', en: 'Internet, Phone & Utilities', pl: 'Internet, telefon i media' },
  { id: 'Other', en: 'Other Business Cost', pl: 'Inne koszty firmowe' }
];

const CAR_DEDUCTIONS = [
  { id: 'private_mixed', en: 'Private Car (50% VAT / 20% KUP)', pl: 'Prywatny (50% VAT / 20% KUP)' },
  { id: 'company_mixed', en: 'Mixed Company Car (50% VAT / 75% KUP)', pl: 'Mieszany firmowy (50% VAT / 75% KUP)' },
  { id: 'company_full', en: '100% Business (VAT-26)', pl: '100% firmowy (VAT-26)' }
];

// App-connected clients = green, off-app (managed) = purple; same colours as their badges
const clientTypeColor = (client) => (client.type === 'linked' ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-purple))');

const clientTaxLabel = (client) => (client.taxScheme === 'flat'
  ? 'Flat 19%'
  : client.taxScheme === 'scale'
    ? 'Scale 12/32%'
    : `Ryczałt ${(Number(client.ryczaltRate || 0.085) * 100).toFixed(1).replace(/\.0$/, '')}%`);

function renderClientAvatar(client, size) {
  const style = { width: size, height: size, borderRadius: '10px', flexShrink: 0 };
  if (client.companyLogo) {
    return <img src={client.companyLogo} alt="" style={{ ...style, objectFit: 'contain', background: '#fff', border: '1px solid hsl(var(--border-color))' }} />;
  }
  const initials = String(client.companyName || '?').replace(/["„”]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return (
    <span aria-hidden="true" style={{ ...style, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: size * 0.36, color: '#fff', background: clientTypeColor(client) }}>
      {initials}
    </span>
  );
}

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_PL = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];

const formatPLN = (val, isPl) =>
  new Intl.NumberFormat(isPl ? 'pl-PL' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(val) || 0) + ' zł';

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, (m - 1) + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(ym, isPl) {
  const [y, m] = ym.split('-').map(Number);
  const name = (isPl ? MONTHS_PL : MONTHS_EN)[(m || 1) - 1] || '';
  return `${name} ${y}`;
}

function getZusTitleCodeInfo(settings, monthStr, isPl) {
  const scheme = getZusScheme(settings?.openingDate, `${monthStr}-01`, settings);
  const uopExempt = isUopExemptForMonth(settings, `${monthStr}-01`);
  if (scheme === 'inactive') return { code: '—', label: isPl ? 'Przed rozpoczęciem JDG' : 'Before JDG opening' };
  if (scheme === 'start') return { code: '05 40 00', label: isPl ? 'Ulga na start (tylko zdrowotna)' : 'Start Relief (Health only)' };
  if (scheme === 'preferential') return { code: '05 70 00', label: isPl ? 'Preferencyjny ZUS (24 mies.)' : 'Preferential ZUS (24 mo)' };
  if (scheme === 'maly_zus_plus') return { code: '05 90 00', label: 'Mały ZUS Plus' };
  return {
    code: '05 10 00',
    label: uopExempt
      ? (isPl ? 'Pełny ZUS (zbieg z UoP — tylko zdrowotna)' : 'Standard ZUS (UoP exempt — Health only)')
      : (isPl ? 'Pełny ZUS (Duży ZUS)' : 'Standard ZUS (Full)')
  };
}

function getExpenseKey(exp) {
  if (!exp) return '';
  return getCanonicalPaymentKey({ ...exp, direction: 'purchase' }) || exp.filename || String(exp.id || exp._id || '');
}

function computeClientMonthEstimate(workspace, monthStr) {
  if (!workspace) return { revenue: 0, costs: 0, pit: 0, vat: 0, zus: 0, social: 0, health: 0 };
  const settings = workspace.settings || {};
  const invoices = Array.isArray(workspace.invoices) ? workspace.invoices : [];
  const expenses = Array.isArray(workspace.expenses) ? workspace.expenses : [];
  const [year, monthNum] = monthStr.split('-').map(Number);
  const yearParams = getStatutoryParams(year);
  const isVatExempt = settings.vatStatus === 'exempt' || settings.vatPayer === false;

  let cumRev = 0;
  let cumCost = 0;
  let cumSocial = 0;
  let cumHealth = 0;
  let prevPitPaid = 0;
  // Same prior-December seed and JPK-based VAT as the client's Dashboard / Tax Filings (shared helpers).
  const { decZus: prevDecZus, janHealthIncome } = computePriorDecemberSeed({ year, invoices, expenses, settings });
  const vatSchedule = isVatExempt ? [] : computeYearVatSchedule({ year, invoices, expenses, settings });
  const mSocial = { 0: prevDecZus.social.total };
  const mHealth = { 0: prevDecZus.health };
  let prevMonthIncome = janHealthIncome;
  const healthIncomeOf = createHealthIncomeTracker();

  let targetResult = { revenue: 0, costs: 0, pit: 0, vat: 0, zus: 0, social: 0, health: 0 };

  for (let m = 1; m <= monthNum; m++) {
    const ms = `${year}-${String(m).padStart(2, '0')}`;
    const pitInv = invoices.filter(i => {
      const d = getPitRevenueDateYmd(i, settings, `${ms}-28`);
      return d && d.startsWith(ms);
    });
    const pitExp = expenses.filter(e => {
      const d = getPitExpenseDateYmd(e, settings);
      return d && d.startsWith(ms);
    });

    const rev = pitInv.reduce((s, i) => s + (Number(i.summaryPln?.net ?? i.summary?.net ?? i.netAmount) || 0), 0);
    const costs = pitExp.reduce((s, e) => s + getEffectiveExpenseTaxAmounts(e, settings).netPln, 0);
    const vatToPay = vatSchedule[m - 1]?.vatToPay || 0;

    cumRev += rev;
    cumCost += costs;
    const socPaid = mSocial[m - 1] || 0;
    const hlthPaid = mHealth[m - 1] || 0;
    cumSocial += socPaid;
    cumHealth += hlthPaid;

    const zb = computeMonthlyZusBreakdown({
      settings,
      year,
      month: m,
      prevMonthIncomeForHealth: prevMonthIncome,
      cumulativeYtdRevenue: cumRev,
      cumulativeYtdSocialPaid: cumSocial
    });
    mSocial[m] = zb.social.total;
    mHealth[m] = zb.health;
    prevMonthIncome = healthIncomeOf(rev - costs - socPaid, rev !== 0 || costs !== 0);

    let pit = 0;
    if (settings.taxScheme === 'scale') {
      const base = Math.round(Math.max(0, cumRev - cumCost - cumSocial));
      const taxYtd = base <= 120000 ? Math.max(0, base * 0.12 - 3600) : 10800 + (base - 120000) * 0.32;
      pit = Math.max(0, Math.round(taxYtd - prevPitPaid));
      prevPitPaid += pit;
    } else if (settings.taxScheme === 'flat') {
      const dedH = Math.min(yearParams.flatTaxHealthCap, cumHealth);
      const base = Math.round(Math.max(0, cumRev - cumCost - cumSocial - dedH));
      const taxYtd = base * 0.19;
      pit = Math.max(0, Math.round(taxYtd - prevPitPaid));
      prevPitPaid += pit;
    } else {
      const base = Math.round(Math.max(0, cumRev - cumSocial - cumHealth * 0.5));
      const taxYtd = Math.round(base * (Number(settings.ryczaltRate) || 0.085));
      pit = Math.max(0, Math.round(taxYtd - prevPitPaid));
      prevPitPaid += pit;
    }

    if (m === monthNum) {
      targetResult = {
        revenue: Math.round(rev * 100) / 100,
        costs: Math.round(costs * 100) / 100,
        pit,
        vat: vatToPay,
        zus: Math.round(zb.total * 100) / 100,
        social: Math.round(zb.social.total * 100) / 100,
        health: Math.round(zb.health * 100) / 100
      };
    }
  }

  return targetResult;
}

function parseSimpleKsefXml(xmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const getTag = (root, name) => {
    const els = root?.getElementsByTagName('*') || [];
    for (let i = 0; i < els.length; i++) {
      if (els[i].localName === name) return (els[i].textContent || '').trim();
    }
    return '';
  };
  const getEl = (name) => {
    const els = doc.getElementsByTagName('*');
    for (let i = 0; i < els.length; i++) {
      if (els[i].localName === name) return els[i];
    }
    return null;
  };
  const p1 = getEl('Podmiot1');
  const p2 = getEl('Podmiot2');
  const fa = getEl('Fa');
  if (!fa) throw new Error('Invalid KSeF XML (missing <Fa> node).');
  const net = ['P_13_1', 'P_13_2', 'P_13_3', 'P_13_6_1', 'P_13_7', 'P_13_8', 'P_13_9']
    .reduce((sum, tag) => sum + (Number(getTag(fa, tag)) || 0), 0);
  const vat = ['P_14_1', 'P_14_2', 'P_14_3']
    .reduce((sum, tag) => sum + (Number(getTag(fa, tag)) || 0), 0);
  const gross = Number(getTag(fa, 'P_15')) || (net + vat);
  return {
    invoiceNumber: getTag(fa, 'P_2') || 'KSeF-XML',
    issueDate: getTag(fa, 'P_1') || getWarsawDateParts(new Date()).ymd,
    saleDate: getTag(fa, 'P_6') || getTag(fa, 'P_1') || getWarsawDateParts(new Date()).ymd,
    currency: getTag(fa, 'KodWaluty') || 'PLN',
    seller: getTag(p1, 'Nazwa') || '',
    sellerNip: getTag(p1, 'NIP') || '',
    buyerName: getTag(p2, 'Nazwa') || '',
    buyerNip: getTag(p2, 'NIP') || '',
    netAmount: Math.round(net * 100) / 100,
    vatAmount: Math.round(vat * 100) / 100,
    grossAmount: Math.round(gross * 100) / 100
  };
}

export default function AccountantPortal({
  activeTab: propActiveTab,
  onChangeTab,
  currentUser,
  topBarActions = null,
  settings = {},
  onSaveSettings,
  lang = 'en',
  onChangeLang,
  theme = 'light',
  onToggleTheme,
  onLogout,
  invoices = [],
  onInvoiceCreated,
  onDeleteInvoice,
  onTogglePayment,
  onSendToKsef,
  onUpdateInvoice,
  onAddCustomPartner,
  customPartners = []
}) {
  const isPl = lang === 'pl';
  const [internalTab, setInternalTab] = useState('dashboard');
  const activeTab = propActiveTab || internalTab;
  const setActiveTab = (next) => {
    if (onChangeTab) onChangeTab(next);
    else setInternalTab(next);
  };
  const [syncingClientKey, setSyncingClientKey] = useState(null);
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const today = getWarsawDateParts(new Date()).ymd;
    // Default to previous closed accounting month (typical Polish accountant focus)
    return shiftMonth(today.slice(0, 7), -1);
  });

  // Roster state
  const [roster, setRoster] = useState({ linked: [], managed: [], invites: [], incomingRequests: [] });
  const [loadingRoster, setLoadingRoster] = useState(true);
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'linked' | 'managed'
  const [clientView, setClientView] = useState(() => {
    try { return localStorage.getItem('accountant_client_view') === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
  });
  const changeClientView = (v) => {
    setClientView(v);
    try { localStorage.setItem('accountant_client_view', v); } catch { /* private mode */ }
  };
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteForm, setInviteForm] = useState({ targetNip: '', targetEmail: '', clientLabel: '' });
  const [createdInviteUrl, setCreatedInviteUrl] = useState('');
  const [inviteSubmitting, setInviteSubmitting] = useState(false);

  const [showManagedModal, setShowManagedModal] = useState(false);
  const [managedForm, setManagedForm] = useState({
    nip: '',
    companyName: '',
    companyEmail: '',
    taxScheme: 'ryczalt',
    ryczaltRate: 0.085,
    vatStatus: 'active',
    ksefProxyAuthorized: false,
    upl1Signed: false
  });
  const [managedSubmitting, setManagedSubmitting] = useState(false);

  // Selected client drill-down
  const [selectedClient, setSelectedClient] = useState(null); // { type: 'linked', clientUsername } | { type: 'managed', clientId }
  const [clientWorkspace, setClientWorkspace] = useState(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [reviewSubTab, setReviewSubTab] = useState('expenses'); // 'expenses' | 'sales' | 'closing' | 'profile'

  // Closing & Publish form inside Client Review
  const [publishForm, setPublishForm] = useState({ pit: 0, vat: 0, zus: 0, notes: '' });
  const [publishing, setPublishing] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState({}); // expenseKey -> { open, flag, note }
  const [selectedExpKeys, setSelectedExpKeys] = useState({}); // expenseKey -> true (bulk actions)
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const [expMenu, setExpMenu] = useState(null); // { key, top, left } for the row three-dots menu

  // Managed client quick-add forms
  const [newManagedExp, setNewManagedExp] = useState({
    seller: '',
    invoiceNumber: '',
    issueDate: getWarsawDateParts(new Date()).ymd,
    netAmount: '',
    vatAmount: '',
    category: 'Other',
    vehicleDeduction: '',
    reverseCharge: false
  });
  const [newManagedSale, setNewManagedSale] = useState({
    buyerName: '',
    buyerNip: '',
    invoiceNumber: '',
    issueDate: getWarsawDateParts(new Date()).ymd,
    netAmount: '',
    vatAmount: ''
  });

  // Billing sub-view
  const [billingSubView, setBillingSubView] = useState('list');
  const [billingClientPrefill, setBillingClientPrefill] = useState(null);
  const [billingInvoiceToEdit, setBillingInvoiceToEdit] = useState(null);

  // Close open modals on Escape (UI_GUIDELINES §5)
  useEffect(() => {
    if (!showInviteModal && !showManagedModal) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowInviteModal(false);
        setShowManagedModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showInviteModal, showManagedModal]);

  const fetchRoster = useCallback(async () => {
    setLoadingRoster(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/accountant/clients?month=${encodeURIComponent(selectedMonth)}`);
      if (!res.ok) throw new Error('Failed to load clients');
      const data = await res.json();
      setRoster({
        linked: Array.isArray(data.linked) ? data.linked : [],
        managed: Array.isArray(data.managed) ? data.managed : [],
        invites: Array.isArray(data.invites) ? data.invites : [],
        incomingRequests: Array.isArray(data.incomingRequests) ? data.incomingRequests : []
      });
    } catch (err) {
      toast.error(err.message || (isPl ? 'Błąd ładowania klientów' : 'Failed to load clients'));
    } finally {
      setLoadingRoster(false);
    }
  }, [selectedMonth, isPl]);

  useEffect(() => {
    fetchRoster();
  }, [fetchRoster]);

  const fetchClientWorkspace = useCallback(async (clientRef) => {
    if (!clientRef) return;
    setLoadingWorkspace(true);
    try {
      const url = clientRef.type === 'linked'
        ? `${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(clientRef.clientUsername)}/workspace`
        : `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(clientRef.clientId)}/workspace`;
      const res = await fetch(url);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to load client workspace');
      }
      const ws = await res.json();
      setClientWorkspace(ws);
    } catch (err) {
      toast.error(err.message);
      setSelectedClient(null);
      setClientWorkspace(null);
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (selectedClient) {
      fetchClientWorkspace(selectedClient);
    }
  }, [selectedClient, fetchClientWorkspace]);

  // Pre-fill Publish form whenever workspace or selectedMonth changes
  const monthEstimate = useMemo(
    () => computeClientMonthEstimate(clientWorkspace, selectedMonth),
    [clientWorkspace, selectedMonth]
  );

  useEffect(() => {
    if (!clientWorkspace) return;
    const existing = clientWorkspace.closing?.[selectedMonth]?.publishedAmounts;
    if (existing) {
      setPublishForm({
        pit: existing.pit ?? monthEstimate.pit,
        vat: existing.vat ?? monthEstimate.vat,
        zus: existing.zus ?? monthEstimate.zus,
        notes: existing.notes || ''
      });
    } else {
      setPublishForm({
        pit: monthEstimate.pit,
        vat: monthEstimate.vat,
        zus: monthEstimate.zus,
        notes: ''
      });
    }
  }, [clientWorkspace, selectedMonth, monthEstimate]);

  // Combined client list for roster table
  const allClients = useMemo(() => {
    const combined = [...roster.linked, ...roster.managed];
    return combined.filter((c) => {
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (statusFilter === 'frozen') {
        if (!isClientFrozen(c, selectedMonth)) return false;
      } else if (statusFilter !== 'all' && c.closingStatus !== statusFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hit = String(c.companyName || '').toLowerCase().includes(q) ||
          String(c.nip || '').includes(q) ||
          String(c.companyEmail || '').toLowerCase().includes(q) ||
          String(c.city || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [roster, typeFilter, statusFilter, searchQuery, selectedMonth]);

  const pendingInvites = useMemo(
    () => roster.invites.filter(i => i.status === 'pending'),
    [roster.invites]
  );

  const rosterStats = useMemo(() => {
    const all = [...roster.linked, ...roster.managed];
    return {
      total: all.length,
      linked: roster.linked.length,
      managed: roster.managed.length,
      ready: all.filter(c => c.closingStatus === 'ready_for_review').length,
      published: all.filter(c => c.closingStatus === 'published').length,
      frozen: all.filter(c => isClientFrozen(c, selectedMonth)).length,
      pendingInvites: pendingInvites.length
    };
  }, [roster, pendingInvites, selectedMonth]);

  // Merge all linked + managed clients as quick-pick partners for My Billing
  // Fee-invoice emails: app clients in their own UI language, everyone else (off-app, unknown buyer) in Polish
  const billingRecipientLang = useCallback((inv) => {
    const nip = String(inv?.buyer?.nip || '').replace(/\D/g, '');
    const linked = nip ? roster.linked.find(c => c.nip === nip) : null;
    return linked?.language === 'en' ? 'en' : 'pl';
  }, [roster.linked]);

  const billingPartners = useMemo(() => {
    const clientPartners = [...roster.linked, ...roster.managed].map(c => ({
      id: c.type === 'linked' ? `acc_client_${c.clientUsername}` : `acc_managed_${c.clientId}`,
      name: c.companyName,
      nip: c.nip,
      email: c.companyEmail || '',
      phone: c.phoneNumber || '',
      street: c.street || '',
      postalCode: c.postalCode || '',
      city: c.city || '',
      address: [c.street, [c.postalCode, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      type: 'client'
    }));
    return [...clientPartners, ...(Array.isArray(customPartners) ? customPartners : [])];
  }, [roster, customPartners]);

  useEffect(() => {
    if (activeTab !== 'clients') {
      setSelectedClient(null);
    }
  }, [activeTab]);

  const handleSyncClientRegistry = async (client) => {
    if (!client) return;
    const key = client.type === 'linked' ? `l:${client.clientUsername}` : `m:${client.clientId}`;
    setSyncingClientKey(key);
    try {
      const endpoint = client.type === 'linked'
        ? `${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(client.clientUsername)}/sync-registry`
        : `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(client.clientId)}/sync-registry`;
      const res = await fetch(endpoint, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync failed');
      toast.success(isPl ? 'Zsynchronizowano dane z GUS i CEIDG.' : 'Synced client data with GUS & CEIDG.');
      await fetchRoster();
      if (selectedClient) {
        await fetchClientWorkspace(selectedClient);
      }
    } catch (err) {
      toast.error(err.message || 'GUS / CEIDG sync failed');
    } finally {
      setSyncingClientKey(null);
    }
  };

  // --- Handlers ---

  const handleCreateInvite = async (e) => {
    e.preventDefault();
    setInviteSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/accountant/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inviteForm)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create invite');
      const fullUrl = `${window.location.origin}${data.invitePath}`;
      setCreatedInviteUrl(fullUrl);
      toast.success(isPl ? 'Zaproszenie utworzone — skopiuj link lub poczekaj na akceptację w aplikacji.' : 'Invitation created — share the link or wait for client to accept in-app.');
      fetchRoster();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setInviteSubmitting(false);
    }
  };

  const handleRevokeInvite = async (token) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/accountant/invites/${encodeURIComponent(token)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to revoke invite');
      toast.success(isPl ? 'Zaproszenie anulowane' : 'Invitation revoked');
      fetchRoster();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleCreateManagedClient = async (e) => {
    e.preventDefault();
    setManagedSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/accountant/managed-clients`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(managedForm)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add managed client');
      toast.success(isPl ? `Dodano klienta obsługiwanego poza aplikacją: ${data.summary?.companyName}` : `Added managed (off-app) client: ${data.summary?.companyName}`);
      setShowManagedModal(false);
      setManagedForm({
        nip: '', companyName: '', companyEmail: '', taxScheme: 'ryczalt',
        ryczaltRate: 0.085, vatStatus: 'active', ksefProxyAuthorized: false, upl1Signed: false
      });
      fetchRoster();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setManagedSubmitting(false);
    }
  };

  const handleUnlinkOrDeleteClient = async (client) => {
    const notifyNote = isPl
      ? '\n\nKlient od razu dostanie e-mail z informacją o usunięciu.'
      : '\n\nThe client will be emailed about this right away.';
    const confirmMsg = (client.type === 'linked'
      ? (isPl ? `Czy na pewno odłączyć klienta ${client.companyName}? Utracisz dostęp do jego przestrzeni.` : `Are you sure you want to disconnect ${client.companyName}? You will immediately lose access to their workspace.`)
      : (isPl ? `Czy na pewno usunąć klienta poza aplikacją ${client.companyName} i wszystkie jego dokumenty? Tego nie można cofnąć.` : `Are you sure you want to delete off-app client ${client.companyName} and all their documents? This cannot be undone.`)) + notifyNote;
    if (!window.confirm(confirmMsg)) return;
    try {
      const url = client.type === 'linked'
        ? `${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(client.clientUsername)}`
        : `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(client.clientId)}`;
      const res = await fetch(url, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to remove client');
      toast.success(isPl ? 'Klient usunięty z listy' : 'Client removed from roster');
      if (data.clientNotified) {
        toast.info(isPl ? 'Klient otrzymał e-mail o usunięciu.' : 'The client has been emailed about the removal.');
      } else {
        toast.warning(isPl
          ? 'E-mail do klienta nie został wysłany (brak adresu klienta lub SMTP w Ustawieniach). Poinformuj go osobiście.'
          : 'The client was not emailed (no client address, or SMTP not set up in Settings). Please let them know yourself.');
      }
      if (selectedClient) {
        setSelectedClient(null);
        setClientWorkspace(null);
      }
      fetchRoster();
    } catch (err) {
      toast.error(err.message);
    }
  };

  useEffect(() => { setSelectedExpKeys({}); setExpMenu(null); }, [selectedClient, selectedMonth]);

  const patchClientExpense = async (exp, patchObj) => {
      if (selectedClient.type === 'linked') {
        const key = getExpenseKey(exp);
        const res = await fetch(
          `${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(selectedClient.clientUsername)}/expenses/${encodeURIComponent(key)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...patchObj, monthStr: selectedMonth })
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update expense');
      } else {
        const res = await fetch(
          `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(selectedClient.clientId)}/expenses/${encodeURIComponent(exp.id)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchObj)
          }
        );
        if (!res.ok) throw new Error('Failed to update expense');
      }
  };

  const handleUpdateClientExpense = async (exp, patchObj) => {
    if (!selectedClient || !clientWorkspace) return;
    try {
      await patchClientExpense(exp, patchObj);
      await fetchClientWorkspace(selectedClient);
      toast.success(isPl ? 'Zaktualizowano wydatek' : 'Expense updated');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleBulkUpdateExpenses = async (expenses, patchObj) => {
    if (!selectedClient || !clientWorkspace || expenses.length === 0) return;
    setBulkMenuOpen(false);
    let done = 0;
    try {
      for (const exp of expenses) {
        await patchClientExpense(exp, patchObj);
        done += 1;
      }
      toast.success(isPl ? `Zaktualizowano ${done} wydatków` : `${done} expenses updated`);
      setSelectedExpKeys({});
    } catch (err) {
      toast.error(`${err.message} (${done}/${expenses.length})`);
    } finally {
      await fetchClientWorkspace(selectedClient);
    }
  };

  const openExpenseMenu = (e, key) => {
    e.stopPropagation();
    if (expMenu?.key === key) { setExpMenu(null); return; }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuHeight = 230;
    const menuWidth = 250;
    const openUpward = window.innerHeight - rect.bottom < menuHeight && rect.top > menuHeight;
    setExpMenu({
      key,
      // upward menus are anchored by their bottom edge so they hug the button whatever their height
      ...(openUpward ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      left: Math.min(window.innerWidth - menuWidth - 12, Math.max(10, rect.right - menuWidth))
    });
  };

  const handlePublishMonth = async (e) => {
    e.preventDefault();
    if (!selectedClient) return;
    setPublishing(true);
    try {
      const url = selectedClient.type === 'linked'
        ? `${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(selectedClient.clientUsername)}/closing/${selectedMonth}/publish`
        : `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(selectedClient.clientId)}/closing/${selectedMonth}/publish`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pit: Number(publishForm.pit) || 0,
          vat: Number(publishForm.vat) || 0,
          zus: Number(publishForm.zus) || 0,
          notes: publishForm.notes
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Publish failed');
      toast.success(
        selectedClient.type === 'linked'
          ? (isPl ? `Opublikowano rozliczenie za ${selectedMonth} na pulpicie klienta.` : `Published ${selectedMonth} verified figures to client Dashboard.`)
          : (isPl ? `Zamknięto miesiąc ${selectedMonth}. Możesz wysłać podsumowanie e-mailem.` : `Closed ${selectedMonth}. You can now email the summary to the client.`)
      );
      await fetchClientWorkspace(selectedClient);
      fetchRoster();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPublishing(false);
    }
  };

  const handleFlagMonth = async () => {
    if (!selectedClient || selectedClient.type !== 'linked') return;
    const note = window.prompt(
      isPl ? 'Opisz czego brakuje (widoczne dla klienta na pulpicie):' : 'What is missing? (visible to the client on Dashboard):',
      publishForm.notes || ''
    );
    if (note === null) return;
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(selectedClient.clientUsername)}/closing/${selectedMonth}/flag`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note })
        }
      );
      if (!res.ok) throw new Error('Failed to flag month');
      toast.success(isPl ? 'Wysłano prośbę o uzupełnienie dokumentów.' : 'Requested missing documents from client.');
      await fetchClientWorkspace(selectedClient);
      fetchRoster();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleUploadClientUpo = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !selectedClient || selectedClient.type !== 'linked') return;
    try {
      const b64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await fetch(
        `${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(selectedClient.clientUsername)}/upo`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: file.name, contentBase64: b64 })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'UPO upload failed');
      toast.success(isPl ? `Dodano UPO: ${file.name}` : `Attached UPO: ${file.name}`);
      await fetchClientWorkspace(selectedClient);
    } catch (err) {
      toast.error(err.message);
    } finally {
      e.target.value = '';
    }
  };

  const handleSendManagedEmailSummary = async () => {
    if (!selectedClient || selectedClient.type !== 'managed' || !clientWorkspace) return;
    const toEmail = clientWorkspace.settings?.companyEmail || window.prompt(isPl ? 'Adres e-mail klienta:' : 'Client email address:');
    if (!toEmail) return;
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(selectedClient.clientId)}/email-summary`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            monthStr: selectedMonth,
            toEmail,
            lang,
            amounts: publishForm
          })
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Email summary failed');
      if (data.sent) {
        toast.success(isPl ? `Wysłano podsumowanie na ${toEmail}` : `Sent tax summary email to ${toEmail}`);
      } else if (data.mailtoUrl) {
        window.location.href = data.mailtoUrl;
        toast.info(isPl ? 'Otwarto szkic wiadomości (skonfiguruj SMTP w Ustawieniach dla wysyłki 1-klik).' : 'Opened email draft (configure SMTP in Settings for 1-click sending).');
      }
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleImportKsefXmlForManaged = async (e, targetKind) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !selectedClient || selectedClient.type !== 'managed') return;
    let imported = 0;
    for (const file of files) {
      try {
        const xmlText = await file.text();
        const parsed = parseSimpleKsefXml(xmlText);
        const endpoint = targetKind === 'sales'
          ? `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(selectedClient.clientId)}/invoices`
          : `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(selectedClient.clientId)}/expenses`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...parsed, source: 'ksef_proxy_xml' })
        });
        if (res.ok) imported++;
      } catch (err) {
        toast.error(`${file.name}: ${err.message}`);
      }
    }
    if (imported > 0) {
      toast.success(isPl ? `Zaimportowano ${imported} plik(ów) KSeF XML.` : `Imported ${imported} KSeF XML file(s).`);
      await fetchClientWorkspace(selectedClient);
      fetchRoster();
    }
    e.target.value = '';
  };

  const handleAddManagedExpense = async (e) => {
    e.preventDefault();
    if (!selectedClient || selectedClient.type !== 'managed') return;
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(selectedClient.clientId)}/expenses`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...newManagedExp,
            netAmount: Number(newManagedExp.netAmount) || 0,
            vatAmount: Number(newManagedExp.vatAmount) || 0
          })
        }
      );
      if (!res.ok) throw new Error('Failed to add expense');
      setNewManagedExp({
        seller: '', invoiceNumber: '', issueDate: `${selectedMonth}-15`,
        netAmount: '', vatAmount: '', category: 'other', vehicleDeduction: '', reverseCharge: false
      });
      await fetchClientWorkspace(selectedClient);
      fetchRoster();
      toast.success(isPl ? 'Dodano koszt' : 'Added expense');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleAddManagedSale = async (e) => {
    e.preventDefault();
    if (!selectedClient || selectedClient.type !== 'managed') return;
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(selectedClient.clientId)}/invoices`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...newManagedSale,
            netAmount: Number(newManagedSale.netAmount) || 0,
            vatAmount: Number(newManagedSale.vatAmount) || 0
          })
        }
      );
      if (!res.ok) throw new Error('Failed to add invoice');
      setNewManagedSale({
        buyerName: '', buyerNip: '', invoiceNumber: '',
        issueDate: `${selectedMonth}-15`, netAmount: '', vatAmount: ''
      });
      await fetchClientWorkspace(selectedClient);
      fetchRoster();
      toast.success(isPl ? 'Dodano fakturę sprzedaży' : 'Added sales invoice');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleUpdateManagedSettings = async (patchObj) => {
    if (!selectedClient || selectedClient.type !== 'managed') return;
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/accountant/managed-clients/${encodeURIComponent(selectedClient.clientId)}/settings`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patchObj)
        }
      );
      if (!res.ok) throw new Error('Failed to update settings');
      await fetchClientWorkspace(selectedClient);
      fetchRoster();
      toast.success(isPl ? 'Zapisano profil klienta' : 'Client profile saved');
    } catch (err) {
      toast.error(err.message);
    }
  };

  // --- Termination Acceptance & CEIDG Auto-Handoff Handlers ---

  const handleAcceptTermination = async (clientUsername, companyName) => {
    const confirmMsg = isPl
      ? `Potwierdzasz przyjęcie wypowiedzenia obsługi księgowej dla ${companyName || clientUsername}? Klient zostanie odłączony i będzie mógł przejść do nowego biura (automatycznie przez CEIDG).`
      : `Accept termination notice from ${companyName || clientUsername}? This closes your active accounting link and allows automatic CEIDG handoff to their next accountant.`;
    if (!window.confirm(confirmMsg)) return;
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(clientUsername)}/accept-termination`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to accept termination');
      toast.success(isPl ? 'Wypowiedzenie przyjęte. Połączenie z klientem zostało zakończone.' : 'Termination accepted. Client link closed cleanly.');
      if (selectedClient?.type === 'linked' && selectedClient.clientUsername === clientUsername) {
        setSelectedClient(null);
        setClientWorkspace(null);
      }
      fetchRoster();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRespondIncomingRequest = async (requestId, action) => {
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/accountant/incoming-requests/${encodeURIComponent(requestId)}/${action}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to ${action} request`);
      toast.success(
        action === 'accept'
          ? (isPl ? 'Wysłano zaproszenie. Klient pojawi się na liście po zatwierdzeniu go w swoim koncie.' : 'Invitation sent. The client appears in your roster after approving it in their account.')
          : (isPl ? 'Zgłoszenie zostało odrzucone.' : 'Incoming client request declined.')
      );
      fetchRoster();
    } catch (err) {
      toast.error(err.message);
    }
  };

  // --- Client Export Helpers (Reuse Existing Statutory Generators) ---

  const handleDownloadClientJpk = () => {
    if (!clientWorkspace) return;
    try {
      const result = generateJpkV7mXml({
        monthStr: selectedMonth,
        settings: clientWorkspace.settings || {},
        invoices: clientWorkspace.invoices || [],
        expenses: clientWorkspace.expenses || [],
        strict: false
      });
      const blob = new Blob([result.xml], { type: 'application/xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename || `JPK_V7M_${selectedMonth}_${(clientWorkspace.settings?.nip || 'client').replace(/\D/g, '')}.xml`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(isPl ? 'Pobrano plik JPK_V7M(3) XML.' : 'Downloaded JPK_V7M(3) XML.');
    } catch (err) {
      toast.error(err.message || 'JPK export failed');
    }
  };

  const handleDownloadClientZusPdf = async () => {
    if (!clientWorkspace) return;
    try {
      const [year, month] = selectedMonth.split('-').map(Number);
      const result = await generateZusDraPdf({
        settings: clientWorkspace.settings || {},
        year,
        month
      });
      const blob = result.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename || `ZUS_DRA_${selectedMonth}_${(clientWorkspace.settings?.nip || 'client').replace(/\D/g, '')}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(isPl ? 'Pobrano formularz ZUS DRA PDF.' : 'Downloaded ZUS DRA PDF.');
    } catch (err) {
      toast.error(err.message || 'ZUS DRA PDF failed');
    }
  };

  const handleDownloadClientZip = async () => {
    if (!clientWorkspace) return;
    try {
      await exportMonthAccountantZip({
        monthStr: selectedMonth,
        invoices: clientWorkspace.invoices || [],
        expenses: clientWorkspace.expenses || [],
        settings: clientWorkspace.settings || {},
        lang,
        toast
      });
    } catch (err) {
      toast.error(err.message || 'ZIP export failed');
    }
  };

  const renderStatusBadge = (status) => {
    if (status === 'published') {
      return <span className="badge-unified badge-unified-success">{isPl ? 'Opublikowano' : 'Published'}</span>;
    }
    if (status === 'ready_for_review') {
      return <span className="badge-unified badge-unified-info">{isPl ? 'Do weryfikacji' : 'Ready for Review'}</span>;
    }
    if (status === 'needs_action') {
      return <span className="badge-unified badge-unified-warning">{isPl ? 'Braki / Uwagi' : 'Needs Action'}</span>;
    }
    return <span className="badge-unified badge-unified-neutral">{isPl ? 'Otwarty' : 'Open'}</span>;
  };

  // Workspace filtered month docs
  const wsMonthExpenses = useMemo(() => {
    if (!clientWorkspace?.expenses) return [];
    return clientWorkspace.expenses.filter(e => normalizeDateToYmd(e.issueDate || e.date).startsWith(selectedMonth));
  }, [clientWorkspace, selectedMonth]);

  const wsMonthSales = useMemo(() => {
    if (!clientWorkspace?.invoices) return [];
    return clientWorkspace.invoices.filter(i => normalizeDateToYmd(i.saleDate || i.issueDate || i.date).startsWith(selectedMonth));
  }, [clientWorkspace, selectedMonth]);

  const wsClosingMonth = clientWorkspace?.closing?.[selectedMonth] || {};

  // Same top-bar actions as the JDG side (bug report, bell with sign-out timer), rendered by App
  const renderUtilityBar = () => topBarActions;

  return (
    <div style={{ width: '100%', color: 'hsl(var(--text-primary))' }}>
      {/* ================================================================
          TAB 0: ACCOUNTANT DASHBOARD (Overview & Monthly Closing Queue)
         ================================================================ */}
      {activeTab === 'dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="tab-page-header" style={{ marginBottom: '0.5rem' }}>
            <div className="tab-header-left">
              <h1 className="tab-header-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
                <LayoutDashboard size={22} style={{ color: 'hsl(var(--accent-primary))' }} />
                <span>{isPl ? 'Pulpit Biura Rachunkowego' : 'Accountant Dashboard'}</span>
              </h1>
              <p className="tab-header-subtitle" style={{ margin: '0.2rem 0 0' }}>
                {isPl
                  ? 'Przegląd klientów JDG, statusy zamknięcia miesiąca, zawieszenia CEIDG i zgłoszenia.'
                  : 'Overview of JDG clients, monthly closing progress, CEIDG freezes, and incoming requests.'}
              </p>
            </div>
            <div className="tab-header-actions" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <div className="period-selector-pill">
                <button type="button" onClick={() => withViewTransition(() => setSelectedMonth(m => shiftMonth(m, -1)))} aria-label="Previous month">
                  <ChevronLeft size={15} />
                </button>
                <span style={{ minWidth: '115px', textAlign: 'center', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {formatMonthLabel(selectedMonth, isPl)}
                </span>
                <button type="button" onClick={() => withViewTransition(() => setSelectedMonth(m => shiftMonth(m, 1)))} aria-label="Next month">
                  <ChevronRight size={15} />
                </button>
              </div>
{renderUtilityBar()}
            </div>
          </div>

          {/* KPI Summary Cards */}
          <div className="dashboard-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
            <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => { setStatusFilter('all'); setActiveTab('clients'); }}>
              <div className="stat-card-header">
                <span className="stat-card-label">{isPl ? 'Wszyscy klienci' : 'Total Clients'}</span>
                <Users size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
              </div>
              <div className="stat-card-value">{rosterStats.total}</div>
              <div className="stat-card-change">
                {rosterStats.linked} {isPl ? 'w aplikacji' : 'app-connected'} · {rosterStats.managed} {isPl ? 'poza apką' : 'off-app'}
              </div>
            </div>

            <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => { setStatusFilter('ready_for_review'); setActiveTab('clients'); }}>
              <div className="stat-card-header">
                <span className="stat-card-label">{isPl ? 'Gotowe do weryfikacji' : 'Ready for Review'}</span>
                <FileCheck2 size={16} style={{ color: 'hsl(var(--accent-info))' }} />
              </div>
              <div className="stat-card-value">{rosterStats.ready}</div>
              <div className="stat-card-change">{formatMonthLabel(selectedMonth, isPl)}</div>
            </div>

            <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => { setStatusFilter('published'); setActiveTab('clients'); }}>
              <div className="stat-card-header">
                <span className="stat-card-label">{isPl ? 'Opublikowane rozliczenia' : 'Published This Month'}</span>
                <CheckCircle2 size={16} style={{ color: 'hsl(var(--accent-success))' }} />
              </div>
              <div className="stat-card-value">{rosterStats.published}</div>
              <div className="stat-card-change">
                {rosterStats.total > 0 ? `${Math.round((rosterStats.published / rosterStats.total) * 100)}%` : '0%'} {isPl ? 'zamknięte' : 'closed'}
              </div>
            </div>

            <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => { setStatusFilter('frozen'); setActiveTab('clients'); }}>
              <div className="stat-card-header">
                <span className="stat-card-label">{isPl ? 'Zawieszone firmy' : 'Frozen / Suspended'}</span>
                <PauseCircle size={16} style={{ color: 'hsl(var(--accent-warning))' }} />
              </div>
              <div className="stat-card-value">{rosterStats.frozen}</div>
              <div className="stat-card-change">{isPl ? 'Status CEIDG' : 'CEIDG status'}</div>
            </div>

            <div className="stat-card">
              <div className="stat-card-header">
                <span className="stat-card-label">{isPl ? 'Oczekujące zaproszenia' : 'Pending Invites'}</span>
                <Link2 size={16} style={{ color: 'hsl(var(--accent-warning))' }} />
              </div>
              <div className="stat-card-value">{rosterStats.pendingInvites}</div>
              <div className="stat-card-change">{isPl ? 'Ważne 7 dni' : 'Valid 7 days'}</div>
            </div>
          </div>

          {/* Quick Actions (same card style as the JDG dashboard) */}
          <div className="glass-panel quick-actions-card" style={{ padding: '1.5rem', borderRadius: 'var(--radius-lg)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem', color: 'hsl(var(--text-primary))' }}>
                <Sparkles size={17} style={{ color: 'hsl(var(--accent-primary))' }} />
                <span>{isPl ? 'Szybkie akcje' : 'Quick Actions'}</span>
              </h3>
              <span style={{ fontSize: '0.72rem', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>{isPl ? '1-klik' : '1-click'}</span>
            </div>
            <div className="quick-actions-grid">
              <button
                type="button"
                className="quick-action-btn"
                onClick={() => {
                  setCreatedInviteUrl('');
                  setInviteForm({ targetNip: '', targetEmail: '', clientLabel: '' });
                  setShowInviteModal(true);
                }}
              >
                <div className="quick-action-icon-bubble stat-icon-emerald"><UserPlus size={18} /></div>
                <div className="quick-action-text">
                  <strong>{isPl ? 'Zaproś klienta JDG' : 'Invite App Client'}</strong>
                  <span>{isPl ? 'Klient korzysta z aplikacji' : 'Client uses the app'}</span>
                </div>
              </button>
              <button type="button" className="quick-action-btn" onClick={() => setShowManagedModal(true)}>
                <div className="quick-action-icon-bubble stat-icon-teal"><Plus size={18} /></div>
                <div className="quick-action-text">
                  <strong>{isPl ? 'Dodaj klienta poza apką' : 'Add Off-App Client'}</strong>
                  <span>{isPl ? 'Prowadzisz go sam' : 'You keep their books'}</span>
                </div>
              </button>
              <button type="button" className="quick-action-btn" onClick={() => { setStatusFilter('ready_for_review'); setActiveTab('clients'); }}>
                <div className="quick-action-icon-bubble stat-icon-rose"><FileCheck2 size={18} /></div>
                <div className="quick-action-text">
                  <strong>{isPl ? 'Do weryfikacji' : 'Ready for Review'}</strong>
                  <span>{isPl ? 'Zamknięcie miesiąca' : 'Monthly closing'}</span>
                </div>
              </button>
              <button type="button" className="quick-action-btn" onClick={() => { setActiveTab('billing'); setBillingSubView('create'); }}>
                <div className="quick-action-icon-bubble stat-icon-purple"><Receipt size={18} /></div>
                <div className="quick-action-text">
                  <strong>{isPl ? 'Wystaw fakturę' : 'Issue Fee Invoice'}</strong>
                  <span>{isPl ? 'Za usługi księgowe' : 'For your accounting services'}</span>
                </div>
              </button>
            </div>
          </div>

          {/* Incoming CEIDG Auto-Matched Client Requests */}
          {Array.isArray(roster.incomingRequests) && roster.incomingRequests.length > 0 && (
            <div
              className="glass-panel"
              style={{
                padding: '1rem 1.25rem',
                borderColor: 'hsla(var(--accent-primary) / 0.45)',
                backgroundColor: 'hsla(var(--accent-primary) / 0.06)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 800, fontSize: '0.94rem' }}>
                <Sparkles size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
                <span>
                  {isPl
                    ? `Nowe zgłoszenia klientów JDG z CEIDG (${roster.incomingRequests.length})`
                    : `Incoming JDG Client Requests via CEIDG (${roster.incomingRequests.length})`}
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {roster.incomingRequests.map((reqItem) => (
                  <div
                    key={reqItem.id}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.75rem',
                      padding: '0.7rem 0.9rem',
                      borderRadius: '10px',
                      backgroundColor: 'hsl(var(--bg-surface))',
                      border: '1px solid hsl(var(--border-color))'
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                        {reqItem.clientCompanyName || reqItem.clientUsername}
                        {reqItem.clientNip && (
                          <span style={{ marginLeft: '0.5rem', fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: 'hsl(var(--text-muted))' }}>
                            NIP: {reqItem.clientNip}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))' }}>
                        {reqItem.clientEmail || ''} · {isPl ? 'Wykryto pełnomocnictwo w CEIDG' : 'Matched via CEIDG proxy'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.45rem' }}>
                      <button type="button" className="btn btn-secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }} onClick={() => handleRespondIncomingRequest(reqItem.id, 'decline')}>
                        {isPl ? 'Odrzuć' : 'Decline'}
                      </button>
                      <button type="button" className="btn btn-primary" style={{ padding: '0.35rem 0.85rem', fontSize: '0.78rem' }} onClick={() => handleRespondIncomingRequest(reqItem.id, 'accept')}>
                        {isPl ? 'Akceptuj klienta' : 'Accept Client'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Monthly Closing Queue */}
          <div className="glass-panel" style={{ padding: '1rem 1.25rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ fontWeight: 800, fontSize: '0.96rem' }}>
                {isPl ? `Kolejka zamknięcia miesiąca — ${formatMonthLabel(selectedMonth, isPl)}` : `Monthly Closing Queue — ${formatMonthLabel(selectedMonth, isPl)}`}
              </div>
              <button type="button" className="btn btn-secondary" style={{ padding: '0.32rem 0.75rem', fontSize: '0.8rem' }} onClick={() => setActiveTab('clients')}>
                {isPl ? 'Wszyscy klienci →' : 'View All Clients →'}
              </button>
            </div>
            {[...roster.linked, ...roster.managed].length === 0 ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: 'hsl(var(--text-muted))', fontSize: '0.88rem' }}>
                {isPl ? 'Brak klientów. Zaproś klienta JDG lub dodaj klienta poza aplikacją.' : 'No clients yet. Invite a JDG client or add an off-app managed client.'}
              </div>
            ) : (
              <div className="table-container">
                <table className="dashboard-table">
                  <thead>
                    <tr>
                      <th>{isPl ? 'Firma / NIP' : 'Company / NIP'}</th>
                      <th>{isPl ? 'Podatek i ZUS' : 'Tax & ZUS'}</th>
                      <th>{isPl ? 'Dokumenty' : 'Docs'}</th>
                      <th>{isPl ? 'Status' : 'Status'}</th>
                      <th>{isPl ? 'Akcja' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...roster.linked, ...roster.managed].map((client) => {
                      const key = client.type === 'linked' ? `l:${client.clientUsername}` : `m:${client.clientId}`;
                      const frozen = isClientFrozen(client, selectedMonth);
                      const zusInfo = getZusTitleCodeInfo(client, selectedMonth, isPl);
                      return (
                        <tr key={key}>
                          <td>
                            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                              <span>{client.companyName}</span>
                              {frozen && <span className="badge-unified badge-unified-warning">{isPl ? 'ZAWIESZONA' : 'FROZEN'}</span>}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))', fontFamily: 'var(--font-mono)' }}>
                              NIP: {client.nip || '—'}
                            </div>
                          </td>
                          <td>
                            <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                              {client.taxScheme === 'ryczalt' ? `Ryczałt ${(Number(client.ryczaltRate || 0.085) * 100).toFixed(1).replace(/\.0$/, '')}%` : client.taxScheme === 'flat' ? '19% Flat' : '12%/32% Scale'}
                            </div>
                            <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))' }}>
                              {zusInfo.label}
                            </div>
                          </td>
                          <td style={{ fontVariantNumeric: 'tabular-nums' }}>{client.salesCount} / {client.expensesCount}</td>
                          <td>{renderStatusBadge(client.closingStatus)}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ padding: '0.3rem 0.68rem', fontSize: '0.78rem' }}
                              onClick={() => {
                                setActiveTab('clients');
                                setSelectedClient(
                                  client.type === 'linked'
                                    ? { type: 'linked', clientUsername: client.clientUsername }
                                    : { type: 'managed', clientId: client.clientId }
                                );
                                setReviewSubTab('expenses');
                              }}
                            >
                              {isPl ? 'Weryfikuj' : 'Review'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================
          TAB 1A: CLIENTS DIRECTORY (Business Partner Style + GUS/CEIDG Sync)
         ================================================================ */}
      {activeTab === 'clients' && !selectedClient && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="tab-page-header" style={{ marginBottom: '0.5rem' }}>
            <div className="tab-header-left">
              <h1 className="tab-header-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
                <Users size={22} style={{ color: 'hsl(var(--accent-primary))' }} />
                <span>{isPl ? 'Klienci JDG (Rejestr i Parametry)' : 'JDG Clients Directory'}</span>
              </h1>
              <p className="tab-header-subtitle" style={{ margin: '0.2rem 0 0' }}>
                {isPl
                  ? 'Pełne dane z CEIDG/GUS, status zawieszenia, ZUS, forma opodatkowania, pojazd, IKE/IKZE i UoP każdego klienta.'
                  : 'Full CEIDG/GUS registry data, freeze status, ZUS scheme, tax regime, car, IKE/IKZE, and UoP details per client.'}
              </p>
            </div>
            <div className="tab-header-actions" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowManagedModal(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <Plus size={15} />
                <span>{isPl ? 'Dodaj klienta poza apką' : 'Add Off-App Client'}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setCreatedInviteUrl('');
                  setInviteForm({ targetNip: '', targetEmail: '', clientLabel: '' });
                  setShowInviteModal(true);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <UserPlus size={15} />
                <span>{isPl ? 'Zaproś klienta JDG' : 'Invite App Client'}</span>
              </button>
              {renderUtilityBar()}
            </div>
          </div>

          {/* Filter & Search Bar */}
          <div className="glass-panel" style={{ padding: '0.85rem 1rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
              <div className="segmented-pill-container">
                {[
                  { id: 'all', en: 'All', pl: 'Wszyscy' },
                  { id: 'linked', en: 'App Connected', pl: 'W aplikacji' },
                  { id: 'managed', en: 'Managed (Off-App)', pl: 'Poza aplikacją' }
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`segmented-pill-btn${typeFilter === f.id ? ' active' : ''}`}
                    onClick={() => setTypeFilter(f.id)}
                  >
                    {isPl ? f.pl : f.en}
                  </button>
                ))}
              </div>

              <select
                className="form-input"
                style={{ width: 'auto', minWidth: '160px', padding: '0.35rem 0.65rem' }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="all">{isPl ? 'Wszystkie statusy' : 'All statuses'}</option>
                <option value="frozen">{isPl ? 'Zawieszone (CEIDG)' : 'Frozen / Suspended'}</option>
                <option value="ready_for_review">{isPl ? 'Do weryfikacji' : 'Ready for Review'}</option>
                <option value="needs_action">{isPl ? 'Braki / Uwagi' : 'Needs Action'}</option>
                <option value="published">{isPl ? 'Opublikowano' : 'Published'}</option>
                <option value="open">{isPl ? 'Otwarty' : 'Open'}</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 220px', maxWidth: '340px' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'hsl(var(--text-muted))' }} />
                <input
                  type="text"
                  className="form-input"
                  style={{ paddingLeft: '30px' }}
                  placeholder={isPl ? 'Szukaj po nazwie, NIP, mieście...' : 'Search company, NIP, city...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <div className="segmented-pill-container" role="group" aria-label={isPl ? 'Widok listy klientów' : 'Client list view'}>
                <button type="button" className={`segmented-pill-btn${clientView === 'grid' ? ' active' : ''}`} onClick={() => changeClientView('grid')} aria-label={isPl ? 'Kafelki' : 'Boxes'} aria-pressed={clientView === 'grid'} title={isPl ? 'Kafelki' : 'Boxes'}>
                  <LayoutGrid size={14} />
                </button>
                <button type="button" className={`segmented-pill-btn${clientView === 'list' ? ' active' : ''}`} onClick={() => changeClientView('list')} aria-label={isPl ? 'Lista' : 'List'} aria-pressed={clientView === 'list'} title={isPl ? 'Lista' : 'List'}>
                  <List size={14} />
                </button>
              </div>
              <button type="button" className="pro-icon-btn" onClick={fetchRoster} aria-label="Refresh">
                <RefreshCw size={15} className={loadingRoster ? 'spin' : ''} />
              </button>
            </div>
          </div>

          {/* Business Partner Style Client Cards */}
          {loadingRoster ? (
            <div className="glass-panel" style={{ padding: '2.5rem', textAlign: 'center', color: 'hsl(var(--text-muted))' }}>
              {isPl ? 'Ładowanie listy klientów...' : 'Loading client roster...'}
            </div>
          ) : allClients.length === 0 ? (
            <div className="glass-panel" style={{ padding: '2.5rem', textAlign: 'center', color: 'hsl(var(--text-muted))' }}>
              <Users size={34} style={{ opacity: 0.45, marginBottom: '0.5rem' }} />
              <div style={{ fontWeight: 700, fontSize: '0.98rem', color: 'hsl(var(--text-primary))' }}>
                {isPl ? 'Brak klientów' : 'No clients yet'}
              </div>
              <div style={{ fontSize: '0.84rem', marginTop: '0.25rem' }}>
                {isPl ? 'Zaproś klienta JDG z aplikacji lub dodaj klienta po numerze NIP.' : 'Invite a JDG client or add an off-app client by NIP.'}
              </div>
            </div>
          ) : clientView === 'list' ? (
            <div className="glass-panel" style={{ padding: 0, overflow: 'hidden' }}>
              <div className="table-container">
                <table className="dashboard-table">
                  <thead>
                    <tr>
                      <th>{isPl ? 'Firma' : 'Company'}</th>
                      <th>NIP</th>
                      <th>{isPl ? 'Podatek' : 'Tax'}</th>
                      <th>ZUS</th>
                      <th>{isPl ? 'Miasto' : 'City'}</th>
                      <th style={{ textAlign: 'right' }}>{isPl ? 'Akcje' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allClients.map((client) => {
                      const key = client.type === 'linked' ? `l:${client.clientUsername}` : `m:${client.clientId}`;
                      const frozen = isClientFrozen(client, selectedMonth);
                      const zusInfo = getZusTitleCodeInfo(client, selectedMonth, isPl);
                      const isSyncing = syncingClientKey === key;
                      return (
                        <tr key={key}>
                          <td style={{ boxShadow: `inset 4px 0 0 ${clientTypeColor(client)}` }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                              {renderClientAvatar(client, 32)}
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, whiteSpace: 'normal' }}>{client.companyName}</div>
                                <div style={{ display: 'flex', gap: '0.3rem', marginTop: '0.15rem' }}>
                                  <span className={`badge-unified ${client.type === 'linked' ? 'badge-unified-success' : 'badge-unified-purple'}`} style={{ fontSize: '0.62rem', padding: '0.02rem 0.35rem' }}>
                                    {client.type === 'linked' ? (isPl ? 'W apce' : 'App') : (isPl ? 'Poza apką' : 'Off-App')}
                                  </span>
                                  {frozen && <span className="badge-unified badge-unified-warning" style={{ fontSize: '0.62rem', padding: '0.02rem 0.35rem' }}>{isPl ? 'ZAWIESZONA' : 'FROZEN'}</span>}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td style={{ fontFamily: 'var(--font-mono)' }}>{client.nip || '—'}</td>
                          <td>{clientTaxLabel(client)}</td>
                          <td style={{ fontSize: '0.78rem' }}>{zusInfo.code !== '—' ? `${zusInfo.code} · ` : ''}{zusInfo.label}</td>
                          <td>{client.city || '—'}</td>
                          <td>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.3rem' }}>
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                                onClick={() => {
                                  setSelectedClient(client.type === 'linked' ? { type: 'linked', clientUsername: client.clientUsername } : { type: 'managed', clientId: client.clientId });
                                  setReviewSubTab('profile');
                                }}
                              >
                                {isPl ? 'Otwórz' : 'Open'}
                              </button>
                              <button type="button" className="pro-icon-btn" disabled={!client.nip || isSyncing} onClick={() => handleSyncClientRegistry(client)} aria-label={isPl ? 'Synchronizuj GUS / CEIDG' : 'Sync GUS / CEIDG'} title={isPl ? 'Synchronizuj GUS / CEIDG' : 'Sync GUS / CEIDG'}>
                                <RefreshCw size={14} className={isSyncing ? 'spin' : ''} />
                              </button>
                              <button
                                type="button"
                                className="pro-icon-btn"
                                aria-label={isPl ? 'Wystaw FV' : 'Bill'}
                                title={isPl ? 'Wystaw FV' : 'Bill'}
                                onClick={() => { setBillingClientPrefill(client); setBillingInvoiceToEdit(null); setBillingSubView('create'); setActiveTab('billing'); }}
                              >
                                <FileText size={14} />
                              </button>
                              <button type="button" className="pro-icon-btn" onClick={() => handleUnlinkOrDeleteClient(client)} aria-label="Remove client" style={{ color: 'hsl(var(--accent-danger))' }}>
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1rem' }}>
              {allClients.map((client) => {
                const key = client.type === 'linked' ? `l:${client.clientUsername}` : `m:${client.clientId}`;
                const frozen = isClientFrozen(client, selectedMonth);
                const zusInfo = getZusTitleCodeInfo(client, selectedMonth, isPl);
                const owner = [client.firstName, client.lastName].filter(Boolean).join(' ');
                const addr = [client.street, [client.postalCode, client.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
                const isSyncing = syncingClientKey === key;

                return (
                  <div key={key} className="glass-panel" style={{ padding: '1.1rem 1.2rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', justifyContent: 'space-between', boxShadow: `inset 4px 0 0 ${clientTypeColor(client)}` }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                          {renderClientAvatar(client, 40)}
                          <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: '0.98rem', color: 'hsl(var(--text-primary))', wordBreak: 'break-word' }}>
                            {client.companyName}
                          </div>
                          {owner && (
                            <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                              {owner}
                            </div>
                          )}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 0 }}>
                          {frozen && (
                            <span className="badge-unified badge-unified-warning">
                              {isPl ? 'ZAWIESZONA' : 'FROZEN'}
                            </span>
                          )}
                          <span className={`badge-unified ${client.type === 'linked' ? 'badge-unified-success' : 'badge-unified-purple'}`}>
                            {client.type === 'linked' ? (isPl ? 'W apce' : 'App') : (isPl ? 'Poza apką' : 'Off-App')}
                          </span>
                        </div>
                      </div>

                      <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-muted))', fontFamily: 'var(--font-mono)', display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                        <span>NIP: {client.nip || '—'}</span>
                        {client.regon && <span>REGON: {client.regon}</span>}
                        {client.openingDate && <span>{isPl ? 'Start' : 'Opened'}: {client.openingDate}</span>}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
                        {addr && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem' }}>
                            <MapPin size={13} style={{ flexShrink: 0, color: 'hsl(var(--text-muted))' }} />
                            <span>{addr}</span>
                          </div>
                        )}
                        {client.companyEmail && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem' }}>
                            <Mail size={13} style={{ flexShrink: 0, color: 'hsl(var(--text-muted))' }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{client.companyEmail}</span>
                          </div>
                        )}
                        {client.phoneNumber && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem' }}>
                            <Phone size={13} style={{ flexShrink: 0, color: 'hsl(var(--text-muted))' }} />
                            <span>{client.phoneNumber}</span>
                          </div>
                        )}
                      </div>

                      {/* Key Tax, ZUS & Relief Chips */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', paddingTop: '0.25rem' }}>
                        <span className="badge-unified badge-unified-info">
                          {clientTaxLabel(client)}
                        </span>
                        <span className="badge-unified badge-unified-neutral">
                          {zusInfo.code !== '—' ? `${zusInfo.code} · ` : ''}{zusInfo.label}
                        </span>
                        <span className="badge-unified badge-unified-neutral">
                          {client.vatStatus === 'exempt' ? (isPl ? 'VAT Zwolniony' : 'VAT Exempt') : (isPl ? 'Czynny VAT' : 'VAT Active')}
                        </span>
                        {(client.socialExempt || Number(client.uopIncome) > 0) && (
                          <span className="badge-unified badge-unified-success">
                            UoP{Number(client.uopIncome) > 0 ? `: ${formatPLN(client.uopIncome, isPl)}` : ''}
                          </span>
                        )}
                        {client.carUsageDefault && client.carUsageDefault !== 'none' && (
                          <span className="badge-unified badge-unified-neutral">
                            <Car size={11} style={{ marginRight: '3px' }} />
                            {client.carUsageDefault === 'business_100' ? '100% VAT-26' : client.carUsageDefault === 'private_20' ? '20% KUP' : '50% VAT / 75% KUP'}
                          </span>
                        )}
                        {client.ikzeEnabled && <span className="badge-unified badge-unified-success">IKZE</span>}
                        {client.ikeEnabled && <span className="badge-unified badge-unified-success">IKE</span>}
                        {client.kasowyPit && <span className="badge-unified badge-unified-info">Kasowy PIT</span>}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', paddingTop: '0.75rem', borderTop: '1px solid hsla(var(--border-color) / 0.65)' }}>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ padding: '0.45rem 0.9rem', fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                          onClick={() => {
                            setSelectedClient(
                              client.type === 'linked'
                                ? { type: 'linked', clientUsername: client.clientUsername }
                                : { type: 'managed', clientId: client.clientId }
                            );
                            setReviewSubTab('profile');
                          }}
                        >
                          {isPl ? 'Szczegóły i rozliczenie' : 'Details & Review'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}
                          disabled={!client.nip || isSyncing}
                          onClick={() => handleSyncClientRegistry(client)}
                          title={isPl ? 'Pobierz aktualne dane z GUS i CEIDG' : 'Sync latest name, address, email, phone & status from GUS / CEIDG'}
                        >
                          <RefreshCw size={13} className={isSyncing ? 'spin' : ''} />
                          <span>{isPl ? 'GUS / CEIDG' : 'Sync GUS'}</span>
                        </button>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap', minWidth: 'max-content' }}
                          onClick={() => {
                            setBillingClientPrefill(client);
                            setBillingInvoiceToEdit(null);
                            setBillingSubView('create');
                            setActiveTab('billing');
                          }}
                        >
                          <FileText size={13} />
                          <span>{isPl ? 'Wystaw FV' : 'Bill'}</span>
                        </button>
                        <button
                          type="button"
                          className="pro-icon-btn"
                          onClick={() => handleUnlinkOrDeleteClient(client)}
                          aria-label="Remove client"
                          style={{ color: 'hsl(var(--accent-danger))' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

        {/* ================================================================
            TAB 1B: CLIENT REVIEW DRILL-DOWN (Connected & Managed Clients)
           ================================================================ */}
        {activeTab === 'clients' && selectedClient && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            {/* Client Context Bar */}
            <div className="glass-panel" style={{ padding: '1rem 1.2rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setSelectedClient(null);
                    setClientWorkspace(null);
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.38rem 0.7rem' }}
                >
                  <ArrowLeft size={14} />
                  <span>{isPl ? 'Klienci' : 'All Clients'}</span>
                </button>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
                      {clientWorkspace?.settings?.companyName || selectedClient.clientUsername || '...'}
                    </h2>
                    <span className={`badge-unified ${selectedClient.type === 'linked' ? 'badge-unified-success' : 'badge-unified-neutral'}`}>
                      {selectedClient.type === 'linked' ? (isPl ? 'Klient w aplikacji' : 'App Connected') : (isPl ? 'Klient poza apką' : 'Managed Off-App')}
                    </span>
                    {renderStatusBadge(wsClosingMonth.status || 'open')}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-muted))', fontFamily: 'var(--font-mono)', marginTop: '0.15rem' }}>
                    NIP: {clientWorkspace?.settings?.nip || '—'} · {(() => { const ws = clientWorkspace?.settings || {}; return ws.taxScheme === 'flat' ? (isPl ? 'Liniowy 19%' : 'Flat 19%') : ws.taxScheme === 'scale' ? (isPl ? 'Skala 12%/32%' : 'Scale 12%/32%') : `Ryczałt ${(Number(ws.ryczaltRate || 0.085) * 100).toFixed(1).replace(/\.0$/, '')}%`; })()}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
                <div className="period-selector-pill">
                  <button type="button" onClick={() => withViewTransition(() => setSelectedMonth(m => shiftMonth(m, -1)))} aria-label="Previous month">
                    <ChevronLeft size={15} />
                  </button>
                  <span style={{ minWidth: '115px', textAlign: 'center', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                    {formatMonthLabel(selectedMonth, isPl)}
                  </span>
                  <button type="button" onClick={() => withViewTransition(() => setSelectedMonth(m => shiftMonth(m, 1)))} aria-label="Next month">
                    <ChevronRight size={15} />
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={!clientWorkspace?.settings?.nip || Boolean(syncingClientKey)}
                  onClick={() => handleSyncClientRegistry({
                    type: selectedClient.type,
                    clientUsername: selectedClient.clientUsername,
                    clientId: selectedClient.clientId,
                    nip: clientWorkspace?.settings?.nip
                  })}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.38rem 0.7rem', fontSize: '0.8rem' }}
                >
                  <RefreshCw size={14} className={syncingClientKey ? 'spin' : ''} />
                  <span>{isPl ? 'Synchronizuj GUS / CEIDG' : 'Sync GUS / CEIDG'}</span>
                </button>

                {clientWorkspace?.settings?.companyEmail && (
                  <a
                    href={`mailto:${encodeURIComponent(clientWorkspace.settings.companyEmail)}?subject=${encodeURIComponent(`${selectedMonth} — ${clientWorkspace.settings.companyName || ''}`)}`}
                    className="btn btn-secondary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.38rem 0.7rem', fontSize: '0.8rem', textDecoration: 'none' }}
                  >
                    <Mail size={14} />
                    <span>{isPl ? 'E-mail' : 'Email'}</span>
                  </a>
                )}

                <button type="button" className="btn btn-secondary" onClick={handleDownloadClientJpk} style={{ padding: '0.38rem 0.7rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <FileSpreadsheet size={14} /> JPK XML
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleDownloadClientZusPdf} style={{ padding: '0.38rem 0.7rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Download size={14} /> ZUS DRA
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleDownloadClientZip} style={{ padding: '0.38rem 0.7rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <FolderArchive size={14} /> ZIP
                </button>
              </div>
            </div>

            {loadingWorkspace || !clientWorkspace ? (
              <div className="glass-panel" style={{ padding: '2.5rem', textAlign: 'center', color: 'hsl(var(--text-muted))' }}>
                {isPl ? 'Ładowanie przestrzeni klienta...' : 'Loading client workspace...'}
              </div>
            ) : (
              <>
                {/* Sub-tabs */}
                <div className="segmented-pill-container" style={{ alignSelf: 'flex-start', height: 'auto', flexWrap: 'wrap', maxWidth: '100%' }}>
                  {[
                    { id: 'profile', icon: Building2, en: 'Client Details & Profile', pl: 'Dane klienta i parametry' },
                    { id: 'expenses', icon: Receipt, en: `Expenses (${wsMonthExpenses.length})`, pl: `Koszty (${wsMonthExpenses.length})` },
                    { id: 'sales', icon: FileText, en: `Sales (${wsMonthSales.length})`, pl: `Sprzedaż (${wsMonthSales.length})` },
                    { id: 'closing', icon: CheckCircle2, en: 'Close & Publish', pl: 'Zamknięcie i publikacja' }
                  ].map((st) => {
                    const Icon = st.icon;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        className={`segmented-pill-btn${reviewSubTab === st.id ? ' active' : ''}`}
                        onClick={() => withViewTransition(() => setReviewSubTab(st.id))}
                      >
                        <Icon size={14} className="pill-icon" />
                        <span>{isPl ? st.pl : st.en}</span>
                      </button>
                    );
                  })}
                </div>

                {/* SUB-TAB 1: EXPENSES REVIEW & CATEGORIZATION */}
                {reviewSubTab === 'expenses' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {selectedClient.type === 'managed' && (
                      <div className="glass-panel" style={{ padding: '1rem 1.2rem' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.75rem' }}>
                          <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                            {isPl ? 'Dodaj koszt lub zaimportuj KSeF XML (klient poza aplikacją)' : 'Add Cost or Import KSeF XML (Off-App Client)'}
                          </div>
                          <label className="btn btn-secondary" style={{ padding: '0.32rem 0.7rem', fontSize: '0.78rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                            <Upload size={14} />
                            <span>{isPl ? 'Importuj KSeF FA(3) XML' : 'Import KSeF FA(3) XML'}</span>
                            <input type="file" accept=".xml" multiple hidden onChange={(e) => handleImportKsefXmlForManaged(e, 'expenses')} />
                          </label>
                        </div>
                        <form onSubmit={handleAddManagedExpense} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.55rem', alignItems: 'end' }}>
                          <input className="form-input" placeholder={isPl ? 'Sprzedawca' : 'Seller'} value={newManagedExp.seller} onChange={e => setNewManagedExp(p => ({ ...p, seller: e.target.value }))} required />
                          <input className="form-input" placeholder={isPl ? 'Nr faktury' : 'Invoice #'} value={newManagedExp.invoiceNumber} onChange={e => setNewManagedExp(p => ({ ...p, invoiceNumber: e.target.value }))} />
                          <input type="date" className="form-input" value={newManagedExp.issueDate} onChange={e => setNewManagedExp(p => ({ ...p, issueDate: e.target.value }))} required />
                          <input type="text" inputMode="decimal" className="form-input" placeholder={isPl ? 'Netto PLN' : 'Net PLN'} value={newManagedExp.netAmount} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: true, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) })} onChange={e => setNewManagedExp(p => ({ ...p, netAmount: sanitizeDecimalInput(e.target.value, { allowNegative: true, maxDecimals: 2, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) }) }))} required />
                          <input type="text" inputMode="decimal" className="form-input" placeholder="VAT PLN" value={newManagedExp.vatAmount} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: true, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) })} onChange={e => setNewManagedExp(p => ({ ...p, vatAmount: sanitizeDecimalInput(e.target.value, { allowNegative: true, maxDecimals: 2, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) }) }))} />
                          <select className="form-input" value={newManagedExp.category} onChange={e => setNewManagedExp(p => ({ ...p, category: e.target.value }))}>
                            {EXPENSE_CATEGORIES.map(c => <option key={c.id} value={c.id}>{isPl ? c.pl : c.en}</option>)}
                          </select>
                          <button type="submit" className="btn btn-primary" style={{ padding: '0.48rem 0.9rem' }}>
                            <Plus size={14} /> {isPl ? 'Dodaj' : 'Add'}
                          </button>
                        </form>
                      </div>
                    )}

                    <div className="glass-panel" style={{ padding: 0, overflow: 'hidden' }}>
                      {wsMonthExpenses.length === 0 ? (
                        <div style={{ padding: '2rem', textAlign: 'center', color: 'hsl(var(--text-muted))' }}>
                          {isPl ? `Brak dokumentów kosztowych za ${selectedMonth}.` : `No cost documents recorded for ${selectedMonth}.`}
                        </div>
                      ) : (
                        <div className="table-container">
                          {(() => {
                            const picked = wsMonthExpenses.filter((x, i) => selectedExpKeys[getExpenseKey(x) || String(i)]);
                            if (picked.length === 0) return null;
                            return (
                              <div className="bulk-banner-bar animate__animated animate__fadeIn" style={{ position: 'relative', margin: '0.75rem' }}>
                                <span className="bulk-badge-white">{picked.length}</span>
                                <span style={{ fontSize: '13px', fontWeight: 600, color: 'white', marginRight: '0.5rem' }}>{isPl ? 'wybrano' : 'selected'}</span>
                                <div style={{ position: 'relative', display: 'inline-block' }}>
                                  <button type="button" className="bulk-link-btn" onClick={() => setBulkMenuOpen(o => !o)}>
                                    {isPl ? 'Akcje masowe' : 'Bulk actions'} <span style={{ fontSize: '9px' }}>▼</span>
                                  </button>
                                  {bulkMenuOpen && (
                                    <>
                                      <div style={{ position: 'fixed', inset: 0, zIndex: 140 }} onClick={() => setBulkMenuOpen(false)} />
                                      <div className="bulk-dropdown-menu">
                                        <button type="button" className="dropdown-item-compact" onClick={() => handleBulkUpdateExpenses(picked, { accountantApproved: true })}>
                                          <CheckCircle2 size={13} style={{ color: 'hsl(var(--accent-success))' }} /> {isPl ? 'Zatwierdź wybrane' : 'Approve selected'}
                                        </button>
                                        <button type="button" className="dropdown-item-compact" onClick={() => handleBulkUpdateExpenses(picked, { accountantApproved: false })}>
                                          <X size={13} style={{ color: 'hsl(var(--text-muted))' }} /> {isPl ? 'Cofnij zatwierdzenie' : 'Withdraw approval'}
                                        </button>
                                      </div>
                                    </>
                                  )}
                                </div>
                                <button type="button" className="bulk-link-btn" onClick={() => setSelectedExpKeys({})} style={{ marginLeft: 'auto', opacity: 0.8 }}>
                                  {isPl ? 'Odznacz wszystkie' : 'Clear selection'}
                                </button>
                              </div>
                            );
                          })()}
                          <table className="dashboard-table">
                            <thead>
                              <tr>
                                <th style={{ width: '40px', textAlign: 'center' }}>
                                  <input
                                    type="checkbox"
                                    aria-label={isPl ? 'Zaznacz wszystkie' : 'Select all'}
                                    checked={wsMonthExpenses.length > 0 && wsMonthExpenses.every((x, i) => selectedExpKeys[getExpenseKey(x) || String(i)])}
                                    onChange={(e) => setSelectedExpKeys(e.target.checked
                                      ? Object.fromEntries(wsMonthExpenses.map((x, i) => [getExpenseKey(x) || String(i), true]))
                                      : {})}
                                  />
                                </th>
                                <th>{isPl ? 'Data i sprzedawca' : 'Date & Seller'}</th>
                                <th>{isPl ? 'Netto / VAT' : 'Net / VAT'}</th>
                                <th>{isPl ? 'Kategoria' : 'Category'}</th>
                                <th style={{ width: '48px' }} aria-label={isPl ? 'Akcje' : 'Actions'} />
                              </tr>
                            </thead>
                            <tbody>
                              {wsMonthExpenses.map((exp, idx) => {
                                const expKey = getExpenseKey(exp) || String(idx);
                                const existingNote = wsClosingMonth.docNotes?.[expKey];
                                const draft = noteDrafts[expKey];
                                const eff = getEffectiveExpenseTaxAmounts(exp, clientWorkspace.settings);
                                const isCar = String(exp.category || '').toLowerCase() === 'car' || Boolean(exp.vehicleDeduction);
                                const carOption = isCar ? CAR_DEDUCTIONS.find(c => c.id === defaultVehicleDeduction(exp, clientWorkspace.settings)) : null;
                                const menuOpen = expMenu?.key === expKey;
                                return (
                                  <React.Fragment key={expKey}>
                                    <tr>
                                      <td style={{ width: '40px', textAlign: 'center' }}>
                                        <input
                                          type="checkbox"
                                          aria-label={isPl ? 'Zaznacz wydatek' : 'Select expense'}
                                          checked={Boolean(selectedExpKeys[expKey])}
                                          onChange={(e) => setSelectedExpKeys(p => {
                                            const next = { ...p };
                                            if (e.target.checked) next[expKey] = true; else delete next[expKey];
                                            return next;
                                          })}
                                        />
                                      </td>
                                      <td>
                                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                          <span style={{ fontWeight: 700 }}>{exp.seller || exp.vendor || exp.sellerName || '—'}</span>
                                          {exp.accountantApproved && (
                                            <span className="badge-unified badge-unified-success" style={{ fontSize: '0.65rem', padding: '0.05rem 0.38rem' }}>
                                              ✓ {isPl ? 'Zatwierdzone' : 'Approved'}
                                            </span>
                                          )}
                                        </div>
                                        <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', fontFamily: 'var(--font-mono)' }}>
                                          {normalizeDateToYmd(exp.issueDate || exp.date)} · {exp.invoiceNumber || exp.filename || '—'}
                                        </div>
                                        {existingNote?.note && (
                                          <div style={{ marginTop: '0.25rem', fontSize: '0.76rem', color: existingNote.flag === 'needs_info' ? 'hsl(var(--accent-warning))' : 'hsl(var(--text-secondary))' }}>
                                            {existingNote.flag === 'needs_info' ? '⚑ ' : '• '}{existingNote.note}
                                          </div>
                                        )}
                                      </td>
                                      <td style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                                        <div>{formatPLN(eff.rawNetPln, isPl)}</div>
                                        <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))' }}>
                                          VAT: {formatPLN(eff.vatPln, isPl)}
                                        </div>
                                      </td>
                                      <td>
                                        <select
                                          className="form-input"
                                          style={{ padding: '0.28rem 0.5rem', fontSize: '0.8rem', minWidth: '145px' }}
                                          value={exp.category || 'Other'}
                                          onChange={(e) => handleUpdateClientExpense(exp, { category: e.target.value })}
                                        >
                                          {EXPENSE_CATEGORIES.map(c => (
                                            <option key={c.id} value={c.id}>{isPl ? c.pl : c.en}</option>
                                          ))}
                                        </select>
                                        {carOption && (
                                          <div style={{ marginTop: '0.3rem', fontSize: '0.74rem', color: 'hsl(var(--text-secondary))', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                            <Car size={12} />
                                            <span>{isPl ? carOption.pl : carOption.en}</span>
                                          </div>
                                        )}
                                      </td>
                                      <td style={{ textAlign: 'center' }}>
                                        <button
                                          type="button"
                                          className="action-icon-subtle"
                                          aria-label={isPl ? 'Więcej opcji' : 'More options'}
                                          aria-expanded={menuOpen}
                                          onClick={(e) => openExpenseMenu(e, expKey)}
                                        >
                                          <MoreVertical size={14} />
                                        </button>
                                        {menuOpen && typeof document !== 'undefined' && createPortal(
                                          <>
                                            <div style={{ position: 'fixed', inset: 0, zIndex: 99998 }} onClick={() => setExpMenu(null)} />
                                            <div className="portal-action-menu" style={{ top: expMenu.top, bottom: expMenu.bottom, left: expMenu.left }}>
                                              <button type="button" className="dropdown-item-compact" onClick={() => { setExpMenu(null); handleUpdateClientExpense(exp, { accountantApproved: !exp.accountantApproved }); }}>
                                                {exp.accountantApproved
                                                  ? <><X size={13} /> {isPl ? 'Cofnij zatwierdzenie' : 'Withdraw approval'}</>
                                                  : <><Check size={13} style={{ color: 'hsl(var(--accent-success))' }} /> {isPl ? 'Zatwierdź' : 'Approve'}</>}
                                              </button>
                                              {selectedClient.type === 'linked' && (
                                                <button
                                                  type="button"
                                                  className="dropdown-item-compact"
                                                  onClick={() => {
                                                    setExpMenu(null);
                                                    setNoteDrafts(p => ({ ...p, [expKey]: { open: true, flag: existingNote?.flag || 'needs_info', note: existingNote?.note || '' } }));
                                                  }}
                                                >
                                                  <Flag size={13} style={{ color: 'hsl(var(--accent-warning))' }} /> {isPl ? 'Dodaj uwagę / oznacz brak' : 'Add note or flag'}
                                                </button>
                                              )}
                                              {selectedClient.type === 'linked' && exp.filename && (
                                                <a
                                                  className="dropdown-item-compact"
                                                  href={`${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(selectedClient.clientUsername)}/files/expenses/${encodeURIComponent(exp.filename)}`}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  onClick={() => setExpMenu(null)}
                                                  style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                                                >
                                                  <Download size={13} /> {isPl ? 'Otwórz dokument' : 'Open document'}
                                                </a>
                                              )}
                                            </div>
                                          </>,
                                          document.body
                                        )}
                                      </td>
                                    </tr>
                                    {draft?.open && (
                                      <tr>
                                        <td colSpan={5} style={{ backgroundColor: 'hsl(var(--bg-panel))', padding: '0.65rem 0.9rem' }}>
                                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                                            <select
                                              className="form-input"
                                              style={{ width: 'auto', padding: '0.3rem 0.5rem', fontSize: '0.8rem' }}
                                              value={draft.flag}
                                              onChange={e => setNoteDrafts(p => ({ ...p, [expKey]: { ...p[expKey], flag: e.target.value } }))}
                                            >
                                              <option value="needs_info">{isPl ? 'Wymaga wyjaśnienia' : 'Needs info from client'}</option>
                                              <option value="approved">{isPl ? 'Uwaga księgowa (OK)' : 'Accountant note (OK)'}</option>
                                              <option value="none">{isPl ? 'Usuń flagę' : 'Clear flag'}</option>
                                            </select>
                                            <input
                                              className="form-input"
                                              style={{ flex: '1 1 240px', padding: '0.32rem 0.6rem', fontSize: '0.82rem' }}
                                              placeholder={isPl ? 'Krótka uwaga dla klienta (np. Brak PDF 84 EUR)...' : 'Short note for client (e.g. Missing 84 EUR PDF)...'}
                                              value={draft.note}
                                              onChange={e => setNoteDrafts(p => ({ ...p, [expKey]: { ...p[expKey], note: e.target.value } }))}
                                            />
                                            <button
                                              type="button"
                                              className="btn btn-primary"
                                              style={{ padding: '0.32rem 0.7rem', fontSize: '0.78rem' }}
                                              onClick={async () => {
                                                await handleUpdateClientExpense(exp, { docNote: { flag: draft.flag, note: draft.note } });
                                                setNoteDrafts(p => ({ ...p, [expKey]: { open: false } }));
                                              }}
                                            >
                                              {isPl ? 'Zapisz uwagę' : 'Save Note'}
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                    )}
                                  </React.Fragment>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* SUB-TAB 2: SALES INVOICES */}
                {reviewSubTab === 'sales' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {selectedClient.type === 'linked' ? (
                      <div style={{ fontSize: '0.82rem', color: 'hsl(var(--text-secondary))', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <ShieldCheck size={15} style={{ color: 'hsl(var(--accent-info))' }} />
                        <span>{isPl ? 'Podgląd tylko do odczytu — faktury sprzedaży wystawia wyłącznie klient JDG.' : 'Read-only view — sales invoices are issued and managed solely by the JDG client.'}</span>
                      </div>
                    ) : (
                      <div className="glass-panel" style={{ padding: '1rem 1.2rem' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.75rem' }}>
                          <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                            {isPl ? 'Dodaj fakturę sprzedaży lub zaimportuj KSeF XML' : 'Add Sales Invoice or Import KSeF XML'}
                          </div>
                          <label className="btn btn-secondary" style={{ padding: '0.32rem 0.7rem', fontSize: '0.78rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                            <Upload size={14} />
                            <span>{isPl ? 'Importuj KSeF FA(3) XML' : 'Import KSeF FA(3) XML'}</span>
                            <input type="file" accept=".xml" multiple hidden onChange={(e) => handleImportKsefXmlForManaged(e, 'sales')} />
                          </label>
                        </div>
                        <form onSubmit={handleAddManagedSale} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.55rem' }}>
                          <input className="form-input" placeholder={isPl ? 'Nabywca' : 'Buyer'} value={newManagedSale.buyerName} onChange={e => setNewManagedSale(p => ({ ...p, buyerName: e.target.value }))} required />
                          <input className="form-input" placeholder="NIP" value={newManagedSale.buyerNip} onChange={e => setNewManagedSale(p => ({ ...p, buyerNip: e.target.value }))} />
                          <input className="form-input" placeholder={isPl ? 'Nr faktury' : 'Invoice #'} value={newManagedSale.invoiceNumber} onChange={e => setNewManagedSale(p => ({ ...p, invoiceNumber: e.target.value }))} required />
                          <input type="date" className="form-input" value={newManagedSale.issueDate} onChange={e => setNewManagedSale(p => ({ ...p, issueDate: e.target.value }))} required />
                          <input type="text" inputMode="decimal" className="form-input" placeholder={isPl ? 'Netto PLN' : 'Net PLN'} value={newManagedSale.netAmount} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: true, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) })} onChange={e => setNewManagedSale(p => ({ ...p, netAmount: sanitizeDecimalInput(e.target.value, { allowNegative: true, maxDecimals: 2, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) }) }))} required />
                          <input type="text" inputMode="decimal" className="form-input" placeholder="VAT PLN" value={newManagedSale.vatAmount} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: true, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) })} onChange={e => setNewManagedSale(p => ({ ...p, vatAmount: sanitizeDecimalInput(e.target.value, { allowNegative: true, maxDecimals: 2, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) }) }))} />
                          <button type="submit" className="btn btn-primary" style={{ padding: '0.48rem 0.9rem' }}>
                            <Plus size={14} /> {isPl ? 'Dodaj' : 'Add'}
                          </button>
                        </form>
                      </div>
                    )}

                    <div className="glass-panel" style={{ padding: 0, overflow: 'hidden' }}>
                      {wsMonthSales.length === 0 ? (
                        <div style={{ padding: '2rem', textAlign: 'center', color: 'hsl(var(--text-muted))' }}>
                          {isPl ? `Brak faktur sprzedaży za ${selectedMonth}.` : `No sales invoices recorded for ${selectedMonth}.`}
                        </div>
                      ) : (
                        <div className="table-container">
                          <table className="dashboard-table">
                            <thead>
                              <tr>
                                <th>{isPl ? 'Numer i data' : 'Number & Date'}</th>
                                <th>{isPl ? 'Nabywca' : 'Buyer'}</th>
                                <th>{isPl ? 'Netto' : 'Net'}</th>
                                <th>VAT</th>
                                <th>{isPl ? 'Brutto' : 'Gross'}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {wsMonthSales.map((inv, idx) => {
                                const net = Number(inv.summaryPln?.net ?? inv.summary?.net ?? inv.netAmount) || 0;
                                const vat = Number(inv.summaryPln?.vat ?? inv.summary?.vat ?? inv.vatAmount) || 0;
                                const gross = Number(inv.summaryPln?.gross ?? inv.summary?.gross ?? inv.grossAmount) || (net + vat);
                                const buyerName = typeof inv.buyer === 'object' ? inv.buyer?.name : (inv.buyer || inv.buyerName || '—');
                                return (
                                  <tr key={inv.id || inv.invoiceNumber || idx}>
                                    <td>
                                      <div style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{inv.invoiceNumber || '—'}</div>
                                      <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))' }}>{normalizeDateToYmd(inv.saleDate || inv.issueDate)}</div>
                                    </td>
                                    <td>{buyerName}</td>
                                    <td style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}>{formatPLN(net, isPl)}</td>
                                    <td style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}>{formatPLN(vat, isPl)}</td>
                                    <td style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{formatPLN(gross, isPl)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* SUB-TAB 3: CLOSE & PUBLISH VERIFIED MONTHLY FIGURES */}
                {reviewSubTab === 'closing' && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '1rem' }}>
                    <div className="glass-panel" style={{ padding: '1.25rem' }}>
                      <h3 style={{ margin: '0 0 0.35rem', fontSize: '1rem' }}>
                        {isPl ? `Auto-kalkulacja systemu (${selectedMonth})` : `System Auto-Calculation (${selectedMonth})`}
                      </h3>
                      <p style={{ margin: '0 0 1rem', fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
                        {isPl
                          ? 'Wyliczone automatycznie na podstawie dokumentów i ustawień klienta. Możesz skorygować kwoty przed publikacją (np. miesięczny Ryczałt bez przenoszenia ZUS).'
                          : 'Computed from client docs and Polish statutory rules. Adjust any figure below before publishing (e.g. strict per-month Ryczałt vs YTD ZUS carryforward).'}
                      </p>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', fontSize: '0.88rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'hsl(var(--text-secondary))' }}>{isPl ? 'Przychód netto' : 'Net Revenue'}</span>
                          <strong style={{ fontFamily: 'var(--font-mono)' }}>{formatPLN(monthEstimate.revenue, isPl)}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'hsl(var(--text-secondary))' }}>{isPl ? 'Koszty KUP' : 'Deductible Costs'}</span>
                          <strong style={{ fontFamily: 'var(--font-mono)' }}>{formatPLN(monthEstimate.costs, isPl)}</strong>
                        </div>
                        <div style={{ height: '1px', backgroundColor: 'hsl(var(--border-color))' }} />
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>PIT / Ryczałt</span>
                          <strong style={{ fontFamily: 'var(--font-mono)' }}>{formatPLN(monthEstimate.pit, isPl)}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>VAT (JPK_V7M)</span>
                          <strong style={{ fontFamily: 'var(--font-mono)' }}>{formatPLN(monthEstimate.vat, isPl)}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>ZUS DRA</span>
                          <strong style={{ fontFamily: 'var(--font-mono)' }}>{formatPLN(monthEstimate.zus, isPl)}</strong>
                        </div>
                      </div>

                      {selectedClient.type === 'linked' && (
                        <div style={{ marginTop: '1.15rem', paddingTop: '1rem', borderTop: '1px solid hsl(var(--border-color))' }}>
                          <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '0.5rem' }}>
                            {isPl ? 'Załącz oficjalne UPO (JPK / ZUS)' : 'Attach Official UPO (JPK / ZUS)'}
                          </div>
                          <label className="btn btn-secondary" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem' }}>
                            <Upload size={14} />
                            <span>{isPl ? 'Wgraj plik UPO (.pdf / .xml)' : 'Upload UPO (.pdf / .xml)'}</span>
                            <input type="file" accept=".pdf,.xml" hidden onChange={handleUploadClientUpo} />
                          </label>
                          {Array.isArray(clientWorkspace.upoFiles) && clientWorkspace.upoFiles.length > 0 && (
                            <div style={{ marginTop: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem' }}>
                              {clientWorkspace.upoFiles.slice(0, 5).map(u => (
                                <a
                                  key={u.filename}
                                  href={`${API_BASE_URL}/api/accountant/clients/${encodeURIComponent(selectedClient.clientUsername)}/files/filings_upo/${encodeURIComponent(u.filename)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{ color: 'hsl(var(--accent-primary))', fontFamily: 'var(--font-mono)' }}
                                >
                                  {u.filename}
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <form onSubmit={handlePublishMonth} className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      <h3 style={{ margin: 0, fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <UserCheck size={17} style={{ color: 'hsl(var(--accent-success))' }} />
                        <span>{isPl ? 'Zatwierdź i opublikuj kwoty do zapłaty' : 'Confirm & Publish Verified Tax Figures'}</span>
                      </h3>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: '0.65rem' }}>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label">PIT / Ryczałt (zł)</label>
                          <input type="text" inputMode="decimal" className="form-input" value={publishForm.pit} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) })} onChange={e => setPublishForm(p => ({ ...p, pit: sanitizeDecimalInput(e.target.value, { allowNegative: false, maxDecimals: 2, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) }) }))} required />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label">VAT / JPK (zł)</label>
                          <input type="text" inputMode="decimal" className="form-input" value={publishForm.vat} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) })} onChange={e => setPublishForm(p => ({ ...p, vat: sanitizeDecimalInput(e.target.value, { allowNegative: false, maxDecimals: 2, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) }) }))} required />
                        </div>
                        <div className="form-group" style={{ margin: 0 }}>
                          <label className="form-label">ZUS DRA (zł)</label>
                          <input type="text" inputMode="decimal" className="form-input" value={publishForm.zus} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) })} onChange={e => setPublishForm(p => ({ ...p, zus: sanitizeDecimalInput(e.target.value, { allowNegative: false, maxDecimals: 2, lang: isPl ? 'pl' : 'en', onReject: (msg) => toast.warning(msg) }) }))} required />
                        </div>
                      </div>

                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label">{isPl ? 'Notatka księgowego dla klienta (opcjonalnie)' : 'Accountant note for client (optional)'}</label>
                        <textarea
                          rows={3}
                          className="form-input"
                          placeholder={isPl ? 'np. Faktury paliwowe ujęte w 75% KUP; termin płatności ZUS 20-go.' : 'e.g. Car invoices booked at 75% KUP; ZUS & PIT due on the 20th.'}
                          value={publishForm.notes}
                          onChange={e => setPublishForm(p => ({ ...p, notes: e.target.value }))}
                        />
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', marginTop: '0.25rem' }}>
                        <button type="submit" className="btn btn-primary" disabled={publishing} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                          <CheckCircle2 size={15} />
                          <span>
                            {publishing
                              ? (isPl ? 'Zapisywanie...' : 'Publishing...')
                              : (selectedClient.type === 'linked'
                                  ? (isPl ? 'Opublikuj na pulpicie klienta' : 'Publish to Client Dashboard')
                                  : (isPl ? 'Zapisz i zamknij miesiąc' : 'Save & Close Month'))}
                          </span>
                        </button>

                        {selectedClient.type === 'linked' ? (
                          <button type="button" className="btn btn-secondary" onClick={handleFlagMonth} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                            <Flag size={14} />
                            <span>{isPl ? 'Poproś o brakujące dokumenty' : 'Request Missing Docs'}</span>
                          </button>
                        ) : (
                          <button type="button" className="btn btn-secondary" onClick={handleSendManagedEmailSummary} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                            <Send size={14} />
                            <span>{isPl ? 'Wyślij podsumowanie e-mailem' : 'Email Tax Summary'}</span>
                          </button>
                        )}
                      </div>
                    </form>
                  </div>
                )}

                {/* SUB-TAB 4: CLIENT PROFILE & PROXY COMPLIANCE (Zero-Send Live Statutory Data) */}
                {reviewSubTab === 'profile' && (() => {
                  const cs = clientWorkspace.settings || {};
                  const zusInfo = getZusTitleCodeInfo(cs, selectedMonth, isPl);
                  const pkdList = Array.isArray(cs.pkdCodes) ? cs.pkdCodes : [];
                  const fullAddress = [cs.street, cs.postalCode, cs.city].filter(Boolean).join(', ');
                  const ownerName = [cs.firstName, cs.lastName].filter(Boolean).join(' ').trim() || cs.contactPerson || '—';
                  const suspensions = Array.isArray(cs.suspensionPeriods) ? cs.suspensionPeriods : [];
                  const sickLeaves = (Array.isArray(cs.sickLeavePeriods) ? cs.sickLeavePeriods : [])
                    .filter(l => (l?.status || 'active') !== 'cancelled');

                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      {selectedClient.type === 'linked' && clientWorkspace.link?.terminationRequested && (
                        <div className="glass-panel" style={{ padding: '0.9rem 1.15rem', borderColor: 'hsla(var(--accent-warning) / 0.5)', backgroundColor: 'hsla(var(--accent-warning) / 0.08)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
                          <div>
                            <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'hsl(var(--accent-warning))' }}>
                              {isPl ? 'Klient przesłał wypowiedzenie obsługi księgowej' : 'Client requested termination of accounting service'}
                            </div>
                            {clientWorkspace.link.terminationMessage && (
                              <div style={{ fontSize: '0.82rem', color: 'hsl(var(--text-secondary))', marginTop: '0.2rem' }}>
                                “{clientWorkspace.link.terminationMessage}”
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem' }}
                            onClick={() => handleAcceptTermination(selectedClient.clientUsername, cs.companyName)}
                          >
                            {isPl ? 'Przyjmij wypowiedzenie' : 'Accept Termination'}
                          </button>
                        </div>
                      )}

                      <div className="glass-panel" style={{ padding: '1.25rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1.25rem' }}>
                        <div>
                          <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>
                            {isPl ? 'Dane firmy i CEIDG (na żywo)' : 'Company & CEIDG Identity (Live)'}
                          </div>
                          <div style={{ marginTop: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.86rem' }}>
                            <div><strong>{cs.companyName || '—'}</strong></div>
                            <div>{isPl ? 'Właściciel' : 'Owner'}: <strong>{ownerName}</strong></div>
                            <div>NIP: <span style={{ fontFamily: 'var(--font-mono)' }}>{cs.nip || '—'}</span></div>
                            <div>REGON: <span style={{ fontFamily: 'var(--font-mono)' }}>{cs.regon || '—'}</span></div>
                            <div>{isPl ? 'Data rozpoczęcia JDG' : 'Company Opening Date'}: <strong style={{ fontFamily: 'var(--font-mono)' }}>{cs.openingDate || '—'}</strong></div>
                            <div>
                              {isPl ? 'Status CEIDG' : 'CEIDG Status'}:{' '}
                              <span className={`badge-unified ${isClientFrozen(cs, selectedMonth) ? 'badge-unified-warning' : 'badge-unified-info'}`}>
                                {isClientFrozen(cs, selectedMonth)
                                  ? (cs.ceidgStatus || (isPl ? 'ZAWIESZONA' : 'FROZEN / SUSPENDED'))
                                  : (cs.ceidgStatus || (isPl ? 'NIESPRAWDZONY' : 'NOT VERIFIED'))}
                              </span>
                            </div>
                            <div>{isPl ? 'Adres' : 'Address'}: {fullAddress || '—'}</div>
                            <div>E-mail: {cs.companyEmail || '—'}</div>
                            <div>{isPl ? 'Telefon' : 'Phone'}: {cs.phoneNumber || '—'}</div>
                            {cs.website && <div>WWW: {cs.website}</div>}
                            {cs.eDeliveryAddress && <div>e-Doręczenia: <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}>{cs.eDeliveryAddress}</span></div>}
                            {(cs.taxOffice || cs.taxOfficeCode) && (
                              <div>{isPl ? 'Urząd Skarbowy' : 'Tax Office'}: {[cs.taxOffice, cs.taxOfficeCode ? `(${cs.taxOfficeCode})` : ''].filter(Boolean).join(' ')}</div>
                            )}
                            {cs.bdoNumber && <div>BDO: <span style={{ fontFamily: 'var(--font-mono)' }}>{cs.bdoNumber}</span></div>}
                            {cs.lastRegistrySyncAt && (
                              <div style={{ fontSize: '0.74rem', color: 'hsl(var(--text-muted))' }}>
                                {isPl ? 'Ostatnia synchr. GUS/CEIDG' : 'Last GUS/CEIDG sync'}: {new Date(cs.lastRegistrySyncAt).toLocaleString()}
                              </div>
                            )}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>
                            {isPl ? 'Kody ZUS i parametry podatkowe' : 'ZUS Codes & Tax Regime'}
                          </div>
                          <div style={{ marginTop: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.42rem', fontSize: '0.86rem' }}>
                            <div>
                              {isPl ? 'Kod tytułu ubezpieczenia ZUS' : 'ZUS Title Code'}:{' '}
                              <span className="badge-unified badge-unified-info" style={{ fontFamily: 'var(--font-mono)' }}>{zusInfo.code}</span>
                            </div>
                            <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>{zusInfo.label}</div>
                            <div>
                              {isPl ? 'Składka chorobowa' : 'Sickness Insurance'}:{' '}
                              <strong>{cs.sicknessOptIn ? (isPl ? 'Dobrowolna (TAK)' : 'Opted-in (YES)') : (isPl ? 'Brak (NIE)' : 'Not opted-in (NO)')}</strong>
                            </div>
                            <div>
                              {isPl ? 'Forma opodatkowania' : 'Tax Scheme'}:{' '}
                              <strong>
                                {cs.taxScheme === 'ryczalt'
                                  ? `Ryczałt ${(Number(cs.ryczaltRate || 0.085) * 100).toFixed(1).replace(/\.0$/, '')}%`
                                  : cs.taxScheme === 'flat' ? (isPl ? 'Podatek liniowy 19%' : 'Flat Tax 19%') : (isPl ? 'Skala 12% / 32%' : 'Tax Scale 12% / 32%')}
                              </strong>
                            </div>
                            <div>
                              VAT: <strong>{cs.vatStatus === 'exempt' ? (isPl ? 'Zwolniony' : 'Exempt') : (cs.vatPeriod === 'quarterly' ? (isPl ? 'Czynny (kwartalny)' : 'Active (Quarterly)') : (isPl ? 'Czynny (miesięczny)' : 'Active (Monthly)'))}</strong>
                            </div>
                            <div>
                              {isPl ? 'Kasowy PIT (2026)' : 'Cash-Basis PIT (2026)'}:{' '}
                              <strong>{cs.kasowyPit ? (isPl ? 'TAK (metoda kasowa)' : 'YES (Cash-basis)') : (isPl ? 'NIE' : 'NO')}</strong>
                            </div>
                            <div>
                              {isPl ? 'Mały ZUS Plus' : 'Mały ZUS Plus'}:{' '}
                              <strong>{cs.malyZusPlus ? (isPl ? `TAK${cs.malyZusPlusStartDate ? ` (od ${cs.malyZusPlusStartDate})` : ''}` : `YES${cs.malyZusPlusStartDate ? ` (from ${cs.malyZusPlusStartDate})` : ''}`) : (isPl ? 'NIE' : 'NO')}</strong>
                            </div>
                            <div>
                              {isPl ? 'Wakacje składkowe ZUS' : 'ZUS Contribution Holiday'}:{' '}
                              <strong>{cs.wakacjeSkladkoweMonth || (isPl ? 'Brak wybranego miesiąca' : 'None selected')}</strong>
                            </div>
                            <div>
                              {isPl ? 'Umowa o pracę (UoP — zbieg)' : 'Employment Contract (UoP)'}:{' '}
                              <strong>
                                {/* Same rule as taxCalculator: UoP configured when a salary is set or the exemption is ticked */}
                                {(cs.socialExempt || Number(cs.uopIncome) > 0)
                                  ? [
                                      isPl ? 'TAK' : 'YES',
                                      Number(cs.uopIncome) > 0 ? `${formatPLN(cs.uopIncome, isPl)} ${isPl ? 'brutto/mies.' : 'gross/mo'}` : '',
                                      cs.socialExempt ? (isPl ? 'zwolnienie ze składek społecznych' : 'social ZUS exempt') : ''
                                    ].filter(Boolean).join(' — ')
                                  : (isPl ? 'Brak UoP (NIE)' : 'No UoP (NO)')}
                              </strong>
                            </div>
                            <div>
                              {isPl ? 'IKZE (ulga PIT)' : 'IKZE Retirement Deduction'}:{' '}
                              <strong>
                                {cs.ikzeEnabled
                                  ? `${isPl ? 'TAK' : 'YES'}${cs.ikzeAmountPerDeposit ? ` (${formatPLN(cs.ikzeAmountPerDeposit, isPl)} / ${cs.ikzeFrequency || 'monthly'})` : ''}`
                                  : (isPl ? 'NIE' : 'NO')}
                              </strong>
                            </div>
                            <div>
                              {isPl ? 'IKE (emerytalne)' : 'IKE Account'}:{' '}
                              <strong>
                                {cs.ikeEnabled
                                  ? `${isPl ? 'TAK' : 'YES'}${cs.ikeAmountPerDeposit ? ` (${formatPLN(cs.ikeAmountPerDeposit, isPl)} / ${cs.ikeFrequency || 'monthly'})` : ''}`
                                  : (isPl ? 'NIE' : 'NO')}
                              </strong>
                            </div>
                            <div>
                              {isPl ? 'Pojazd domyślnie' : 'Default Vehicle Rule'}:{' '}
                              <strong>
                                {cs.carUsageDefault === 'private_20'
                                  ? (isPl ? 'Prywatny (50% VAT / 20% KUP)' : 'Private (50% VAT / 20% KUP)')
                                  : cs.carUsageDefault === 'business_100'
                                    ? (isPl ? '100% firmowy (VAT-26)' : '100% Business (VAT-26)')
                                    : cs.carUsageDefault === 'none'
                                      ? (isPl ? 'Brak pojazdu' : 'No vehicle')
                                      : (isPl ? 'Mieszany firmowy (50% VAT / 75% KUP)' : 'Mixed Company (50% VAT / 75% KUP)')}
                              </strong>
                            </div>
                            {suspensions.length > 0 && (
                              <div style={{ fontSize: '0.78rem', color: 'hsl(var(--accent-warning))' }}>
                                {isPl ? 'Zawieszenia działalności' : 'Suspension Periods'}: {suspensions.map(s => `${s.start} → ${s.end || '…'}`).join(', ')}
                              </div>
                            )}
                            {sickLeaves.length > 0 && (
                              <div style={{ fontSize: '0.78rem', color: 'hsl(var(--accent-info))', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                <strong>{isPl ? 'Zwolnienia L4 (e-ZLA — ZUS RSA):' : 'L4 Sick Leave (e-ZLA — ZUS RSA):'}</strong>
                                {sickLeaves.map((l, idx) => (
                                  <span key={l.id || idx} style={{ fontFamily: 'var(--font-mono)' }}>
                                    {l.start} → {l.end} ({isPl ? 'kod' : 'code'} {l.benefitCode || '313'}{l.certificateNumber ? ` • ${l.certificateNumber}` : ''}{l.eligibleForBenefit === false ? (isPl ? ' • bez zasiłku' : ' • no benefit') : ''})
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div>
                          <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>
                            {isPl ? 'Rachunki urzędowe i kody PKD' : 'Statutory Accounts & PKD Codes'}
                          </div>
                          <div style={{ marginTop: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.82rem' }}>
                            <div>
                              <div style={{ color: 'hsl(var(--text-muted))' }}>{isPl ? 'Mikrorachunek Podatkowy (PIT/VAT)' : 'Tax Microaccount (PIT/VAT)'}</div>
                              <strong style={{ fontFamily: 'var(--font-mono)' }}>{(cs.nip && formatIBAN(generateTaxMicroaccount(cs.nip))) || '—'}</strong>
                            </div>
                            <div>
                              <div style={{ color: 'hsl(var(--text-muted))' }}>{isPl ? 'Indywidualny rachunek ZUS (NRS)' : 'Individual ZUS Account (NRS)'}</div>
                              <strong style={{ fontFamily: 'var(--font-mono)' }}>{cs.zusAccount || (cs.nip && formatIBAN(generateZusAccount(cs.nip))) || '—'}</strong>
                            </div>
                            {cs.bankAccount && (
                              <div>
                                <div style={{ color: 'hsl(var(--text-muted))' }}>{isPl ? 'Rachunek firmowy klienta' : 'Client Business IBAN'}</div>
                                <strong style={{ fontFamily: 'var(--font-mono)' }}>{formatIBAN(cs.bankAccount)}</strong>
                              </div>
                            )}
                            <div>
                              <div style={{ color: 'hsl(var(--text-muted))', marginBottom: '0.25rem' }}>
                                {isPl ? 'Główny kod PKD' : 'Primary PKD'}: <strong style={{ fontFamily: 'var(--font-mono)', color: 'hsl(var(--text-primary))' }}>{cs.mainPkd || cs.pkd || '—'}</strong>
                              </div>
                              {pkdList.length > 0 && (
                                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.3rem', maxHeight: '260px', overflowY: 'auto' }}>
                                  {pkdList.map((entry, idx) => {
                                    const code = typeof entry === 'string' ? entry : (entry?.code || entry?.kod || '');
                                    const rawDesc = typeof entry === 'string' ? '' : String(entry?.description || entry?.nazwa || '').trim();
                                    // registry fallback text ("Działalność gospodarcza PKD xx") says nothing, so hide it
                                    const desc = /^Działalność gospodarcza PKD /i.test(rawDesc) ? '' : rawDesc;
                                    const isMain = code && code === (cs.mainPkd || cs.pkd);
                                    return (
                                      <li key={`${code}_${idx}`} style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', fontSize: '0.78rem', lineHeight: 1.35 }}>
                                        <span className={`badge-unified ${isMain ? 'badge-unified-info' : 'badge-unified-neutral'}`} style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem', flexShrink: 0 }}>
                                          {code || '—'}
                                        </span>
                                        <span style={{ color: desc ? 'hsl(var(--text-secondary))' : 'hsl(var(--text-muted))', whiteSpace: 'normal' }}>
                                          {desc || (isPl ? 'Brak opisu — zsynchronizuj z GUS / CEIDG' : 'No description — sync with GUS / CEIDG')}
                                        </span>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          </div>
                        </div>

                        {selectedClient.type === 'managed' && (
                          <div>
                            <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-muted))', textTransform: 'uppercase', fontWeight: 700, marginBottom: '0.55rem' }}>
                              {isPl ? 'Pełnomocnictwa i tryb (klient poza aplikacją)' : 'Proxy & Tax Settings (Off-App Client)'}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(cs.ksefProxyAuthorized)}
                                  onChange={e => handleUpdateManagedSettings({ ksefProxyAuthorized: e.target.checked })}
                                />
                                <span>{isPl ? 'Uprawnienie KSeF (ZAW-FA / pełnomocnik KSeF aktywne)' : 'KSeF Proxy Authorized (ZAW-FA / proxy active)'}</span>
                              </label>
                              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(cs.upl1Signed)}
                                  onChange={e => handleUpdateManagedSettings({ upl1Signed: e.target.checked })}
                                />
                                <span>{isPl ? 'UPL-1 złożone w Urzędzie Skarbowym' : 'UPL-1 power of attorney filed'}</span>
                              </label>
                              <select
                                className="form-input"
                                value={cs.taxScheme || 'ryczalt'}
                                onChange={e => handleUpdateManagedSettings({ taxScheme: e.target.value })}
                              >
                                <option value="ryczalt">Ryczałt</option>
                                <option value="scale">{isPl ? 'Skala podatkowa (12%/32%)' : 'Tax Scale (12%/32%)'}</option>
                                <option value="flat">{isPl ? 'Podatek liniowy (19%)' : 'Flat Tax (19%)'}</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}

        {/* ================================================================
            TAB 2: ACCOUNTANT'S OWN BILLING (Reuses InvoiceCreator & InvoiceList)
           ================================================================ */}
        {activeTab === 'kis' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="tab-page-header" style={{ marginBottom: '0.5rem' }}>
              <div className="tab-header-left">
                <h2 className="tab-header-title" style={{ margin: 0 }}>{isPl ? 'Interpretacje KIS' : 'KIS Tax Rulings'}</h2>
                <p className="tab-header-subtitle" style={{ margin: '0.2rem 0 0' }}>
                  {isPl ? 'Wyszukiwarka interpretacji indywidualnych (EUREKA, Krajowa Informacja Skarbowa).' : 'Search individual tax rulings (EUREKA, National Tax Information).'}
                </p>
              </div>
              <div className="tab-header-actions">{renderUtilityBar()}</div>
            </div>
            <Suspense fallback={<div style={{ padding: '2rem', textAlign: 'center' }}>{isPl ? 'Ładowanie…' : 'Loading…'}</div>}>
              <EurekaKisPanel lang={isPl ? 'pl' : 'en'} />
            </Suspense>
          </div>
        )}

        {activeTab === 'billing' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="tab-page-header" style={{ marginBottom: '0.5rem' }}>
              <div className="tab-header-left">
                <h2 className="tab-header-title" style={{ margin: 0 }}>
                  {isPl ? 'Moje faktury za usługi księgowe' : 'My Accounting Fee Invoices'}
                </h2>
                <p className="tab-header-subtitle" style={{ margin: '0.2rem 0 0' }}>
                  {isPl ? 'Wystawiaj faktury swoim klientom JDG (połączonym i obsługiwanym poza aplikacją).' : 'Issue monthly retainer invoices to your connected and managed JDG clients.'}
                </p>
              </div>
              <div className="tab-header-actions" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <div className="segmented-pill-container">
                  <button type="button" className={`segmented-pill-btn${billingSubView === 'list' ? ' active' : ''}`} onClick={() => withViewTransition(() => setBillingSubView('list'))}>
                    {isPl ? 'Lista faktur' : 'Invoice List'}
                  </button>
                  <button type="button" className={`segmented-pill-btn${billingSubView === 'create' ? ' active' : ''}`} onClick={() => withViewTransition(() => setBillingSubView('create'))}>
                    {isPl ? '+ Wystaw fakturę' : '+ Issue Invoice'}
                  </button>
                </div>
                {renderUtilityBar()}
              </div>
            </div>

            <Suspense fallback={<div style={{ padding: '2rem', textAlign: 'center' }}>{isPl ? 'Ładowanie...' : 'Loading...'}</div>}>
              {billingSubView === 'create' ? (
                <InvoiceCreator
                  recipientLang={billingRecipientLang}
                  key={billingInvoiceToEdit?.invoiceNumber || (billingClientPrefill ? (billingClientPrefill.clientUsername || billingClientPrefill.clientId) : 'new')}
                  settings={settings}
                  invoices={invoices}
                  customPartners={billingPartners}
                  onAddCustomPartner={onAddCustomPartner}
                  invoiceToEdit={billingInvoiceToEdit}
                  selectedPartner={billingClientPrefill ? {
                    name: billingClientPrefill.companyName,
                    nip: billingClientPrefill.nip,
                    email: billingClientPrefill.companyEmail || '',
                    phone: billingClientPrefill.phoneNumber || '',
                    street: billingClientPrefill.street || '',
                    postalCode: billingClientPrefill.postalCode || '',
                    city: billingClientPrefill.city || ''
                  } : null}
                  onAddInvoice={(inv) => {
                    if (onInvoiceCreated) onInvoiceCreated(inv);
                    setBillingInvoiceToEdit(null);
                    setBillingSubView('list');
                  }}
                  onCancel={() => {
                    setBillingInvoiceToEdit(null);
                    setBillingSubView('list');
                  }}
                />
              ) : (
                <InvoiceList
                  recipientLang={billingRecipientLang}
                  invoices={invoices}
                  settings={settings}
                  onSaveSettings={onSaveSettings}
                  onAddInvoice={onInvoiceCreated}
                  onEditInvoice={(inv) => {
                    setBillingClientPrefill(null);
                    setBillingInvoiceToEdit(inv);
                    setBillingSubView('create');
                  }}
                  onDeleteInvoice={onDeleteInvoice}
                  onTogglePayment={onTogglePayment}
                  onSendToKsef={onSendToKsef}
                  onUpdateInvoice={onUpdateInvoice}
                  onNewInvoice={() => {
                    setBillingInvoiceToEdit(null);
                    setBillingSubView('create');
                  }}
                />
              )}
            </Suspense>
          </div>
        )}

        {/* ================================================================
            TAB 3: PRACTICE SETTINGS (Reuses Settings.jsx)
           ================================================================ */}
        {activeTab === 'settings' && (
          <Suspense fallback={<div style={{ padding: '2rem', textAlign: 'center' }}>{isPl ? 'Ładowanie...' : 'Loading...'}</div>}>
            <Settings
              settings={settings}
              onSaveSettings={onSaveSettings}
              isAccountant={true}
            />
          </Suspense>
        )}

      {/* ================================================================
          MODAL 1: INVITE APP CLIENT (Anti-Enumeration + Copyable Link)
         ================================================================ */}
      {showInviteModal && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" role="dialog" aria-modal="true" onClick={() => setShowInviteModal(false)}>
          <div className="glass-panel modal-card" style={{ width: '100%', maxWidth: '470px', maxHeight: '90dvh', overflowY: 'auto', padding: '1.5rem', margin: '1rem' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                {isPl ? 'Zaproś klienta JDG do Panelu Biura' : 'Invite a JDG Client to Connect'}
              </h3>
              <button type="button" className="pro-icon-btn" onClick={() => setShowInviteModal(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            {createdInviteUrl ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <div style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>
                  {isPl
                    ? 'Jeśli klient ma już konto, zobaczy zaproszenie bezpośrednio na swoim pulpicie. Jeśli nie — wyślij mu ten jednorazowy link (ważny 7 dni):'
                    : 'If your client already has an account, they will see an Accept banner on their Dashboard. Otherwise send them this 7-day invite link:'}
                </div>
                <div style={{ padding: '0.65rem 0.85rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'hsl(var(--bg-panel))', fontFamily: 'var(--font-mono)', fontSize: '0.78rem', wordBreak: 'break-all' }}>
                  {createdInviteUrl}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      navigator.clipboard.writeText(createdInviteUrl);
                      toast.success(isPl ? 'Skopiowano link!' : 'Invite link copied!');
                    }}
                  >
                    <Copy size={14} /> {isPl ? 'Kopiuj link' : 'Copy Link'}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowInviteModal(false)}>
                    {isPl ? 'Zamknij' : 'Done'}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateInvite} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
                  {isPl
                    ? 'Podaj NIP lub e-mail klienta (albo zostaw puste, aby wygenerować uniwersalny jednorazowy link).'
                    : 'Enter the client’s NIP or email (or leave blank to generate a one-time shareable link).'}
                </p>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">{isPl ? 'Nazwa / etykieta klienta (dla Ciebie)' : 'Client label (for your reference)'}</label>
                  <input className="form-input" placeholder={isPl ? 'np. Jan Kowalski Studio' : 'e.g. Example Studio JDG'} value={inviteForm.clientLabel} onChange={e => setInviteForm(p => ({ ...p, clientLabel: e.target.value }))} />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">{isPl ? 'NIP klienta (opcjonalnie, 10 cyfr)' : 'Client NIP (optional, 10 digits)'}</label>
                  <input className="form-input" placeholder="1234567890" value={inviteForm.targetNip} onChange={e => setInviteForm(p => ({ ...p, targetNip: e.target.value }))} />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">{isPl ? 'E-mail klienta (opcjonalnie)' : 'Client Email (optional)'}</label>
                  <input type="email" className="form-input" placeholder="client@example.pl" value={inviteForm.targetEmail} onChange={e => setInviteForm(p => ({ ...p, targetEmail: e.target.value }))} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.25rem' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowInviteModal(false)}>
                    {isPl ? 'Anuluj' : 'Cancel'}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={inviteSubmitting}>
                    {inviteSubmitting ? (isPl ? 'Tworzenie...' : 'Creating...') : (isPl ? 'Wygeneruj zaproszenie' : 'Create Invitation')}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* ================================================================
          MODAL 2: ADD MANAGED (OFF-APP) CLIENT
         ================================================================ */}
      {showManagedModal && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" role="dialog" aria-modal="true" onClick={() => setShowManagedModal(false)}>
          <div className="glass-panel modal-card" style={{ width: '100%', maxWidth: '490px', maxHeight: '90dvh', overflowY: 'auto', padding: '1.5rem', margin: '1rem' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                {isPl ? 'Dodaj klienta obsługiwanego poza aplikacją' : 'Add Managed (Off-App) JDG Client'}
              </h3>
              <button type="button" className="pro-icon-btn" onClick={() => setShowManagedModal(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: '0 0 1rem', fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
              {isPl
                ? 'Dla klientów, którzy nie logują się do aplikacji. Wpisz 10-cyfrowy NIP — system automatycznie pobierze dane firmy z CEIDG v3 i sprawdzi status pełnomocnika.'
                : 'For clients who do not log into the app. Enter their 10-digit NIP — CEIDG v3 company data and proxy status will populate automatically.'}
            </p>
            <form onSubmit={handleCreateManagedClient} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">{isPl ? 'NIP klienta (10 cyfr)' : 'Client NIP (10 digits)'}</label>
                <input className="form-input" placeholder="1234567890" value={managedForm.nip} onChange={e => setManagedForm(p => ({ ...p, nip: e.target.value }))} required />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">{isPl ? 'Nazwa firmy (opcjonalnie — pobierze z CEIDG)' : 'Company name (optional — auto-fetched from CEIDG)'}</label>
                <input className="form-input" placeholder={isPl ? 'Zostaw puste, aby pobrać z CEIDG' : 'Leave blank to fetch from CEIDG'} value={managedForm.companyName} onChange={e => setManagedForm(p => ({ ...p, companyName: e.target.value }))} />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">{isPl ? 'E-mail klienta (do wysyłki podsumowań podatkowych)' : 'Client email (for monthly tax summaries)'}</label>
                <input type="email" className="form-input" placeholder="client@example.pl" value={managedForm.companyEmail} onChange={e => setManagedForm(p => ({ ...p, companyEmail: e.target.value }))} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">{isPl ? 'Forma opodatkowania' : 'Tax Scheme'}</label>
                  <select className="form-input" value={managedForm.taxScheme} onChange={e => setManagedForm(p => ({ ...p, taxScheme: e.target.value }))}>
                    <option value="ryczalt">Ryczałt</option>
                    <option value="scale">{isPl ? 'Skala (12%/32%)' : 'Scale (12%/32%)'}</option>
                    <option value="flat">{isPl ? 'Liniowy (19%)' : 'Flat (19%)'}</option>
                  </select>
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">VAT</label>
                  <select className="form-input" value={managedForm.vatStatus} onChange={e => setManagedForm(p => ({ ...p, vatStatus: e.target.value }))}>
                    <option value="active">{isPl ? 'Czynny podatnik VAT' : 'VAT Active'}</option>
                    <option value="exempt">{isPl ? 'Zwolniony z VAT' : 'VAT Exempt'}</option>
                  </select>
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={managedForm.ksefProxyAuthorized} onChange={e => setManagedForm(p => ({ ...p, ksefProxyAuthorized: e.target.checked }))} />
                <span>{isPl ? 'Klient nadał mi uprawnienia KSeF (pełnomocnik / ZAW-FA)' : 'Client granted me KSeF proxy authorization (ZAW-FA)'}</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={managedForm.upl1Signed} onChange={e => setManagedForm(p => ({ ...p, upl1Signed: e.target.checked }))} />
                <span>{isPl ? 'Posiadam aktywne pełnomocnictwo UPL-1' : 'Active UPL-1 power of attorney on file'}</span>
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.35rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowManagedModal(false)}>
                  {isPl ? 'Anuluj' : 'Cancel'}
                </button>
                <button type="submit" className="btn btn-primary" disabled={managedSubmitting}>
                  {managedSubmitting ? (isPl ? 'Dodawanie...' : 'Adding...') : (isPl ? 'Dodaj klienta' : 'Add Managed Client')}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
