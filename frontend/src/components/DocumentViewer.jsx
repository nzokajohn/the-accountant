import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Download, X, List, Info, MoreVertical, Maximize2 } from 'lucide-react';
import PdfCanvasViewer from './PdfCanvasViewer';
import { getInvoicePdfBlob } from '../utils/pdfGenerator';
import { downloadInvoicePdf } from '../utils/accountantExport';
import { withViewTransition } from '../utils/viewTransition';

/**
 * One document viewer for the whole app (Invoices, Expenses, Operational Ledger).
 * - items: [{ key, title, subtitle, amount, date, group, status: { label, tone }, doc }]
 *   (group: optional section header, e.g. Sales / Costs; tone: success | warning | danger | muted)
 * - periods/period/onPeriodChange: optional month switcher
 * - details: optional panel (KSeF status, payment actions…) opened from the toolbar
 * Desktop: split view embedded in the app's content area (list | PDF), app sidebar stays visible.
 * Phone/small tablet: full screen; the list opens as a drawer and the toolbar is icons-only.
 */
export default function DocumentViewer({
  open, onClose, title, items = [], activeKey, onSelect,
  settings, lang = 'pl', periods, period, onPeriodChange,
  details, toolbarExtra, summary, summaryLabel
}) {
  const [zoom, setZoom] = useState(1);
  const [listOpen, setListOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [showSummary, setShowSummary] = useState(false); // optional period summary tab below the document list
  const [embedRect, setEmbedRect] = useState(null);
  const pl = lang === 'pl';

  // Desktop: occupy exactly the app's main content area (split view inside the app, sidebar remains visible)
  useLayoutEffect(() => {
    if (!open) return undefined;
    const main = document.querySelector('main.main-content');
    const measure = () => {
      if (!main || window.innerWidth <= 820) { setEmbedRect(null); return; }
      const r = main.getBoundingClientRect();
      setEmbedRect({ top: Math.max(0, r.top), left: r.left, width: r.width, height: window.innerHeight - Math.max(0, r.top) });
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = main ? new ResizeObserver(measure) : null;
    ro?.observe(main);
    return () => { window.removeEventListener('resize', measure); ro?.disconnect(); };
  }, [open]);

  const index = Math.max(0, items.findIndex(i => i.key === activeKey));
  const active = items[index];

  const pdfBlob = useMemo(
    () => (active?.doc ? getInvoicePdfBlob(active.doc, settings, lang) : null),
    [active?.doc, settings, lang]
  );

  const go = (delta) => {
    if (!items.length) return;
    const next = items[(index + delta + items.length) % items.length];
    onSelect?.(next.key);
  };

  // Month navigation: periods may be listed newest-first or oldest-first, so order by YYYY-MM value
  const sortedPeriods = useMemo(() => [...(periods || [])].sort((a, b) => String(a.value).localeCompare(String(b.value))), [periods]);
  const periodIdx = sortedPeriods.findIndex(p => p.value === period);
  const hasPeriods = sortedPeriods.length > 0 && Boolean(onPeriodChange);
  const goMonth = (delta) => {
    const next = sortedPeriods[periodIdx + delta];
    if (next) withViewTransition(() => onPeriodChange(next.value));
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName)) return;
      if (e.key === 'Escape') onClose?.();
      else if (e.key === 'ArrowRight') { if (hasPeriods) goMonth(1); else go(1); }
      else if (e.key === 'ArrowLeft') { if (hasPeriods) goMonth(-1); else go(-1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); go(-1); }
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; };
  });

  if (!open || typeof document === 'undefined') return null;

  let lastGroup = null;
  const list = (
    <div className="dv-list" role="listbox" aria-label={pl ? 'Dokumenty' : 'Documents'}>
      {items.length === 0 && <div className="dv-empty">{pl ? 'Brak dokumentów w tym okresie.' : 'No documents in this period.'}</div>}
      {items.map((it) => {
        const header = it.group && it.group !== lastGroup ? <div className="dv-group" key={`g-${it.group}`}>{it.group}</div> : null;
        lastGroup = it.group || lastGroup;
        return (
          <div key={it.key}>
            {header}
            <button
              type="button"
              role="option"
              aria-selected={!showSummary && it.key === active?.key}
              className={`dv-item${!showSummary && it.key === active?.key ? ' is-active' : ''}`}
              onClick={() => { onSelect?.(it.key); setShowSummary(false); setListOpen(false); }}
            >
              <span className="dv-item-main">
                <strong className="dv-ellipsis">{it.subtitle || it.title}</strong>
                <span className="dv-ellipsis dv-item-meta">{it.subtitle ? it.title : ''}{it.subtitle && it.date ? ' · ' : ''}{it.date || ''}</span>
              </span>
              <span className="dv-item-side">
                {it.amount && <strong className="dv-num">{it.amount}</strong>}
                {it.status?.label
                  ? <span className={`dv-status tone-${it.status.tone || 'muted'}`}>{it.status.label}</span>
                  : (it.date && <span className="dv-muted">{it.date}</span>)}
              </span>
            </button>
          </div>
        );
      })}
      {summary && (
        <>
          <div className="dv-group">{pl ? 'Podsumowanie' : 'Summary'}</div>
          <button
            type="button"
            role="option"
            aria-selected={showSummary}
            className={`dv-item${showSummary ? ' is-active' : ''}`}
            onClick={() => { setShowSummary(true); setListOpen(false); }}
          >
            <span className="dv-item-main"><strong className="dv-ellipsis">{summaryLabel || (pl ? 'Podsumowanie miesiąca' : 'Month summary')}</strong></span>
          </button>
        </>
      )}
    </div>
  );

  return createPortal(
    <div
      className={`dv-overlay${embedRect ? ' dv-embedded' : ''}`}
      style={embedRect ? { top: embedRect.top, left: embedRect.left, width: embedRect.width, height: embedRect.height, right: 'auto', bottom: 'auto' } : undefined}
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className={`dv-shell${details ? ' has-details' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="dv-toolbar">
          <button type="button" className="pro-icon-btn dv-only-narrow" onClick={() => setListOpen(v => !v)} aria-label={pl ? 'Lista dokumentów' : 'Document list'}>
            <List size={16} />
          </button>
          <div className="dv-title">
            <strong className="dv-ellipsis">{active?.title || title}</strong>
            <span className="dv-muted dv-ellipsis">{title}{items.length ? ` · ${index + 1} / ${items.length}` : ''}</span>
          </div>
          <div className="dv-tools">
            {hasPeriods ? (
              <div className="period-selector-pill">
                <button type="button" onClick={() => goMonth(-1)} disabled={periodIdx <= 0} aria-label={pl ? 'Poprzedni miesiąc' : 'Previous month'}>
                  <ChevronLeft size={18} />
                </button>
                <span className="dv-period-label">{sortedPeriods[periodIdx]?.label || ''}</span>
                <button type="button" onClick={() => goMonth(1)} disabled={periodIdx < 0 || periodIdx >= sortedPeriods.length - 1} aria-label={pl ? 'Następny miesiąc' : 'Next month'}>
                  <ChevronRight size={18} />
                </button>
              </div>
            ) : (
              <div className="period-selector-pill">
                <button type="button" onClick={() => go(-1)} disabled={items.length < 2} aria-label={pl ? 'Poprzedni dokument' : 'Previous document'}><ChevronLeft size={16} /></button>
                <span className="dv-period-label">{items.length ? `${index + 1} / ${items.length}` : '—'}</span>
                <button type="button" onClick={() => go(1)} disabled={items.length < 2} aria-label={pl ? 'Następny dokument' : 'Next document'}><ChevronRight size={16} /></button>
              </div>
            )}
            {toolbarExtra}
            <div className="toolbar-more-wrap">
              <button type="button" className={`pro-icon-btn${detailsOpen || zoom !== 1 ? ' active-primary' : ''}`} aria-label={pl ? 'Więcej opcji' : 'More options'}>
                <MoreVertical size={16} />
              </button>
              <div className="toolbar-more-menu">
                <div className="toolbar-more-card" onClick={() => document.activeElement?.blur?.()}>
                  {details && (
                    <button type="button" className={`toolbar-more-item${detailsOpen ? ' is-active' : ''}`} onClick={() => setDetailsOpen(v => !v)}>
                      <Info size={14} /><span>{pl ? 'Szczegóły dokumentu' : 'Document details'}</span>
                    </button>
                  )}
                  {active?.doc && (
                    <button type="button" className="toolbar-more-item" onClick={() => downloadInvoicePdf(active.doc, settings, lang)}>
                      <Download size={14} /><span>{pl ? 'Pobierz PDF' : 'Download PDF'}</span>
                    </button>
                  )}
                  <button type="button" className="toolbar-more-item" onClick={() => setZoom(z => Math.min(3, +(z + 0.25).toFixed(2)))}>
                    <ZoomIn size={14} /><span>{pl ? 'Powiększ' : 'Zoom in'}</span>
                  </button>
                  <button type="button" className="toolbar-more-item" onClick={() => setZoom(z => Math.max(0.5, +(z - 0.25).toFixed(2)))}>
                    <ZoomOut size={14} /><span>{pl ? 'Pomniejsz' : 'Zoom out'}</span>
                  </button>
                  {zoom !== 1 && (
                    <button type="button" className="toolbar-more-item" onClick={() => setZoom(1)}>
                      <Maximize2 size={14} /><span>{pl ? `Dopasuj do szerokości (${Math.round(zoom * 100)}%)` : `Fit width (${Math.round(zoom * 100)}%)`}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
            <button type="button" className="pro-icon-btn dv-close" onClick={onClose} aria-label={pl ? 'Zamknij (Esc)' : 'Close (Esc)'}>
              <X size={16} />
            </button>
          </div>
        </header>

        <aside className={`dv-side dv-side-left${listOpen ? ' is-open' : ''}`}>{list}</aside>

        <main className="dv-stage">
          {summary && showSummary
            ? <div style={{ height: '100%', overflowY: 'auto', padding: '1rem' }}>{summary}</div>
            : pdfBlob
            ? <PdfCanvasViewer key={active?.key} blob={pdfBlob} lang={lang} zoom={zoom} />
            : <div className="dv-empty">{pl ? 'Wybierz dokument z listy.' : 'Select a document from the list.'}</div>}
        </main>

        {details && <aside className={`dv-side dv-side-right${detailsOpen ? ' is-open' : ''}`}>{details}</aside>}
        {(listOpen || detailsOpen) && <div className="dv-scrim" onClick={() => { setListOpen(false); setDetailsOpen(false); }} />}
      </div>
    </div>,
    document.body
  );
}
