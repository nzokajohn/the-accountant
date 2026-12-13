// Exit animation for every `.modal-overlay` (and full-screen document viewer) without touching each modal: when React removes an overlay,
// an inert copy is put back for the length of the `.is-leaving` animation (index.css), then removed.
// ponytail: the copy is a static snapshot (canvas pixels copied, live input values not) — fine for a 160 ms fade.
const LEAVE_MS = 180;
const OVERLAYS = '.modal-overlay, .dv-overlay:not(.dv-embedded)';

export function installModalExitAnimation() {
  if (typeof window === 'undefined' || typeof MutationObserver === 'undefined') return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  const observer = new MutationObserver((records) => {
    if (reduced?.matches) return;
    for (const { removedNodes } of records) {
      for (const node of removedNodes) {
        if (node.nodeType !== 1) continue;
        const overlay = node.matches(OVERLAYS) ? node : node.querySelector(OVERLAYS);
        if (!overlay || overlay.classList.contains('is-leaving')) continue;
        const ghost = overlay.cloneNode(true);
        const canvases = overlay.querySelectorAll('canvas');
        ghost.querySelectorAll('canvas').forEach((c, i) => {
          if (canvases[i]?.width && canvases[i].height) c.getContext('2d')?.drawImage(canvases[i], 0, 0);
        });
        ghost.querySelectorAll('iframe, video, audio, object, embed').forEach((el) => el.remove()); // would reload
        ghost.classList.add('is-leaving');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.inert = true;
        document.body.appendChild(ghost);
        setTimeout(() => ghost.remove(), LEAVE_MS);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
