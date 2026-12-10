import React, { useState } from 'react';
import { Users, AlertTriangle, CheckCircle, TrendingDown, RefreshCw, Info } from 'lucide-react';
import {
  computeMonthlyZusBreakdown,
  computePriorDecemberSeed,
  calculatePitAdvance,
  getPitRevenueDateYmd,
  getPitExpenseDateYmd,
  getEffectiveExpenseTaxAmounts,
} from '../utils/taxCalculator';
import { t } from '../utils/translations';

const normalizeDateToYmd = (dStr) => {
  if (!dStr) return '';
  const p = dStr.split('-');
  if (p.length === 3) {
    if (p[0].length === 4) return dStr; // YYYY-MM-DD
    return `${p[2]}-${p[1]}-${p[0]}`; // DD-MM-YYYY -> YYYY-MM-DD
  }
  return dStr;
};

export default function JointPitCalculator({ settings, invoices = [], expenses = [], themeToggle }) {
  const lang = settings?.language || 'en';
  const formatPLN = (val) => {
    const num = parseFloat(val) || 0;
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(num);
  };

  const getJdgSummary = (taxYear = 2026) => {
    const targetYearStr = String(taxYear);
    let cumulativeRevenue = 0;
    let cumulativeCosts = 0;
    let totalSocialPaid = 0;
    let totalHealthPaid = 0;
    let totalPit = 0;
    let previousPitPaid = 0;

    const activeScheme = settings?.taxScheme || 'ryczalt';

    // Shared prior-December seed (same as Dashboard / Tax Filings).
    const { decZus: prevDecZus, janHealthIncome } = computePriorDecemberSeed({ year: taxYear, invoices: invoices || [], expenses: expenses || [], settings });

    let prevSocialDue = prevDecZus.social.total;
    let prevHealthDue = prevDecZus.health;
    let prevMonthIncomeForHealth = janHealthIncome;

    for (let m = 1; m <= 12; m++) {
      const monthStr = `${targetYearStr}-${String(m).padStart(2, '0')}`;
      const r = (invoices || [])
        .filter(inv => (getPitRevenueDateYmd(inv, settings, `${monthStr}-31`) || '').startsWith(monthStr))
        .reduce((sum, inv) => sum + (inv.summaryPln?.net || inv.summary?.net || 0), 0);
      const c = activeScheme === 'ryczalt'
        ? 0
        : (expenses || [])
          .filter(exp => (getPitExpenseDateYmd(exp, settings) || '').startsWith(monthStr))
          .reduce((sum, exp) => sum + getEffectiveExpenseTaxAmounts(exp, settings).netPln, 0);

      cumulativeRevenue += r;
      cumulativeCosts += c;

      const socialPaidInM = prevSocialDue;
      const healthPaidInM = prevHealthDue;
      totalSocialPaid += socialPaidInM;
      totalHealthPaid += healthPaidInM;

      const zusM = computeMonthlyZusBreakdown({
        settings,
        year: taxYear,
        month: m,
        prevMonthIncomeForHealth,
        cumulativeYtdRevenue: cumulativeRevenue,
        cumulativeYtdSocialPaid: totalSocialPaid
      });
      prevSocialDue = zusM.social.total;
      prevHealthDue = zusM.health;
      prevMonthIncomeForHealth = Math.max(0, r - c - socialPaidInM);

      const pitRes = calculatePitAdvance({
        taxScheme: activeScheme,
        revenueYtd: cumulativeRevenue,
        expensesYtd: cumulativeCosts,
        socialPaidYtd: totalSocialPaid,
        healthPaidYtd: totalHealthPaid,
        previousPitPaidYtd: previousPitPaid,
        ryczaltRate: settings?.ryczaltRate || 0.085,
        year: taxYear
      });
      totalPit += pitRes.advanceDue;
      previousPitPaid += pitRes.advanceDue;
    }

    return {
      revenue: Math.round(cumulativeRevenue),
      costs: Math.round(cumulativeCosts),
      social: Math.round(totalSocialPaid),
      taxPaid: Math.round(totalPit)
    };
  };

  const jdgData = getJdgSummary();

  // Taxpayers Data States
  const [primaryTaxpayer, setPrimaryTaxpayer] = useState({
    name: settings?.companyName || (lang === 'pl' ? 'Ty' : 'You'),
    revenue: jdgData.revenue,
    costs: jdgData.costs,
    social: jdgData.social,
    taxPaid: jdgData.taxPaid,
    isParsing: false
  });

  const [spouse, setSpouse] = useState({
    name: lang === 'pl' ? 'Małżonek' : 'Spouse',
    revenue: 45000,
    costs: 12000,
    social: 2500,
    taxPaid: 1500,
    isParsing: false
  });

  const handleSyncJdg = () => {
    const data = getJdgSummary();
    setPrimaryTaxpayer(prev => ({
      ...prev,
      revenue: data.revenue,
      costs: data.costs,
      social: data.social,
      taxPaid: data.taxPaid
    }));
  };

  const [childrenCount, setChildrenCount] = useState(1);

  // 2026 Polish Tax Scale Calculations
  const calculateIndividualTax = (revenue, costs, social) => {
    const netIncome = Math.max(0, revenue - costs);
    const taxBase = Math.round(Math.max(0, netIncome - social));
    
    let tax = 0;
    if (taxBase <= 120000) {
      tax = Math.max(0, taxBase * 0.12 - 3600);
    } else {
      tax = 10800 + (taxBase - 120000) * 0.32;
    }
    return Math.round(tax);
  };

  // Joint Filing Math
  const primaryIncome = Math.max(0, primaryTaxpayer.revenue - primaryTaxpayer.costs);
  const primaryBase = Math.max(0, primaryIncome - primaryTaxpayer.social);
  const primarySeparateTax = calculateIndividualTax(primaryTaxpayer.revenue, primaryTaxpayer.costs, primaryTaxpayer.social);

  const spouseIncome = Math.max(0, spouse.revenue - spouse.costs);
  const spouseBase = Math.max(0, spouseIncome - spouse.social);
  const spouseSeparateTax = calculateIndividualTax(spouse.revenue, spouse.costs, spouse.social);

  const totalSeparateTax = primarySeparateTax + spouseSeparateTax;

  // Joint Tax Base
  const jointIncome = primaryIncome + spouseIncome;
  const jointSocial = primaryTaxpayer.social + spouse.social;
  const jointBase = Math.max(0, jointIncome - jointSocial);
  
  // Joint Filing Tax calculation
  const halfJointBase = jointBase / 2;
  const roundedHalfBase = Math.round(halfJointBase);
  let taxOnHalf = 0;
  if (roundedHalfBase <= 120000) {
    taxOnHalf = Math.max(0, roundedHalfBase * 0.12 - 3600);
  } else {
    taxOnHalf = 10800 + (roundedHalfBase - 120000) * 0.32;
  }
  const totalJointTaxPreCredit = Math.round(taxOnHalf * 2);

  // Child Tax Credit
  const getChildCredit = (count, jointBaseIncome) => {
    if (count <= 0) return 0;
    if (count === 1) {
      if (jointBaseIncome > 112000) {
        return 0;
      }
      return 1112.04;
    }
    if (count === 2) return 2224.08;
    if (count === 3) return 4224.12;
    return 4224.12 + (count - 3) * 2700.00;
  };

  const childCredit = getChildCredit(childrenCount, jointBase);
  const finalJointTax = Math.max(0, Math.round(totalJointTaxPreCredit - childCredit));
  const taxSavings = Math.max(0, totalSeparateTax - finalJointTax);

  const isRyczalt = settings?.taxScheme === 'ryczalt';
  const isLiniowy = settings?.taxScheme === 'flat';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      
      {/* Title */}
      <div className="tab-page-header">
        <div className="tab-header-left">
          <h2 className="tab-header-title">{t('jointPit', lang)}</h2>
          <p className="tab-header-subtitle">
            {lang === 'pl' 
              ? 'Oblicz swój roczny zwrot podatku wspólnie z małżonkiem, skorzystaj z ulgi na dzieci i zoptymalizuj swoje zeznanie podatkowe.' 
              : 'Calculate your annual tax return together with your spouse, apply the child tax credit, and optimize your filing.'
            }
          </p>
        </div>
        <div className="tab-header-actions">
          {themeToggle}
        </div>
      </div>

      {/* Exclusion Warning / Eligibility Banner */}
      {isRyczalt || isLiniowy ? (
        <div style={{
          padding: '1rem 1.25rem',
          backgroundColor: 'hsla(var(--accent-danger) / 0.12)',
          border: '1px solid hsl(var(--accent-danger) / 0.3)',
          color: 'hsl(var(--text-primary))',
          borderRadius: 'var(--radius-md)',
          display: 'flex',
          gap: '1rem',
          alignItems: 'flex-start'
        }}>
          <AlertTriangle size={24} style={{ color: 'hsl(var(--accent-danger))', flexShrink: 0, marginTop: '2px' }} />
          <div>
            <h4 style={{ color: 'hsl(var(--accent-danger))', marginBottom: '0.25rem' }}>
              {lang === 'pl' ? 'Ostrzeżenie o braku możliwości wspólnego rozliczenia' : 'Joint Filing Exclusion Alert'}
            </h4>
            <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>
              {lang === 'pl' ? (
                <>
                  Twoje obecne ustawienia są skonfigurowane na <strong>{isRyczalt ? 'Ryczałt' : 'Podatek liniowy'}</strong>. Zgodnie z przepisami wspólne rozliczenie z małżonkiem jest <strong>WYKLUCZONE</strong>, jeśli którykolwiek z małżonków stosuje ryczałt lub podatek liniowy w działalności gospodarczej.
                </>
              ) : (
                <>
                  Your current settings are configured for <strong>{isRyczalt ? 'Lump-sum Tax' : 'Flat Tax'}</strong>. Joint filing with a spouse is <strong>EXCLUDED</strong> if either spouse uses Lump-sum or Flat tax for their business.
                </>
              )}
            </p>
            <p style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', marginTop: '0.25rem' }}>
              {lang === 'pl' 
                ? 'Aby skorzystać ze wspólnego rozliczenia, należy zmienić formę opodatkowania na skalę podatkową (12% / 32%) lub uzyskiwać dochody wyłącznie z umowy o pracę.'
                : 'To qualify for joint filing, you must switch your business tax regime to the **Tax Scale (12% / 32%)** or earn income solely through regular employment.'
              }
            </p>
          </div>
        </div>
      ) : (
        <div style={{
          padding: '1rem 1.25rem',
          backgroundColor: 'hsla(var(--accent-success) / 0.1)',
          border: '1px solid hsl(var(--accent-success) / 0.3)',
          color: 'hsl(var(--text-primary))',
          borderRadius: 'var(--radius-md)',
          display: 'flex',
          gap: '1rem',
          alignItems: 'center'
        }}>
          <CheckCircle size={22} style={{ color: 'hsl(var(--accent-success))', flexShrink: 0 }} />
          <span style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>
            {lang === 'pl' 
              ? 'Skala podatkowa aktywna. Kwalifikujesz się do wspólnego rocznego rozliczenia z małżonkiem!'
              : 'Tax scale active. You are eligible for joint annual tax filing with your spouse!'
            }
          </span>
        </div>
      )}

      {/* Main Form Fields */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.5rem' }}>
        
        {/* Primary Taxpayer Form (You / Ty) */}
        <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem' }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Users size={16} style={{ color: '#3b82f6' }} /> {lang === 'pl' ? 'Ty' : 'You'}
            </h3>
            
            {/* Actions */}
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button 
                onClick={handleSyncJdg} 
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.75rem', color: 'hsl(var(--accent-success))', cursor: 'pointer', padding: '0.25rem 0.5rem', backgroundColor: 'hsl(var(--bg-base))', borderRadius: '4px', border: '1px solid hsl(var(--border-color))', outline: 'none', fontFamily: 'inherit' }}
              >
                <RefreshCw size={12} /> {lang === 'pl' ? 'Synchronizuj firmę' : 'Sync Business'}
              </button>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">{lang === 'pl' ? 'Imię i nazwisko / NIP' : 'Full Name / Tax ID'}</label>
            <input
              type="text"
              className="form-input"
              value={primaryTaxpayer.name}
              onChange={(e) => setPrimaryTaxpayer(prev => ({ ...prev, name: e.target.value }))}
            />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Przychód brutto' : 'Gross Revenue'}</label>
              <input
                type="number"
                className="form-input"
                value={primaryTaxpayer.revenue}
                onChange={(e) => setPrimaryTaxpayer(prev => ({ ...prev, revenue: parseFloat(e.target.value) || 0 }))}
              />
            </div>
            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Koszty uzyskania przychodu' : 'Operating Expenses'}</label>
              <input
                type="number"
                className="form-input"
                value={primaryTaxpayer.costs}
                onChange={(e) => setPrimaryTaxpayer(prev => ({ ...prev, costs: parseFloat(e.target.value) || 0 }))}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Zapłacone składki społeczne' : 'Social Security Paid'}</label>
              <input
                type="number"
                className="form-input"
                value={primaryTaxpayer.social}
                onChange={(e) => setPrimaryTaxpayer(prev => ({ ...prev, social: parseFloat(e.target.value) || 0 }))}
              />
            </div>
            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Zapłacone zaliczki na podatek' : 'Tax Advances Paid'}</label>
              <input
                type="number"
                className="form-input"
                value={primaryTaxpayer.taxPaid}
                onChange={(e) => setPrimaryTaxpayer(prev => ({ ...prev, taxPaid: parseFloat(e.target.value) || 0 }))}
              />
            </div>
          </div>

          <div style={{ padding: '0.75rem', backgroundColor: 'hsl(var(--bg-base))', borderRadius: 'var(--radius-sm)', borderLeft: '3px solid #3b82f6', fontSize: '0.85rem' }}>
            <div style={{ color: 'hsl(var(--text-secondary))' }}>
              {lang === 'pl' ? 'Indywidualna podstawa opodatkowania: ' : 'Individual Tax Base: '}
              {formatPLN(primaryBase)}
            </div>
            <div style={{ fontWeight: 700, marginTop: '0.15rem' }}>
              {lang === 'pl' ? 'Indywidualna zaliczka na podatek: ' : 'Individual Tax Advance: '}
              {formatPLN(primarySeparateTax)}
            </div>
          </div>
        </div>

        {/* Spouse Form (Spouse / Małżonek) */}
        <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem' }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Users size={16} style={{ color: '#a855f7' }} /> {lang === 'pl' ? 'Małżonek' : 'Spouse'}
            </h3>
          </div>

          <div className="form-group">
            <label className="form-label">{lang === 'pl' ? 'Imię i nazwisko' : 'Full Name'}</label>
            <input
              type="text"
              className="form-input"
              value={spouse.name}
              onChange={(e) => setSpouse(prev => ({ ...prev, name: e.target.value }))}
            />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Przychód brutto' : 'Gross Revenue'}</label>
              <input
                type="number"
                className="form-input"
                value={spouse.revenue}
                onChange={(e) => setSpouse(prev => ({ ...prev, revenue: parseFloat(e.target.value) || 0 }))}
              />
            </div>
            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Koszty uzyskania przychodu' : 'Operating Expenses'}</label>
              <input
                type="number"
                className="form-input"
                value={spouse.costs}
                onChange={(e) => setSpouse(prev => ({ ...prev, costs: parseFloat(e.target.value) || 0 }))}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Zapłacone składki społeczne' : 'Social Security Paid'}</label>
              <input
                type="number"
                className="form-input"
                value={spouse.social}
                onChange={(e) => setSpouse(prev => ({ ...prev, social: parseFloat(e.target.value) || 0 }))}
              />
            </div>
            <div className="form-group">
              <label className="form-label">{lang === 'pl' ? 'Zapłacone zaliczki na podatek' : 'Tax Advances Paid'}</label>
              <input
                type="number"
                className="form-input"
                value={spouse.taxPaid}
                onChange={(e) => setSpouse(prev => ({ ...prev, taxPaid: parseFloat(e.target.value) || 0 }))}
              />
            </div>
          </div>

          <div style={{ padding: '0.75rem', backgroundColor: 'hsl(var(--bg-base))', borderRadius: 'var(--radius-sm)', borderLeft: '3px solid #a855f7', fontSize: '0.85rem' }}>
            <div style={{ color: 'hsl(var(--text-secondary))' }}>
              {lang === 'pl' ? 'Indywidualna podstawa opodatkowania: ' : 'Individual Tax Base: '}
              {formatPLN(spouseBase)}
            </div>
            <div style={{ fontWeight: 700, marginTop: '0.15rem' }}>
              {lang === 'pl' ? 'Indywidualna zaliczka na podatek: ' : 'Individual Tax Advance: '}
              {formatPLN(spouseSeparateTax)}
            </div>
          </div>
        </div>
      </div>

      {/* Children Credit & Results Card */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>
        
        {/* Child Credit Details */}
        <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <h3 style={{ fontSize: '1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Info size={18} style={{ color: 'hsl(var(--accent-info))' }} /> {lang === 'pl' ? 'Ulga na dzieci' : 'Child Tax Credit'}
          </h3>
          
          <div className="form-group">
            <label className="form-label">{lang === 'pl' ? 'Liczba dzieci' : 'Number of Children'}</label>
            <select
              className="form-input"
              value={childrenCount}
              onChange={(e) => setChildrenCount(parseInt(e.target.value) || 0)}
            >
              <option value="0">{lang === 'pl' ? 'Brak dzieci (0)' : 'No children (0)'}</option>
              <option value="1">{lang === 'pl' ? '1 dziecko' : '1 Child'}</option>
              <option value="2">{lang === 'pl' ? '2 dzieci' : '2 Children'}</option>
              <option value="3">{lang === 'pl' ? '3 dzieci' : '3 Children'}</option>
              <option value="4">{lang === 'pl' ? '4 lub więcej dzieci' : '4 or more children'}</option>
            </select>
          </div>

          <div style={{ fontSize: '0.85rem', color: 'hsl(var(--text-secondary))', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{lang === 'pl' ? 'Kwota ulgi:' : 'Deduction Credit:'}</span>
              <span style={{ fontWeight: 700, color: 'hsl(var(--accent-success))' }}>{formatPLN(childCredit)}</span>
            </div>
            {childrenCount === 1 && (
              <div style={{ fontSize: '0.75rem', color: 'hsl(var(--text-muted))', marginTop: '0.5rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '0.5rem' }}>
                {lang === 'pl' 
                  ? '* Przy 1 dziecku łączny dochód małżonków nie może przekraczać 112 000 zł, aby skorzystać z ulgi.' 
                  : '* For 1 child, joint tax base must be below 112,000 PLN to qualify.'
                }
              </div>
            )}
          </div>
        </div>

        {/* Joint Filing comparison results */}
        <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem', background: 'linear-gradient(135deg, hsla(var(--bg-surface) / 0.8), hsla(var(--accent-success) / 0.05))' }}>
          <h3 style={{ fontSize: '1.25rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <TrendingDown size={18} style={{ color: 'hsl(var(--accent-success))' }} /> {lang === 'pl' ? 'Raport optymalizacji rozliczenia' : 'Filing Optimization Report'}
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{lang === 'pl' ? 'Suma podatku przy rozliczeniu osobnym:' : 'Separate filing total:'}</span>
              <span>{formatPLN(totalSeparateTax)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{lang === 'pl' ? 'Podatek wspólny (przed ulgą):' : 'Joint filing tax (before credit):'}</span>
              <span>{formatPLN(totalJointTaxPreCredit)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed hsl(var(--border-color) / 0.5)', paddingBottom: '0.5rem' }}>
              <span>{lang === 'pl' ? 'Odliczenie ulgi na dzieci:' : 'Less Child Tax Credit:'}</span>
              <span style={{ color: 'hsl(var(--accent-success))' }}>-{formatPLN(childCredit)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.05rem', fontWeight: 700 }}>
              <span>{lang === 'pl' ? 'Podatek wspólny do zapłaty:' : 'Joint filing net tax:'}</span>
              <span style={{ color: 'hsl(var(--accent-success))' }}>{formatPLN(finalJointTax)}</span>
            </div>

            {taxSavings > 0 ? (
              <div style={{
                marginTop: '0.75rem',
                padding: '0.75rem',
                backgroundColor: 'hsla(var(--accent-success) / 0.15)',
                border: '1px solid hsl(var(--accent-success) / 0.3)',
                borderRadius: 'var(--radius-sm)',
                textAlign: 'center',
                fontWeight: 700,
                color: 'hsl(var(--accent-success))'
              }}>
                {lang === 'pl' ? `Wspólne rozliczenie pozwala zaoszczędzić ${formatPLN(taxSavings)}!` : `Joint filing saves you ${formatPLN(taxSavings)}!`}
              </div>
            ) : (
              <div style={{
                marginTop: '0.75rem',
                padding: '0.75rem',
                backgroundColor: 'hsla(var(--border-color) / 0.3)',
                borderRadius: 'var(--radius-sm)',
                textAlign: 'center',
                color: 'hsl(var(--text-secondary))'
              }}>
                {lang === 'pl' ? 'Brak korzyści podatkowej ze wspólnego rozliczenia w tym scenariuszu.' : 'No tax savings between joint and separate filing in this scenario.'}
              </div>
            )}
          </div>
        </div>

      </div>

    </div>
  );
}
