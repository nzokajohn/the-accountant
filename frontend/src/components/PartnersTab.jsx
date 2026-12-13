import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { User, Mail, ShieldCheck, MapPin, Hash, Plus, Search, Pencil, Edit2, Check, X, Building2, Phone, CreditCard, ArrowLeft, AlertCircle, Trash2, Globe, RefreshCw, Loader, ChevronRight, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { t } from '../utils/translations';
import { formatIBAN } from '../utils/validation';
import { API_BASE_URL } from '../utils/config';
import { getWarsawDateParts } from '../utils/taxBaseline';

const isEuCountry = (countryName) => {
  if (!countryName) return false;
  const c = countryName.toLowerCase().trim();
  const euList = [
    'austria', 'belgium', 'belgia', 'bulgaria', 'bułgaria', 'croatia', 'chorwacja', 
    'cyprus', 'cypr', 'czech republic', 'czechia', 'czechy', 'denmark', 'dania', 
    'estonia', 'finland', 'finlandia', 'france', 'francja', 'germany', 'niemcy', 
    'greece', 'grecja', 'hungary', 'węgry', 'ireland', 'irlandia', 'italy', 'włochy', 
    'latvia', 'łotwa', 'lithuania', 'litwa', 'luxembourg', 'luksemburg', 'malta', 
    'netherlands', 'holandia', 'niderlandy', 'portugal', 'portugalia', 'romania', 'rumunia', 
    'slovakia', 'słowacja', 'slovenia', 'słowenia', 'spain', 'hiszpania', 'sweden', 'szwecja'
  ];
  return euList.some(eu => c === eu || c.startsWith(eu));
};

const detectPartnerTypeFromCountry = (countryName) => {
  if (!countryName) return 'domestic';
  const c = countryName.toLowerCase().trim();
  if (c === 'poland' || c === 'polska' || c === 'pl') return 'domestic';
  if (isEuCountry(c)) return 'EU';
  return 'non_eu';
};

const parseSmartAddress = (addrStr) => {
  const addr = addrStr || '';
  let postalCode = '';
  let street = '';
  let city = '';
  let country = 'Poland';
  
  // 1. Extract zip code if present (Polish XX-XXX or UK/US formats)
  const zipMatchPl = addr.match(/(\d{2}-\d{3})/);
  const zipMatchUk = addr.match(/\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i);
  const zipMatchUs = addr.match(/\b(\d{5}(?:-\d{4})?)\b/);
  
  let cleanAddr = addr;
  if (zipMatchPl) {
    postalCode = zipMatchPl[1];
    cleanAddr = cleanAddr.replace(postalCode, '').trim();
  } else if (zipMatchUk) {
    postalCode = zipMatchUk[1].toUpperCase();
    cleanAddr = cleanAddr.replace(zipMatchUk[0], '').trim();
  } else if (zipMatchUs) {
    postalCode = zipMatchUs[1];
    cleanAddr = cleanAddr.replace(postalCode, '').trim();
  }
  
  // Clean up commas and whitespace
  const parts = cleanAddr.split(',')
    .map(p => p.trim())
    .filter(p => p && p !== '-');
    
  // 2. Identify Country
  const knownCountries = [
    { key: 'Poland', synonyms: ['polska', 'poland', 'pl'] },
    { key: 'United Kingdom', synonyms: ['uk', 'united kingdom', 'wielka brytania', 'great britain', 'england', 'scotland', 'wales'] },
    { key: 'United States', synonyms: ['usa', 'united states', 'stany zjednoczone', 'us'] },
    { key: 'Germany', synonyms: ['germany', 'niemcy', 'deutschland', 'de'] },
    { key: 'France', synonyms: ['france', 'francja', 'fr'] },
    { key: 'Ireland', synonyms: ['ireland', 'irlandia', 'ie'] },
    { key: 'Switzerland', synonyms: ['switzerland', 'szwajcaria', 'ch'] },
    { key: 'Norway', synonyms: ['norway', 'norwegia', 'no'] },
    { key: 'Spain', synonyms: ['spain', 'hiszpania', 'es'] },
    { key: 'Italy', synonyms: ['italy', 'włochy', 'it'] },
    { key: 'Netherlands', synonyms: ['netherlands', 'holandia', 'nl'] },
    { key: 'Sweden', synonyms: ['sweden', 'szwecja', 'se'] },
    { key: 'Canada', synonyms: ['canada', 'kanada', 'ca'] }
  ];

  let matchedCountry = null;
  for (let i = 0; i < parts.length; i++) {
    const partLower = parts[i].toLowerCase();
    const found = knownCountries.find(kc => kc.synonyms.some(s => s === partLower || (partLower.length <= 3 && partLower === s)));
    if (found) {
      matchedCountry = found.key;
      parts.splice(i, 1);
      break;
    }
  }

  if (matchedCountry) {
    country = matchedCountry;
  } else if (parts.length >= 3 && !parts[parts.length - 1].match(/\d/)) {
    country = parts[parts.length - 1];
    parts.splice(parts.length - 1, 1);
  }
  
  // 3. Identify Street and City
  if (parts.length === 2) {
    const p0 = parts[0];
    const p1 = parts[1];
    
    const isStreet1 = /^(ul\.|al\.|os\.|pl\.|street|st\.|road|rd\.|ave|avenue|lane|house|suite|unit)/i.test(p1) || /\d/.test(p1);
    const isStreet0 = /^(ul\.|al\.|os\.|pl\.|street|st\.|road|rd\.|ave|avenue|lane|house|suite|unit)/i.test(p0) || /\d/.test(p0);
    
    if (isStreet1 && !isStreet0) {
      city = p0;
      street = p1;
    } else if (isStreet0 && !isStreet1) {
      street = p0;
      city = p1;
    } else {
      const isKsefFormat = zipMatchPl && addr.trim().startsWith(postalCode);
      if (isKsefFormat) {
        city = p0;
        street = p1;
      } else {
        street = p0;
        city = p1;
      }
    }
  } else if (parts.length === 1) {
    city = parts[0];
  } else if (parts.length >= 3) {
    const isKsefFormat = zipMatchPl && addr.trim().startsWith(postalCode);
    if (isKsefFormat) {
      city = parts[0];
      street = parts.slice(1).join(', ');
    } else {
      street = parts.slice(0, parts.length - 1).join(', ');
      city = parts[parts.length - 1];
    }
  }
  
  return { street, postalCode, city, country };
};

export default function PartnersTab({ 
  invoices = [], 
  expenses = [],
  customPartners = [], 
  onUpdateCustomPartners, 
  onSelectPartnerForInvoice, 
  settings,
  themeToggle
}) {
  const lang = settings?.language || 'en';
  const [view, setView] = useState('list'); // 'list' | 'detail' | 'add'
  const [searchTerm, setSearchTerm] = useState('');
  const [entityFilter, setEntityFilter] = useState('all'); // 'all' | 'business' | 'individual'
  const [roleFilter, setRoleFilter] = useState('all'); // 'all' | 'clients' | 'suppliers'
  const [regionFilter, setRegionFilter] = useState('all'); // 'all' | 'domestic' | 'eu' | 'non_eu'
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState(null);
  const [editingSection, setEditingSection] = useState(null); // null | 'basic' | 'contact' | 'payments' | 'emails'
  
  // Form states
  const [formData, setFormData] = useState({});
  const [bankAccounts, setBankAccounts] = useState([]);
  const [additionalEmails, setAdditionalEmails] = useState([]);
  
  // VAT lookup state
  const [vatStatus, setVatStatus] = useState(null); // null | 'loading' | 'active' | 'inactive' | 'error'
  const [vatMessage, setVatMessage] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [quickActionPartner, setQuickActionPartner] = useState(null);

  // Deleted / Ignored partners state (persisted in localStorage)
  const [deletedPartnerKeys, setDeletedPartnerKeys] = useState(() => {
    try {
      const saved = localStorage.getItem('polish_accountant_deleted_partners');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const partnersMap = {};

  const normalizeKey = (str) => {
    return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();
  };

  const isPartnerDeleted = (nip, name) => {
    const cleanNip = nip ? String(nip).replace(/[^0-9]/g, '') : '';
    const normName = normalizeKey(name);
    return deletedPartnerKeys.some(dk => (cleanNip && dk === cleanNip) || (normName && dk === normName));
  };

  const findExistingPartnerKey = (nip, name) => {
    const cleanNip = nip ? String(nip).replace(/[^0-9]/g, '') : '';
    const normName = normalizeKey(name);
    
    // 1. Direct key match
    if (cleanNip && partnersMap[cleanNip]) return cleanNip;
    if (normName && partnersMap[normName]) return normName;
    
    // 2. Scan entries for matching NIP or name
    for (const [k, p] of Object.entries(partnersMap)) {
      const pCleanNip = p.nip ? String(p.nip).replace(/[^0-9]/g, '') : '';
      if (cleanNip && pCleanNip && cleanNip === pCleanNip) {
        return k;
      }
      const pNormName = normalizeKey(p.name);
      const pNormAbbrev = normalizeKey(p.abbreviatedName);
      if (normName && (normName === pNormName || normName === pNormAbbrev)) {
        return k;
      }
      // Substring match for company name with extra location info
      if (normName && pNormName && (normName.startsWith(pNormName) || pNormName.startsWith(normName)) && Math.min(normName.length, pNormName.length) >= 10) {
        return k;
      }
    }
    return null;
  };
  
  // 1. Seed custom partners first (authoritative user data)
  (customPartners || []).forEach(p => {
    if (p.name) {
      const cleanNip = p.nip ? String(p.nip).replace(/[^0-9]/g, '') : '';
      if (isPartnerDeleted(cleanNip, p.name)) return;

      const key = cleanNip || normalizeKey(p.name);
      const parsedAddr = parseSmartAddress(p.address || `${p.street || ''}, ${p.postalCode || ''} ${p.city || ''}`);
      const initialCountry = p.country || parsedAddr.country || 'Poland';
      const detectedPartnerType = p.partnerType || detectPartnerTypeFromCountry(initialCountry);

      partnersMap[key] = {
        name: p.name,
        nip: p.nip ? String(p.nip) : '',
        companyNo: p.companyNo || '',
        abbreviatedName: p.abbreviatedName || p.name,
        address: p.address || `${p.street || ''}, ${p.postalCode || ''} ${p.city || ''}`.trim(),
        street: p.street || parsedAddr.street,
        postalCode: p.postalCode || parsedAddr.postalCode,
        city: p.city || parsedAddr.city,
        country: initialCountry,
        partnerType: detectedPartnerType,
        entityType: p.entityType || 'business',
        description: p.description || '',
        type: p.type || (lang === 'pl' ? 'Klient' : 'Client'),
        affiliatedEntity: !!p.affiliatedEntity,
        consentToKsef: !!p.consentToKsef,
        confidentialContractor: !!p.confidentialContractor,
        contactPerson: p.contactPerson || '',
        phoneNumber: p.phoneNumber || '',
        email: p.email || '',
        paymentPeriodDays: p.paymentPeriodDays !== undefined ? p.paymentPeriodDays : 14,
        bankAccounts: Array.isArray(p.bankAccounts) ? p.bankAccounts : [],
        additionalEmails: Array.isArray(p.additionalEmails) ? p.additionalEmails : [],
        isCustom: true,
        invoiceCount: 0,
        salesInvoiceCount: 0,
        costInvoiceCount: 0,
        totalRevenuePln: 0,
        totalCostsPln: 0,
        isClient: false,
        isSupplier: false,
        currency: 'PLN'
      };
    }
  });

  // 2. Combine with invoices (buyers / clients - REVENUE)
  (invoices || []).forEach(inv => {
    const name = inv.buyer?.name;
    if (!name) return;
    
    const nip = inv.buyer?.nip ? String(inv.buyer.nip) : '';
    const cleanNip = nip.replace(/[^0-9]/g, '');
    if (isPartnerDeleted(cleanNip, name)) return;

    let existingKey = findExistingPartnerKey(cleanNip, name);
    
    if (!existingKey) {
      const parsedAddr = parseSmartAddress(inv.buyer?.address);
      const initialCountry = parsedAddr.country || 'Poland';
      const mappedCountry = lang === 'pl'
        ? (initialCountry === 'Poland' ? 'Polska' : initialCountry)
        : (initialCountry === 'Polska' ? 'Poland' : initialCountry);
      const detectedPartnerType = detectPartnerTypeFromCountry(mappedCountry);
      
      const newKey = cleanNip || normalizeKey(name);
      partnersMap[newKey] = {
        name,
        nip,
        companyNo: '',
        abbreviatedName: name,
        address: inv.buyer?.address || '',
        street: parsedAddr.street,
        postalCode: parsedAddr.postalCode,
        city: parsedAddr.city,
        country: mappedCountry,
        partnerType: detectedPartnerType,
        entityType: (nip || name.toLowerCase().includes('ltd') || name.toLowerCase().includes('sp.')) ? 'business' : 'individual',
        description: '',
        type: lang === 'pl' ? 'Klient' : 'Client',
        affiliatedEntity: false,
        consentToKsef: false,
        confidentialContractor: false,
        contactPerson: '',
        phoneNumber: '',
        email: inv.buyer?.email || '',
        paymentPeriodDays: 14,
        bankAccounts: [],
        additionalEmails: [],
        isCustom: false,
        invoiceCount: 0,
        salesInvoiceCount: 0,
        costInvoiceCount: 0,
        totalRevenuePln: 0,
        totalCostsPln: 0,
        isClient: true,
        isSupplier: false,
        currency: inv.currency || 'PLN'
      };
      existingKey = newKey;
    }
    
    partnersMap[existingKey].invoiceCount += 1;
    partnersMap[existingKey].salesInvoiceCount = (partnersMap[existingKey].salesInvoiceCount || 0) + 1;
    partnersMap[existingKey].totalRevenuePln += inv.summaryPln?.net || inv.summary?.net || 0;
    partnersMap[existingKey].isClient = true;
    
    // Enrich missing properties on existing partner
    if (!partnersMap[existingKey].isCustom) {
      if (!partnersMap[existingKey].nip && nip) partnersMap[existingKey].nip = nip;
      if (!partnersMap[existingKey].address && inv.buyer?.address) {
        partnersMap[existingKey].address = inv.buyer.address;
        const parsed = parseSmartAddress(inv.buyer.address);
        partnersMap[existingKey].street = parsed.street;
        partnersMap[existingKey].postalCode = parsed.postalCode;
        partnersMap[existingKey].city = parsed.city;
        partnersMap[existingKey].country = parsed.country;
        partnersMap[existingKey].partnerType = detectPartnerTypeFromCountry(parsed.country);
      }
      if (!partnersMap[existingKey].email && inv.buyer?.email) partnersMap[existingKey].email = inv.buyer.email;
    } else {
      // If custom partner was missing address or NIP, enrich from invoice
      if (!partnersMap[existingKey].nip && nip) partnersMap[existingKey].nip = nip;
      if (!partnersMap[existingKey].email && inv.buyer?.email) partnersMap[existingKey].email = inv.buyer.email;
    }
  });

  // 3. Combine with expenses (sellers / suppliers - COSTS)
  (expenses || []).forEach(exp => {
    const name = exp.sellerName;
    if (!name) return;
    
    const nip = exp.sellerNip ? String(exp.sellerNip) : '';
    const cleanNip = nip.replace(/[^0-9]/g, '');
    if (isPartnerDeleted(cleanNip, name)) return;

    let existingKey = findExistingPartnerKey(cleanNip, name);
    
    if (!existingKey) {
      const parsedAddr = parseSmartAddress(exp.sellerAddress);
      const initialCountry = parsedAddr.country || 'Poland';
      const mappedCountry = lang === 'pl'
        ? (initialCountry === 'Poland' ? 'Polska' : initialCountry)
        : (initialCountry === 'Polska' ? 'Poland' : initialCountry);
      const detectedPartnerType = detectPartnerTypeFromCountry(mappedCountry);

      const newKey = cleanNip || normalizeKey(name);
      partnersMap[newKey] = {
        name,
        nip,
        companyNo: '',
        abbreviatedName: name,
        address: exp.sellerAddress || '',
        street: parsedAddr.street,
        postalCode: parsedAddr.postalCode,
        city: parsedAddr.city,
        country: mappedCountry,
        partnerType: detectedPartnerType,
        entityType: 'business',
        description: exp.description || '',
        type: 'Partner',
        affiliatedEntity: false,
        consentToKsef: false,
        confidentialContractor: false,
        contactPerson: '',
        phoneNumber: '',
        email: '',
        paymentPeriodDays: 14,
        bankAccounts: exp.bankAccount ? [{ iban: exp.bankAccount, bankName: '', isDefault: true }] : [],
        additionalEmails: [],
        isCustom: false,
        invoiceCount: 0,
        salesInvoiceCount: 0,
        costInvoiceCount: 0,
        totalRevenuePln: 0,
        totalCostsPln: 0,
        currency: exp.currency || 'PLN'
      };
      existingKey = newKey;
    }
    
    partnersMap[existingKey].invoiceCount += 1;
    partnersMap[existingKey].costInvoiceCount = (partnersMap[existingKey].costInvoiceCount || 0) + 1;
    partnersMap[existingKey].totalCostsPln = (partnersMap[existingKey].totalCostsPln || 0) + (exp.grossAmount || 0);
    partnersMap[existingKey].isSupplier = true;
    
    if (!partnersMap[existingKey].isCustom) {
      if (!partnersMap[existingKey].nip && nip) partnersMap[existingKey].nip = nip;
      if (!partnersMap[existingKey].address && exp.sellerAddress) {
        partnersMap[existingKey].address = exp.sellerAddress;
        const parsed = parseSmartAddress(exp.sellerAddress);
        partnersMap[existingKey].street = parsed.street;
        partnersMap[existingKey].postalCode = parsed.postalCode;
        partnersMap[existingKey].city = parsed.city;
        partnersMap[existingKey].country = parsed.country;
        partnersMap[existingKey].partnerType = detectPartnerTypeFromCountry(parsed.country);
      }
      if (exp.bankAccount && (!partnersMap[existingKey].bankAccounts || partnersMap[existingKey].bankAccounts.length === 0)) {
        partnersMap[existingKey].bankAccounts = [{ iban: exp.bankAccount, bankName: '', isDefault: true }];
      }
    }
  });

  const normalizeForSearch = (str) => {
    return String(str || '').toLowerCase().replace(/[\s\-_./\\,]/g, '').trim();
  };

  const getPartnerEntityInfo = (p) => {
    const hasNipOrTaxId = !!(p.nip && String(p.nip).trim().length > 0) || !!p.companyNo;
    
    // Check for company suffixes & keywords in name (e.g. Ltd, Sp. z o.o., GmbH, Inc, LLC, Corp)
    const companyKeywordsRegex = /\b(ltd|limited|sp\.\s*z\s*o\.o\.|spółka|sp\.k\.|gmbh|inc|llc|corp|corporation|s\.a\.|sa|ag|bv|srl|company|co\.|technologies|studio|agency)\b/i;
    const nameHasCompanyKeyword = companyKeywordsRegex.test(p.name || '') || companyKeywordsRegex.test(p.abbreviatedName || '');

    const isExplicitIndividual = p.entityType === 'individual' || p.clientType === 'individual';
    const isExplicitBusiness = p.entityType === 'business' || p.clientType === 'business';
    
    // An entity is business if explicitly set, or has NIP/Tax ID, or matches company keywords
    const isBusiness = isExplicitBusiness || (!isExplicitIndividual && (hasNipOrTaxId || nameHasCompanyKeyword));
    const isIndividual = !isBusiness;

    // Detect Scope / Region: 'domestic' | 'EU' | 'non_eu'
    let region = p.partnerType;
    if (!region || region === 'foreign') {
      region = detectPartnerTypeFromCountry(p.country);
    }

    const isDomestic = region === 'domestic' || p.country === 'Poland' || p.country === 'Polska';
    const isEu = !isDomestic && (region === 'EU' || isEuCountry(p.country));
    const isNonEu = !isDomestic && !isEu;

    let regionLabel = lang === 'pl' ? 'Krajowy (Polska)' : 'Domestic (Poland)';
    let regionBadge = 'PL';
    if (isEu) {
      regionLabel = lang === 'pl' ? 'Kraje UE (VAT-UE)' : 'EU Member State (VAT-UE)';
      regionBadge = 'EU';
    } else if (isNonEu) {
      regionLabel = lang === 'pl' ? 'Poza UE / Kraje trzecie' : 'Non-EU / Third Countries';
      regionBadge = 'Non-EU';
    }

    if (isIndividual) {
      return {
        key: 'individual',
        isIndividual: true,
        isBusiness: false,
        region,
        regionLabel,
        regionBadge,
        isDomestic,
        isEu,
        isNonEu,
        label: lang === 'pl' ? 'Osoba fizyczna (B2C)' : 'Individual (B2C)',
        badgeBg: 'hsla(270, 75%, 60%, 0.12)',
        badgeBorder: 'hsla(270, 75%, 60%, 0.3)',
        badgeColor: '#c084fc'
      };
    } else if (isNonEu) {
      return {
        key: 'business_non_eu',
        isIndividual: false,
        isBusiness: true,
        region,
        regionLabel,
        regionBadge,
        isDomestic: false,
        isEu: false,
        isNonEu: true,
        label: lang === 'pl' ? 'Firma poza UE (B2B)' : 'Non-EU Business (B2B)',
        badgeBg: 'hsla(195, 85%, 50%, 0.12)',
        badgeBorder: 'hsla(195, 85%, 50%, 0.3)',
        badgeColor: '#38bdf8'
      };
    } else if (isEu) {
      return {
        key: 'business_eu',
        isIndividual: false,
        isBusiness: true,
        region,
        regionLabel,
        regionBadge,
        isDomestic: false,
        isEu: true,
        isNonEu: false,
        label: lang === 'pl' ? 'Firma z UE (VAT-UE)' : 'EU Business (VAT-UE)',
        badgeBg: 'hsla(215, 90%, 55%, 0.12)',
        badgeBorder: 'hsla(215, 90%, 55%, 0.3)',
        badgeColor: '#60a5fa'
      };
    } else {
      return {
        key: 'business_domestic',
        isIndividual: false,
        isBusiness: true,
        region,
        regionLabel,
        regionBadge,
        isDomestic: true,
        isEu: false,
        isNonEu: false,
        label: lang === 'pl' ? 'Firma (B2B)' : 'Business (B2B)',
        badgeBg: 'hsla(var(--accent-primary) / 0.12)',
        badgeBorder: 'hsla(var(--accent-primary) / 0.35)',
        badgeColor: 'hsl(var(--accent-primary))'
      };
    }
  };

  const allPartnersList = Object.values(partnersMap);
  const totalBusinessCount = allPartnersList.filter(p => getPartnerEntityInfo(p).isBusiness).length;
  const totalIndividualCount = allPartnersList.filter(p => getPartnerEntityInfo(p).isIndividual).length;
  const totalClientsCount = allPartnersList.filter(p => p.isClient || p.salesInvoiceCount > 0 || p.totalRevenuePln > 0).length;
  const totalSuppliersCount = allPartnersList.filter(p => p.isSupplier || p.costInvoiceCount > 0 || p.totalCostsPln > 0).length;
  const activeFilterCount = (roleFilter !== 'all' ? 1 : 0) + (entityFilter !== 'all' ? 1 : 0) + (regionFilter !== 'all' ? 1 : 0);

  const partners = allPartnersList.filter(p => {
    const entityInfo = getPartnerEntityInfo(p);
    if (entityFilter === 'business' && !entityInfo.isBusiness) return false;
    if (entityFilter === 'individual' && !entityInfo.isIndividual) return false;
    if (roleFilter === 'clients' && !(p.isClient || p.salesInvoiceCount > 0 || p.totalRevenuePln > 0)) return false;
    if (roleFilter === 'suppliers' && !(p.isSupplier || p.costInvoiceCount > 0 || p.totalCostsPln > 0)) return false;
    if (regionFilter === 'domestic' && !entityInfo.isDomestic) return false;
    if (regionFilter === 'eu' && !entityInfo.isEu) return false;
    if (regionFilter === 'non_eu' && !entityInfo.isNonEu) return false;

    if (!searchTerm || !searchTerm.trim()) return true;

    const term = searchTerm.trim().toLowerCase();
    const termClean = normalizeForSearch(term);
    const termDigits = term.replace(/[^0-9]/g, '');

    const pName = (p.name || '').toLowerCase();
    const pAbbrev = (p.abbreviatedName || '').toLowerCase();
    const pNip = String(p.nip || '');
    const pNipClean = normalizeForSearch(pNip);
    const pNipDigits = pNip.replace(/[^0-9]/g, '');
    const pEmail = (p.email || '').toLowerCase();
    const pCity = (p.city || '').toLowerCase();
    const pStreet = (p.street || '').toLowerCase();
    const pAddress = (p.address || '').toLowerCase();

    // 1. Name or address substring match
    if (pName.includes(term) || pAbbrev.includes(term) || pAddress.includes(term) || pCity.includes(term) || pStreet.includes(term) || pEmail.includes(term)) {
      return true;
    }

    // 2. Alphanumeric match (ignoring spaces, dashes, commas)
    if (termClean && (normalizeForSearch(pName).includes(termClean) || pNipClean.includes(termClean))) {
      return true;
    }

    // 3. NIP digits matching (e.g. pasted 5252248481 or 525-22-48-481)
    if (termDigits.length >= 3 && pNipDigits && (pNipDigits.includes(termDigits) || termDigits.includes(pNipDigits))) {
      return true;
    }

    return false;
  });

  const formatPLN = (val) => {
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(val);
  };

  // Perform NIP lookups via backend
  const handleNipLookup = async (nipToLookup) => {
    if (!nipToLookup || String(nipToLookup).replace(/[^0-9]/g, '').length !== 10) {
      toast.error('Please enter a valid 10-digit NIP.');
      return;
    }
    
    setLookupLoading(true);
    try {
      const headers = settings?.gusApiKey ? { 'X-Gus-Key': settings.gusApiKey } : {};
      const res = await fetch(`${API_BASE_URL}/api/gus-lookup?nip=${nipToLookup}`, { headers });
      const data = await res.json();
      
      if (!res.ok) throw new Error(data.error || 'NIP lookup failed');
      
      setFormData(prev => ({
        ...prev,
        name: data.companyName || prev.name,
        street: data.street || prev.street,
        postalCode: data.postalCode || prev.postalCode,
        city: data.city || prev.city,
        companyNo: data.companyNo || prev.companyNo || ''
      }));
    } catch (err) {
      console.error('[NIP Lookup Error]', err);
      toast.error('Could not lookup company details: ' + err.message);
    } finally {
      setLookupLoading(false);
    }
  };

  // VAT Status verification
  const handleCheckVatStatus = async (nipToCheck) => {
    if (!nipToCheck) return;
    const cleanNip = String(nipToCheck).replace(/[^0-9]/g, '');
    setVatStatus('loading');
    setVatMessage('');
    
    try {
      const headers = settings?.gusApiKey ? { 'X-Gus-Key': settings.gusApiKey } : {};
      const res = await fetch(`${API_BASE_URL}/api/gus-lookup?nip=${cleanNip}`, { headers });
      const data = await res.json();
      
      if (!res.ok) throw new Error(data.error || 'VAT status lookup failed');
      
      setVatStatus('active');
      setVatMessage(`Verified active VAT status via ${data.source || 'VIES'}. Registered name: ${data.companyName}`);
    } catch (err) {
      console.error('[VAT status check error]', err);
      setVatStatus('inactive');
      setVatMessage(err.message || 'Inactive or unregistered in the VAT registry.');
    }
  };

  // Save/Update helper
  
  // White List (Biała Lista) Verification
  const [wlNip, setWlNip] = useState("");
  const [wlAccount, setWlAccount] = useState("");
  const [wlLoading, setWlLoading] = useState(false);
  const [wlResult, setWlResult] = useState(null);
  const [showWlModal, setShowWlModal] = useState(false);
  const [showWlDrawer, setShowWlDrawer] = useState(false);

  const handleVerifyWhiteList = async (nipToCheck, accountToCheck = "") => {
    const rawNip = String(nipToCheck || wlNip).replace(/[^0-9]/g, "");
    if (rawNip.length !== 10) {
      toast.error(lang === "pl" ? "Wprowadź prawidłowy 10-cyfrowy NIP do sprawdzenia na Białej Liście." : "Please enter a valid 10-digit NIP.");
      return;
    }

    setWlLoading(true);
    setWlResult(null);

    try {
      const todayStr = new Date().toISOString().split("T")[0];
      const cleanAcc = (accountToCheck || wlAccount || "").replace(/[\s-]/g, "");
      let url = `${API_BASE_URL}/api/whitelist/${rawNip}?date=${todayStr}`;
      if (cleanAcc) {
        url += `&account=${encodeURIComponent(cleanAcc)}`;
      }

      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "White List check failed");

      setWlResult(data);
      setShowWlModal(true);
    } catch (err) {
      console.error("[White List Error]", err);
      setWlResult({ error: err.message });
      setShowWlModal(true);
    } finally {
      setWlLoading(false);
    }
  };

  const handleSavePartnerChanges = (updatedPartner) => {
    const cleanNip = updatedPartner.nip ? String(updatedPartner.nip).replace(/[^0-9]/g, '') : '';
    const normName = normalizeKey(updatedPartner.name);
    let exists = false;
    
    let updatedCustomList = (customPartners || []).map(p => {
      const pCleanNip = p.nip ? String(p.nip).replace(/[^0-9]/g, '') : '';
      const pNormName = normalizeKey(p.name);
      const isMatchNip = cleanNip && pCleanNip && cleanNip === pCleanNip;
      const isMatchName = normName && (normName === pNormName || (normName.startsWith(pNormName) || pNormName.startsWith(normName)) && Math.min(normName.length, pNormName.length) >= 10);
      
      if (isMatchNip || isMatchName) {
        exists = true;
        return { ...p, ...updatedPartner, isCustom: true };
      }
      return p;
    });

    if (!exists) {
      updatedCustomList = [{ ...updatedPartner, isCustom: true }, ...updatedCustomList];
    }

    onUpdateCustomPartners(updatedCustomList);
  };

  // Action: Delete partner
  const handleDeletePartner = (partnerToDelete) => {
    if (!partnerToDelete) return;
    
    const partnerName = partnerToDelete.name;
    const confirmMsg = lang === 'pl' 
      ? `Czy na pewno chcesz usunąć kontrahenta "${partnerName}" z listy kontrahentów?`
      : `Are you sure you want to delete partner "${partnerName}"?`;
      
    if (!window.confirm(confirmMsg)) return;

    const cleanNip = partnerToDelete.nip ? String(partnerToDelete.nip).replace(/[^0-9]/g, '') : '';
    const normName = normalizeKey(partnerToDelete.name);

    // 1. Remove from customPartners
    const updatedCustomList = (customPartners || []).filter(p => {
      const pCleanNip = p.nip ? String(p.nip).replace(/[^0-9]/g, '') : '';
      const pNormName = normalizeKey(p.name);
      if (cleanNip && pCleanNip && cleanNip === pCleanNip) return false;
      if (normName && (normName === pNormName || normName.startsWith(pNormName) || pNormName.startsWith(normName))) return false;
      return true;
    });
    onUpdateCustomPartners(updatedCustomList);

    // 2. Add keys to deletedPartnerKeys & localStorage so it is never re-synthesized from old invoices
    const newDeletedKeys = [...deletedPartnerKeys];
    if (cleanNip && !newDeletedKeys.includes(cleanNip)) newDeletedKeys.push(cleanNip);
    if (normName && !newDeletedKeys.includes(normName)) newDeletedKeys.push(normName);
    
    setDeletedPartnerKeys(newDeletedKeys);
    try {
      localStorage.setItem('polish_accountant_deleted_partners', JSON.stringify(newDeletedKeys));
    } catch (e) {
      console.error('Error saving deleted partner key', e);
    }

    toast.success(lang === 'pl' ? `Usunięto kontrahenta "${partnerName}"` : `Deleted partner "${partnerName}"`, {
      action: {
        label: lang === 'pl' ? 'Cofnij' : 'Undo',
        onClick: () => {
          const restored = newDeletedKeys.filter(k => k !== cleanNip && k !== normName);
          setDeletedPartnerKeys(restored);
          try {
            localStorage.setItem('polish_accountant_deleted_partners', JSON.stringify(restored));
          } catch {}
          toast.success(lang === 'pl' ? `Przywrócono kontrahenta "${partnerName}"` : `Restored partner "${partnerName}"`);
        }
      }
    });
    
    if (view === 'detail') {
      setView('list');
      setSelectedPartner(null);
    }
  };

  const handleRestoreAllDeletedPartners = () => {
    setDeletedPartnerKeys([]);
    try {
      localStorage.removeItem('polish_accountant_deleted_partners');
    } catch {}
    toast.success(lang === 'pl' ? 'Przywrócono wszystkich usuniętych kontrahentów!' : 'Restored all deleted partners!');
  };

  const [syncingNipMap, setSyncingNipMap] = useState({});
  const [showGusModal, setShowGusModal] = useState(false);
  const [selectedNipsForSync, setSelectedNipsForSync] = useState([]);
  const [modalSearch, setModalSearch] = useState('');
  const [syncStatusMap, setSyncStatusMap] = useState({}); // { [nip]: 'pending' | 'syncing' | 'success' | 'error' }
  const [syncErrorMessageMap, setSyncErrorMessageMap] = useState({});
  const [isSyncingModal, setIsSyncingModal] = useState(false);

  // Eligible partners with valid 10-digit NIP
  const eligibleGusPartners = React.useMemo(() => {
    return partners.filter(p => {
      const cleanNip = String(p.nip || '').replace(/[^0-9]/g, '');
      return cleanNip.length === 10;
    });
  }, [partners]);

  // Safe non-destructive merge: keep all existing user data (email, phone, bankAccounts, etc.) and only update changed fields from GUS
  const mergePartnerWithGusData = (existingPartner, gusData) => {
    const formattedAddress = `${gusData.street || ''}, ${gusData.postalCode || ''} ${gusData.city || ''}`.trim();
    return {
      ...existingPartner, // Preserves email, phoneNumber, contactPerson, bankAccounts, additionalEmails, notes, description, custom types
      name: gusData.companyName || existingPartner.name,
      street: gusData.street || existingPartner.street || '',
      postalCode: gusData.postalCode || existingPartner.postalCode || '',
      city: gusData.city || existingPartner.city || '',
      address: formattedAddress || existingPartner.address,
      companyNo: gusData.companyNo || existingPartner.companyNo || '',
      country: existingPartner.country || (lang === 'pl' ? 'Polska' : 'Poland'),
      lastGusSync: new Date().toISOString()
    };
  };

  // Open the selection modal
  const handleOpenGusSyncModal = () => {
    const allNips = eligibleGusPartners.map(p => String(p.nip).replace(/[^0-9]/g, ''));
    setSelectedNipsForSync(allNips);
    setSyncStatusMap({});
    setSyncErrorMessageMap({});
    setModalSearch('');
    setShowGusModal(true);
  };

  // Toggle single partner selection in modal
  const handleToggleSelectNip = (nip) => {
    setSelectedNipsForSync(prev => 
      prev.includes(nip) ? prev.filter(n => n !== nip) : [...prev, nip]
    );
  };

  // Toggle select all in modal
  const handleToggleSelectAllGus = () => {
    const allNips = eligibleGusPartners.map(p => String(p.nip).replace(/[^0-9]/g, ''));
    if (selectedNipsForSync.length === allNips.length) {
      setSelectedNipsForSync([]);
    } else {
      setSelectedNipsForSync(allNips);
    }
  };

  // Execute selected partners sync batch reliably
  const handleExecuteSelectedSync = async () => {
    if (selectedNipsForSync.length === 0) {
      toast.error(lang === 'pl' ? 'Wybierz co najmniej jednego kontrahenta do synchronizacji.' : 'Select at least one partner to sync.');
      return;
    }

    setIsSyncingModal(true);
    let updatedCount = 0;
    let errorCount = 0;

    // Working copy of customPartners
    let workingCustomList = [...(customPartners || [])];

    for (const nip of selectedNipsForSync) {
      const targetPartner = eligibleGusPartners.find(p => String(p.nip).replace(/[^0-9]/g, '') === nip);
      if (!targetPartner) continue;

      setSyncStatusMap(prev => ({ ...prev, [nip]: 'syncing' }));

      try {
        const headers = settings?.gusApiKey ? { 'X-Gus-Key': settings.gusApiKey } : {};
        const res = await fetch(`${API_BASE_URL}/api/gus-lookup?nip=${nip}`, { headers });
        const data = await res.json();

        if (!res.ok || !data.companyName) {
          throw new Error(data.error || 'Partner not found in live official GUS registry');
        }

        const merged = mergePartnerWithGusData(targetPartner, data);

        let found = false;
        workingCustomList = workingCustomList.map(cp => {
          const cpNip = cp.nip ? String(cp.nip).replace(/[^0-9]/g, '') : '';
          if (cpNip === nip || (!cpNip && cp.name?.toLowerCase() === targetPartner.name?.toLowerCase())) {
            found = true;
            return { ...cp, ...merged, isCustom: true };
          }
          return cp;
        });

        if (!found) {
          workingCustomList = [{ ...merged, isCustom: true }, ...workingCustomList];
        }

        if (selectedPartner && String(selectedPartner.nip).replace(/[^0-9]/g, '') === nip) {
          setSelectedPartner(merged);
          setFormData(prev => ({ ...prev, ...merged }));
        }

        setSyncStatusMap(prev => ({ ...prev, [nip]: 'success' }));
        updatedCount++;
      } catch (err) {
        console.error(`[GUS Sync Error for NIP ${nip}]`, err);
        setSyncStatusMap(prev => ({ ...prev, [nip]: 'error' }));
        setSyncErrorMessageMap(prev => ({ ...prev, [nip]: err.message }));
        errorCount++;
      }
    }

    // Persist complete updated set to state & backend in one single update
    onUpdateCustomPartners(workingCustomList);
    setIsSyncingModal(false);

    toast.success(lang === 'pl' 
      ? `Zsynchronizowano dane z GUS: Zaktualizowano ${updatedCount} firm (${errorCount} błędów). Wszystkie numery tel. i adresy e-mail zostały zachowane!`
      : `GUS Sync complete: Updated ${updatedCount} companies (${errorCount} errors). All custom emails and phones were preserved!`
    );
  };

  // Sync a single partner with live official GUS registry
  const handleSyncPartnerWithGus = async (partnerToSync) => {
    if (!partnerToSync?.nip) {
      toast.error(lang === 'pl' ? 'Kontrahent nie posiada numeru NIP do sprawdzenia w GUS.' : 'Partner has no NIP number to query in GUS.');
      return;
    }
    const cleanNip = String(partnerToSync.nip).replace(/[^0-9]/g, '');
    if (cleanNip.length !== 10) {
      toast.error(lang === 'pl' ? 'Wymagany jest 10-cyfrowy NIP do synchronizacji z GUS.' : 'Valid 10-digit NIP required for GUS sync.');
      return;
    }

    setSyncingNipMap(prev => ({ ...prev, [cleanNip]: true }));
    try {
      const headers = settings?.gusApiKey ? { 'X-Gus-Key': settings.gusApiKey } : {};
      const res = await fetch(`${API_BASE_URL}/api/gus-lookup?nip=${cleanNip}`, { headers });
      const data = await res.json();

      if (!res.ok || !data.companyName) {
        throw new Error(data.error || 'Partner not found in live GUS / CEIDG / KRS registry.');
      }

      const updated = mergePartnerWithGusData(partnerToSync, data);

      handleSavePartnerChanges(updated);
      if (selectedPartner && (String(selectedPartner.nip).replace(/[^0-9]/g, '') === cleanNip || selectedPartner.name === partnerToSync.name)) {
        setSelectedPartner(updated);
        setFormData(prev => ({ ...prev, ...updated }));
      }

      toast.success(lang === 'pl' 
        ? `Zaktualizowano dane firmy ${data.companyName} z oficjalnego rejestru GUS (CEIDG / KRS)! Telefon i e-mail zostały nienaruszone.`
        : `Updated ${data.companyName} address & details from live GUS! All contact details were preserved.`
      );
    } catch (err) {
      console.error('[GUS Sync Error]', err);
      toast.error(lang === 'pl' ? `Błąd synchronizacji z GUS: ${err.message}` : `GUS Sync error: ${err.message}`);
    } finally {
      setSyncingNipMap(prev => ({ ...prev, [cleanNip]: false }));
    }
  };

  // Action: Add partner
  const handleCreatePartner = (e) => {
    e.preventDefault();
    if (!formData.name?.trim()) {
      toast.error('Partner name is required.');
      return;
    }
    
    const formattedAddress = `${formData.street || ''}, ${formData.postalCode || ''} ${formData.city || ''}`.trim();
    
    const newPartner = {
      name: formData.name.trim(),
      nip: formData.nip || '',
      companyNo: formData.companyNo || '',
      abbreviatedName: formData.abbreviatedName || formData.name.trim(),
      address: formattedAddress,
      street: formData.street || '',
      postalCode: formData.postalCode || '',
      city: formData.city || '',
      country: formData.country || 'Poland',
      partnerType: formData.partnerType || 'domestic',
      description: formData.description || '',
      type: formData.type || 'Client',
      affiliatedEntity: !!formData.affiliatedEntity,
      consentToKsef: !!formData.consentToKsef,
      confidentialContractor: !!formData.confidentialContractor,
      contactPerson: formData.contactPerson || '',
      phoneNumber: formData.phoneNumber || '',
      email: formData.email || '',
      paymentPeriodDays: parseInt(formData.paymentPeriodDays) || 14,
      bankAccounts: bankAccounts.filter(Boolean),
      additionalEmails: additionalEmails.filter(Boolean)
    };

    handleSavePartnerChanges(newPartner);
    setView('list');
    setFormData({});
    setBankAccounts([]);
    setAdditionalEmails([]);
  };

  // Action: Edit section save
  const handleSaveSection = (sectionName) => {
    let updatedFields = {};
    
    if (sectionName === 'basic') {
      const formattedAddress = `${formData.street || ''}, ${formData.postalCode || ''} ${formData.city || ''}`.trim();
      updatedFields = {
        nip: formData.nip || '',
        companyNo: formData.companyNo || '',
        name: formData.name || selectedPartner.name,
        abbreviatedName: formData.abbreviatedName || formData.name || selectedPartner.name,
        street: formData.street || '',
        postalCode: formData.postalCode || '',
        city: formData.city || '',
        country: formData.country || 'Poland',
        partnerType: formData.partnerType || 'domestic',
        entityType: formData.entityType || 'business',
        description: formData.description || '',
        type: formData.type || 'Client',
        affiliatedEntity: !!formData.affiliatedEntity,
        consentToKsef: !!formData.consentToKsef,
        confidentialContractor: !!formData.confidentialContractor,
        address: formattedAddress
      };
    } else if (sectionName === 'contact') {
      updatedFields = {
        contactPerson: formData.contactPerson || '',
        phoneNumber: formData.phoneNumber || '',
        email: formData.email || ''
      };
    } else if (sectionName === 'payments') {
      updatedFields = {
        paymentPeriodDays: parseInt(formData.paymentPeriodDays) || 14,
        bankAccounts: bankAccounts.filter(Boolean)
      };
    } else if (sectionName === 'emails') {
      updatedFields = {
        additionalEmails: additionalEmails.filter(Boolean)
      };
    }

    const updatedPartner = {
      ...selectedPartner,
      ...updatedFields
    };

    handleSavePartnerChanges(updatedPartner);
    setSelectedPartner(updatedPartner);
    setEditingSection(null);
  };

  // Toggle edit section helper
  const startEditingSection = (sectionName) => {
    setEditingSection(sectionName);
    
    const entityInfo = getPartnerEntityInfo(selectedPartner);
    // Seed edit form states
    setFormData({
      nip: selectedPartner.nip || '',
      companyNo: selectedPartner.companyNo || '',
      name: selectedPartner.name || '',
      abbreviatedName: selectedPartner.abbreviatedName || selectedPartner.name || '',
      street: selectedPartner.street || '',
      postalCode: selectedPartner.postalCode || '',
      city: selectedPartner.city || '',
      country: selectedPartner.country || 'Poland',
      partnerType: selectedPartner.partnerType || entityInfo.region || 'domestic',
      entityType: selectedPartner.entityType || (entityInfo.isIndividual ? 'individual' : 'business'),
      description: selectedPartner.description || '',
      type: selectedPartner.type || 'Client',
      affiliatedEntity: !!selectedPartner.affiliatedEntity,
      consentToKsef: !!selectedPartner.consentToKsef,
      confidentialContractor: !!selectedPartner.confidentialContractor,
      contactPerson: selectedPartner.contactPerson || '',
      phoneNumber: selectedPartner.phoneNumber || '',
      email: selectedPartner.email || '',
      paymentPeriodDays: selectedPartner.paymentPeriodDays || 14
    });
    
    setBankAccounts(selectedPartner.bankAccounts || []);
    setAdditionalEmails(selectedPartner.additionalEmails || []);
    setVatStatus(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      
      {/* ────────────────── 1. MAIN PARTNERS LIST VIEW ────────────────── */}
      {view === 'list' && (
        <>
          <div className="tab-page-header">
            <div className="tab-header-left">
              <h2 className="tab-header-title">
                {t('partners', lang)}
              </h2>
              <p className="tab-header-subtitle">
                {lang === 'pl' 
                  ? 'Przeglądaj swoich nabywców i klientów, śledź całkowite przychody i zarządzaj danymi kontaktowymi firmy.' 
                  : 'View your buyers and clients, track total revenue, and manage company contact details directly.'
                }
              </p>
            </div>
            <div className="tab-header-actions">
              <button 
                onClick={handleOpenGusSyncModal}
                className="btn btn-secondary" 
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.45rem 0.95rem', fontSize: '0.85rem' }}
                title="Select and synchronize partner addresses and legal details from official live GUS (CEIDG / KRS) registry"
              >
                <RefreshCw size={14} />
                <span>{lang === 'pl' ? 'Synchronizuj z GUS (Live)' : 'Sync with Live GUS'}</span>
              </button>
              <button 
                onClick={() => {
                  setView('add');
                  setFormData({ country: 'Poland', partnerType: 'domestic', type: 'Client', paymentPeriodDays: 14 });
                  setBankAccounts(['']);
                  setAdditionalEmails(['']);
                }}
                className="btn btn-primary"
                aria-label={lang === 'pl' ? 'Dodaj partnera' : 'Add Partner'}
                title={lang === 'pl' ? 'Dodaj partnera' : 'Add Partner'}
                style={{ width: '36px', height: '36px', padding: 0, borderRadius: '999px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Plus size={18} />
              </button>
              {themeToggle}
            </div>
          </div>


          {/* Unified Command Toolbar: Search, Entity Filters & White List Verifier */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div className="glass-panel" style={{ padding: '0.65rem 1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '240px' }}>
                <Search size={16} style={{ color: 'hsl(var(--text-muted))', flexShrink: 0 }} />
                <input 
                  type="text" 
                  placeholder={lang === 'pl' ? 'Szukaj partnera po nazwie, NIP, mieście...' : 'Search partner by name, NIP, city...'} 
                  className="form-input" 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{ border: 'none', background: 'transparent', padding: '0.25rem', width: '100%', outline: 'none', color: 'inherit', fontSize: '0.86rem' }}
                />
              </div>

              {/* Filter Popover, White List Action & Restore */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setFilterMenuOpen(v => !v)}
                    className={`btn ${activeFilterCount > 0 || filterMenuOpen ? 'btn-primary' : 'btn-secondary'}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.8rem',
                      borderRadius: 'var(--radius-sm)'
                    }}
                  >
                    <SlidersHorizontal size={14} />
                    <span>{lang === 'pl' ? 'Filtruj' : 'Filter'}</span>
                    {activeFilterCount > 0 && (
                      <span style={{
                        backgroundColor: 'rgba(255,255,255,0.22)',
                        borderRadius: '999px',
                        padding: '0 0.4rem',
                        fontSize: '0.72rem',
                        fontWeight: 700
                      }}>
                        {activeFilterCount}
                      </span>
                    )}
                  </button>

                  {filterMenuOpen && (
                    <div
                      className="glass-panel"
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: 'calc(100% + 6px)',
                        minWidth: '275px',
                        padding: '0.85rem',
                        zIndex: 50,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.8rem',
                        boxShadow: '0 12px 32px rgba(0,0,0,0.32)'
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'hsl(var(--text-muted))', marginBottom: '0.35rem' }}>
                          {lang === 'pl' ? 'Rola (Sprzedaż / Koszty)' : 'Role (Sales / Costs)'}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                          {[
                            { id: 'all', label: `${lang === 'pl' ? 'Wszystkie' : 'All'} (${allPartnersList.length})` },
                            { id: 'clients', label: `${lang === 'pl' ? 'Sprzedaż (Klienci)' : 'Sales (Clients)'} (${totalClientsCount})` },
                            { id: 'suppliers', label: `${lang === 'pl' ? 'Koszty (Dostawcy)' : 'Costs (Suppliers)'} (${totalSuppliersCount})` }
                          ].map(opt => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setRoleFilter(opt.id)}
                              style={{
                                padding: '0.28rem 0.6rem', fontSize: '0.75rem', borderRadius: '6px', border: '1px solid hsla(var(--text-primary) / 0.12)',
                                cursor: 'pointer', fontWeight: roleFilter === opt.id ? 700 : 500,
                                backgroundColor: roleFilter === opt.id ? 'hsl(var(--accent-primary))' : 'transparent',
                                color: roleFilter === opt.id ? '#fff' : 'hsl(var(--text-secondary))'
                              }}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'hsl(var(--text-muted))', marginBottom: '0.35rem' }}>
                          {lang === 'pl' ? 'Typ podmiotu' : 'Entity Type'}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                          {[
                            { id: 'all', label: lang === 'pl' ? 'Wszystkie' : 'All' },
                            { id: 'business', label: `${lang === 'pl' ? 'Firmy' : 'Business'} (${totalBusinessCount})` },
                            { id: 'individual', label: `${lang === 'pl' ? 'Osoby fiz.' : 'Individuals'} (${totalIndividualCount})` }
                          ].map(opt => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setEntityFilter(opt.id)}
                              style={{
                                padding: '0.28rem 0.6rem', fontSize: '0.75rem', borderRadius: '6px', border: '1px solid hsla(var(--text-primary) / 0.12)',
                                cursor: 'pointer', fontWeight: entityFilter === opt.id ? 700 : 500,
                                backgroundColor: entityFilter === opt.id ? 'hsl(var(--accent-primary))' : 'transparent',
                                color: entityFilter === opt.id ? '#fff' : 'hsl(var(--text-secondary))'
                              }}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'hsl(var(--text-muted))', marginBottom: '0.35rem' }}>
                          {lang === 'pl' ? 'Region / VAT' : 'Region / VAT'}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                          {[
                            { id: 'all', label: lang === 'pl' ? 'Wszystkie' : 'All' },
                            { id: 'domestic', label: lang === 'pl' ? 'Polska (PL)' : 'Domestic (PL)' },
                            { id: 'eu', label: lang === 'pl' ? 'UE (VAT-UE)' : 'EU (VAT-UE)' },
                            { id: 'non_eu', label: lang === 'pl' ? 'Poza UE' : 'Non-EU' }
                          ].map(opt => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setRegionFilter(opt.id)}
                              style={{
                                padding: '0.28rem 0.6rem', fontSize: '0.75rem', borderRadius: '6px', border: '1px solid hsla(var(--text-primary) / 0.12)',
                                cursor: 'pointer', fontWeight: regionFilter === opt.id ? 700 : 500,
                                backgroundColor: regionFilter === opt.id ? 'hsl(var(--accent-primary))' : 'transparent',
                                color: regionFilter === opt.id ? '#fff' : 'hsl(var(--text-secondary))'
                              }}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={() => { setRoleFilter('all'); setEntityFilter('all'); setRegionFilter('all'); }}
                          style={{
                            alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0,
                            color: 'hsl(var(--accent-danger))', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline'
                          }}
                        >
                          {lang === 'pl' ? 'Wyczyść filtry' : 'Reset filters'}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowWlDrawer(!showWlDrawer)}
                  className={`btn ${showWlDrawer ? 'btn-primary' : 'btn-secondary'}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.35rem 0.75rem',
                    fontSize: '0.8rem',
                    borderRadius: 'var(--radius-sm)'
                  }}
                  title={lang === 'pl' ? 'Weryfikacja na Białej Liście Podatników VAT & MPP' : 'White List (Biała Lista) & Split Payment Verifier'}
                >
                  <ShieldCheck size={14} />
                  <span>{lang === 'pl' ? 'Biała Lista' : 'White List'}</span>
                </button>

                {deletedPartnerKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRestoreAllDeletedPartners}
                    className="btn btn-secondary"
                    style={{ 
                      padding: '0.35rem 0.65rem', 
                      fontSize: '0.76rem', 
                      display: 'inline-flex', 
                      alignItems: 'center', 
                      gap: '0.35rem', 
                      color: 'hsl(var(--accent-warning))',
                      border: '1px dashed hsla(var(--accent-warning) / 0.5)'
                    }}
                    title={lang === 'pl' ? 'Przywróć wszystkich usuniętych partnerów' : 'Restore all deleted partners'}
                  >
                    <RotateCcw size={13} /> {lang === 'pl' ? `Przywróć (${deletedPartnerKeys.length})` : `Restore (${deletedPartnerKeys.length})`}
                  </button>
                )}
              </div>
            </div>

            {/* Collapsible White List Quick Verifier Drawer */}
            {showWlDrawer && (
              <div 
                className="glass-panel" 
                style={{ 
                  padding: '1rem 1.25rem', 
                  display: 'flex', 
                  flexDirection: 'column', 
                  gap: '0.75rem', 
                  border: '1px solid hsla(var(--accent-primary) / 0.3)', 
                  backgroundColor: 'hsla(var(--accent-primary) / 0.04)',
                  animation: 'fadeIn 0.15s ease-out'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <ShieldCheck size={18} className="text-accent-primary" />
                    <strong style={{ fontSize: '0.9rem', color: 'hsl(var(--text-primary))' }}>
                      {lang === 'pl' ? 'Weryfikacja na Białej Liście Podatników VAT & MPP (MF)' : 'Ministry of Finance White List & Split Payment Verifier'}
                    </strong>
                  </div>
                  <button 
                    type="button" 
                    onClick={() => setShowWlDrawer(false)}
                    style={{ background: 'none', border: 'none', color: 'hsl(var(--text-muted))', cursor: 'pointer', padding: '0.2rem' }}
                    title={lang === 'pl' ? 'Zamknij' : 'Close'}
                  >
                    <X size={16} />
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    placeholder="NIP (10 digits)"
                    value={wlNip}
                    onChange={(e) => setWlNip(e.target.value)}
                    className="form-input"
                    style={{ width: '160px', padding: '0.4rem 0.65rem', fontSize: '0.84rem' }}
                  />
                  <input
                    type="text"
                    placeholder={lang === 'pl' ? 'Nr rachunku IBAN (opcjonalnie)' : 'Bank IBAN (optional)'}
                    value={wlAccount}
                    onChange={(e) => setWlAccount(e.target.value)}
                    className="form-input"
                    style={{ flex: 1, minWidth: '220px', padding: '0.4rem 0.65rem', fontSize: '0.84rem' }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleVerifyWhiteList(wlNip, wlAccount)}
                    disabled={wlLoading}
                    style={{ padding: '0.4rem 0.95rem', fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                  >
                    <ShieldCheck size={14} /> 
                    {wlLoading ? (lang === 'pl' ? 'Sprawdzam...' : 'Checking...') : (lang === 'pl' ? 'Sprawdź Białą Listę' : 'Verify White List')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 1c. Partners Grid / List */}
          {partners.length === 0 ? (
            <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center', color: 'hsl(var(--text-muted))' }}>
              <Building2 size={48} style={{ margin: '0 auto 1rem', opacity: 0.4 }} />
              <h3>{lang === 'pl' ? 'Nie znaleziono partnerów' : 'No partners found'}</h3>
              <p style={{ fontSize: '0.9rem', marginTop: '0.25rem' }}>
                {searchTerm 
                  ? (lang === 'pl' ? 'Spróbuj wpisać inną frazę lub pobierz dane z rejestru.' : 'Try a different search query or fetch details from official registry.') 
                  : (lang === 'pl' ? 'Dodaj pierwszego partnera lub wystaw fakturę, aby rozpocząć.' : 'Add your first partner or issue an invoice to get started.')
                }
              </p>
              {searchTerm && searchTerm.replace(/[^0-9]/g, '').length >= 9 ? (
                <button 
                  className="btn btn-primary"
                  style={{ marginTop: '1rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                  onClick={() => {
                    const nipDigits = searchTerm.replace(/[^0-9]/g, '');
                    setFormData({ nip: nipDigits });
                    setView('add');
                    handleNipLookup(nipDigits);
                  }}
                >
                  <Search size={16} /> {lang === 'pl' ? `Pobierz NIP ${searchTerm.trim()} z rejestru GUS / VIES` : `Fetch NIP ${searchTerm.trim()} from GUS / VIES`}
                </button>
              ) : (
                <button 
                  className="btn btn-primary"
                  style={{ marginTop: '1rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}
                  onClick={() => setView('add')}
                >
                  <Plus size={15} /> {lang === 'pl' ? 'Dodaj nowego partnera' : 'Add New Partner'}
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: '1.5rem' }}>
              {partners.map((partner, idx) => {
                const entityInfo = getPartnerEntityInfo(partner);

                return (
                  <div 
                    key={idx} 
                    className="glass-panel" 
                    style={{ 
                      padding: '1.25rem 1.5rem', 
                      display: 'flex', 
                      flexDirection: 'column', 
                      justifyContent: 'space-between', 
                      gap: '1rem',
                      cursor: 'pointer',
                      transition: 'transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease',
                      position: 'relative'
                    }}
                    onClick={() => {
                      setQuickActionPartner(partner);
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = 'hsl(var(--accent-primary) / 0.5)';
                      e.currentTarget.style.transform = 'translateY(-2px)';
                      e.currentTarget.style.boxShadow = '0 10px 20px -5px rgba(0,0,0,0.15)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = '';
                      e.currentTarget.style.transform = '';
                      e.currentTarget.style.boxShadow = '';
                    }}
                  >
                    {/* Top Section: Company / Person Name & Entity Type Badge */}
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', marginBottom: '0.6rem' }}>
                        <h3 style={{ fontSize: '1.05rem', fontWeight: 700, lineHeight: 1.35, fontFamily: 'var(--font-heading)', color: 'hsl(var(--text-primary))', margin: 0, flex: 1 }}>
                          {partner.name}
                        </h3>
                        <span style={{ 
                          fontSize: '0.7rem', 
                          padding: '0.2rem 0.55rem', 
                          borderRadius: '4px', 
                          backgroundColor: entityInfo.badgeBg, 
                          color: entityInfo.badgeColor, 
                          border: `1px solid ${entityInfo.badgeBorder}`,
                          flexShrink: 0, 
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem'
                        }}>
                          {entityInfo.label}
                        </span>
                      </div>

                      {/* Metadata list */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.82rem', color: 'hsl(var(--text-secondary))' }}>
                        {partner.nip ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            {entityInfo.isDomestic ? (
                              <>
                                <Hash size={13} style={{ color: 'hsl(var(--accent-primary))', flexShrink: 0 }} />
                                <span>NIP: <strong style={{ color: 'hsl(var(--text-primary))' }}>{String(partner.nip).replace(/[^0-9]/g, '')}</strong></span>
                              </>
                            ) : (
                              <>
                                <Globe size={13} style={{ color: '#38bdf8', flexShrink: 0 }} />
                                <span>{lang === 'pl' ? 'Nr ident. podatkowej (Tax ID): ' : 'Tax ID / VAT No.: '}<strong style={{ color: 'hsl(var(--text-primary))' }}>{String(partner.nip)}</strong></span>
                              </>
                            )}
                          </div>
                        ) : entityInfo.isIndividual ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#c084fc' }}>
                            <User size={13} style={{ flexShrink: 0 }} />
                            <span style={{ fontSize: '0.78rem' }}>{lang === 'pl' ? 'Klient prywatny (faktura bez NIP)' : 'Private consumer (No NIP)'}</span>
                          </div>
                        ) : null}
                        {partner.address && (
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                            <MapPin size={13} style={{ color: 'hsl(var(--accent-info))', marginTop: '2px', flexShrink: 0 }} />
                            <span style={{ lineHeight: 1.35 }}>{partner.address}</span>
                          </div>
                        )}
                        {partner.email && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Mail size={13} style={{ color: 'hsl(var(--accent-warning))', flexShrink: 0 }} />
                            <span style={{ wordBreak: 'break-all' }}>{partner.email}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom Section: Dynamic Net Balance Metrics Bar & Manage Indicator */}
                    {(() => {
                      const totalRev = partner.totalRevenuePln || 0;
                      const totalCost = partner.totalCostsPln || 0;
                      const netBalance = totalRev - totalCost;
                      const isNetRevenue = netBalance >= 0;

                      return (
                        <div style={{ 
                          display: 'flex', 
                          alignItems: 'center', 
                          justifyContent: 'space-between', 
                          padding: '0.55rem 0.85rem', 
                          backgroundColor: 'hsla(var(--accent-primary) / 0.04)', 
                          borderRadius: 'var(--radius-sm)', 
                          border: '1px solid hsla(var(--border-color) / 0.35)',
                          fontSize: '0.8rem',
                          marginTop: 'auto'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
                            <span style={{ color: 'hsl(var(--text-secondary))' }}>
                              {lang === 'pl' ? 'Faktury: ' : 'Invoices: '}<strong style={{ color: 'hsl(var(--text-primary))' }}>{partner.invoiceCount}</strong>
                            </span>
                            {isNetRevenue ? (
                              <span style={{ color: 'hsl(var(--text-secondary))' }}>
                                {lang === 'pl' ? 'Przychód: ' : 'Revenue: '}
                                <strong style={{ color: 'hsl(var(--accent-success))' }}>
                                  {formatPLN(netBalance)}
                                </strong>
                              </span>
                            ) : (
                              <span style={{ color: 'hsl(var(--text-secondary))' }}>
                                {lang === 'pl' ? 'Koszty: ' : 'Costs: '}
                                <strong style={{ color: '#fb7185' }}>
                                  {formatPLN(Math.abs(netBalance))}
                                </strong>
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: '0.76rem', color: 'hsl(var(--accent-primary))', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                            {lang === 'pl' ? 'Zarządzaj' : 'Manage'} ➔
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ────────────────── 2. ADD PARTNER FORM VIEW ────────────────── */}
      {view === 'add' && (
        <div className="glass-panel" style={{ padding: '2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '1rem' }}>
            <h2 style={{ fontSize: '1.8rem', fontFamily: 'var(--font-heading)' }}>
              Add Business Partner
            </h2>
            <button className="btn btn-secondary" onClick={() => setView('list')}>
              <ArrowLeft size={16} style={{ marginRight: '0.5rem' }} /> Return to the list
            </button>
          </div>

          <form onSubmit={handleCreatePartner} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            
            {/* Grid Layout for Form Sections */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '2rem' }}>
              
              {/* Left Column: Basic & Address */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <h3 style={{ fontSize: '1.2rem', color: 'hsl(var(--accent-primary))', borderBottom: '1px solid hsl(var(--border-color) / 0.3)', paddingBottom: '0.5rem' }}>
                  {lang === 'pl' ? 'Podstawowe dane partnera' : 'Basic Details'}
                </h3>

                {/* Entity Type Selection (Business vs Individual) */}
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.4rem', fontWeight: 600, color: 'hsl(var(--text-primary))' }}>
                    {lang === 'pl' ? 'Typ klienta / podmiotu' : 'Client Entity Type'}
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, entityType: 'business' })}
                      style={{
                        padding: '0.55rem 0.75rem',
                        fontSize: '0.85rem',
                        fontWeight: (formData.entityType || 'business') === 'business' ? 700 : 500,
                        borderRadius: '6px',
                        border: (formData.entityType || 'business') === 'business' ? '2px solid hsl(var(--accent-primary))' : '1px solid hsl(var(--border-color))',
                        backgroundColor: (formData.entityType || 'business') === 'business' ? 'hsla(var(--accent-primary) / 0.12)' : 'transparent',
                        color: (formData.entityType || 'business') === 'business' ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-secondary))',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.4rem'
                      }}
                    >
                      {lang === 'pl' ? 'Firma / Działalność (B2B)' : 'Business (B2B)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, entityType: 'individual', nip: '', companyNo: '' })}
                      style={{
                        padding: '0.55rem 0.75rem',
                        fontSize: '0.85rem',
                        fontWeight: formData.entityType === 'individual' ? 700 : 500,
                        borderRadius: '6px',
                        border: formData.entityType === 'individual' ? '2px solid #9333ea' : '1px solid hsl(var(--border-color))',
                        backgroundColor: formData.entityType === 'individual' ? 'hsla(270, 80%, 65%, 0.15)' : 'transparent',
                        color: formData.entityType === 'individual' ? '#c084fc' : 'hsl(var(--text-secondary))',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.4rem'
                      }}
                    >
                      {lang === 'pl' ? 'Osoba fizyczna (B2C)' : 'Individual (B2C)'}
                    </button>
                  </div>
                </div>

                {formData.entityType !== 'individual' ? (
                  <>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end' }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                          NIP (Tax ID No.)
                        </label>
                        <input 
                          type="text" 
                          placeholder="0000000000" 
                          className="form-input" 
                          value={formData.nip || ''}
                          onChange={(e) => setFormData({ ...formData, nip: e.target.value })}
                        />
                      </div>
                      <button 
                        type="button"
                        onClick={() => handleNipLookup(formData.nip)}
                        disabled={lookupLoading}
                        className="btn btn-secondary"
                        style={{ height: '38px', padding: '0 1rem' }}
                      >
                        {lookupLoading ? (lang === 'pl' ? 'Pobieram...' : 'Loading...') : (lang === 'pl' ? 'Pobierz z GUS' : 'Lookup NIP')}
                      </button>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                        Company No. (REGON)
                      </label>
                      <input 
                        type="text" 
                        placeholder="Company registry number" 
                        className="form-input" 
                        value={formData.companyNo || ''}
                        onChange={(e) => setFormData({ ...formData, companyNo: e.target.value })}
                      />
                    </div>
                  </>
                ) : (
                  <div style={{
                    padding: '0.65rem 0.85rem',
                    backgroundColor: 'hsla(270, 75%, 60%, 0.1)',
                    border: '1px solid hsla(270, 75%, 60%, 0.3)',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    color: '#c084fc',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem'
                  }}>
                    <User size={16} />
                    <span>{lang === 'pl' ? 'Klient prywatny / konsument – brak numeru NIP (faktura imienna bez NIP)' : 'Private consumer – no NIP required (individual receipt/invoice)'}</span>
                  </div>
                )}

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                    Name of the business partner *
                  </label>
                  <input 
                    type="text" 
                    required
                    placeholder="Full company name" 
                    className="form-input" 
                    value={formData.name || ''}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                    Abbreviated name
                  </label>
                  <input 
                    type="text" 
                    placeholder="Shorthand company name" 
                    className="form-input" 
                    value={formData.abbreviatedName || ''}
                    onChange={(e) => setFormData({ ...formData, abbreviatedName: e.target.value })}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '1rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      Street & Number
                    </label>
                    <input 
                      type="text" 
                      placeholder={lang === 'pl' ? 'np. ul. Przykładowa 1' : 'e.g. Example Street 1'} 
                      className="form-input" 
                      value={formData.street || ''}
                      onChange={(e) => setFormData({ ...formData, street: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      Postal Code
                    </label>
                    <input 
                      type="text" 
                      placeholder="00-001" 
                      className="form-input" 
                      value={formData.postalCode || ''}
                      onChange={(e) => setFormData({ ...formData, postalCode: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      Place (City)
                    </label>
                    <input 
                      type="text" 
                      placeholder={lang === 'pl' ? 'np. Warszawa' : 'e.g. City'} 
                      className="form-input" 
                      value={formData.city || ''}
                      onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      Country
                    </label>
                    <input 
                      type="text" 
                      placeholder="e.g. Poland" 
                      className="form-input" 
                      value={formData.country || 'Poland'}
                      onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      {lang === 'pl' ? 'Obszar podatkowy / Kraj' : 'Tax Jurisdiction / Region'}
                    </label>
                    <select 
                      className="form-input" 
                      value={formData.partnerType || 'domestic'}
                      onChange={(e) => setFormData({ ...formData, partnerType: e.target.value })}
                      style={{ background: 'hsl(var(--bg-surface))' }}
                    >
                      <option value="domestic">{lang === 'pl' ? 'Krajowy (Polska)' : 'Domestic (Poland)'}</option>
                      <option value="EU">{lang === 'pl' ? 'Kraje UE (VAT-UE)' : 'EU Member State (VAT-UE)'}</option>
                      <option value="non_eu">{lang === 'pl' ? 'Poza UE / Kraje trzecie (UK, USA, itp.)' : 'Non-EU / Third Countries (UK, USA, etc.)'}</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      Partner Role
                    </label>
                    <select 
                      className="form-input" 
                      value={formData.type || 'Client'}
                      onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                      style={{ background: 'hsl(var(--bg-surface))' }}
                    >
                      <option value="Client">Client</option>
                      <option value="Vendor">Vendor</option>
                      <option value="Client/Vendor">Client & Vendor</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                    Description / Notes
                  </label>
                  <textarea 
                    placeholder="Add notes about this business partner..." 
                    className="form-input" 
                    value={formData.description || ''}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    style={{ minHeight: '60px', resize: 'vertical' }}
                  />
                </div>
              </div>

              {/* Right Column: Contact, Payments, and Additional Emails */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                
                {/* Contact Sub-section */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <h3 style={{ fontSize: '1.2rem', color: 'hsl(var(--accent-primary))', borderBottom: '1px solid hsl(var(--border-color) / 0.3)', paddingBottom: '0.5rem' }}>
                    Contact Details
                  </h3>
                  
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      Contact Person
                    </label>
                    <input 
                      type="text" 
                      placeholder="Full name" 
                      className="form-input" 
                      value={formData.contactPerson || ''}
                      onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                        Phone Number
                      </label>
                      <input 
                        type="text" 
                        placeholder="e.g. +48 123 456 789" 
                        className="form-input" 
                        value={formData.phoneNumber || ''}
                        onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                        Email address
                      </label>
                      <input 
                        type="email" 
                        placeholder="e.g. billing@company.pl" 
                        className="form-input" 
                        value={formData.email || ''}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                {/* Payments Sub-section */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <h3 style={{ fontSize: '1.2rem', color: 'hsl(var(--accent-primary))', borderBottom: '1px solid hsl(var(--border-color) / 0.3)', paddingBottom: '0.5rem' }}>
                    Payments & Bank Accounts
                  </h3>
                  
                  <div>
                    <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      Payment period (days)
                    </label>
                    <input 
                      type="number" 
                      placeholder="14" 
                      className="form-input" 
                      value={formData.paymentPeriodDays !== undefined ? formData.paymentPeriodDays : 14}
                      onChange={(e) => setFormData({ ...formData, paymentPeriodDays: e.target.value })}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      <span>Bank Accounts</span>
                      <button 
                        type="button" 
                        onClick={() => setBankAccounts([...bankAccounts, ''])}
                        className="btn btn-secondary" 
                        style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                      >
                        + Add bank account
                      </button>
                    </label>
                    
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {bankAccounts.map((acc, i) => (
                        <div key={i} style={{ display: 'flex', gap: '0.5rem' }}>
                          <input 
                            type="text" 
                            placeholder="Bank account number (IBAN)" 
                            className="form-input"
                            value={acc}
                            onChange={(e) => {
                              const updated = [...bankAccounts];
                              updated[i] = e.target.value;
                              setBankAccounts(updated);
                            }}
                          />
                          {bankAccounts.length > 1 && (
                            <button 
                              type="button" 
                              onClick={() => setBankAccounts(bankAccounts.filter((_, idx) => idx !== i))}
                              className="btn btn-danger" 
                              style={{ padding: '0 0.75rem' }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Additional Emails Sub-section */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <h3 style={{ fontSize: '1.2rem', color: 'hsl(var(--accent-primary))', borderBottom: '1px solid hsl(var(--border-color) / 0.3)', paddingBottom: '0.5rem' }}>
                    Additional Email Accounts
                  </h3>
                  
                  <div>
                    <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', marginBottom: '0.35rem', color: 'hsl(var(--text-secondary))' }}>
                      <span>Additional Recipient Emails</span>
                      <button 
                        type="button" 
                        onClick={() => setAdditionalEmails([...additionalEmails, ''])}
                        className="btn btn-secondary" 
                        style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                      >
                        + Add email address
                      </button>
                    </label>
                    
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {additionalEmails.map((email, i) => (
                        <div key={i} style={{ display: 'flex', gap: '0.5rem' }}>
                          <input 
                            type="email" 
                            placeholder="Additional email address" 
                            className="form-input"
                            value={email}
                            onChange={(e) => {
                              const updated = [...additionalEmails];
                              updated[i] = e.target.value;
                              setAdditionalEmails(updated);
                            }}
                          />
                          {additionalEmails.length > 1 && (
                            <button 
                              type="button" 
                              onClick={() => setAdditionalEmails(additionalEmails.filter((_, idx) => idx !== i))}
                              className="btn btn-danger" 
                              style={{ padding: '0 0.75rem' }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

              </div>

            </div>

            {/* Checkboxes in full width footer */}
            <div style={{ 
              display: 'flex', 
              flexWrap: 'wrap', 
              gap: '2rem', 
              padding: '1.25rem', 
              backgroundColor: 'hsl(var(--bg-surface))', 
              borderRadius: 'var(--radius-sm)', 
              border: '1px solid hsl(var(--border-color) / 0.5)',
              marginTop: '1rem'
            }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input 
                  type="checkbox" 
                  checked={!!formData.affiliatedEntity}
                  onChange={(e) => setFormData({ ...formData, affiliatedEntity: e.target.checked })}
                  style={{ width: '18px', height: '18px', accentColor: 'hsl(var(--accent-primary))' }}
                />
                Affiliated entity
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input 
                  type="checkbox" 
                  checked={!!formData.consentToKsef}
                  onChange={(e) => setFormData({ ...formData, consentToKsef: e.target.checked })}
                  style={{ width: '18px', height: '18px', accentColor: 'hsl(var(--accent-primary))' }}
                />
                Consent to KSeF
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input 
                  type="checkbox" 
                  checked={!!formData.confidentialContractor}
                  onChange={(e) => setFormData({ ...formData, confidentialContractor: e.target.checked })}
                  style={{ width: '18px', height: '18px', accentColor: 'hsl(var(--accent-primary))' }}
                />
                Confidential contractor
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '1.5rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '1.5rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setView('list')}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" style={{ padding: '0.6rem 2rem' }}>
                Save Partner
              </button>
            </div>

          </form>
        </div>
      )}

      {/* ────────────────── 3. DETAIL VIEW WITH INLINE EDITING ────────────────── */}
      {view === 'detail' && selectedPartner && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '1rem' }}>
            <h2 style={{ fontSize: '1.8rem', fontFamily: 'var(--font-heading)', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              Business partner details <span style={{ color: 'hsl(var(--accent-primary))' }}>{selectedPartner.name}</span>
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              {(() => {
                const userNipClean = String(settings?.nip || '').replace(/\D/g, '');
                const partnerNipClean = String(selectedPartner?.nip || '').replace(/\D/g, '');
                const isSelf = Boolean(userNipClean && partnerNipClean && userNipClean === partnerNipClean);

                return (
                  <button 
                    className="btn btn-primary" 
                    disabled={isSelf}
                    onClick={() => {
                      if (isSelf) {
                        toast.error(lang === 'pl' ? 'KSeF zabrania wystawiania faktur na własną firmę!' : 'KSeF prohibits self-invoicing with identical Tax ID!');
                        return;
                      }
                      if (onSelectPartnerForInvoice) onSelectPartnerForInvoice(selectedPartner);
                    }}
                    style={{ 
                      display: 'inline-flex', 
                      alignItems: 'center', 
                      gap: '0.4rem', 
                      fontSize: '0.85rem',
                      opacity: isSelf ? 0.5 : 1,
                      cursor: isSelf ? 'not-allowed' : 'pointer'
                    }}
                    title={isSelf 
                      ? (lang === 'pl' ? 'Zablokowano: NIP kontrahenta jest identyczny z NIP Twojej firmy (zakaz KSeF)' : 'Blocked: Partner Tax ID matches your company Tax ID (KSeF rule)')
                      : (lang === 'pl' ? `Wystaw nową fakturę dla ${selectedPartner.name}` : `Create new invoice for ${selectedPartner.name}`)}
                  >
                    <Plus size={15} /> {lang === 'pl' ? 'Wystaw fakturę' : 'Issue Invoice'}
                  </button>
                );
              })()}

              <button 
                className="btn btn-secondary" 
                onClick={() => {
                  startEditingSection('basic');
                  document.getElementById('sec-basic')?.scrollIntoView({ behavior: 'smooth' });
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
                title={lang === 'pl' ? 'Edytuj dane kontrahenta' : 'Edit partner details'}
              >
                <Edit2 size={14} /> {lang === 'pl' ? 'Edytuj' : 'Edit'}
              </button>

              {(() => {
                const entityInfo = getPartnerEntityInfo(selectedPartner);
                const isEligiblePolishNip = entityInfo.isDomestic && selectedPartner.nip && String(selectedPartner.nip).replace(/[^0-9]/g, '').length === 10;
                if (!isEligiblePolishNip) return null;
                return (
                  <>
                    <button 
                      className="btn btn-secondary" 
                      onClick={() => handleSyncPartnerWithGus(selectedPartner)}
                      disabled={syncingNipMap[String(selectedPartner.nip).replace(/[^0-9]/g, '')]}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
                      title="Fetch latest legal name, street address, postal code, and city from official live GUS registry"
                    >
                      <RefreshCw size={14} className={syncingNipMap[String(selectedPartner.nip).replace(/[^0-9]/g, '')] ? 'spin-animation' : ''} />
                      <span>{syncingNipMap[String(selectedPartner.nip).replace(/[^0-9]/g, '')] ? (lang === 'pl' ? 'Pobieranie...' : 'Syncing...') : (lang === 'pl' ? 'Aktualizuj z GUS' : 'Sync with GUS')}</span>
                    </button>
                    <button 
                      className="btn btn-secondary" 
                      onClick={() => {
                        const firstAcc = (selectedPartner.bankAccounts && selectedPartner.bankAccounts[0]) || selectedPartner.bankAccount || '';
                        handleVerifyWhiteList(selectedPartner.nip, firstAcc);
                      }}
                      disabled={wlLoading}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
                      title="Verify VAT status and bank account on Ministry of Finance White List"
                    >
                      <ShieldCheck size={14} className="text-accent-primary" />
                      <span>{wlLoading ? (lang === 'pl' ? 'Sprawdzam...' : 'Checking...') : (lang === 'pl' ? 'Biała Lista MF' : 'Ministry White List')}</span>
                    </button>
                  </>
                );
              })()}
              <button 
                className="btn btn-secondary" 
                onClick={() => {
                  setView('list');
                  setSelectedPartner(null);
                  setEditingSection(null);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
              >
                <ArrowLeft size={16} /> Return to the list
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '2rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
            
            {/* Left Nav menu */}
            <div className="glass-panel" style={{ width: '260px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.25rem', position: 'sticky', top: '20px' }}>
              <button 
                onClick={() => document.getElementById('sec-basic')?.scrollIntoView({ behavior: 'smooth' })}
                className="sidebar-btn" 
                style={{ 
                  width: '100%', border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer', padding: '0.75rem', 
                  borderRadius: 'var(--radius-sm)', display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'inherit'
                }}
              >
                <Building2 size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
                <span>Basic data</span>
              </button>
              <button 
                onClick={() => document.getElementById('sec-contact')?.scrollIntoView({ behavior: 'smooth' })}
                className="sidebar-btn" 
                style={{ 
                  width: '100%', border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer', padding: '0.75rem', 
                  borderRadius: 'var(--radius-sm)', display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'inherit'
                }}
              >
                <Phone size={16} style={{ color: 'hsl(var(--accent-info))' }} />
                <span>Contact</span>
              </button>
              <button 
                onClick={() => document.getElementById('sec-payments')?.scrollIntoView({ behavior: 'smooth' })}
                className="sidebar-btn" 
                style={{ 
                  width: '100%', border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer', padding: '0.75rem', 
                  borderRadius: 'var(--radius-sm)', display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'inherit'
                }}
              >
                <CreditCard size={16} style={{ color: 'hsl(var(--accent-success))' }} />
                <span>Payments and bank accounts</span>
              </button>
              <button 
                onClick={() => document.getElementById('sec-emails')?.scrollIntoView({ behavior: 'smooth' })}
                className="sidebar-btn" 
                style={{ 
                  width: '100%', border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer', padding: '0.75rem', 
                  borderRadius: 'var(--radius-sm)', display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'inherit'
                }}
              >
                <Mail size={16} style={{ color: 'hsl(var(--accent-warning))' }} />
                <span>Additional email accounts</span>
              </button>
            </div>

            {/* Right sections */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2rem', minWidth: '320px' }}>
              
              {/* 3a. Section: Basic data */}
              <div id="sec-basic" className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem' }}>
                  <h3 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Building2 size={18} /> Basic data
                  </h3>
                  {editingSection !== 'basic' && (
                    <button 
                      onClick={() => startEditingSection('basic')}
                      className="btn btn-secondary" 
                      style={{ padding: '0.35rem 0.6rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                    >
                      <Pencil size={14} /> Edit
                    </button>
                  )}
                </div>

                {editingSection === 'basic' ? (
                  /* Basic edit form */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end' }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>
                          {(formData.partnerType || 'domestic') === 'domestic' 
                            ? (lang === 'pl' ? 'NIP (Polska)' : 'NIP (Polish Tax ID No.)') 
                            : (lang === 'pl' ? 'Nr identyfikacji podatkowej (Tax ID / VAT ID)' : 'Foreign Tax ID / VAT Registry No.')
                          }
                        </label>
                        <input 
                          type="text" 
                          className="form-input" 
                          placeholder={(formData.partnerType || 'domestic') === 'domestic' ? '0000000000' : 'e.g. EU000000000'}
                          value={formData.nip || ''} 
                          onChange={(e) => setFormData({ ...formData, nip: e.target.value })} 
                        />
                      </div>
                      {(formData.partnerType || 'domestic') === 'domestic' && (
                        <button type="button" onClick={() => handleNipLookup(formData.nip)} disabled={lookupLoading} className="btn btn-secondary" style={{ height: '38px' }}>
                          {lookupLoading ? 'Loading...' : 'Lookup NIP'}
                        </button>
                      )}
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Company No. (REGON)</label>
                      <input type="text" className="form-input" value={formData.companyNo} onChange={(e) => setFormData({ ...formData, companyNo: e.target.value })} />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Name of the business partner</label>
                      <input type="text" className="form-input" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Abbreviated name</label>
                      <input type="text" className="form-input" value={formData.abbreviatedName} onChange={(e) => setFormData({ ...formData, abbreviatedName: e.target.value })} />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '1rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Street & Number</label>
                        <input type="text" className="form-input" value={formData.street} onChange={(e) => setFormData({ ...formData, street: e.target.value })} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Postal Code</label>
                        <input type="text" className="form-input" value={formData.postalCode} onChange={(e) => setFormData({ ...formData, postalCode: e.target.value })} />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Place (City)</label>
                        <input type="text" className="form-input" value={formData.city} onChange={(e) => setFormData({ ...formData, city: e.target.value })} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Country</label>
                        <input type="text" className="form-input" value={formData.country} onChange={(e) => setFormData({ ...formData, country: e.target.value })} />
                      </div>
                    </div>

                    {/* Entity Type Selection (Business vs Individual) in Edit Mode */}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.35rem', fontWeight: 600 }}>
                        {lang === 'pl' ? 'Typ klienta / podmiotu' : 'Entity Type'}
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, entityType: 'business' })}
                          style={{
                            padding: '0.45rem 0.6rem',
                            fontSize: '0.82rem',
                            fontWeight: (formData.entityType || 'business') === 'business' ? 700 : 500,
                            borderRadius: '5px',
                            border: (formData.entityType || 'business') === 'business' ? '2px solid hsl(var(--accent-primary))' : '1px solid hsl(var(--border-color))',
                            backgroundColor: (formData.entityType || 'business') === 'business' ? 'hsla(var(--accent-primary) / 0.12)' : 'transparent',
                            color: (formData.entityType || 'business') === 'business' ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-secondary))',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.35rem'
                          }}
                        >
                          {lang === 'pl' ? 'Firma (B2B)' : 'Business (B2B)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, entityType: 'individual' })}
                          style={{
                            padding: '0.45rem 0.6rem',
                            fontSize: '0.82rem',
                            fontWeight: formData.entityType === 'individual' ? 700 : 500,
                            borderRadius: '5px',
                            border: formData.entityType === 'individual' ? '2px solid #9333ea' : '1px solid hsl(var(--border-color))',
                            backgroundColor: formData.entityType === 'individual' ? 'hsla(270, 80%, 65%, 0.15)' : 'transparent',
                            color: formData.entityType === 'individual' ? '#c084fc' : 'hsl(var(--text-secondary))',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.35rem'
                          }}
                        >
                          {lang === 'pl' ? 'Osoba fizyczna (B2C)' : 'Physical Person (B2C)'}
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>
                          {lang === 'pl' ? 'Obszar podatkowy / Kraj' : 'Tax Jurisdiction / Region'}
                        </label>
                        <select className="form-input" value={formData.partnerType || 'domestic'} onChange={(e) => setFormData({ ...formData, partnerType: e.target.value })} style={{ background: 'hsl(var(--bg-surface))' }}>
                          <option value="domestic">{lang === 'pl' ? 'Krajowy (Polska)' : 'Domestic (Poland)'}</option>
                          <option value="EU">{lang === 'pl' ? 'Kraje UE (VAT-UE)' : 'EU Member State (VAT-UE)'}</option>
                          <option value="non_eu">{lang === 'pl' ? 'Poza UE / Kraje trzecie (UK, USA, itp.)' : 'Non-EU / Third Countries (UK, USA, etc.)'}</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Partner Role</label>
                        <select className="form-input" value={formData.type} onChange={(e) => setFormData({ ...formData, type: e.target.value })} style={{ background: 'hsl(var(--bg-surface))' }}>
                          <option value="Client">Client</option>
                          <option value="Vendor">Vendor</option>
                          <option value="Client/Vendor">Client & Vendor</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Description</label>
                      <textarea className="form-input" value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} />
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.5rem', marginTop: '0.5rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                        <input type="checkbox" checked={formData.affiliatedEntity} onChange={(e) => setFormData({ ...formData, affiliatedEntity: e.target.checked })} />
                        Affiliated entity
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                        <input type="checkbox" checked={formData.consentToKsef} onChange={(e) => setFormData({ ...formData, consentToKsef: e.target.checked })} />
                        Consent to KSeF
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                        <input type="checkbox" checked={formData.confidentialContractor} onChange={(e) => setFormData({ ...formData, confidentialContractor: e.target.checked })} />
                        Confidential contractor
                      </label>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
                      <button className="btn btn-secondary" onClick={() => setEditingSection(null)}>Cancel</button>
                      <button className="btn btn-primary" onClick={() => handleSaveSection('basic')}>Save</button>
                    </div>
                  </div>
                ) : (
                  /* Basic display grid */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {/* Entity Type Display Row */}
                    {(() => {
                      const entityInfo = getPartnerEntityInfo(selectedPartner);
                      return (
                        <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem', alignItems: 'center', paddingBottom: '0.4rem', borderBottom: '1px solid hsl(var(--border-color) / 0.3)' }}>
                          <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem', fontWeight: 600 }}>{lang === 'pl' ? 'Typ podmiotu / Klienta:' : 'Entity Type:'}</div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{ 
                              fontSize: '0.78rem', 
                              padding: '0.25rem 0.6rem', 
                              borderRadius: '4px', 
                              backgroundColor: entityInfo.badgeBg, 
                              color: entityInfo.badgeColor, 
                              border: `1px solid ${entityInfo.badgeBorder}`,
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem'
                            }}>
                              {entityInfo.label}
                            </span>
                            <span style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>
                              ({entityInfo.regionLabel})
                            </span>
                          </div>
                        </div>
                      );
                    })()}

                    {(() => {
                      const entityInfo = getPartnerEntityInfo(selectedPartner);
                      const isDomesticPolish = entityInfo.isDomestic;
                      const hasPolishNip = isDomesticPolish && selectedPartner.nip && String(selectedPartner.nip).replace(/[^0-9]/g, '').length === 10;
                      
                      return (
                        <>
                          <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem', alignItems: 'center' }}>
                            <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>
                              {isDomesticPolish 
                                ? (lang === 'pl' ? 'NIP (Polska):' : 'NIP (Polish Tax ID):') 
                                : (lang === 'pl' ? 'Nr ident. podatkowej (Tax ID):' : 'Tax ID / VAT Registry No.:')
                              }
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                              <strong>{selectedPartner.nip || '-'}</strong>
                              {hasPolishNip && (
                                <button 
                                  onClick={() => handleCheckVatStatus(selectedPartner.nip)} 
                                  className="btn btn-secondary" 
                                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', height: 'auto' }}
                                >
                                  {lang === 'pl' ? 'Sprawdź status VAT (Biała Lista)' : 'Check the status related to vat'}
                                </button>
                              )}
                              {!isDomesticPolish && selectedPartner.nip && (
                                <span style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>
                                  ({lang === 'pl' ? 'Podmiot zagraniczny' : 'Foreign entity'})
                                </span>
                              )}
                            </div>
                          </div>

                          {vatStatus && hasPolishNip && (
                            <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                              <div></div>
                              <div style={{
                                padding: '0.5rem 0.75rem',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: '0.8rem',
                                backgroundColor: vatStatus === 'loading' ? 'hsl(var(--bg-surface))' : vatStatus === 'active' ? 'hsla(var(--accent-success) / 0.1)' : 'hsla(var(--accent-danger) / 0.1)',
                                color: vatStatus === 'loading' ? 'inherit' : vatStatus === 'active' ? 'hsl(var(--accent-success))' : 'hsl(var(--accent-danger))',
                                border: `1px solid ${vatStatus === 'loading' ? 'hsl(var(--border-color))' : vatStatus === 'active' ? 'hsla(var(--accent-success) / 0.2)' : 'hsla(var(--accent-danger) / 0.2)'}`,
                              }}>
                                {vatStatus === 'loading' ? 'Checking VAT status...' : vatMessage}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}

                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>
                        {(selectedPartner.partnerType || 'domestic') === 'domestic' ? 'Company No. (REGON):' : 'Company Registry No.:'}
                      </div>
                      <div>{selectedPartner.companyNo || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Name of the business partner:</div>
                      <div>{selectedPartner.name || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Abbreviated name:</div>
                      <div>{selectedPartner.abbreviatedName || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Address:</div>
                      <div>{selectedPartner.street || selectedPartner.address || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Postal code:</div>
                      <div>{selectedPartner.postalCode || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Place:</div>
                      <div>{selectedPartner.city || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Country:</div>
                      <div>{selectedPartner.country || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>{lang === 'pl' ? 'Obszar podatkowy / Kraj:' : 'Tax Jurisdiction / Region:'}</div>
                      <div>
                        {(() => {
                          const entityInfo = getPartnerEntityInfo(selectedPartner);
                          return (
                            <span style={{ fontWeight: 600, color: entityInfo.badgeColor }}>
                              {entityInfo.regionLabel}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Description:</div>
                      <div>{selectedPartner.description || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Type:</div>
                      <div>{selectedPartner.type || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem', alignItems: 'center' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Affiliated entity:</div>
                      <div>{selectedPartner.affiliatedEntity ? <Check size={16} style={{ color: 'hsl(var(--accent-success))' }} /> : <X size={16} style={{ color: 'hsl(var(--accent-danger))' }} />}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem', alignItems: 'center' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Consent to ksef:</div>
                      <div>{selectedPartner.consentToKsef ? <Check size={16} style={{ color: 'hsl(var(--accent-success))' }} /> : <X size={16} style={{ color: 'hsl(var(--accent-danger))' }} />}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem', alignItems: 'center' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Confidential contractor:</div>
                      <div>{selectedPartner.confidentialContractor ? <Check size={16} style={{ color: 'hsl(var(--accent-success))' }} /> : <X size={16} style={{ color: 'hsl(var(--accent-danger))' }} />}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* 3b. Section: Contact */}
              <div id="sec-contact" className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem' }}>
                  <h3 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Phone size={18} /> Contact
                  </h3>
                  {editingSection !== 'contact' && (
                    <button 
                      onClick={() => startEditingSection('contact')}
                      className="btn btn-secondary" 
                      style={{ padding: '0.35rem 0.6rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                    >
                      <Pencil size={14} /> Edit
                    </button>
                  )}
                </div>

                {editingSection === 'contact' ? (
                  /* Contact Edit */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Contact person</label>
                      <input type="text" className="form-input" value={formData.contactPerson} onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Phone number</label>
                      <input type="text" className="form-input" value={formData.phoneNumber} onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Email address</label>
                      <input type="email" className="form-input" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
                    </div>
                    
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
                      <button className="btn btn-secondary" onClick={() => setEditingSection(null)}>Cancel</button>
                      <button className="btn btn-primary" onClick={() => handleSaveSection('contact')}>Save</button>
                    </div>
                  </div>
                ) : (
                  /* Contact Display */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Contact person:</div>
                      <div>{selectedPartner.contactPerson || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Phone number:</div>
                      <div>{selectedPartner.phoneNumber || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Email address:</div>
                      <div>{selectedPartner.email || '-'}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* 3c. Section: Payments and bank accounts */}
              <div id="sec-payments" className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem' }}>
                  <h3 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <CreditCard size={18} /> Payments and bank accounts
                  </h3>
                  {editingSection !== 'payments' && (
                    <button 
                      onClick={() => startEditingSection('payments')}
                      className="btn btn-secondary" 
                      style={{ padding: '0.35rem 0.6rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                    >
                      <Pencil size={14} /> Edit
                    </button>
                  )}
                </div>

                {editingSection === 'payments' ? (
                  /* Payments Edit */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.25rem' }}>Payment period (days)</label>
                      <input type="number" className="form-input" value={formData.paymentPeriodDays} onChange={(e) => setFormData({ ...formData, paymentPeriodDays: e.target.value })} />
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                        <span style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>Bank Accounts</span>
                        <button type="button" onClick={() => setBankAccounts([...bankAccounts, ''])} className="btn btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}>
                          + Add account
                        </button>
                      </div>
                      
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {bankAccounts.map((acc, i) => (
                          <div key={i} style={{ display: 'flex', gap: '0.5rem' }}>
                            <input 
                              type="text" 
                              className="form-input" 
                              value={acc}
                              placeholder="Account number (IBAN)"
                              onChange={(e) => {
                                const updated = [...bankAccounts];
                                updated[i] = e.target.value;
                                setBankAccounts(updated);
                              }}
                            />
                            <button type="button" onClick={() => setBankAccounts(bankAccounts.filter((_, idx) => idx !== i))} className="btn btn-danger" style={{ padding: '0 0.75rem' }}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
                      <button className="btn btn-secondary" onClick={() => setEditingSection(null)}>Cancel</button>
                      <button className="btn btn-primary" onClick={() => handleSaveSection('payments')}>Save</button>
                    </div>
                  </div>
                ) : (
                  /* Payments Display */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Payment period (days):</div>
                      <div>{selectedPartner.paymentPeriodDays || 14}</div>
                    </div>
                    
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem', alignSelf: 'flex-start' }}>Bank accounts:</div>
                      <div>
                        {selectedPartner.bankAccounts && selectedPartner.bankAccounts.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                            {selectedPartner.bankAccounts.map((acc, i) => (
                              <div key={i} style={{ fontFamily: 'monospace', fontSize: '0.9rem' }}>{formatIBAN(acc)}</div>
                            ))}
                          </div>
                        ) : (
                          '-'
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 3d. Section: Additional email accounts */}
              <div id="sec-emails" className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem' }}>
                  <h3 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Mail size={18} /> Additional email accounts
                  </h3>
                  {editingSection !== 'emails' && (
                    <button 
                      onClick={() => startEditingSection('emails')}
                      className="btn btn-secondary" 
                      style={{ padding: '0.35rem 0.6rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                    >
                      <Pencil size={14} /> Edit
                    </button>
                  )}
                </div>

                {editingSection === 'emails' ? (
                  /* Emails Edit */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                        <span style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>Additional Recipient Emails</span>
                        <button type="button" onClick={() => setAdditionalEmails([...additionalEmails, ''])} className="btn btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}>
                          + Add email address
                        </button>
                      </div>
                      
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {additionalEmails.map((email, i) => (
                          <div key={i} style={{ display: 'flex', gap: '0.5rem' }}>
                            <input 
                              type="email" 
                              className="form-input" 
                              value={email}
                              placeholder="Email address"
                              onChange={(e) => {
                                const updated = [...additionalEmails];
                                updated[i] = e.target.value;
                                setAdditionalEmails(updated);
                              }}
                            />
                            <button type="button" onClick={() => setAdditionalEmails(additionalEmails.filter((_, idx) => idx !== i))} className="btn btn-danger" style={{ padding: '0 0.75rem' }}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
                      <button className="btn btn-secondary" onClick={() => setEditingSection(null)}>Cancel</button>
                      <button className="btn btn-primary" onClick={() => handleSaveSection('emails')}>Save</button>
                    </div>
                  </div>
                ) : (
                  /* Emails Display */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', fontStyle: 'italic', marginBottom: '0.5rem' }}>
                      Below are the email addresses of the business partner to which messages on payments, invoices, and documents will be sent.
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem' }}>Main address:</div>
                      <div>{selectedPartner.email || '-'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: '0.5rem' }}>
                      <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem', alignSelf: 'flex-start' }}>Additional addresses:</div>
                      <div>
                        {selectedPartner.additionalEmails && selectedPartner.additionalEmails.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                            {selectedPartner.additionalEmails.map((email, i) => (
                              <div key={i}>{email}</div>
                            ))}
                          </div>
                        ) : (
                          '-'
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 3e. Section: Danger Zone / Delete Partner */}
              <div id="sec-delete" className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem', border: '1px solid hsla(var(--accent-danger) / 0.3)', backgroundColor: 'hsla(var(--accent-danger) / 0.03)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsla(var(--accent-danger) / 0.2)', paddingBottom: '0.5rem' }}>
                  <h3 style={{ fontSize: '1.15rem', color: 'hsl(var(--accent-danger))', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
                    <Trash2 size={18} /> {lang === 'pl' ? 'Strefa niebezpieczna: Usunięcie kontrahenta' : 'Danger Zone: Delete Business Partner'}
                  </h3>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                  <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', margin: 0, maxWidth: '600px', lineHeight: 1.45 }}>
                    {lang === 'pl' 
                      ? 'Usunięcie kontrahenta ukrywa go z bazy danych partnerów i list wyboru. Wszystkie dotychczas wystawione faktury i dokumenty podatkowe pozostaną w pełni nienaruszone.'
                      : 'Deleting this business partner hides them from the active list and invoice creation pickers. All historical invoices and tax records remain fully preserved.'
                    }
                  </p>
                  <button 
                    type="button"
                    className="btn btn-secondary" 
                    onClick={() => handleDeletePartner(selectedPartner)}
                    style={{ 
                      display: 'inline-flex', 
                      alignItems: 'center', 
                      gap: '0.5rem', 
                      color: 'hsl(var(--accent-danger))', 
                      borderColor: 'hsla(var(--accent-danger) / 0.5)',
                      backgroundColor: 'hsla(var(--accent-danger) / 0.08)',
                      padding: '0.55rem 1.25rem',
                      fontWeight: 600
                    }}
                    title={lang === 'pl' ? 'Usuń tego kontrahenta' : 'Delete this partner'}
                  >
                    <Trash2 size={16} /> {lang === 'pl' ? 'Usuń kontrahenta' : 'Delete Partner'}
                  </button>
                </div>
              </div>

            </div>

          </div>
        </div>
      )}

      {/* ────────────────── 4. LIVE GUS SYNC SELECTION MODAL ────────────────── */}
      {showGusModal && typeof document !== 'undefined' && createPortal(
        <div style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          backgroundColor: 'rgba(10, 15, 29, 0.72)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 999999,
          padding: '1rem',
          boxSizing: 'border-box'
        }}>
          <div className="glass-panel" style={{
            width: '100%',
            maxWidth: '680px',
            maxHeight: '85vh',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
            padding: '1.75rem',
            backgroundColor: 'hsl(var(--bg-surface))',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 10px 10px -5px rgba(0, 0, 0, 0.4)'
          }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.75rem' }}>
              <div>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem', fontFamily: 'var(--font-heading)' }}>
                  <RefreshCw size={18} className="text-accent-primary" />
                  {lang === 'pl' ? 'Synchronizacja kontrahentów z oficjalnym rejestrem GUS' : 'Live GUS Registry Sync (CEIDG / KRS)'}
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.25rem' }}>
                  {lang === 'pl' 
                    ? 'Wybierz firmy do weryfikacji. System zaktualizuje oficjalną nazwę i adres rejestrowy. Istniejące numery telefonów i adresy e-mail NIE zostaną usunięte.'
                    : 'Select companies to synchronize. Official legal name and address will be updated. Existing phone numbers and emails are strictly preserved.'
                  }
                </p>
              </div>
              <button 
                type="button" 
                onClick={() => { if (!isSyncingModal) setShowGusModal(false); }} 
                className="btn btn-secondary"
                disabled={isSyncingModal}
                style={{ padding: '0.35rem 0.5rem', border: 'none', background: 'transparent' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Controls: Search & Select All */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: '200px' }}>
                <Search size={16} style={{ color: 'hsl(var(--text-muted))' }} />
                <input 
                  type="text" 
                  className="form-input" 
                  placeholder={lang === 'pl' ? 'Filtruj listę...' : 'Filter list...'}
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  style={{ padding: '0.3rem 0.6rem', fontSize: '0.85rem' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <button
                  type="button"
                  onClick={handleToggleSelectAllGus}
                  disabled={isSyncingModal || eligibleGusPartners.length === 0}
                  className="btn btn-secondary"
                  style={{ padding: '0.3rem 0.75rem', fontSize: '0.8rem' }}
                >
                  {selectedNipsForSync.length === eligibleGusPartners.length 
                    ? (lang === 'pl' ? 'Odznacz wszystkich' : 'Deselect All') 
                    : (lang === 'pl' ? 'Zaznacz wszystkich' : 'Select All')}
                </button>
                <span style={{ fontSize: '0.8rem', color: 'hsl(var(--text-muted))' }}>
                  {lang === 'pl' 
                    ? `Zaznaczono: ${selectedNipsForSync.length} z ${eligibleGusPartners.length}`
                    : `Selected: ${selectedNipsForSync.length} of ${eligibleGusPartners.length}`
                  }
                </span>
              </div>
            </div>

            {/* Checklist of Eligible Partners */}
            <div className="custom-scrollbar" style={{ 
              flex: 1, 
              overflowY: 'auto', 
              maxHeight: '360px', 
              border: '1px solid hsl(var(--border-color) / 0.5)', 
              borderRadius: 'var(--radius-sm)', 
              padding: '0.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.35rem'
            }}>
              {eligibleGusPartners
                .filter(p => {
                  if (!modalSearch) return true;
                  const query = modalSearch.toLowerCase();
                  return p.name?.toLowerCase().includes(query) || String(p.nip).includes(query) || p.address?.toLowerCase().includes(query);
                })
                .map((partner, idx) => {
                  const cleanNip = String(partner.nip).replace(/[^0-9]/g, '');
                  const isChecked = selectedNipsForSync.includes(cleanNip);
                  const status = syncStatusMap[cleanNip]; // 'pending' | 'syncing' | 'success' | 'error'
                  const errMsg = syncErrorMessageMap[cleanNip];

                  return (
                    <div 
                      key={idx}
                      onClick={() => {
                        if (!isSyncingModal) handleToggleSelectNip(cleanNip);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.6rem 0.75rem',
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: isChecked ? 'hsla(var(--accent-primary) / 0.08)' : 'transparent',
                        border: isChecked ? '1px solid hsla(var(--accent-primary) / 0.3)' : '1px solid transparent',
                        cursor: isSyncingModal ? 'default' : 'pointer',
                        transition: 'background 0.15s ease'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: 0 }}>
                        <input 
                          type="checkbox"
                          checked={isChecked}
                          disabled={isSyncingModal}
                          onChange={() => handleToggleSelectNip(cleanNip)}
                          onClick={(e) => e.stopPropagation()}
                          style={{ width: '16px', height: '16px', accentColor: 'hsl(var(--accent-primary))', cursor: 'pointer' }}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.9rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {partner.name}
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-muted))', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span>NIP: <strong>{cleanNip}</strong></span>
                            {partner.address && <span>• {partner.address}</span>}
                            {partner.email && <span style={{ color: 'hsl(var(--accent-warning))' }}>• {partner.email}</span>}
                            {partner.phoneNumber && <span style={{ color: 'hsl(var(--accent-info))' }}>• {partner.phoneNumber}</span>}
                          </div>
                        </div>
                      </div>

                      {/* Status indicator */}
                      <div style={{ marginLeft: '0.75rem', flexShrink: 0, fontSize: '0.8rem' }}>
                        {status === 'syncing' && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'hsl(var(--accent-primary))' }}>
                            <Loader size={13} className="spin-animation" /> {lang === 'pl' ? 'Pobieranie...' : 'Syncing...'}
                          </span>
                        )}
                        {status === 'success' && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'hsl(var(--accent-success))', fontWeight: 600 }}>
                            <Check size={14} /> {lang === 'pl' ? 'Zaktualizowano' : 'Synced'}
                          </span>
                        )}
                        {status === 'error' && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'hsl(var(--accent-danger))' }} title={errMsg || 'Sync error'}>
                            <AlertCircle size={14} /> {lang === 'pl' ? 'Błąd' : 'Error'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              {eligibleGusPartners.length === 0 && (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'hsl(var(--text-muted))', fontSize: '0.9rem' }}>
                  {lang === 'pl' ? 'Brak kontrahentów z poprawnym numerem NIP.' : 'No contractors with valid 10-digit NIP found.'}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.75rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '1rem' }}>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setShowGusModal(false)}
                disabled={isSyncingModal}
              >
                {lang === 'pl' ? 'Zamknij' : 'Close'}
              </button>
              <button 
                type="button" 
                className="btn btn-primary" 
                onClick={handleExecuteSelectedSync}
                disabled={isSyncingModal || selectedNipsForSync.length === 0}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1.25rem' }}
              >
                <RefreshCw size={15} className={isSyncingModal ? 'spin-animation' : ''} />
                <span>
                  {isSyncingModal 
                    ? (lang === 'pl' ? 'Synchronizowanie...' : 'Syncing in Progress...') 
                    : (lang === 'pl' ? `Synchronizuj zaznaczone (${selectedNipsForSync.length})` : `Sync Selected (${selectedNipsForSync.length})`)
                  }
                </span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ────────────────── 5. BIAŁA LISTA (WHITE LIST) RESULT MODAL ────────────────── */}
      {showWlModal && typeof document !== 'undefined' && createPortal(
        <div style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          backgroundColor: 'rgba(10, 15, 29, 0.72)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 999999,
          padding: '1rem',
          boxSizing: 'border-box'
        }}>
          <div className="glass-panel" style={{
            width: '100%',
            maxWidth: '640px',
            maxHeight: '90vh',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.25rem',
            padding: '1.75rem',
            backgroundColor: 'hsl(var(--bg-surface))',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 25px 35px -5px rgba(0, 0, 0, 0.6), 0 15px 15px -5px rgba(0, 0, 0, 0.4)'
          }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <ShieldCheck size={24} className="text-accent-primary" />
                <div>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700, fontFamily: 'var(--font-heading)' }}>
                    {lang === 'pl' ? 'Weryfikacja na Białej Liście Podatników VAT' : 'Ministry of Finance White List Verification'}
                  </h3>
                  <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
                    {lang === 'pl' ? 'Oficjalny rejestr Ministerstwa Finansów (wl-api.mf.gov.pl)' : 'Official Republic of Poland Ministry of Finance registry'}
                  </div>
                </div>
              </div>
              <button 
                type="button" 
                onClick={() => setShowWlModal(false)} 
                className="btn btn-secondary"
                style={{ padding: '0.35rem 0.5rem', border: 'none', background: 'transparent' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Content */}
            {wlResult?.error ? (
              <div style={{ padding: '1.25rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'hsla(var(--accent-danger) / 0.1)', border: '1px solid hsla(var(--accent-danger) / 0.3)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--accent-danger))', fontWeight: 600 }}>
                  <AlertCircle size={18} />
                  <span>{lang === 'pl' ? 'Błąd weryfikacji w wykazie MF' : 'Verification Failed in Ministry Registry'}</span>
                </div>
                <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>
                  {wlResult.error}
                </p>
              </div>
            ) : wlResult ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {/* VAT Status Banner */}
                <div style={{
                  padding: '1rem 1.25rem',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: wlResult.statusVat === 'Czynny' 
                    ? 'hsla(var(--accent-success) / 0.12)' 
                    : wlResult.statusVat === 'Zwolniony' 
                      ? 'hsla(var(--accent-warning) / 0.12)' 
                      : 'hsla(var(--accent-danger) / 0.12)',
                  border: wlResult.statusVat === 'Czynny'
                    ? '1px solid hsla(var(--accent-success) / 0.4)'
                    : wlResult.statusVat === 'Zwolniony'
                      ? '1px solid hsla(var(--accent-warning) / 0.4)'
                      : '1px solid hsla(var(--accent-danger) / 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.75rem'
                }}>
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      {lang === 'pl' ? 'Status podatnika VAT w MF' : 'Ministry VAT Taxpayer Status'}
                    </div>
                    <div style={{ fontSize: '1.2rem', fontWeight: 700, color: wlResult.statusVat === 'Czynny' ? 'hsl(var(--accent-success))' : wlResult.statusVat === 'Zwolniony' ? 'hsl(var(--accent-warning))' : 'hsl(var(--accent-danger))' }}>
                      {wlResult.statusVat === 'Czynny' 
                        ? (lang === 'pl' ? 'Podatnik VAT Czynny' : 'Active VAT Taxpayer (Czynny)')
                        : wlResult.statusVat === 'Zwolniony'
                          ? (lang === 'pl' ? ' Podatnik VAT Zwolniony' : ' VAT Exempt (Zwolniony)')
                          : (lang === 'pl' ? 'Niezarejestrowany / Wykreślony' : 'Not Registered for VAT')}
                    </div>
                  </div>
                  {wlResult.registrationLegalDate && (
                    <div style={{ fontSize: '0.82rem', color: 'hsl(var(--text-muted))', textAlign: 'right' }}>
                      {lang === 'pl' ? 'Data rejestracji VAT:' : 'VAT Registration Date:'}<br />
                      <strong>{wlResult.registrationLegalDate}</strong>
                    </div>
                  )}
                </div>

                {/* Company Legal Info */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '0.6rem', fontSize: '0.88rem', padding: '0.75rem', backgroundColor: 'hsla(var(--accent-primary) / 0.04)', borderRadius: 'var(--radius-sm)', border: '1px solid hsl(var(--border-color) / 0.4)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid hsl(var(--border-color) / 0.2)', paddingBottom: '0.4rem' }}>
                    <span style={{ color: 'hsl(var(--text-secondary))' }}>{lang === 'pl' ? 'Pełna nazwa firmy:' : 'Company Name:'}</span>
                    <strong style={{ textAlign: 'right', maxWidth: '65%' }}>{wlResult.name}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid hsl(var(--border-color) / 0.2)', paddingBottom: '0.4rem' }}>
                    <span style={{ color: 'hsl(var(--text-secondary))' }}>NIP:</span>
                    <strong>{wlResult.nip}</strong>
                  </div>
                  {wlResult.regon && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid hsl(var(--border-color) / 0.2)', paddingBottom: '0.4rem' }}>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>REGON:</span>
                      <strong>{wlResult.regon}</strong>
                    </div>
                  )}
                  {wlResult.krs && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid hsl(var(--border-color) / 0.2)', paddingBottom: '0.4rem' }}>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>KRS:</span>
                      <strong>{wlResult.krs}</strong>
                    </div>
                  )}
                  {wlResult.workingAddress && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid hsl(var(--border-color) / 0.2)', paddingBottom: '0.4rem' }}>
                      <span style={{ color: 'hsl(var(--text-secondary))' }}>{lang === 'pl' ? 'Adres rejestrowy:' : 'Registered Address:'}</span>
                      <span style={{ textAlign: 'right', maxWidth: '65%' }}>{wlResult.workingAddress}</span>
                    </div>
                  )}
                </div>

                {/* Bank Account Verification Result */}
                {wlResult.accountStatus && (
                  <div style={{
                    padding: '0.85rem 1rem',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: wlResult.accountStatus === 'verified'
                      ? 'hsla(var(--accent-success) / 0.1)'
                      : wlResult.accountStatus === 'virtual_possible'
                        ? 'hsla(var(--accent-info) / 0.1)'
                        : 'hsla(var(--accent-danger) / 0.1)',
                    border: wlResult.accountStatus === 'verified'
                      ? '1px solid hsla(var(--accent-success) / 0.3)'
                      : wlResult.accountStatus === 'virtual_possible'
                        ? '1px solid hsla(var(--accent-info) / 0.3)'
                        : '1px solid hsla(var(--accent-danger) / 0.3)',
                    fontSize: '0.85rem'
                  }}>
                    {wlResult.accountStatus === 'verified' && (
                      <div style={{ color: 'hsl(var(--accent-success))', fontWeight: 600 }}>
                        ✓ {lang === 'pl' ? 'Wprowadzony rachunek bankowy figuruje na Białej Liście MF (Płatność bezpieczna pod kątem MPP i KUP)' : 'Bank account verified on White List (Compliant for MPP / Split Payment)'}
                      </div>
                    )}
                    {wlResult.accountStatus === 'virtual_possible' && (
                      <div style={{ color: 'hsl(var(--accent-info))', fontWeight: 600 }}>
                        ℹ {lang === 'pl' ? 'Rachunek wirtualny - podmiot posiada zarejestrowane rachunki wirtualne w banku.' : 'Virtual account - subject uses bank-linked virtual accounts.'}
                      </div>
                    )}
                    {wlResult.accountStatus === 'not_found' && (
                      <div style={{ color: 'hsl(var(--accent-danger))', fontWeight: 600 }}>
                         {lang === 'pl' ? 'Uwaga: Sprawdzany rachunek NIE figuruje w wykazie MF! Przelew powyżej 15 000 PLN może rodzić odpowiedzialność solidarną (art. 117ba Ordynacji podatkowej).' : 'Warning: Queried bank account is NOT on White List! Transfers >15,000 PLN require ZAW-NR notification.'}
                      </div>
                    )}
                  </div>
                )}

                {/* List of Registered Accounts in Ministry database */}
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', marginBottom: '0.35rem' }}>
                    {lang === 'pl' ? `Zarejestrowane rachunki rozliczeniowe w wykazie (${(wlResult.accountNumbers || []).length}):` : `Registered Settlement Accounts in Ministry (${(wlResult.accountNumbers || []).length}):`}
                  </div>
                  {wlResult.accountNumbers && wlResult.accountNumbers.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', maxHeight: '120px', overflowY: 'auto', border: '1px solid hsl(var(--border-color) / 0.4)', borderRadius: 'var(--radius-sm)', padding: '0.5rem', backgroundColor: 'hsl(var(--bg-card))' }}>
                      {wlResult.accountNumbers.map((acc, aIdx) => (
                        <div key={aIdx} style={{ fontFamily: 'monospace', fontSize: '0.82rem', padding: '0.2rem 0.4rem', borderRadius: '3px', backgroundColor: 'hsla(var(--accent-primary) / 0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>{acc}</span>
                          <span style={{ fontSize: '0.72rem', color: 'hsl(var(--accent-success))' }}>✓ Zgłoszony do US</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-muted))', fontStyle: 'italic' }}>
                      {lang === 'pl' ? 'Brak zgłoszonych rachunków rozliczeniowych w bazie MF.' : 'No registered settlement accounts found in Ministry database.'}
                    </div>
                  )}
                </div>

                {/* Audit identifier */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'hsl(var(--text-muted))', borderTop: '1px solid hsl(var(--border-color) / 0.3)', paddingTop: '0.5rem' }}>
                  <span>ID zapytania MF: <code>{wlResult.requestId || 'WL-' + Date.now()}</code></span>
                  <span>Data weryfikacji: <strong>{wlResult.queryDate || getWarsawDateParts(new Date()).ymd}</strong></span>
                </div>
              </div>
            ) : null}

            {/* Modal Footer */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '0.75rem' }}>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setShowWlModal(false)}
              >
                {lang === 'pl' ? 'Zamknij' : 'Close'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ────────────────── 6. QUICK ACTIONS MODAL ────────────────── */}
      {quickActionPartner && typeof document !== 'undefined' && createPortal(
        <div 
          style={{
            position: 'fixed',
            inset: 0,
            width: '100vw',
            height: '100vh',
            backgroundColor: 'rgba(10, 15, 29, 0.72)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 999999,
            padding: '1.25rem',
            boxSizing: 'border-box'
          }} 
          onClick={() => setQuickActionPartner(null)}
        >
          <div 
            className="glass-panel" 
            style={{ 
              width: '100%', 
              maxWidth: '560px', 
              borderRadius: '16px', 
              boxShadow: '0 30px 60px -15px rgba(0, 0, 0, 0.6), 0 0 0 1px hsla(var(--border-color) / 0.6)',
              border: '1px solid hsla(var(--border-color) / 0.8)',
              overflow: 'hidden',
              backgroundColor: 'hsl(var(--bg-surface))',
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header with gradient tint */}
            <div style={{ 
              padding: '1.35rem 1.5rem 1.1rem 1.5rem', 
              borderBottom: '1px solid hsla(var(--border-color) / 0.5)',
              background: 'linear-gradient(180deg, hsla(var(--accent-primary) / 0.06) 0%, transparent 100%)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '1rem'
            }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', minWidth: 0 }}>
                {(() => {
                  const entityInfo = getPartnerEntityInfo(quickActionPartner);
                  return (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span style={{ 
                        fontSize: '0.72rem', 
                        padding: '0.2rem 0.6rem', 
                        borderRadius: '999px', 
                        backgroundColor: entityInfo.badgeBg, 
                        color: entityInfo.badgeColor, 
                        border: `1px solid ${entityInfo.badgeBorder}`,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        letterSpacing: '0.02em'
                      }}>
                        {entityInfo.label}
                      </span>
                      {quickActionPartner.nip && (
                        <span style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))', fontFamily: 'monospace', fontWeight: 600 }}>
                          NIP: {String(quickActionPartner.nip)}
                        </span>
                      )}
                    </div>
                  );
                })()}

                <h3 style={{ 
                  fontSize: '1.22rem', 
                  fontWeight: 800, 
                  margin: 0, 
                  fontFamily: 'var(--font-heading)', 
                  color: 'hsl(var(--text-primary))', 
                  lineHeight: 1.35,
                  wordBreak: 'break-word'
                }}>
                  {quickActionPartner.name}
                </h3>
                {quickActionPartner.address && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                    <MapPin size={13} style={{ color: 'hsl(var(--accent-info))', marginTop: '2px', flexShrink: 0 }} />
                    <span style={{ lineHeight: 1.35 }}>{quickActionPartner.address}</span>
                  </div>
                )}
              </div>

              <button 
                onClick={() => setQuickActionPartner(null)} 
                style={{ 
                  background: 'hsla(var(--border-color) / 0.3)', 
                  border: 'none', 
                  color: 'hsl(var(--text-secondary))', 
                  cursor: 'pointer', 
                  padding: '0.4rem', 
                  borderRadius: '999px',
                  display: 'flex', 
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.15s ease',
                  flexShrink: 0
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'hsla(var(--border-color) / 0.6)'; e.currentTarget.style.color = 'hsl(var(--text-primary))'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'hsla(var(--border-color) / 0.3)'; e.currentTarget.style.color = 'hsl(var(--text-secondary))'; }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Action Options List */}
            <div style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              
              {/* Action 1: Issue Invoice */}
              {(() => {
                const userNipClean = String(settings?.nip || '').replace(/\D/g, '');
                const partnerNipClean = String(quickActionPartner?.nip || '').replace(/\D/g, '');
                const isSelf = Boolean(userNipClean && partnerNipClean && userNipClean === partnerNipClean);

                return (
                  <div 
                    onClick={() => {
                      if (isSelf) {
                        toast.error(lang === 'pl' ? 'KSeF zabrania wystawiania faktur na własną firmę!' : 'KSeF prohibits self-invoicing with identical Tax ID!');
                        return;
                      }
                      const p = quickActionPartner;
                      setQuickActionPartner(null);
                      if (onSelectPartnerForInvoice) onSelectPartnerForInvoice(p);
                    }}
                    style={{
                      padding: '0.85rem 1rem',
                      borderRadius: '12px',
                      border: isSelf ? '1px solid hsl(var(--border-color))' : '1px solid hsla(var(--accent-primary) / 0.35)',
                      background: isSelf ? 'hsl(var(--bg-panel))' : 'linear-gradient(135deg, hsla(var(--accent-primary) / 0.1) 0%, hsla(var(--accent-primary) / 0.02) 100%)',
                      cursor: isSelf ? 'not-allowed' : 'pointer',
                      opacity: isSelf ? 0.55 : 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '1rem',
                      transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)'
                    }}
                    title={isSelf ? (lang === 'pl' ? 'Zablokowano: Własna firma (KSeF zabrania samofakturowania)' : 'Blocked: Own Company (KSeF prohibits self-invoicing)') : undefined}
                    onMouseEnter={(e) => {
                      if (!isSelf) {
                        e.currentTarget.style.borderColor = 'hsl(var(--accent-primary))';
                        e.currentTarget.style.transform = 'translateY(-2px)';
                        e.currentTarget.style.boxShadow = '0 6px 16px -3px hsla(var(--accent-primary) / 0.25)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelf) {
                        e.currentTarget.style.borderColor = 'hsla(var(--accent-primary) / 0.35)';
                        e.currentTarget.style.transform = 'none';
                        e.currentTarget.style.boxShadow = 'none';
                      }
                    }}
                  >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    backgroundColor: 'hsl(var(--accent-primary))',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 4px 10px hsla(var(--accent-primary) / 0.35)',
                    flexShrink: 0
                  }}>
                    <Plus size={20} strokeWidth={2.5} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'hsl(var(--text-primary))' }}>
                      {lang === 'pl' ? 'Wystaw fakturę' : 'Issue Invoice'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                      {lang === 'pl' ? 'Utwórz nową fakturę sprzedaży z danymi kontrahenta' : 'Create new invoice with pre-filled buyer details'}
                    </div>
                  </div>
                </div>
                <ChevronRight size={18} style={{ color: 'hsl(var(--accent-primary))', opacity: 0.85 }} />
              </div>
            );
          })()}

              {/* Action 2: Edit & Details */}
              <div 
                onClick={() => {
                  const p = quickActionPartner;
                  setQuickActionPartner(null);
                  setSelectedPartner(p);
                  setView('detail');
                  setVatStatus(null);
                }}
                style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '12px',
                  border: '1px solid hsla(var(--border-color) / 0.6)',
                  backgroundColor: 'hsla(var(--bg-card) / 0.5)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'hsl(var(--accent-primary) / 0.5)';
                  e.currentTarget.style.backgroundColor = 'hsla(var(--accent-primary) / 0.04)';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 6px 16px -3px rgba(0,0,0,0.1)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'hsla(var(--border-color) / 0.6)';
                  e.currentTarget.style.backgroundColor = 'hsla(var(--bg-card) / 0.5)';
                  e.currentTarget.style.transform = 'none';
                  e.currentTarget.style.boxShadow = 'none';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    backgroundColor: 'hsla(var(--accent-primary) / 0.12)',
                    color: 'hsl(var(--accent-primary))',
                    border: '1px solid hsla(var(--accent-primary) / 0.25)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <Edit2 size={18} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'hsl(var(--text-primary))' }}>
                      {lang === 'pl' ? 'Edytuj dane i szczegóły' : 'Edit Profile & Details'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                      {lang === 'pl' ? 'Zarządzaj adresem, kontami bankowymi, NIP i mailami' : 'Update address, bank accounts, NIP, and emails'}
                    </div>
                  </div>
                </div>
                <ChevronRight size={18} style={{ color: 'hsl(var(--text-secondary))', opacity: 0.6 }} />
              </div>

              {/* Action 3: Live GUS Sync (if Polish NIP) */}
              {(() => {
                const entityInfo = getPartnerEntityInfo(quickActionPartner);
                const isEligible = entityInfo.isDomestic && quickActionPartner.nip && String(quickActionPartner.nip).replace(/[^0-9]/g, '').length === 10;
                if (!isEligible) return null;
                const isSyncing = syncingNipMap[String(quickActionPartner.nip).replace(/[^0-9]/g, '')];

                return (
                  <div 
                    onClick={() => !isSyncing && handleSyncPartnerWithGus(quickActionPartner)}
                    style={{
                      padding: '0.85rem 1rem',
                      borderRadius: '12px',
                      border: '1px solid hsla(var(--border-color) / 0.6)',
                      backgroundColor: 'hsla(var(--bg-card) / 0.5)',
                      cursor: isSyncing ? 'default' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '1rem',
                      transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)'
                    }}
                    onMouseEnter={(e) => {
                      if (isSyncing) return;
                      e.currentTarget.style.borderColor = '#38bdf8';
                      e.currentTarget.style.backgroundColor = 'rgba(56, 189, 248, 0.05)';
                      e.currentTarget.style.transform = 'translateY(-2px)';
                      e.currentTarget.style.boxShadow = '0 6px 16px -3px rgba(56, 189, 248, 0.15)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = 'hsla(var(--border-color) / 0.6)';
                      e.currentTarget.style.backgroundColor = 'hsla(var(--bg-card) / 0.5)';
                      e.currentTarget.style.transform = 'none';
                      e.currentTarget.style.boxShadow = 'none';
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                      <div style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(56, 189, 248, 0.12)',
                        color: '#0284c7',
                        border: '1px solid rgba(56, 189, 248, 0.25)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                      }}>
                        <RefreshCw size={18} className={isSyncing ? 'spin-animation' : ''} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'hsl(var(--text-primary))' }}>
                          {isSyncing ? (lang === 'pl' ? 'Pobieranie z rejestru...' : 'Syncing with GUS...') : (lang === 'pl' ? 'Pobierz z rejestru GUS (Live)' : 'Sync with Live GUS')}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                          {lang === 'pl' ? 'Pobierz oficjalną nazwę i adres z CEIDG / KRS' : 'Fetch legal company name and registered seat from CEIDG / KRS'}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={18} style={{ color: '#0284c7', opacity: 0.8 }} />
                  </div>
                );
              })()}

              {/* Action 4: White List MF (if Polish NIP) */}
              {(() => {
                const entityInfo = getPartnerEntityInfo(quickActionPartner);
                const isEligible = entityInfo.isDomestic && quickActionPartner.nip && String(quickActionPartner.nip).replace(/[^0-9]/g, '').length === 10;
                if (!isEligible) return null;

                return (
                  <div 
                    onClick={() => {
                      const firstAcc = (quickActionPartner.bankAccounts && quickActionPartner.bankAccounts[0]) || quickActionPartner.bankAccount || '';
                      handleVerifyWhiteList(quickActionPartner.nip, firstAcc);
                    }}
                    style={{
                      padding: '0.85rem 1rem',
                      borderRadius: '12px',
                      border: '1px solid hsla(var(--border-color) / 0.6)',
                      backgroundColor: 'hsla(var(--bg-card) / 0.5)',
                      cursor: wlLoading ? 'default' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '1rem',
                      transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)'
                    }}
                    onMouseEnter={(e) => {
                      if (wlLoading) return;
                      e.currentTarget.style.borderColor = 'hsl(var(--accent-success))';
                      e.currentTarget.style.backgroundColor = 'hsla(var(--accent-success) / 0.05)';
                      e.currentTarget.style.transform = 'translateY(-2px)';
                      e.currentTarget.style.boxShadow = '0 6px 16px -3px hsla(var(--accent-success) / 0.15)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = 'hsla(var(--border-color) / 0.6)';
                      e.currentTarget.style.backgroundColor = 'hsla(var(--bg-card) / 0.5)';
                      e.currentTarget.style.transform = 'none';
                      e.currentTarget.style.boxShadow = 'none';
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                      <div style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '10px',
                        backgroundColor: 'hsla(var(--accent-success) / 0.12)',
                        color: 'hsl(var(--accent-success))',
                        border: '1px solid hsla(var(--accent-success) / 0.25)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                      }}>
                        <ShieldCheck size={19} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'hsl(var(--text-primary))' }}>
                          {wlLoading ? (lang === 'pl' ? 'Weryfikacja w toku...' : 'Checking White List...') : (lang === 'pl' ? 'Sprawdź Białą Listę MF' : 'Ministry White List Check')}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginTop: '0.1rem' }}>
                          {lang === 'pl' ? 'Weryfikacja statusu podatnika VAT i rachunku bankowego' : 'Verify active VAT taxpayer status and bank accounts'}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={18} style={{ color: 'hsl(var(--accent-success))', opacity: 0.8 }} />
                  </div>
                );
              })()}

            </div>

            {/* Footer */}
            <div style={{ 
              padding: '0.85rem 1.5rem', 
              borderTop: '1px solid hsla(var(--border-color) / 0.5)', 
              display: 'flex', 
              justifyContent: 'flex-end',
              backgroundColor: 'hsla(var(--bg-card) / 0.3)'
            }}>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setQuickActionPartner(null)}
                style={{ padding: '0.45rem 1.25rem', fontSize: '0.85rem' }}
              >
                {lang === 'pl' ? 'Zamknij' : 'Close'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
