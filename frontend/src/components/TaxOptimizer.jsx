import React, { useState, useEffect } from 'react';
import {
  simulateTaxDifference, getEffectiveExpenseTaxAmounts,
  projectRetirementWealth,
  getIkzeAnnualSummary,
  getIkeAnnualSummary,
  getStatutoryParams
} from '../utils/taxCalculator';
import { TrendingUp, Wallet, PiggyBank, Plus, Trash2, Calculator, BookOpen } from 'lucide-react';
import { toast } from 'sonner';
import { t } from '../utils/translations';
import InfoTooltip from './InfoTooltip';
import IconDockTabs from './IconDockTabs';
import EurekaKisPanel from './EurekaKisPanel';
import { getWarsawDateParts } from '../utils/taxBaseline';
import { guardNumericKeyDown, sanitizeDecimalInput } from '../utils/inputValidation';

export default function TaxOptimizer({ settings, invoices = [], expenses = [], onSaveSettings, onOpenSettings, initialSubTab = null, themeToggle }) {
  const lang = settings?.language || 'en';
  const [subTab, setSubTab] = useState(initialSubTab || 'regimes'); // 'regimes' | 'wealth'

  useEffect(() => {
    if (initialSubTab === 'regimes' || initialSubTab === 'wealth') {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);
  const [simRevenue, setSimRevenue] = useState(180000);
  const [simExpenses, setSimExpenses] = useState(15000);
  const [results, setResults] = useState([]);
  const [optimalScheme, setOptimalScheme] = useState(null);
  const [hasInitialized, setHasInitialized] = useState(false);

  // IKE & IKZE 30+ Year Projection State
  const targetYear = new Date().getFullYear();
  const ikzeSummary = getIkzeAnnualSummary(settings, targetYear);
  const ikeSummary = getIkeAnnualSummary(settings, targetYear);
  const activeIkzeLimit = ikzeSummary.limit || getStatutoryParams(targetYear).ikzeJdgLimit;
  const activeIkeLimit = ikeSummary.limit || getStatutoryParams(targetYear).ikeLimit;
  const isNonAgriculturalIkze = ikzeSummary.isNonAgricultural !== false;
  const [projIkzeAnnual, setProjIkzeAnnual] = useState(() => Math.min(activeIkzeLimit, ikzeSummary.totalPaid || activeIkzeLimit));
  const [projIkeAnnual, setProjIkeAnnual] = useState(() => Math.min(activeIkeLimit, ikeSummary.totalPaid || activeIkeLimit));
  const [projYears, setProjYears] = useState(30);
  const [projReturnPct, setProjReturnPct] = useState(7.0);
  const [reinvestRefund, setReinvestRefund] = useState(true);

  useEffect(() => {
    setProjIkzeAnnual(prev => Math.min(activeIkzeLimit, Math.max(0, Number(prev) || 0)));
  }, [activeIkzeLimit]);

  // Monthly deposit logger state
  const [logAccount, setLogAccount] = useState('ikze'); // 'ikze' | 'ike'
  const [logDate, setLogDate] = useState(() => getWarsawDateParts(new Date()).ymd);
  const [logAmount, setLogAmount] = useState(() => String(Math.round(activeIkzeLimit / 12)));

  const getElapsedMonths = (yearVal, opDate) => {
    const today = new Date();
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth() + 1;
    
    if (yearVal < currentYear) return 12;
    
    let startMonth = 1;
    if (opDate) {
      const parts = opDate.split('-');
      if (parts.length >= 2) {
        const opYear = parseInt(parts[0], 10);
        const opMonth = parseInt(parts[1], 10);
        if (opYear === yearVal) {
          startMonth = opMonth;
        }
      }
    }
    const elapsed = currentMonth - startMonth + 1;
    return Math.min(12, Math.max(1, elapsed));
  };

  const elapsedMonths = getElapsedMonths(targetYear, settings?.openingDate);

  // Sum YTD net revenue from sales invoices for the target year
  const ytdRevenue = (Array.isArray(invoices) ? invoices : []).reduce((sum, inv) => {
    const rawDate = inv.saleDate || inv.issueDate || '';
    if (!rawDate) return sum;
    const parts = String(rawDate).split('-');
    const invYear = parts.length === 3 ? (parts[0].length === 4 ? Number(parts[0]) : Number(parts[2])) : null;
    if (invYear === targetYear) {
      const grossVal = Number(inv.summaryPln?.gross ?? inv.summary?.gross ?? inv.grossAmount ?? inv.grossTotal ?? 0) || 0;
      const netVal = Number(inv.summaryPln?.net ?? inv.summary?.net ?? inv.netAmount ?? (inv.items ? inv.items.reduce((s, it) => s + (Number(it.netAmount || it.totalNet || 0)), 0) : (grossVal > 0 ? grossVal / 1.23 : 0))) || 0;
      return sum + netVal;
    }
    return sum;
  }, 0);

  // Sum YTD net expenses for the target year
  const ytdExpenses = (Array.isArray(expenses) ? expenses : []).reduce((sum, exp) => {
    const rawDate = exp.issueDate || exp.date_issued || '';
    if (!rawDate) return sum;
    const parts = String(rawDate).split('-');
    const expYear = parts.length === 3 ? (parts[0].length === 4 ? Number(parts[0]) : Number(parts[2])) : null;
    if (expYear === targetYear) {
      // Same deductible cost as the ledger (car 75/20 limits, non-deductible VAT added to cost, FX).
      return sum + getEffectiveExpenseTaxAmounts(exp, settings).netPln;
    }
    return sum;
  }, 0);

  useEffect(() => {
    if ((invoices.length > 0 || expenses.length > 0) && !hasInitialized) {
      const annualRev = (ytdRevenue / elapsedMonths) * 12;
      const annualExp = (ytdExpenses / elapsedMonths) * 12;
      
      setSimRevenue(Math.round(annualRev));
      setSimExpenses(Math.round(annualExp));
      setHasInitialized(true);
    }
  }, [invoices, expenses, ytdRevenue, ytdExpenses, elapsedMonths, hasInitialized]);

  useEffect(() => {
    const openingDate = settings?.openingDate || '2025-05-15';
    const sickness = settings?.sicknessOptIn !== false;
    const ryczaltRate = settings?.ryczaltRate || 0.085;

    const simResults = simulateTaxDifference(
      simRevenue,
      simExpenses,
      openingDate,
      sickness,
      ryczaltRate,
      settings
    );
    setResults(simResults);

    // Find the scheme with the highest net profit
    let best = simResults[0];
    simResults.forEach(res => {
      if (res.net > best.net) {
        best = res;
      }
    });
    setOptimalScheme(best);
  }, [simRevenue, simExpenses, settings]);

  const formatPLN = (val) => {
    const num = Number(val);
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 }).format(Number.isFinite(num) ? num : 0);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div className="tab-page-header">
        <div className="tab-header-left">
          <h2 className="tab-header-title">{t('optimizer', lang)}</h2>
          <p className="tab-header-subtitle">
            {lang === 'pl' 
              ? 'Porównaj opodatkowanie według skali, podatku liniowego i ryczałtu na podstawie szacunkowych rocznych wyników finansowych.' 
              : 'Compare Scale, Flat, and Ryczałt (Lump-sum) tax options based on your estimated annual financials.'
            }
          </p>
        </div>
        <div className="tab-header-actions">
          {themeToggle}
        </div>
      </div>

      <IconDockTabs
        tabs={[
          { id: 'regimes', label: lang === 'pl' ? 'Optymalizator PIT/ZUS' : 'Tax Regime Optimizer', icon: Calculator },
          { id: 'wealth', label: lang === 'pl' ? 'IKE & IKZE (Prognoza 30+ lat)' : 'IKE & IKZE Wealth (30+ Yrs)', icon: PiggyBank },
          { id: 'kis', label: lang === 'pl' ? 'Interpretacje KIS (EUREKA)' : 'KIS Rulings (EUREKA)', icon: BookOpen }
        ]}
        activeTab={subTab}
        onChange={setSubTab}
      />

      {subTab === 'kis' ? (
        <EurekaKisPanel lang={lang} />
      ) : subTab === 'wealth' ? (() => {
        const activeScheme = settings?.taxScheme || 'ryczalt';
        const activeRes = results.find(r =>
          activeScheme === 'flat' ? r.name.includes('Flat') : (activeScheme === 'scale' ? r.name.includes('Scale') : (r.name.includes('Ryczałt') || r.name.includes('Lump-sum')))
        ) || results[0];
        const annualNetTakeHome = activeRes ? activeRes.net : Math.max(0, simRevenue - simExpenses);
        const monthlyNetTakeHome = Math.round(annualNetTakeHome / 12);

        const projection = projectRetirementWealth({
          annualIkze: projIkzeAnnual,
          annualIke: projIkeAnnual,
          years: projYears,
          annualReturnRate: projReturnPct / 100,
          taxScheme: activeScheme,
          ryczaltRate: Number(settings?.ryczaltRate) || 0.085,
          annualTaxableIncome: Math.max(0, simRevenue - simExpenses),
          reinvestIkzeRefund: reinvestRefund,
          hasJdg: isNonAgriculturalIkze,
          annualPitDue: activeRes ? activeRes.tax : null
        });

        const ikzeEnabled = Boolean(settings?.ikzeEnabled);
        const ikeEnabled = Boolean(settings?.ikeEnabled);
        const effectiveLogAccount = (logAccount === 'ikze' && !ikzeEnabled && ikeEnabled)
          ? 'ike'
          : (logAccount === 'ike' && !ikeEnabled && ikzeEnabled)
            ? 'ikze'
            : logAccount;

        const handleAddContribution = () => {
          const amt = Number(logAmount);
          if (!Number.isFinite(amt) || amt <= 0) {
            toast.error(lang === 'pl' ? 'Podaj prawidłową kwotę wpłaty' : 'Enter a valid deposit amount');
            return;
          }
          if (!onSaveSettings) return;
          const field = effectiveLogAccount === 'ikze' ? 'ikzeContributions' : 'ikeContributions';
          const existing = Array.isArray(settings?.[field]) ? settings[field] : [];
          const next = [...existing, { id: `${Date.now()}`, date: logDate, amount: amt }];
          onSaveSettings({ ...settings, [field]: next });
          toast.success(lang === 'pl'
            ? `Zapisano wpłatę ${amt} PLN na ${effectiveLogAccount.toUpperCase()}`
            : `Logged ${amt} PLN to ${effectiveLogAccount.toUpperCase()}`);
        };

        const handleRemoveContribution = (acc, idx) => {
          if (!onSaveSettings) return;
          const field = acc === 'ikze' ? 'ikzeContributions' : 'ikeContributions';
          const existing = Array.isArray(settings?.[field]) ? settings[field] : [];
          const next = existing.filter((_, i) => i !== idx);
          onSaveSettings({ ...settings, [field]: next });
        };

        // SVG Chart geometry
        const w = 640, h = 210, padL = 56, padR = 16, padT = 14, padB = 26;
        const maxVal = Math.max(1000, ...projection.timeline.map(pt => Math.max(pt.combinedNet, pt.taxableNet)));
        const xFor = (yr) => padL + ((yr - 1) / Math.max(1, projection.years - 1)) * (w - padL - padR);
        const yFor = (val) => h - padB - (val / maxVal) * (h - padT - padB);
        const combinedPath = projection.timeline.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(pt.year).toFixed(1)} ${yFor(pt.combinedNet).toFixed(1)}`).join(' ');
        const taxablePath = projection.timeline.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(pt.year).toFixed(1)} ${yFor(pt.taxableNet).toFixed(1)}`).join(' ');
        const milestones = projection.timeline.filter(pt => pt.year === 1 || pt.year % 5 === 0 || pt.year === projection.years);

        return (
          <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
            {/* Cashflow & Tax Savings Overview */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', paddingBottom: '1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)' }}>
              <div>
                <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))' }}>{lang === 'pl' ? 'Dochód netto po ZUS i PIT' : 'Net Take-Home (After ZUS & PIT)'}</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'hsl(var(--accent-success))' }}>{formatPLN(annualNetTakeHome)}</div>
                <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>{formatPLN(monthlyNetTakeHome)} / {lang === 'pl' ? 'mies.' : 'mo'} ({activeScheme.toUpperCase()})</div>
              </div>
              <div>
                <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))' }}>{lang === 'pl' ? 'Roczna ulga PIT z IKZE' : 'Annual IKZE PIT Tax Refund'}</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#3b82f6' }}>{formatPLN(projection.annualIkzeTaxRefund)}</div>
                <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>{(projection.marginalPitRate * 100).toFixed(1)}% × {formatPLN(projection.annualIkze)}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))' }}>{lang === 'pl' ? `Łącznie IKE + IKZE (${projection.years} lat)` : `Combined IKE + IKZE (${projection.years} Yrs Net)`}</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#10b981' }}>{formatPLN(projection.combinedRetirementNet)}</div>
                <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>{lang === 'pl' ? 'Po 10% podatku IKZE, 0% Belki IKE' : 'After 10% IKZE exit tax, 0% Belka IKE'}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.78rem', color: 'hsl(var(--text-secondary))' }}>{lang === 'pl' ? 'Zysk podatkowy vs zwykłe konto (19%)' : 'Extra Wealth vs Taxable (19% Belka)'}</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#a855f7' }}>+{formatPLN(projection.totalTaxAdvantage)}</div>
                <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>{lang === 'pl' ? `Zwykłe konto: ${formatPLN(projection.standardTaxableNet)}` : `Standard taxable: ${formatPLN(projection.standardTaxableNet)}`}</div>
              </div>
            </div>

            {/* Simulator Sliders & Market Return Presets */}
            <div style={{ paddingBottom: '1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>
                  {lang === 'pl' ? 'Parametry prognozy rynkowej i składek' : 'Market Growth & Contribution Simulator'}
                </h3>
                <span style={{
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  padding: '0.2rem 0.65rem',
                  borderRadius: '999px',
                  backgroundColor: isNonAgriculturalIkze ? 'hsla(var(--accent-success) / 0.14)' : 'hsla(38, 92%, 50%, 0.14)',
                  color: isNonAgriculturalIkze ? 'hsl(var(--accent-success))' : 'hsl(38, 92%, 50%)'
                }}>
                  {isNonAgriculturalIkze
                    ? (lang === 'pl'
                        ? `✓ Pozarolnicza JDG${ikzeSummary.eligibility?.detectedPkd ? ` (PKD ${ikzeSummary.eligibility.detectedPkd})` : ''} · Limit IKZE: ${activeIkzeLimit.toLocaleString('pl-PL')} PLN`
                        : `✓ Non-agricultural JDG${ikzeSummary.eligibility?.detectedPkd ? ` (PKD ${ikzeSummary.eligibility.detectedPkd})` : ''} · IKZE Cap: ${activeIkzeLimit.toLocaleString('en-US')} PLN`)
                    : (lang === 'pl'
                        ? `Limit standardowy / rolniczy (1,2×) · IKZE: ${activeIkzeLimit.toLocaleString('pl-PL')} PLN`
                        : `Standard / Agricultural (1.2×) · IKZE Cap: ${activeIkzeLimit.toLocaleString('en-US')} PLN`)}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                <div>
                  <label className="form-label">
                    {lang === 'pl'
                      ? `Roczna wpłata IKZE (${isNonAgriculturalIkze ? 'Limit pozarolniczy JDG' : 'Limit standardowy'}: ${activeIkzeLimit} zł)`
                      : `Annual IKZE (${targetYear} ${isNonAgriculturalIkze ? 'Non-agricultural JDG' : 'Standard'} Cap: ${activeIkzeLimit} PLN)`}
                  </label>
                  <input type="text" inputMode="decimal" className="form-input" value={projIkzeAnnual} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang, onReject: (msg) => toast.warning(msg) })} onChange={e => { const cleaned = sanitizeDecimalInput(e.target.value, { allowNegative: false, maxDecimals: 2, lang, onReject: (msg) => toast.warning(msg) }); setProjIkzeAnnual(Math.min(activeIkzeLimit, Math.max(0, Number(cleaned) || 0))); }} />
                </div>
                <div>
                  <label className="form-label">{lang === 'pl' ? `Roczna wpłata IKE (Limit: ${activeIkeLimit} zł)` : `Annual IKE (${targetYear} Cap: ${activeIkeLimit} PLN)`}</label>
                  <input type="text" inputMode="decimal" className="form-input" value={projIkeAnnual} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang, onReject: (msg) => toast.warning(msg) })} onChange={e => { const cleaned = sanitizeDecimalInput(e.target.value, { allowNegative: false, maxDecimals: 2, lang, onReject: (msg) => toast.warning(msg) }); setProjIkeAnnual(Math.min(activeIkeLimit, Math.max(0, Number(cleaned) || 0))); }} />
                </div>
                <div>
                  <label className="form-label">{lang === 'pl' ? `Horyzont: ${projYears} lat` : `Horizon: ${projYears} years`}</label>
                  <input type="range" min={5} max={40} value={projYears} onChange={e => setProjYears(Number(e.target.value))} style={{ width: '100%' }} />
                </div>
                <div>
                  <label className="form-label">{lang === 'pl' ? `Zwrot roczny: ${projReturnPct}%` : `Expected Annual Return: ${projReturnPct}%`}</label>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    {[{ lbl: '5%', v: 5 }, { lbl: '7%', v: 7 }, { lbl: '9%', v: 9 }].map(p => (
                      <button key={p.v} type="button" onClick={() => setProjReturnPct(p.v)} className={projReturnPct === p.v ? 'btn btn-primary' : 'btn btn-secondary'} style={{ padding: '0.25rem 0.6rem', fontSize: '0.78rem' }}>{p.lbl}</button>
                    ))}
                    <input type="number" step="0.5" min={0} max={20} value={projReturnPct} onChange={e => setProjReturnPct(Math.max(0, Math.min(20, Number(e.target.value) || 0)))} className="form-input" style={{ width: '72px', padding: '0.25rem 0.45rem', fontSize: '0.8rem' }} />
                  </div>
                </div>
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.85rem', fontSize: '0.84rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={reinvestRefund} onChange={e => setReinvestRefund(e.target.checked)} />
                <span>{lang === 'pl' ? 'Reinwestuj coroczny zwrot PIT z IKZE' : 'Reinvest annual IKZE PIT tax refund every year'}</span>
              </label>
            </div>

            {/* SVG Growth Chart */}
            <div style={{ paddingBottom: '1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
                <strong style={{ fontSize: '0.95rem' }}>{lang === 'pl' ? 'Symulacja wzrostu kapitału (IKE + IKZE vs Konto opodatkowane 19%)' : 'Compound Growth: IKE + IKZE vs Standard Taxable (19% Belka)'}</strong>
                <div style={{ display: 'flex', gap: '1rem', fontSize: '0.78rem' }}>
                  <span style={{ color: '#10b981', fontWeight: 700 }}>● IKE + IKZE</span>
                  <span style={{ color: '#94a3b8', fontWeight: 600 }}>● {lang === 'pl' ? 'Konto opodatkowane (19% Belki)' : 'Taxable (19% Belka)'}</span>
                </div>
              </div>
              <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
                {[0, 0.5, 1].map(frac => {
                  const val = Math.round(maxVal * frac);
                  const y = yFor(val);
                  return (
                    <g key={frac}>
                      <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="hsla(var(--text-primary) / 0.1)" strokeDasharray="3 3" />
                      <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="hsl(var(--text-muted))">{new Intl.NumberFormat(lang === 'pl' ? 'pl-PL' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(val)}</text>
                    </g>
                  );
                })}
                <path d={taxablePath} fill="none" stroke="#94a3b8" strokeWidth="2" strokeDasharray="5 4" />
                <path d={combinedPath} fill="none" stroke="#10b981" strokeWidth="3" />
              </svg>
              <div style={{ overflowX: 'auto', marginTop: '0.75rem' }}>
                <table className="data-table" style={{ width: '100%', fontSize: '0.8rem' }}>
                  <thead>
                    <tr>
                      <th>{lang === 'pl' ? 'Rok' : 'Year'}</th>
                      <th style={{ textAlign: 'right' }}>{lang === 'pl' ? 'Wpłacono łącznie' : 'Total Contributed'}</th>
                      <th style={{ textAlign: 'right' }}>{lang === 'pl' ? 'IKZE netto (po 10%)' : 'IKZE Net (after 10%)'}</th>
                      <th style={{ textAlign: 'right' }}>{lang === 'pl' ? 'IKE netto (0% Belki)' : 'IKE Net (0% Belka)'}</th>
                      <th style={{ textAlign: 'right' }}>{lang === 'pl' ? 'Razem IKE+IKZE' : 'Combined Net'}</th>
                      <th style={{ textAlign: 'right' }}>{lang === 'pl' ? 'Przewaga podatkowa' : 'Tax Advantage'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {milestones.map(m => (
                      <tr key={m.year}>
                        <td><strong>{m.year}</strong></td>
                        <td style={{ textAlign: 'right' }}>{formatPLN(m.totalContributed)}</td>
                        <td style={{ textAlign: 'right', color: '#3b82f6' }}>{formatPLN(m.ikzeNet)}</td>
                        <td style={{ textAlign: 'right', color: '#10b981' }}>{formatPLN(m.ikeNet)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatPLN(m.combinedNet)}</td>
                        <td style={{ textAlign: 'right', color: '#a855f7', fontWeight: 700 }}>+{formatPLN(m.taxAdvantage)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Monthly IKZE & IKE Deposit Logger */}
            {!ikzeEnabled && !ikeEnabled ? (
              <div style={{ paddingLeft: '0.9rem', borderLeft: '3px solid hsl(var(--accent-info))' }}>
                <h3 style={{ marginTop: 0, marginBottom: '0.45rem', fontSize: '1.02rem' }}>
                  {lang === 'pl' ? 'Rejestr miesięcznych wpłat IKE / IKZE' : 'Monthly IKZE & IKE Deposit Log'}
                </h3>
                <p style={{ margin: 0, fontSize: '0.86rem', color: 'hsl(var(--text-secondary))', lineHeight: 1.5 }}>
                  {lang === 'pl'
                    ? 'Śledzenie miesięcznych wpłat IKE/IKZE jest obecnie wyłączone. Jeśli chcesz zacząć wpłacać i automatycznie uwzględniać odliczenie IKZE w rocznym PIT (PIT-36 / PIT-36L / PIT-28) oraz limity roczne, włącz IKZE lub IKE w Ustawieniach (Emerytura i ulgi podatkowe).'
                    : 'Monthly IKZE & IKE deposit tracking is currently disabled. If you would like to start contributing and have the system automatically calculate IKZE deductions in your annual PIT (PIT-36 / PIT-36L / PIT-28) and track statutory limits, enable IKZE and/or IKE in Settings → Retirement & Tax Deductions.'}
                </p>
                {onOpenSettings && (
                  <div style={{ marginTop: '0.75rem' }}>
                    <button type="button" onClick={onOpenSettings} className="btn btn-secondary" style={{ fontSize: '0.82rem' }}>
                      {lang === 'pl' ? 'Przejdź do Ustawień' : 'Open Settings'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
            <div>
              <h3 style={{ marginTop: 0, marginBottom: '0.75rem', fontSize: '1.05rem' }}>
                {lang === 'pl' ? `Rejestr miesięcznych wpłat IKE / IKZE (${targetYear})` : `Monthly IKZE & IKE Deposit Log (${targetYear})`}
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
                {ikzeEnabled && (
                  <div style={{ padding: '0.75rem', borderRadius: '8px', background: 'hsla(var(--text-primary) / 0.04)' }}>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))' }}>IKZE YTD ({targetYear})</div>
                    <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{formatPLN(ikzeSummary.totalPaid)} / {formatPLN(ikzeSummary.limit)}</div>
                  </div>
                )}
                {ikeEnabled && (
                  <div style={{ padding: '0.75rem', borderRadius: '8px', background: 'hsla(var(--text-primary) / 0.04)' }}>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--text-secondary))' }}>IKE YTD ({targetYear})</div>
                    <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{formatPLN(ikeSummary.totalPaid)} / {formatPLN(ikeSummary.limit)}</div>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.85rem' }}>
                <select value={effectiveLogAccount} onChange={e => { setLogAccount(e.target.value); setLogAmount(String(Math.round((e.target.value === 'ikze' ? activeIkzeLimit : activeIkeLimit) / 12))); }} className="form-input" style={{ width: 'auto' }}>
                  {ikzeEnabled && <option value="ikze">IKZE (PIT deduction)</option>}
                  {ikeEnabled && <option value="ike">IKE (0% Belka)</option>}
                </select>
                <input type="date" value={logDate} onChange={e => setLogDate(e.target.value)} className="form-input" style={{ width: 'auto' }} />
                <input type="text" inputMode="decimal" value={logAmount} onKeyDown={e => guardNumericKeyDown(e, { allowDecimal: true, allowNegative: false, lang, onReject: (msg) => toast.warning(msg) })} onChange={e => setLogAmount(sanitizeDecimalInput(e.target.value, { allowNegative: false, maxDecimals: 2, lang, onReject: (msg) => toast.warning(msg) }))} className="form-input" style={{ width: '130px' }} placeholder="PLN" />
                <button
                  type="button"
                  onClick={handleAddContribution}
                  className="btn btn-primary"
                  aria-label={lang === 'pl' ? 'Dodaj wpłatę' : 'Log Deposit'}
                  title={lang === 'pl' ? 'Dodaj wpłatę' : 'Log Deposit'}
                  style={{ width: '36px', height: '36px', padding: 0, borderRadius: '999px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Plus size={18} />
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: '180px', overflowY: 'auto' }}>
                {[...(ikzeEnabled && Array.isArray(settings?.ikzeContributions) ? settings.ikzeContributions.map((c, i) => ({ ...c, acc: 'ikze', idx: i })) : []), ...(ikeEnabled && Array.isArray(settings?.ikeContributions) ? settings.ikeContributions.map((c, i) => ({ ...c, acc: 'ike', idx: i })) : [])]
                  .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
                  .map(entry => (
                    <div key={`${entry.acc}-${entry.idx}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.4rem 0.65rem', borderRadius: '6px', background: 'hsla(var(--text-primary) / 0.04)', fontSize: '0.8rem' }}>
                      <span><strong>{entry.acc.toUpperCase()}</strong> • {entry.date}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                        <strong>{formatPLN(entry.amount)}</strong>
                        <button type="button" onClick={() => handleRemoveContribution(entry.acc, entry.idx)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ef4444' }}><Trash2 size={13} /></button>
                      </div>
                    </div>
                  ))}
              </div>
              {(!ikzeEnabled || !ikeEnabled) && (
                <div style={{ marginTop: '0.7rem', fontSize: '0.78rem', color: 'hsl(var(--text-secondary))', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <span>
                    {lang === 'pl'
                      ? `Chcesz też śledzić ${!ikzeEnabled ? 'IKZE' : 'IKE'}?`
                      : `Want to also track ${!ikzeEnabled ? 'IKZE' : 'IKE'}?`}
                  </span>
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: 'hsl(var(--accent-primary))',
                        textDecoration: 'underline',
                        cursor: 'pointer',
                        fontSize: 'inherit',
                        fontWeight: 600
                      }}
                    >
                      {lang === 'pl' ? 'Włącz w Ustawieniach' : 'Enable in Settings'}
                    </button>
                  )}
                </div>
              )}
            </div>
            )}
          </div>
        );
      })() : (
      <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>

      {/* YTD Auto-Estimator Banner */}
      {(invoices.length > 0 || expenses.length > 0) && (
        <div style={{
          paddingBottom: '1.25rem',
          borderBottom: '1px solid hsl(var(--border-color) / 0.5)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          fontSize: '0.9rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, color: 'hsl(var(--accent-info))' }}>
            <Wallet size={18} />
            {lang === 'pl' 
              ? `Dane uzupełnione automatycznie z finansów od początku roku (YTD) ${targetYear}` 
              : `Auto-populated from Year-to-Date (YTD) ${targetYear} Financials`
            }
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginTop: '0.25rem' }}>
            <div>
              <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.8rem' }}>
                {lang === 'pl' ? `Przychód netto YTD (${elapsedMonths} mies.)` : `YTD Net Revenue (${elapsedMonths} months)`}
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>{formatPLN(ytdRevenue)}</div>
            </div>
            <div>
              <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.8rem' }}>
                {lang === 'pl' ? `Koszty YTD (${elapsedMonths} mies.)` : `YTD Expenses (${elapsedMonths} months)`}
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>{formatPLN(ytdExpenses)}</div>
            </div>
            <div>
              <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.8rem' }}>
                {lang === 'pl' ? 'Ekstrapolowany roczny przychód' : 'Extrapolated Annual Revenue'}
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--accent-info))' }}>{formatPLN((ytdRevenue / elapsedMonths) * 12)}</div>
            </div>
            <div>
              <div style={{ color: 'hsl(var(--text-secondary))', fontSize: '0.8rem' }}>
                {lang === 'pl' ? 'Ekstrapolowane roczne koszty' : 'Extrapolated Annual Expenses'}
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700, color: 'hsl(var(--accent-info))' }}>{formatPLN((ytdExpenses / elapsedMonths) * 12)}</div>
            </div>
          </div>
          <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '0.5rem', marginTop: '0.25rem' }}>
            {lang === 'pl' 
              ? `Wzór ekstrapolacji: (Dane od początku roku / liczba miesięcy) * 12. Poniżej możesz ręcznie dostosować parametry.` 
              : `Extrapolation formula: (YTD / elapsed months) * 12. You can still adjust the parameters manually below.`
            }
          </div>
        </div>
      )}

      {/* Simulator Inputs */}
      <div style={{ paddingBottom: '1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)' }}>
        <h3 style={{ marginBottom: '1rem', fontSize: '1.15rem' }}>
          {lang === 'pl' ? 'Symulowane roczne parametry' : 'Simulated Annual Parameters'}
        </h3>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">
              {lang === 'pl' ? 'Szacowany roczny przychód (PLN)' : 'Estimated Annual Revenue (PLN)'}
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type="number"
                className="form-input"
                value={simRevenue}
                onChange={(e) => setSimRevenue(Math.max(0, parseInt(e.target.value) || 0))}
                style={{ paddingLeft: '2.5rem' }}
              />
              <span style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: 'hsl(var(--text-secondary))', fontWeight: 600 }}>zł</span>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">
              {lang === 'pl' ? 'Szacowane roczne koszty firmy (PLN)' : 'Estimated Annual Business Expenses (PLN)'}
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type="number"
                className="form-input"
                value={simExpenses}
                onChange={(e) => setSimExpenses(Math.max(0, parseInt(e.target.value) || 0))}
                style={{ paddingLeft: '2.5rem' }}
              />
              <span style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', color: 'hsl(var(--text-secondary))', fontWeight: 600 }}>zł</span>
            </div>
            <span style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))' }}>
              {lang === 'pl' 
                ? 'Pamiętaj: Koszty nie zmniejszają podstawy opodatkowania w ryczałcie!' 
                : 'Remember: Expenses do not reduce the tax base in Lump-sum tax!'
              }
            </span>
          </div>
        </div>
      </div>

      {/* Optimal recommendation banner */}
      {optimalScheme && (
        <div style={{
          paddingLeft: '1rem',
          borderLeft: '3px solid hsl(var(--accent-success))',
          paddingBottom: '1.15rem',
          borderBottom: '1px solid hsl(var(--border-color) / 0.5)',
          display: 'flex',
          alignItems: 'center',
          gap: '1rem'
        }}>
          <div style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            backgroundColor: 'hsla(var(--accent-success) / 0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'hsl(var(--accent-success))',
            flexShrink: 0
          }}>
            <TrendingUp size={24} />
          </div>
          <div>
            <h4 style={{ color: 'hsl(var(--accent-success))', marginBottom: '0.15rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {lang === 'pl' ? 'Rekomendacja optymalizacji podatkowej' : 'Tax Optimization Recommendation'}
            </h4>
            <p style={{ fontSize: '0.95rem' }}>
              {lang === 'pl' ? (
                <>
                  Na podstawie Twoich danych najbardziej opłacalną formą opodatkowania jest{' '}
                  <strong>
                    {optimalScheme.name.includes('Flat') 
                      ? 'Podatek liniowy' 
                      : (optimalScheme.name.includes('Scale') ? 'Skala podatkowa' : 'Ryczałt')
                    }
                  </strong>, co daje Ci <strong>{formatPLN(optimalScheme.net)}</strong> zysku netto rocznie.
                </>
              ) : (
                <>
                  Based on your numbers, the most profitable tax scheme is <strong>{optimalScheme.name}</strong>, leaving you with <strong>{formatPLN(optimalScheme.net)}</strong> net profit annually.
                </>
              )}
              {(optimalScheme.name.includes('Ryczałt') || optimalScheme.name.includes('Lump-sum')) && (
                <span>
                  {lang === 'pl' 
                    ? ` Ta opcja pozwala zaoszczędzić około ${formatPLN(optimalScheme.net - Math.min(...results.map(r => r.net)))} rocznie w porównaniu do najmniej opłacalnej opcji.`
                    : ` This option saves you approximately ${formatPLN(optimalScheme.net - Math.min(...results.map(r => r.net)))} per year compared to your least optimal option.`
                  }
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Visual Comparison Charts */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {results.map((res, index) => {
          const isBest = res.name === optimalScheme?.name;

          // Breakdown colors
          const taxPct = (res.tax / simRevenue) * 100;
          const socialPct = (res.social / simRevenue) * 100;
          const healthPct = (res.health / simRevenue) * 100;
          const expensesPct = (simExpenses / simRevenue) * 100;
          const netPct = (res.net / simRevenue) * 100;

          return (
            <div key={index} style={{
              padding: index > 0 ? '1.15rem 0 0' : '0.25rem 0 0',
              borderTop: index > 0 ? '1px solid hsl(var(--border-color) / 0.5)' : 'none',
              position: 'relative',
              overflow: 'hidden'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
                <div>
                  <h3 style={{ fontSize: '1.25rem', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <InfoTooltip term={res.name.includes('Flat') ? 'vat' : (res.name.includes('Scale') ? 'uop' : 'ryczalt')} lang={lang}>
                      {res.name.includes('Flat') 
                        ? (lang === 'pl' ? 'Podatek liniowy' : 'Flat Tax')
                        : (res.name.includes('Scale') 
                           ? (lang === 'pl' ? 'Skala podatkowa' : 'Tax Scale') 
                           : (lang === 'pl' ? 'Ryczałt' : 'Lump-sum Tax'))
                      }
                    </InfoTooltip>
                    {isBest && (
                      <span className="badge-unified badge-unified-success" style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
                        {lang === 'pl' ? 'Najbardziej opłacalny' : 'Most Profitable'}
                      </span>
                    )}
                  </h3>
                  <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', maxWidth: '600px' }}>
                    {res.name.includes('Flat')
                      ? (lang === 'pl' ? 'Stała stawka 19% niezależnie od dochodu. Składka zdrowotna wynosi 4,9% dochodu.' : res.details)
                      : (res.name.includes('Scale')
                         ? (lang === 'pl' ? 'Skala podatkowa (12%/32%) z kwotą wolną 30 000 zł. Składka zdrowotna wynosi 9% (brak odliczenia).' : res.details)
                         : (lang === 'pl' ? `Ryczałt ze stawką ${(settings?.ryczaltRate * 100) || 8.5}% przychodu. Koszty działalności nie pomniejszają podatku.` : res.details))
                    }
                  </p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '1.5rem', fontWeight: 700, color: isBest ? 'hsl(var(--accent-success))' : 'hsl(var(--text-primary))' }}>
                    {formatPLN(res.net)} <span style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', fontWeight: 500 }}>{lang === 'pl' ? '/ rok netto' : '/ year net'}</span>
                  </div>
                </div>
              </div>

              {/* Bar visualization */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', height: '24px', borderRadius: '4px', overflow: 'hidden', backgroundColor: 'hsl(var(--bg-base))', border: '1px solid hsl(var(--border-color) / 0.3)' }}>
                  {/* Expenses */}
                  {simExpenses > 0 && (
                    <div style={{ width: `${expensesPct}%`, backgroundColor: 'hsl(var(--accent-danger) / 0.7)', transition: 'width 0.5s ease' }} title={`Expenses: ${formatPLN(simExpenses)}`} />
                  )}
                  {/* Social (ZUS) */}
                  {res.social > 0 && (
                    <div style={{ width: `${socialPct}%`, backgroundColor: 'hsl(var(--accent-primary) / 0.7)', transition: 'width 0.5s ease' }} title={`Social: ${formatPLN(res.social)}`} />
                  )}
                  {/* Health ZUS */}
                  {res.health > 0 && (
                    <div style={{ width: `${healthPct}%`, backgroundColor: 'hsl(var(--accent-info) / 0.7)', transition: 'width 0.5s ease' }} title={`Health: ${formatPLN(res.health)}`} />
                  )}
                  {/* Income Tax */}
                  {res.tax > 0 && (
                    <div style={{ width: `${taxPct}%`, backgroundColor: 'hsl(var(--accent-warning) / 0.7)', transition: 'width 0.5s ease' }} title={`Tax: ${formatPLN(res.tax)}`} />
                  )}
                  {/* Net */}
                  {res.net > 0 && (
                    <div style={{ width: `${netPct}%`, backgroundColor: 'hsl(var(--accent-success) / 0.8)', transition: 'width 0.5s ease' }} title={`Net Profit: ${formatPLN(res.net)}`} />
                  )}
                </div>

                {/* Legend & Breakdown values */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: 'hsl(var(--accent-success))' }} />
                    {lang === 'pl' ? 'Zysk netto: ' : 'Net Profit: '}<strong>{formatPLN(res.net)}</strong> ({(netPct).toFixed(1)}%)
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: 'hsl(var(--accent-warning))' }} />
                    {lang === 'pl' ? 'Podatek dochodowy: ' : 'Income Tax: '}<strong>{formatPLN(res.tax)}</strong> ({(taxPct).toFixed(1)}%)
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: 'hsl(var(--accent-info))' }} />
                    {lang === 'pl' ? 'Składka zdrowotna ZUS: ' : 'Health Insurance: '}<strong>{formatPLN(res.health)}</strong> ({(healthPct).toFixed(1)}%)
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: 'hsl(var(--accent-primary))' }} />
                    {lang === 'pl' ? 'Składki społeczne ZUS: ' : 'Social Security: '}<strong>{formatPLN(res.social)}</strong> ({(socialPct).toFixed(1)}%)
                  </span>
                  {simExpenses > 0 && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: 'hsl(var(--accent-danger))' }} />
                      {lang === 'pl' ? 'Koszty firmy: ' : 'Business Costs: '}<strong>{formatPLN(simExpenses)}</strong> ({(expensesPct).toFixed(1)}%)
                    </span>
                  )}
                </div>
              </div>

            </div>
          );
        })}
      </div>
      </div>
      )}
    </div>
  );
}
