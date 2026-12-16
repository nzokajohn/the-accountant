import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Bell,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Globe,
  HelpCircle,
  Lock,
  Pause,
  Play,
  Plus,
  Receipt,
  ShieldCheck,
  Sparkles,
  X,
  Calculator,
  Eye
} from 'lucide-react';
import { estimateJdgMonth } from '../utils/jdgEstimate';
import { sendPageView } from '../utils/pageView';
import './LandingPage.css';

// FAQ entries only relevant to accounting offices, and the set shown in the office view
const ACC_ONLY_FAQ_IDS = new Set(['faq-accountant-portal', 'faq-offapp-proxy']);
const ACC_FAQ_IDS = new Set([...ACC_ONLY_FAQ_IDS, 'faq-switch-accountant', 'faq-ksef-2', 'faq-pricing']);

function useInView(threshold = 0.22) {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      setInView(true);
      return undefined;
    }
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          observer.unobserve(el);
        }
      },
      { threshold }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);

  return [ref, inView];
}

// Apple-style critically damped spring (dampingRatio = 1.0, response = 0.34s)
// Interruptible mid-flight: blends live velocity on reverse scroll or rapid target changes.
function useSpringNumber(target, active = true, response = 0.34) {
  const [value, setValue] = useState(target);
  const stateRef = useRef({ pos: target, vel: 0, target });

  useEffect(() => {
    stateRef.current.target = target;
    if (!active) return undefined;
    const reduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      stateRef.current.pos = target;
      stateRef.current.vel = 0;
      setValue(target);
      return undefined;
    }

    const omega = (2 * Math.PI) / Math.max(0.12, response);
    const stiffness = omega * omega;
    const damping = 2 * omega; // dampingRatio = 1.0 (critically damped, zero overshoot)
    let rafId = 0;
    let lastTime = performance.now();

    const step = (now) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const s = stateRef.current;
      const disp = s.target - s.pos;
      const accel = stiffness * disp - damping * s.vel;
      s.vel += accel * dt;
      s.pos += s.vel * dt;

      if (Math.abs(disp) < 0.02 && Math.abs(s.vel) < 0.05) {
        s.pos = s.target;
        s.vel = 0;
        setValue(s.target);
        return;
      }
      setValue(s.pos);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, active, response]);

  return value;
}

const formatPLN = (amount, isPl) =>
  new Intl.NumberFormat(isPl ? 'pl-PL' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount) + ' zł';

const LIVE_CHAPTERS = [
  {
    id: 'sales-ksef',
    step: '01',
    en: {
      pill: 'KSeF Sales',
      title: 'Invoices land & convert via NBP',
      desc: 'Issue bilingual PL/EN or EUR invoices, submit FA(3) XML live to KSeF 2.0, and watch revenue update immediately.',
      topbar: 'dashboard · 2026-03 · KSeF 2.0 Live',
      status: '3 FA(3) UPO archived',
      tableTitle: 'Live KSeF 2.0 Sales Ledger (March)',
      tableBadge: 'NBP T-1 Auto FX',
      cols: ['Invoice & Client', 'KSeF / Currency', 'Net PLN'],
      revDelta: '+12.0% vs Feb',
      costDelta: '3 KSeF supplier docs',
      taxDelta: 'Due 20 Apr · Ready',
      netDelta: 'After VAT, PIT & ZUS',
      rows: [
        { primary: 'FV/2026/03/001', sub: 'Nordic Cloud AB · EU Art. 28b', badge: '2 400 EUR → NBP 4.25', tone: 'info', val: '10 200,00 zł' },
        { primary: 'FV/2026/03/002', sub: 'Warsaw Tech Sp. z o.o.', badge: 'KSeF UPO · 23% VAT', tone: 'success', val: '4 400,00 zł' },
        { primary: 'FV/2026/03/003', sub: 'Studio Kraków Sp. k.', badge: 'KSeF UPO · 23% VAT', tone: 'success', val: '1 800,00 zł' }
      ]
    },
    pl: {
      pill: 'Sprzedaż KSeF',
      title: 'Faktury trafiają do KSeF i przeliczają kurs NBP',
      desc: 'Wystawiaj faktury PL/EN lub w EUR, wysyłaj FA(3) XML na żywo do KSeF 2.0 i obserwuj przychód w czasie rzeczywistym.',
      topbar: 'pulpit · 2026-03 · KSeF 2.0 na żywo',
      status: '3 UPO FA(3) w archiwum',
      tableTitle: 'Rejestr sprzedaży KSeF 2.0 (Marzec)',
      tableBadge: 'Auto kurs NBP T-1',
      cols: ['Faktura i Nabywca', 'KSeF / Waluta', 'Netto PLN'],
      revDelta: '+12,0% vs Lut',
      costDelta: '3 dok. kosztowe KSeF',
      taxDelta: 'Do 20 kwi · Gotowe',
      netDelta: 'Po VAT, PIT i ZUS',
      rows: [
        { primary: 'FV/2026/03/001', sub: 'Nordic Cloud AB · UE Art. 28b', badge: '2 400 EUR → NBP 4,25', tone: 'info', val: '10 200,00 zł' },
        { primary: 'FV/2026/03/002', sub: 'Warsaw Tech Sp. z o.o.', badge: 'UPO KSeF · 23% VAT', tone: 'success', val: '4 400,00 zł' },
        { primary: 'FV/2026/03/003', sub: 'Studio Kraków Sp. k.', badge: 'UPO KSeF · 23% VAT', tone: 'success', val: '1 800,00 zł' }
      ]
    },
    kpis: { rev: 16400, cost: 3120, tax: 2814.1, net: 10465.9 },
    highlightIdx: 0,
    bars: [
      { key: 'Mar', pl: 'Mar', rev: 55, cost: 22 },
      { key: 'Apr', pl: 'Kwi', rev: 48, cost: 19 },
      { key: 'May', pl: 'Maj', rev: 52, cost: 24 },
      { key: 'Jun', pl: 'Cze', rev: 60, cost: 26 },
      { key: 'Sep', pl: 'Wrz', rev: 64, cost: 21 },
      { key: 'Nov', pl: 'Lis', rev: 70, cost: 20 }
    ]
  },
  {
    id: 'expenses-rules',
    step: '02',
    en: {
      pill: 'Costs & Car 75%',
      title: 'KSeF costs & car VAT / KUP rules calculated automatically',
      desc: 'Sync KSeF cost invoices or enter foreign and non-KSeF bills — 50% VAT / 75% KUP car splits and reverse-charge rules apply instantly.',
      topbar: 'expenses · 2026-06 · Costs + Car Rules',
      status: '6 costs categorized',
      tableTitle: 'Deductible Costs & Vehicle Splits (June)',
      tableBadge: '50% VAT · 75% KUP',
      cols: ['Supplier & Cost', 'Polish Tax Rule', 'KUP PLN'],
      revDelta: '+33.5% vs Mar',
      costDelta: '6 KSeF + manual docs',
      taxDelta: 'VAT cut by 1 128 zł',
      netDelta: 'Optimized net profit',
      rows: [
        { primary: 'PKN ORLEN S.A.', sub: 'Fuel · Mixed company car', badge: '50% VAT / 75% KUP', tone: 'info', val: '612,50 zł' },
        { primary: 'Apple Store Poland', sub: 'MacBook Pro · Equipment', badge: '100% VAT / 100% KUP', tone: 'success', val: '4 990,00 zł' },
        { primary: 'AWS EMEA SARL (LU)', sub: 'Cloud hosting · Import usług', badge: 'Reverse Charge 23%', tone: 'primary', val: '877,50 zł' }
      ]
    },
    pl: {
      pill: 'Koszty i Auto 75%',
      title: 'Koszty z KSeF i podział auta 50% VAT / 75% KUP automatycznie',
      desc: 'Pobieraj faktury kosztowe z KSeF lub wpisuj faktury zagraniczne ręcznie — system sam nalicza 50% VAT / 75% KUP oraz import usług.',
      topbar: 'koszty · 2026-06 · Koszty i Auto',
      status: '6 kosztów sklasyfikowanych',
      tableTitle: 'Koszty uzyskania i podział auta (Czerwiec)',
      tableBadge: '50% VAT · 75% KUP',
      cols: ['Dostawca i koszt', 'Zasada podatkowa', 'KUP PLN'],
      revDelta: '+33,5% vs Mar',
      costDelta: '6 dok. KSeF + ręczne',
      taxDelta: 'VAT niższy o 1 128 zł',
      netDelta: 'Zoptymalizowany zysk',
      rows: [
        { primary: 'PKN ORLEN S.A.', sub: 'Paliwo · Auto firmowe mieszane', badge: '50% VAT / 75% KUP', tone: 'info', val: '612,50 zł' },
        { primary: 'Apple Store Polska', sub: 'MacBook Pro · Sprzęt IT', badge: '100% VAT / 100% KUP', tone: 'success', val: '4 990,00 zł' },
        { primary: 'AWS EMEA SARL (LU)', sub: 'Hosting · Import usług UE', badge: 'Odwrotne obciążenie', tone: 'primary', val: '877,50 zł' }
      ]
    },
    kpis: { rev: 21900, cost: 6480, tax: 3412.5, net: 12007.5 },
    highlightIdx: 3,
    bars: [
      { key: 'Mar', pl: 'Mar', rev: 55, cost: 22 },
      { key: 'Apr', pl: 'Kwi', rev: 62, cost: 28 },
      { key: 'May', pl: 'Maj', rev: 68, cost: 34 },
      { key: 'Jun', pl: 'Cze', rev: 76, cost: 48 },
      { key: 'Sep', pl: 'Wrz', rev: 72, cost: 30 },
      { key: 'Nov', pl: 'Lis', rev: 78, cost: 26 }
    ]
  },
  {
    id: 'jpk-zus',
    step: '03',
    en: {
      pill: 'JPK & ZUS DRA',
      title: 'Taxes, ZUS DRA & JPK_V7M(3) settle themselves',
      desc: 'Every figure rolls into exact statutory whole-PLN obligations with your NIP-derived Mikrorachunek, ZUS NRS, and holiday-shifted dates.',
      topbar: 'settlement · 2026-09 · JPK_V7M(3) + ZUS',
      status: '0 XSD errors',
      tableTitle: 'Tax & ZUS Settlement Summary (September)',
      tableBadge: '20th & 25th Ready',
      cols: ['Obligation & IBAN', 'Due Date', 'To Pay'],
      revDelta: '+13.5% vs Jun',
      costDelta: '5 verified costs',
      taxDelta: 'Due 20 Oct · Calculated',
      netDelta: '62.2% take-home margin',
      rows: [
        { primary: 'RYCZAŁT (12%)', sub: 'Mikrorachunek · Derived from NIP', badge: '20-10-2026', tone: 'info', val: '2 260,00 zł' },
        { primary: 'JPK_V7M(3) / VAT-7', sub: 'P_38 − (P_48 + P_39) rounded', badge: '26-10-2026 (Mon)', tone: 'primary', val: '3 941,00 zł' },
        { primary: 'ZUS DRA (05 70 00)', sub: 'Individual ZUS NRS · Social + Health', badge: '20-10-2026', tone: 'success', val: '1 926,76 zł' }
      ]
    },
    pl: {
      pill: 'JPK i ZUS DRA',
      title: 'Podatki, ZUS DRA i JPK_V7M(3) liczą się same',
      desc: 'Kwoty trafiają do gotowych zobowiązań z pełnym zaokrągleniem MF, Mikrorachunkiem z NIP, numerem NRS ZUS i przesunięciem świąt.',
      topbar: 'rozliczenia · 2026-09 · JPK_V7M(3) + ZUS',
      status: '0 błędów XSD',
      tableTitle: 'Zobowiązania podatkowe i ZUS (Wrzesień)',
      tableBadge: 'Gotowe do 20. i 25.',
      cols: ['Zobowiązanie i rachunek', 'Termin', 'Do zapłaty'],
      revDelta: '+13,5% vs Cze',
      costDelta: '5 zweryfikowanych kosztów',
      taxDelta: 'Do 20 paź · Wyliczone',
      netDelta: '62,2% marży na rękę',
      rows: [
        { primary: 'RYCZAŁT (12%)', sub: 'Mikrorachunek · Wyliczony z NIP', badge: '20-10-2026', tone: 'info', val: '2 260,00 zł' },
        { primary: 'JPK_V7M(3) / VAT-7', sub: 'P_38 − (P_48 + P_39) pełne zł', badge: '26-10-2026 (Pon)', tone: 'primary', val: '3 941,00 zł' },
        { primary: 'ZUS DRA (05 70 00)', sub: 'Indywidualny NRS ZUS · Społ. + Zdr.', badge: '20-10-2026', tone: 'success', val: '1 926,76 zł' }
      ]
    },
    kpis: { rev: 24850, cost: 5210, tax: 4186.76, net: 15453.24 },
    highlightIdx: 4,
    bars: [
      { key: 'Mar', pl: 'Mar', rev: 55, cost: 22 },
      { key: 'Apr', pl: 'Kwi', rev: 62, cost: 28 },
      { key: 'May', pl: 'Maj', rev: 68, cost: 34 },
      { key: 'Jun', pl: 'Cze', rev: 76, cost: 48 },
      { key: 'Sep', pl: 'Wrz', rev: 88, cost: 32 },
      { key: 'Nov', pl: 'Lis', rev: 82, cost: 28 }
    ]
  },
  {
    id: 'accountant-closing',
    step: '04',
    en: {
      pill: 'Accountant Portal',
      title: 'Accountant verifies & publishes live — zero ZIP emails',
      desc: 'Your Biuro Rachunkowe sees opening date, ZUS codes, PKD, and KSeF docs live, approves costs, and publishes verified totals straight to your Dashboard.',
      topbar: 'accountant-portal · 2026-11 · Verified Closing',
      status: 'Accountant Verified',
      tableTitle: 'Live Multi-Client Closing Board (November)',
      tableBadge: 'CEIDG Auto-Handoff',
      cols: ['JDG Client & Mode', 'Closing Status', 'Published PIT'],
      revDelta: '+18.3% vs Sep',
      costDelta: 'All 4 costs approved',
      taxDelta: 'Verified by Biuro',
      netDelta: '66.7% net take-home',
      rows: [
        { primary: 'Nordic Dev Consulting', sub: 'App Connected · ZUS 05 70 00 · PKD 62.01.Z', badge: 'Accountant Verified', tone: 'success', val: '2 965,00 zł' },
        { primary: 'Kraków Transport JDG', sub: 'Managed Off-App · KSeF Proxy + UPL-1', badge: 'Summary Emailed', tone: 'info', val: '1 840,00 zł' },
        { primary: 'New CEIDG Proxy Match', sub: 'Detected via daily CEIDG sync (NIP match)', badge: 'Accept Client →', tone: 'primary', val: 'Auto-Handoff' }
      ]
    },
    pl: {
      pill: 'Panel Biura',
      title: 'Księgowy zatwierdza i publikuje na żywo — bez wysyłania ZIP',
      desc: 'Biuro rachunkowe widzi datę otwarcia, kody ZUS, PKD i faktury KSeF na żywo, zatwierdza koszty i publikuje kwoty prosto na Twoim pulpicie.',
      topbar: 'panel-biura · 2026-11 · Zatwierdzone',
      status: 'Zatwierdzone przez Biuro',
      tableTitle: 'Tablica zamknięcia klientów (Listopad)',
      tableBadge: 'Auto-handoff CEIDG',
      cols: ['Klient JDG i tryb', 'Status zamknięcia', 'Opublikowany PIT'],
      revDelta: '+18,3% vs Wrz',
      costDelta: '4/4 koszty zatwierdzone',
      taxDelta: 'Zweryfikowane przez Biuro',
      netDelta: '66,7% zostaje na rękę',
      rows: [
        { primary: 'Nordic Dev Consulting', sub: 'W aplikacji · ZUS 05 70 00 · PKD 62.01.Z', badge: 'Zatwierdzone', tone: 'success', val: '2 965,00 zł' },
        { primary: 'Kraków Transport JDG', sub: 'Poza apką · Pełnomocnik KSeF + UPL-1', badge: 'Podsumowanie e-mail', tone: 'info', val: '1 840,00 zł' },
        { primary: 'Nowy klient z CEIDG', sub: 'Wykryty w codziennej synchronizacji (NIP)', badge: 'Akceptuj klienta →', tone: 'primary', val: 'Auto-przekazanie' }
      ]
    },
    kpis: { rev: 29400, cost: 4890, tax: 4892.4, net: 19617.6 },
    highlightIdx: 5,
    bars: [
      { key: 'Mar', pl: 'Mar', rev: 55, cost: 22 },
      { key: 'Apr', pl: 'Kwi', rev: 62, cost: 28 },
      { key: 'May', pl: 'Maj', rev: 68, cost: 34 },
      { key: 'Jun', pl: 'Cze', rev: 76, cost: 48 },
      { key: 'Sep', pl: 'Wrz', rev: 88, cost: 32 },
      { key: 'Nov', pl: 'Lis', rev: 100, cost: 25 }
    ]
  }
];

