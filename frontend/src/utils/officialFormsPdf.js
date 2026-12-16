/**
 * Official Polish Tax & ZUS Printable Form PDF Generators (Universal, Zero Hardcoded Data)
 *  1. JPK_V7M (3) / JPK_V7K (3) (VAT-7(23) / VAT-7K(17)) — 2-page official declaration layout (Sections A–F)
 *  2. ZUS DRA (e-Płatnik 5.7 layout) — 4-page official settlement declaration (Blocks I–XIV with digit grids)
 *
 * Uses Liberation Sans TTF (full Polish diacritics: Ą Ć Ę Ł Ń Ó Ś Ź Ż) loaded lazily from /fonts/ in browser
 * or from frontend/public/fonts/ in Node tests.
 */

import { jsPDF } from 'jspdf';
import { decodeBirthDateFromPesel } from './jpkGenerator.js';
import { getStatutoryParams } from './taxCalculator.js';
import { getWarsawDateParts } from './taxBaseline.js';

let cachedFontBase64 = null;

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function loadPolishFontsBase64() {
  if (cachedFontBase64) return cachedFontBase64;
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const [regRes, boldRes] = await Promise.all([
        fetch('/fonts/LiberationSans-Regular.ttf'),
        fetch('/fonts/LiberationSans-Bold.ttf')
      ]);
      if (regRes.ok && boldRes.ok) {
        const [regBuf, boldBuf] = await Promise.all([regRes.arrayBuffer(), boldRes.arrayBuffer()]);
        cachedFontBase64 = {
          regular: arrayBufferToBase64(regBuf),
          bold: arrayBufferToBase64(boldBuf)
        };
        return cachedFontBase64;
      }
    } catch {
      // Fallback below
    }
  } else {
    // Node environment (automated tests / CLI)
    try {
      const fs = await import('fs');
      const path = await import('path');
      const { fileURLToPath } = await import('url');
      const dir = path.dirname(fileURLToPath(import.meta.url));
      const fontsDir = path.resolve(dir, '../../public/fonts');
      const regPath = path.join(fontsDir, 'LiberationSans-Regular.ttf');
      const boldPath = path.join(fontsDir, 'LiberationSans-Bold.ttf');
      if (fs.existsSync(regPath) && fs.existsSync(boldPath)) {
        cachedFontBase64 = {
          regular: fs.readFileSync(regPath).toString('base64'),
          bold: fs.readFileSync(boldPath).toString('base64')
        };
        return cachedFontBase64;
      }
    } catch {
      // Fallback to Helvetica
    }
  }
  return null;
}

async function createPolishPdfDoc() {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fonts = await loadPolishFontsBase64();
  let fontName = 'Helvetica';
  if (fonts?.regular && fonts?.bold) {
    doc.addFileToVFS('LiberationSans-Regular.ttf', fonts.regular);
    doc.addFont('LiberationSans-Regular.ttf', 'LiberationSans', 'normal');
    doc.addFileToVFS('LiberationSans-Bold.ttf', fonts.bold);
    doc.addFont('LiberationSans-Bold.ttf', 'LiberationSans', 'bold');
    fontName = 'LiberationSans';
  }
  doc.setFont(fontName, 'normal');
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  return { doc, fontName };
}

