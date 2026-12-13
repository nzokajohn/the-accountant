import { flushSync } from 'react-dom';

// Runs a React state update inside the View Transitions API so the old screen fades out over the new one
// (styles: ::view-transition-* in index.css). Browsers without it, or with reduced motion, just run the update.
export const withViewTransition = (update) => {
  if (typeof document === 'undefined' || !document.startViewTransition
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    update();
    return;
  }
  // A quick second switch skips the running transition; its `ready` then rejects with AbortError (harmless).
  document.startViewTransition(() => flushSync(update)).ready.catch(() => {});
};
