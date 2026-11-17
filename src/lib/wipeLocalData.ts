/**
 * DEV / death-reset helper: drop this browser profile's TIME LEAK keys.
 * Matches `time-leak*` in localStorage and sessionStorage.
 */

export function wipeLocalTimeLeakData(): { local: number; session: number } {
  if (typeof window === "undefined") return { local: 0, session: 0 };
  const local = wipeStore(window.localStorage);
  const session = wipeStore(window.sessionStorage);
  return { local, session };
}

function wipeStore(store: Storage): number {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && k.startsWith("time-leak")) keys.push(k);
  }
  for (const k of keys) store.removeItem(k);
  return keys.length;
}