function formatPlInt(val) {
  const n = Math.round(Number(val) || 0);
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatPlIntOrBlank(val, showZero = false) {
  const n = Math.round(Number(val) || 0);
  if (n === 0 && !showZero) return '';
  return formatPlInt(n);
}

function formatDmy(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function getWarsawTodayYmd() {
  return getWarsawDateParts(new Date())?.ymd || '2026-01-01';
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. OFFICIAL 2-PAGE JPK_V7M (3) / JPK_V7K (3) DECLARATION PDF
// ═════════════════════════════════════════════════════════════════════════════

export async function generateJpkV7mPdf({ jpkResult, settings = {}, generatedAt = null }) {
  if (!jpkResult || jpkResult.isBlocked || !jpkResult.declarationFields) {
    throw new Error('Brak kompletnych danych deklaracji JPK do wygenerowania PDF.');
  }

  const f = jpkResult.declarationFields;
  const isQuarterly = Boolean(jpkResult.isQuarterly);
  const formTitle = isQuarterly ? 'JPK_V7K' : 'JPK_V7M';
  const { doc, fontName } = await createPolishPdfDoc();

  const M = 10; // left/right margin mm
  const W = 210 - M * 2; // 190mm printable width
  const colLabelW = 114;
  const col1W = 38;
  const col2W = W - colLabelW - col1W; // 38mm
  const xLabel = M;
  const xCol1 = M + colLabelW;
  const xCol2 = xCol1 + col1W;

  const setF = (size, bold = false) => {
    doc.setFont(fontName, bold ? 'bold' : 'normal');
    doc.setFontSize(size);
  };

  const drawFooter = (pageNum) => {
    const stamp = formatDmy(generatedAt || getWarsawTodayYmd());
    setF(7.2, false);
    doc.setTextColor(40, 40, 40);
    doc.text(`Wygenerowano ${stamp} przy pomocy systemu The Accountant`, M, 289);
    doc.text(`${formTitle}   ${pageNum} / 2`, M + W, 289, { align: 'right' });
    doc.setTextColor(0, 0, 0);
  };

  const drawBox = (x, y, w, h, { lineWidth = 0.25, fill = null } = {}) => {
    doc.setLineWidth(lineWidth);
    if (fill) {
      doc.setFillColor(...fill);
      doc.rect(x, y, w, h, 'FD');
    } else {
      doc.rect(x, y, w, h, 'S');
    }
  };

  const drawCheckbox = (x, y, size, checked) => {
    drawBox(x, y, size, size, { lineWidth: 0.35 });
    if (checked) {
      setF(size * 2.1, true);
      doc.text('X', x + size / 2, y + size - 0.7, { align: 'center' });
    }
  };

  const drawValueCell = (x, y, w, h, pCode, value, { showZero = false, shaded = false } = {}) => {
    if (shaded) {
      drawBox(x, y, w, h, { lineWidth: 0.25, fill: [242, 242, 242] });
      return;
    }
    drawBox(x, y, w, h, { lineWidth: 0.25 });
    if (pCode) {
      setF(6.5, true);
      doc.text(`${pCode}.`, x + 1.2, y + 3.0);
    }
    const str = formatPlIntOrBlank(value, showZero);
    if (str !== '') {
      setF(8.5, false);
      doc.text(str, x + w - 1.5, y + h - 1.5, { align: 'right' });
    }
  };

  // ── PAGE 1 ────────────────────────────────────────────────────────────────
  let y = 10;

  // Top header row: NIP box + Document ref box
  drawBox(M, y, 95, 9, { lineWidth: 0.35 });
  setF(6.5, false);
  doc.text('Identyfikator podatkowy NIP podatnika', M + 1.5, y + 3);
  setF(9.5, true);
  doc.text(`PL${f.nip}`, M + 47.5, y + 7.5, { align: 'center' });

  drawBox(M + 95, y, W - 95, 9, { lineWidth: 0.35 });
  setF(6.5, false);
  doc.text('Kod Urzędu / Struktura', M + 96.5, y + 3);
  setF(8.5, false);
  doc.text(`${f.taxOfficeCode}  |  ${jpkResult.formCode} (1-0E)`, M + 96.5, y + 7.5);
  y += 12;

  // Title + Period boxes
  setF(11.5, true);
  doc.text(`${formTitle} za`, M + 68, y + 5.5, { align: 'right' });
  drawBox(M + 70, y, 25, 8.5, { lineWidth: 0.35 });
  setF(6.5, false);
  doc.text(isQuarterly ? 'Kwartał' : 'Miesiąc', M + 71.5, y + 2.8);
  setF(9.5, false);
  doc.text(String(isQuarterly ? f.quarterNumber : f.month), M + 82.5, y + 7.0, { align: 'center' });

  drawBox(M + 95, y, 25, 8.5, { lineWidth: 0.35 });
  setF(6.5, false);
  doc.text('Rok', M + 96.5, y + 2.8);
  setF(9.5, false);
  doc.text(String(f.year), M + 107.5, y + 7.0, { align: 'center' });
  y += 12;

  // Section A
  setF(8.5, true);
  doc.text('A. MIEJSCE I CEL SKŁADANIA DEKLARACJI', M, y);
  y += 2;
  drawBox(M, y, 108, 12, { lineWidth: 0.35 });
  setF(6.5, false);
  doc.text('Urząd skarbowy, do którego adresowana jest deklaracja', M + 1.5, y + 3.2);
  setF(8.5, false);
  const taxOfficeLabel = f.taxOfficeName
    ? `${f.taxOfficeName} (${f.taxOfficeCode})`
    : `Kod Urzędu Skarbowego: ${f.taxOfficeCode}`;
  doc.text(taxOfficeLabel.slice(0, 62), M + 1.5, y + 8.5);

  drawBox(M + 108, y, W - 108, 12, { lineWidth: 0.35 });
  setF(6.5, false);
  doc.text('Cel złożenia formularza (zaznaczyć właściwy kwadrat):', M + 109.5, y + 3.2);
  drawCheckbox(M + 112, y + 5.5, 4.2, f.celZlozenia !== 2);
  setF(7.5, false);
  doc.text('1. złożenie', M + 118, y + 8.7);
  drawCheckbox(M + 148, y + 5.5, 4.2, f.celZlozenia === 2);
  doc.text('2. korekta', M + 154, y + 8.7);
  y += 16;

  // Section B
  setF(8.5, true);
  doc.text('B. DANE IDENTYFIKACYJNE PODATNIKA', M, y);
  y += 2;
  drawBox(M, y, W, 11, { lineWidth: 0.35 });
  setF(6.5, false);
  doc.text('Nazwa pełna / Nazwisko, pierwsze imię', M + 1.5, y + 3.2);
  setF(9.0, false);
  doc.text((f.taxpayerName || settings?.companyName || '').toUpperCase().slice(0, 95), M + 1.5, y + 8.3);
  y += 15;

  // Section C
  setF(8.5, true);
  doc.text('C. ROZLICZENIE PODATKU NALEŻNEGO', M, y);
  // Column headers for C
  setF(6.8, true);
  doc.text('Podstawa opodatkowania w zł', xCol1 + col1W / 2, y, { align: 'center' });
  doc.text('Podatek należny w zł', xCol2 + col2W / 2, y, { align: 'center' });
  y += 2;

  const sectionCRows = [
    { label: 'Dostawa towarów oraz świadczenie usług na terytorium kraju, zwolnione od podatku', p1: 'P_10', v1: f.P_10, p2: null, v2: null, h: 7.2 },
    { label: 'Dostawa towarów oraz świadczenie usług poza terytorium kraju', p1: 'P_11', v1: f.P_11, p2: null, v2: null, h: 7.2 },
    { label: 'w tym świadczenie usług, o których mowa w art. 100 ust. 1 pkt 4 ustawy', p1: 'P_12', v1: f.P_12, p2: null, v2: null, h: 7.2, indent: 8 },
    { label: 'Dostawa towarów oraz świadczenie usług na terytorium kraju, opodatkowane stawką 0%', p1: 'P_13', v1: f.P_13, p2: null, v2: null, h: 7.2 },
    { label: 'w tym dostawa towarów, o której mowa w art. 129 ustawy', p1: 'P_14', v1: f.P_14, p2: null, v2: null, h: 7.2, indent: 8 },
    { label: 'Dostawa towarów oraz świadczenie usług na terytorium kraju, opodatkowane stawką 5%', p1: 'P_15', v1: f.P_15, p2: 'P_16', v2: f.P_16, h: 7.2 },
    { label: 'Dostawa towarów oraz świadczenie usług na terytorium kraju, opodatkowane stawką 7% albo 8%', p1: 'P_17', v1: f.P_17, p2: 'P_18', v2: f.P_18, h: 7.2 },
    { label: 'Dostawa towarów oraz świadczenie usług na terytorium kraju, opodatkowane stawką 22% albo 23%', p1: 'P_19', v1: f.P_19, p2: 'P_20', v2: f.P_20, h: 7.2 },
    { label: 'Wewnątrzwspólnotowa dostawa towarów', p1: 'P_21', v1: f.P_21, p2: null, v2: null, h: 7.2 },
    { label: 'Eksport towarów', p1: 'P_22', v1: f.P_22, p2: null, v2: null, h: 7.2 },
    { label: 'Wewnątrzwspólnotowe nabycie towarów', p1: 'P_23', v1: f.P_23, p2: 'P_24', v2: f.P_24, h: 7.2 },
    { label: 'Import towarów podlegający rozliczeniu zgodnie z art. 33a ustawy', p1: 'P_25', v1: f.P_25, p2: 'P_26', v2: f.P_26, h: 7.2 },
    { label: 'Import usług z wyłączeniem usług nabywanych od podatników podatku od wartości dodanej, do których stosuje się art. 28b ustawy', p1: 'P_27', v1: f.P_27, p2: 'P_28', v2: f.P_28, h: 9.0 },
    { label: 'Import usług nabywanych od podatników podatku od wartości dodanej, do których stosuje się art. 28b ustawy', p1: 'P_29', v1: f.P_29, p2: 'P_30', v2: f.P_30, h: 9.0 },
    { label: 'Dostawa towarów, dla których podatnikiem jest nabywca zgodnie z art. 17 ust. 1 pkt 5 ustawy', p1: 'P_31', v1: f.P_31, p2: 'P_32', v2: f.P_32, h: 7.2 },
    { label: 'Kwota podatku należnego od towarów i usług objętych spisem z natury, o którym mowa w art. 14 ust. 5 ustawy', p1: null, v1: null, p2: 'P_33', v2: f.P_33, h: 7.8 },
    { label: 'Zwrot odliczonej lub zwróconej kwoty wydatkowanej na zakup kas rejestrujących, o którym mowa w art. 111 ust. 6 ustawy', p1: null, v1: null, p2: 'P_34', v2: f.P_34, h: 8.2 },
    { label: 'Kwota podatku należnego od wewnątrzwspólnotowego nabycia środków transportu (art. 103 ust. 3 w zw. z ust. 4 ustawy)', p1: null, v1: null, p2: 'P_35', v2: f.P_35, h: 8.2 },
    { label: 'Kwota podatku od wewnątrzwspólnotowego nabycia towarów (art. 103 ust. 5aa w terminach art. 103 ust. 5a i 5ac ustawy)', p1: null, v1: null, p2: 'P_36', v2: f.P_36, h: 8.2 },
    { label: 'Kwota podatku od niezwróconej kaucji pobranej za produkty w opakowaniach na napoje objęte systemem kaucyjnym (art. 17b)', p1: null, v1: null, p2: 'P_360', v2: f.P_360, h: 8.8 },
    {
      label: 'Razem: Poz. P_37 = suma P_10, P_11, P_13, P_15, P_17, P_19, P_21, P_22, P_23, P_25, P_27, P_29 i P_31.\nPoz. P_38 = suma P_16, P_18, P_20, P_24, P_26, P_28, P_30, P_32, P_33 i P_34 pomniejszona o P_35, P_36 i P_360.',
      p1: 'P_37', v1: f.P_37, p2: 'P_38', v2: f.P_38, h: 12.5, bold: true, showZero: true
    }
  ];

  for (const row of sectionCRows) {
    const indent = row.indent || 0;
    const labelW = colLabelW - indent + (row.p1 ? 0 : col1W);
    drawBox(xLabel + indent, y, labelW, row.h, { lineWidth: 0.25 });
    setF(row.bold ? 6.4 : 6.7, Boolean(row.bold));
    const lines = doc.splitTextToSize(row.label, labelW - 2.5);
    doc.text(lines, xLabel + indent + 1.3, y + 3.0);

    if (row.p1) {
      drawValueCell(xCol1, y, col1W, row.h, row.p1, row.v1, { showZero: row.showZero });
      if (row.p2) {
        drawValueCell(xCol2, y, col2W, row.h, row.p2, row.v2, { showZero: row.showZero });
      } else {
        drawValueCell(xCol2, y, col2W, row.h, null, null, { shaded: true });
      }
    } else if (row.p2) {
      drawValueCell(xCol2, y, col2W, row.h, row.p2, row.v2, { showZero: row.showZero });
    }
    y += row.h;
  }

  drawFooter(1);

  // ── PAGE 2 ────────────────────────────────────────────────────────────────
  doc.addPage();
  y = 12;

  setF(8.5, true);
  doc.text('D. ROZLICZENIE PODATKU NALICZONEGO', M, y);
  y += 5;

  // D.1
  setF(7.8, true);
  doc.text('D.1. PRZENIESIENIA', M, y);
  setF(6.8, true);
  doc.text('Podatek do odliczenia w zł', xCol2 + col2W / 2, y, { align: 'center' });
  y += 2;
  drawBox(M, y, colLabelW + col1W, 9, { lineWidth: 0.25 });
  setF(6.8, false);
  doc.text('Kwota nadwyżki z poprzedniej deklaracji', M + 1.5, y + 3.5);
  drawValueCell(xCol2, y, col2W, 9, 'P_39', f.P_39);
  y += 13;

  // D.2
  setF(7.8, true);
  doc.text('D.2. NABYCIE TOWARÓW I USŁUG ORAZ PODATEK NALICZONY Z UWZGLĘDNIENIEM KOREKT', M, y);
  y += 4;
  setF(6.8, true);
  doc.text('Wartość netto w zł', xCol1 + col1W / 2, y, { align: 'center' });
  doc.text('Podatek naliczony w zł', xCol2 + col2W / 2, y, { align: 'center' });
  y += 1.5;

  const d2Rows = [
    { label: 'Nabycie towarów i usług zaliczanych u podatnika do środków trwałych', p1: 'P_40', v1: f.P_40, p2: 'P_41', v2: f.P_41 },
    { label: 'Nabycie towarów i usług pozostałych', p1: 'P_42', v1: f.P_42, p2: 'P_43', v2: f.P_43 }
  ];
  for (const r of d2Rows) {
    drawBox(M, y, colLabelW, 8.5, { lineWidth: 0.25 });
    setF(6.8, false);
    doc.text(r.label, M + 1.5, y + 3.5);
    drawValueCell(xCol1, y, col1W, 8.5, r.p1, r.v1);
    drawValueCell(xCol2, y, col2W, 8.5, r.p2, r.v2);
    y += 8.5;
  }
  y += 4.5;

  // D.3
  setF(7.8, true);
  doc.text('D.3. PODATEK NALICZONY - DO ODLICZENIA (w zł)', M, y);
  y += 2;
  const d3Rows = [
    { label: 'Korekta podatku naliczonego od nabycia środków trwałych', p: 'P_44', v: f.P_44 },
    { label: 'Korekta podatku naliczonego od pozostałych nabyć', p: 'P_45', v: f.P_45 },
    { label: 'Korekta podatku naliczonego, o której mowa w art. 89b ust. 1 ustawy', p: 'P_46', v: f.P_46 },
    { label: 'Korekta podatku naliczonego, o której mowa w art. 89b ust. 4 ustawy', p: 'P_47', v: f.P_47 },
    { label: 'Razem kwota podatku naliczonego do odliczenia\nSuma kwot z P_39, P_41, P_43, P_44, P_45, P_46 i P_47.', p: 'P_48', v: f.P_48, h: 10, bold: true, showZero: true }
  ];
  for (const r of d3Rows) {
    const h = r.h || 7.5;
    drawBox(M, y, colLabelW + col1W, h, { lineWidth: 0.25 });
    setF(6.8, Boolean(r.bold));
    doc.text(doc.splitTextToSize(r.label, colLabelW + col1W - 3), M + 1.5, y + 3.2);
    drawValueCell(xCol2, y, col2W, h, r.p, r.v, { showZero: r.showZero });
    y += h;
  }
  y += 5;

  // Section E
  setF(8.5, true);
  doc.text('E. OBLICZENIE WYSOKOŚCI ZOBOWIĄZANIA PODATKOWEGO LUB KWOTY ZWROTU (w zł)', M, y);
  y += 2;
  const eRows = [
    { label: 'Kwota wydatkowana na zakup kas rejestrujących, do odliczenia w danym okresie rozliczeniowym', p: 'P_49', v: f.P_49, h: 8.5, showZero: true },
    { label: 'Kwota podatku objęta zaniechaniem poboru', p: 'P_50', v: f.P_50, h: 8.5, showZero: true },
    { label: 'Kwota podatku podlegającego wpłacie do urzędu skarbowego\nJeżeli różnica P_38 - P_48 > 0, wówczas P_51 = P_38 - P_48 - P_49 - P_50, inaczej 0.', p: 'P_51', v: f.P_51, h: 10.5, bold: true, showZero: true },
    { label: 'Kwota wydatkowana na zakup kas rejestrujących, przysługująca do zwrotu w danym okresie rozliczeniowym', p: 'P_52', v: f.P_52, h: 8.5 },
    { label: 'Nadwyżka podatku naliczonego nad należnym\nJeżeli P_51 > 0 to P_53 = 0, inaczej P_53 = P_48 - P_38 + P_49 + P_52.', p: 'P_53', v: f.P_53, h: 10.5, bold: true, showZero: f.P_53 > 0 },
    { label: 'Kwota do zwrotu na rachunek bankowy wskazany przez podatnika', p: 'P_54', v: f.P_54, h: 8.5, indent: 12 }
  ];
  for (const r of eRows) {
    const indent = r.indent || 0;
    drawBox(M + indent, y, colLabelW + col1W - indent, r.h, { lineWidth: 0.25 });
    setF(6.7, Boolean(r.bold));
    doc.text(doc.splitTextToSize(r.label, colLabelW + col1W - indent - 3), M + indent + 1.5, y + 3.2);
    drawValueCell(xCol2, y, col2W, r.h, r.p, r.v, { showZero: r.showZero });
    y += r.h;
  }

  // Refund term checkboxes block (P_540, P_55, P_56, P_560, P_58)
  const refH = 18;
  drawBox(M + 18, y, 22, refH, { lineWidth: 0.25 });
  setF(6.5, false);
  doc.text('w tym kwota do\nzwrotu', M + 19.5, y + 7.5);
  const bx = M + 40;
  const bw = (W - 40) / 3;
  const refItems = [
    { x: bx, y, w: bw, h: 9, label: 'P_540. Zwrot w terminie 15 dni' },
    { x: bx + bw, y, w: bw, h: 9, label: 'P_55. Zwrot na rach. VAT (25 dni)' },
    { x: bx + bw * 2, y, w: bw, h: 9, label: 'P_56. Zwrot 25 dni (art. 87 ust. 6)' },
    { x: bx, y: y + 9, w: bw, h: 9, label: 'P_560. Zwrot w terminie 40 dni' },
    { x: bx + bw, y: y + 9, w: bw * 2, h: 9, label: 'P_58. Zwrot na rachunek rozliczeniowy w terminie 180 dni' }
  ];
  for (const item of refItems) {
    drawBox(item.x, item.y, item.w, item.h, { lineWidth: 0.25 });
    setF(6.2, false);
    doc.text(doc.splitTextToSize(item.label, item.w - 8), item.x + 1.2, item.y + 3.3);
    drawCheckbox(item.x + item.w - 5.5, item.y + 2.5, 3.8, false);
  }
  y += refH;

  // P_59 / P_60 / P_61 / P_62
  drawBox(M + 18, y, 76, 9, { lineWidth: 0.25 });
  setF(6.4, false);
  doc.text('P_59. Zaliczenie zwrotu na poczet przyszłych zobowiązań', M + 19.5, y + 3.5);
  drawCheckbox(M + 88, y + 2.5, 3.8, false);
  drawBox(M + 94, y, 58, 9, { lineWidth: 0.25 });
  doc.text('Wysokość zwrotu do zaliczenia', M + 95.5, y + 3.5);
  drawValueCell(xCol2, y, col2W, 9, 'P_60', 0);
  y += 9;

  drawBox(M + 18, y, 76, 8, { lineWidth: 0.25 });
  doc.text('Rodzaj przyszłego zobowiązania podatkowego', M + 19.5, y + 3.5);
  drawBox(M + 94, y, W - 94, 8, { lineWidth: 0.25 });
  setF(6.5, true);
  doc.text('P_61.', M + 95.5, y + 3.2);
  y += 8;

  drawBox(M + 35, y, colLabelW + col1W - 35, 9.5, { lineWidth: 0.25 });
  setF(6.8, true);
  doc.text('Kwota do przeniesienia na następny okres rozliczeniowy\nOd kwoty z P_53 należy odjąć kwotę z P_54.', M + 36.5, y + 3.4);
  drawValueCell(xCol2, y, col2W, 9.5, 'P_62', f.P_62, { showZero: f.P_62 > 0 });
  y += 14;

  // Section F
  setF(8.5, true);
  doc.text('F. INFORMACJE DODATKOWE', M, y);
  y += 2;
  drawBox(M, y, 42, 11, { lineWidth: 0.25 });
  setF(6.2, false);
  doc.text('Podatnik wykonywał w okresie\nrozliczeniowym czynności:', M + 1.2, y + 3.5);
  const fChecks = [
    { p: 'P_63.', lbl: 'art. 119 ustawy' },
    { p: 'P_64.', lbl: 'art. 120 ust. 4/5' },
    { p: 'P_65.', lbl: 'art. 122 ustawy' },
    { p: 'P_66.', lbl: 'art. 136 ustawy' }
  ];
  const fcW = (W - 42) / 4;
  fChecks.forEach((fc, i) => {
    const cx = M + 42 + i * fcW;
    drawBox(cx, y, fcW, 11, { lineWidth: 0.25 });
    setF(6.3, true);
    doc.text(fc.p, cx + 1.2, y + 3);
    drawCheckbox(cx + 3, y + 5.2, 3.6, false);
    setF(6.3, false);
    doc.text(fc.lbl, cx + 8, y + 8);
  });
  y += 11;

  drawBox(M, y, W / 2, 10, { lineWidth: 0.25 });
  setF(6.3, false);
  doc.text('P_660. Podatnik ułatwiał czynności z art. 109b ust. 4 ustawy', M + 1.5, y + 3.3);
  drawCheckbox(M + 60, y + 5.2, 3.6, false);
  doc.text('tak', M + 65, y + 8);

  drawBox(M + W / 2, y, W / 2, 10, { lineWidth: 0.25 });
  doc.text('P_67. Podatnik korzysta z obniżenia z art. 108d ustawy', M + W / 2 + 1.5, y + 3.3);
  drawCheckbox(M + W / 2 + 60, y + 5.2, 3.6, false);
  doc.text('tak', M + W / 2 + 65, y + 8);
  y += 10;

  drawBox(M, y, colLabelW + col1W, 7.5, { lineWidth: 0.25 });
  doc.text('Wysokość korekty podstawy opodatkowania, o której mowa w art. 89a ust. 1 ustawy', M + 1.5, y + 3.5);
  drawValueCell(xCol2, y, col2W, 7.5, 'P_68', 0);
  y += 7.5;

  drawBox(M, y, colLabelW + col1W, 7.5, { lineWidth: 0.25 });
  doc.text('Wysokość korekty podatku należnego, o której mowa w art. 89a ust. 1 ustawy', M + 1.5, y + 3.5);
  drawValueCell(xCol2, y, col2W, 7.5, 'P_69', 0);
  y += 7.5;

  drawBox(M, y, W, 12, { lineWidth: 0.25 });
  doc.text('Uzasadnienie przyczyny złożenia korekty', M + 1.5, y + 3.5);

  drawFooter(2);

  const filename = `${formTitle}_${f.year}_${String(f.month).padStart(2, '0')}_${f.nip}.pdf`;
  return {
    doc,
    filename,
    blob: () => doc.output('blob'),
    arrayBuffer: () => doc.output('arraybuffer'),
    base64: () => (doc.output('datauristring').split(',')[1] || '')
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. OFFICIAL 4-PAGE ZUS DRA DECLARATION PDF (e-Płatnik 5.7 layout, Blocks I–XIV)
// ═════════════════════════════════════════════════════════════════════════════

export async function generateZusDraPdf({
  year,
  month,
  settings = {},
  zusBreakdown = null,
  prevMonthIncome = 0,
  ytdRevenue = 0,
  annualReconciliation = null,
  declarationSeq = 1,
  accidentRate = 1.67,
  filledDate = null
}) {
  const yNum = parseInt(year, 10) || 2026;
  const mNum = Math.min(12, Math.max(1, parseInt(month, 10) || 1));
  const params = getStatutoryParams(yNum);
  const { doc, fontName } = await createPolishPdfDoc();

  const M = 9;
  const W = 210 - M * 2; // 192mm
  const setF = (size, bold = false) => {
    doc.setFont(fontName, bold ? 'bold' : 'normal');
    doc.setFontSize(size);
  };

  const drawBox = (x, y, w, h, lw = 0.25) => {
    doc.setLineWidth(lw);
    doc.rect(x, y, w, h, 'S');
  };

  // Draws individual character grid cells (e.g. NIP, REGON, PESEL, name)
  const drawCharGrid = (x, y, count, value = '', { cellW = 4.2, cellH = 4.6, alignRight = false } = {}) => {
    const str = String(value || '');
    const chars = str.slice(0, count).split('');
    const offset = alignRight ? Math.max(0, count - chars.length) : 0;
    doc.setLineWidth(0.2);
    for (let i = 0; i < count; i++) {
      const cx = x + i * cellW;
      doc.rect(cx, y, cellW, cellH, 'S');
      const ch = chars[i - offset];
      if (ch && ch !== ' ') {
        setF(7.8, false);
        doc.text(ch, cx + cellW / 2, y + cellH - 1.1, { align: 'center' });
      }
    }
  };

  // Draws Polish ZUS amount grid: [intBoxes] , [2 decBoxes]
  const drawAmountGrid = (x, y, val, { intBoxes = 7, cellW = 3.6, cellH = 4.5, blankIfNull = false } = {}) => {
    const isBlank = blankIfNull && (val === null || val === undefined);
    const num = Number(val) || 0;
    const [intPart, decPart] = num.toFixed(2).split('.');
    doc.setLineWidth(0.2);
    const intChars = isBlank ? [] : intPart.split('');
    const offset = Math.max(0, intBoxes - intChars.length);
    for (let i = 0; i < intBoxes; i++) {
      const cx = x + i * cellW;
      doc.rect(cx, y, cellW, cellH, 'S');
      const ch = intChars[i - offset];
      if (ch) {
        setF(7.6, false);
        doc.text(ch, cx + cellW / 2, y + cellH - 1.1, { align: 'center' });
      }
    }
    const commaX = x + intBoxes * cellW;
    setF(8.5, true);
    doc.text(',', commaX + 0.8, y + cellH - 0.8);
    const decStart = commaX + 2.0;
    for (let j = 0; j < 2; j++) {
      const cx = decStart + j * cellW;
      doc.rect(cx, y, cellW, cellH, 'S');
      if (!isBlank && decPart[j]) {
        setF(7.6, false);
        doc.text(decPart[j], cx + cellW / 2, y + cellH - 1.1, { align: 'center' });
      }
    }
    setF(6.2, false);
  };

  const drawDateBoxes = (x, y, ymd, { cellW = 3.8, cellH = 4.6 } = {}) => {
    const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const dd = m ? m[3] : '';
    const mm = m ? m[2] : '';
    const yyyy = m ? m[1] : '';
    drawCharGrid(x, y, 2, dd, { cellW, cellH });
    setF(8, false);
    doc.text('/', x + cellW * 2 + 1.0, y + cellH - 1.1);
    drawCharGrid(x + cellW * 2 + 2.8, y, 2, mm, { cellW, cellH });
    doc.text('/', x + cellW * 4 + 3.8, y + cellH - 1.1);
    drawCharGrid(x + cellW * 4 + 5.6, y, 4, yyyy, { cellW, cellH });
  };

  const drawZusHeader = (pageNum) => {
    drawBox(M, 8, 28, 8.5, 0.3);
    setF(6.2, true);
    doc.text('ZAKŁAD UBEZPIECZEŃ\nSPOŁECZNYCH', M + 14, 11.4, { align: 'center' });
    setF(7.5, false);
    doc.text(`strona: ${pageNum} / 4`, M + 31, 13.5);
    setF(11.0, true);
    doc.text('DEKLARACJA ROZLICZENIOWA', M + 102, 13.5, { align: 'center' });
    setF(11.5, true);
    doc.text('ZUS DRA', M + W, 13.5, { align: 'right' });
    doc.setLineWidth(0.5);
    doc.line(M, 17.5, M + W, 17.5);
  };

  const drawZusFooter = () => {
    setF(6.5, false);
    doc.setTextColor(70, 70, 70);
    doc.text('Formularz: ZUS DRA (The Accountant — wzór zgodny z e-Płatnik 5.7)', M + W / 2, 290, { align: 'center' });
    doc.setTextColor(0, 0, 0);
  };

  const drawCheckSquare = (x, y, checked, size = 4.2) => {
    drawBox(x, y, size, size, 0.3);
    if (checked) {
      setF(8.5, true);
      doc.text('X', x + size / 2, y + size - 0.8, { align: 'center' });
    }
  };

  // Resolve identity & calculated values
  const nip = String(settings?.nip || '').replace(/\D/g, '');
  const regon = String(settings?.regon || '').replace(/\D/g, '');
  const pesel = String(settings?.pesel || settings?.ksefSignerPesel || '').replace(/\D/g, '');
  const birthDate = String(settings?.birthDate || decodeBirthDateFromPesel(pesel) || '');
  const shortName = String(settings?.shortName || settings?.companyName || '').toUpperCase().slice(0, 31);
  const lastName = String(settings?.lastName || '').toUpperCase().slice(0, 31);
  const firstName = String(settings?.firstName || '').toUpperCase().slice(0, 22);

  const social = zusBreakdown?.social || { base: 0, pension: 0, disability: 0, sickness: 0, accident: 0, fp_fs: 0, total: 0 };
  const health = Number(zusBreakdown?.health || 0);
  const pension = Number(social.pension || 0);
  const disability = Number(social.disability || 0);
  const sickness = Number(social.sickness || 0);
  const accident = Number(social.accident || 0);
  const fpFs = Number(social.fp_fs || 0);
  const sumPenDis = Math.round((pension + disability) * 100) / 100;
  const sumSickAcc = Math.round((sickness + accident) * 100) / 100;
  const socialOnlyNoFp = Math.round((sumPenDis + sumSickAcc) * 100) / 100; // IV.37 (excludes FP/FS which goes in VII.01!)
  const grandTotal = Math.round((socialOnlyNoFp + health + fpFs) * 100) / 100;

  const schemeKey = zusBreakdown?.scheme || 'standard';
  const titleCode = schemeKey === 'start' ? '054000'
    : (schemeKey === 'preferential' ? '057000'
      : (schemeKey === 'maly_zus_plus' ? '059000' : '051000'));
  const socialBase = Number(social.base || 0);
  const sickBase = sickness > 0 ? socialBase : 0;

  const taxScheme = settings?.taxScheme || 'scale';
  const healthBase = (() => {
    if (health <= 0) return 0;
    if (taxScheme === 'ryczalt') {
      const [t1, t2] = params.ryczaltHealthTiers;
      if (Math.abs(health - t1) < 0.5) return Math.round((t1 / 0.09) * 100) / 100;
      if (Math.abs(health - t2) < 0.5) return Math.round((t2 / 0.09) * 100) / 100;
      return Math.round((health / 0.09) * 100) / 100;
    }
    // Contribution year runs Feb–Jan, so January uses the previous year's minimum base.
    const minBase = getStatutoryParams(mNum === 1 ? yNum - 1 : yNum).minHealthBase;
    return Math.max(minBase, Number(prevMonthIncome) || 0);
  })();

  const todayYmd = filledDate || getWarsawTodayYmd();

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 1: Blocks I, II, III, IV, V
  // ═══════════════════════════════════════════════════════════════════════════
  drawZusHeader(1);
  let y = 20;

  // BLOCK I
  drawBox(M, y, W, 22, 0.35);
  setF(7.5, true);
  doc.text('I. DANE ORGANIZACYJNE', M + 1.5, y + 3.8);
  drawCharGrid(M + 1.5, y + 5.4, 1, '6', { cellW: 4.5, cellH: 4.6 });
  setF(6.3, false);
  doc.text('01. Termin przysyłania\ndeklaracji i raportów', M + 7.5, y + 7.2);

  doc.text('02. Identyfikator deklaracji (numer/mm/rrrr)', M + 66, y + 6.2);
  const seqStr = String(declarationSeq).padStart(2, '0');
  const mStr = String(mNum).padStart(2, '0');
  drawCharGrid(M + 66, y + 7.4, 2, seqStr, { cellW: 4.0, cellH: 4.4 });
  drawCharGrid(M + 76, y + 7.4, 2, mStr, { cellW: 4.0, cellH: 4.4 });
  setF(8.0, false);
  doc.text('/', M + 85, y + 10.8);
  drawCharGrid(M + 87, y + 7.4, 4, String(yNum), { cellW: 4.0, cellH: 4.4 });

  setF(6.3, false);
  doc.text('05. Znak i numer decyzji pokontrolnej', M + 130, y + 6.2);
  drawCharGrid(M + 130, y + 7.4, 14, '', { cellW: 4.1, cellH: 4.4 });

  setF(6.3, false);
  doc.text('03. Data nadania (dd/mm/rrrr)', M + 1.5, y + 15.2);
  drawDateBoxes(M + 1.5, y + 16.2, '', { cellW: 3.6, cellH: 4.2 });
  setF(6.3, false);
  doc.text('04. Nalepka "R"', M + 76, y + 15.2);
  drawCharGrid(M + 76, y + 16.2, 18, '', { cellW: 4.1, cellH: 4.2 });
  y += 23.5;

  // BLOCK II
  drawBox(M, y, W, 38, 0.35);
  setF(7.5, true);
  doc.text('II. DANE IDENTYFIKACYJNE PŁATNIKA SKŁADEK', M + 1.5, y + 3.8);
  setF(6.3, false);
  doc.text('01. Numer NIP (wpisać bez kresek)', M + 1.5, y + 7.5);
  drawCharGrid(M + 1.5, y + 8.4, 10, nip, { cellW: 4.2, cellH: 4.5 });
  setF(6.3, false);
  doc.text('02. Numer REGON', M + 74, y + 7.5);
  drawCharGrid(M + 74, y + 8.4, 14, regon, { cellW: 4.2, cellH: 4.5 });

  setF(6.3, false);
  doc.text('03. Numer PESEL 1)', M + 1.5, y + 15.6);
  drawCharGrid(M + 1.5, y + 16.4, 11, pesel, { cellW: 4.2, cellH: 4.5 });
  setF(6.3, false);
  doc.text('04. Rodzaj dokumentu:', M + 66, y + 15.6);
  drawCharGrid(M + 101, y + 16.4, 1, '', { cellW: 4.2, cellH: 4.5 });
  setF(6.3, false);
  doc.text('05. Seria i numer dokumentu', M + 110, y + 15.6);
  drawCharGrid(M + 110, y + 16.4, 9, '', { cellW: 4.2, cellH: 4.5 });

  setF(6.3, false);
  doc.text('06. Nazwa skrócona', M + 1.5, y + 23.4);
  drawCharGrid(M + 1.5, y + 24.2, 31, shortName, { cellW: 4.1, cellH: 4.3 });

  setF(6.3, false);
  doc.text('07. Nazwisko', M + 1.5, y + 30.2);
  drawCharGrid(M + 1.5, y + 31.0, 22, lastName, { cellW: 4.0, cellH: 4.3 });
  setF(6.3, false);
  doc.text('08. Imię pierwsze', M + 93, y + 30.2);
  drawCharGrid(M + 93, y + 31.0, 14, firstName, { cellW: 4.0, cellH: 4.3 });
  setF(6.3, false);
  doc.text('09. Data urodzenia (dd/mm/rrrr)', M + 151, y + 30.2);
  drawDateBoxes(M + 151, y + 31.0, birthDate, { cellW: 3.3, cellH: 4.3 });
  y += 39.5;

  // BLOCK III
  drawBox(M, y, W, 14, 0.35);
  setF(7.5, true);
  doc.text('III. INNE INFORMACJE', M + 1.5, y + 3.8);
  setF(6.3, false);
  doc.text('01. Liczba ubezpieczonych', M + 1.5, y + 7.4);
  drawCharGrid(M + 1.5, y + 8.3, 6, '1', { cellW: 4.1, cellH: 4.4 });
  setF(6.3, false);
  doc.text('02. Wniosek pracodawcy o dofinansowanie składek (PFRON) 2)', M + 42, y + 7.4);
  drawCheckSquare(M + 112, y + 8.3, false, 4.4);
  setF(6.3, false);
  doc.text('03. Stopa procentowa składek wypadkowych', M + 128, y + 7.4);
  const [accInt, accDec] = Number(accidentRate || 1.67).toFixed(2).split('.');
  drawCharGrid(M + 154, y + 8.3, 2, accInt, { cellW: 4.0, cellH: 4.4, alignRight: true });
  setF(8.5, true);
  doc.text(',', M + 162.8, y + 11.8);
  drawCharGrid(M + 164.2, y + 8.3, 2, accDec, { cellW: 4.0, cellH: 4.4 });
  y += 15.5;

  // BLOCK IV
  const blockIvH = 128;
  drawBox(M, y, W, blockIvH, 0.35);
  setF(7.5, true);
  doc.text('IV. ZESTAWIENIE NALEŻNYCH SKŁADEK NA UBEZPIECZENIA SPOŁECZNE ORAZ ŹRÓDEŁ FINANSOWANIA', M + 1.5, y + 3.8);
  doc.line(M, y + 5.2, M + W, y + 5.2);

  const drawIvGroup = (startY, headers, rowsData) => {
    const colW = (W - 6) / 3;
    const x0 = M + 4;
    setF(6.4, true);
    headers.forEach((h, idx) => {
      doc.text(h, x0 + idx * colW + colW / 2, startY + 2.9, { align: 'center' });
    });
    let ry = startY + 4.8;
    rowsData.forEach((r) => {
      doc.setLineWidth(0.2);
      doc.line(M, ry, M + W, ry);
      setF(6.0, false);
      doc.text(r.c1Label, x0 + 1.0, ry + 2.8);
      drawAmountGrid(x0 + 23, ry + 3.5, r.v1, { intBoxes: 6, cellW: 3.2, cellH: 4.0 });
      setF(6.0, false);
      doc.text(r.c2Label, x0 + colW + 1.0, ry + 2.8);
      drawAmountGrid(x0 + colW + 23, ry + 3.5, r.v2, { intBoxes: 6, cellW: 3.2, cellH: 4.0 });
      setF(6.0, false);
      doc.text(r.c3Label, x0 + colW * 2 + 1.0, ry + 2.8);
      drawAmountGrid(x0 + colW * 2 + 23, ry + 3.5, r.v3, { intBoxes: 6, cellW: 3.2, cellH: 4.0 });
      ry += 8.6;
    });
    return ry;
  };

  let ivy = drawIvGroup(y + 5.5,
    ['Kwota składek na ub. emerytalne', 'Kwota składek na ub. rentowe', 'Suma składek emerytalnych i rentowych'],
    [
      { c1Label: '01.', v1: pension, c2Label: '02.', v2: disability, c3Label: '03. (p.01 + p.02)', v3: sumPenDis },
      { c1Label: '04. ubezpieczonych', v1: pension, c2Label: '05. ubezpieczonych', v2: disability, c3Label: '06. (p.04 + p.05)', v3: sumPenDis },
      { c1Label: '07. płatnika składek', v1: 0, c2Label: '08. płatnika składek', v2: 0, c3Label: '09. (p.07 + p.08)', v3: 0 },
      { c1Label: '10. budżet państwa', v1: 0, c2Label: '11. budżet państwa', v2: 0, c3Label: '12. (p.10 + p.11)', v3: 0 },
      { c1Label: '13. PFRON 2)', v1: 0, c2Label: '14. PFRON 2)', v2: 0, c3Label: '15. (p.13 + p.14)', v3: 0 },
      { c1Label: '16. Fundusz Kościelny', v1: 0, c2Label: '17. Fundusz Kościelny', v2: 0, c3Label: '18. (p.16 + p.17)', v3: 0 }
    ]
  );

  doc.setLineWidth(0.4);
  doc.line(M, ivy, M + W, ivy);
  ivy = drawIvGroup(ivy + 0.5,
    ['Kwota składek na ub. chorobowe', 'Kwota składek na ub. wypadkowe', 'Suma składek chorobowych i wypadkowych'],
    [
      { c1Label: '19.', v1: sickness, c2Label: '20.', v2: accident, c3Label: '21. (p.19 + p.20)', v3: sumSickAcc },
      { c1Label: '22. ubezpieczonych', v1: sickness, c2Label: '23. ubezpieczonych', v2: accident, c3Label: '24. (p.22 + p.23)', v3: sumSickAcc },
      { c1Label: '25. płatnika składek', v1: 0, c2Label: '26. płatnika składek', v2: 0, c3Label: '27. (p.25 + p.26)', v3: 0 },
      { c1Label: '28. budżet państwa 3)', v1: 0, c2Label: '29. budżet państwa', v2: 0, c3Label: '30. (p.28 + p.29)', v3: 0 },
      { c1Label: '31. PFRON 2)', v1: 0, c2Label: '32. PFRON 2)', v2: 0, c3Label: '33. (p.31 + p.32)', v3: 0 },
      { c1Label: '34. Fundusz Kościelny', v1: 0, c2Label: '35. Fundusz Kościelny', v2: 0, c3Label: '36. (p.34 + p.35)', v3: 0 }
    ]
  );

  doc.setLineWidth(0.35);
  doc.line(M, ivy, M + W, ivy);
  setF(6.8, true);
  doc.text('37. Kwota składek na ubezpieczenia społeczne, które powinien przekazać płatnik składek (p.06 + p.09 + p.24 + p.27)', M + 4, ivy + 4.5);
  drawAmountGrid(M + 145, ivy + 1.5, socialOnlyNoFp, { intBoxes: 7, cellW: 3.6, cellH: 4.6 });
  y += blockIvH + 2.5;

  // BLOCK V
  drawBox(M, y, W, 29, 0.35);
  setF(7.5, true);
  doc.text('V. ZESTAWIENIE WYPŁACONYCH ŚWIADCZEŃ PODLEGAJĄCYCH ROZLICZENIU W CIĘŻAR SKŁADEK', M + 1.5, y + 3.8);
  setF(6.4, false);
  doc.text('01. Świadczenia z ub. chorobowego', M + 1.5, y + 9.5);
  drawAmountGrid(M + 55, y + 6.5, 0, { intBoxes: 6, cellW: 3.3, cellH: 4.3 });
  doc.text('03. Świadczenia z ub. wypadkowego', M + 98, y + 9.5);
  drawAmountGrid(M + 150, y + 6.5, 0, { intBoxes: 6, cellW: 3.3, cellH: 4.3 });

  doc.text('02. Wynagrodzenie płatnika (chorobowe)', M + 1.5, y + 16.5);
  drawAmountGrid(M + 55, y + 13.5, 0, { intBoxes: 6, cellW: 3.3, cellH: 4.3 });
  doc.text('04. Świadczenia finansowane z FUS 4)', M + 98, y + 16.5);
  drawAmountGrid(M + 150, y + 13.5, 0, { intBoxes: 6, cellW: 3.3, cellH: 4.3 });

  setF(6.8, true);
  doc.text('05. Łączna kwota do potrącenia (p.01 + p.02 + p.03 + p.04)', M + 74, y + 24.5);
  drawAmountGrid(M + 150, y + 21.5, 0, { intBoxes: 6, cellW: 3.3, cellH: 4.5 });

  drawZusFooter();

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 2: Blocks VI, VII, VIII, IX, X, XI (part 1)
  // ═══════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawZusHeader(2);
  y = 20;

  // BLOCK VI
  drawBox(M, y, W, 37, 0.35);
  setF(7.5, true);
  doc.text('VI. ZESTAWIENIE NALEŻNYCH SKŁADEK NA UBEZPIECZENIE ZDROWOTNE', M + 1.5, y + 3.8);
  setF(6.2, false);
  doc.text('01. Finansowana przez płatnika składek 5)', M + 1.5, y + 9.5);
  drawAmountGrid(M + 61, y + 6.5, 0, { intBoxes: 6, cellW: 3.3, cellH: 4.4 });
  setF(6.2, false);
  doc.text('05. Do przekazania przez płatnika (p.01+p.02)', M + 98, y + 9.5);
  drawAmountGrid(M + 154, y + 6.5, health, { intBoxes: 6, cellW: 3.3, cellH: 4.4 });

  setF(6.2, false);
  doc.text('02. Finansowana przez ubezpieczonych', M + 1.5, y + 16.5);
  drawAmountGrid(M + 61, y + 13.5, health, { intBoxes: 6, cellW: 3.3, cellH: 4.4 });
  setF(6.2, false);
  doc.text('06. Należne wynagrodzenie płatnika 6)', M + 98, y + 16.5);
  drawAmountGrid(M + 154, y + 13.5, null, { intBoxes: 6, cellW: 3.3, cellH: 4.4, blankIfNull: true });

  setF(6.2, false);
  doc.text('03. Finansowana przez Fundusz Kościelny', M + 1.5, y + 23.5);
  drawAmountGrid(M + 61, y + 20.5, 0, { intBoxes: 6, cellW: 3.3, cellH: 4.4 });

  setF(6.2, false);
  doc.text('04. Z budżetu państwa bezp. do ZUS', M + 1.5, y + 30.5);
  drawAmountGrid(M + 61, y + 27.5, 0, { intBoxes: 6, cellW: 3.3, cellH: 4.4 });
  setF(6.6, true);
  doc.text('07. Kwota do zapłaty (p.05 - p.06)', M + 98, y + 30.5);
  drawAmountGrid(M + 154, y + 27.5, health, { intBoxes: 6, cellW: 3.3, cellH: 4.6 });
  y += 39;

  // BLOCK VII
  drawBox(M, y, W, 22, 0.35);
  setF(7.5, true);
  doc.text('VII. ZESTAWIENIE NALEŻNYCH SKŁADEK NA FP I FS ORAZ FGŚP', M + 1.5, y + 3.8);
  setF(6.4, false);
  doc.text('01. Kwota należnych składek na Fundusz Pracy i Fundusz Solidarnościowy 7)', M + 1.5, y + 9.5);
  drawAmountGrid(M + 100, y + 6.5, fpFs, { intBoxes: 6, cellW: 3.4, cellH: 4.4 });
  doc.text('02. Kwota należnych składek na FGŚP', M + 1.5, y + 16.5);
  drawAmountGrid(M + 100, y + 13.5, 0, { intBoxes: 6, cellW: 3.4, cellH: 4.4 });
  setF(6.8, true);
  doc.text('03. Kwota do zapłaty (p.01 + p.02)', M + 144, y + 12.2);
  drawAmountGrid(M + 152, y + 13.5, fpFs, { intBoxes: 6, cellW: 3.4, cellH: 4.6 });
  y += 24;

  // BLOCK VIII
  drawBox(M, y, W, 19, 0.35);
  setF(7.5, true);
  doc.text('VIII. ZESTAWIENIE NALEŻNYCH SKŁADEK NA FUNDUSZ EMERYTUR POMOSTOWYCH', M + 1.5, y + 3.8);
  setF(6.4, false);
  doc.text('01. Liczba pracowników (FEP)', M + 1.5, y + 9.5);
  drawCharGrid(M + 55, y + 6.5, 5, '0', { cellW: 4.0, cellH: 4.4 });
  doc.text('02. Liczba stanowisk pracy', M + 1.5, y + 15.8);
  drawCharGrid(M + 55, y + 12.8, 5, '0', { cellW: 4.0, cellH: 4.4 });
  setF(6.8, true);
  doc.text('03. Suma należnych składek na FEP', M + 130, y + 10.5);
  drawAmountGrid(M + 152, y + 12.0, 0, { intBoxes: 6, cellW: 3.4, cellH: 4.5 });
  y += 21;

  // BLOCK IX
  drawBox(M, y, W, 17, 0.45);
  setF(7.5, true);
  doc.text('IX. ZESTAWIENIE NALEŻNYCH SKŁADEK DO ZWROTU / ZAPŁATY (P.IV.37 + P.VI.07 + P.VII.03 + P.VIII.03 - P.V.05)', M + 1.5, y + 4.0);
  setF(6.8, true);
  doc.text('01. Kwota do zwrotu przez ZUS 8)', M + 1.5, y + 8.5);
  drawAmountGrid(M + 12, y + 10.0, 0, { intBoxes: 7, cellW: 3.6, cellH: 4.8 });
  doc.text('02. Kwota do zapłaty', M + 105, y + 8.5);
  drawAmountGrid(M + 115, y + 10.0, grandTotal, { intBoxes: 7, cellW: 3.8, cellH: 5.0 });
  y += 19;

  // BLOCK X
  drawBox(M, y, W, 38, 0.35);
  setF(7.5, true);
  doc.text('X. DEKLARACJA DOCHODU (wypełniają osoby, które opłacają składki wyłącznie za siebie)', M + 1.5, y + 3.8);
  setF(6.5, false);
  doc.text('01. Kod tytułu ubezpieczenia', M + 1.5, y + 9.2);
  drawCharGrid(M + 48, y + 6.2, 4, titleCode.slice(0, 4), { cellW: 4.2, cellH: 4.5 });
  drawCharGrid(M + 67, y + 6.2, 2, titleCode.slice(4, 6), { cellW: 4.2, cellH: 4.5 });

  doc.text('02. Podstawa wymiaru składek emerytalne i rentowe', M + 1.5, y + 15.8);
  drawAmountGrid(M + 68, y + 12.8, socialBase, { intBoxes: 6, cellW: 3.5, cellH: 4.5 });
  doc.text('06. Informacja o przekroczeniu rocznej podstawy', M + 112, y + 15.8);
  drawCheckSquare(M + 183, y + 12.8, false, 4.4);

  doc.text('03. Podstawa wymiaru składek chorobowe', M + 1.5, y + 22.4);
  drawAmountGrid(M + 68, y + 19.4, sickBase, { intBoxes: 6, cellW: 3.5, cellH: 4.5 });

  doc.text('04. Podstawa wymiaru składek wypadkowe', M + 1.5, y + 29.0);
  drawAmountGrid(M + 68, y + 26.0, socialBase, { intBoxes: 6, cellW: 3.5, cellH: 4.5 });

  doc.text('05. Podstawa wymiaru składek na ub. zdrowotne', M + 1.5, y + 35.4);
  drawAmountGrid(M + 68, y + 32.4, healthBase, { intBoxes: 6, cellW: 3.5, cellH: 4.5 });
  y += 40;

  // BLOCK XI (part 1: Scale, Flat, Tax Card)
  drawBox(M, y, W, 65, 0.35);
  setF(7.2, true);
  doc.text('XI. FORMA OPODATKOWANIA OBOWIĄZUJĄCA W DANYM MIESIĄCU ORAZ PRZYCHÓD I DOCHÓD DLA SKŁADKI ZDROWOTNEJ', M + 1.5, y + 3.8);

  const isScale = taxScheme === 'scale';
  const isFlat = taxScheme === 'flat';
  const isRyczalt = taxScheme === 'ryczalt';

  // Scale (01-04)
  drawCheckSquare(M + 2, y + 7.5, isScale, 4.4);
  setF(6.8, true);
  doc.text('01. Forma opodatkowania: zasady ogólne - podatek według skali', M + 8.5, y + 10.8);
  setF(6.2, false);
  doc.text('02. Dochód z miesiąca poprzedzającego', M + 2, y + 15.2);
  drawAmountGrid(M + 2, y + 16.4, isScale ? Math.max(0, Number(prevMonthIncome) || 0) : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('03. Podstawa wymiaru składki zdrowotnej', M + 66, y + 15.2);
  drawAmountGrid(M + 66, y + 16.4, isScale ? healthBase : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('04. Kwota należnej składki', M + 130, y + 15.2);
  drawAmountGrid(M + 130, y + 16.4, isScale ? health : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });

  // Flat (05-08)
  drawCheckSquare(M + 2, y + 25.5, isFlat, 4.4);
  setF(6.8, true);
  doc.text('05. Forma opodatkowania: zasady ogólne - podatek liniowy', M + 8.5, y + 28.8);
  setF(6.2, false);
  doc.text('06. Dochód z miesiąca poprzedzającego', M + 2, y + 33.2);
  drawAmountGrid(M + 2, y + 34.4, isFlat ? Math.max(0, Number(prevMonthIncome) || 0) : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('07. Podstawa wymiaru składki zdrowotnej', M + 66, y + 33.2);
  drawAmountGrid(M + 66, y + 34.4, isFlat ? healthBase : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('08. Kwota należnej składki', M + 130, y + 33.2);
  drawAmountGrid(M + 130, y + 34.4, isFlat ? health : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });

  // Tax card (09-11)
  drawCheckSquare(M + 2, y + 44.5, false, 4.4);
  setF(6.8, true);
  doc.text('09. Forma opodatkowania: karta podatkowa', M + 8.5, y + 47.8);
  setF(6.2, false);
  doc.text('10. Podstawa wymiaru składki zdrowotnej', M + 2, y + 52.2);
  drawAmountGrid(M + 2, y + 53.4, null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('11. Kwota należnej składki', M + 66, y + 52.2);
  drawAmountGrid(M + 66, y + 53.4, null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });

  drawZusFooter();

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 3: Block XI (Ryczałt 12-20) + Block XII (Annual Health Reconciliation)
  // ═══════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawZusHeader(3);
  y = 20;

  drawBox(M, y, W, 56, 0.35);
  drawCheckSquare(M + 2, y + 3.0, isRyczalt, 4.4);
  setF(6.8, true);
  doc.text('12. Forma opodatkowania: ryczałt od przychodów ewidencjonowanych', M + 8.5, y + 6.3);
  setF(6.2, false);
  doc.text('13. Suma przychodów w bieżącym roku kalendarzowym 9)', M + 2, y + 11.2);
  drawAmountGrid(M + 2, y + 12.4, isRyczalt ? Math.max(0, Number(ytdRevenue) || 0) : null, { intBoxes: 8, cellW: 3.5, cellH: 4.5, blankIfNull: true });

  drawCheckSquare(M + 2, y + 20.0, false, 4.2);
  doc.text('14. Deklaracja opłacania składek na podstawie przychodów z poprzedniego roku kalendarzowego', M + 8.5, y + 23.0);

  doc.text('15. Przychody z ubiegłego roku 10)', M + 2, y + 28.2);
  drawAmountGrid(M + 2, y + 29.4, null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('16. Podstawa wymiaru składki zdrowotnej', M + 66, y + 28.2);
  drawAmountGrid(M + 66, y + 29.4, isRyczalt ? healthBase : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('17. Kwota należnej składki', M + 130, y + 28.2);
  drawAmountGrid(M + 130, y + 29.4, isRyczalt ? health : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });

  drawCheckSquare(M + 2, y + 39.5, false, 4.2);
  setF(6.8, true);
  doc.text('18. Bez formy opodatkowania', M + 8.5, y + 42.5);
  setF(6.2, false);
  doc.text('19. Podstawa wymiaru składki zdrowotnej', M + 2, y + 47.0);
  drawAmountGrid(M + 2, y + 48.2, null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('20. Kwota należnej składki', M + 66, y + 47.0);
  drawAmountGrid(M + 66, y + 48.2, null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  y += 59;

  // BLOCK XII (Annual Health Reconciliation — filled only when annualReconciliation provided, e.g. April filing)
  const hasAnnual = Boolean(annualReconciliation && annualReconciliation.taxYear);
  drawBox(M, y, W, 198, 0.35);
  setF(7.5, true);
  doc.text('XII. ROCZNE ROZLICZENIE SKŁADKI NA UBEZPIECZENIE ZDROWOTNE 11)', M + 1.5, y + 4.0);
  setF(6.4, false);
  doc.text('01. Rozliczenie składki zdrowotnej za rok', M + 1.5, y + 8.5);
  drawCharGrid(M + 1.5, y + 9.5, 4, hasAnnual ? String(annualReconciliation.taxYear) : '', { cellW: 4.2, cellH: 4.5 });
  drawCheckSquare(M + 35, y + 9.5, false, 4.2);
  doc.text('02. Zmiana formy od stycznia 2022 12)', M + 41, y + 12.5);
  drawCheckSquare(M + 110, y + 9.5, false, 4.2);
  doc.text('03. Zmiana formy od lipca 2022 13)', M + 116, y + 12.5);

  const annualIsScale = hasAnnual && taxScheme === 'scale';
  const annualIsFlat = hasAnnual && taxScheme === 'flat';
  const annualIsRyczalt = hasAnnual && taxScheme === 'ryczalt';

  const drawAnnualBlock = (ay, checkNum, title, active, fields) => {
    drawCheckSquare(M + 2, ay, active, 4.2);
    setF(6.8, true);
    doc.text(`${checkNum}. Forma opodatkowania: ${title}`, M + 8.5, ay + 3.2);
    setF(6.2, false);
    let cy = ay + 7.5;
    fields.forEach((fld) => {
      if (fld.pair) {
        doc.text(fld.l1, M + 2, cy);
        drawAmountGrid(M + 2, cy + 1.2, active ? fld.v1 : null, { intBoxes: 7, cellW: 3.5, cellH: 4.3, blankIfNull: true });
        doc.text(fld.l2, M + 74, cy);
        drawAmountGrid(M + 74, cy + 1.2, active ? fld.v2 : null, { intBoxes: 7, cellW: 3.5, cellH: 4.3, blankIfNull: true });
        cy += 9.5;
      } else {
        doc.text(fld.l1, M + 2, cy);
        drawAmountGrid(M + 2, cy + 1.2, active ? fld.v1 : null, { intBoxes: 7, cellW: 3.5, cellH: 4.3, blankIfNull: true });
        cy += 9.5;
      }
    });
    return cy;
  };

  let ay = y + 18;
  ay = drawAnnualBlock(ay, '04', 'zasady ogólne - podatek według skali', annualIsScale, [
    { l1: '05. Kwota dochodu osiągniętego z działalności gospodarczej', v1: annualReconciliation?.annualIncome },
    { l1: '08. Roczna podstawa wymiaru składki', v1: annualReconciliation?.annualBase, l2: '09. Roczna składka', v2: annualReconciliation?.annualHealthDue, pair: true },
    { l1: '10. Suma miesięcznych należnych składek', v1: annualReconciliation?.monthlyPaidSum },
    { l1: '11. Kwota do dopłaty (p.09 - p.10) 16)', v1: annualReconciliation?.additionalToPay, l2: '12. Kwota do zwrotu (p.10 - p.09) 17)', v2: annualReconciliation?.refundDue, pair: true }
  ]);
  ay = drawAnnualBlock(ay + 3, '13', 'zasady ogólne - podatek liniowy', annualIsFlat, [
    { l1: '14. Kwota dochodu osiągniętego z działalności gospodarczej', v1: annualReconciliation?.annualIncome },
    { l1: '16. Roczna podstawa wymiaru składki', v1: annualReconciliation?.annualBase, l2: '17. Roczna składka', v2: annualReconciliation?.annualHealthDue, pair: true },
    { l1: '18. Suma miesięcznych należnych składek', v1: annualReconciliation?.monthlyPaidSum },
    { l1: '19. Kwota do dopłaty (p.17 - p.18) 16)', v1: annualReconciliation?.additionalToPay, l2: '20. Kwota do zwrotu (p.18 - p.17) 17)', v2: annualReconciliation?.refundDue, pair: true }
  ]);
  drawAnnualBlock(ay + 3, '21', 'ryczałt od przychodów ewidencjonowanych', annualIsRyczalt, [
    { l1: '22. Kwota przychodów osiągniętych z działalności gospodarczej', v1: annualReconciliation?.annualRevenue },
    { l1: '23. Roczna podstawa wymiaru składki', v1: annualReconciliation?.annualBase, l2: '24. Roczna składka', v2: annualReconciliation?.annualHealthDue, pair: true }
  ]);

  drawZusFooter();

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 4: Block XII (25-29), Block XIII (Declaration), Block XIV (Notes)
  // ═══════════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawZusHeader(4);
  y = 20;

  drawBox(M, y, W, 39, 0.35);
  setF(6.2, false);
  doc.text('25. Suma miesięcznych należnych składek wynikająca ze złożonych dokumentów za rok (ryczałt)', M + 2, y + 4.5);
  drawAmountGrid(M + 2, y + 6.0, annualIsRyczalt ? annualReconciliation?.monthlyPaidSum : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('26. Kwota do dopłaty (p.24 - p.25) 16)', M + 2, y + 14.5);
  drawAmountGrid(M + 2, y + 16.0, annualIsRyczalt ? annualReconciliation?.additionalToPay : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });
  doc.text('27. Kwota do zwrotu (p.25 - p.24) 17)', M + 74, y + 14.5);
  drawAmountGrid(M + 74, y + 16.0, annualIsRyczalt ? annualReconciliation?.refundDue : null, { intBoxes: 7, cellW: 3.5, cellH: 4.5, blankIfNull: true });

  setF(6.8, true);
  doc.text('ŁĄCZNA KWOTA DO DOPŁATY ALBO DO ZWROTU Z ROZLICZENIA ROCZNEGO 18)', M + 2, y + 25.5);
  setF(6.2, false);
  doc.text('28. Łączna kwota do dopłaty', M + 2, y + 29.8);
  drawAmountGrid(M + 2, y + 31.2, hasAnnual ? (annualReconciliation?.additionalToPay || 0) : null, { intBoxes: 7, cellW: 3.5, cellH: 4.6, blankIfNull: true });
  doc.text('29. Łączna kwota do zwrotu', M + 74, y + 29.8);
  drawAmountGrid(M + 74, y + 31.2, hasAnnual ? (annualReconciliation?.refundDue || 0) : null, { intBoxes: 7, cellW: 3.5, cellH: 4.6, blankIfNull: true });
  y += 42;

  // BLOCK XIII
  drawBox(M, y, W, 56, 0.35);
  setF(7.5, true);
  doc.text('XIII. OŚWIADCZENIE PŁATNIKA SKŁADEK', M + 1.5, y + 4.0);
  setF(6.4, false);
  doc.text('01. Data wypełnienia (dd/mm/rrrr)', M + 1.5, y + 8.5);
  drawDateBoxes(M + 1.5, y + 9.8, todayYmd, { cellW: 3.8, cellH: 4.6 });

  setF(7.2, true);
  doc.text('Oświadczam, że dane zawarte w formularzu są zgodne ze stanem prawnym i faktycznym.\nJestem świadomy(-ma) odpowiedzialności karnej za zeznanie nieprawdy lub zatajenie prawdy.', M + 1.5, y + 19.5);

  drawBox(M + 2, y + 25.5, 92, 16, 0.25);
  setF(6.2, false);
  doc.text('02. Podpis płatnika składek lub osoby upoważnionej', M + 3.5, y + 28.8);
  drawBox(M + 98, y + 25.5, 92, 16, 0.25);
  doc.text('03. Pieczątka płatnika składek', M + 99.5, y + 28.8);

  setF(6.3, true);
  const pouczenie = 'Pouczenie: W przypadku niewpłacenia w obowiązującym terminie kwoty z poz. IX.02 lub wpłacania jej w niepełnej wysokości, niniejsza deklaracja stanowi podstawę do wystawienia tytułu wykonawczego, zgodnie z przepisami ustawy z dnia 17 czerwca 1966 r. o postępowaniu egzekucyjnym w administracji (Dz. U. z 2022 r. poz. 479, z późn. zm.).';
  doc.text(doc.splitTextToSize(pouczenie, W - 4), M + 2, y + 45.5);
  y += 59;

  // BLOCK XIV
  drawBox(M, y, W, 42, 0.35);
  setF(7.5, true);
  doc.text('XIV. ADNOTACJE ZUS', M + 1.5, y + 4.2);
  y += 46;

  // Footnotes
  setF(5.7, false);
  const notes = [
    '1) Numer PESEL podaje się, o ile został nadany.',
    '2) Pól nie wypełnia się w dokumentach za okres od stycznia 2008 r.',
    '3) Pole wypełniasz wyłącznie przy zwolnieniu ze składek chorobowych (wakacje składkowe — ustawa z 9 maja 2024 r.).',
    '4) Podwyższenie zasiłku macierzyńskiego finansowanego z funduszu chorobowego.',
    '5) W polu tym należy wykazać także składki finansowane z budżetu państwa przy dotacji płatnika.',
    '6) Od 1 kwietnia 2003 r. płatnik nie ma prawa do wynagrodzenia za rozliczenie składki zdrowotnej.',
    '7) Od stycznia 2020 r. łączna kwota na Fundusz Pracy i Fundusz Solidarnościowy.',
    '8) Nadpłata podlega zaliczeniu z urzędu na poczet zaległych/bieżących/przyszłych składek (art. 24 ust. 6a ustawy o SUS).',
    '9)–10) Przychody z działalności gospodarczej zgodnie z art. 81 ust. 2e–2h ustawy o świadczeniach opieki zdrowotnej.',
    '11)–18) Roczne rozliczenie składki zdrowotnej składane w deklaracji za kwiecień kolejnego roku (do 20 maja).'
  ];
  doc.text(notes, M, y);

  drawZusFooter();

  const filename = `ZUS_DRA_${String(mNum).padStart(2, '0')}_${yNum}_${nip || 'JDG'}.pdf`;
  return {
    doc,
    filename,
    blob: () => doc.output('blob'),
    arrayBuffer: () => doc.output('arraybuffer'),
    base64: () => (doc.output('datauristring').split(',')[1] || '')
  };
}
