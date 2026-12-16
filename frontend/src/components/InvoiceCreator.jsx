import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { Search, Loader, Plus, Trash2, CheckCircle, Mail, X, AlertCircle, ArrowLeft, RefreshCw, Globe, ChevronDown, ChevronUp, SlidersHorizontal, FileText, CreditCard, ListOrdered, FileEdit, WifiOff, Lock, MoreVertical, Check } from 'lucide-react';
import { generateInvoicePdf } from '../utils/pdfGenerator';
import { parseAddressComponents } from '../utils/addressUtils';
import { t } from '../utils/translations';
import { API_BASE_URL } from '../utils/config';
import { validateNIP, formatNIP, formatIBAN } from '../utils/validation';
import { isDateDuringSuspension } from '../utils/taxCalculator';
import { getWarsawDateParts } from '../utils/taxBaseline';
import { formatKsefReferenceNumber } from '../utils/ksefUtils';
import { guardNumericKeyDown, sanitizeDecimalInput, sanitizeDigitsInput, validateInvoiceItems } from '../utils/inputValidation';

const getWarsawYmdOffset = (days = 0, baseYmd = null) => {
  const startYmd = baseYmd || getWarsawDateParts(new Date()).ymd;
  if (!days) return startYmd;
  const [y, m, d] = startYmd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
};
import InfoTooltip from './InfoTooltip';
import { useEscapeKey } from '../utils/useEscapeKey';

