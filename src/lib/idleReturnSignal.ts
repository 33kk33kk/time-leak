/**
 * App-wide "returned from away" signal for idle dividend claim UI.
 * Listeners live in chrome (always mounted); Home consumes the latch.
 */

const AWAY_GAP_MS = 2_500;

type Listener = () => void;

let away = false;
let hiddenAtMs: number | null = null;
/** Set when user resumes after a real away gap; cleared when Home consumes it. */
let pendingReturn = false;
/** After claim/dismiss until the next real away. */
let suppressed = false;
const listeners = new Set<Listener>();

function emit(): void {
  listeners.forEach((l) => l());
}

export function subscribeIdleReturn(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function markAppAway(): void {
  away = true;
  hiddenAtMs = Date.now();
  suppressed = false;
}

export function markAppReturn(): boolean {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    return false;
  }
  const longEnough =
    away && (hiddenAtMs == null || Date.now() - hiddenAtMs >= AWAY_GAP_MS);
  away = false;
  hiddenAtMs = null;
  if (!longEnough) return false;
  if (suppressed) return false;
  pendingReturn = true;
  emit();
  return true;
}

export function consumeIdleReturnPending(): boolean {
  if (!pendingReturn || suppressed) return false;
  pendingReturn = false;
  return true;
}

export function peekIdleReturnPending(): boolean {
  return pendingReturn && !suppressed;
}

export function suppressIdleClaimPrompt(): void {
  suppressed = true;
  pendingReturn = false;
  emit();
}

export function isIdleClaimSuppressed(): boolean {
  return suppressed;
}
