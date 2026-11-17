/**
 * Optional first-run haptics. No-op when off, denied, or unsupported.
 */

export const CONSENT_KEY = "time-leak.consent.v1";

export type ConsentState = {
  age13: boolean;
  audioAsked: boolean;
  /** Sound on at first-run choice. */
  audioOn: boolean;
  haptics: boolean;
};

const EMPTY: ConsentState = {
  age13: false,
  audioAsked: false,
  audioOn: true,
  haptics: false,
};

function readRaw(): ConsentState {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (!raw) return EMPTY;
    const o = JSON.parse(raw) as Partial<ConsentState>;
    return {
      age13: o.age13 === true,
      audioAsked: o.audioAsked === true,
      audioOn: o.audioOn !== false,
      haptics: o.haptics === true,
    };
  } catch {
    return EMPTY;
  }
}

function writeRaw(next: ConsentState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CONSENT_KEY, JSON.stringify(next));
  } catch {
    /* */
  }
}

export function readConsent(): ConsentState {
  return readRaw();
}

export function writeConsent(patch: Partial<ConsentState>): ConsentState {
  const next = { ...readRaw(), ...patch };
  writeRaw(next);
  return next;
}

export function haptic(ms: number = 12): void {
  if (typeof window === "undefined") return;
  if (!readRaw().haptics) return;
  try {
    window.navigator.vibrate?.(Math.max(1, Math.min(40, ms)));
  } catch {
    /* */
  }
}
