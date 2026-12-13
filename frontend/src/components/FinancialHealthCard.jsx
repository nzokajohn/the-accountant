import React from 'react';
import { Activity, ShieldCheck, Zap, PieChart } from 'lucide-react';

export default function FinancialHealthCard({ 
  totalRevenue = 0, 
  totalCosts = 0, 
  totalPit = 0, 
  totalZus = 0, 
  otherCostsSum,
  taxesSum,
  zusSum,
  profitSum,
  pieTotal,
  settings = {}, 
  lang = 'pl'
}) {
  const isEn = lang === 'en';

  // VAT is a pass-through for a VAT payer, not a cost of the business.
  const totalTaxBurden = totalPit + totalZus;
  // What is really left after costs, ZUS and PIT (negative = loss).
  const netIncome = totalRevenue - totalCosts - totalTaxBurden;
  
  // Ratios
  const operatingMarginPct = totalRevenue > 0 ? ((netIncome / totalRevenue) * 100).toFixed(1) : '0.0';
  const effectiveTaxRatePct = totalRevenue > 0 ? ((totalTaxBurden / totalRevenue) * 100).toFixed(1) : '0.0';
  const costRatioPct = totalRevenue > 0 ? ((totalCosts / totalRevenue) * 100).toFixed(1) : '0.0';

  // Monthly average burn rate (Operating Costs + ZUS)
  const avgMonthlyCosts = Math.max(1, (totalCosts + totalZus) / 12);
  const rawRunway = netIncome > 0 ? netIncome / avgMonthlyCosts : 0;
  const runwayFormatted = rawRunway > 36 
    ? (isEn ? `> 36+ mo` : `> 36+ mies.`) 
    : `~${rawRunway.toFixed(1)} ${isEn ? 'mo' : 'mies.'}`;

  const formatPLN = (val) => {
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(val || 0);
  };

  // Breakdown values
  const calcOtherCosts = otherCostsSum !== undefined ? otherCostsSum : totalCosts;
  const calcTaxes = taxesSum !== undefined ? taxesSum : totalPit;
  const calcZus = zusSum !== undefined ? zusSum : totalZus;
  // Show the real result (a loss is negative); the pie share below uses the clamped value.
  const calcProfit = profitSum !== undefined && profitSum > 0 ? profitSum : totalRevenue - totalCosts - calcTaxes - calcZus;
  const calcPieTotal = pieTotal !== undefined ? pieTotal : (calcOtherCosts + calcTaxes + calcZus + Math.max(0, calcProfit) || totalRevenue || 0);

  // Generate plain-language executive commentary
  let healthStatus = isEn ? 'Excellent' : 'Doskonała';
  let healthColor = 'hsl(var(--accent-success))';
  let commentary = '';

  const numMargin = parseFloat(operatingMarginPct);
  const localizedSchemeName = isEn
    ? (settings?.taxScheme === 'ryczalt'
        ? 'Lump-sum (Ryczałt)'
        : (settings?.taxScheme === 'flat' ? 'Flat Tax (19%)' : 'Tax Scale (12%/32%)'))
    : (settings?.taxScheme === 'ryczalt'
        ? 'Ryczałt ewidencjonowany'
        : (settings?.taxScheme === 'flat' ? 'Podatek liniowy (19%)' : 'Skala podatkowa (12%/32%)'));

  if (totalRevenue <= 0) {
    healthStatus = isEn ? 'No data yet' : 'Brak danych';
    healthColor = 'hsl(var(--text-muted))';
    commentary = isEn ? 'Add sales invoices to see your margin and tax burden.' : 'Dodaj faktury sprzedaży, aby zobaczyć marżę i obciążenia.';
  } else if (netIncome < 0) {
    healthStatus = isEn ? 'Loss' : 'Strata';
    healthColor = 'hsl(var(--accent-danger))';
    commentary = isEn
      ? `Costs, ZUS and PIT (${formatPLN(totalCosts + totalTaxBurden)}) exceed revenue (${formatPLN(totalRevenue)}) by ${formatPLN(-netIncome)}.`
      : `Koszty, ZUS i PIT (${formatPLN(totalCosts + totalTaxBurden)}) przewyższają przychód (${formatPLN(totalRevenue)}) o ${formatPLN(-netIncome)}.`;
  } else if (numMargin > 70) {
    commentary = isEn
      ? `High net operating margin of ${operatingMarginPct}%. Tax burden (${effectiveTaxRatePct}%) is well-optimized under ${localizedSchemeName} scheme.`
      : `Bardzo wysoka marża operacyjna netto (${operatingMarginPct}%). Łączne obciążenie podatkowo-składkowe (${effectiveTaxRatePct}%) jest optymalne dla formy: ${localizedSchemeName}.`;
  } else if (numMargin > 40) {
    commentary = isEn
      ? `Healthy operating margin of ${operatingMarginPct}%. Effective tax & ZUS rate is ${effectiveTaxRatePct}%.`
      : `Stabilna marża operacyjna (${operatingMarginPct}%). Efektywne obciążenie podatkiem i składkami ZUS wynosi ${effectiveTaxRatePct}%.`;
  } else {
    healthStatus = isEn ? 'Attention Needed' : 'Wymaga Uwagi';
    healthColor = 'hsl(var(--accent-warning))';
    commentary = isEn
      ? `Higher operational cost ratio (${costRatioPct}%). Review deductible expenses and tax optimization.`
      : `Wyższy udział kosztów operacyjnych (${costRatioPct}%). Warto zweryfikować koszty uzyskania przychodów i strukturę podatkową.`;
  }

  return (
    <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.15rem', borderRadius: 'var(--radius-lg)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Activity size={20} style={{ color: healthColor }} />
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
              {isEn ? 'Executive Financial Health & Ratios' : 'Wskaźniki Finansowe & Kondycja Biznesu'}
            </h3>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.25rem 0.75rem', borderRadius: '12px', fontSize: '0.78rem', fontWeight: 700, backgroundColor: `hsla(var(--bg-base) / 0.8)`, color: healthColor, border: `1px solid ${healthColor}` }}>
            <ShieldCheck size={14} /> {healthStatus}
          </div>
        </div>

        <div style={{ fontSize: '0.84rem', color: 'hsl(var(--text-secondary))', backgroundColor: 'hsla(var(--bg-base) / 0.45)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px dashed hsl(var(--border-color) / 0.5)', display: 'flex', alignItems: 'flex-start', gap: '0.55rem', lineHeight: 1.5 }}>
          <Zap size={16} style={{ color: 'hsl(var(--accent-info))', flexShrink: 0, marginTop: '0.15rem' }} />
          <span><strong>{isEn ? 'Accountant Note:' : 'Komentarz doradcy:'}</strong> {commentary}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.85rem' }}>
          {/* Metric 1: Operating Margin */}
          <div style={{ backgroundColor: 'hsla(var(--bg-base) / 0.5)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid hsl(var(--border-color) / 0.4)' }}>
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>
              {isEn ? 'Operating Margin' : 'Marża Operacyjna'}
            </div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'hsl(var(--accent-success))', marginTop: '0.2rem' }}>
              {operatingMarginPct}%
            </div>
            <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
              {isEn ? 'Net income / Revenue' : 'Dochód netto / Przychód'}
            </div>
          </div>

          {/* Metric 2: Effective Tax Rate */}
          <div style={{ backgroundColor: 'hsla(var(--bg-base) / 0.5)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid hsl(var(--border-color) / 0.4)' }}>
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>
              {isEn ? 'Effective Tax & ZUS Rate' : 'Efektywny Podatek + ZUS'}
            </div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'hsl(var(--accent-warning))', marginTop: '0.2rem' }}>
              {effectiveTaxRatePct}%
            </div>
            <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
              {formatPLN(totalTaxBurden)}
            </div>
          </div>

          {/* Metric 3: Expense Ratio */}
          <div style={{ backgroundColor: 'hsla(var(--bg-base) / 0.5)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid hsl(var(--border-color) / 0.4)' }}>
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>
              {isEn ? 'Expense / Revenue Ratio' : 'Wskaźnik Kosztów'}
            </div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'hsl(var(--accent-info))', marginTop: '0.2rem' }}>
              {costRatioPct}%
            </div>
            <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
              {formatPLN(totalCosts)}
            </div>
          </div>

          {/* Metric 4: Estimated Cash Runway */}
          <div style={{ backgroundColor: 'hsla(var(--bg-base) / 0.5)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid hsl(var(--border-color) / 0.4)' }}>
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'hsl(var(--text-muted))', fontWeight: 600 }}>
              {isEn ? 'Cash Buffer / Runway' : 'Bufor Bezpieczeństwa'}
            </div>
            <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'hsl(var(--accent-primary))', marginTop: '0.2rem' }}>
              {runwayFormatted}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-secondary))', marginTop: '0.15rem' }}>
              {isEn ? `Burn: ~${formatPLN(avgMonthlyCosts)}/mo` : `Koszty: ~${formatPLN(avgMonthlyCosts)}/m-c`}
            </div>
          </div>
        </div>

        {/* Revenue Distribution Breakdown */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.25rem', borderTop: '1px solid hsl(var(--border-color) / 0.5)', paddingTop: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <PieChart size={16} style={{ color: 'hsl(var(--text-secondary))' }} />
            <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'hsl(var(--text-primary))' }}>
              {isEn ? 'Revenue Distribution Breakdown' : 'Struktura Podziału Przychodów'}
            </span>
          </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem' }}>
          <div style={{ padding: '0.75rem 0.9rem', borderRadius: 'var(--radius-sm)', border: '1px solid hsl(var(--border-color) / 0.5)', backgroundColor: 'hsl(var(--bg-surface))' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {isEn ? 'Revenue' : 'Przychody'}
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: '0.2rem', color: '#f59e0b' }}>
              {formatPLN(totalRevenue)}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-muted))', marginTop: '0.15rem' }}>
              100.00%
            </div>
          </div>

          <div style={{ padding: '0.75rem 0.9rem', borderRadius: 'var(--radius-sm)', border: '1px solid hsl(var(--border-color) / 0.5)', backgroundColor: 'hsl(var(--bg-surface))' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {isEn ? 'Other costs' : 'Koszty pozostałe'}
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: '0.2rem', color: '#3b82f6' }}>
              {formatPLN(calcOtherCosts)}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-muted))', marginTop: '0.15rem' }}>
              {calcPieTotal > 0 ? ((calcOtherCosts / calcPieTotal) * 100).toFixed(2) : '0.00'}% {isEn ? 'share' : 'udziału'}
            </div>
          </div>

          <div style={{ padding: '0.75rem 0.9rem', borderRadius: 'var(--radius-sm)', border: '1px solid hsl(var(--border-color) / 0.5)', backgroundColor: 'hsl(var(--bg-surface))' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {isEn ? 'Income tax (PIT)' : 'Podatek dochodowy (PIT)'}
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: '0.2rem', color: '#a855f7' }}>
              {formatPLN(calcTaxes)}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-muted))', marginTop: '0.15rem' }}>
              {calcPieTotal > 0 ? ((calcTaxes / calcPieTotal) * 100).toFixed(2) : '0.00'}% {isEn ? 'share' : 'udziału'}
            </div>
          </div>

          <div style={{ padding: '0.75rem 0.9rem', borderRadius: 'var(--radius-sm)', border: '1px solid hsl(var(--border-color) / 0.5)', backgroundColor: 'hsl(var(--bg-surface))' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {isEn ? 'ZUS Contributions' : 'Składki ZUS'}
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: '0.2rem', color: '#06b6d4' }}>
              {formatPLN(calcZus)}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-muted))', marginTop: '0.15rem' }}>
              {calcPieTotal > 0 ? ((calcZus / calcPieTotal) * 100).toFixed(2) : '0.00'}% {isEn ? 'share' : 'udziału'}
            </div>
          </div>

          <div style={{ padding: '0.75rem 0.9rem', borderRadius: 'var(--radius-sm)', border: '1px solid hsl(var(--border-color) / 0.5)', backgroundColor: 'hsl(var(--bg-surface))' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'hsl(var(--text-secondary))', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {isEn ? 'Net Profit' : 'Zysk netto'}
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: 700, marginTop: '0.2rem', color: '#10b981' }}>
              {formatPLN(calcProfit)}
            </div>
            <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-muted))', marginTop: '0.15rem' }}>
              {calcPieTotal > 0 ? ((Math.max(0, calcProfit) / calcPieTotal) * 100).toFixed(2) : '0.00'}% {isEn ? 'share' : 'udziału'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
