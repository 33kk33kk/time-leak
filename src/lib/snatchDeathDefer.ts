/**
 * Suppress global DeathOverlay while Snatch finishes a mid-match
 * life-death forfeit (arena → result). Module flag + subscribers so
 * DeathOverlay re-renders when defer toggles without a life change.
 */

type Listener = () => void;

let deferred = false;
const listeners = new Set<Listener>();

export function setSnatchDeathDefer(next: boolean): void {
  const v = Boolean(next);
  if (deferred === v) return;
  deferred = v;
  for (const l of listeners) l();
}

export function isSnatchDeathDeferred(): boolean {
  return deferred;
}

export function subscribeSnatchDeathDefer(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
