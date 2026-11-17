/**
 * Mid-Snatch disconnect / bad connection: forfeit as a loss when a match
 * had started, persist a next-launch toast with the rating change.
 */

import {
  applySnatchRatingResult,
  readSnatchRating,
} from "@/lib/snatchRating";

export const SNATCH_INFLIGHT_KEY = "time-leak.snatchInFlight.v1";
export const SNATCH_DISCONNECT_KEY = "time-leak.snatchDisconnect.v1";

export type SnatchInFlight = {
  oppRating: number;
  ratingBefore: number;
};

export type SnatchDisconnectToast = {
  ratingBefore: number;
  ratingAfter: number;
};

function ls(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function markSnatchInFlight(info: SnatchInFlight): void {
  const store = ls();
  if (!store) return;
  try {
    store.setItem(SNATCH_INFLIGHT_KEY, JSON.stringify(info));
  } catch {
    /* */
  }
}

export function clearSnatchInFlight(): void {
  ls()?.removeItem(SNATCH_INFLIGHT_KEY);
}

function readInFlight(): SnatchInFlight | null {
  const raw = ls()?.getItem(SNATCH_INFLIGHT_KEY);
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Partial<SnatchInFlight>;
    const oppRating = Number(o.oppRating);
    const ratingBefore = Number(o.ratingBefore);
    if (!Number.isFinite(oppRating) || !Number.isFinite(ratingBefore)) {
      return null;
    }
    return { oppRating, ratingBefore };
  } catch {
    return null;
  }
}

function writePending(toast: SnatchDisconnectToast): void {
  const store = ls();
  if (!store) return;
  try {
    store.setItem(SNATCH_DISCONNECT_KEY, JSON.stringify(toast));
  } catch {
    /* */
  }
}

/**
 * Forfeit an in-flight match as a loss. Safe to call twice (pagehide + offline).
 * persistToast: write next-launch notice (true on tab close; false if shown now).
 */
export function forfeitSnatchDisconnect(opts: {
  persistToast: boolean;
}): SnatchDisconnectToast | null {
  const flight = readInFlight();
  const cur = readSnatchRating().rating;
  if (!flight) {
    if (opts.persistToast) {
      const toast = { ratingBefore: cur, ratingAfter: cur };
      writePending(toast);
      return toast;
    }
    return null;
  }
  clearSnatchInFlight();
  const next = applySnatchRatingResult(flight.oppRating, "lose");
  const toast: SnatchDisconnectToast = {
    ratingBefore: flight.ratingBefore,
    ratingAfter: next.rating,
  };
  if (opts.persistToast) writePending(toast);
  return toast;
}

export function takeSnatchDisconnectToast(): SnatchDisconnectToast | null {
  const store = ls();
  if (!store) return null;
  const raw = store.getItem(SNATCH_DISCONNECT_KEY);
  if (!raw) return null;
  store.removeItem(SNATCH_DISCONNECT_KEY);
  try {
    const o = JSON.parse(raw) as Partial<SnatchDisconnectToast>;
    const ratingBefore = Number(o.ratingBefore);
    const ratingAfter = Number(o.ratingAfter);
    if (!Number.isFinite(ratingBefore) || !Number.isFinite(ratingAfter)) {
      return null;
    }
    return { ratingBefore, ratingAfter };
  } catch {
    return null;
  }
}
