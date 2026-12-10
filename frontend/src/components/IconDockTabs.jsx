import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';

const JUSTIFY_MAP = {
  start: 'flex-start',
  between: 'space-between',
  around: 'space-around',
  evenly: 'space-evenly',
  center: 'center'
};

export function DockLabel({ label, isHovered = true, boxShadow = '0 4px 12px rgba(0, 0, 0, 0.25)' }) {
  const ref = useRef(null);
  const [shiftX, setShiftX] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const bar = el.closest('.settings-tabs-bar');
    const barRect = bar ? bar.getBoundingClientRect() : { left: 8, right: window.innerWidth - 8 };
    const minLeft = Math.max(8, barRect.left);
    const maxRight = Math.min(window.innerWidth - 8, barRect.right);
    if (rect.left < minLeft) {
      setShiftX(minLeft - rect.left);
    } else if (rect.right > maxRight) {
      setShiftX(maxRight - rect.right);
    } else {
      setShiftX(0);
    }
  }, [label]);

  return (
    <span
      ref={ref}
      className="settings-dock-label"
      style={{
        position: 'absolute',
        bottom: 'calc(100% + 6px)',
        left: '50%',
        marginLeft: `${shiftX}px`,
        transform: 'translateX(-50%)',
        fontSize: '0.73rem',
        fontWeight: 600,
        color: isHovered ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-secondary))',
        backgroundColor: 'hsl(var(--bg-surface))',
        border: '1px solid hsla(var(--text-primary) / 0.12)',
        padding: '0.16rem 0.55rem',
        borderRadius: '999px',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        boxShadow,
        zIndex: 20
      }}
    >
      {label}
    </span>
  );
}

export default function IconDockTabs({ tabs = [], activeTab, onChange, justify = 'start', trailing = null, barStyle = {} }) {
  const [hoveredTab, setHoveredTab] = useState(null);
  const barRef = useRef(null);

  useEffect(() => {
    const activeBtn = barRef.current?.querySelector('.settings-tab-btn.active');
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [activeTab]);

  return (
    <div className="settings-tabs-container icon-dock-tabs">
      <div
        ref={barRef}
        className="settings-tabs-bar"
        onMouseLeave={() => setHoveredTab(null)}
        style={{
          alignItems: 'center',
          justifyContent: JUSTIFY_MAP[justify] || 'flex-start',
          gap: justify === 'start' ? 'clamp(0.45rem, 2.2vw, 1.35rem)' : '0.5rem',
          ...barStyle
        }}
      >
        {tabs.map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const isHovered = hoveredTab === tab.id;
          const isOtherDimmed = Boolean(hoveredTab && !isHovered);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              onMouseEnter={() => setHoveredTab(tab.id)}
              onFocus={() => setHoveredTab(tab.id)}
              onBlur={() => setHoveredTab(null)}
              aria-label={tab.label}
              className={`settings-tab-btn settings-tab-icon-btn ${isActive ? 'active' : ''}`}
              style={{
                position: 'relative',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: isHovered || isActive ? 'hsl(var(--accent-primary))' : 'hsl(var(--text-secondary))',
                backgroundColor: isActive ? 'hsla(var(--accent-primary) / 0.12)' : (isHovered ? 'hsla(var(--text-primary) / 0.05)' : 'transparent'),
                border: 'none',
                borderBottom: isActive ? '2px solid hsl(var(--accent-primary))' : '2px solid transparent',
                borderRadius: '8px 8px 0 0',
                cursor: 'pointer',
                transform: isHovered ? 'translateY(-3px) scale(1.1)' : (isOtherDimmed ? 'translateY(2px)' : 'translateY(0)'),
                opacity: isOtherDimmed ? 0.55 : 1,
                flexShrink: 0
              }}
            >
              {isHovered && <DockLabel key={`${tab.id}-hover`} label={tab.label} />}
              <Icon size={17} />
              <span className="icon-dock-tab-label">{tab.label}</span>
            </button>
          );
        })}
        {trailing}
      </div>
    </div>
  );
}
