import React, { useState } from 'react';
import { PieChart } from 'lucide-react';

const formatPLN = (val) => {
  return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(val || 0);
};

export default function TaxDistributionDonut({ targetMonth, yearTotals, settings: _settings, lang = 'en' }) {
  const [period, setPeriod] = useState('month'); // 'month' | 'year'
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const isEn = lang !== 'pl';

  // Extract financial components (Net Take-Home excludes pass-through VAT; VAT slice shown on gross cash basis)
  const data = period === 'month' && targetMonth ? {
    revenue: targetMonth.revenue || 0,
    costs: targetMonth.costs || 0,
    pit: targetMonth.pit || 0,
    vat: targetMonth.vatToPay > 0 ? targetMonth.vatToPay : 0,
    zus: (targetMonth.zus || 0),
    netProfit: Math.max(0, (targetMonth.revenue || 0) - (targetMonth.costs || 0) - (targetMonth.pit || 0) - (targetMonth.zus || 0)),
    label: targetMonth.monthNamePl || targetMonth.monthName
  } : {
    revenue: yearTotals?.revenue || 0,
    costs: yearTotals?.costs || 0,
    pit: yearTotals?.pit || 0,
    vat: yearTotals?.vatToPay || 0,
    zus: yearTotals?.zus || 0,
    netProfit: Math.max(0, (yearTotals?.revenue || 0) - (yearTotals?.costs || 0) - (yearTotals?.pit || 0) - (yearTotals?.zus || 0)),
    label: isEn ? 'Full Year' : 'Cały Rok'
  };

  const segments = [
    {
      id: 'net',
      label: isEn ? 'Net Take-Home' : 'Zysk na czysto',
      amount: data.netProfit,
      color: '#10b981',
      gradient: ['#34d399', '#10b981']
    },
    {
      id: 'pit',
      label: isEn ? 'Income Tax (PIT)' : 'Podatek dochodowy (PIT)',
      amount: data.pit,
      color: '#a855f7',
      gradient: ['#c084fc', '#a855f7']
    },
    {
      id: 'vat',
      label: isEn ? 'VAT Tax (pass-through)' : 'Podatek VAT-7 (przejściowy)',
      amount: data.vat,
      color: '#6366f1',
      gradient: ['#818cf8', '#6366f1']
    },
    {
      id: 'zus',
      label: isEn ? 'Social & Health (ZUS)' : 'Składki ZUS',
      amount: data.zus,
      color: '#06b6d4',
      gradient: ['#22d3ee', '#06b6d4']
    },
    {
      id: 'costs',
      label: isEn ? 'Operating Costs' : 'Koszty operacyjne',
      amount: data.costs,
      color: '#f59e0b',
      gradient: ['#fbbf24', '#f59e0b']
    }
  ].filter(s => s.amount > 0);

  const totalSegmentsSum = segments.reduce((sum, s) => sum + s.amount, 0);
  const baselineTotal = Math.max(data.revenue, totalSegmentsSum);

  // SVG Donut geometry
  const size = 210;
  const strokeWidth = 20;
  const radius = (size - strokeWidth) / 2; // (210 - 20) / 2 = 95
  const circumference = 2 * Math.PI * radius; // ~596.9

  let accumulatedPercent = 0;
  const renderedSegments = segments.map((seg, idx) => {
    const fraction = baselineTotal > 0 ? (seg.amount / baselineTotal) : 0;
    const strokeDasharray = `${fraction * circumference} ${circumference}`;
    const strokeDashoffset = -(accumulatedPercent * circumference);
    const percentDisplay = baselineTotal > 0 ? ((seg.amount / baselineTotal) * 100).toFixed(1) : '0.0';
    accumulatedPercent += fraction;

    return {
      ...seg,
      fraction,
      strokeDasharray,
      strokeDashoffset,
      percentDisplay,
      isHovered: hoveredIdx === idx
    };
  });

  const activeHover = hoveredIdx !== null ? renderedSegments[hoveredIdx] : null;
  const centerValue = activeHover ? activeHover.amount : data.netProfit;
  const centerLabel = activeHover ? activeHover.label : (isEn ? 'Net Take-Home' : 'Zysk na czysto');
  const centerPct = activeHover ? `${activeHover.percentDisplay}%` : (baselineTotal > 0 ? `${((data.netProfit / baselineTotal) * 100).toFixed(1)}%` : '0%');

  return (
    <div className="glass-panel" style={{
      padding: '1.5rem',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      gap: '1.15rem',
      borderRadius: 'var(--radius-lg)',
      position: 'relative',
      overflow: 'hidden',
      height: '100%'
    }}>
      {/* Header with Title and Period Toggle */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', borderBottom: '1px solid hsl(var(--border-color) / 0.5)', paddingBottom: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: '10px',
            backgroundColor: 'hsla(var(--accent-primary) / 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'hsl(var(--accent-primary))'
          }}>
            <PieChart size={18} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'hsl(var(--text-primary))', letterSpacing: '-0.02em' }}>
              {isEn ? 'Financial Distribution' : 'Struktura Finansowa'}
            </h3>
            <span style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))' }}>
              {isEn ? `Revenue breakdown & tax split (${data.label})` : `Podział przychodu, podatków i zysku (${data.label})`}
            </span>
          </div>
        </div>

        {/* Toggle Pills */}
        <div style={{
          display: 'inline-flex',
          backgroundColor: 'hsla(var(--bg-panel) / 0.75)',
          padding: '3px',
          borderRadius: '9999px',
          border: '1px solid hsl(var(--border-color) / 0.6)'
        }}>
          <button
            type="button"
            onClick={() => { setPeriod('month'); setHoveredIdx(null); }}
            style={{
              padding: '0.3rem 0.85rem',
              borderRadius: '9999px',
              border: 'none',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              backgroundColor: period === 'month' ? 'hsl(var(--accent-primary))' : 'transparent',
              color: period === 'month' ? '#ffffff' : 'hsl(var(--text-secondary))',
              transition: 'all 0.15s ease'
            }}
          >
            {isEn ? 'Month' : 'Miesiąc'}
          </button>
          <button
            type="button"
            onClick={() => { setPeriod('year'); setHoveredIdx(null); }}
            style={{
              padding: '0.3rem 0.85rem',
              borderRadius: '9999px',
              border: 'none',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              backgroundColor: period === 'year' ? 'hsl(var(--accent-primary))' : 'transparent',
              color: period === 'year' ? '#ffffff' : 'hsl(var(--text-secondary))',
              transition: 'all 0.15s ease'
            }}
          >
            {isEn ? 'Full Year' : 'Cały Rok'}
          </button>
        </div>
      </div>

      {/* Main Content: Radial Gauge + Legend */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
        gap: '1.5rem',
        alignItems: 'center'
      }}>
        {/* SVG Donut Chart */}
        <div style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          position: 'relative',
          padding: '0.5rem 0'
        }}>
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)', overflow: 'visible' }}>
            <defs>
              {renderedSegments.map((seg, i) => (
                <linearGradient key={`grad-${i}`} id={`donut-grad-${seg.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={seg.gradient[0]} />
                  <stop offset="100%" stopColor={seg.gradient[1]} />
                </linearGradient>
              ))}
            </defs>

            {/* Background Track Circle */}
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="hsla(var(--text-primary) / 0.06)"
              strokeWidth={strokeWidth}
            />

            {/* Donut Segments */}
            {renderedSegments.map((seg, idx) => (
              <circle
                key={seg.id}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={`url(#donut-grad-${seg.id})`}
                strokeWidth={seg.isHovered ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={seg.strokeDasharray}
                strokeDashoffset={seg.strokeDashoffset}
                strokeLinecap="round"
                style={{
                  cursor: 'pointer',
                  transition: 'stroke-width 0.2s cubic-bezier(0.4, 0, 0.2, 1), filter 0.2s ease',
                  filter: seg.isHovered ? `drop-shadow(0 0 8px ${seg.color}88)` : 'none'
                }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            ))}
          </svg>

          {/* Center Info Overlay */}
          <div style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            pointerEvents: 'none',
            maxWidth: '120px'
          }}>
            <span style={{
              fontSize: '0.72rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: activeHover ? activeHover.color : 'hsl(var(--text-secondary))',
              transition: 'color 0.15s ease',
              lineHeight: 1.2
            }}>
              {centerLabel}
            </span>
            <span style={{
              fontSize: '1.25rem',
              fontWeight: 800,
              color: 'hsl(var(--text-primary))',
              letterSpacing: '-0.02em',
              margin: '0.2rem 0',
              lineHeight: 1.1
            }}>
              {formatPLN(centerValue)}
            </span>
            <span style={{
              fontSize: '0.7rem',
              fontWeight: 700,
              padding: '0.12rem 0.45rem',
              borderRadius: '9999px',
              backgroundColor: activeHover ? `${activeHover.color}22` : 'hsla(var(--accent-success) / 0.14)',
              color: activeHover ? activeHover.color : 'hsl(var(--accent-success))'
            }}>
              {centerPct} {isEn ? 'share' : 'udział'}
            </span>
          </div>
        </div>

        {/* Legend / Metrics List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          {renderedSegments.length === 0 ? (
            <div style={{ fontSize: '0.85rem', color: 'hsl(var(--text-muted))', textAlign: 'center', padding: '1rem' }}>
              {isEn ? 'No financial data for selected period' : 'Brak danych finansowych za wybrany okres'}
            </div>
          ) : (
            renderedSegments.map((seg, idx) => (
              <div
                key={seg.id}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.55rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: seg.isHovered ? 'hsla(var(--accent-primary) / 0.08)' : 'hsla(var(--bg-panel) / 0.4)',
                  border: seg.isHovered ? `1px solid ${seg.color}55` : '1px solid hsl(var(--border-color) / 0.35)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <span style={{
                    width: '10px',
                    height: '10px',
                    borderRadius: '50%',
                    backgroundColor: seg.color,
                    boxShadow: seg.isHovered ? `0 0 6px ${seg.color}` : 'none',
                    flexShrink: 0
                  }} />
                  <span style={{
                    fontSize: '0.82rem',
                    fontWeight: seg.isHovered ? 700 : 600,
                    color: 'hsl(var(--text-primary))'
                  }}>
                    {seg.label}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <span style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: 'hsl(var(--text-muted))',
                    fontFeatureSettings: '"tnum" 1'
                  }}>
                    {seg.percentDisplay}%
                  </span>
                  <strong style={{
                    fontSize: '0.88rem',
                    color: seg.color,
                    fontFeatureSettings: '"tnum" 1'
                  }}>
                    {formatPLN(seg.amount)}
                  </strong>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
