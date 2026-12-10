// Inactivity session rules: the visible countdown starts only after IDLE_GRACE_MS without activity,
// then runs for IDLE_LIMIT_MS; activity in a visible, focused app tab resets it to the full limit.
export const IDLE_GRACE_MS = 60 * 1000;
export const IDLE_LIMIT_MS = 5 * 60 * 1000;
export const ACTIVITY_WRITE_THROTTLE_MS = 5 * 1000;

export function getIdleCountdown(idleMs) {
  const counted = Math.max(0, (Number(idleMs) || 0) - IDLE_GRACE_MS);
  return {
    remainingSec: Math.max(0, Math.ceil((IDLE_LIMIT_MS - counted) / 1000)),
    expired: counted >= IDLE_LIMIT_MS
  };
}

// Only interaction with the app tab itself counts; mouse movement over a background/unfocused window does not.
export function isAppTabActive(doc = globalThis.document) {
  return Boolean(doc) && doc.visibilityState === 'visible' && doc.hasFocus();
}
