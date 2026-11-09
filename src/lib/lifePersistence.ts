/**
 * Durable life clock for mock (and client display) mode.
 * Remaining life is anchored to deadlineEpochMs — never a fresh 24h on remount.
 */

import type { AssetId } from "@/lib/tradeAssets";
import { ASSET_IDS } from "@/lib/tradeAssets";

export const LIFE_DEADLINE_KEY = "time-leak.deadlineEpochMs";
export const LIFE_HOLDINGS_KEY = "time-leak.holdings";
export const LIFE_BOOTSTRAPPED_KEY = "time-leak.bootstrapped";
export const INITIAL_LIFE_SECONDS = 86_400;

export type PersistedHoldings = Record<AssetId, number>;

export type LifeSnapshot = {
  deadlineEpochMs: number;
  remainingMs: number;
  remainingTimeT: number;
  isDead: boolean;
  holdings: PersistedHoldings;
};

export function defaultHoldings(): PersistedHoldings {
  return { STOCKS: 10, CRYPTO: 2, REAL_ESTATE: 0 };
}

export function remainingFromDeadline(
  deadlineEpochMs: number,
  nowMs: number = Date.now()
): { remainingMs: number; remainingTimeT: number; isDead: boolean } {
  const remainingMs = Math.max(0, deadlineEpochMs - nowMs);
  const remainingTimeT = remainingMs / 1_000;
  return {
    remainingMs,
    remainingTimeT,
    isDead: remainingMs <= 0,
  };
}

export function deadlineFromRemaining(
  remainingTimeT: number,
  nowMs: number = Date.now(),
  lastCalculatedAt?: string
): number {
  const baseMs = Math.max(0, remainingTimeT) * 1_000;
  if (!lastCalculatedAt) return nowMs + baseMs;
  const calculatedAt = Date.parse(lastCalculatedAt);
  if (Number.isNaN(calculatedAt)) return nowMs + baseMs;
  const elapsed = Math.max(0, nowMs - calculatedAt);
  return nowMs + Math.max(0, baseMs - elapsed);
}

export function readDeadline(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LIFE_DEADLINE_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function writeDeadline(deadlineEpochMs: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LIFE_DEADLINE_KEY, String(deadlineEpochMs));
    window.localStorage.setItem(LIFE_BOOTSTRAPPED_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function clearDeadline(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LIFE_DEADLINE_KEY);
    window.localStorage.removeItem(LIFE_BOOTSTRAPPED_KEY);
  } catch {
    /* ignore */
  }
}

export function wasBootstrapped(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(LIFE_BOOTSTRAPPED_KEY) === "1";
  } catch {
    return false;
  }
}

export function readHoldings(): PersistedHoldings {
  if (typeof window === "undefined") return defaultHoldings();
  try {
    const raw = window.localStorage.getItem(LIFE_HOLDINGS_KEY);
    if (!raw) return defaultHoldings();
    const parsed = JSON.parse(raw) as Partial<PersistedHoldings>;
    const out = defaultHoldings();
    for (const id of ASSET_IDS) {
      const n = Number(parsed[id]);
      if (Number.isFinite(n) && n >= 0) out[id] = n;
    }
    return out;
  } catch {
    return defaultHoldings();
  }
}

export function writeHoldings(holdings: PersistedHoldings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LIFE_HOLDINGS_KEY, JSON.stringify(holdings));
  } catch {
    /* ignore */
  }
}

export function clearHoldings(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LIFE_HOLDINGS_KEY);
  } catch {
    /* ignore */
  }
}

export function formatLifeMs(ms: number, withMillis = true): string {
  const clamped = Math.max(0, Math.floor(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1_000);
  const millis = clamped % 1_000;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (!withMillis) return `${hh}:${mm}:${ss}`;
  const mmm = String(millis).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${mmm}`;
}

export function formatLifeSeconds(seconds: number): string {
  return formatLifeMs(Math.max(0, seconds) * 1_000, false);
}