export default function InvoiceCreator({ 
  settings, 
  onAddInvoice, 
  selectedPartner, 
  invoices = [], 
  customPartners = [], 
  onAddCustomPartner,
  invoiceToEdit,
  onCancel,
  onAutoSaveDraft,
  onDiscardDraft,
  isOnline = true,
  themeToggle,
  recipientLang = null // (inv) => 'pl' | 'en' | null (accountant portal: client's language)
}) {
  const lang = settings?.language || 'en';
  const generateNextInvoiceNumber = useCallback((dateStr, allInvoicesList = invoices) => {
    if (!dateStr) return '';
    const dateParts = dateStr.split('-');
    if (dateParts.length !== 3) return '';
    const year = dateParts[0];
    const month = dateParts[1];
    const monthNum = parseInt(month, 10);
    const monthPadded = String(monthNum).padStart(2, '0');

    const scheme = settings?.numberingScheme || 'monthly'; // 'monthly' | 'yearly' | 'continuous'
    const prefix = (settings?.numberingPrefix || '').trim();
    const suffix = (settings?.numberingSuffix || '').trim();

    let maxSeq = 0;
    const allInvoices = Array.isArray(allInvoicesList) ? allInvoicesList : [];

    allInvoices.forEach(inv => {
      if (inv?.isAutoDraft || inv?.invoiceNumber === 'DRAFT-TEMP') return;
      const numStr = String(inv?.invoiceNumber || inv?.invoice_num || '').trim();
      if (!numStr) return;

      const slashParts = numStr.split('/');
      if (scheme === 'yearly') {
        const hasYear = slashParts.some(p => p.replace(/\D/g, '') === year);
        if (hasYear) {
          const numCandidate = slashParts.map(p => parseInt(p, 10)).find(n => !isNaN(n) && n !== parseInt(year, 10));
          if (numCandidate && numCandidate > maxSeq) maxSeq = numCandidate;
        }
      } else if (scheme === 'continuous') {
        const numCandidate = slashParts.map(p => parseInt(p, 10)).find(n => !isNaN(n));
        if (numCandidate && numCandidate > maxSeq) maxSeq = numCandidate;
      } else {
        // Default monthly
        if (slashParts.length >= 3) {
          const lastPart = slashParts[slashParts.length - 1].replace(/\D/g, '');
          const monthPart = slashParts[slashParts.length - 2].replace(/\D/g, '');
          const seqPart = slashParts[slashParts.length - 3].replace(/\D/g, '');

          if (lastPart === year && (monthPart === monthPadded || parseInt(monthPart, 10) === monthNum)) {
            const seq = parseInt(seqPart, 10);
            if (!isNaN(seq) && seq > maxSeq) {
              maxSeq = seq;
            }
          }
        } else if (slashParts.length === 2) {
          const lastPart = slashParts[1].replace(/\D/g, '');
          const seqPart = slashParts[0].replace(/\D/g, '');
          if (lastPart === year) {
            const seq = parseInt(seqPart, 10);
            if (!isNaN(seq) && seq > maxSeq) {
              maxSeq = seq;
            }
          }
        }
      }
    });

    const nextSeq = maxSeq + 1;
    let baseFormatted = `${nextSeq}/${monthPadded}/${year}`;
    if (scheme === 'yearly') {
      baseFormatted = `${nextSeq}/${year}`;
    } else if (scheme === 'continuous') {
      baseFormatted = `${nextSeq}`;
    }

    if (prefix && suffix) return `${prefix}/${baseFormatted}/${suffix}`;
    if (prefix) return `${prefix}/${baseFormatted}`;
    if (suffix) return `${baseFormatted}/${suffix}`;
    return baseFormatted;
  }, [invoices, settings?.numberingScheme, settings?.numberingPrefix, settings?.numberingSuffix]);

  // Main form state
  const [issueDate, setIssueDate] = useState(() => getWarsawYmdOffset(0));
  const [saleDate, setSaleDate] = useState(() => getWarsawYmdOffset(0));
  const defaultDueDays = Number(settings?.defaultPaymentDueDays) || 14;
  const [dueDate, setDueDate] = useState(() => {
    if (invoiceToEdit?.dueDate) return invoiceToEdit.dueDate;
    return getWarsawYmdOffset(defaultDueDays);
  });
  const [invoiceNumber, setInvoiceNumber] = useState(() => {
    if (invoiceToEdit?.invoiceNumber) return invoiceToEdit.invoiceNumber;
    const todayStr = getWarsawYmdOffset(0);
    return generateNextInvoiceNumber(todayStr, invoices);
  });

  // Buyer info
  const initialPartnerAddress = parseAddressComponents(
    selectedPartner?.street || selectedPartner?.address || '',
    selectedPartner?.postalCode,
    selectedPartner?.city,
    selectedPartner?.country
  );

  const [buyerNip, setBuyerNip] = useState(() => selectedPartner?.nip || '');
  const [buyerName, setBuyerName] = useState(() => selectedPartner?.name || '');
  const [buyerStreet, setBuyerStreet] = useState(() => initialPartnerAddress.street || '');
  const [buyerPostalCode, setBuyerPostalCode] = useState(() => initialPartnerAddress.postalCode || '');
  const [buyerCity, setBuyerCity] = useState(() => initialPartnerAddress.city || '');
  const [buyerCountry, setBuyerCountry] = useState(() => initialPartnerAddress.country || (lang === 'pl' ? 'Polska' : 'Poland'));
  const [buyerEmail, setBuyerEmail] = useState(() => selectedPartner?.email || '');
  
  // Items
  const [items, setItems] = useState([
    { name: '', pkwiu: '', qty: 1, unit: 'pcs', netPrice: 0, vatRate: '23%' }
  ]);

  // Payment & Other Details
  const [currency, setCurrency] = useState('PLN');
  const [dismissedForeignVatAdvisor, setDismissedForeignVatAdvisor] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState(() => invoiceToEdit?.paymentMethod || settings?.defaultPaymentMethod || 'transfer');
  const [isPaid, setIsPaid] = useState(false);
  const [notes, setNotes] = useState(() => invoiceToEdit?.notes || settings?.defaultInvoiceNote || '');
  const [isDraft, setIsDraft] = useState(false);
  const [, setSendToKsef] = useState(false);
  const [sendToContractor, setSendToContractor] = useState(() => settings?.defaultEmailInvoiceToContractor !== false);
  const [selectedBankIdx, setSelectedBankIdx] = useState(0);

  // Regulatory options (KSeF B2C exemption & Fixed asset disposal health deduction)
  const [isB2C, setIsB2C] = useState(() => invoiceToEdit?.isB2C || false);
  const [isFixedAssetSale, setIsFixedAssetSale] = useState(() => invoiceToEdit?.isFixedAssetSale || false);
  const [isVatMargin, setIsVatMargin] = useState(() => invoiceToEdit?.isVatMargin || false);

  // Cyclic / Recurring invoice state variables
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurringDayOfMonth, setRecurringDayOfMonth] = useState(1);
  const [recurringAutoEmail, setRecurringAutoEmail] = useState(true);
  const [recurringAutoKsef, setRecurringAutoKsef] = useState(true);

  // Correction state variables
  const [isCorrection, setIsCorrection] = useState(false);
  const [correctedInvoiceNumber, setCorrectedInvoiceNumber] = useState('');
  const [correctedIssueDate, setCorrectedIssueDate] = useState('');
  const [correctedKsefId, setCorrectedKsefId] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [beforeItems, setBeforeItems] = useState([]);

  // Exit / Draft Confirmation Modal
  const [showExitConfirmModal, setShowExitConfirmModal] = useState(false);
  const [showKsefConfirmModal, setShowKsefConfirmModal] = useState(false);

  // Email Modal States
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailCc, setEmailCc] = useState('');
  const [emailBcc, setEmailBcc] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  // Add Partner Modal State
  const [isAddPartnerModalOpen, setIsAddPartnerModalOpen] = useState(false);

  // Currency rates (fetched strictly from NBP Table A T-1 — no hardcoded FX fallbacks: P1-05)
  const [nbpRates, setNbpRates] = useState({});
  const [nbpDate, setNbpDate] = useState('');
  const [, setFxError] = useState('');

  // Search loader & feedback
  const [isSearchingNip, setIsSearchingNip] = useState(false);
  const [nipError, setNipError] = useState('');

  // AI Wording Optimizer States
  const [aiFeedback, setAiFeedback] = useState({});

  // Collapsible sections state per user specification:
  // First two (details, items) open by default; latter two (payment, notes) collapsed by default.
  const [openSections, setOpenSections] = useState({
    details: true,
    items: true,
    payment: false,
    notes: false
  });
  const [showAdvancedLineFields, setShowAdvancedLineFields] = useState(false);

  // Self-invoicing prevention check (prohibited by KSeF and Polish tax law; skipped for B2C consumer invoices)
  const sellerNip = settings?.nip || '';
  const sellerNipClean = String(sellerNip).replace(/\D/g, '');
  const buyerNipClean = String(buyerNip || '').replace(/\D/g, '');
  const isSelfInvoice = Boolean(!isB2C && sellerNipClean && buyerNipClean && sellerNipClean === buyerNipClean);

  // Extract unique business partners (buyers) from invoices and customPartners for the selector dropdown
  const uniquePartnersMap = {};
  (customPartners || []).forEach(p => {
    if (p.name) {
      const cleanNip = p.nip ? String(p.nip).replace(/[^0-9]/g, '') : '';
      if (sellerNipClean && cleanNip === sellerNipClean) return; // Exclude own company
      const key = cleanNip || p.name.trim().toLowerCase();
      uniquePartnersMap[key] = p;
    }
  });
  (invoices || []).forEach(inv => {
    const name = inv.buyer?.name;
    if (name) {
      const cleanNip = inv.buyer?.nip ? String(inv.buyer.nip).replace(/[^0-9]/g, '') : '';
      if (sellerNipClean && cleanNip === sellerNipClean) return; // Exclude own company
      const key = cleanNip || name.trim().toLowerCase();
      if (!uniquePartnersMap[key]) {
        uniquePartnersMap[key] = {
          name,
          nip: inv.buyer?.nip || '',
          address: inv.buyer?.address || '',
          email: inv.buyer?.email || ''
        };
      }
    }
  });
  const uniquePartners = Object.values(uniquePartnersMap);

  useEffect(() => {
    if (selectedPartner) {
      setBuyerName(selectedPartner.name || '');
      setBuyerNip(selectedPartner.nip || '');
      
      const addr = selectedPartner.street || selectedPartner.address || '';
      const parsed = parseAddressComponents(addr, selectedPartner.postalCode, selectedPartner.city, selectedPartner.country);
      
      setBuyerStreet(parsed.street || '');
      setBuyerPostalCode(parsed.postalCode || '');
      setBuyerCity(parsed.city || '');
      setBuyerCountry(parsed.country || (lang === 'pl' ? 'Polska' : 'Poland'));
      
      setBuyerEmail(selectedPartner.email || '');
      
      if (selectedPartner.paymentPeriodDays) {
        const days = parseInt(selectedPartner.paymentPeriodDays, 10) || 14;
        setDueDate(getWarsawYmdOffset(days));
      }
    }
  }, [selectedPartner, lang]);

  // AI Wording check and optimization - runs automatically on blur
  const pendingCheckPromisesRef = useRef({});
  const checkedTextRef = useRef({});
  const latestFeedbackRef = useRef({});

  const handleAutoCheckWording = useCallback(async (idx, nameToTest) => {
    if (!isOnline) return null;
    const text = (nameToTest !== undefined ? nameToTest : items[idx]?.name || '').trim();
    if (!text || text.length < 3) return null;
    if (checkedTextRef.current[idx] === text) {
      return latestFeedbackRef.current[idx] || { isCompatible: true };
    }
    if (pendingCheckPromisesRef.current[idx]) {
      return pendingCheckPromisesRef.current[idx];
    }

    const checkPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/optimize-wording`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            serviceName: text,
            taxScheme: settings?.taxScheme || 'ryczalt',
            ryczaltRate: settings?.ryczaltRate || 0.085,
            pkd: settings?.pkd || '',
            pkdCodes: settings?.pkdCodes || [],
            companyName: settings?.companyName || ''
          })
        });

        if (res.ok) {
          const data = await res.json();
          // Auto-assign GTU if required and not manually locked
          if (data.gtuRequirement && data.gtuRequirement.startsWith('GTU_')) {
            setItems(prev => {
              const updated = [...prev];
              if (updated[idx] && !updated[idx].gtu) {
                updated[idx].gtu = data.gtuRequirement;
              }
              return updated;
            });
          }

          const isIncompatible = data.isCompatible === false;
          const cleanOptimized = (data.optimizedName || '').trim();
          const isTypoOnly = !isIncompatible && data.changeType === 'typo';
          const isSubstantialRewrite = !isIncompatible && data.changeType === 'rewrite' && Boolean(cleanOptimized && cleanOptimized !== text);

          // Silently auto-correct simple typos/grammar without alarming user
          if (isTypoOnly && cleanOptimized && cleanOptimized !== text) {
            setItems(prev => {
              const updated = [...prev];
              if (updated[idx] && (updated[idx].name || '').trim() === text) {
                updated[idx] = { ...updated[idx], name: cleanOptimized };
              }
              return updated;
            });
            checkedTextRef.current[idx] = cleanOptimized;
          } else {
            checkedTextRef.current[idx] = text;
          }

          // Only show card if incompatible with PKD/tax OR substantially better wording is suggested
          if (isIncompatible || isSubstantialRewrite) {
            const entry = {
              checkedText: text,
              optimizedName: cleanOptimized,
              feedback: data.feedback,
              matchedPkd: data.matchedPkd,
              applicableRyczaltRate: data.applicableRyczaltRate,
              gtuRequirement: data.gtuRequirement,
              isCompatible: data.isCompatible,
              changeType: data.changeType,
              dismissed: false
            };
            latestFeedbackRef.current[idx] = entry;
            setAiFeedback(prev => ({ ...prev, [idx]: entry }));
            return entry;
          } else {
            delete latestFeedbackRef.current[idx];
            setAiFeedback(prev => {
              if (!prev[idx]) return prev;
              const next = { ...prev };
              delete next[idx];
              return next;
            });
            return { isCompatible: true };
          }
        } else {
          const errData = await res.json().catch(() => ({}));
          console.warn('[Auto-check wording unavailable]:', errData.error || res.status);
          delete latestFeedbackRef.current[idx];
          setAiFeedback(prev => {
            if (!prev[idx]) return prev;
            const next = { ...prev };
            delete next[idx];
            return next;
          });
          return null;
        }
      } catch (err) {
        console.warn('[Auto-check wording failed]:', err);
        return null;
      } finally {
        delete pendingCheckPromisesRef.current[idx];
      }
    })();

    pendingCheckPromisesRef.current[idx] = checkPromise;
    return checkPromise;
  }, [items, settings, isOnline]);

  const verifyItemsBeforeSend = useCallback(async () => {
    if (!isOnline) return true;
    const issues = [];
    for (let idx = 0; idx < items.length; idx++) {
      const text = (items[idx]?.name || '').trim();
      if (text.length < 3) continue;
      let result = latestFeedbackRef.current[idx];
      if (pendingCheckPromisesRef.current[idx]) {
        result = await pendingCheckPromisesRef.current[idx];
      } else if (checkedTextRef.current[idx] !== text) {
        result = await handleAutoCheckWording(idx, text);
      }
      const currentFeedback = aiFeedback[idx] || result;
      if (currentFeedback && currentFeedback.isCompatible === false && !currentFeedback.dismissed) {
        issues.push(idx + 1);
      }
    }
    if (issues.length > 0) {
      toast.warning(
        lang === 'pl'
          ? `Pozycja #${issues.join(', #')} może być niezgodna z Twoimi kodami PKD. Sprawdź ostrzeżenie lub zamknij (×), aby wysłać mimo to.`
          : `Item #${issues.join(', #')} may be outside your registered PKD codes. Review the warning below or dismiss (×) to proceed.`
      );
      return false;
    }
    return true;
  }, [items, isOnline, handleAutoCheckWording, aiFeedback, lang]);

  // Fetch exchange rates on load and poll every minute
  useEffect(() => {
    let cancelled = false;
    // Invoice issued before the sale date: the rate follows the issue date (art. 31a ust. 2 VAT, art. 11a PIT).
    const refDate = (saleDate && issueDate && issueDate < saleDate) ? issueDate : (saleDate || issueDate);
    const fetchRates = async () => {
      try {
        if (currency && currency !== 'PLN' && refDate) {
          const res = await fetch(`${API_BASE_URL}/api/rates?currency=${encodeURIComponent(currency)}&date=${encodeURIComponent(refDate)}`);
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            if (!cancelled) {
              setNbpRates(prev => {
                const next = { ...prev };
                delete next[currency];
                return next;
              });
              setFxError(errData?.error || `NBP Table A T-1 rate unavailable for ${currency}`);
            }
            return;
          }
          const data = await res.json();
          if (!cancelled && data?.rate > 0) {
            setNbpRates(prev => ({ ...prev, ...(data.rates || {}), [currency]: data.rate }));
            setNbpDate(data.effectiveDate || '');
            setFxError('');
          }
          return;
        }
        const res = await fetch(`${API_BASE_URL}/api/rates`);
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data?.rates) {
            setNbpRates(data.rates);
            setNbpDate(data.effectiveDate || '');
            setFxError('');
          }
        }
      } catch (err) {
        console.error('Failed to load NBP exchange rates:', err);
        if (!cancelled && currency !== 'PLN') {
          setFxError(err.message || 'Failed to load NBP exchange rate');
        }
      }
    };
    fetchRates();
    return () => { cancelled = true; };
  }, [currency, saleDate, issueDate]);

  // Populates form fields when editing an invoice
  useEffect(() => {
    if (invoiceToEdit) {
      setIsCorrection(invoiceToEdit.isCorrection || false);
      setCorrectedInvoiceNumber(invoiceToEdit.correctedInvoiceNumber || '');
      setCorrectedIssueDate(invoiceToEdit.correctedIssueDate || '');
      setCorrectedKsefId(formatKsefReferenceNumber({ ksefNumber: invoiceToEdit.correctedKsefId || invoiceToEdit.correctedKsefNumber }) || '');
      setCorrectionReason(invoiceToEdit.correctionReason || '');
      setBeforeItems(Array.isArray(invoiceToEdit.beforeItems) ? invoiceToEdit.beforeItems.map(it => ({ ...it })) : []);

      if (invoiceToEdit.isCorrection) {
        setInvoiceNumber(invoiceToEdit.invoiceNumber || `${invoiceToEdit.correctedInvoiceNumber}/KOR`);
      } else {
        setInvoiceNumber(invoiceToEdit.invoiceNumber || '');
      }
      setIssueDate(invoiceToEdit.issueDate || '');
      setSaleDate(invoiceToEdit.saleDate || '');
      setDueDate(invoiceToEdit.dueDate || '');
      
      const buyer = invoiceToEdit.buyer || {};
      setBuyerName(buyer.name || '');
      setBuyerNip(buyer.nip || '');
      
      // Look up partner in saved customPartners list to enrich missing fields (e.g., email or street)
      const cleanNip = (n) => String(n || '').replace(/\D/g, '');
      const buyerNipClean = cleanNip(buyer.nip);
      const matchedPartner = customPartners.find(p => {
        if (buyerNipClean && cleanNip(p.nip) === buyerNipClean) return true;
        if (buyer.name && p.name && p.name.trim().toLowerCase() === buyer.name.trim().toLowerCase()) return true;
        return false;
      });

      const finalEmail = buyer.email || (matchedPartner ? matchedPartner.email : '') || '';
      setBuyerEmail(finalEmail);
      
      const address = buyer.street || buyer.address || '';
      const parsed = parseAddressComponents(address, buyer.postalCode, buyer.city, buyer.country);
      let parsedStreet = parsed.street;
      let parsedPostalCode = parsed.postalCode;
      let parsedCity = parsed.city;
      let parsedCountry = parsed.country;

      // Enrich missing address fields from matching business partner entry
      if (matchedPartner) {
        if (!parsedStreet.trim() && matchedPartner.street) parsedStreet = matchedPartner.street;
        if (!parsedPostalCode.trim() && matchedPartner.postalCode) parsedPostalCode = matchedPartner.postalCode;
        if (!parsedCity.trim() && matchedPartner.city) parsedCity = matchedPartner.city;
        if (parsedCountry === 'Polska' && matchedPartner.country) parsedCountry = matchedPartner.country;
      }

      let finalCountry = parsedCountry || (lang === 'pl' ? 'Polska' : 'Poland');
      if (lang === 'pl') {
        if (finalCountry.toLowerCase() === 'poland') finalCountry = 'Polska';
      } else {
        if (finalCountry.toLowerCase() === 'polska') finalCountry = 'Poland';
      }

      setBuyerStreet(parsedStreet);
      setBuyerPostalCode(parsedPostalCode);
      setBuyerCity(parsedCity);
      setBuyerCountry(finalCountry);
      
      if (invoiceToEdit.items && invoiceToEdit.items.length > 0) {
        setItems(invoiceToEdit.items.map(item => ({
          name: item.name || '',
          pkwiu: item.pkwiu || '',
          qty: item.qty ?? 1,
          unit: item.unit || 'pcs',
          netPrice: item.netPrice ?? 0,
          discount: item.discount || 0,
          vatRate: item.vatRate || '23%',
          gtu: item.gtu || '',
          procedure: item.procedure || ''
        })));
      }
      
      setCalculationMode(invoiceToEdit.calculationMode === 'gross' || invoiceToEdit.calculationMode === 'brutto' ? 'brutto' : 'netto');
      setCurrency(invoiceToEdit.currency || 'PLN');
      setPaymentMethod(invoiceToEdit.paymentMethod || 'transfer');
      setNotes(invoiceToEdit.notes || '');
      setSendToKsef(invoiceToEdit.isSendKsef || invoiceToEdit.ksefStatus === 'sent' || false);
      setIsRecurring(invoiceToEdit.isRecurring || false);
      setRecurringDayOfMonth(invoiceToEdit.recurringConfig?.dayOfMonth || 1);
      setRecurringAutoEmail(invoiceToEdit.recurringConfig?.autoEmail !== false);
      setRecurringAutoKsef(invoiceToEdit.recurringConfig?.autoKsef !== false);
      setIsB2C(invoiceToEdit.isB2C || false);
      setIsFixedAssetSale(invoiceToEdit.isFixedAssetSale || false);
    }
  }, [invoiceToEdit, customPartners, lang]);

  // Keep invoice number synced to selected issueDate when creating new invoice
  useEffect(() => {
    if (!invoiceToEdit && !isCorrection) {
      const nextNum = generateNextInvoiceNumber(issueDate, invoices);
      if (nextNum) {
        setInvoiceNumber(prev => {
          if (!prev || /^\d+\/\d{2}\/\d{4}$/.test(prev)) {
            return nextNum;
          }
          return prev;
        });
      }
    }
  }, [issueDate, invoices, invoiceToEdit, isCorrection, generateNextInvoiceNumber]);

  // Determine if there are unsaved inputs entered by the user
  const hasUnsavedChanges = Boolean(
    (buyerName && buyerName.trim()) ||
    (buyerNip && buyerNip.trim()) ||
    (buyerStreet && buyerStreet.trim()) ||
    (buyerCity && buyerCity.trim()) ||
    (items.some(it => (it.name && it.name.trim()) || (it.netPrice && it.netPrice > 0)))
  );

  // Prevent tab from being refreshed or closed accidentally when unsaved changes exist
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Construct draft invoice payload
  const buildDraftPayload = (isAuto = false) => ({
    invoiceNumber: invoiceNumber || 'DRAFT-TEMP',
    issueDate,
    saleDate,
    dueDate,
    buyer: {
      name: buyerName,
      nip: buyerNip,
      address: `${buyerStreet}, ${buyerPostalCode} ${buyerCity}, ${buyerCountry}`,
      email: buyerEmail
    },
    items: items.map(item => ({
      ...item,
      values: getLineVal(item)
    })),
    currency,
    exchangeRate: isForeign ? selectedRate : 1,
    exchangeDate: isForeign ? nbpDate : null,
    summary: invoiceSummary,
    summaryPln: isForeign ? summaryInPln : invoiceSummary,
    paymentMethod,
    isPaid,
    ksefStatus: 'draft',
    isSendKsef: false,
    isAutoDraft: isAuto,
    isCorrection,
    correctedInvoiceNumber,
    correctedKsefId,
    correctionReason,
    bankAccount: settings?.bankAccount || '',
    bankName: settings?.bankName || '',
    swift: settings?.swift || ''
  });

  const handleExplicitSaveDraft = (andExit = true) => {
    const draftInvoice = buildDraftPayload(false);
    onAutoSaveDraft?.(draftInvoice);
    setShowExitConfirmModal(false);
    toast.success(lang === 'pl' ? 'Faktura zapisana jako szkic' : 'Invoice saved as draft');
    if (andExit && onCancel) {
      onCancel();
    }
  };

  const handleExplicitDiscard = () => {
    onDiscardDraft?.(invoiceNumber || 'DRAFT-TEMP');
    setShowExitConfirmModal(false);
    if (onCancel) {
      onCancel();
    }
  };

  const handleBackNavigation = () => {
    if (hasUnsavedChanges) {
      setShowExitConfirmModal(true);
    } else {
      onDiscardDraft?.(invoiceNumber || 'DRAFT-TEMP');
      if (onCancel) {
        onCancel();
      }
    }
  };

  // Esc = Cancel (asks first when there are unsaved changes); off while one of the creator's own dialogs is open
  useEscapeKey(!showExitConfirmModal && !showKsefConfirmModal && !isEmailModalOpen && !isAddPartnerModalOpen, handleBackNavigation);

  // Quick payment term shortcuts
  const handlePaymentTerm = (days) => {
    setDueDate(getWarsawYmdOffset(days, saleDate || getWarsawYmdOffset(0)));
  };

  // NIP / Partner Search via local database & GUS/VIES registry
  const handleNipSearch = async (forceLiveGus = false) => {
    const rawSearch = (buyerNip || buyerName || '').trim();
    if (!rawSearch) {
      setNipError(lang === 'pl' ? 'Wpisz NIP lub nazwę kontrahenta.' : 'Enter NIP or company name to search.');
      return;
    }

    const cleanDigits = rawSearch.replace(/[^0-9]/g, '');
    const cleanSearchText = rawSearch.toLowerCase();

    // Prevent searching or using own company NIP
    if (sellerNipClean && cleanDigits && cleanDigits === sellerNipClean) {
      setNipError(lang === 'pl' 
        ? `Naruszenie reguł KSeF: Podany NIP (${formatNIP(sellerNipClean)}) to NIP Twojej firmy. Samofakturowanie jest zablokowane.` 
        : `KSeF Rule Violation: Entered NIP (${formatNIP(sellerNipClean)}) matches your company. Self-invoicing is prohibited.`);
      toast.error(lang === 'pl' ? 'Nie można wystawić faktury na własny NIP!' : 'Cannot issue invoice to your own company NIP!');
      return;
    }

    // 1. Check local saved partners and invoices unless user explicitly requests live GUS lookup
    if (!forceLiveGus) {
      const localMatch = uniquePartners.find(p => {
        const pDigits = String(p.nip || '').replace(/[^0-9]/g, '');
        const pName = (p.name || '').toLowerCase();
        if (cleanDigits && pDigits && pDigits === cleanDigits) return true;
        if (cleanDigits && pDigits && cleanDigits.length >= 4 && (pDigits.includes(cleanDigits) || cleanDigits.includes(pDigits))) return true;
        if (cleanSearchText && (pName === cleanSearchText || pName.includes(cleanSearchText) || cleanSearchText.includes(pName))) return true;
        return false;
      });

      if (localMatch) {
        setBuyerName(localMatch.name || '');
        setBuyerNip(localMatch.nip || '');
        const addr = localMatch.street || localMatch.address || '';
        const parsed = parseAddressComponents(addr, localMatch.postalCode, localMatch.city, localMatch.country);
        setBuyerStreet(parsed.street);
        setBuyerPostalCode(parsed.postalCode);
        setBuyerCity(parsed.city);
        setBuyerCountry(parsed.country);
        setBuyerEmail(localMatch.email || '');
        setNipError('');
        toast.success(lang === 'pl' ? 'Pobrano dane kontrahenta z lokalnej bazy danych.' : 'Partner details loaded from database.');
        return;
      }
    }

    // 2. If not found locally or forced live GUS, query official GUS / VIES registry
    if (cleanDigits.length < 9) {
      setNipError(lang === 'pl' ? 'Wpisz 10-cyfrowy numer NIP do wyszukania w rejestrze.' : 'Enter a 10-digit NIP to search in official registries.');
      return;
    }

    setIsSearchingNip(true);
    setNipError('');

    try {
      const headers = settings?.gusApiKey ? { 'X-Gus-Key': settings.gusApiKey } : {};
      const res = await fetch(`${API_BASE_URL}/api/gus-lookup?nip=${cleanDigits}`, { headers });
      const data = await res.json();

      if (res.ok && data.companyName) {
        setBuyerName(data.companyName);
        setBuyerNip(formatNIP(data.nip || cleanDigits));
        setBuyerStreet(data.street || '');
        setBuyerPostalCode(data.postalCode || '');
        setBuyerCity(data.city || '');
        setBuyerCountry(lang === 'pl' ? 'Polska' : 'Poland');
        toast.success(lang === 'pl' ? 'Pobrano aktualny adres z oficjalnego rejestru GUS (CEIDG / KRS).' : 'Latest official address loaded from live GUS (CEIDG / KRS) registry.');
      } else {
        throw new Error(data.error || (lang === 'pl' ? 'Nie znaleziono firmy w rejestrze GUS/VIES.' : 'Company not found in GUS/VIES registries.'));
      }
    } catch (err) {
      console.error(err);
      setNipError(err.message || 'Verification failed. Please check registry status.');
      toast.error(err.message || 'Lookup failed');
    } finally {
      setIsSearchingNip(false);
    }
  };

  const [calculationMode, setCalculationMode] = useState('netto'); // 'netto' | 'brutto'
  const [activeItemDropdownIdx, setActiveItemDropdownIdx] = useState(null);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0, width: 380 });

  // Extract all previously used items across all past invoices + localStorage item catalog + built-in defaults
  const normalizeVatRate = (rate) => {
    if (rate === undefined || rate === null || rate === '') return '23%';
    const s = String(rate).trim();
    if (/^\d+(\.\d+)?$/.test(s)) return `${s}%`;
    return s;
  };

  const previouslyUsedItems = React.useMemo(() => {
    const map = new Map();

    // 1. From passed invoices
    (invoices || []).forEach(inv => {
      const invItems = inv.items || inv.positions || inv.richData?.items || inv.line_items || inv.lines || [];
      if (Array.isArray(invItems)) {
        invItems.forEach(item => {
          const name = (item.name || item.description || item.productName || item.nazwa || '').trim();
          if (name && !map.has(name)) {
            map.set(name, {
              name,
              pkwiu: item.pkwiu || '',
              unit: item.unit || 'pcs',
              netPrice: parseFloat(item.netPrice ?? item.price ?? item.unitPrice ?? 0) || 0,
              vatRate: normalizeVatRate(item.vatRate ?? item.vat ?? '23%'),
              gtu: item.gtu || '',
              procedure: item.procedure || ''
            });
          }
        });
      }
    });

    // 2. From user-scoped localStorage custom item catalog (never shared across users)
    try {
      const userScope = (typeof localStorage !== 'undefined' ? localStorage.getItem('username') : '') || settings?.nip || 'default';
      const itemCatalogKey = `invoice_item_catalog_${userScope}`;
      if (localStorage.getItem('invoice_item_catalog')) {
        localStorage.removeItem('invoice_item_catalog');
      }
      const savedCatalog = JSON.parse(localStorage.getItem(itemCatalogKey) || '[]');
      if (Array.isArray(savedCatalog)) {
        savedCatalog.forEach(item => {
          if (item?.name && !map.has(item.name)) {
            map.set(item.name, {
              ...item,
              vatRate: normalizeVatRate(item.vatRate ?? item.vat ?? '23%')
            });
          }
        });
      }
    } catch (e) {
      console.error('Error reading user-scoped invoice_item_catalog from localStorage:', e);
    }

    return Array.from(map.values());
  }, [invoices, settings?.nip]);

  const handleOpenItemDropdown = (idx, e) => {
    const target = e.currentTarget;
    const rect = target.getBoundingClientRect();
    setDropdownPosition({
      top: rect.bottom + window.scrollY + 3,
      left: rect.left + window.scrollX,
      width: Math.max(rect.width, 420)
    });
    setActiveItemDropdownIdx(idx);
  };

  // Click-away listener for item suggestions dropdown
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (activeItemDropdownIdx !== null) {
        if (!e.target.closest('.item-name-cell-wrapper') && !e.target.closest('.item-suggestions-portal-dropdown')) {
          setActiveItemDropdownIdx(null);
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [activeItemDropdownIdx]);

  // Line item handlers
  const handleItemChange = (idx, field, val) => {
    setItems(prev => {
      const updated = [...prev];
      if (field === 'qty' || field === 'netPrice' || field === 'discount') {
        const allowNeg = Boolean(isCorrection) && field !== 'discount';
        const cleaned = sanitizeDecimalInput(val, {
          allowNegative: allowNeg,
          maxDecimals: field === 'netPrice' ? 2 : (field === 'discount' ? 2 : 4),
          lang,
          onReject: (msg) => toast.warning(msg)
        });
        updated[idx][field] = cleaned;
      } else {
        updated[idx][field] = val;
      }
      return updated;
    });
  };

  const handleSelectPreviousItem = (idx, selected) => {
    setItems(prev => {
      const updated = [...prev];
      const existingNet = updated[idx]?.netPrice;
      const parsedSelectedNet = parseFloat(selected.netPrice ?? selected.price ?? selected.unitPrice);
      const newNet = Number.isFinite(parsedSelectedNet) && parsedSelectedNet > 0
        ? parsedSelectedNet
        : (existingNet !== undefined && existingNet !== '' ? existingNet : 0);

      updated[idx] = {
        name: selected.name || '',
        pkwiu: selected.pkwiu || '',
        unit: selected.unit || updated[idx]?.unit || 'pcs',
        qty: updated[idx]?.qty || 1,
        netPrice: newNet,
        discount: updated[idx]?.discount || 0,
        vatRate: normalizeVatRate(selected.vatRate ?? selected.vat ?? '23%'),
        gtu: selected.gtu || '',
        procedure: selected.procedure || ''
      };
      return updated;
    });
    setActiveItemDropdownIdx(null);
    if (selected?.name) {
      handleAutoCheckWording(idx, selected.name);
    }
  };

  const addItemRow = () => {
    setItems(prev => [...prev, { name: '', pkwiu: '', qty: 1, unit: 'pcs', netPrice: 0, discount: 0, vatRate: '23%', gtu: '', procedure: '' }]);
  };

  const removeItemRow = (idx) => {
    if (items.length === 1) return;
    setItems(prev => prev.filter((_, i) => i !== idx));
  };

  // Robust VAT rate parser
  const parseVatRateToPct = (vatRate) => {
    if (vatRate === undefined || vatRate === null || vatRate === '') return 0.23;
    const str = String(vatRate).trim().toLowerCase();
    if (str === '23%' || str === '23' || str === '0.23') return 0.23;
    if (str === '8%' || str === '8' || str === '0.08') return 0.08;
    if (str === '7%' || str === '7' || str === '0.07') return 0.07;
    if (str === '5%' || str === '5' || str === '0.05') return 0.05;
    if (str === '0%' || str === '0' || str.includes('zw') || str.includes('exempt') || str.includes('np') || str.includes('oo') || str.includes('reverse')) return 0;
    
    const num = parseFloat(str.replace(/[^0-9.]/g, ''));
    if (!isNaN(num)) {
      return num > 1 ? num / 100 : num;
    }
    return 0.23;
  };

  const handleCurrencyChange = (newCurrency) => {
    setCurrency(newCurrency);
    if (newCurrency !== 'PLN') {
      setDismissedForeignVatAdvisor(false);
    }
  };

  const handleApplyVatToAllItems = (rate, isReverseCharge = false) => {
    setItems(prevItems => prevItems.map(it => ({ ...it, vatRate: rate })));
    if (isReverseCharge) {
      if (!notes.includes('Odwrotne obciążenie') && !notes.includes('Reverse charge')) {
        setNotes(prev => (prev ? `${prev}\nOdwrotne obciążenie / Reverse charge (art. 28b / 100)` : 'Odwrotne obciążenie / Reverse charge (art. 28b / 100)'));
      }
    }
    toast.success(lang === 'pl' ? `Ustawiono stawkę VAT "${rate}" dla wszystkich pozycji` : `Set VAT rate "${rate}" for all items`);
    setDismissedForeignVatAdvisor(true);
  };

  // Calculations helper for line items
  const getLineVal = (item) => {
    const qty = parseFloat(item.qty) || 0;
    const rawPrice = parseFloat(item.netPrice) || 0;
    const discount = parseFloat(item.discount) || 0;
    const discountedPrice = discount > 0 ? rawPrice * (1 - discount / 100) : rawPrice;

    const vatPct = parseVatRateToPct(item.vatRate);

    if (calculationMode === 'brutto') {
      // Input price is treated as Gross unit price
      const grossUnitPrice = discountedPrice;
      const gross = Math.round(qty * grossUnitPrice * 100) / 100;
      const net = vatPct > 0 ? Math.round((gross / (1 + vatPct)) * 100) / 100 : gross;
      const vat = Math.round((gross - net) * 100) / 100;
      return { net, vat, gross, grossUnitPrice };
    } else {
      // Standard Netto calculation mode (Input is Net unit price)
      const net = Math.round(qty * discountedPrice * 100) / 100;
      const vat = Math.round(net * vatPct * 100) / 100;
      const gross = Math.round((net + vat) * 100) / 100;
      const grossUnitPrice = Math.round(discountedPrice * (1 + vatPct) * 100) / 100;
      return { net, vat, gross, grossUnitPrice };
    }
  };

  // Compute invoice summaries (signed after - before delta for KOR corrections: P1-06, P2-17)
  const rawAfterSummary = items.reduce((acc, item) => {
    const { net, vat, gross } = getLineVal(item);
    acc.net += net;
    acc.vat += vat;
    acc.gross += gross;
    return acc;
  }, { net: 0, vat: 0, gross: 0 });

  const rawBeforeSummary = (isCorrection && beforeItems.length > 0)
    ? beforeItems.reduce((acc, item) => {
        const { net, vat, gross } = getLineVal(item);
        acc.net += net;
        acc.vat += vat;
        acc.gross += gross;
        return acc;
      }, { net: 0, vat: 0, gross: 0 })
    : { net: 0, vat: 0, gross: 0 };

  const invoiceSummary = (isCorrection && beforeItems.length > 0)
    ? {
        net: Math.round((rawAfterSummary.net - rawBeforeSummary.net) * 100) / 100,
        vat: Math.round((rawAfterSummary.vat - rawBeforeSummary.vat) * 100) / 100,
        gross: Math.round((rawAfterSummary.gross - rawBeforeSummary.gross) * 100) / 100,
      }
    : {
        net: Math.round(rawAfterSummary.net * 100) / 100,
        vat: Math.round(rawAfterSummary.vat * 100) / 100,
        gross: Math.round(rawAfterSummary.gross * 100) / 100,
      };

  const isForeign = currency !== 'PLN';
  const selectedRate = isForeign ? (Number(nbpRates[currency]) || 0) : 1.0;
  const summaryInPln = {
    net: Math.round(invoiceSummary.net * selectedRate * 100) / 100,
    vat: Math.round(invoiceSummary.vat * selectedRate * 100) / 100,
    gross: Math.round(invoiceSummary.gross * selectedRate * 100) / 100,
  };

  // Generate jsPDF instance and return base64
  const generatePdfBase64 = () => {
    const accounts = settings?.bankAccounts || [];
    const acct = accounts[selectedBankIdx] || null;
    const bankAccountVal = acct ? acct.iban : (settings?.bankAccount || '');
    const bankNameVal = acct ? acct.bankName : (settings?.bankName || '');
    const swiftVal = acct ? acct.swift : (settings?.swift || '');

    const currentInv = {
      items,
      beforeItems: isCorrection ? beforeItems : undefined,
      calculationMode: calculationMode === 'brutto' ? 'gross' : 'net',
      invoiceNumber,
      issueDate,
      saleDate,
      dueDate,
      buyer: {
        name: buyerName,
        nip: buyerNip,
        address: `${buyerStreet}, ${buyerPostalCode} ${buyerCity}`,
        email: buyerEmail
      },
      currency,
      exchangeRate: selectedRate,
      exchangeDate: nbpDate,
      summary: invoiceSummary,
      summaryPln: isForeign ? summaryInPln : invoiceSummary,
      notes,
      paymentMethod,
      bankAccount: bankAccountVal,
      bankName: bankNameVal,
      swift: swiftVal,
      type: isCorrection ? 'KOR' : 'VAT',
      isCorrection,
      correctedInvoiceNumber,
      correctedIssueDate,
      correctedKsefId,
      correctionReason
    };
    const settingsWithBank = acct
      ? { ...settings, bankAccount: acct.iban, bankName: acct.bankName, swift: acct.swift }
      : settings;
    return generateInvoicePdf(currentInv, settingsWithBank);
  };


  const sendInvoiceEmailDirectly = async (invoiceData) => {
    if (!invoiceData?.buyer?.email) return;

    if (!settings?.smtpHost || !settings?.smtpUser || !settings?.smtpPass) {
      toast.info(lang === 'pl' 
        ? 'Skonfiguruj ustawienia SMTP w zakładce Ustawienia, aby wysyłać maile do kontrahenta.' 
        : 'Configure SMTP in Settings to enable automatic email dispatch.');
      return;
    }

    try {
      const pdfBase64 = generatePdfBase64();
      const grossText = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: invoiceData.currency || 'PLN' }).format(invoiceData.summary?.gross || 0);
      const isPlMail = recipientLang?.(invoiceData) === 'pl';
      const subject = isPlMail ? `Faktura VAT nr ${invoiceData.invoiceNumber}` : `VAT Invoice No.: ${invoiceData.invoiceNumber}`;
      const body = isPlMail
        ? `Szanowni Państwo,\n\nUprzejmie informujemy, że wystawiliśmy nową fakturę.\n\nFaktura VAT nr: ${invoiceData.invoiceNumber}\nKwota brutto: ${grossText}\n\nFaktura znajduje się w załączniku (PDF).\n\nZ poważaniem,\n${settings?.companyName || ''}`
        : `Dear Sir/Madam,

We wish to inform you that a new invoice has been issued.

VAT Invoice No.: ${invoiceData.invoiceNumber}
Gross amount: ${new Intl.NumberFormat('pl-PL', { style: 'currency', currency: invoiceData.currency || 'PLN' }).format(invoiceData.summary?.gross || 0)}

The invoice is attached as a PDF file.

Yours sincerely,
${settings?.companyName || 'Your Company'}`;

      const response = await fetch(`${API_BASE_URL}/api/send-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
          to: invoiceData.buyer.email,
          cc: '',
          bcc: settings?.smtpBcc || settings?.companyEmail || '',
          subject,
          body,
          attachment: {
            filename: `${invoiceData.invoiceNumber.replace(/\//g, '_')}${settings?.website ? `_${settings.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : ''}.pdf`,
            content: pdfBase64,
            contentType: 'application/pdf'
          }
        })
      });

      if (!response.ok) {
        throw new Error('Failed to send email to contractor.');
      }
      toast.success(lang === 'pl' ? 'Wysłano fakturę do kontrahenta!' : 'Invoice emailed to contractor!');
    } catch (err) {
      console.error('Failed to send email:', err);
      toast.error(lang === 'pl' ? 'Błąd wysyłki e-mail do kontrahenta' : 'Failed to send email to contractor');
    }
  };

  const suspensionOnSaleDate = isDateDuringSuspension(settings, saleDate || issueDate);
  const isSuspendedBlocked = suspensionOnSaleDate.suspended && !isFixedAssetSale && !isCorrection;

  const handleSaveInvoice = async (sendKsefParam = false, skipKsefConfirm = false) => {
    if (isSuspendedBlocked) {
      toast.error(lang === 'pl'
        ? 'Działalność jest zawieszona w CEIDG w dacie sprzedaży. Wystawianie zwykłych faktur B2B i B2C jest zabronione (art. 25 Prawa przedsiębiorców). Dozwolona jest tylko sprzedaż środka trwałego, korekta lub data sprzedaży sprzed zawieszenia.'
        : 'Business is suspended in CEIDG on this sale date. Regular B2B & B2C sales invoices are prohibited during suspension (Art. 25 Prawo przedsiębiorców). Only fixed-asset sales, corrections, or pre-suspension sale dates are allowed.');
      return;
    }

    if (isSelfInvoice) {
      toast.error(lang === 'pl' 
        ? `Naruszenie reguł KSeF: NIP nabywcy (${formatNIP(buyerNipClean)}) jest tożsamy z NIP sprzedawcy. Nie można wystawić faktury na własną firmę.` 
        : `KSeF Validation Error: Buyer Tax ID (${formatNIP(buyerNipClean)}) matches Seller Tax ID. Invoicing your own company is prohibited.`);
      return;
    }

    if (!String(invoiceNumber || '').trim()) {
      toast.error(lang === 'pl' ? 'Numer faktury jest wymagany.' : 'Invoice number is required.');
      return;
    }

    // Art. 106e ust. 1 pkt 1 VAT: issue date is mandatory; without it the invoice drops out of JPK and PIT periods.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(issueDate || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(saleDate || issueDate || ''))) {
      toast.error(lang === 'pl' ? 'Podaj datę wystawienia i datę sprzedaży.' : 'Issue date and sale date are required.');
      return;
    }

    if (!buyerName) {
      toast.error(lang === 'pl' ? 'Nazwa nabywcy jest wymagana.' : 'Buyer Name is required.');
      return;
    }

    const itemsCheck = validateInvoiceItems(items, { isCorrection, lang });
    if (!itemsCheck.valid) {
      toast.error(itemsCheck.error);
      return;
    }

    if (isCorrection && !correctionReason.trim()) {
      toast.error(lang === 'pl' ? 'Wymagane jest podanie przyczyny korekty!' : 'Reason for correction is required!');
      return;
    }

    if (isForeign && !(selectedRate > 0)) {
      toast.error(lang === 'pl'
        ? `Brak kursu średniego NBP (Tabela A z dnia poprzedzającego) dla waluty ${currency}. Sprawdź połączenie lub datę sprzedaży.`
        : `Official NBP Table A T-1 exchange rate for ${currency} is unavailable. Cannot issue foreign-currency invoice without statutory FX rate.`);
      return;
    }

    const shouldSendKsef = Boolean(sendKsefParam);
    if (shouldSendKsef) {
      const ok = await verifyItemsBeforeSend();
      if (!ok) return;
      if (!skipKsefConfirm) {
        setShowKsefConfirmModal(true);
        return;
      }
    }

    const accounts = settings?.bankAccounts || [];
    const acct = accounts[selectedBankIdx] || null;
    const bankAccountVal = acct ? acct.iban : (settings?.bankAccount || '');
    const bankNameVal = acct ? acct.bankName : (settings?.bankName || '');
    const swiftVal = acct ? acct.swift : (settings?.swift || '');

    const newInvoice = {
      invoiceNumber,
      issueDate,
      saleDate,
      dueDate,
      calculationMode: calculationMode === 'brutto' ? 'gross' : 'net',
      buyer: {
        name: buyerName,
        nip: buyerNip,
        street: buyerStreet,
        postalCode: buyerPostalCode,
        city: buyerCity,
        country: buyerCountry,
        address: [buyerStreet, [buyerPostalCode, buyerCity].filter(Boolean).join(' '), buyerCountry].filter(Boolean).join(', '),
        email: buyerEmail
      },
      items: items.map(item => ({
        ...item,
        qty: Number(String(item.qty).replace(',', '.')),
        netPrice: Number(String(item.netPrice).replace(',', '.')),
        discount: Number(String(item.discount || 0).replace(',', '.')) || 0,
        values: getLineVal(item)
      })),
      beforeItems: isCorrection ? beforeItems.map(item => ({
        ...item,
        values: getLineVal(item)
      })) : undefined,
      currency,
      exchangeRate: isForeign ? selectedRate : 1,
      exchangeDate: isForeign ? nbpDate : null,
      summary: invoiceSummary,
      summaryPln: isForeign ? summaryInPln : invoiceSummary,
      notes,
      paymentMethod,
      isPaid,
      paymentDate: isPaid ? (issueDate || getWarsawYmdOffset(0)) : null,
      paymentTimestamp: isPaid ? (() => {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      })() : null,
      paidAmount: isPaid ? (isForeign ? (summaryInPln?.gross || invoiceSummary.gross) : invoiceSummary.gross) : 0,
      ksefStatus: isDraft ? 'draft' : (shouldSendKsef ? 'pending' : (isB2C && !buyerNipClean ? 'outside_ksef' : 'draft')),
      isSendKsef: shouldSendKsef,
      isDraft: isDraft,
      bankAccount: bankAccountVal,
      bankName: bankNameVal,
      swift: swiftVal,
      type: isCorrection ? 'KOR' : 'VAT',
      isCorrection,
      correctedInvoiceNumber,
      correctedIssueDate,
      correctedKsefId,
      correctedKsefNumber: correctedKsefId,
      correctionReason,
      isB2C,
      isFixedAssetSale,
      isVatMargin,
      isRecurring,
      recurringConfig: isRecurring ? {
        frequency: 'monthly',
        dayOfMonth: parseInt(recurringDayOfMonth) || 1,
        autoEmail: recurringAutoEmail,
        autoKsef: recurringAutoKsef,
        notifyOneDayBefore: true,
        active: true,
        lastGeneratedMonth: issueDate.substring(0, 7),
        lastNoticeMonth: null
      } : null
    };

    onAddInvoice(newInvoice);

    // Persist new items to user-scoped localStorage catalog for future suggestions
    try {
      const userScope = (typeof localStorage !== 'undefined' ? localStorage.getItem('username') : '') || settings?.nip || 'default';
      const itemCatalogKey = `invoice_item_catalog_${userScope}`;
      const existingCatalog = JSON.parse(localStorage.getItem(itemCatalogKey) || '[]');
      const newItems = items
        .filter(it => it.name && it.name.trim())
        .map(it => ({
          name: it.name.trim(),
          pkwiu: it.pkwiu || '',
          unit: it.unit || 'pcs',
          netPrice: parseFloat(it.netPrice || 0) || 0,
          vatRate: normalizeVatRate(it.vatRate || '23%'),
          gtu: it.gtu || '',
          procedure: it.procedure || ''
        }));
      const mergedCatalog = [...newItems, ...(Array.isArray(existingCatalog) ? existingCatalog : []).filter(ex => !newItems.some(ni => ni.name === ex.name))];
      localStorage.setItem(itemCatalogKey, JSON.stringify(mergedCatalog.slice(0, 100)));
    } catch (e) {
      console.error('Error updating user-scoped invoice_item_catalog:', e);
    }

    if (sendToContractor && buyerEmail) {
      sendInvoiceEmailDirectly(newInvoice);
    }

    toast.success(
      shouldSendKsef 
        ? (lang === 'pl' ? 'Faktura zapisana i przekazana do KSeF!' : 'Invoice saved and submitted to KSeF!')
        : (lang === 'pl' ? 'Faktura zapisana bez wysyłki do KSeF!' : 'Invoice saved without sending to KSeF!')
    );
  };

  // Send email through Express proxy
  const handleSendEmail = async (e) => {
    e.preventDefault();
    if (!emailTo) return;

    if (!settings?.smtpHost || !settings?.smtpUser || !settings?.smtpPass) {
      toast.error('Please configure your SMTP Outgoing Mail settings in the Settings tab first!');
      return;
    }

    const ok = await verifyItemsBeforeSend();
    if (!ok) return;

    setIsSendingEmail(true);

    try {
      // Generate PDF on the fly
      const pdfBase64 = generatePdfBase64();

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
          cc: emailCc,
          bcc: emailBcc,
          subject: emailSubject,
          body: emailBody,
          attachment: {
            filename: `${invoiceNumber.replace(/\//g, '_')}${settings?.website ? `_${settings.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : ''}.pdf`,
            content: pdfBase64,
            contentType: 'application/pdf'
          }
        })
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'Failed to send email.');
      }

      toast.success('Email sent successfully! Your BCC copy has been dispatched.');
      setIsEmailModalOpen(false);
    } catch (err) {
      console.error(err);
      toast.error('Error sending email: ' + err.message);
    } finally {
      setIsSendingEmail(false);
    }
  };

  const totalItemNameLength = items.reduce((sum, item) => sum + (item.name || '').length, 0);
  const isPrintCompact = items.length > 2 || totalItemNameLength > 80;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      
      {/* Configuration headers & actions */}
      <div className="tab-page-header no-print">
        <div className="tab-header-left" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleBackNavigation}
            title={lang === 'pl' ? 'Wróć' : 'Go back'}
            aria-label={lang === 'pl' ? 'Wróć' : 'Go back'}
            className="pro-icon-btn"
          >
            <ArrowLeft size={16} strokeWidth={2.2} />
          </button>
          <h2 className="tab-header-title" style={{ fontSize: '1.4rem' }}>
            {isCorrection
              ? (lang === 'pl' ? 'Wystaw korektę faktury' : 'Issue a corrected invoice')
              : (lang === 'pl' ? 'Wystaw fakturę VAT' : 'Issue a VAT invoice')}
          </h2>
          {isDraft && (
            <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '4px', backgroundColor: 'hsla(var(--accent-warning) / 0.14)', color: 'hsl(var(--accent-warning))', border: '1px solid hsla(var(--accent-warning) / 0.3)' }}>
              {lang === 'pl' ? 'SZKIC' : 'DRAFT'}
            </span>
          )}
          {isVatMargin && (
            <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '4px', backgroundColor: 'hsla(var(--accent-primary) / 0.14)', color: 'hsl(var(--accent-primary))', border: '1px solid hsla(var(--accent-primary) / 0.3)' }}>
              {lang === 'pl' ? 'VAT MARŻA' : 'VAT MARGIN'}
            </span>
          )}
        </div>

        <div className="tab-header-actions">
          <button
            type="button"
            onClick={() => (isDraft ? handleSaveInvoice(false) : handleSaveInvoice(true))}
            disabled={isSelfInvoice}
            data-tooltip={
              isSelfInvoice
                ? (lang === 'pl' ? 'Zablokowano: NIP nabywcy jest identyczny z NIP sprzedawcy' : 'Blocked: Buyer NIP matches Seller NIP')
                : isDraft
                  ? (lang === 'pl' ? 'Zapisz roboczy szkic bez wysyłki do KSeF' : 'Save local draft without transmitting to KSeF')
                  : (lang === 'pl' ? 'Zapisz fakturę i wyślij ustrukturyzowany XML FA(3) do Ministerstwa Finansów' : 'Save invoice & transmit structured FA(3) XML to Ministry of Finance KSeF')
            }
            data-tooltip-pos="bottom"
            className="btn btn-primary"
            style={{
              fontSize: '0.85rem',
              opacity: isSelfInvoice ? 0.55 : 1
            }}
          >
            {isDraft
              ? (lang === 'pl' ? 'Zapisz szkic' : 'Save Draft')
              : (lang === 'pl' ? 'Wystaw i wyślij do KSeF' : 'Issue and send to KSeF')}
          </button>

          <div className="toolbar-more-wrap">
            <button
              type="button"
              className={`pro-icon-btn ${(isDraft || isVatMargin || !sendToContractor) ? 'active-primary' : ''}`}
              aria-label={lang === 'pl' ? 'Więcej opcji faktury' : 'More invoice options'}
              data-tooltip={lang === 'pl' ? 'Tryb szkicu, VAT marża i wysyłka e-mail' : 'Draft mode, VAT margin & email options'}
              data-tooltip-pos="bottom"
            >
              <MoreVertical size={16} />
            </button>
            <div className="toolbar-more-menu" style={{ minWidth: '240px' }}>
              <div className="toolbar-more-card">
                <button
                  type="button"
                  className={`toolbar-more-item ${isDraft ? 'is-active' : ''}`}
                  onClick={() => setIsDraft(prev => !prev)}
                >
                  <FileEdit size={14} />
                  <span>{lang === 'pl' ? 'Szkic faktury' : 'Invoice draft'}</span>
                  {isDraft && <Check size={14} style={{ marginLeft: 'auto' }} />}
                </button>
                <button
                  type="button"
                  className={`toolbar-more-item ${isVatMargin ? 'is-active' : ''}`}
                  onClick={() => setIsVatMargin(prev => !prev)}
                >
                  <SlidersHorizontal size={14} />
                  <span>{lang === 'pl' ? 'VAT Marża' : 'VAT Margin'}</span>
                  {isVatMargin && <Check size={14} style={{ marginLeft: 'auto' }} />}
                </button>
                <button
                  type="button"
                  className={`toolbar-more-item ${sendToContractor ? 'is-active' : ''}`}
                  onClick={() => setSendToContractor(prev => !prev)}
                >
                  <Mail size={14} />
                  <span>{lang === 'pl' ? 'Wyślij do kontrahenta' : 'Send to contractor'}</span>
                  {sendToContractor && <Check size={14} style={{ marginLeft: 'auto' }} />}
                </button>
                <div style={{ height: '1px', backgroundColor: 'hsl(var(--border-color) / 0.5)', margin: '0.2rem 0' }} />
                {!isDraft && (
                  <button
                    type="button"
                    className="toolbar-more-item"
                    disabled={isSelfInvoice}
                    onClick={() => handleSaveInvoice(false)}
                    style={{ color: isSelfInvoice ? 'hsl(var(--text-muted))' : 'hsl(var(--accent-primary))', opacity: isSelfInvoice ? 0.5 : 1 }}
                  >
                    <FileText size={14} />
                    <span>{lang === 'pl' ? 'Wystaw bez wysyłki do KSeF' : 'Issue without sending to KSeF'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="toolbar-more-item"
                  onClick={handleBackNavigation}
                  style={{ color: 'hsl(var(--text-secondary))' }}
                >
                  <X size={14} />
                  <span>{lang === 'pl' ? 'Anuluj' : 'Cancel'}</span>
                </button>
              </div>
            </div>
          </div>

          {themeToggle}
        </div>
      </div>

      {/* Correction Details Panel */}
      {isCorrection && (
        <div className="glass-panel no-print" style={{ padding: '1.5rem', borderLeft: '4px solid hsl(var(--accent-warning))', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <h3 style={{ fontSize: '1.15rem', color: 'hsl(var(--accent-warning))', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
             {lang === 'pl' ? 'TRYB KOREKTY FAKTURY (FA_VAT)' : 'INVOICE CORRECTION MODE (FA_VAT)'}
          </h3>
          <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', margin: 0 }}>
            {lang === 'pl' 
              ? 'Wystawiasz korektę do zarejestrowanej faktury. Zgodnie z przepisami KSeF, korekta musi jednoznacznie wskazywać numer faktury pierwotnej oraz jej identyfikator KSeF.'
              : 'You are issuing a corrective invoice for a registered document. Under KSeF regulations, a correction must reference the original invoice number and its KSeF ID.'}
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginTop: '0.5rem' }}>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" style={{ fontSize: '0.78rem' }}>{lang === 'pl' ? 'Korygowana Faktura' : 'Corrected Invoice No.'}</label>
              {invoiceToEdit?.correctedInvoiceNumber || !Array.isArray(invoices) || invoices.filter(i => !i.isCorrection && !String(i.invoiceNumber || '').includes('KOR')).length === 0 ? (
                <input type="text" className="form-input" value={correctedInvoiceNumber} readOnly style={{ opacity: 0.8, cursor: 'not-allowed' }} />
              ) : (
                <select 
                  className="form-input" 
                  value={correctedInvoiceNumber} 
                  onChange={(e) => {
                    const selNum = e.target.value;
                    setCorrectedInvoiceNumber(selNum);
                    const selInv = invoices.find(i => i.invoiceNumber === selNum);
                    if (selInv) {
                      setCorrectedIssueDate(selInv.issueDate || '');
                      setCorrectedKsefId(formatKsefReferenceNumber(selInv, settings) || '');
                      setInvoiceNumber(`${selNum}/KOR`);
                      if (selInv.buyer) {
                        setBuyerName(selInv.buyer.name || '');
                        setBuyerNip(selInv.buyer.nip || '');
                        const parsed = parseAddressComponents(selInv.buyer.street || selInv.buyer.address || '', selInv.buyer.postalCode, selInv.buyer.city, selInv.buyer.country);
                        setBuyerStreet(parsed.street || '');
                        setBuyerPostalCode(parsed.postalCode || '');
                        setBuyerCity(parsed.city || '');
                        setBuyerCountry(parsed.country || (lang === 'pl' ? 'Polska' : 'Poland'));
                        setBuyerEmail(selInv.buyer.email || '');
                      }
                      if (selInv.currency) setCurrency(selInv.currency);
                      if (selInv.paymentMethod) setPaymentMethod(selInv.paymentMethod);
                      if (Array.isArray(selInv.items) && selInv.items.length > 0) {
                        setBeforeItems(selInv.items.map(it => ({ ...it })));
                        setItems(selInv.items.map(it => ({ ...it })));
                      }
                    }
                  }}
                  style={{ fontSize: '0.85rem' }}
                >
                  <option value="">{lang === 'pl' ? '-- Wybierz fakturę do skorygowania --' : '-- Select invoice to correct --'}</option>
                  {invoices
                    .filter(i => !i.isCorrection && !String(i.invoiceNumber || '').includes('KOR'))
                    .map(inv => (
                      <option key={inv.invoiceNumber} value={inv.invoiceNumber}>
                        {inv.invoiceNumber} ({inv.buyer?.name || 'Klient'}) — {inv.summaryPln?.gross || inv.summary?.gross || inv.grossAmount || 0} {inv.currency || 'PLN'}
                      </option>
                    ))}
                </select>
              )}
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" style={{ fontSize: '0.78rem' }}>{lang === 'pl' ? 'KSeF ID Korygowanej Faktury' : 'Corrected Invoice KSeF ID'}</label>
              <input type="text" className="form-input" value={correctedKsefId} readOnly style={{ opacity: 0.8, cursor: 'not-allowed', fontFamily: 'monospace' }} />
            </div>
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label" style={{ fontSize: '0.78rem' }}>
              {lang === 'pl' ? 'Przyczyna korekty (wymagana)' : 'Reason for Correction (Required)'}
            </label>
            <input 
              type="text" 
              className="form-input" 
              placeholder={lang === 'pl' ? 'np. Błąd w ilości towaru / korekta stawki podatku' : 'e.g. Quantity error / tax rate correction'} 
              value={correctionReason} 
              onChange={(e) => setCorrectionReason(e.target.value)}
              required 
            />
          </div>
        </div>
      )}

      {/* INVOICE TEMPLATE AREA */}
      <div className={`glass-panel invoice-print${isDraft ? ' invoice-draft' : ''}${isPrintCompact ? ' print-compact' : ''}`} style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '2rem', border: '1px solid hsl(var(--border-color))', position: 'relative', overflow: 'hidden', background: 'hsl(var(--bg-surface))' }}>
        {/* DRAFT WATERMARK */}
        {isDraft && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 10,
              overflow: 'hidden'
            }}
          >
            <span
              style={{
                fontSize: 'clamp(80px, 18vw, 180px)',
                fontWeight: 900,
                color: 'rgba(255, 50, 50, 0.12)',
                textTransform: 'uppercase',
                letterSpacing: '0.15em',
                transform: 'rotate(-35deg)',
                userSelect: 'none',
                whiteSpace: 'nowrap',
                fontFamily: 'var(--font-heading)',
                lineHeight: 1
              }}
            >
              DRAFT
            </span>
          </div>
        )}
        
        {/* SECTION 1: INVOICE DETAILS & PARTIES */}
        <div 
          className="no-print"
          onClick={() => setOpenSections(prev => ({ ...prev, details: !prev.details }))}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0.65rem 0',
            borderBottom: '1px solid hsla(var(--text-primary) / 0.1)',
            cursor: 'pointer',
            userSelect: 'none'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 700, fontSize: '0.95rem' }}>
            <FileText size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
            <span>{lang === 'pl' ? '1. Dane faktury i kontrahenci' : '1. Invoice details & parties'}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', color: 'hsl(var(--text-secondary))' }}>
            {openSections.details ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </div>
        </div>

        <div className={`invoice-section-details${!openSections.details ? ' section-collapsed-screen' : ''}`} style={{ display: openSections.details ? 'flex' : 'none', flexDirection: 'column', gap: '2rem' }}>
        
        {/* Invoice Header */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '1.5rem' }}>
          {/* Document Type Selector (VAT vs KOR) */}
          <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.25rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', textTransform: 'uppercase' }}>
              {lang === 'pl' ? 'Typ dokumentu:' : 'Document Type:'}
            </span>
            <div style={{ display: 'inline-flex', borderRadius: '6px', overflow: 'hidden', border: '1px solid hsl(var(--border-color))' }}>
              <button
                type="button"
                onClick={() => {
                  if (isCorrection) {
                    setIsCorrection(false);
                    setCorrectedInvoiceNumber('');
                    setCorrectedIssueDate('');
                    setCorrectedKsefId('');
                    setCorrectionReason('');
                    setBeforeItems([]);
                    setInvoiceNumber(generateNextInvoiceNumber(issueDate));
                  }
                }}
                style={{
                  padding: '0.25rem 0.65rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: !isCorrection ? 'hsl(var(--accent-primary))' : 'hsl(var(--bg-canvas))',
                  color: !isCorrection ? '#ffffff' : 'hsl(var(--text-secondary))'
                }}
              >
                {lang === 'pl' ? 'Faktura VAT (F)' : 'VAT Invoice (F)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isCorrection) {
                    setIsCorrection(true);
                    const firstNonCorr = Array.isArray(invoices) ? invoices.find(i => !i.isCorrection && !String(i.invoiceNumber || '').includes('KOR')) : null;
                    if (firstNonCorr) {
                      setCorrectedInvoiceNumber(firstNonCorr.invoiceNumber);
                      setCorrectedIssueDate(firstNonCorr.issueDate || '');
                      setCorrectedKsefId(formatKsefReferenceNumber(firstNonCorr, settings) || '');
                      setInvoiceNumber(`${firstNonCorr.invoiceNumber}/KOR`);
                      if (firstNonCorr.buyer) {
                        const b = firstNonCorr.buyer;
                        setBuyerName(b.name || '');
                        setBuyerNip(b.nip || '');
                        const parsedAddr = parseAddressComponents(
                          b.street || b.address || '',
                          b.postalCode,
                          b.city,
                          b.country
                        );
                        setBuyerStreet(parsedAddr.street || '');
                        setBuyerPostalCode(parsedAddr.postalCode || '');
                        setBuyerCity(parsedAddr.city || '');
                        setBuyerCountry(parsedAddr.country || (lang === 'pl' ? 'Polska' : 'Poland'));
                        setBuyerEmail(b.email || '');
                      }
                      if (firstNonCorr.currency) setCurrency(firstNonCorr.currency);
                      if (firstNonCorr.paymentMethod) setPaymentMethod(firstNonCorr.paymentMethod);
                      if (Array.isArray(firstNonCorr.items) && firstNonCorr.items.length > 0) {
                        setBeforeItems(firstNonCorr.items.map(it => ({ ...it })));
                        setItems(firstNonCorr.items.map(it => ({ ...it })));
                      }
                    } else {
                      setInvoiceNumber(`${invoiceNumber}/KOR`);
                    }
                  }
                }}
                style={{
                  padding: '0.25rem 0.65rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: isCorrection ? '#ea580c' : 'hsl(var(--bg-canvas))',
                  color: isCorrection ? '#ffffff' : 'hsl(var(--text-secondary))'
                }}
              >
                {lang === 'pl' ? 'Korekta (KOR)' : 'Correction (KOR)'}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1.5rem' }}>
            <div>
              <span className="no-print" style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'uppercase' }}>
                {isCorrection ? (lang === 'pl' ? 'Numer Korekty' : 'Correction Number') : t('invoiceNumberLabel', lang)}
              </span>
              <input
                type="text"
                className="form-input no-print"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                style={{ fontSize: '1.5rem', fontWeight: 800, marginTop: '0.25rem', fontFamily: 'var(--font-heading)' }}
              />
              <div className="print-only" style={{ display: 'none', fontSize: '1.75rem', fontWeight: 800 }}>
                {isCorrection ? 'Faktura Korygująca Nr:' : 'Faktura VAT Nr:'} {invoiceNumber}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
            <div className="form-group">
              <label className="form-label">{t('dateIssuance', lang)}</label>
              <input type="date" className="form-input no-print" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
              <div className="print-only" style={{ display: 'none' }}>Data wystawienia: {issueDate}</div>
            </div>
            <div className="form-group">
              <label className="form-label">{t('dateSales', lang)}</label>
              <input type="date" className="form-input no-print" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
              <div className="print-only" style={{ display: 'none' }}>Data sprzedaży: {saleDate}</div>
            </div>
          </div>
          </div>
          {isCorrection && (
            <div style={{ 
              marginTop: '0.5rem', 
              padding: '0.75rem 1rem', 
              border: '1px solid hsl(var(--border-color) / 0.5)', 
              borderRadius: 'var(--radius-sm)', 
              backgroundColor: 'hsla(var(--accent-warning) / 0.05)',
              fontSize: '0.85rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.25rem'
            }}>
              <div>
                <strong>{lang === 'pl' ? 'Dotyczy faktury nr:' : 'Corrects Invoice No:'}</strong> {correctedInvoiceNumber} 
                {correctedKsefId && <span> | <strong>KSeF ID:</strong> <span style={{ fontFamily: 'monospace' }}>{correctedKsefId}</span></span>}
              </div>
              {correctionReason && (
                <div>
                  <strong>{lang === 'pl' ? 'Przyczyna korekty:' : 'Reason for Correction:'}</strong> {correctionReason}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Seller & Buyer details */}
        {(() => {
          const displaySeller = invoiceToEdit?.seller?.name 
            ? {
                companyName: invoiceToEdit.seller.name,
                nip: invoiceToEdit.seller.nip || '',
                street: invoiceToEdit.seller.address || '',
                postalCode: '',
                city: '',
                companyLogo: settings?.companyLogo // still fallback logo
              }
            : settings;
          
          return (
            <div className="seller-buyer-grid">
              <div style={{ display: 'flex', gap: '1.25rem', alignItems: 'flex-start' }}>
                {displaySeller?.companyLogo && (
                  <img 
                    src={displaySeller.companyLogo} 
                    alt="Company Logo" 
                    className="company-logo-img"
                    style={{ 
                      height: '75px', 
                      width: '75px', 
                      objectFit: 'contain', 
                      backgroundColor: 'transparent',
                      flexShrink: 0
                    }} 
                  />
                )}
                <div>
                  <h4 style={{ textTransform: 'uppercase', fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.25rem', marginBottom: '0.75rem' }}>
                    {t('sellerLabel', lang)}
                  </h4>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700 }}>{displaySeller?.companyName || ''}</div>
                  {displaySeller?.nip && (
                    <div style={{ marginTop: '0.25rem' }}>NIP: <strong>{String(displaySeller.nip).replace(/[^0-9]/g, '')}</strong></div>
                  )}
                  <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem', marginTop: '0.25rem' }}>
                    {(() => {
                      const addr = parseAddressComponents(displaySeller?.street || displaySeller?.address, displaySeller?.postalCode, displaySeller?.city, displaySeller?.country);
                      return addr.lines.map((line, idx) => (
                        <div key={idx}>{line}</div>
                      ));
                    })()}
                  </div>
                </div>
              </div>

            {/* Buyer Details */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.25rem', marginBottom: '0.75rem' }}>
                <h4 style={{ textTransform: 'uppercase', fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', margin: 0 }}>
                  {t('buyerLabel', lang)}
                </h4>
                {!isCorrection && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600, color: isB2C ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-secondary))' }}>
                    <input
                      type="checkbox"
                      checked={isB2C}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIsB2C(checked);
                        if (checked) {
                          setSendToKsef(false);
                          setBuyerNip('');
                          setNipError('');
                        }
                      }}
                      style={{ width: '14px', height: '14px', cursor: 'pointer' }}
                    />
                    <span>{lang === 'pl' ? 'Osoba prywatna (B2C)' : 'Private person (B2C)'}</span>
                  </label>
                )}
              </div>

              {!isCorrection && isB2C && (
                <div className="no-print" style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', marginBottom: '0.65rem', padding: '0.4rem 0.65rem', borderRadius: '6px', backgroundColor: 'hsla(var(--accent-info) / 0.1)', border: '1px solid hsla(var(--accent-info) / 0.25)' }}>
                  ℹ️ {lang === 'pl' ? 'Transakcja z konsumentem (B2C): NIP nie jest wymagany, KSeF nie jest obowiązkowy.' : 'Consumer transaction (B2C): Tax ID not required, KSeF not mandatory.'}
                </div>
              )}
            
            {isCorrection ? (
              <div className="no-print" style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.5rem 0.7rem',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'hsla(var(--accent-warning) / 0.1)',
                border: '1px solid hsla(var(--accent-warning) / 0.3)',
                color: 'hsl(var(--accent-warning))',
                fontSize: '0.76rem',
                fontWeight: 600,
                marginBottom: '0.65rem'
              }}>
                <Lock size={13} />
                <span>{lang === 'pl' ? 'Nabywca zablokowany (zgodny z fakturą pierwotną)' : 'Buyer locked to original invoice party'}</span>
              </div>
            ) : (
              <>
            {/* Recurring Partner Selection */}
            <div className="form-group no-print" style={{ marginBottom: '0.75rem' }}>
              <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{t('selectRecurringPartner', lang)}</span>
              </label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <select 
                  className="form-input" 
                  defaultValue="" 
                  onChange={(e) => {
                    const idxStr = e.target.value;
                    if (idxStr === '') return;
                    const partner = uniquePartners[parseInt(idxStr, 10)];
                    if (partner) {
                      setBuyerName(partner.name || '');
                      setBuyerNip(partner.nip || '');
                      
                      const addr = partner.street || partner.address || '';
                      const parsed = parseAddressComponents(addr, partner.postalCode, partner.city, partner.country);
                      
                      setBuyerStreet(parsed.street || '');
                      setBuyerPostalCode(parsed.postalCode || '');
                      setBuyerCity(parsed.city || '');
                      setBuyerCountry(parsed.country || (lang === 'pl' ? 'Polska' : 'Poland'));
                      
                      setBuyerEmail(partner.email || '');

                      if (partner.paymentPeriodDays) {
                        const days = parseInt(partner.paymentPeriodDays, 10) || 14;
                        setDueDate(getWarsawYmdOffset(days));
                      }
                    }
                    e.target.value = ""; // reset dropdown
                  }}
                  style={{ flexGrow: 1, cursor: 'pointer' }}
                >
                  <option value="">{isB2C
                    ? (lang === 'pl' ? '-- Wybierz osobę prywatną --' : '-- Select Private Person --')
                    : (lang === 'pl' ? '-- Wybierz stałego partnera / firmę --' : '-- Select Recurring Partner / Business --')}</option>
                  {uniquePartners
                    .map((p, index) => ({ p, index }))
                    .filter(({ p }) => {
                      const hasNip = Boolean(p.nip && String(p.nip).replace(/[^0-9A-Za-z]/g, '').trim());
                      const isPrivate = Boolean(p.isB2C) || !hasNip;
                      return isB2C ? isPrivate : !isPrivate;
                    })
                    .map(({ p, index }) => (
                      <option key={index} value={index}>{p.name} {p.nip ? `(NIP: ${p.nip})` : ''}</option>
                    ))}
                </select>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setIsAddPartnerModalOpen(true)}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '38px', height: '38px', padding: 0 }}
                  title={lang === 'pl' ? 'Dodaj nowego kontrahenta' : 'Add New Partner'}
                >
                  <Plus size={18} />
                </button>
              </div>
            </div>

            {/* Search Input (B2B only — hidden for Private person B2C) */}
            {!isB2C && (
            <div className="form-group no-print" style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <div style={{ position: 'relative', flexGrow: 1, display: 'flex', alignItems: 'center' }}>
                <Search size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'hsl(var(--text-muted))', pointerEvents: 'none', zIndex: 1 }} />
                <input
                  type="text"
                  className="form-input"
                  placeholder={t('lookupNipPlaceholder', lang)}
                  value={buyerNip}
                  onChange={(e) => {
                    const isDomesticBuyer = !buyerCountry || /^(poland|polska|pl)$/i.test(String(buyerCountry).trim());
                    const nextVal = isDomesticBuyer
                      ? sanitizeDigitsInput(e.target.value, { maxLength: 13, allowSeparators: true, lang, onReject: (msg) => toast.warning(msg) })
                      : e.target.value;
                    setBuyerNip(nextVal);
                  }}
                  onBlur={(e) => {
                    const val = e.target.value.trim();
                    const clean = val.replace(/[^0-9]/g, '');
                    if (clean.length === 10 && validateNIP(clean)) {
                      setBuyerNip(formatNIP(clean));
                      setNipError('');
                    } else {
                      setNipError('');
                    }
                  }}
                  style={{ paddingLeft: '2.5rem', width: '100%', borderColor: nipError ? 'hsl(var(--accent-danger))' : 'inherit' }}
                />
              </div>
              <button className="btn btn-secondary" onClick={() => handleNipSearch(false)} disabled={isSearchingNip} type="button" title="Autofill from database or registry">
                {isSearchingNip ? <Loader size={14} className="spin-animation" /> : t('autofillBtn', lang)}
              </button>
              <button 
                className="btn btn-secondary" 
                onClick={() => handleNipSearch(true)} 
                disabled={isSearchingNip || !isOnline} 
                type="button"
                style={{ 
                  display: 'inline-flex', 
                  alignItems: 'center', 
                  gap: '0.3rem', 
                  fontSize: '0.8rem', 
                  padding: '0.35rem 0.65rem',
                  ...(!isOnline ? { opacity: 0.6, cursor: 'not-allowed', textDecoration: 'line-through' } : {})
                }}
                title={!isOnline ? (lang === 'pl' ? 'Brak połączenia z internetem: pobieranie z GUS wymaga sieci' : 'No internet connection: GUS lookup requires internet') : (lang === 'pl' ? 'Pobierz najnowszy oficjalny adres z rejestru GUS (CEIDG / KRS)' : 'Fetch latest official address directly from live GUS registry')}
              >
                {!isOnline ? <WifiOff size={13} /> : <RefreshCw size={13} className={isSearchingNip ? 'spin-animation' : ''} />}
                <span>{lang === 'pl' ? 'Aktualizuj z GUS' : 'Live GUS'}</span>
              </button>
            </div>
            )}
              </>
            )}
            
            {nipError && <div className="no-print" style={{ fontSize: '0.75rem', color: 'hsl(var(--accent-danger))', marginBottom: '0.5rem' }}>{nipError}</div>}

            {/* Self-invoicing KSeF Warning Banner */}
            {isSelfInvoice && (
              <div className="no-print" style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.65rem',
                padding: '0.75rem 0.9rem',
                borderRadius: '8px',
                backgroundColor: 'hsla(0, 84%, 60%, 0.12)',
                border: '1px solid hsl(var(--accent-danger))',
                color: 'hsl(var(--accent-danger))',
                fontSize: '0.8rem',
                lineHeight: 1.35,
                fontWeight: 600,
                marginBottom: '0.65rem'
              }}>
                <AlertCircle size={17} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <div style={{ fontWeight: 800 }}>{lang === 'pl' ? 'Naruszenie reguł KSeF (Zakaz samofakturowania)' : 'KSeF Rule Violation (Self-invoicing prohibited)'}</div>
                  <div style={{ fontSize: '0.75rem', marginTop: '0.15rem', opacity: 0.9 }}>
                    {lang === 'pl'
                      ? `NIP nabywcy (${formatNIP(buyerNipClean)}) jest tożsamy z NIP-em Twojej firmy (${formatNIP(sellerNipClean)}). KSeF odrzuca takie faktury.`
                      : `Buyer Tax ID (${formatNIP(buyerNipClean)}) is identical to Seller Tax ID (${formatNIP(sellerNipClean)}). KSeF rejects self-invoiced documents.`}
                  </div>
                </div>
              </div>
            )}

            {/* Editable Fields (locked for Korekta except email) */}
            <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {isCorrection && (
                <input type="text" className="form-input" value={buyerNip ? `NIP: ${buyerNip}` : ''} readOnly style={{ opacity: 0.78, cursor: 'not-allowed', fontFamily: 'monospace' }} />
              )}
              <input type="text" className="form-input" placeholder={isB2C ? (lang === 'pl' ? 'Imię i nazwisko' : 'Full Name') : (lang === 'pl' ? 'Nazwa firmy' : 'Company Name')} value={buyerName} onChange={(e) => setBuyerName(e.target.value)} readOnly={isCorrection} style={isCorrection ? { opacity: 0.78, cursor: 'not-allowed' } : undefined} />
              <input type="text" className="form-input" placeholder={lang === 'pl' ? 'Ulica i numer' : 'Street Address'} value={buyerStreet} onChange={(e) => setBuyerStreet(e.target.value)} readOnly={isCorrection} style={isCorrection ? { opacity: 0.78, cursor: 'not-allowed' } : undefined} />
              <div className="form-row">
                <input type="text" className="form-input" placeholder={lang === 'pl' ? 'Kod pocztowy' : 'Code'} value={buyerPostalCode} onChange={(e) => setBuyerPostalCode(e.target.value)} readOnly={isCorrection} style={isCorrection ? { opacity: 0.78, cursor: 'not-allowed' } : undefined} />
                <input type="text" className="form-input" placeholder={lang === 'pl' ? 'Miejscowość' : 'City'} value={buyerCity} onChange={(e) => setBuyerCity(e.target.value)} readOnly={isCorrection} style={isCorrection ? { opacity: 0.78, cursor: 'not-allowed' } : undefined} />
              </div>
              <input type="text" className="form-input" placeholder={lang === 'pl' ? 'Kraj (np. Polska, United Kingdom, Niemcy, USA)' : 'Country (e.g. Poland, United Kingdom, Germany, USA)'} value={buyerCountry} onChange={(e) => setBuyerCountry(e.target.value)} readOnly={isCorrection} style={isCorrection ? { opacity: 0.78, cursor: 'not-allowed' } : undefined} />
              <input type="email" className="form-input" placeholder={lang === 'pl' ? 'Adres e-mail nabywcy (do wysyłki faktur)' : 'Buyer Email (for sending invoices)'} value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} />
            </div>

            {/* Print Output */}
            <div className="print-only" style={{ display: 'none', fontSize: '0.9rem' }}>
              <div style={{ fontWeight: 700 }}>{buyerName || 'Manual Entry'}</div>
              {buyerNip && <div style={{ marginTop: '0.25rem' }}>NIP: <strong>{String(buyerNip).replace(/[^0-9]/g, '')}</strong></div>}
              <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.9rem', marginTop: '0.25rem' }}>
                {(() => {
                  const addr = parseAddressComponents(buyerStreet, buyerPostalCode, buyerCity, buyerCountry);
                  return addr.lines.map((line, idx) => (
                    <div key={idx}>{line}</div>
                  ));
                })()}
              </div>
              {buyerEmail && <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', marginTop: '0.25rem' }}>Email: {buyerEmail}</div>}
            </div>
          </div>
        </div>
          );
        })()}

        {/* Invoice Line Items */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <h4 style={{ textTransform: 'capitalize', fontSize: '1.05rem', color: 'hsl(var(--text-primary))', margin: 0, fontWeight: 700, fontFamily: 'var(--font-heading)' }}>
              Items
            </h4>
            <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', fontSize: '0.85rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer', fontWeight: calculationMode === 'netto' ? 600 : 400 }}>
                <input 
                  type="radio" 
                  name="calcMode" 
                  value="netto" 
                  checked={calculationMode === 'netto'} 
                  onChange={() => setCalculationMode('netto')} 
                  style={{ accentColor: 'hsl(var(--accent-primary))' }}
                />
                <span>Netto</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer', fontWeight: calculationMode === 'brutto' ? 600 : 400 }}>
                <input 
                  type="radio" 
                  name="calcMode" 
                  value="brutto" 
                  checked={calculationMode === 'brutto'} 
                  onChange={() => setCalculationMode('brutto')} 
                  style={{ accentColor: 'hsl(var(--accent-primary))' }}
                />
                <span>Brutto</span>
              </label>
            </div>
          </div>

          {/* Smart Foreign Currency VAT Advisor Flag */}
          {currency !== 'PLN' && !dismissedForeignVatAdvisor && (
            <div 
              className="animate__animated animate__fadeIn no-print"
              style={{
                padding: '0.85rem 1.15rem',
                backgroundColor: 'hsla(var(--accent-info) / 0.08)',
                border: '1px solid hsla(var(--accent-info) / 0.35)',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.6rem',
                boxShadow: '0 4px 14px rgba(0, 0, 0, 0.08)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'hsl(var(--accent-info))', fontWeight: 700, fontSize: '0.88rem' }}>
                  <Globe size={16} />
                  <span>
                    {lang === 'pl' ? `Wybrano walutę obcą (${currency}) — Asystent stawek VAT` : `Foreign Currency Selected (${currency}) — VAT Rate Advisor`}
                  </span>
                </div>
                <button 
                  type="button"
                  onClick={() => setDismissedForeignVatAdvisor(true)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'hsl(var(--text-muted))', padding: '0.2rem', display: 'flex', alignItems: 'center' }}
                  title="Dismiss advisor"
                >
                  <X size={14} />
                </button>
              </div>

              <p style={{ margin: 0, fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
                {lang === 'pl' 
                  ? `Przy transakcjach zagranicznych (B2B z USA/UK/UE) zazwyczaj nie nalicza się polskiego VAT 23%. Dla eksportu usług poza UE stosuje się stawkę "np." (nie podlega). Dla kontrahentów z UE stosuje się "np. UE" lub "oo." (odwrotne obciążenie). Jeśli nabywca to polska firma płacąca w ${currency}, zachowaj 23% VAT.`
                  : `For international transactions (B2B export of services to USA/UK/non-EU), services are not subject to Polish VAT ("np."). For EU clients with VAT-UE, apply "np. UE" or "oo." (Reverse charge). If buyer is a Polish entity paying in ${currency}, keep 23% VAT.`
                }
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem', paddingTop: '0.25rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', marginRight: '0.25rem' }}>
                  {lang === 'pl' ? 'Szybkie ustawienie pozycji:' : 'Quick apply to all items:'}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', backgroundColor: 'hsla(var(--accent-info) / 0.15)', borderColor: 'hsla(var(--accent-info) / 0.4)', color: 'hsl(var(--accent-info))', fontWeight: 600 }}
                  onClick={() => handleApplyVatToAllItems('n/a', false)}
                >
                  {lang === 'pl' ? 'Stawka "np." (Eksport poza UE / USA / UK)' : 'Apply "np." (Non-EU / USA / UK Export)'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', backgroundColor: 'hsla(var(--accent-warning) / 0.15)', borderColor: 'hsla(var(--accent-warning) / 0.4)', color: 'hsl(var(--accent-warning))', fontWeight: 600 }}
                  onClick={() => handleApplyVatToAllItems('reverse charge', true)}
                >
                  {lang === 'pl' ? 'Stawka "oo." / Odwrotne Obciążenie (UE B2B)' : 'Apply "oo." / Reverse Charge (EU B2B)'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', backgroundColor: 'hsla(var(--accent-success) / 0.15)', borderColor: 'hsla(var(--accent-success) / 0.4)', color: 'hsl(var(--accent-success))', fontWeight: 600 }}
                  onClick={() => handleApplyVatToAllItems('0% EX', false)}
                >
                  {lang === 'pl' ? 'Stawka "0% EX" (Towary eksport)' : 'Apply "0% EX" (Export Goods)'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', opacity: 0.8 }}
                  onClick={() => setDismissedForeignVatAdvisor(true)}
                >
                  {lang === 'pl' ? 'Zachowaj obecne stawki' : 'Keep current rates'}
                </button>
              </div>
            </div>
          )}
          
        </div>
        </div>

        {/* SECTION 2: LINE ITEMS */}
        <div 
          className="no-print"
          onClick={() => setOpenSections(prev => ({ ...prev, items: !prev.items }))}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0.65rem 0',
            borderBottom: '1px solid hsla(var(--text-primary) / 0.1)',
            cursor: 'pointer',
            userSelect: 'none',
            marginTop: '0.5rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 700, fontSize: '0.95rem' }}>
            <ListOrdered size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
            <span>{lang === 'pl' ? '2. Pozycje faktury' : '2. Line items'}</span>
            <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'hsl(var(--text-secondary))' }}>({items.length})</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', color: 'hsl(var(--text-secondary))' }}>
            {openSections.items ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </div>
        </div>

        <div className={`invoice-section-items${!openSections.items ? ' section-collapsed-screen' : ''}`} style={{ display: openSections.items ? 'flex' : 'none', flexDirection: 'column', gap: '0.75rem' }}>
          {/* Advanced fields toggle */}
          <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.2rem' }}>
            <button
              type="button"
              onClick={() => setShowAdvancedLineFields(prev => !prev)}
              className="btn btn-secondary"
              style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <SlidersHorizontal size={13} />
              <span>
                {showAdvancedLineFields 
                  ? (lang === 'pl' ? 'Ukryj pola zaawansowane (PKWiU, Rabat, GTU, Procedura)' : 'Hide advanced fields (PKWiU, Discount, GTU, Procedure)')
                  : (lang === 'pl' ? 'Pokaż pola zaawansowane (PKWiU, Rabat, GTU, Procedura)' : 'Show advanced fields (PKWiU, Discount, GTU, Procedure)')
                }
              </span>
            </button>
          </div>
          
          <div className="table-container" style={{ overflowX: 'auto' }}>
            <table className="invoice-items-table" style={{ width: '100%', minWidth: showAdvancedLineFields ? '980px' : '720px', borderCollapse: 'collapse', fontSize: '11px' }}>
              <thead>
                <tr style={{ borderTop: '1px solid hsla(var(--border-color) / 0.6)', borderBottom: '1px solid hsla(var(--border-color) / 0.8)' }}>
                  <th style={{ width: '28px', padding: '0.4rem 0.25rem', textAlign: 'center', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>No.</th>
                  <th style={{ minWidth: '180px', padding: '0.4rem 0.4rem', textAlign: 'left', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>Name of the goods/service</th>
                  {showAdvancedLineFields && (
                    <th style={{ width: '74px', padding: '0.4rem 0.25rem', textAlign: 'left', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>
                      <InfoTooltip term="pkwiu" lang={lang}>
                        PKWiU
                      </InfoTooltip>
                    </th>
                  )}
                  <th style={{ width: '54px', padding: '0.4rem 0.25rem', textAlign: 'center', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>Quantity</th>
                  <th style={{ width: '66px', padding: '0.4rem 0.25rem', textAlign: 'left', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>
                    <InfoTooltip term="jm" lang={lang}>
                      Unit / J.m.
                    </InfoTooltip>
                  </th>
                  <th style={{ width: '80px', padding: '0.4rem 0.25rem', textAlign: 'right', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>
                    {calculationMode === 'brutto' ? 'Gross unit price' : 'Net unit price'}
                  </th>
                  {showAdvancedLineFields && (
                    <th style={{ width: '52px', padding: '0.4rem 0.25rem', textAlign: 'center', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>
                      <InfoTooltip term="discount" lang={lang}>
                        Discount
                      </InfoTooltip>
                    </th>
                  )}
                  <th style={{ width: '70px', padding: '0.4rem 0.25rem', textAlign: 'left', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>VAT Rate</th>
                  {showAdvancedLineFields && (
                    <th style={{ width: '60px', padding: '0.4rem 0.25rem', textAlign: 'right', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>
                      {calculationMode === 'brutto' ? 'Net unit price' : 'Gross unit price'}
                    </th>
                  )}
                  <th style={{ width: '60px', padding: '0.4rem 0.25rem', textAlign: 'right', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>Net value</th>
                  <th style={{ width: '60px', padding: '0.4rem 0.25rem', textAlign: 'right', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>VAT value</th>
                  <th style={{ width: '65px', padding: '0.4rem 0.25rem', textAlign: 'right', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>Gross value</th>
                  {showAdvancedLineFields && (
                    <th style={{ width: '78px', padding: '0.4rem 0.25rem', textAlign: 'left', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>GTU</th>
                  )}
                  {showAdvancedLineFields && (
                    <th style={{ width: '92px', padding: '0.4rem 0.25rem', textAlign: 'left', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>Procedure</th>
                  )}
                  {showAdvancedLineFields && (
                    <th className="no-print" style={{ width: '32px', padding: '0.4rem 0.25rem', textAlign: 'center', color: 'hsl(var(--text-secondary))', fontWeight: 600, textTransform: 'none', letterSpacing: 'normal', verticalAlign: 'middle' }}>Stocks</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const vals = getLineVal(item);
                  return (
                    <tr key={idx} className="invoice-item-row" style={{ borderBottom: '1px solid hsla(var(--border-color) / 0.4)' }}>
                      <td style={{ textAlign: 'center', color: 'hsl(var(--text-secondary))', padding: '0.4rem 0.25rem', verticalAlign: 'middle' }}>
                        {idx + 1}
                      </td>
                      <td style={{ padding: '0.35rem 0.4rem', verticalAlign: 'middle' }}>
                        <div className="item-name-cell-wrapper" style={{ position: 'relative', width: '100%' }}>
                          <textarea
                            className="form-input no-print invoice-table-input"
                            value={item.name}
                            onChange={(e) => {
                              const val = e.target.value;
                              handleItemChange(idx, 'name', val);
                              handleOpenItemDropdown(idx, e);
                              if (val.trim().length < 3 && aiFeedback[idx]) {
                                setAiFeedback(prev => {
                                  const next = { ...prev };
                                  delete next[idx];
                                  return next;
                                });
                              }
                            }}
                            onBlur={() => {
                              if (item.name && item.name.trim().length >= 3) {
                                handleAutoCheckWording(idx, item.name);
                              }
                            }}
                            onFocus={(e) => handleOpenItemDropdown(idx, e)}
                            onClick={(e) => handleOpenItemDropdown(idx, e)}
                            placeholder={lang === 'pl' ? 'Wybierz z listy lub wpisz ręcznie' : 'Select from the list or enter manually'}
                            rows={1}
                            style={{
                              height: '34px',
                              minHeight: '34px',
                              maxHeight: '34px',
                              resize: 'none',
                              overflowY: 'auto',
                              fontSize: '11px',
                              padding: '0.35rem 0.45rem',
                              lineHeight: '1.3',
                              width: '100%',
                              boxSizing: 'border-box'
                            }}
                          />
                          <span className="print-only" style={{ display: 'none', fontWeight: 600, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{item.name}</span>

                          {/* AI Wording Assistant - silent in background, only renders alert/suggestion if needed */}
                          {aiFeedback[idx] && !aiFeedback[idx].dismissed && (
                            <div className="no-print" style={{ marginTop: '0.2rem', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <div
                                style={{
                                  padding: '0.35rem 0.5rem',
                                  borderRadius: '4px',
                                  fontSize: '0.72rem',
                                  lineHeight: '1.3',
                                  border: aiFeedback[idx].isCompatible
                                    ? '1px solid hsl(var(--accent-primary) / 0.35)'
                                    : '1px solid hsl(var(--accent-warning) / 0.35)',
                                  backgroundColor: aiFeedback[idx].isCompatible
                                    ? 'hsla(var(--accent-primary) / 0.08)'
                                    : 'hsla(var(--accent-warning) / 0.08)',
                                  color: aiFeedback[idx].isCompatible
                                    ? 'hsl(var(--accent-primary))'
                                    : 'hsl(var(--accent-warning))'
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.3rem', marginBottom: '0.2rem' }}>
                                  <strong>{aiFeedback[idx].isCompatible ? (lang === 'pl' ? 'Sugestia opisu PKD' : 'PKD Wording Suggestion') : (lang === 'pl' ? 'Uwaga do opisu' : 'Wording Alert')}</strong>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                    {aiFeedback[idx].matchedPkd && (
                                      <span style={{ fontSize: '0.68rem', opacity: 0.9, backgroundColor: 'hsla(var(--text-primary) / 0.06)', padding: '0.1rem 0.35rem', borderRadius: '3px' }}>
                                        PKD: {aiFeedback[idx].matchedPkd}
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (latestFeedbackRef.current[idx]) {
                                          latestFeedbackRef.current[idx] = { ...latestFeedbackRef.current[idx], dismissed: true };
                                        }
                                        setAiFeedback(prev => ({
                                          ...prev,
                                          [idx]: { ...prev[idx], dismissed: true }
                                        }));
                                      }}
                                      title={lang === 'pl' ? 'Ignoruj sugestię i kontynuuj' : 'Ignore suggestion and proceed'}
                                      style={{
                                        background: 'transparent',
                                        border: 'none',
                                        padding: '0.1rem',
                                        cursor: 'pointer',
                                        color: 'inherit',
                                        opacity: 0.75,
                                        display: 'inline-flex',
                                        alignItems: 'center'
                                      }}
                                    >
                                      <X size={13} />
                                    </button>
                                  </div>
                                </div>
                                <div>{aiFeedback[idx].feedback}</div>
                                {aiFeedback[idx].isCompatible !== false && aiFeedback[idx].optimizedName && aiFeedback[idx].optimizedName.trim() !== (item.name || '').trim() && (
                                  <div
                                    style={{
                                      marginTop: '0.35rem',
                                      padding: '0.3rem 0.45rem',
                                      borderRadius: '4px',
                                      backgroundColor: 'hsla(var(--bg-primary) / 0.55)',
                                      border: '1px solid hsla(var(--border-color) / 0.5)',
                                      color: 'hsl(var(--text-primary))',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: '0.5rem'
                                    }}
                                  >
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                      <span style={{ fontSize: '0.66rem', color: 'hsl(var(--text-muted))', display: 'block' }}>
                                        {lang === 'pl' ? 'Sugerowana nazwa:' : 'Suggested wording:'}
                                      </span>
                                      <span style={{ fontWeight: 600, wordBreak: 'break-word' }}>
                                        {aiFeedback[idx].optimizedName}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextName = aiFeedback[idx].optimizedName;
                                        handleItemChange(idx, 'name', nextName);
                                        checkedTextRef.current[idx] = nextName.trim();
                                        delete latestFeedbackRef.current[idx];
                                        setAiFeedback(prev => {
                                          const next = { ...prev };
                                          delete next[idx];
                                          return next;
                                        });
                                      }}
                                      style={{
                                        flexShrink: 0,
                                        padding: '0.2rem 0.5rem',
                                        fontSize: '0.68rem',
                                        fontWeight: 600,
                                        borderRadius: '4px',
                                        border: '1px solid hsl(var(--accent-primary) / 0.5)',
                                        backgroundColor: 'hsla(var(--accent-primary) / 0.15)',
                                        color: 'hsl(var(--accent-primary))',
                                        cursor: 'pointer'
                                      }}
                                    >
                                      {lang === 'pl' ? 'Zastosuj' : 'Apply'}
                                    </button>
                                  </div>
                                )}
                                {(aiFeedback[idx].applicableRyczaltRate || aiFeedback[idx].gtuRequirement) && (
                                  <div style={{ marginTop: '0.25rem', fontSize: '0.68rem', display: 'flex', gap: '0.75rem', opacity: 0.9 }}>
                                    {aiFeedback[idx].applicableRyczaltRate && <span>Stawka: <strong>{aiFeedback[idx].applicableRyczaltRate}</strong></span>}
                                    {aiFeedback[idx].gtuRequirement && <span>JPK GTU: <strong>{aiFeedback[idx].gtuRequirement}</strong></span>}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </td>
                      {showAdvancedLineFields && (
                        <td style={{ padding: '0.35rem 0.25rem', verticalAlign: 'middle' }}>
                          <input
                            type="text"
                            className="form-input no-print invoice-table-input"
                            placeholder="PKWiU"
                            value={item.pkwiu || ''}
                            onChange={(e) => handleItemChange(idx, 'pkwiu', e.target.value)}
                            style={{ width: '74px', height: '34px', fontSize: '11px', padding: '0.2rem 0.35rem', boxSizing: 'border-box' }}
                          />
                          <span className="print-only" style={{ display: 'none' }}>{item.pkwiu || '—'}</span>
                        </td>
                      )}
                      <td style={{ padding: '0.35rem 0.25rem', textAlign: 'center', verticalAlign: 'middle' }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="form-input no-print invoice-table-input"
                          value={item.qty}
                          onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: Boolean(isCorrection), lang, onReject: (msg) => toast.warning(msg) })}
                          onChange={(e) => handleItemChange(idx, 'qty', e.target.value)}
                          style={{ width: '54px', height: '34px', fontSize: '11px', padding: '0.2rem 0.25rem', textAlign: 'center', boxSizing: 'border-box' }}
                        />
                        <span className="print-only" style={{ display: 'none' }}>{item.qty}</span>
                      </td>
                      <td style={{ padding: '0.35rem 0.25rem', verticalAlign: 'middle' }}>
                        <select 
                          className="form-input no-print invoice-table-input" 
                          value={item.unit || 'pcs'} 
                          onChange={(e) => handleItemChange(idx, 'unit', e.target.value)}
                          style={{ width: '66px', height: '34px', fontSize: '11px', padding: '0.2rem 0.35rem', boxSizing: 'border-box' }}
                        >
                          <option value="pcs">{lang === 'pl' ? 'szt.' : 'pcs'}</option>
                          <option value="hrs">{lang === 'pl' ? 'godz.' : 'hrs'}</option>
                          <option value="service">{lang === 'pl' ? 'usł.' : 'service'}</option>
                          <option value="kpl">{lang === 'pl' ? 'kpl' : 'set'}</option>
                          <option value="m2">m²</option>
                          <option value="kg">kg</option>
                          <option value="km">km</option>
                        </select>
                        <span className="print-only" style={{ display: 'none' }}>{item.unit}</span>
                      </td>
                      <td style={{ padding: '0.35rem 0.25rem', textAlign: 'right', verticalAlign: 'middle' }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="form-input no-print invoice-table-input"
                          placeholder="0"
                          value={item.netPrice !== undefined ? item.netPrice : ''}
                          onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: Boolean(isCorrection), lang, onReject: (msg) => toast.warning(msg) })}
                          onChange={(e) => handleItemChange(idx, 'netPrice', e.target.value)}
                          style={{ width: '80px', height: '34px', fontSize: '11px', padding: '0.2rem 0.35rem', textAlign: 'right', boxSizing: 'border-box' }}
                        />
                        <span className="print-only" style={{ display: 'none' }}>{new Intl.NumberFormat('pl-PL').format(item.netPrice)}</span>
                      </td>
                      {showAdvancedLineFields && (
                        <td style={{ padding: '0.35rem 0.25rem', textAlign: 'center', verticalAlign: 'middle' }}>
                          <input
                            type="text"
                            inputMode="decimal"
                            className="form-input no-print invoice-table-input"
                            placeholder="0"
                            value={item.discount !== undefined ? item.discount : 0}
                            onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang, onReject: (msg) => toast.warning(msg) })}
                            onChange={(e) => handleItemChange(idx, 'discount', e.target.value)}
                            style={{ width: '50px', height: '34px', fontSize: '11px', padding: '0.2rem 0.25rem', textAlign: 'center', boxSizing: 'border-box' }}
                          />
                          <span className="print-only" style={{ display: 'none' }}>{item.discount ? `${item.discount}%` : '0%'}</span>
                        </td>
                      )}
                      <td style={{ padding: '0.35rem 0.25rem', verticalAlign: 'middle' }}>
                        <select 
                          className="form-input no-print invoice-table-input" 
                          value={item.vatRate || '23%'} 
                          onChange={(e) => handleItemChange(idx, 'vatRate', e.target.value)}
                          style={{ width: '70px', height: '34px', fontSize: '11px', padding: '0.2rem 0.35rem', boxSizing: 'border-box' }}
                        >
                          <option value="23%">23%</option>
                          <option value="8%">8%</option>
                          <option value="7%">7%</option>
                          <option value="5%">5%</option>
                          <option value="0%">0%</option>
                          <option value="0% WDT">0% WDT</option>
                          <option value="0% EX">0% EX</option>
                          <option value="exempt">zw</option>
                          <option value="n/a">np.</option>
                          <option value="n/a UE">np. UE</option>
                          <option value="reverse charge">oo.</option>
                        </select>
                        <span className="print-only" style={{ display: 'none' }}>{item.vatRate}</span>
                      </td>
                      {showAdvancedLineFields && (
                        <td style={{ padding: '0.35rem 0.25rem', textAlign: 'right', fontWeight: 600, color: 'hsl(var(--text-primary))', verticalAlign: 'middle' }}>
                          {new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(vals.secondaryUnitPrice || vals.grossUnitPrice || 0)}
                        </td>
                      )}
                      <td style={{ padding: '0.35rem 0.25rem', textAlign: 'right', fontWeight: 600, color: 'hsl(var(--text-primary))', verticalAlign: 'middle' }}>
                        {new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(vals.net)}
                      </td>
                      <td style={{ padding: '0.35rem 0.25rem', textAlign: 'right', fontWeight: 600, color: 'hsl(var(--text-primary))', verticalAlign: 'middle' }}>
                        {new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(vals.vat)}
                      </td>
                      <td style={{ padding: '0.35rem 0.25rem', textAlign: 'right', fontWeight: 700, color: 'hsl(var(--text-primary))', verticalAlign: 'middle' }}>
                        {new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(vals.gross)}
                      </td>
                      {showAdvancedLineFields && (
                        <td style={{ padding: '0.35rem 0.25rem', verticalAlign: 'middle' }}>
                          <select 
                            className="form-input no-print invoice-table-input" 
                            value={item.gtu || ''} 
                            onChange={(e) => handleItemChange(idx, 'gtu', e.target.value)}
                            style={{ width: '78px', height: '34px', fontSize: '11px', padding: '0.2rem 0.25rem', boxSizing: 'border-box' }}
                          >
                            <option value="">GTU</option>
                            <option value="GTU_01">GTU_01</option>
                            <option value="GTU_02">GTU_02</option>
                            <option value="GTU_03">GTU_03</option>
                            <option value="GTU_04">GTU_04</option>
                            <option value="GTU_05">GTU_05</option>
                            <option value="GTU_06">GTU_06</option>
                            <option value="GTU_07">GTU_07</option>
                            <option value="GTU_08">GTU_08</option>
                            <option value="GTU_09">GTU_09</option>
                            <option value="GTU_10">GTU_10</option>
                            <option value="GTU_11">GTU_11</option>
                            <option value="GTU_12">GTU_12</option>
                            <option value="GTU_13">GTU_13</option>
                          </select>
                        </td>
                      )}
                      {showAdvancedLineFields && (
                        <td style={{ padding: '0.35rem 0.25rem', verticalAlign: 'middle' }}>
                          <select 
                            className="form-input no-print invoice-table-input" 
                            value={item.procedure || ''} 
                            onChange={(e) => handleItemChange(idx, 'procedure', e.target.value)}
                            style={{ width: '92px', height: '34px', fontSize: '11px', padding: '0.2rem 0.25rem', boxSizing: 'border-box' }}
                          >
                            <option value="">Procedure</option>
                            <option value="WSTO_EE">WSTO_EE</option>
                            <option value="IED">IED</option>
                            <option value="TT_D">TT_D</option>
                            <option value="B_SPV">B_SPV</option>
                            <option value="B_SPV_DOSTAWA">B_SPV_DOSTAWA</option>
                            <option value="B_MPV_PROWIZJA">B_MPV_PROWIZJA</option>
                            <option value="MPP">MPP</option>
                          </select>
                        </td>
                      )}
                      <td className="no-print" style={{ textAlign: 'center', padding: '0.35rem 0.25rem', verticalAlign: 'middle' }}>
                        <button 
                          type="button"
                          className="btn btn-secondary" 
                          style={{ padding: '0.2rem', border: 'none', background: 'transparent' }} 
                          onClick={() => removeItemRow(idx)} 
                          disabled={items.length === 1}
                          title="Delete line"
                        >
                          <Trash2 size={13} style={{ color: 'hsl(var(--accent-danger))' }} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
            <button type="button" className="btn btn-secondary no-print" style={{ padding: '0.4rem 0.8rem', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }} onClick={addItemRow}>
              <Plus size={14} /> {t('addLineItem', lang)}
            </button>
            <div style={{ fontSize: '0.9rem', color: 'hsl(var(--text-secondary))', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span>Sum</span>
              <strong style={{ fontSize: '1.05rem', color: 'hsl(var(--text-primary))' }}>
                {new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(invoiceSummary.gross)} {currency || 'PLN'}
              </strong>
            </div>
          </div>
        </div>

        {/* Portal-rendered floating suggestions dropdown (never clipped by table overflow) */}
        {activeItemDropdownIdx !== null && createPortal(
          <div 
            className="no-print custom-scrollbar item-suggestions-portal-dropdown"
            style={{
              position: 'absolute',
              top: `${dropdownPosition.top}px`,
              left: `${dropdownPosition.left}px`,
              width: `${dropdownPosition.width}px`,
              maxHeight: '280px',
              overflowY: 'auto',
              backgroundColor: 'hsl(var(--bg-surface))',
              border: '1px solid hsl(var(--border-color))',
              borderRadius: 'var(--radius-sm)',
              boxShadow: '0 12px 30px -4px rgba(0,0,0,0.45), 0 8px 10px -4px rgba(0,0,0,0.3)',
              zIndex: 99999,
              padding: '0.35rem 0'
            }}
          >
            <div style={{ padding: '0.35rem 0.75rem', fontSize: '10px', textTransform: 'none', letterSpacing: 'normal', color: 'hsl(var(--text-muted))', borderBottom: '1px solid hsl(var(--border-color) / 0.3)' }}>
              {lang === 'pl' ? 'Wybierz z listy lub wpisz nowy opis' : 'Select previous item or enter manually'}
            </div>
            {(() => {
              const currentItemText = items[activeItemDropdownIdx]?.name || '';
              const filtered = previouslyUsedItems.filter(prevItem => 
                !currentItemText || prevItem.name.toLowerCase().includes(currentItemText.toLowerCase())
              );

              if (filtered.length === 0) {
                return (
                  <div style={{ padding: '0.85rem', fontSize: '11px', color: 'hsl(var(--text-muted))', textAlign: 'center' }}>
                    {lang === 'pl' ? 'Wpisz własny opis pozycji' : 'Type to add custom item description'}
                  </div>
                );
              }

              return filtered.map((prevItem, pIdx) => (
                <div
                  key={pIdx}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectPreviousItem(activeItemDropdownIdx, prevItem);
                  }}
                  style={{
                    padding: '0.55rem 0.75rem',
                    fontSize: '11px',
                    lineHeight: '1.4',
                    cursor: 'pointer',
                    borderBottom: '1px solid hsl(var(--border-color) / 0.3)',
                    transition: 'background 0.15s ease',
                    color: 'hsl(var(--text-primary))'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'hsla(var(--accent-primary) / 0.12)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <div style={{ fontWeight: 500 }}>{prevItem.name}</div>
                  {(prevItem.pkwiu || prevItem.vatRate) && (
                    <div style={{ fontSize: '10px', color: 'hsl(var(--text-muted))', marginTop: '2px' }}>
                      {prevItem.pkwiu && <span>PKWiU: {prevItem.pkwiu} • </span>}
                      <span>VAT: {prevItem.vatRate}</span>
                      {prevItem.netPrice > 0 && <span> • Cena: {prevItem.netPrice} PLN</span>}
                    </div>
                  )}
                </div>
              ));
            })()}
          </div>,
          document.body
        )}

        {/* SECTION 3: PAYMENT & BANK ACCOUNT */}
        <div 
          className="no-print"
          onClick={() => setOpenSections(prev => ({ ...prev, payment: !prev.payment }))}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0.65rem 0',
            borderBottom: '1px solid hsla(var(--text-primary) / 0.1)',
            cursor: 'pointer',
            userSelect: 'none',
            marginTop: '0.5rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 700, fontSize: '0.95rem' }}>
            <CreditCard size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
            <span>{lang === 'pl' ? '3. Płatność i rachunek bankowy' : '3. Payment & bank account'}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', color: 'hsl(var(--text-secondary))' }}>
            {openSections.payment ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </div>
        </div>

        <div className={`invoice-section-payment${!openSections.payment ? ' section-collapsed-screen' : ''}`} style={{ display: openSections.payment ? 'flex' : 'none', flexDirection: 'column', gap: '1rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '1rem' }}>
          <div className="form-row no-print">
            <div className="form-group">
              <label className="form-label">{t('currencyLabel', lang)}</label>
              <select className="form-input" value={currency} onChange={(e) => handleCurrencyChange(e.target.value)}>
                <option value="PLN">PLN (Złoty)</option>
                <option value="EUR">EUR (Euro)</option>
                <option value="USD">USD (Dollar)</option>
                <option value="GBP">GBP (Pound)</option>
                <option value="CHF">CHF (Frank)</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">{t('paymentMethodLabel', lang)}</label>
              <select className="form-input" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                <option value="transfer">{t('bankTransferLabel', lang)}</option>
                <option value="cash">{t('cashLabel', lang)}</option>
                <option value="card">{t('cardLabel', lang)}</option>
              </select>
            </div>
          </div>

          <div className="form-group no-print">
            <label className="form-label">{t('dueDateTerm', lang)}</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem' }}>
              <button type="button" className="btn btn-secondary" style={{ padding: '0.35rem 0.5rem', fontSize: '0.75rem' }} onClick={() => handlePaymentTerm(0)}>{lang === 'pl' ? 'Dziś' : 'Today'}</button>
              <button type="button" className="btn btn-secondary" style={{ padding: '0.35rem 0.5rem', fontSize: '0.75rem' }} onClick={() => handlePaymentTerm(7)}>7 {lang === 'pl' ? 'dni' : 'days'}</button>
              <button type="button" className="btn btn-secondary" style={{ padding: '0.35rem 0.5rem', fontSize: '0.75rem' }} onClick={() => handlePaymentTerm(14)}>14 {lang === 'pl' ? 'dni' : 'days'}</button>
              <button type="button" className="btn btn-secondary" style={{ padding: '0.35rem 0.5rem', fontSize: '0.75rem' }} onClick={() => handlePaymentTerm(21)}>21 {lang === 'pl' ? 'dni' : 'days'}</button>
              <button type="button" className="btn btn-secondary" style={{ padding: '0.35rem 0.5rem', fontSize: '0.75rem' }} onClick={() => handlePaymentTerm(30)}>30 {lang === 'pl' ? 'dni' : 'days'}</button>
            </div>
          </div>

          <div className="form-group no-print">
            <label className="form-label">{t('dueDateLabel', lang)}</label>
            <input type="date" className="form-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>

          <div className="form-group no-print" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <input type="checkbox" id="isPaid" checked={isPaid} onChange={(e) => setIsPaid(e.target.checked)} style={{ width: '16px', height: '16px' }} />
            <label htmlFor="isPaid" style={{ fontSize: '0.9rem', fontWeight: 600 }}>{t('markPaidLabel', lang)}</label>
          </div>

          {/* Bank details & print specifications */}
          <div style={{ fontSize: '0.9rem', lineHeight: '1.4' }}>
            {(() => {
              const methodMap = { transfer: t('bankTransferLabel', lang), cash: t('cashLabel', lang), card: t('cardLabel', lang) };
              const accounts = settings?.bankAccounts || [];
              const acct = accounts[selectedBankIdx] || null;
              let rawIban = acct ? acct.iban : (settings?.bankAccount || '');
              if (typeof rawIban === 'string' && (rawIban.includes('e+') || rawIban.includes('E+'))) {
                rawIban = settings?.bankAccount || '';
              }
              const ibanVal = formatIBAN(rawIban) || rawIban;
              const bankNameVal = acct ? acct.bankName : (settings?.bankName || '');
              const swiftVal = acct ? acct.swift : (settings?.swift || '');
              return (
                <>
                  <div>{t('paymentMethodLabel', lang)}: <strong>{methodMap[paymentMethod] || paymentMethod}</strong></div>
                  <div>{t('dueDateLabel', lang)}: <strong>{dueDate}</strong></div>
                  <div>{t('paymentStatusLabel', lang)}: <strong>{isPaid ? t('paidLabel', lang) : t('pendingLabel', lang)}</strong></div>
                  {accounts.length >= 1 && (
                    <div className="no-print" style={{ marginTop: '0.5rem' }}>
                      <label className="form-label" style={{ fontSize: '0.8rem' }}>{t('selectBankAccount', lang)}</label>
                      <select
                        className="form-input"
                        style={{ fontSize: '0.85rem' }}
                        value={selectedBankIdx}
                        onChange={e => setSelectedBankIdx(Number(e.target.value))}
                      >
                        {accounts.map((a, i) => (
                          <option key={i} value={i}>{a.nickname || `Konto ${i + 1}`} – {a.iban}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div style={{ marginTop: '0.5rem' }}>
                    {bankNameVal && <>{t('bankLabel', lang)}: <strong>{bankNameVal}</strong><br /></>}
                    {t('bankAccountLabel', lang)}:<br />
                    <strong style={{ fontSize: '1rem', letterSpacing: '0.02em' }}>{ibanVal}</strong>
                    {swiftVal && <div>SWIFT/BIC: <strong>{swiftVal}</strong></div>}
                  </div>
                </>
              );
            })()}
          </div>
        </div>

        {/* SECTION 4: NOTES & RECURRING SETTINGS */}
        <div 
          className="no-print"
          onClick={() => setOpenSections(prev => ({ ...prev, notes: !prev.notes }))}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0.65rem 0',
            borderBottom: '1px solid hsla(var(--text-primary) / 0.1)',
            cursor: 'pointer',
            userSelect: 'none',
            marginTop: '0.5rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 700, fontSize: '0.95rem' }}>
            <FileEdit size={16} style={{ color: 'hsl(var(--accent-primary))' }} />
            <span>{lang === 'pl' ? '4. Uwagi i ustawienia cykliczne' : '4. Notes & recurring settings'}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', color: 'hsl(var(--text-secondary))' }}>
            {openSections.notes ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </div>
        </div>

        <div className={`invoice-section-notes${!openSections.notes ? ' section-collapsed-screen' : ''}`} style={{ display: openSections.notes ? 'flex' : 'none', flexDirection: 'column', gap: '1rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '1rem' }}>
          {/* Cyclic / Recurring & Fixed Asset Disposal Options (Side-by-side cards) */}
          <div className="no-print" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '0.75rem', alignItems: 'start' }}>
            <div style={{
              padding: '0.85rem 1rem',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: isRecurring ? 'hsla(var(--accent-primary) / 0.08)' : 'hsl(var(--bg-panel))',
              border: isRecurring ? '1px solid hsl(var(--accent-primary) / 0.4)' : '1px solid hsl(var(--border-color))'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', marginBottom: isRecurring ? '0.75rem' : 0 }}>
                <input
                  type="checkbox"
                  id="isRecurring"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  style={{ width: '16px', height: '16px', cursor: 'pointer', flexShrink: 0 }}
                />
                <label htmlFor="isRecurring" style={{ fontSize: '0.88rem', fontWeight: 700, color: isRecurring ? 'hsl(var(--accent-primary))' : 'inherit', cursor: 'pointer' }}>
                  {lang === 'pl' ? 'Faktura Cykliczna (Automatyczne wystawianie co miesiąc)' : 'Cyclic / Recurring Invoice (Auto-generate each month)'}
                </label>
              </div>

              {isRecurring && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <label style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                      {lang === 'pl' ? 'Dzień miesiąca wystawienia:' : 'Day of month to issue:'}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      className="form-input"
                      value={recurringDayOfMonth}
                      onKeyDown={(e) => guardNumericKeyDown(e, { allowDecimal: false, allowNegative: false, lang, onReject: (msg) => toast.warning(msg) })}
                      onChange={(e) => {
                        const d = sanitizeDigitsInput(e.target.value, { maxLength: 2, lang, onReject: (msg) => toast.warning(msg) });
                        setRecurringDayOfMonth(Math.max(1, Math.min(31, parseInt(d, 10) || 1)));
                      }}
                      style={{ width: '80px', textAlign: 'center', padding: '0.35rem' }}
                    />
                    <span style={{ fontSize: '0.78rem', color: 'hsl(var(--text-muted))' }}>
                      ({lang === 'pl' ? `Wystawiana każdego ${recurringDayOfMonth}. dnia miesiąca` : `Issued on day ${recurringDayOfMonth} each month`})
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <input
                      type="checkbox"
                      id="recurringAutoEmail"
                      checked={recurringAutoEmail}
                      onChange={(e) => setRecurringAutoEmail(e.target.checked)}
                      style={{ width: '15px', height: '15px', cursor: 'pointer' }}
                    />
                    <label htmlFor="recurringAutoEmail" style={{ fontSize: '0.84rem', cursor: 'pointer' }}>
                       {lang === 'pl' ? 'Automatycznie wyślij e-mail z fakturą do klienta w dniu wystawienia' : 'Auto-send invoice PDF via email to client on generation day'}
                    </label>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <input
                      type="checkbox"
                      id="recurringAutoKsef"
                      checked={recurringAutoKsef}
                      onChange={(e) => setRecurringAutoKsef(e.target.checked)}
                      style={{ width: '15px', height: '15px', cursor: 'pointer' }}
                    />
                    <label htmlFor="recurringAutoKsef" style={{ fontSize: '0.84rem', cursor: 'pointer', color: recurringAutoKsef ? 'hsl(var(--accent-success))' : 'inherit', fontWeight: recurringAutoKsef ? 600 : 400 }}>
                       {lang === 'pl' ? 'Automatycznie prześlij do KSeF w dniu wystawienia' : 'Auto-transmit to KSeF on generation day'}
                    </label>
                  </div>
                </div>
              )}
            </div>

            <div style={{
              padding: '0.85rem 1rem',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: isFixedAssetSale ? 'hsla(var(--accent-primary) / 0.08)' : 'hsl(var(--bg-panel))',
              border: isFixedAssetSale ? '1px solid hsl(var(--accent-primary) / 0.4)' : '1px solid hsl(var(--border-color))'
            }}>
              <label
                htmlFor="isFixedAssetSale"
                data-tooltip={lang === 'pl' ? 'Przychód ze zbycia środka trwałego nie zwiększa podstawy składki zdrowotnej (Art. 81 ust. 2zd ustawy zdrowotnej)' : 'Proceeds from selling a depreciated fixed asset are excluded from the ZUS health insurance base'}
                style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.88rem', fontWeight: 700, color: isFixedAssetSale ? 'hsl(var(--accent-primary))' : 'inherit', cursor: 'pointer' }}
              >
                <input
                  type="checkbox"
                  id="isFixedAssetSale"
                  checked={isFixedAssetSale}
                  onChange={(e) => setIsFixedAssetSale(e.target.checked)}
                  style={{ width: '16px', height: '16px', cursor: 'pointer', flexShrink: 0 }}
                />
                <span>{lang === 'pl' ? 'Sprzedaż środka trwałego (wyłączenie z podstawy składki zdrowotnej)' : 'Fixed asset disposal (excluded from health contribution base)'}</span>
              </label>
            </div>
          </div>

          {suspensionOnSaleDate.suspended && (
            <div className="no-print" style={{
              padding: '0.65rem 0.85rem',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: isSuspendedBlocked ? 'hsla(var(--accent-danger) / 0.12)' : 'hsla(var(--accent-info, 210 90% 56%) / 0.12)',
              border: `1px solid ${isSuspendedBlocked ? 'hsla(var(--accent-danger) / 0.4)' : 'hsla(var(--accent-info, 210 90% 56%) / 0.35)'}`,
              color: isSuspendedBlocked ? 'hsl(var(--accent-danger))' : 'hsl(var(--text-primary))',
              fontSize: '0.82rem',
              lineHeight: 1.45
            }}>
              <strong>
                {lang === 'pl'
                  ? 'CEIDG: Działalność zawieszona w wybranej dacie sprzedaży'
                  : 'CEIDG: Business suspended on selected sale date'}
              </strong>{' '}
              {isSuspendedBlocked
                ? (lang === 'pl'
                    ? '— wystawianie zwykłych faktur sprzedaży (B2B i B2C) jest zablokowane (art. 25 Prawa przedsiębiorców). Zaznacz powyżej sprzedaż środka trwałego albo zmień datę sprzedaży na okres sprzed zawieszenia.'
                    : '— regular B2B & B2C sales invoices are blocked (Art. 25 Prawo przedsiębiorców). Check Fixed Asset Disposal above or set sale date before suspension.')
                : (lang === 'pl'
                    ? '— dozwolone jako wyjątek (sprzedaż środka trwałego lub korekta).'
                    : '— allowed exception (fixed asset disposal or correction).')}
            </div>
          )}

          <div className="form-group no-print">
            <label className="form-label">{t('invoiceNotes', lang)}</label>
            <textarea
              className="form-input"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={lang === 'pl' ? 'np. odwrotne obciążenie, odniesienia do umów...' : 'E.g. reverse charge rules, reference agreements...'}
            />
          </div>
        </div>

        {/* Currency & Financial Summaries Card (Preserved in invoice layout & print) */}
        <div className="summaries-block" style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '1.5rem', marginTop: '1rem' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', alignItems: 'flex-end', width: '100%', maxWidth: '420px' }}>
            <div style={{
              width: '100%',
              backgroundColor: 'hsla(var(--bg-panel) / 0.65)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              padding: '0.5rem 0',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.55rem',
              fontFeatureSettings: '"tnum" 1, "cv05" 1'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', color: 'hsl(var(--text-secondary))' }}>
                <span>{t('sumNet', lang)}:</span>
                <strong style={{ color: 'hsl(var(--text-primary))' }}>{new Intl.NumberFormat('pl-PL', { style: 'currency', currency: currency }).format(invoiceSummary.net)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', color: 'hsl(var(--text-secondary))' }}>
                <span>{t('sumVat', lang)}:</span>
                <strong style={{ color: 'hsl(var(--text-primary))' }}>{new Intl.NumberFormat('pl-PL', { style: 'currency', currency: currency }).format(invoiceSummary.vat)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: '1.25rem', fontWeight: 700, letterSpacing: '-0.02em', borderTop: '1px solid hsla(var(--text-primary) / 0.09)', paddingTop: '0.65rem', marginTop: '0.2rem', color: 'hsl(var(--accent-primary))' }}>
                <span style={{ fontSize: '0.92rem', fontWeight: 600, color: 'hsl(var(--text-primary))' }}>{t('totalGross', lang)}:</span>
                <span>{new Intl.NumberFormat('pl-PL', { style: 'currency', currency: currency }).format(invoiceSummary.gross)}</span>
              </div>
            </div>

            {/* Polish Tax Compliance for Foreign Invoices */}
            {isForeign && (
              <div style={{
                width: '100%',
                padding: '1rem',
                border: '1px solid hsla(var(--accent-info) / 0.3)',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'hsla(var(--accent-info) / 0.05)',
                fontSize: '0.82rem',
                color: 'hsl(var(--text-secondary))',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
                fontFeatureSettings: '"tnum" 1, "cv05" 1'
              }}>
                <div style={{ fontWeight: 600, color: 'hsl(var(--text-primary))', marginBottom: '0.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>{t('nbpRateInfo', lang)}</span>
                  {!isOnline && (
                    <span 
                      style={{ fontSize: '0.72rem', color: 'hsl(var(--accent-warning))', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontWeight: 600 }}
                      title={lang === 'pl' ? 'Brak połączenia z internetem: użyto zapisanego kursu walut NBP' : 'No internet connection: using cached NBP exchange rate'}
                    >
                      <WifiOff size={11} />
                      {lang === 'pl' ? 'Zapisany kurs (Offline)' : 'Cached (Offline)'}
                    </span>
                  )}
                </div>
                <div>{lang === 'pl' ? 'Data tabeli NBP:' : 'Currency Table Date:'} <strong>{nbpDate || getWarsawYmdOffset(0)}</strong></div>
                <div>{lang === 'pl' ? `Kurs średni NBP: 1 ${currency} = ` : `Exchange rate: 1 ${currency} = `}<strong>{selectedRate.toFixed(4)} PLN</strong></div>
                
                <div style={{ borderTop: '1px dashed hsla(var(--text-primary) / 0.1)', marginTop: '0.35rem', paddingTop: '0.35rem', display: 'flex', justifyContent: 'space-between' }}>
                  <span>{lang === 'pl' ? 'Netto przeliczone na PLN:' : 'Net converted to PLN:'}</span>
                  <strong style={{ color: 'hsl(var(--text-primary))' }}>{new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(summaryInPln.net)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{lang === 'pl' ? 'VAT przeliczony na PLN:' : 'VAT converted to PLN:'}</span>
                  <strong style={{ color: 'hsl(var(--accent-success))' }}>{new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(summaryInPln.vat)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                  <span>{lang === 'pl' ? 'Brutto przeliczone na PLN:' : 'Gross converted to PLN:'}</span>
                  <strong>{new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(summaryInPln.gross)}</strong>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Print only notes display */}
        {notes && (
          <div className="print-only" style={{ display: 'none', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '1rem', marginTop: '1rem', fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', fontStyle: 'italic' }}>
            <strong>{t('notesLabel', lang)}:</strong> {notes}
          </div>
        )}

      </div>



      {/* EMAIL CONFIGURATION DIALOG / MODAL */}
      {isEmailModalOpen && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setIsEmailModalOpen(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: '600px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem', backgroundColor: 'hsl(var(--bg-panel))' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem' }}>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><Mail size={18} style={{ color: 'hsl(var(--accent-success))' }} /> {lang === 'pl' ? 'Wyślij fakturę VAT e-mailem' : 'Email VAT Invoice to Client'}</h3>
              <button style={{ background: 'none', border: 'none', color: 'hsl(var(--text-secondary))', cursor: 'pointer' }} onClick={() => setIsEmailModalOpen(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSendEmail} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">{lang === 'pl' ? 'Adres e-mail odbiorcy (Do)' : 'Recipient Email (To)'}</label>
                <input
                  type="text"
                  className="form-input"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="recipient@example.com"
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">{lang === 'pl' ? 'Adresy DW (Kopia)' : 'CC Email(s)'}</label>
                <input
                  type="text"
                  className="form-input"
                  value={emailCc}
                  onChange={(e) => setEmailCc(e.target.value)}
                  placeholder={lang === 'pl' ? 'np. ksiegowosc@firma.pl, biuro@firma.pl' : 'e.g. finance@company.com, boss@company.com'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{lang === 'pl' ? 'Adresy UDW (Kopia ukryta / Archiwum)' : 'BCC Email(s) (Backup)'}</label>
                <input
                  type="text"
                  className="form-input"
                  value={emailBcc}
                  onChange={(e) => setEmailBcc(e.target.value)}
                  placeholder={lang === 'pl' ? 'np. archiwum@firma.pl' : 'e.g. backup@example.com'}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{lang === 'pl' ? 'Temat wiadomości' : 'Subject'}</label>
                <input
                  type="text"
                  className="form-input"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">{lang === 'pl' ? 'Treść wiadomości' : 'Email Body Message'}</label>
                <textarea
                  className="form-input"
                  rows={8}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  required
                  style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', backgroundColor: 'hsl(var(--bg-base))', padding: '0.75rem', borderRadius: 'var(--radius-sm)', border: '1px solid hsl(var(--border-color) / 0.5)', fontSize: '0.8rem' }}>
                <CheckCircle size={14} style={{ color: 'hsl(var(--accent-success))', flexShrink: 0 }} />
                <span>{lang === 'pl' ? `Załącznik PDF (${invoiceNumber.replace(/\//g, '_')}${settings?.website ? `_${settings.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : ''}.pdf) zostanie wygenerowany automatycznie.` : `The invoice PDF attachment (${invoiceNumber.replace(/\//g, '_')}${settings?.website ? `_${settings.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : ''}.pdf) will be auto-generated and attached.`}</span>
              </div>

              {settings?.smtpBcc && (
                <div style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
                  * {lang === 'pl' ? 'Kopia UDW zostanie automatycznie przesłana na adres:' : 'A BCC copy will be automatically sent to:'} <strong>{settings.smtpBcc}</strong>.
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsEmailModalOpen(false)}>{lang === 'pl' ? 'Anuluj' : 'Cancel'}</button>
                <button type="submit" className="btn btn-primary" disabled={isSendingEmail}>
                  {isSendingEmail ? (lang === 'pl' ? 'Wysyłanie e-mail...' : 'Transmitting Email...') : (lang === 'pl' ? 'Wyślij fakturę' : 'Send Invoice Email')}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ADD PARTNER DIALOG / MODAL */}
      {isAddPartnerModalOpen && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setIsAddPartnerModalOpen(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{
            width: '100%',
            maxWidth: '500px',
            padding: '2rem',
            backgroundColor: 'hsl(var(--bg-panel))',
            border: '1px solid hsl(var(--border-color))',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.25rem',
            position: 'relative'
          }}>
            <button 
              onClick={() => setIsAddPartnerModalOpen(false)}
              style={{
                position: 'absolute',
                top: '1rem',
                right: '1rem',
                background: 'none',
                border: 'none',
                color: 'hsl(var(--text-secondary))',
                cursor: 'pointer'
              }}
            >
              <X size={20} />
            </button>

            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>
              {lang === 'pl' ? 'Dodaj nowego stałego kontrahenta' : 'Add New Custom Partner'}
            </h3>

            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Nazwa firmy *' : 'Company Name *'}</label>
              <input 
                type="text" 
                className="form-input" 
                placeholder={lang === 'pl' ? 'Pełna nazwa firmy...' : 'Partner company name...'}
                id="new-partner-name"
                autoFocus
              />
            </div>

            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'NIP (Identyfikator podatkowy)' : 'NIP (Tax ID)'}</label>
              <input 
                type="text" 
                className="form-input" 
                placeholder={lang === 'pl' ? 'Tylko cyfry NIP...' : 'Tax ID digits only...'}
                id="new-partner-nip"
              />
            </div>

            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Ulica i numer' : 'Street Address'}</label>
              <input 
                type="text" 
                className="form-input" 
                placeholder={lang === 'pl' ? 'Ulica i numer lokalu...' : 'Street and house number...'}
                id="new-partner-street"
              />
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">{lang === 'pl' ? 'Kod pocztowy' : 'Postal Code'}</label>
                <input 
                  type="text" 
                  className="form-input" 
                  placeholder={lang === 'pl' ? 'Kod (np. 00-001)' : 'Code (e.g. 00-001)'}
                  id="new-partner-postal"
                />
              </div>
              <div className="form-group">
                <label className="form-label">{lang === 'pl' ? 'Miejscowość' : 'City'}</label>
                <input 
                  type="text" 
                  className="form-input" 
                  placeholder={lang === 'pl' ? 'Nazwa miejscowości...' : 'City name...'}
                  id="new-partner-city"
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Kraj' : 'Country'}</label>
              <input 
                type="text" 
                className="form-input" 
                defaultValue="Polska"
                id="new-partner-country"
              />
            </div>

            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Adres e-mail (Opcjonalnie)' : 'Email Address (Optional)'}</label>
              <input 
                type="email" 
                className="form-input" 
                placeholder="faktury@partner.pl"
                id="new-partner-email"
              />
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
              <button 
                type="button" 
                className="btn btn-secondary" 
                onClick={() => setIsAddPartnerModalOpen(false)}
              >
                {lang === 'pl' ? 'Anuluj' : 'Cancel'}
              </button>
              <button 
                className="btn btn-primary" 
                onClick={() => {
                  const name = document.getElementById('new-partner-name')?.value?.trim();
                  const nip = document.getElementById('new-partner-nip')?.value?.trim() || '';
                  const street = document.getElementById('new-partner-street')?.value?.trim() || '';
                  const postal = document.getElementById('new-partner-postal')?.value?.trim() || '';
                  const city = document.getElementById('new-partner-city')?.value?.trim() || '';
                  const country = document.getElementById('new-partner-country')?.value?.trim() || 'Polska';
                  const email = document.getElementById('new-partner-email')?.value?.trim() || '';

                  if (!name) {
                    toast.error(lang === 'pl' ? 'Nazwa firmy jest wymagana.' : 'Company Name is required.');
                    return;
                  }

                  const cleanNip = nip.replace(/[^0-9]/g, '');
                  if (cleanNip.length > 0 && !validateNIP(cleanNip)) {
                    toast.error(lang === 'pl' ? 'Nieprawidłowy NIP (błąd sumy kontrolnej)' : 'Invalid NIP (checksum validation failed)');
                    return;
                  }

                  const formattedNip = cleanNip ? formatNIP(cleanNip) : '';

                  const newPartner = {
                    name,
                    nip: formattedNip,
                    address: street ? `${street}, ${postal} ${city}, ${country}` : `${postal} ${city}, ${country}`,
                    email
                  };

                  onAddCustomPartner(newPartner);
                  
                  // Autofill the current invoice inputs
                  setBuyerName(name);
                  setBuyerNip(formattedNip);
                  setBuyerStreet(street);
                  setBuyerPostalCode(postal);
                  setBuyerCity(city);
                  setBuyerCountry(country);
                  setBuyerEmail(email);

                  setIsAddPartnerModalOpen(false);
                }}
                style={{ flexGrow: 1 }}
              >
                {lang === 'pl' ? 'Zapisz i uzupełnij' : 'Save & Autofill'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* KSEF IRREVERSIBLE SUBMISSION CONFIRMATION MODAL */}
      {showKsefConfirmModal && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setShowKsefConfirmModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: '450px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.1rem', borderRadius: 'var(--radius-md)' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
                {lang === 'pl' ? 'Wysłać fakturę do KSeF?' : 'Send invoice to KSeF?'}
              </h3>
              <p style={{ margin: '0.45rem 0 0 0', fontSize: '0.84rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5 }}>
                {lang === 'pl'
                  ? 'Po wysłaniu do KSeF faktury nie można już edytować ani usunąć — wszelkie przyszłe zmiany będą wymagały wystawienia faktury korygującej (Korekta).'
                  : 'Once submitted to KSeF, this invoice cannot be edited or deleted — any future changes will require issuing a corrective invoice (Korekta).'}
              </p>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem', paddingTop: '0.35rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowKsefConfirmModal(false)}>
                {lang === 'pl' ? 'Anuluj' : 'Cancel'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setShowKsefConfirmModal(false);
                  handleSaveInvoice(true, true);
                }}
              >
                {lang === 'pl' ? 'Tak, wyślij do KSeF' : 'Yes, Send to KSeF'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* UNSAVED CHANGES / DRAFT CONFIRMATION MODAL */}
      {showExitConfirmModal && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay" onClick={() => setShowExitConfirmModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()} style={{ maxWidth: '440px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.15rem', borderRadius: 'var(--radius-md)' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, letterSpacing: '-0.02em', color: 'hsl(var(--text-primary))' }}>
                {lang === 'pl' ? 'Niezapisana faktura' : 'Unsaved Invoice'}
              </h3>
              <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.84rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.45 }}>
                {lang === 'pl' 
                  ? 'Masz wprowadzone dane na tej fakturze. Zapisać ją jako szkic przed wyjściem?' 
                  : 'You have unsaved changes on this invoice. Save as a draft before leaving?'}
              </p>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', paddingTop: '0.35rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)' }}>
              <button 
                type="button"
                className="btn btn-secondary" 
                onClick={handleExplicitDiscard}
                style={{ color: 'hsl(var(--accent-danger))' }}
              >
                {lang === 'pl' ? 'Odrzuć' : 'Discard'}
              </button>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                <button 
                  type="button"
                  className="btn btn-secondary" 
                  onClick={() => setShowExitConfirmModal(false)}
                >
                  {lang === 'pl' ? 'Kontynuuj edycję' : 'Keep Editing'}
                </button>
                <button 
                  type="button"
                  className="btn btn-primary" 
                  onClick={() => handleExplicitSaveDraft(true)}
                >
                  {lang === 'pl' ? 'Zapisz szkic' : 'Save Draft'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
      
      <style>{`
        .print-only { display: none; }

        /* Draft badge shown in screen mode */
        .invoice-draft::before {
          content: 'DRAFT';
          position: absolute;
          top: 1rem;
          right: 1rem;
          font-size: 0.7rem;
          font-weight: 800;
          letter-spacing: 0.15em;
          color: hsl(var(--accent-danger));
          border: 2px solid hsl(var(--accent-danger) / 0.7);
          padding: 0.15rem 0.5rem;
          border-radius: 4px;
          opacity: 0.8;
          z-index: 11;
          pointer-events: none;
        }

        @media print {
          @page {
            size: A4;
            margin: 0 !important;
          }
          html, body, #root, .app-container, .main-content {
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            background: #fff !important;
            display: block !important;
          }
          /* Eliminate all CSS box-shadows and text-shadows in print */
          * {
            box-shadow: none !important;
            text-shadow: none !important;
          }
          .no-print { display: none !important; }
          .print-only { display: block !important; }
          .invoice-print {
            border: none !important;
            box-shadow: none !important;
            background: #fff !important;
            color: #000 !important;
            padding: 8mm 12mm !important;
            width: 100% !important;
            max-width: 210mm !important;
            box-sizing: border-box !important;
            position: relative;
            display: flex !important;
            flex-direction: column !important;
            gap: 0.5rem !important; /* tight print gap */
            font-size: 8.2pt !important;
          }

          /* Compact print overrides for long item lists */
          .invoice-print.print-compact {
            padding: 4mm 8mm !important;
            gap: 0.35rem !important;
            font-size: 7.2pt !important;
          }
          .invoice-print.print-compact .table-container th,
          .invoice-print.print-compact .table-container td {
            padding: 2px 4px !important;
            font-size: 7pt !important;
          }
          .invoice-print.print-compact .seller-buyer-grid {
            gap: 0.75rem !important;
          }
          .invoice-print.print-compact .summaries-block {
            gap: 0.75rem !important;
          }
          .invoice-print.print-compact .signatures-block {
            margin-top: 0.4rem !important;
            gap: 2rem !important;
          }

          .invoice-print * {
            color: #000 !important;
          }

          /* Force page-break safety */
          tr {
            page-break-inside: avoid !important;
          }
          .seller-buyer-grid, .summaries-block, .signatures-block {
            page-break-inside: avoid !important;
          }

          .seller-buyer-grid {
            display: grid !important;
            grid-template-columns: 1fr 1fr !important;
            gap: 1.5rem !important;
          }

          /* Force invoice table to fit printable page width exactly */
          .table-container {
            overflow: visible !important;
            width: 100% !important;
            border: none !important;
          }
          .table-container table {
            min-width: 100% !important;
            width: 100% !important;
            table-layout: fixed !important;
          }
          .table-container th, .table-container td {
            padding: 4px 6px !important;
            font-size: 8pt !important;
            word-wrap: break-word !important;
            overflow-wrap: break-word !important;
          }

          .summaries-block {
            display: grid !important;
            grid-template-columns: 1.2fr 1fr !important;
            gap: 1.5rem !important;
          }

          .signatures-block {
            display: grid !important;
            grid-template-columns: 1fr 1fr !important;
            gap: 4rem !important;
            margin-top: 0.75rem !important;
          }

          /* DRAFT watermark in print */
          .invoice-draft .draft-watermark-print {
            display: flex !important;
          }

          /* Draft watermark shown while printing */
          .invoice-draft > div[aria-hidden] span {
            color: rgba(200, 30, 30, 0.08) !important;
          }
        }
      `}</style>
    </div>
  );
}