const PALETTE_SWATCHES = [
  { id: 'indigo', labelEn: 'Indigo', labelPl: 'Indygo', color: '#4f46e5' },
  { id: 'emerald', labelEn: 'Emerald', labelPl: 'Szmaragd', color: '#059669' },
  { id: 'ocean', labelEn: 'Glacier', labelPl: 'Lodowiec', color: '#0284c7' },
  { id: 'burgundy', labelEn: 'Burgundy', labelPl: 'Burgund', color: '#9f1239' }
];

// Public calculator pages, Polish (/kalkulatory) and English (/en/calculators), built as static pages by vite.config.js.
const FREE_CALCULATORS = [
  { pl: ['/kalkulatory/skladka-zdrowotna-2026/', 'Kalkulator składki zdrowotnej 2026'], en: ['/en/calculators/health-contribution-2026/', 'Health contribution calculator 2026'] },
  { pl: ['/kalkulatory/ryczalt-2026/', 'Kalkulator ryczałtu 2026'], en: ['/en/calculators/ryczalt-2026/', 'Ryczałt calculator 2026'] },
  { pl: ['/kalkulatory/zus-2026/', 'Kalkulator ZUS 2026'], en: ['/en/calculators/zus-2026/', 'ZUS calculator 2026'] },
  { pl: ['/kalkulatory/b2b-netto-2026/', 'Kalkulator B2B netto 2026'], en: ['/en/calculators/b2b-net-pay-2026/', 'B2B net pay calculator 2026'] },
  { pl: ['/kalkulatory/ike-ikze-2026/', 'Kalkulator IKE i IKZE 2026'], en: ['/en/calculators/ike-ikze-2026/', 'IKE and IKZE calculator 2026'] }
];

const TAX_DIAL_REGIMES = [
  { id: 'ryczalt_85', scheme: 'ryczalt', rate: 0.085, en: 'Ryczałt', pl: 'Ryczałt', sub: '8.5%' },
  { id: 'ryczalt_12', scheme: 'ryczalt', rate: 0.12, en: 'Ryczałt IT', pl: 'Ryczałt IT', sub: '12%' },
  { id: 'flat', scheme: 'flat', rate: 0.19, en: 'Flat Tax', pl: 'Liniowy', sub: '19%' },
  { id: 'scale', scheme: 'scale', rate: 0.12, en: 'Tax Scale', pl: 'Skala', sub: '12/32%' }
];

const CLOSER_CALLOUTS = {
  en: [
    {
      id: 'ksef',
      title: 'Live KSeF 2.0 FA(3) via Profil Zaufany',
      body: 'Authenticate once with ePUAP, auto-provision your KSeF certificate, submit validated FA(3) XML invoices, archive UPO receipts, and pull incoming supplier costs.',
      badge: 'MF Live API',
      metric: 'FA(3) · UPO Auto'
    },
    {
      id: 'accountant',
      title: 'Zero-Send Accountant Portal',
      body: 'Connected Biuro Rachunkowe sees opening date, ZUS title codes (05 40 / 05 70 / 05 10), PKD codes, and KSeF docs live — plus manages off-app clients via KSeF proxy.',
      badge: 'Biuro Portal',
      metric: 'Live Roster · 403 Isolated'
    },
    {
      id: 'ceidg',
      title: 'Daily CEIDG Sync & Auto-Handoff',
      body: 'PKD codes, suspension dates, and official proxy changes sync from CEIDG v3 daily. Switching accountants triggers controlled termination and automatic handoff.',
      badge: 'CEIDG API v3',
      metric: 'Daily Sync · Auto-Match'
    },
    {
      id: 'security',
      title: 'Touch ID Passkeys & AES-256 Vault',
      body: 'Sign in effortlessly with Safari/Chrome Touch ID Passkeys or autofill. Every tax ledger, invoice, and SMTP secret is encrypted at rest with AES-256-GCM.',
      badge: 'Zero Lock-In',
      metric: 'AES-256-GCM · WebAuthn'
    }
  ],
  pl: [
    {
      id: 'ksef',
      title: 'KSeF 2.0 FA(3) na żywo przez Profil Zaufany',
      body: 'Zaloguj się raz przez ePUAP, wygeneruj automatyczny certyfikat KSeF, wysyłaj zwalidowane faktury FA(3) XML, archiwizuj UPO i pobieraj koszty od dostawców.',
      badge: 'Bramka MF',
      metric: 'FA(3) · Auto UPO'
    },
    {
      id: 'accountant',
      title: 'Panel Biura bez wysyłania plików',
      body: 'Połączone biuro rachunkowe widzi na żywo datę otwarcia, kody ZUS (05 40 / 05 70 / 05 10), kody PKD i faktury KSeF — a klientów spoza apki rozlicza z pełnomocnictwem.',
      badge: 'Panel Biura',
      metric: 'Izolacja 403 · Na żywo'
    },
    {
      id: 'ceidg',
      title: 'Codzienny sync CEIDG i auto-przekazanie',
      body: 'Kody PKD, zawieszenia i zmiany pełnomocnika pobierają się codziennie z CEIDG v3. Zmiana biura działa przez kontrolowane wypowiedzenie i automatyczne przekazanie.',
      badge: 'CEIDG API v3',
      metric: 'Codzienny sync · Auto-match'
    },
    {
      id: 'security',
      title: 'Touch ID Passkeys i sejf AES-256',
      body: 'Loguj się błyskawicznie przez Touch ID / Face ID bez klikania przycisku. Wszystkie faktury, koszty i hasła SMTP są szyfrowane lokalnie algorytmem AES-256-GCM.',
      badge: 'Pełna własność',
      metric: 'AES-256-GCM · WebAuthn'
    }
  ]
};

const COMPARE_ROWS = {
  en: [
    { feature: 'Native English & Polish UI (no browser translation)', us: ['yes', 'Native EN + PL'], mf: ['no', 'Polish only'], legacy: ['no', 'Polish only'] },
    { feature: 'Live KSeF 2.0 FA(3) + full PIT, VAT & ZUS math', us: ['yes', 'All-in-one'], mf: ['partial', 'Invoices only'], legacy: ['yes', 'Supported'] },
    { feature: 'Accountant Portal + Managed Off-App KSeF Proxy', us: ['yes', 'Built-in'], mf: ['no', 'None'], legacy: ['partial', 'Separate paid tier'] },
    { feature: 'Controlled termination & CEIDG auto-handoff', us: ['yes', 'Automatic'], mf: ['no', 'None'], legacy: ['no', 'Manual export'] },
    { feature: 'Cost ledger + 20% / 75% / 100% car splits', us: ['yes', 'Automatic'], mf: ['no', 'None'], legacy: ['partial', 'Paid add-on'] },
    { feature: 'Pricing during Open Beta', us: ['yes', '0 zł · Free Beta'], mf: ['yes', '0 zł'], legacy: ['no', '49–450 zł / mo'] }
  ],
  pl: [
    { feature: 'Natywny interfejs PL i EN (bez tłumacza w przeglądarce)', us: ['yes', 'Natywny PL + EN'], mf: ['no', 'Tylko polski'], legacy: ['no', 'Tylko polski'] },
    { feature: 'KSeF 2.0 FA(3) na żywo + wyliczenia PIT, VAT i ZUS', us: ['yes', 'Wszystko w 1'], mf: ['partial', 'Tylko e-faktury'], legacy: ['yes', 'Dostępne'] },
    { feature: 'Panel Biura Rachunkowego + klienci poza aplikacją', us: ['yes', 'Wbudowany'], mf: ['no', 'Brak'], legacy: ['partial', 'Osobny płatny plan'] },
    { feature: 'Dwuetapowe wypowiedzenie i auto-przekazanie z CEIDG', us: ['yes', 'Automatyczne'], mf: ['no', 'Brak'], legacy: ['no', 'Ręczny eksport'] },
    { feature: 'Ewidencja kosztów + podział auta 20% / 75% / 100%', us: ['yes', 'Automatyczne'], mf: ['no', 'Brak'], legacy: ['partial', 'Płatny dodatek'] },
    { feature: 'Cena w Otwartej Becie', us: ['yes', '0 zł · Darmowa Beta'], mf: ['yes', '0 zł'], legacy: ['no', '49–450 zł / mies.'] }
  ]
};

const INVOICE_ITEMS = [
  { id: 'design', en: 'Product Design Retainer', pl: 'Stała obsługa projektowa UI/UX', net: 12000 },
  { id: 'sprint', en: 'Frontend Architecture Sprint', pl: 'Sprint architektury frontendowej', net: 4500 },
  { id: 'audit', en: 'KSeF & Analytics Advisory', pl: 'Konsultacje techniczne i analityka', net: 2800 }
];

