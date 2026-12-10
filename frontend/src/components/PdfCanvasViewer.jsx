import { useEffect, useRef, useState } from 'react';
// Legacy build: includes polyfills so older Safari/iOS versions render too
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

// Worker is a same-origin bundled asset → allowed by CSP script-src 'self'.
GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * Renders a PDF Blob onto <canvas> pages with PDF.js (bytes are read directly — no blob: URL, no fetch).
 * Does not depend on the browser's built-in PDF plugin, which CSP/Safari can block inside iframes.
 * zoom = 1 → page fits the container width; re-renders when the container is resized.
 */
export default function PdfCanvasViewer({ blob, lang = 'pl', zoom = 1 }) {
  const scrollRef = useRef(null);
  const pagesRef = useRef(null);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [pdf, setPdf] = useState(null);
  const [width, setWidth] = useState(0);

  // Load the document once per blob
  useEffect(() => {
    if (!blob) return undefined;
    let cancelled = false;
    let task = null;
    setStatus('loading');
    setPdf(null);
    (async () => {
      try {
        const data = new Uint8Array(await blob.arrayBuffer());
        task = getDocument({ data, isEvalSupported: false });
        const doc = await task.promise;
        if (!cancelled) setPdf(doc);
      } catch (err) {
        if (!cancelled) { console.error('PdfCanvasViewer error:', err); setStatus('error'); }
      }
    })();
    return () => { cancelled = true; task?.destroy(); };
  }, [blob]);

  // Track available width (rounded to avoid re-rendering on every pixel)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const measure = () => setWidth(Math.max(280, Math.round((el.clientWidth - 16) / 20) * 20));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Render pages for the current width/zoom
  useEffect(() => {
    const host = pagesRef.current;
    if (!pdf || !host || !width) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const canvases = [];
        for (let n = 1; n <= pdf.numPages && !cancelled; n++) {
          const page = await pdf.getPage(n);
          // Fit width, capped so a page on a wide monitor stays at a readable A4-like size
          const cssWidth = Math.min(width, 980) * zoom;
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.className = 'pdf-page';
          canvas.style.width = `${cssWidth}px`;
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          canvases.push(canvas);
        }
        if (!cancelled) { host.replaceChildren(...canvases); setStatus('ready'); }
      } catch (err) {
        if (!cancelled) { console.error('PdfCanvasViewer render error:', err); setStatus('error'); }
      }
    })();
    return () => { cancelled = true; };
  }, [pdf, width, zoom]);

  return (
    <div ref={scrollRef} className="pdf-canvas-scroll">
      {status !== 'ready' && (
        <div className="pdf-canvas-status">
          {status === 'loading'
            ? (lang === 'pl' ? 'Generowanie podglądu…' : 'Rendering preview…')
            : (lang === 'pl' ? 'Nie udało się wyświetlić PDF — użyj „Pobierz PDF”.' : 'Could not display the PDF — use "Download PDF".')}
        </div>
      )}
      <div ref={pagesRef} className="pdf-canvas-pages" />
    </div>
  );
}
