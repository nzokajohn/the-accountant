# UI Guidelines (`UI_GUIDELINES.md`)

One look across every tab. **Reuse what exists before writing new markup or CSS.** All classes below live in
`frontend/src/index.css`; examples point to components that already use them correctly.

## 1. Rules of thumb
1. **Reuse first.** If a control exists below, use it. No one-off buttons, pills, menus or modals.
2. **Theme tokens only.** Colours come from CSS variables (`hsl(var(--text-primary))`, `--bg-surface`, `--bg-base`,
   `--bg-panel`, `--border-color`, `--accent-primary|success|warning|danger|info|purple`, `--text-secondary|muted`).
   Radii: `var(--radius-xs|sm|md|lg|full)`. Fonts: `--font-body|heading|mono`. No hard-coded hex colours in new code —
   they break dark/light mode.
3. **Secondary actions go in the ⋮ menu.** A toolbar shows at most: the period pill, one primary action, ⋮, close.
4. **Phones get icons, not long labels** (see §4). Nothing may push the page sideways.
5. **No user-specific content.** No names, NIPs, emails or company data in code or defaults. See `AGENTS.md`.

## 2. Components

| Need | Use | Example |
|---|---|---|
| Month / period switcher | `.period-selector-pill` with `‹` button, bold label (`min-width ~100–120px`, tabular nums), `›` button. Disabled arrows: `disabled` (dimmed by CSS) | `InvoiceList.jsx` toolbar, `DocumentViewer.jsx` |
| More actions (download, details, filters, zoom, columns…) | `.toolbar-more-wrap` › `button.pro-icon-btn` (`<MoreVertical size={16}/>`) › `.toolbar-more-menu` › `.toolbar-more-card` › `button.toolbar-more-item` (icon 14 + `<span>` label; `.is-active` when on). Opens on hover/focus | `InvoiceList.jsx`, `ExpenseTracker.jsx`, `DocumentViewer.jsx` |
| Icon-only button (close, list toggle, ⋮) | `.pro-icon-btn` (`.active-primary` when its feature is on; `.pro-icon-badge` for a count). Always set `aria-label` | `DocumentViewer.jsx` |
| Primary / secondary button | `.btn.btn-primary` / `.btn.btn-secondary` | everywhere |
| Two-way view switch | `.segmented-pill-container` › `.segmented-pill-btn` (+`.active`), with `.pill-icon`, `.label-full`, `.label-short` | `Dashboard.jsx` (Rozliczenia / Księga) |
| Card / panel | `.glass-panel` (+ `glow-*`), KPI: `.stat-card`, `.stat-card-header`, `.stat-card-label`, `.stat-card-value`, `.stat-card-change`, `.stat-card-icon-bubble` inside `.dashboard-grid` | `Dashboard.jsx` |
| Status chip | `.badge-unified` + `-success|-warning|-danger|-info|-neutral`; in lists `.dv-status.tone-*` | `Dashboard.jsx`, `DocumentViewer.jsx` |
| Page title | `.tab-header-title` + `.tab-header-subtitle` | all tabs |
| Table | `.table-container` › `table` (`.dashboard-table` for ledger tables — month column sticky on phones) | `Dashboard.jsx`, `TaxFilingsTab.jsx` |
| Form field | `.form-group` › `.form-label` + `.form-input` | `Settings.jsx` |
| Tooltip | `data-tooltip="…"` (+ `data-tooltip-pos`). Hidden automatically on touch screens — never put essential info only in a tooltip | everywhere |
| Viewing PDFs / documents | **`<DocumentViewer>`** only (never `<iframe>`/`<object>`/`window.open` of a PDF). Pass `items` `{ key, title, subtitle, amount, date, group, status, doc }`, `periods` from `utils/docPeriods.js` (`buildMonthPeriods`, `docMonthKey`, `docPaymentStatus`), and an optional `details` node | `InvoiceList.jsx`, `ExpenseTracker.jsx`, `Dashboard.jsx` |
| Confirm / dialog | existing `.modal-overlay` pattern rendered with `createPortal` | `InvoiceList.jsx` |

**Document viewer layout:** desktop = split view inside the content area (list with counterparty, number · date,
amount, status | PDF); details in a drawer from the ⋮ menu. Phone = full screen, list behind the ☰ button.
Arrows in the period pill change **month**; ↑/↓ keys move between documents.

## 3. Numbers, money, dates
- **Money:** `new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' })` → `1 234,56 zł`.
  (Each component currently has its own identical `formatPLN`; consolidate into one shared util when touching several.)
- **Chart axes / tight spaces:** compact notation — `new Intl.NumberFormat(lang === 'pl' ? 'pl-PL' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 })` → `4,5 mln`, `1,3 mld`, `3,4 bln`. Never hand-made `…k` suffixes.
- Numbers use tabular figures (`font-variant-numeric: tabular-nums`) and never wrap mid-amount (`white-space: nowrap`).
- **Today / periods:** `getWarsawDateParts(new Date()).ymd` (`utils/taxBaseline.js`), never `toISOString().slice(0,10)`.
- Amount in words on invoices: `slowniePL` / `slownieEN` (`utils/pdfGenerator.js`, up to trillions).

## 4. Responsive behaviour
Breakpoints in use: **1180px** (tablet: drawers), **820px** (small tablet: viewer full screen), **768px** (phone
layout), **560px** (toolbar wraps), **360px** (single column).
- At ≤768px: use `.label-short` / icons instead of long labels; KPI cards are a compact 2×2 grid; wide tables scroll
  inside `.table-container` (the page itself must never scroll sideways — `.main-content` clips overflow).
- Touch targets ≥ 36px; text never overlaps — prefer `text-overflow: ellipsis` on names, `nowrap` on amounts.
- **Check every UI change at 375px, 768px and 1440px** before shipping (browser device emulation). Quick overflow
  check in the console: `document.querySelector('main.main-content').scrollWidth <= innerWidth`.

## 5. Accessibility basics
`aria-label` on icon-only buttons; `role="dialog"`/`aria-modal` on overlays; `Esc` closes; visible focus;
colour is never the only signal (status chips carry text).