const COPY = {
  en: {
    skip: 'Skip to main content',
    header: {
      forAccountants: 'For Accountants',
      forJdg: 'For JDG owners',
      startFree: 'Start free'
    },
    hero: {
      eyebrow: 'Free Open Beta · Polish JDG & KSeF 2.0',
      titleStart: 'Run your Polish JDG accounting yourself — ',
      titleAccent: 'in English & Polish.',
      lead: 'For sole traders (JDG) in Poland. Bilingual invoices, live KSeF 2.0, car & expense rules, PIT, JPK_V7M & ZUS DRA calculated for you every month.',
      ctaPrimary: 'Create free account',
      ctaAccountant: 'Accountant Portal',
      ctaSecondary: 'See it live',
      standards: [
        'KSeF 2.0 FA(3)',
        'JPK_V7M(3) & V7K(3)',
        'ZUS DRA',
        'CEIDG API v3',
        'NBP FX'
      ]
    },
    audienceSwitch: {
      label: 'Who is this for?',
      jdg: 'I run a JDG',
      acc: 'I run an accounting office'
    },
    heroAcc: {
      eyebrow: 'Free Open Beta · For accounting offices (Biura Rachunkowe)',
      titleStart: 'One portal for all your JDG clients — ',
      titleAccent: 'live data, no ZIP files.',
      lead: 'Clients using the app share company data, ZUS codes, PKD and KSeF invoices with you live. Clients outside the app get isolated files with KSeF / UPL-1 proxy. Approve costs, generate JPK_V7M & ZUS DRA, publish PIT/VAT/ZUS.',
      ctaPrimary: 'Open Accountant Portal',
      ctaSecondary: 'See the portal',
      standards: ['Client data isolation', 'KSeF proxy / UPL-1', 'JPK_V7M(3)', 'ZUS DRA', 'CEIDG API v3']
    },
    dashboard: {
      kicker: 'Live financial clarity',
      title: 'Watch your entire JDG month calculate itself.',
      sub: 'As soon as invoices and costs land in your workspace, revenue, deductible expenses, ZUS contributions, PIT advance, and take-home profit update automatically.',
      topbar: 'dashboard · 2026-10 · Ryczałt 12%',
      status: 'KSeF 2.0 synced',
      kpis: {
        rev: 'Monthly Revenue',
        revDelta: '+16.4% vs Sep',
        cost: 'Deductible Costs',
        costDelta: '6 KSeF + manual docs',
        tax: 'ZUS DRA + PIT',
        taxDelta: 'Due 20th · Ready',
        net: 'Net Take-Home',
        netDelta: 'After VAT, PIT & ZUS'
      },
      chartTitle: '6-month revenue vs costs',
      legendRev: 'Revenue',
      legendCost: 'Costs',
      checks: [
        { label: 'CEIDG v3 company & PKD verified', meta: 'Auto-synced' },
        { label: 'ZUS DRA social + health calculated', meta: '1 926,76 zł' },
        { label: 'JPK_V7M(3) XML validated', meta: '0 schema errors' },
        { label: 'Tax Microaccount & ZUS IBAN ready', meta: 'Derived from NIP' }
      ]
    },
    invoice: {
      kicker: 'Automatic invoice math',
      title: 'Invoices that calculate, convert, and file to KSeF automatically.',
      sub: 'Enter a client NIP to pull CEIDG data, pick a VAT rate, and watch net, VAT, gross, and FA(3) XML compute in real time. Try switching VAT rates below.',
      vatLabel: 'Test live VAT rate:',
      includeExtra: '+ Advisory line',
      removeExtra: '− Remove 3rd line',
      topbar: 'invoice-creator · FV/2026/10/014',
      status: 'FA(3) Ready',
      buyer: 'Example Studio Sp. z o.o. · NIP verified via Biała Lista MF',
      net: 'Net subtotal',
      vat: 'VAT',
      gross: 'Total gross (PLN)',
      stampLeft: 'KSeF 2.0 FA(3) XML · UPO archived',
      stampRight: 'Bilingual PL/EN PDF ready'
    },
    accountantPortal: {
      kicker: 'Built for Polish accounting offices (Biura Rachunkowe)',
      title: 'One Accountant Portal for every JDG client — in-app or off-app.',
      sub: 'Stop chasing monthly ZIPs and PDFs. Connected JDG clients share their company details, opening date, ZUS codes, PKD codes, and KSeF invoices live — while off-app clients run smoothly in isolated KSeF/CEIDG proxy workspaces.',
      modeConnected: 'App Connected JDG',
      modeManaged: 'Managed Off-App (KSeF Proxy)',
      cta: 'Open Accountant Portal',
      topbar: 'accountant-portal · multi-client closing · 2026-11',
      status: 'Strict Tenant Isolation',
      connectedRows: [
        {
          name: 'Nordic Dev Consulting JDG',
          meta: 'NIP 5250001009 · ZUS 05 70 00 · PKD 62.01.Z · Ryczałt 12%',
          badge1: 'App Connected',
          badge2: 'Published · PIT/VAT/ZUS live'
        },
        {
          name: 'Atelier Kowalska Design',
          meta: 'NIP 7010002011 · ZUS 05 10 00 · PKD 74.10.Z · Liniowy 19%',
          badge1: 'App Connected',
          badge2: '4 costs ready for review'
        }
      ],
      managedRows: [
        {
          name: 'Kraków Transport Services JDG',
          meta: 'NIP 6760003044 · CEIDG auto-filled · UPL-1 & KSeF Proxy active',
          badge1: 'Managed Off-App',
          badge2: 'KSeF FA(3) XML + Email summary'
        },
        {
          name: 'Warsaw Dental Practice JDG',
          meta: 'NIP 1130009088 · VAT Exempt (art. 43) · ZUS DRA PDF ready',
          badge1: 'Managed Off-App',
          badge2: '1-click Invite to App anytime'
        }
      ],
      handoffTitle: 'Controlled Termination & Automatic CEIDG Handoff:',
      handoffText: 'When a JDG switches accountants, their current office receives a termination notice to accept first. Once CEIDG updates to your office (NIP, email, or name), the client request appears automatically on your roster.'
    },
    audience: {
      kicker: 'Built for the entire Polish JDG ecosystem',
      title: 'Clear for expats. Fast for Polish founders.',
      sub: 'Whether you moved to Poland or have run a JDG for years, you work from the same live statutory data — and can connect your accountant in one click.',
      cards: [
        {
          tone: 'indigo',
          title: 'Expats & international founders in Poland',
          desc: 'Understand every Polish tax obligation in plain English without guessing what Urząd Skarbowy or ZUS expects.',
          points: [
            'Full English & Polish workspace plus bilingual PL/EN client invoices',
            'Plain-English breakdown of Ryczałt, Skala, Liniowy, Ulga na Start & Mały ZUS Plus',
            'Automatic NBP exchange rates for EUR, USD & GBP international client invoices',
            'Polish public holiday rollover so you always pay ZUS & PIT on the right day'
          ]
        },
        {
          tone: 'emerald',
          title: 'Polish freelancers & B2B contractors',
          desc: 'Automate monthly invoicing, KSeF 2.0, receipts, and JPK/ZUS preparation in minutes — or connect seamlessly with your accountant.',
          points: [
            '1-click CEIDG & GUS NIP lookup auto-fills company, PKD, and proxy data',
            'Recurring cyclic invoices sent automatically on your billing schedule',
            'Deterministic cost categorization with 50%/75%/100% vehicle VAT & KUP rules',
            'Connect your accountant in 1 click — zero manual monthly file sending'
          ]
        },
        {
          tone: 'info',
          title: 'Polish Accounting Offices (Biura Rachunkowe)',
          desc: 'Manage App Connected and Off-App JDG clients side-by-side with strict isolation, live KSeF/CEIDG visibility, and 1-click monthly publishing.',
          points: [
            'Live view of client NIP, opening date, ZUS title codes, PKD codes & KSeF docs',
            'Approve costs, set 20%/75%/100% car splits, flag docs & publish PIT/VAT/ZUS',
            'Separate Managed Off-App workspaces for clients using KSeF/UPL-1 proxy',
            'Two-step termination notice & automatic CEIDG proxy handoff + own billing'
          ]
        }
      ]
    },
    capabilities: {
      kicker: 'Six connected modules',
      title: 'Everything a Polish JDG needs every month.',
      sub: 'No cluttered ERP menus — just the exact tools that turn invoices and receipts into ready-to-file declarations.',
      items: [
        {
          icon: FileText,
          title: 'Bilingual & Cyclic Invoicing',
          body: 'Compliant VAT or VAT-exempt invoices in Polish, English, or dual-language with NBP FX conversion and recurring monthly billing.',
          meta: 'FV/2026/10/014 · PL/EN PDF'
        },
        {
          icon: FileCheck2,
          title: 'Live KSeF 2.0 Integration',
          body: 'Authenticate directly via Profil Zaufany (ePUAP), submit FA(3) XML to the Ministry of Finance, store UPOs, and pull supplier costs.',
          meta: 'FA(3) XML · Live MF UPO'
        },
        {
          icon: Receipt,
          title: 'Cost Ledger & Car Splits',
          body: 'Import costs from KSeF or log foreign/non-KSeF invoices with automatic reverse-charge VAT and 50%/75%/100% vehicle deductions.',
          meta: '50% VAT · 75% KUP Auto'
        },
        {
          icon: FileSpreadsheet,
          title: 'Official JPK_V7M & ZUS DRA',
          body: 'Generate validated JPK_V7M(3) / JPK_V7K(3) XML, VAT-UE, KPiR/EWP ledgers, and official-layout printable JPK & ZUS DRA PDFs.',
          meta: 'JPK_V7M(3) + ZUS DRA PDF'
        },
        {
          icon: Bell,
          title: 'Smart JPK, PIT & ZUS Reminders',
          body: 'In-app and email alerts before the 20th (ZUS + PIT) and 25th (JPK_V7M + VAT) with your NIP-derived Mikrorachunek & ZUS IBAN.',
          meta: '20th ZUS · 25th JPK · Warsaw TZ'
        },
        {
          icon: Lock,
          title: 'CEIDG Auto-Sync & Private Vault',
          body: 'Automatic CEIDG v3 company & proxy sync, AES-256 encrypted storage, 2FA/Passkey login, and full data export anytime.',
          meta: 'AES-256-GCM · Passkey'
        }
      ]
    },
    deadlines: {
      kicker: 'Statutory deadline radar',
      title: 'Stay ahead of every Polish monthly date.',
      sub: 'Select any milestone to see what calculates automatically and where each transfer goes.',
      items: [
        {
          day: '07',
          name: 'Karta Podatkowa & Monthly Readiness',
          short: 'Pull KSeF supplier invoices & check unpaid receivables',
          heading: '7th of the month — Early readiness & Karta Podatkowa',
          desc: 'Start clean: sync incoming supplier invoices from KSeF 2.0, review unpaid sales invoices from last month, and verify CEIDG status.',
          facts: [
            { label: 'Reminder fires', value: '3 days prior' },
            { label: 'Holiday rule', value: 'Next business day' },
            { label: 'Payment target', value: 'Mikrorachunek Podatkowy' },
            { label: 'Automation', value: 'KSeF pull + alert' }
          ]
        },
        {
          day: '20',
          name: 'ZUS DRA + PIT / Ryczałt Advance',
          short: 'Social & health contributions + income tax transfer',
          heading: '20th of the month — ZUS DRA filing & PIT / Ryczałt transfer',
          desc: 'Calculates your exact ZUS social & health contribution (Ulga na Start, Preferencyjny, Mały ZUS Plus, or Full ZUS), builds your ZUS DRA PDF, and computes your Ryczałt, Skala, or Liniowy PIT advance.',
          facts: [
            { label: 'ZUS transfer', value: 'Individual ZUS NRS IBAN' },
            { label: 'PIT transfer', value: 'Mikrorachunek Podatkowy' },
            { label: 'Holiday rule', value: 'Polish calendar aware' },
            { label: 'Exports ready', value: 'ZUS DRA PDF + transfer slip' }
          ]
        },
        {
          day: '25',
          name: 'JPK_V7M(3) + VAT & VAT-UE',
          short: 'Monthly VAT return XML, EU summary & VAT settlement',
          heading: '25th of the month — JPK_V7M(3) submission & VAT payment',
          desc: 'Compiles sales, cross-border reverse-charge imports, and cost deductions into a validated JPK_V7M(3) XML (or quarterly JPK_V7K(3)) plus VAT-UE for EU B2B clients.',
          facts: [
            { label: 'XML schema', value: 'JPK_V7M(3) / JPK_V7K(3)' },
            { label: 'Carryover P_39', value: 'Auto-tracked' },
            { label: 'VAT transfer', value: 'Mikrorachunek Podatkowy' },
            { label: 'Validation', value: 'Pre-download check' }
          ]
        }
      ]
    },
    faq: {
      kicker: 'Common questions',
      title: 'Answers for expats & Polish JDG founders',
      titleAcc: 'Answers for accounting offices',
      smtpTipTrigger: 'How to set up SMTP',
      smtpTipTitle: 'Quick SMTP setup (2 minutes)',
      smtpTipSteps: [
        'After signing in, open Settings → Notifications → SMTP Email.',
        'Enter your mail server (e.g. smtp.gmail.com, port 587 or 465).',
        'For Gmail / iCloud, use an App Password (with 2FA enabled on your mailbox).',
        'Click "Send Test Alert" — encrypted in your private vault.'
      ],
      items: [
        {
          id: 'faq-english-jdg',
          q: 'Can expats running a JDG in Poland use The Accountant in English?',
          a: 'Yes. Unlike legacy Polish-only platforms that require browser translation, The Accountant provides a native English and Polish interface while every invoice, KSeF FA(3) XML, JPK_V7M(3) file, and ZUS DRA form follows Polish statutory standards.'
        },
        {
          id: 'faq-ksef-app',
          q: 'Is the free Aplikacja Podatnika KSeF enough for Polish JDG accounting?',
          a: 'No. The government KSeF app only sends and receives e-invoices; it does not calculate ZUS DRA, PIT or Ryczałt advances, car deductions, NBP exchange rates, or generate JPK_V7M(3) returns. The Accountant handles both live KSeF 2.0 and monthly JDG bookkeeping in one workspace.'
        },
        {
          id: 'faq-ksef-2',
          q: 'Does it support Poland’s KSeF 2.0 (FA(3)) e-invoicing system?',
          a: 'Yes. Connect directly via Profil Zaufany (ePUAP) with automatic KSeF certificate provisioning, submit FA(3) XML invoices directly to KSeF 2.0, archive official UPO receipts, and pull incoming supplier cost invoices automatically.'
        },
        {
          id: 'faq-tax-regimes',
          q: 'Which Polish JDG tax regimes and ZUS reliefs are supported?',
          a: 'Ryczałt od przychodów ewidencjonowanych, Skala podatkowa (12% / 32%), and Podatek liniowy (19%) — alongside Ulga na Start, Preferencyjny ZUS, Mały ZUS Plus, Full ZUS, and both VAT-active and VAT-exempt (art. 113 / art. 43) taxpayers.'
        },
        {
          id: 'faq-nbp-fx',
          q: 'Does it handle EUR, USD, and GBP invoices with NBP exchange rates?',
          a: 'Yes. When billing international clients in EUR, USD, or GBP, The Accountant automatically fetches the official NBP T-1 business-day exchange rate, converts VAT and income bases to PLN, and applies Polish VAT or EU art. 28b reverse-charge rules.'
        },
        {
          id: 'faq-reminders-smtp',
          q: 'Will the app remind me before ZUS, PIT, and JPK_V7M deadlines?',
          a: 'Yes. In-app reminders activate automatically before the 20th (ZUS DRA + PIT) and 25th (JPK_V7M + VAT) with Polish holiday rollovers. To also receive automatic email reminders from your own address, configure your personal SMTP credentials in Settings → Notifications.',
          hasSmtpTip: true
        },
        {
          id: 'faq-accountant-portal',
          q: 'How does the Accountant Portal (Panel Biura Rachunkowego) work for accounting offices?',
          a: 'Accounting offices register under the Accountant Portal role and see only their own linked and managed clients. For App Connected JDG clients, all company details, opening dates, ZUS codes, PKD codes, and KSeF invoices appear live with zero manual file sending. Accountants review/approve costs, attach UPOs, export JPK_V7M/ZUS DRA, and publish verified PIT/VAT/ZUS straight to the client’s Dashboard.'
        },
        {
          id: 'faq-offapp-proxy',
          q: 'Can an accountant also manage JDG clients who do not use the app?',
          a: 'Yes. Accountants can create separate Managed (Off-App) client workspaces by NIP with automatic CEIDG enrichment, track KSeF proxy and UPL-1 authorization, import KSeF FA(3) XML or add manual docs, generate JPK/ZUS packs, email monthly tax summaries, and upgrade clients later via 1-click Invite to App.'
        },
        {
          id: 'faq-switch-accountant',
          q: 'What happens when a JDG switches from one accountant to another?',
          a: 'Switching is controlled and transparent: the JDG sends a termination notice to their current accountant first. Once the current accountant accepts termination and CEIDG daily sync detects the new proxy (by NIP, email, or name), the system automatically sends an incoming service request to the new accountant to accept.'
        },
        {
          id: 'faq-accountant-pack',
          q: 'Can I still export monthly files for an external accountant?',
          a: 'Yes. Even if your accountant is not on the platform yet, you can export a complete monthly Accountant ZIP Pack in one click — sales PDFs, cost receipts, KPiR/EWP ledger, JPK_V7M(3) XML & PDF, and ZUS DRA.'
        },
        {
          id: 'faq-pricing',
          q: 'How much does it cost during Early Access?',
          a: 'Creating an account is completely free during Open Beta — no credit card required. You keep full ownership and export of your invoices, XML files, and encrypted backups at all times.'
        }
      ]
    },
    cta: {
      eyebrow: 'Free Open Beta · Ready in 60 seconds',
      title: 'Run your Polish JDG without tax-deadline stress.',
      sub: 'Create your free account, enter your NIP to auto-load CEIDG details, and generate your first compliant invoice or JPK summary today.',
      primary: 'Create your free account',
      secondary: 'Already have an account? Sign in',
      accountantLink: 'Running an accounting office? See the version for offices →',
      jdgLink: 'Running a JDG? See the version for business owners →',
      acc: {
        eyebrow: 'Free Open Beta · For accounting offices',
        title: 'Close every client month from one panel.',
        sub: 'Create an accountant account, add clients by NIP (CEIDG auto-fill) or let your JDG clients connect from the app.',
        primary: 'Open Accountant Portal',
        notes: ['No credit card required', 'Full client data isolation', 'English & Polish interface']
      },
      notes: [
        'No credit card required',
        'English & Polish interface',
        'Export your data anytime'
      ]
    },
    footer: {
      title: 'The Accountant — Polish JDG, KSeF 2.0, JPK_V7M, ZUS DRA & Accountant Portal',
      calculators: 'Free calculators',
      guides: 'Guides',
      github: 'Source code on GitHub',
      license: 'Commercial license',
      disclaimer: 'Automated bookkeeping, invoicing, KSeF 2.0, statutory filing preparation, and multi-client Accountant Portal software for Polish sole proprietorships (JDG) and accounting offices (Biura Rachunkowe). Calculations follow current Polish statutory rules; verify non-standard tax interpretations with a licensed doradca podatkowy.'
    }
  },
  pl: {
    skip: 'Przejdź do treści głównej',
    header: {
      forAccountants: 'Dla Biur',
      forJdg: 'Dla JDG',
      startFree: 'Zacznij za darmo'
    },
    hero: {
      eyebrow: 'Darmowa Otwarta Beta · Polskie JDG i KSeF 2.0',
      titleStart: 'Prowadź księgowość swojej JDG samodzielnie — ',
      titleAccent: 'po polsku i po angielsku.',
      lead: 'Dla jednoosobowych działalności w Polsce. Dwujęzyczne faktury, KSeF 2.0, koszty i auto, PIT, JPK_V7M i ZUS DRA wyliczane za Ciebie co miesiąc.',
      ctaPrimary: 'Załóż darmowe konto',
      ctaAccountant: 'Panel Biura Rachunkowego',
      ctaSecondary: 'Zobacz na żywo',
      standards: [
        'KSeF 2.0 FA(3)',
        'JPK_V7M(3) i V7K(3)',
        'ZUS DRA',
        'CEIDG API v3',
        'Kursy NBP'
      ]
    },
    audienceSwitch: {
      label: 'Dla kogo?',
      jdg: 'Prowadzę JDG',
      acc: 'Prowadzę biuro rachunkowe'
    },
    heroAcc: {
      eyebrow: 'Darmowa Otwarta Beta · Dla biur rachunkowych',
      titleStart: 'Jeden panel dla wszystkich klientów JDG — ',
      titleAccent: 'dane na żywo, bez paczek ZIP.',
      lead: 'Klienci korzystający z aplikacji udostępniają Ci na żywo dane firmy, kody ZUS, PKD i faktury KSeF. Klientów spoza aplikacji prowadzisz w izolowanych kartotekach z pełnomocnictwem KSeF / UPL-1. Zatwierdzasz koszty, generujesz JPK_V7M i ZUS DRA, publikujesz PIT/VAT/ZUS.',
      ctaPrimary: 'Otwórz Panel Biura',
      ctaSecondary: 'Zobacz panel',
      standards: ['Izolacja danych klientów', 'Pełnomocnik KSeF / UPL-1', 'JPK_V7M(3)', 'ZUS DRA', 'CEIDG API v3']
    },
    dashboard: {
      kicker: 'Przejrzysty obraz finansów',
      title: 'Zobacz, jak cały miesiąc JDG liczy się sam.',
      sub: 'Gdy tylko wystawisz fakturę lub dodasz koszt, przychód, koszty uzyskania, składki ZUS, zaliczka PIT oraz wynik na rękę przeliczają się automatycznie.',
      topbar: 'pulpit · 2026-10 · Ryczałt 12%',
      status: 'KSeF 2.0 zsynchronizowany',
      kpis: {
        rev: 'Przychód miesięczny',
        revDelta: '+16,4% vs Wrz',
        cost: 'Koszty do odliczenia',
        costDelta: '6 dok. KSeF + ręczne',
        tax: 'ZUS DRA + PIT',
        taxDelta: 'Do 20. · Gotowe',
        net: 'Zostaje na rękę',
        netDelta: 'Po VAT, PIT i ZUS'
      },
      chartTitle: 'Przychody vs koszty (6 miesięcy)',
      legendRev: 'Przychód',
      legendCost: 'Koszty',
      checks: [
        { label: 'Dane firmy i PKD zweryfikowane w CEIDG v3', meta: 'Auto-sync' },
        { label: 'Składki społeczne i zdrowotna ZUS DRA', meta: '1 926,76 zł' },
        { label: 'Plik JPK_V7M(3) XML zwalidowany', meta: '0 błędów schematu' },
        { label: 'Mikrorachunek i numer ZUS gotowe', meta: 'Wyliczone z NIP' }
      ]
    },
    invoice: {
      kicker: 'Automatyczne wyliczenia faktur',
      title: 'Faktury, które same się liczą, przeliczają waluty i trafiają do KSeF.',
      sub: 'Wpisz NIP kontrahenta, aby pobrać dane z CEIDG, wybierz stawkę VAT i obserwuj jak netto, VAT, brutto oraz plik FA(3) XML aktualizują się na żywo.',
      vatLabel: 'Przetestuj stawkę VAT:',
      includeExtra: '+ Dodaj 3. pozycję',
      removeExtra: '− Usuń 3. pozycję',
      topbar: 'kreator-faktur · FV/2026/10/014',
      status: 'FA(3) Gotowe',
      buyer: 'Example Studio Sp. z o.o. · NIP zweryfikowany na Białej Liście MF',
      net: 'Razem netto',
      vat: 'Podatek VAT',
      gross: 'Do zapłaty brutto (PLN)',
      stampLeft: 'KSeF 2.0 FA(3) XML · UPO zarchiwizowane',
      stampRight: 'Dwujęzyczny PDF PL/EN gotowy'
    },
    accountantPortal: {
      kicker: 'Stworzone dla polskich biur rachunkowych',
      title: 'Jeden Panel Biura dla każdego klienta JDG — w aplikacji i poza nią.',
      sub: 'Koniec z ręcznym zbieraniem paczek ZIP i PDF. Klienci JDG w aplikacji udostępniają na żywo dane firmy, datę otwarcia, kody ZUS, kody PKD i faktury KSeF — a klientów spoza aplikacji rozliczasz w izolowanych kartotekach z pełnomocnictwem KSeF / CEIDG.',
      modeConnected: 'Klient JDG w aplikacji',
      modeManaged: 'Klient poza aplikacją (Pełnomocnik KSeF)',
      cta: 'Otwórz Panel Biura',
      topbar: 'panel-biura · zamknięcie miesiąca · 2026-11',
      status: 'Pełna izolacja klientów',
      connectedRows: [
        {
          name: 'Nordic Dev Consulting JDG',
          meta: 'NIP 5250001009 · ZUS 05 70 00 · PKD 62.01.Z · Ryczałt 12%',
          badge1: 'W aplikacji',
          badge2: 'Opublikowano · PIT/VAT/ZUS na żywo'
        },
        {
          name: 'Atelier Kowalska Design',
          meta: 'NIP 7010002011 · ZUS 05 10 00 · PKD 74.10.Z · Liniowy 19%',
          badge1: 'W aplikacji',
          badge2: '4 koszty do zatwierdzenia'
        }
      ],
      managedRows: [
        {
          name: 'Kraków Transport Services JDG',
          meta: 'NIP 6760003044 · Auto-dane CEIDG · UPL-1 i Pełnomocnik KSeF',
          badge1: 'Poza aplikacją',
          badge2: 'Import KSeF FA(3) XML + e-mail'
        },
        {
          name: 'Gabinet Stomatologiczny Warszawa JDG',
          meta: 'NIP 1130009088 · Zwolniony z VAT (art. 43) · ZUS DRA PDF gotowe',
          badge1: 'Poza aplikacją',
          badge2: '1 klik: Zaproś klienta do apki'
        }
      ],
      handoffTitle: 'Kontrolowane wypowiedzenie i automatyczne przekazanie z CEIDG:',
      handoffText: 'Gdy klient JDG zmienia biuro, najpierw wysyła wypowiedzenie do obecnego księgowego do akceptacji. Po aktualizacji pełnomocnika w CEIDG (NIP, e-mail lub imię i nazwisko), zgłoszenie klienta trafia automatycznie do nowego biura.'
    },
    audience: {
      kicker: 'Dla całego ekosystemu polskich JDG',
      title: 'Jasne dla ekspatów. Szybkie dla polskich przedsiębiorców.',
      sub: 'Niezależnie od tego, czy dopiero przyjechałeś do Polski, czy prowadzisz JDG od lat — pracujesz na tych samych, aktualnych danych ustawowych i w 1 klik połączysz się ze swoim księgowym.',
      cards: [
        {
          tone: 'indigo',
          title: 'Ekspaci i międzynarodowi przedsiębiorcy w Polsce',
          desc: 'Rozumiesz każdy podatek i termin w Polsce po angielsku lub polsku, bez zgadywania czego wymaga Urząd Skarbowy lub ZUS.',
          points: [
            'Pełny interfejs EN / PL oraz dwujęzyczne faktury dla klientów z Polski i zagranicy',
            'Przejrzyste wyliczenia Ryczałtu, Skali, Liniowego, Ulgi na Start i Małego ZUS Plus',
            'Automatyczne kursy NBP dla faktur w EUR, USD i GBP',
            'Uwzględnianie polskich świąt ustawowych przy przesuwaniu terminów ZUS i PIT'
          ]
        },
        {
          tone: 'emerald',
          title: 'Polscy freelancerzy i specjaliści B2B',
          desc: 'Zautomatyzuj fakturowanie, KSeF 2.0, koszty i pliki JPK/ZUS w kilka minut — lub połącz konto na żywo ze swoim biurem rachunkowym.',
          points: [
            'Pobieranie danych firmy, PKD i pełnomocnika jednym kliknięciem z CEIDG v3 i GUS',
            'Cykliczne faktury wystawiane automatycznie według Twojego harmonogramu',
            'Automatyczny podział kosztów auta (50% VAT / 20% / 75% / 100% KUP) i importu usług',
            'Połączenie z księgowym w 1 klik — bez ręcznego wysyłania dokumentów co miesiąc'
          ]
        },
        {
          tone: 'info',
          title: 'Polskie Biura Rachunkowe i Księgowi',
          desc: 'Obsługuj klientów z aplikacji i spoza niej w jednym panelu — z pełną izolacją danych, podglądem KSeF/CEIDG na żywo i publikacją rozliczeń.',
          points: [
            'Podgląd na żywo: NIP, data otwarcia, kody ZUS, kody PKD i faktury KSeF klienta',
            'Zatwierdzanie kosztów, odliczenia auta 20%/75%/100%, uwagi i publikacja PIT/VAT/ZUS',
            'Oddzielne kartoteki klientów spoza aplikacji (pełnomocnik KSeF / UPL-1)',
            'Dwuetapowe wypowiedzenie, auto-przekazanie przez CEIDG i własne fakturowanie'
          ]
        }
      ]
    },
    capabilities: {
      kicker: 'Sześć połączonych modułów',
      title: 'Wszystko, czego polska JDG potrzebuje co miesiąc.',
      sub: 'Bez przeładowanych menu ERP — dokładnie te narzędzia, które zamieniają faktury i koszty w gotowe deklaracje.',
      items: [
        {
          icon: FileText,
          title: 'Faktury PL/EN i cykliczne',
          body: 'Faktury VAT i zwolnione po polsku, angielsku lub dwujęzycznie — z automatycznym kursem NBP i stałym harmonogramem.',
          meta: 'FV/2026/10/014 · PDF PL/EN'
        },
        {
          icon: FileCheck2,
          title: 'Połączenie na żywo z KSeF 2.0',
          body: 'Logowanie bezpośrednio Profilem Zaufanym (ePUAP), wysyłka FA(3) XML do MF, zapisywanie UPO i pobieranie faktur kosztowych.',
          meta: 'FA(3) XML · UPO MF'
        },
        {
          icon: Receipt,
          title: 'Ewidencja kosztów i odliczenia auta',
          body: 'Pobieraj faktury kosztowe z KSeF lub wpisuj zagraniczne ręcznie — z automatycznym importem usług i 50%/75%/100% KUP.',
          meta: '50% VAT · 75% KUP Auto'
        },
        {
          icon: FileSpreadsheet,
          title: 'Oficjalne JPK_V7M i ZUS DRA',
          body: 'Zwalidowane pliki JPK_V7M(3) / JPK_V7K(3) XML, VAT-UE, KPiR/EWP oraz gotowe do druku formularze PDF JPK i ZUS DRA.',
          meta: 'JPK_V7M(3) + ZUS DRA PDF'
        },
        {
          icon: Bell,
          title: 'Przypomnienia o JPK, PIT i ZUS',
          body: 'Powiadomienia w aplikacji i e-mail przed 20. (ZUS + PIT) i 25. (JPK_V7M + VAT) z Mikrorachunkiem i indywidualnym numerem ZUS.',
          meta: '20. ZUS · 25. JPK · Czas PL'
        },
        {
          icon: Lock,
          title: 'Auto-sync CEIDG i szyfrowany sejf',
          body: 'Automatyczna synchronizacja danych i pełnomocnika z CEIDG v3, szyfrowanie AES-256, 2FA/Passkey i pełny eksport danych.',
          meta: 'AES-256-GCM · Passkey'
        }
      ]
    },
    deadlines: {
      kicker: 'Radar terminów ustawowych',
      title: 'Zawsze przed polskimi terminami podatkowymi.',
      sub: 'Wybierz dowolny dzień miesiąca, aby zobaczyć co wylicza system i na jaki rachunek trafia przelew.',
      items: [
        {
          day: '07',
          name: 'Karta Podatkowa i otwarcie miesiąca',
          short: 'Pobranie kosztów z KSeF i kontrola płatności',
          heading: '7. dzień miesiąca — Wczesna gotowość i Karta Podatkowa',
          desc: 'Rozpocznij miesiąc czysto: pobierz faktury kosztowe z KSeF 2.0, sprawdź nieopłacone faktury sprzedaży i status w CEIDG.',
          facts: [
            { label: 'Przypomnienie', value: '3 dni wcześniej' },
            { label: 'Święta i weekendy', value: 'Następny dzień roboczy' },
            { label: 'Rachunek wpłaty', value: 'Mikrorachunek Podatkowy' },
            { label: 'Automatyzacja', value: 'Auto-pobieranie KSeF' }
          ]
        },
        {
          day: '20',
          name: 'ZUS DRA + zaliczka PIT / Ryczałt',
          short: 'Składki społeczne, zdrowotna oraz podatek dochodowy',
          heading: '20. dzień miesiąca — Deklaracja ZUS DRA i przelew PIT / Ryczałt',
          desc: 'System wylicza dokładną składkę społeczną i zdrowotną (Ulga na Start, Preferencyjny, Mały ZUS Plus, Duży ZUS), generuje druk ZUS DRA PDF oraz kwotę zaliczki PIT lub Ryczałtu.',
          facts: [
            { label: 'Przelew ZUS', value: 'Indywidualny numer NRS ZUS' },
            { label: 'Przelew PIT', value: 'Mikrorachunek Podatkowy' },
            { label: 'Święta ustawowe', value: 'Polski kalendarz świąt' },
            { label: 'Gotowe pliki', value: 'ZUS DRA PDF + blankiet' }
          ]
        },
        {
          day: '25',
          name: 'JPK_V7M(3) + VAT i VAT-UE',
          short: 'Miesięczny plik XML JPK, informacja VAT-UE i rozliczenie VAT',
          heading: '25. dzień miesiąca — Wysyłka JPK_V7M(3) i zapłata VAT',
          desc: 'Faktury sprzedaży, import usług oraz koszty automatycznie trafiają do zwalidowanego pliku JPK_V7M(3) XML (lub kwartalnego JPK_V7K(3)) i informacji VAT-UE.',
          facts: [
            { label: 'Schemat XML', value: 'JPK_V7M(3) / JPK_V7K(3)' },
            { label: 'Nadwyżka P_39', value: 'Przenoszona automatycznie' },
            { label: 'Przelew VAT', value: 'Mikrorachunek Podatkowy' },
            { label: 'Walidacja', value: 'Kontrola przed pobraniem' }
          ]
        }
      ]
    },
    faq: {
      kicker: 'Najczęstsze pytania',
      title: 'Odpowiedzi dla przedsiębiorców JDG w Polsce',
      titleAcc: 'Odpowiedzi dla biur rachunkowych',
      smtpTipTrigger: 'Jak skonfigurować SMTP',
      smtpTipTitle: 'Szybka konfiguracja SMTP (2 minuty)',
      smtpTipSteps: [
        'Po zalogowaniu wejdź w Ustawienia → Powiadomienia → Poczta SMTP.',
        'Wpisz serwer poczty (np. smtp.gmail.com, port 587 lub 465).',
        'Dla Gmail / iCloud użyj Hasła Aplikacji (przy włączonym 2FA na skrzynce).',
        'Kliknij „Wyślij testowy alert” — dane są szyfrowane w Twoim sejfie.'
      ],
      items: [
        {
          id: 'faq-english-jdg',
          q: 'Czy ekspaci prowadzący JDG w Polsce mogą korzystać z aplikacji po angielsku?',
          a: 'Tak. W przeciwieństwie do tradycyjnych polskich programów wymagających tłumacza w przeglądarce, The Accountant ma natywny interfejs po polsku i angielsku, a wszystkie faktury, KSeF FA(3), JPK_V7M(3) i ZUS DRA spełniają wymogi polskiego MF i ZUS.'
        },
        {
          id: 'faq-ksef-app',
          q: 'Czy darmowa Aplikacja Podatnika KSeF wystarczy do księgowości JDG?',
          a: 'Nie. Rządowa aplikacja KSeF służy wyłącznie do wysyłania i odbierania e-faktur — nie wylicza ZUS DRA, zaliczek PIT/Ryczałtu, odliczeń samochodu, kursów NBP ani plików JPK_V7M(3). The Accountant łączy KSeF 2.0 z pełną samoksięgowością JDG.'
        },
        {
          id: 'faq-ksef-2',
          q: 'Czy system obsługuje KSeF 2.0 (schemat FA(3))?',
          a: 'Tak. Łączysz się bezpośrednio przez Profil Zaufany (ePUAP) z automatycznym certyfikatem KSeF, wysyłasz faktury FA(3) XML prosto do bramki KSeF 2.0, pobierasz oficjalne UPO i synchronizujesz faktury kosztowe.'
        },
        {
          id: 'faq-tax-regimes',
          q: 'Jakie formy opodatkowania JDG i ulgi ZUS są wspierane?',
          a: 'Ryczałt od przychodów ewidencjonowanych, Skala podatkowa (12% / 32%) oraz Podatek liniowy (19%), a także Ulga na Start, ZUS Preferencyjny, Mały ZUS Plus, Pełny ZUS oraz czynni i zwolnieni podatnicy VAT.'
        },
        {
          id: 'faq-nbp-fx',
          q: 'Czy system obsługuje faktury w EUR, USD i GBP z automatycznym kursem NBP?',
          a: 'Tak. Przy fakturach walutowych system automatycznie pobiera oficjalny średni kurs NBP z dnia roboczego poprzedzającego (T-1), przelicza podstawę VAT i przychodu na PLN oraz obsługuje odwrotne obciążenie UE (art. 28b).'
        },
        {
          id: 'faq-reminders-smtp',
          q: 'Czy system przypomni mi przed terminem ZUS, PIT i JPK_V7M?',
          a: 'Tak. Powiadomienia w aplikacji działają automatycznie przed 20. (ZUS DRA + PIT) i 25. (JPK_V7M + VAT) z uwzględnieniem polskich świąt. Aby otrzymywać także automatyczne przypomnienia e-mail ze swojej skrzynki, skonfiguruj własne SMTP w Ustawienia → Powiadomienia.',
          hasSmtpTip: true
        },
        {
          id: 'faq-accountant-portal',
          q: 'Jak działa Panel Biura Rachunkowego dla księgowych w Polsce?',
          a: 'Biuro rachunkowe rejestruje konto księgowe i widzi wyłącznie swoich przypisanych klientów. Dla klientów JDG korzystających z aplikacji wszystkie dane firmy, data otwarcia, kody ZUS, kody PKD i faktury KSeF są widoczne na żywo bez ręcznego przesyłania plików. Księgowy zatwierdza koszty, załącza UPO, generuje JPK_V7M i ZUS DRA oraz publikuje zweryfikowane kwoty PIT/VAT/ZUS prosto na pulpicie klienta.'
        },
        {
          id: 'faq-offapp-proxy',
          q: 'Czy księgowy może obsługiwać również klientów JDG spoza aplikacji?',
          a: 'Tak. W Panelu Biura można tworzyć oddzielne kartoteki klientów obsługiwanych poza aplikacją po samym NIP (z automatycznym pobraniem danych z CEIDG), oznaczać pełnomocnictwo KSeF i UPL-1, importować faktury KSeF FA(3) XML, generować JPK/ZUS, wysyłać podsumowanie podatkowe e-mailem oraz zaprosić klienta do aplikacji jednym kliknięciem.'
        },
        {
          id: 'faq-switch-accountant',
          q: 'Jak przebiega zmiana biura rachunkowego (wypowiedzenie i CEIDG)?',
          a: 'Zmiana jest w pełni przejrzysta: przedsiębiorca JDG wysyła najpierw wypowiedzenie do obecnego biura, aby było o tym poinformowane i zaakceptowało zakończenie współpracy. Gdy codzienna synchronizacja CEIDG wykryje nowego pełnomocnika (po NIP, e-mailu lub imieniu i nazwisku), system automatycznie wysyła zgłoszenie do nowego biura do akceptacji.'
        },
        {
          id: 'faq-accountant-pack',
          q: 'Czy mogę nadal wyeksportować paczkę ZIP dla zewnętrznego księgowego?',
          a: 'Tak. Jeśli Twój księgowy nie korzysta jeszcze z Panelu Biura, jednym kliknięciem wygenerujesz kompletną miesięczną paczkę ZIP z fakturami PDF, kosztami, KPiR/EWP, JPK_V7M(3) i ZUS DRA.'
        },
        {
          id: 'faq-pricing',
          q: 'Ile kosztuje dostęp w fazie Otwartej Bety?',
          a: 'Założenie konta w Otwartej Becie jest całkowicie darmowe i nie wymaga podawania karty płatniczej. W każdej chwili zachowujesz pełny dostęp i eksport wszystkich swoich faktur oraz plików XML.'
        }
      ]
    },
    cta: {
      eyebrow: 'Darmowa Otwarta Beta · Gotowe w 60 sekund',
      title: 'Prowadź polską JDG bez stresu przed terminami.',
      sub: 'Załóż darmowe konto, wpisz swój NIP, aby automatycznie pobrać dane z CEIDG, i wygeneruj pierwszą zgodną fakturę lub podsumowanie JPK jeszcze dziś.',
      primary: 'Załóż darmowe konto',
      secondary: 'Masz już konto? Zaloguj się',
      accountantLink: 'Prowadzisz biuro rachunkowe? Zobacz wersję dla biur →',
      jdgLink: 'Prowadzisz JDG? Zobacz wersję dla przedsiębiorców →',
      acc: {
        eyebrow: 'Darmowa Otwarta Beta · Dla biur rachunkowych',
        title: 'Zamykaj miesiąc każdego klienta w jednym panelu.',
        sub: 'Załóż konto księgowego, dodaj klientów po NIP (dane z CEIDG) albo pozwól klientom JDG połączyć się z Tobą z aplikacji.',
        primary: 'Otwórz Panel Biura',
        notes: ['Bez karty płatniczej', 'Pełna izolacja danych klientów', 'Interfejs po polsku i angielsku']
      },
      notes: [
        'Bez karty płatniczej',
        'Interfejs po polsku i angielsku',
        'Pełny eksport danych w każdej chwili'
      ]
    },
    footer: {
      title: 'The Accountant — Platforma dla polskich JDG i Biur Rachunkowych: KSeF 2.0, JPK_V7M i ZUS DRA',
      calculators: 'Darmowe kalkulatory',
      guides: 'Poradniki',
      github: 'Kod źródłowy na GitHub',
      license: 'Licencja komercyjna',
      disclaimer: 'Narzędzie do automatyzacji fakturowania, KSeF 2.0, księgowości uproszczonej, deklaracji JPK i ZUS oraz obsługi wielu klientów w Panelu Biura Rachunkowego. W niestandardowych interpretacjach podatkowych skonsultuj się z licencjonowanym doradcą podatkowym.'
    }
  }
};

export default function LandingPage({
  lang = 'en',
  onChangeLang,
  theme = 'light',
  onSignIn,
  onRegister,
  onOpenAccountantPortal,
  onStartDemo = null
}) {
  const isPl = lang === 'pl';
  const c = isPl ? COPY.pl : COPY.en;

  // Scroll-triggered reveal refs
  const liveTrackRef = useRef(null);
  const manualOverrideUntilRef = useRef(0);
  const [activeChapter, setActiveChapter] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0.08);
  const [isTourPlaying, setIsTourPlaying] = useState(false);

  const [invRef, invInView] = useInView(0.22);
  const [dialRef, dialInView] = useInView(0.18);
  const [closerRef, closerInView] = useInView(0.18);
  const [accRef, accInView] = useInView(0.2);
  const [compareRef, compareInView] = useInView(0.18);
  const [audRef, audInView] = useInView(0.18);
  const [capRef, capInView] = useInView(0.16);
  const [deadRef, deadInView] = useInView(0.18);
  // Audience split: JDG owners and accounting offices see only their own content
  const [audience, setAudience] = useState(() => {
    try { return localStorage.getItem('lp_audience') === 'acc' ? 'acc' : 'jdg'; } catch { return 'jdg'; }
  });
  const isAcc = audience === 'acc';
  const hero = isAcc ? { ...c.hero, ...c.heroAcc } : c.hero;
  const cta = isAcc ? { ...c.cta, ...c.cta.acc } : c.cta;
  const chooseAudience = (next) => {
    setAudience(next);
    try { localStorage.setItem('lp_audience', next); } catch {}
    heroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const toggleAudience = () => chooseAudience(isAcc ? 'jdg' : 'acc');
  const [accPreviewMode, setAccPreviewMode] = useState('connected'); // 'connected' | 'managed'

  // Apple Variable-Aperture Style Polish Tax Regime & Income Dial (Real 2026 statutory engine)
  const [dialRevenue, setDialRevenue] = useState(18000);
  const [dialRegimeId, setDialRegimeId] = useState('ryczalt_12');
  const [dialZusMode, setDialZusMode] = useState('preferential'); // 'start' | 'preferential' | 'standard'

  const dialCalc = React.useMemo(() => {
    const reg = TAX_DIAL_REGIMES.find((r) => r.id === dialRegimeId) || TAX_DIAL_REGIMES[1];
    const e = estimateJdgMonth({ revenue: dialRevenue, scheme: reg.scheme, rate: reg.rate, zusMode: dialZusMode });
    return { pit: e.pit, zus: e.zus, social: e.socialTotal, health: e.health, net: e.net, keepPct: e.keepPct };
  }, [dialRevenue, dialRegimeId, dialZusMode]);

  const animDialNet = useSpringNumber(dialCalc.net, true, 0.3);
  const animDialPit = useSpringNumber(dialCalc.pit, true, 0.3);
  const animDialZus = useSpringNumber(dialCalc.zus, true, 0.3);
  const animDialHealth = useSpringNumber(dialCalc.health, true, 0.3);

  // "Take a Closer Look" expandable + callouts & live finish swatch
  const [openCalloutId, setOpenCalloutId] = useState('ksef');
  const [closerSwatchId, setCloserSwatchId] = useState('indigo');
  const activeSwatch = PALETTE_SWATCHES.find((s) => s.id === closerSwatchId) || PALETTE_SWATCHES[0];

  // Cookie-free visit count for the landing page (path + traffic source only)
  useEffect(() => { sendPageView(); }, []);

  // Floating Bottom Action Pill visibility (shows after hero, hides near bottom CTA)
  const heroRef = useRef(null);
  const bottomCtaRef = useRef(null);
  const [showFloatingPill, setShowFloatingPill] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return undefined;
    let heroVisible = true;
    let ctaVisible = false;
    const sync = () => setShowFloatingPill(!heroVisible && !ctaVisible);
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === heroRef.current) heroVisible = entry.isIntersecting;
          if (entry.target === bottomCtaRef.current) ctaVisible = entry.isIntersecting;
        }
        sync();
      },
      { threshold: 0.12 }
    );
    if (heroRef.current) obs.observe(heroRef.current);
    if (bottomCtaRef.current) obs.observe(bottomCtaRef.current);
    return () => obs.disconnect();
  }, []);

  // Continuous 60fps scroll-driven choreography for Showcase 1 (batched in rAF, zero layout thrash)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let rafId = 0;

    const updateFromScroll = () => {
      rafId = 0;
      const el = liveTrackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const totalTravel = Math.max(1, rect.height - vh * 0.55);
      const raw = (vh * 0.28 - rect.top) / totalTravel;
      const clamped = Math.max(0, Math.min(1, raw));
      setScrollProgress(Math.max(0.06, clamped));

      // Only drive chapter from scroll on desktop (>=960px) and when not inside a manual click/tour window
      if (window.innerWidth > 960 && Date.now() > manualOverrideUntilRef.current && !isTourPlaying) {
        if (rect.top < vh * 0.7 && rect.bottom > vh * 0.25) {
          const nextIdx = Math.min(LIVE_CHAPTERS.length - 1, Math.floor(clamped * LIVE_CHAPTERS.length));
          setActiveChapter((prev) => (prev === nextIdx ? prev : nextIdx));
        }
      }
    };

    const onScroll = () => {
      // Interruptible: manual wheel/touch scroll yields tour back to scroll choreography
      if (!rafId) rafId = requestAnimationFrame(updateFromScroll);
    };

    const onUserWheelOrTouch = () => {
      if (isTourPlaying) setIsTourPlaying(false);
    };

    updateFromScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    window.addEventListener('wheel', onUserWheelOrTouch, { passive: true });
    window.addEventListener('touchstart', onUserWheelOrTouch, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('wheel', onUserWheelOrTouch);
      window.removeEventListener('touchstart', onUserWheelOrTouch);
    };
  }, [isTourPlaying]);

  // Interruptible guided walkthrough triggered by "See it live" or Play button (respects reduced motion)
  useEffect(() => {
    if (!isTourPlaying) return undefined;
    const reduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setIsTourPlaying(false);
      return undefined;
    }
    const timer = setInterval(() => {
      setActiveChapter((prev) => {
        const next = (prev + 1) % LIVE_CHAPTERS.length;
        setScrollProgress((next + 1) / LIVE_CHAPTERS.length);
        return next;
      });
    }, 2800);
    return () => clearInterval(timer);
  }, [isTourPlaying]);

  const currentChapter = LIVE_CHAPTERS[activeChapter] || LIVE_CHAPTERS[0];
  const chapterCopy = isPl ? currentChapter.pl : currentChapter.en;

  // Critically damped Apple spring KPIs — animate from live presentation value on every scroll/chapter change
  const animRev = useSpringNumber(currentChapter.kpis.rev, true, 0.36);
  const animCost = useSpringNumber(currentChapter.kpis.cost, true, 0.36);
  const animTax = useSpringNumber(currentChapter.kpis.tax, true, 0.36);
  const animNet = useSpringNumber(currentChapter.kpis.net, true, 0.4);

  const selectChapterManually = (idx) => {
    setIsTourPlaying(false);
    manualOverrideUntilRef.current = Date.now() + 900;
    setActiveChapter(idx);
    setScrollProgress((idx + 1) / LIVE_CHAPTERS.length);
  };

  const handleChapterKeyDown = (e, idx) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      selectChapterManually((idx + 1) % LIVE_CHAPTERS.length);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      selectChapterManually((idx - 1 + LIVE_CHAPTERS.length) % LIVE_CHAPTERS.length);
    }
  };

  // Showcase 2: Interactive Live Auto-Calculating Invoice Studio (runs on scroll + live VAT/line clicks)
  const [vatRate, setVatRate] = useState(0.23);
  const [showThirdLine, setShowThirdLine] = useState(true);
  const [invStep, setInvStep] = useState(0);

  useEffect(() => {
    if (!invInView) return undefined;
    const reduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setInvStep(3);
      return undefined;
    }
    const t1 = setTimeout(() => setInvStep(1), 120);
    const t2 = setTimeout(() => setInvStep(2), 480);
    const t3 = setTimeout(() => setInvStep(3), 860);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [invInView]);

  const activeItems = showThirdLine ? INVOICE_ITEMS : INVOICE_ITEMS.slice(0, 2);
  const visibleItemsCount = Math.min(invStep, activeItems.length);
  const computedNet = activeItems.slice(0, visibleItemsCount).reduce((sum, item) => sum + item.net, 0);
  const computedVat = Math.round(computedNet * vatRate * 100) / 100;
  const computedGross = computedNet + computedVat;

  const animInvNet = useSpringNumber(computedNet, invInView, 0.32);
  const animInvVat = useSpringNumber(computedVat, invInView, 0.32);
  const animInvGross = useSpringNumber(computedGross, invInView, 0.36);

  const [selectedDeadline, setSelectedDeadline] = useState(1);
  const [openFaq, setOpenFaq] = useState(5); // Open deadline & SMTP reminder FAQ by default for instant clarity
  const deadline = c.deadlines.items[selectedDeadline] || c.deadlines.items[1];

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = isPl ? 'pl' : 'en';
    document.title = isPl
      ? 'The Accountant — Księgowość JDG, KSeF 2.0 i Panel Biura (PL/EN)'
      : 'The Accountant — Polish JDG Accounting, KSeF 2.0 & Accountant Portal';
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute(
        'content',
        isPl
          ? 'Księgowość online dla polskich JDG i Panel Biura Rachunkowego (PL/EN). Faktury KSeF 2.0 FA(3), JPK_V7M(3), ZUS DRA, koszty auta, CEIDG auto-sync i obsługa klientów w aplikacji oraz poza nią.'
          : 'Native English & Polish JDG accounting and Accountant Portal (Biuro Rachunkowe) for Poland. Bilingual invoices, live KSeF 2.0 FA(3), JPK_V7M(3), ZUS DRA, NBP FX & multi-client closing.'
      );
    }
  }, [isPl]);

  const scrollToLiveDemo = () => {
    manualOverrideUntilRef.current = Date.now() + 1200;
    setActiveChapter(0);
    setScrollProgress(0.25);
    liveTrackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      setIsTourPlaying(true);
    }, 520);
  };

  const scrollToAccountantPortal = () => {
    accRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="lp-root" data-theme={theme}>
      <a href="#main-content" className="lp-skip-link">
        {c.skip}
      </a>

      <div className="lp-backdrop" aria-hidden="true" />

      {/* Minimal Header: Brand + PL pill + Start free (opens Login) */}
      <header className="lp-header">
        <div className="lp-container lp-header-inner">
          <a href="#top" className="lp-brand" aria-label="The Accountant">
            <img src="/logo.png" alt="" className="lp-brand-logo" width="30" height="30" />
            <span className="lp-brand-name" translate="no">The Accountant</span>
            <span className="lp-beta-tag">Beta</span>
          </a>

          <div className="lp-header-actions">
            <a href={isPl ? '/kalkulatory/' : '/en/calculators/'} className="lp-header-acc-link lp-header-calc" aria-label={isPl ? 'Darmowe kalkulatory' : 'Free calculators'}>
              <Calculator size={13} aria-hidden="true" />
              <span>{isPl ? 'Kalkulatory' : 'Calculators'}</span>
            </a>
            <button
              type="button"
              className="lp-header-acc-link"
              onClick={toggleAudience}
            >
              {isAcc ? <Building2 size={13} aria-hidden="true" /> : <Briefcase size={13} aria-hidden="true" />}
              <span>{isAcc ? c.header.forJdg : c.header.forAccountants}</span>
            </button>

            <button
              type="button"
              className="lp-lang-pill"
              onClick={() => onChangeLang(isPl ? 'en' : 'pl')}
              title={isPl ? 'Switch to English' : 'Przełącz na polski'}
              aria-label={isPl ? 'Switch language to English' : 'Przełącz język na polski'}
            >
              {isPl ? 'EN' : 'PL'}
            </button>

            <button
              type="button"
              className="lp-btn lp-btn-primary"
              onClick={isAcc && onOpenAccountantPortal ? onOpenAccountantPortal : onSignIn}
            >
              <span className="lp-start-full">{c.header.startFree}</span>
              <span className="lp-start-short">{isPl ? 'Zacznij' : 'Start'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main id="main-content">
        {/* Open Hero */}
        <section id="top" ref={heroRef} className="lp-hero">
          <div className="lp-container lp-hero-inner">
            <div className="lp-inv-controls lp-audience-switch" role="tablist" aria-label={c.audienceSwitch.label}>
              {[
                { id: 'jdg', label: c.audienceSwitch.jdg, Icon: Building2 },
                { id: 'acc', label: c.audienceSwitch.acc, Icon: Briefcase }
              ].map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={audience === id}
                  className={`lp-vat-chip${audience === id ? ' is-active' : ''}`}
                  onClick={() => audience !== id && chooseAudience(id)}
                >
                  <Icon size={14} aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>

            <div className="lp-eyebrow">
              <span className="lp-live-dot" aria-hidden="true" />
              <span>{hero.eyebrow}</span>
            </div>

            <h1 className="lp-hero-title">
              {hero.titleStart}
              <span className="lp-hero-accent">{hero.titleAccent}</span>
            </h1>

            <p className="lp-hero-lead">{hero.lead}</p>

            <div className="lp-hero-actions">
              <button
                type="button"
                className="lp-btn lp-btn-primary lp-btn-lg"
                onClick={isAcc && onOpenAccountantPortal ? onOpenAccountantPortal : onRegister}
              >
                {isAcc && <Briefcase size={16} aria-hidden="true" />}
                <span>{hero.ctaPrimary}</span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>

              {!isAcc && onStartDemo && (
                <button type="button" className="lp-btn lp-btn-outline lp-btn-lg" onClick={onStartDemo}>
                  <Eye size={16} aria-hidden="true" />
                  <span>{isPl ? 'Wypróbuj demo' : 'Try the demo'}</span>
                </button>
              )}

              <button
                type="button"
                className="lp-ghost-link"
                onClick={isAcc ? scrollToAccountantPortal : scrollToLiveDemo}
              >
                <span>{hero.ctaSecondary}</span>
                <ArrowDown size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="lp-standards">
              {hero.standards.map((item) => (
                <span key={item}>
                  <ShieldCheck size={14} aria-hidden="true" />
                  {item}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Scroll Showcase 3: Accountant Portal (Panel Biura Rachunkowego) */}
        <section id="accountant-portal" ref={accRef} className="lp-section" hidden={!isAcc}>
          <div className={`lp-container lp-split lp-reveal${accInView ? ' is-visible' : ''}`}>
            <div>
              <span className="lp-kicker">{c.accountantPortal.kicker}</span>
              <h2 className="lp-title">{c.accountantPortal.title}</h2>
              <p className="lp-sub">{c.accountantPortal.sub}</p>

              <div className="lp-inv-controls" role="tablist" aria-label={c.accountantPortal.kicker}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={accPreviewMode === 'connected'}
                  className={`lp-vat-chip${accPreviewMode === 'connected' ? ' is-active' : ''}`}
                  onClick={() => setAccPreviewMode('connected')}
                >
                  {c.accountantPortal.modeConnected}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={accPreviewMode === 'managed'}
                  className={`lp-vat-chip${accPreviewMode === 'managed' ? ' is-active' : ''}`}
                  onClick={() => setAccPreviewMode('managed')}
                >
                  {c.accountantPortal.modeManaged}
                </button>
              </div>

              {onOpenAccountantPortal && (
                <div style={{ marginTop: '20px' }}>
                  <button
                    type="button"
                    className="lp-btn lp-btn-primary"
                    onClick={onOpenAccountantPortal}
                  >
                    <Briefcase size={15} aria-hidden="true" />
                    <span>{c.accountantPortal.cta}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            <div className="lp-stage-surface">
              <div className="lp-stage-topbar">
                <div className="lp-stage-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <span className="lp-stage-label">{c.accountantPortal.topbar}</span>
                <span className="lp-stage-status">
                  <ShieldCheck size={14} aria-hidden="true" />
                  {c.accountantPortal.status}
                </span>
              </div>

              <div className="lp-acc-stage-body">
                {(accPreviewMode === 'connected' ? c.accountantPortal.connectedRows : c.accountantPortal.managedRows).map((row) => (
                  <div key={row.name} className="lp-acc-row">
                    <div>
                      <div className="lp-acc-row-name">{row.name}</div>
                      <div className="lp-acc-row-meta">{row.meta}</div>
                    </div>
                    <div className="lp-acc-badges">
                      <span className={`lp-acc-pill ${accPreviewMode === 'connected' ? 'is-success' : 'is-info'}`}>
                        {row.badge1}
                      </span>
                      <span className="lp-acc-pill is-primary">{row.badge2}</span>
                    </div>
                  </div>
                ))}

                <div className="lp-acc-handoff">
                  <Sparkles size={16} aria-hidden="true" />
                  <div>
                    <strong>{c.accountantPortal.handoffTitle}</strong>{' '}
                    <span style={{ color: 'hsl(var(--text-secondary))' }}>{c.accountantPortal.handoffText}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Scroll Showcase 1: Apple Sticky Scroll-Choreographed Live Workspace */}
        <section id="live-demo" ref={liveTrackRef} className="lp-scroll-stage-section" hidden={isAcc}>
          <div className="lp-container">
            <div className="lp-section-head">
              <span className="lp-kicker">{c.dashboard.kicker}</span>
              <h2 className="lp-title">{c.dashboard.title}</h2>
              <p className="lp-sub">
                {isPl
                  ? 'Przewijaj w dół lub kliknij dowolny etap — liczby, wykresy i tabele podatkowe przeliczają się na żywo z płynną fizyką sprężyny.'
                  : 'Scroll down or pick any step — KPIs, bar charts, and Polish statutory tables morph live with interruptible spring physics.'}
              </p>
            </div>

            {/* Mobile compact tappable chapter strip (<= 960px) */}
            <div className="lp-chapter-pill-row" role="tablist" aria-label={c.dashboard.kicker}>
              {LIVE_CHAPTERS.map((ch, idx) => {
                const chText = isPl ? ch.pl : ch.en;
                const active = idx === activeChapter;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`lp-vat-chip${active ? ' is-active' : ''}`}
                    onClick={() => selectChapterManually(idx)}
                    onKeyDown={(e) => handleChapterKeyDown(e, idx)}
                  >
                    {ch.step} · {chText.pill}
                  </button>
                );
              })}
            </div>

            <div className="lp-scroll-stage-grid">
              {/* Left Scroll-Tracked Editorial Chapter Rail (Desktop > 960px) */}
              <div className="lp-chapter-rail" role="tablist" aria-orientation="vertical" aria-label={c.dashboard.kicker}>
                <div className="lp-scroll-track" aria-hidden="true">
                  <div
                    className="lp-scroll-track-fill"
                    style={{ transform: `scaleY(${scrollProgress})` }}
                  />
                </div>
                {LIVE_CHAPTERS.map((ch, idx) => {
                  const chText = isPl ? ch.pl : ch.en;
                  const active = idx === activeChapter;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`lp-chapter-btn${active ? ' is-active' : ''}`}
                      onClick={() => selectChapterManually(idx)}
                      onKeyDown={(e) => handleChapterKeyDown(e, idx)}
                    >
                      <span className="lp-chapter-step">
                        <span>{ch.step}</span>
                        <span>·</span>
                        <span>{chText.pill}</span>
                      </span>
                      <h3 className="lp-chapter-title">{chText.title}</h3>
                      <p className="lp-chapter-desc">{chText.desc}</p>
                    </button>
                  );
                })}
              </div>

              {/* Right Sticky Translucent Apple Live Workspace Stage */}
              <div className="lp-sticky-stage-wrap">
                <div className="lp-stage-surface" aria-live="polite">
                  <div className="lp-stage-topbar">
                    <div className="lp-stage-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </div>
                    <span className="lp-stage-label" translate="no">{chapterCopy.topbar}</span>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <span className="lp-stage-status">
                        <CheckCircle2 size={14} aria-hidden="true" />
                        <span>{chapterCopy.status}</span>
                      </span>
                      <button
                        type="button"
                        className="lp-stage-play-btn"
                        onClick={() => setIsTourPlaying((p) => !p)}
                        aria-label={isTourPlaying
                          ? (isPl ? 'Wstrzymaj podgląd automatyczny' : 'Pause live walkthrough')
                          : (isPl ? 'Odtwórz podgląd automatyczny' : 'Play live walkthrough')}
                      >
                        {isTourPlaying ? <Pause size={11} aria-hidden="true" /> : <Play size={11} aria-hidden="true" />}
                        <span>{isTourPlaying ? (isPl ? 'Pauza' : 'Pause') : (isPl ? 'Auto' : 'Auto')}</span>
                      </button>
                    </div>
                  </div>

                  <div className="lp-live-dash-body">
                    {/* Spring-Animated 4 KPI Strip */}
                    <div className="lp-live-kpi-grid">
                      <div className="lp-live-kpi tone-primary">
                        <span className="lp-kpi-label">{c.dashboard.kpis.rev}</span>
                        <span className="lp-live-kpi-val">{formatPLN(animRev, isPl)}</span>
                        <span className="lp-kpi-delta">{chapterCopy.revDelta}</span>
                      </div>
                      <div className="lp-live-kpi tone-info">
                        <span className="lp-kpi-label">{c.dashboard.kpis.cost}</span>
                        <span className="lp-live-kpi-val">{formatPLN(animCost, isPl)}</span>
                        <span className="lp-kpi-delta is-muted">{chapterCopy.costDelta}</span>
                      </div>
                      <div className="lp-live-kpi tone-warning">
                        <span className="lp-kpi-label">{c.dashboard.kpis.tax}</span>
                        <span className="lp-live-kpi-val">{formatPLN(animTax, isPl)}</span>
                        <span className="lp-kpi-delta is-muted">{chapterCopy.taxDelta}</span>
                      </div>
                      <div className="lp-live-kpi tone-success">
                        <span className="lp-kpi-label">{c.dashboard.kpis.net}</span>
                        <span className="lp-live-kpi-val">{formatPLN(animNet, isPl)}</span>
                        <span className="lp-kpi-delta">{chapterCopy.netDelta}</span>
                      </div>
                    </div>

                    {/* Morphing 6-Month Bar Graph (compositor transform: scaleY only) */}
                    <div className="lp-live-chart-wrap">
                      <div className="lp-bars-header">
                        <span>{c.dashboard.chartTitle}</span>
                        <span className="lp-bars-legend">
                          <span>
                            <span className="lp-legend-dot" style={{ background: 'hsl(var(--accent-primary))' }} />
                            {c.dashboard.legendRev}
                          </span>
                          <span>
                            <span className="lp-legend-dot" style={{ background: 'hsla(var(--text-muted) / 0.45)' }} />
                            {c.dashboard.legendCost}
                          </span>
                        </span>
                      </div>

                      <div className="lp-bars-grid" aria-hidden="true">
                        {currentChapter.bars.map((m, idx) => (
                          <div
                            key={m.key}
                            className={`lp-bar-col${idx === currentChapter.highlightIdx ? ' is-highlight' : ''}`}
                          >
                            <div className="lp-bar-pair">
                              <div
                                className="lp-bar is-rev"
                                style={{ height: '100%', transform: `scaleY(${m.rev / 100})` }}
                              />
                              <div
                                className="lp-bar is-cost"
                                style={{ height: '100%', transform: `scaleY(${m.cost / 100})` }}
                              />
                            </div>
                            <span className="lp-bar-month">{isPl ? m.pl : m.key}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Morphing Live Semantic Data Table */}
                    <div className="lp-live-table-card">
                      <div className="lp-live-table-head">
                        <span>{chapterCopy.tableTitle}</span>
                        <span className="lp-acc-pill is-primary">{chapterCopy.tableBadge}</span>
                      </div>
                      <div className="lp-live-table-scroll">
                        <table className="lp-live-table">
                          <thead>
                            <tr>
                              <th scope="col">{chapterCopy.cols[0]}</th>
                              <th scope="col">{chapterCopy.cols[1]}</th>
                              <th scope="col" className="is-num">{chapterCopy.cols[2]}</th>
                            </tr>
                          </thead>
                          <tbody key={currentChapter.id}>
                            {chapterCopy.rows.map((row, rIdx) => (
                              <tr key={row.primary} style={{ animationDelay: `${rIdx * 55}ms` }}>
                                <td>
                                  <strong>{row.primary}</strong>
                                  <span className="lp-live-table-sub">{row.sub}</span>
                                </td>
                                <td>
                                  <span className={`lp-acc-pill is-${row.tone}`}>{row.badge}</span>
                                </td>
                                <td className="is-num">{row.val}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Apple Variable-Aperture Inspired: Live 2026 Polish Tax Regime & Take-Home Dial */}
        <section id="tax-dial" ref={dialRef} className="lp-section" hidden={isAcc}>
          <div className={`lp-container lp-reveal${dialInView ? ' is-visible' : ''}`}>
            <div className="lp-section-head">
              <span className="lp-kicker">{isPl ? 'Kalkulator na żywo · Stawki 2026' : 'Live 2026 statutory engine'}</span>
              <h2 className="lp-title">
                {isPl ? 'Przesuń przychód. Zobacz ile zostaje na rękę.' : 'Dial your revenue. See exact Polish take-home.'}
              </h2>
              <p className="lp-sub">
                {isPl
                  ? 'Przełączaj Ryczałt, Liniowy, Skalę oraz ulgę ZUS — dokładnie ten sam silnik podatkowy 2026, który zasila aplikację.'
                  : 'Switch between Ryczałt, Flat 19%, Tax Scale, and ZUS reliefs — powered by the exact 2026 statutory engine inside the app.'}
              </p>
            </div>

            <div className="lp-tax-dial-card">
              <div className="lp-dial-controls">
                <div>
                  <div className="lp-dial-label-row">
                    <label htmlFor="lp-rev-slider" className="lp-dial-label">
                      {isPl ? 'Miesięczny przychód netto (PLN)' : 'Monthly net revenue (PLN)'}
                    </label>
                    <span className="lp-dial-rev-readout">{formatPLN(dialRevenue, isPl)}</span>
                  </div>
                  <input
                    id="lp-rev-slider"
                    type="range"
                    min={6000}
                    max={40000}
                    step={500}
                    value={dialRevenue}
                    onChange={(e) => setDialRevenue(Number(e.target.value))}
                    className="lp-dial-slider"
                  />
                  <div className="lp-dial-ticks" aria-hidden="true">
                    <span>6 000 zł</span>
                    <span>18 000 zł</span>
                    <span>30 000 zł</span>
                    <span>40 000 zł</span>
                  </div>
                </div>

                <div>
                  <div className="lp-dial-label" style={{ marginBottom: '8px' }}>
                    {isPl ? 'Forma opodatkowania JDG' : 'Polish tax regime'}
                  </div>
                  <div className="lp-dial-regime-bar" role="tablist" aria-label={isPl ? 'Forma opodatkowania' : 'Polish tax regime'}>
                    {TAX_DIAL_REGIMES.map((r) => {
                      const active = dialRegimeId === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`lp-dial-btn${active ? ' is-active' : ''}`}
                          onClick={() => setDialRegimeId(r.id)}
                        >
                          <span>{isPl ? r.pl : r.en}</span>
                          <small>{r.sub}</small>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="lp-dial-label" style={{ marginBottom: '8px' }}>
                    {isPl ? 'Ulga i poziom ZUS (bez chorobowej)' : 'ZUS relief stage'}
                  </div>
                  <div className="lp-dial-zus-row" role="tablist" aria-label={isPl ? 'Poziom ZUS' : 'ZUS stage'}>
                    {[
                      { id: 'start', en: 'Ulga na Start (05 40)', pl: 'Ulga na Start (05 40)' },
                      { id: 'preferential', en: 'Preferential (05 70)', pl: 'Preferencyjny (05 70)' },
                      { id: 'standard', en: 'Full ZUS (05 10)', pl: 'Duży ZUS (05 10)' }
                    ].map((z) => (
                      <button
                        key={z.id}
                        type="button"
                        role="tab"
                        aria-selected={dialZusMode === z.id}
                        className={`lp-vat-chip${dialZusMode === z.id ? ' is-active' : ''}`}
                        onClick={() => setDialZusMode(z.id)}
                      >
                        {isPl ? z.pl : z.en}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lp-dial-output" aria-live="polite">
                <div>
                  <div className="lp-dial-label">{isPl ? 'Szacunkowo na rękę / mies.' : 'Estimated monthly take-home'}</div>
                  <div className="lp-dial-hero-val">{formatPLN(animDialNet, isPl)}</div>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: 'hsl(var(--text-secondary))', marginTop: '4px' }}>
                    {dialCalc.keepPct}% {isPl ? 'przychodu zostaje w firmie' : 'of revenue kept after PIT & ZUS'}
                  </div>
                </div>

                <div className="lp-dial-split-bar" aria-hidden="true">
                  <div className="lp-dial-seg is-net" style={{ width: `${Math.max(4, (dialCalc.net / dialRevenue) * 100)}%` }} />
                  <div className="lp-dial-seg is-pit" style={{ width: `${Math.max(1, (dialCalc.pit / dialRevenue) * 100)}%` }} />
                  <div className="lp-dial-seg is-zus" style={{ width: `${Math.max(2, (dialCalc.zus / dialRevenue) * 100)}%` }} />
                </div>

                <div className="lp-dial-metrics">
                  <div className="lp-dial-metric">
                    <span>{isPl ? 'PIT / Ryczałt' : 'PIT / Ryczałt'}</span>
                    <strong>{formatPLN(animDialPit, isPl)}</strong>
                  </div>
                  <div className="lp-dial-metric">
                    <span>{isPl ? 'ZUS (społ. + zdr.)' : 'ZUS (social + health)'}</span>
                    <strong>{formatPLN(animDialZus, isPl)}</strong>
                  </div>
                  <div className="lp-dial-metric">
                    <span>{isPl ? 'W tym zdrowotna' : 'Health part'}</span>
                    <strong>{formatPLN(animDialHealth, isPl)}</strong>
                  </div>
                </div>
              </div>
            </div>
            <nav className="lp-calc-links" aria-label={isPl ? 'Darmowe kalkulatory' : 'Free calculators'}>
              {FREE_CALCULATORS.map((calc) => (
                <a key={calc.pl[0]} href={(isPl ? calc.pl : calc.en)[0]} className="lp-calc-link">
                  <Calculator size={16} aria-hidden="true" />
                  <span>{(isPl ? calc.pl : calc.en)[1]}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </a>
              ))}
            </nav>
          </div>
        </section>

        {/* Apple "Take a Closer Look" Inspired: Expandable + Callouts & Live Palette Finishes */}
        <section id="closer-look" ref={closerRef} className="lp-section" hidden={isAcc}>
          <div className={`lp-container lp-reveal${closerInView ? ' is-visible' : ''}`}>
            <div className="lp-section-head">
              <span className="lp-kicker">{isPl ? 'Przyjrzyj się bliżej' : 'Take a closer look'}</span>
              <h2 className="lp-title">
                {isPl ? 'Zaprojektowane w każdym detalu. Dopasowane do Ciebie.' : 'Engineered in every detail. Styled to match your focus.'}
              </h2>
              <p className="lp-sub">
                {isPl
                  ? 'Rozwiń dowolny moduł, aby zobaczyć jak działa pod maską, i przetestuj palety kolorów dostępne w ustawieniach aplikacji.'
                  : 'Expand any module to inspect how it works underneath — and preview the signature finishes available inside your workspace.'}
              </p>
            </div>

            <div className="lp-closer-grid" style={{ '--closer-accent': activeSwatch.color }}>
              <div>
                <div className="lp-callout-stack">
                  {(isPl ? CLOSER_CALLOUTS.pl : CLOSER_CALLOUTS.en).map((item) => {
                    const isOpen = openCalloutId === item.id;
                    return (
                      <div key={item.id} className={`lp-callout-pill${isOpen ? ' is-open' : ''}`}>
                        <button
                          type="button"
                          className="lp-callout-trigger"
                          aria-expanded={isOpen}
                          onClick={() => setOpenCalloutId(isOpen ? '' : item.id)}
                        >
                          <span className="lp-callout-plus" aria-hidden="true">
                            <Plus size={14} />
                          </span>
                          <span>{item.title}</span>
                        </button>
                        {isOpen && <div className="lp-callout-body">{item.body}</div>}
                      </div>
                    );
                  })}
                </div>

                <div className="lp-swatch-bar" role="radiogroup" aria-label={isPl ? 'Wybierz paletę podglądu' : 'Choose workspace finish'}>
                  <span className="lp-swatch-label">
                    {isPl ? `Paleta: ${activeSwatch.labelPl}` : `Finish: ${activeSwatch.labelEn}`}
                  </span>
                  {PALETTE_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      role="radio"
                      aria-checked={closerSwatchId === sw.id}
                      aria-label={isPl ? sw.labelPl : sw.labelEn}
                      className={`lp-swatch-btn${closerSwatchId === sw.id ? ' is-active' : ''}`}
                      onClick={() => setCloserSwatchId(sw.id)}
                    >
                      <span className="lp-swatch-core" style={{ backgroundColor: sw.color }} />
                    </button>
                  ))}
                </div>
              </div>

              <div className="lp-closer-stage">
                <div className="lp-closer-glow" style={{ backgroundColor: activeSwatch.color }} aria-hidden="true" />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'relative' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', fontWeight: 700, color: 'hsl(var(--text-muted))' }} translate="no">
                    the-accountant · architecture · {activeSwatch.id}
                  </span>
                  <span className="lp-acc-pill" style={{ backgroundColor: `${activeSwatch.color}22`, color: activeSwatch.color }}>
                    {isPl ? 'Aktywny podgląd' : 'Live Spotlight'}
                  </span>
                </div>
                {(isPl ? CLOSER_CALLOUTS.pl : CLOSER_CALLOUTS.en).map((item) => {
                  const spot = openCalloutId === item.id;
                  return (
                    <div key={item.id} className={`lp-closer-card${spot ? ' is-spotlight' : ''}`}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '14px', color: 'hsl(var(--text-primary))' }}>{item.title}</div>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '11.5px', color: 'hsl(var(--text-muted))', marginTop: '2px' }}>{item.metric}</div>
                      </div>
                      <span
                        className="lp-acc-pill"
                        style={spot ? { backgroundColor: activeSwatch.color, color: '#ffffff' } : { backgroundColor: 'hsla(var(--border-color) / 0.5)', color: 'hsl(var(--text-secondary))' }}
                      >
                        {item.badge}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Scroll Showcase 2: Live Auto-Calculating Invoice Studio */}
        <section ref={invRef} className="lp-section" hidden={isAcc}>
          <div className={`lp-container lp-split lp-reveal${invInView ? ' is-visible' : ''}`}>
            <div>
              <span className="lp-kicker">{c.invoice.kicker}</span>
              <h2 className="lp-title">{c.invoice.title}</h2>
              <p className="lp-sub">{c.invoice.sub}</p>

              <div className="lp-inv-controls" role="group" aria-label={c.invoice.vatLabel}>
                {[
                  { rate: 0.23, label: 'VAT 23%' },
                  { rate: 0.08, label: 'VAT 8%' },
                  { rate: 0, label: '0% / zw.' }
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={`lp-vat-chip${vatRate === opt.rate ? ' is-active' : ''}`}
                    onClick={() => setVatRate(opt.rate)}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="lp-vat-chip"
                  onClick={() => setShowThirdLine((prev) => !prev)}
                >
                  {showThirdLine ? c.invoice.removeExtra : c.invoice.includeExtra}
                </button>
              </div>
            </div>

            <div className="lp-stage-surface">
              <div className="lp-stage-topbar">
                <div className="lp-stage-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <span className="lp-stage-label">{c.invoice.topbar}</span>
                <span className="lp-stage-status">
                  <Check size={14} aria-hidden="true" />
                  {c.invoice.status}
                </span>
              </div>

              <div className="lp-inv-sheet">
                <div className="lp-inv-meta">
                  <div>
                    <div className="lp-inv-num">FV/2026/10/014</div>
                    <div className="lp-inv-buyer">{c.invoice.buyer}</div>
                  </div>
                </div>

                <div className="lp-inv-lines">
                  {activeItems.map((item, idx) => {
                    const shown = invStep > idx;
                    return (
                      <div key={item.id} className={`lp-inv-line${shown ? ' is-shown' : ''}`}>
                        <span className="lp-inv-line-name">{isPl ? item.pl : item.en}</span>
                        <span className="lp-inv-line-rate">
                          {vatRate === 0 ? 'zw.' : `${Math.round(vatRate * 100)}% VAT`}
                        </span>
                        <span className="lp-inv-line-val">{formatPLN(item.net, isPl)}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="lp-inv-totals">
                  <div className="lp-inv-total-row">
                    <span>{c.invoice.net}</span>
                    <strong>{formatPLN(animInvNet, isPl)}</strong>
                  </div>
                  <div className="lp-inv-total-row">
                    <span>{c.invoice.vat} ({vatRate === 0 ? '0%' : `${Math.round(vatRate * 100)}%`})</span>
                    <strong>{formatPLN(animInvVat, isPl)}</strong>
                  </div>
                  <div className="lp-inv-total-row is-grand">
                    <span>{c.invoice.gross}</span>
                    <strong>{formatPLN(animInvGross, isPl)}</strong>
                  </div>
                </div>

                <div className={`lp-inv-stamp${invStep >= 2 ? ' is-shown' : ''}`}>
                  <span>
                    <FileCheck2 size={14} aria-hidden="true" />
                    {c.invoice.stampLeft}
                  </span>
                  <span>{c.invoice.stampRight}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Open 3-Column Audience (Expats | Polish JDG | Biura Rachunkowe) */}
        <section ref={audRef} className="lp-section" hidden={isAcc}>
          <div className={`lp-container lp-reveal${audInView ? ' is-visible' : ''}`}>
            <div className="lp-section-head">
              <span className="lp-kicker">{c.audience.kicker}</span>
              <h2 className="lp-title">{c.audience.title}</h2>
              <p className="lp-sub">{c.audience.sub}</p>
            </div>

            <div className="lp-editorial-three">
              {c.audience.cards.filter((card) => card.tone !== 'info').map((card) => (
                <div key={card.title} className="lp-editorial-col">
                  <div className={`lp-col-head${card.tone === 'emerald' ? ' is-emerald' : (card.tone === 'info' ? ' is-info' : '')}`}>
                    {card.tone === 'emerald'
                      ? <Building2 size={22} aria-hidden="true" />
                      : card.tone === 'info'
                        ? <Briefcase size={22} aria-hidden="true" />
                        : <Globe size={22} aria-hidden="true" />}
                    <h3 className="lp-col-title">{card.title}</h3>
                  </div>
                  <p className="lp-col-desc">{card.desc}</p>
                  <ul className="lp-check-list">
                    {card.points.map((pt) => (
                      <li key={pt}>
                        <CheckCircle2 size={16} aria-hidden="true" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Open 6-Capability Hairline Grid (No Boxes) */}
        <section ref={capRef} className="lp-section" hidden={isAcc}>
          <div className={`lp-container lp-reveal${capInView ? ' is-visible' : ''}`}>
            <div className="lp-section-head">
              <span className="lp-kicker">{c.capabilities.kicker}</span>
              <h2 className="lp-title">{c.capabilities.title}</h2>
              <p className="lp-sub">{c.capabilities.sub}</p>
            </div>

            <div className="lp-cap-grid">
              {c.capabilities.items.map((item) => {
                const Icon = item.icon;
                return (
                  <article key={item.title} className="lp-cap-item">
                    <Icon size={20} className="lp-cap-icon" aria-hidden="true" />
                    <h3 className="lp-cap-title">{item.title}</h3>
                    <p className="lp-cap-body">{item.body}</p>
                    <span className="lp-cap-meta">{item.meta}</span>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Frameless Interactive Polish Tax Deadline Radar */}
        <section ref={deadRef} className="lp-section">
          <div className={`lp-container lp-reveal${deadInView ? ' is-visible' : ''}`}>
            <div className="lp-section-head">
              <span className="lp-kicker">{c.deadlines.kicker}</span>
              <h2 className="lp-title">{c.deadlines.title}</h2>
              <p className="lp-sub">{c.deadlines.sub}</p>
            </div>

            <div className="lp-deadline-grid">
              <div className="lp-deadline-list" role="tablist" aria-label={c.deadlines.title}>
                {c.deadlines.items.map((d, idx) => {
                  const active = idx === selectedDeadline;
                  return (
                    <button
                      key={d.day}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`lp-deadline-row${active ? ' is-active' : ''}`}
                      onClick={() => setSelectedDeadline(idx)}
                    >
                      <span className="lp-deadline-day">{d.day}</span>
                      <div>
                        <div className="lp-deadline-name">{d.name}</div>
                        <div className="lp-deadline-short">{d.short}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div key={selectedDeadline} className="lp-deadline-detail" role="tabpanel">
                <h3>{deadline.heading}</h3>
                <p>{deadline.desc}</p>
                <div className="lp-deadline-facts">
                  {deadline.facts.map((fact) => (
                    <div key={fact.label}>
                      <div className="lp-fact-label">{fact.label}</div>
                      <div className="lp-fact-val">{fact.value}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Apple "Compare" Side-by-Side Decision Matrix */}
        <section id="compare" ref={compareRef} className="lp-section" hidden={isAcc}>
          <div className={`lp-container lp-reveal${compareInView ? ' is-visible' : ''}`}>
            <div className="lp-section-head">
              <span className="lp-kicker">{isPl ? 'Porównaj rozwiązania' : 'Compare your setup'}</span>
              <h2 className="lp-title">
                {isPl ? 'Dlaczego przedsiębiorcy JDG wybierają The Accountant.' : 'See how The Accountant compares in Poland.'}
              </h2>
              <p className="lp-sub">
                {isPl
                  ? 'Przejrzyste zestawienie z bezpłatną Aplikacją Podatnika KSeF oraz tradycyjnymi polskimi programami.'
                  : 'Side-by-side comparison against the free Ministry of Finance KSeF app and legacy Polish-only platforms.'}
              </p>
            </div>

            <div className="lp-compare-wrap">
              <table className="lp-compare-table">
                <thead>
                  <tr>
                    <th scope="col">{isPl ? 'Funkcja' : 'Capability'}</th>
                    <th scope="col" className="lp-compare-col-hero" translate="no">The Accountant</th>
                    <th scope="col">{isPl ? 'Aplikacja Podatnika KSeF' : 'Free MF KSeF App'}</th>
                    <th scope="col">{isPl ? 'Tradycyjne programy PL' : 'Legacy PL-Only Tools'}</th>
                  </tr>
                </thead>
                <tbody>
                  {(isPl ? COMPARE_ROWS.pl : COMPARE_ROWS.en).map((row) => {
                    const renderCell = ([kind, text]) => (
                      <span className={`lp-cmp-badge is-${kind}`}>
                        {kind === 'yes' ? <Check size={14} aria-hidden="true" /> : kind === 'no' ? <X size={13} aria-hidden="true" /> : null}
                        <span>{text}</span>
                      </span>
                    );
                    return (
                      <tr key={row.feature}>
                        <td>{row.feature}</td>
                        <td className="lp-compare-col-hero">{renderCell(row.us)}</td>
                        <td>{renderCell(row.mf)}</td>
                        <td>{renderCell(row.legacy)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Frameless Hairline FAQ with Hover SMTP Guide */}
        <section className="lp-section">
          <div className="lp-container">
            <div className="lp-section-head is-centered">
              <span className="lp-kicker">{c.faq.kicker}</span>
              <h2 className="lp-title">{isAcc ? c.faq.titleAcc : c.faq.title}</h2>
            </div>

            <div className="lp-faq-list">
              {c.faq.items.filter((item) => (isAcc ? ACC_FAQ_IDS.has(item.id) : !ACC_ONLY_FAQ_IDS.has(item.id))).map((item, idx) => {
                const isOpen = openFaq === idx;
                const answerId = `lp-faq-panel-${idx}`;
                return (
                  <div key={item.id || item.q} id={item.id} className={`lp-faq-item${isOpen ? ' is-open' : ''}`}>
                    <button
                      type="button"
                      className="lp-faq-trigger"
                      aria-expanded={isOpen}
                      aria-controls={answerId}
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    >
                      <span>{item.q}</span>
                      <ChevronDown size={18} className="lp-faq-chevron" aria-hidden="true" />
                    </button>
                    {isOpen && (
                      <div id={answerId} className="lp-faq-answer">
                        {item.a}
                        {item.hasSmtpTip && (
                          <span className="lp-smtp-tip-wrap">
                            <button
                              type="button"
                              className="lp-smtp-tip-trigger"
                              aria-label={c.faq.smtpTipTrigger}
                            >
                              <HelpCircle size={13} aria-hidden="true" />
                              <span>{c.faq.smtpTipTrigger}</span>
                            </button>
                            <div className="lp-smtp-tip-card" role="tooltip">
                              <div className="lp-smtp-tip-title">{c.faq.smtpTipTitle}</div>
                              <ol className="lp-smtp-tip-steps">
                                {c.faq.smtpTipSteps.map((step) => (
                                  <li key={step}>{step}</li>
                                ))}
                              </ol>
                            </div>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Bottom Conversion CTA -> Register */}
        <section ref={bottomCtaRef} className="lp-cta-section">
          <div className="lp-container lp-cta-inner">
            <span className="lp-eyebrow" style={{ marginBottom: 0 }}>
              <span className="lp-live-dot" aria-hidden="true" />
              <span>{cta.eyebrow}</span>
            </span>
            <h2 className="lp-cta-title">{cta.title}</h2>
            <p className="lp-cta-sub">{cta.sub}</p>
            <div className="lp-cta-actions">
              <button
                type="button"
                className="lp-btn lp-btn-primary lp-btn-lg"
                onClick={isAcc && onOpenAccountantPortal ? onOpenAccountantPortal : onRegister}
              >
                <span>{cta.primary}</span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>

              {!isAcc && onStartDemo && (
                <button type="button" className="lp-btn lp-btn-outline lp-btn-lg" onClick={onStartDemo}>
                  <Eye size={16} aria-hidden="true" />
                  <span>{isPl ? 'Wypróbuj demo' : 'Try the demo'}</span>
                </button>
              )}
              <button
                type="button"
                className="lp-ghost-link"
                onClick={isAcc && onOpenAccountantPortal ? onOpenAccountantPortal : onSignIn}
              >
                {c.cta.secondary}
              </button>
            </div>
            <div className="lp-cta-notes">
              {cta.notes.map((n) => (
                <span key={n}>
                  <Check size={14} aria-hidden="true" />
                  <span>{n}</span>
                </span>
              ))}
            </div>
            <button
              type="button"
              className="lp-ghost-link"
              onClick={toggleAudience}
              style={{ marginTop: '6px', color: 'hsl(var(--accent-primary))', fontSize: '13.5px' }}
            >
              {isAcc ? c.cta.jdgLink : c.cta.accountantLink}
            </button>
          </div>
        </section>
      </main>

      {/* Clean Centered Footer */}
      <footer className="lp-footer">
        <div className="lp-container">
          <p className="lp-footer-title">{c.footer.title}</p>
          <p className="lp-footer-disclaimer">{c.footer.disclaimer}</p>
          <nav className="lp-footer-links" aria-label={c.footer.calculators}>
            <a href={isPl ? '/kalkulatory/' : '/en/calculators/'}>{c.footer.calculators}</a>
            <a href={isPl ? '/poradniki/' : '/en/guides/'}>{c.footer.guides}</a>
            <a href="https://github.com/nzokajohn/the-accountant" rel="noopener">{c.footer.github}</a>
            <a href="https://github.com/nzokajohn/the-accountant/blob/main/COMMERCIAL-LICENSE.md" rel="noopener">{c.footer.license}</a>
          </nav>
        </div>
      </footer>

      {/* Apple-Style Floating Translucent Bottom Pill CTA (appears past Hero, hides at Bottom CTA) */}
      <div
        className={`lp-float-pill${showFloatingPill ? ' is-shown' : ''}`}
        role="region"
        aria-label={isPl ? 'Szybkie akcje' : 'Quick actions'}
        aria-hidden={!showFloatingPill}
      >
        <span className="lp-float-pill-label" translate="no">The Accountant</span>
        <button
          type="button"
          className="lp-header-acc-link"
          style={{ display: 'inline-flex', minHeight: '34px' }}
          tabIndex={showFloatingPill ? 0 : -1}
          onClick={toggleAudience}
        >
          {isAcc ? <Building2 size={13} aria-hidden="true" /> : <Briefcase size={13} aria-hidden="true" />}
          <span>{isAcc ? c.header.forJdg : c.header.forAccountants}</span>
        </button>
        <button
          type="button"
          className="lp-btn lp-btn-primary"
          style={{ minHeight: '34px', padding: '0 14px', fontSize: '13px', borderRadius: '999px' }}
          tabIndex={showFloatingPill ? 0 : -1}
          onClick={isAcc && onOpenAccountantPortal ? onOpenAccountantPortal : onRegister}
        >
          <span>{isAcc ? c.cta.acc.primary : c.header.startFree}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
