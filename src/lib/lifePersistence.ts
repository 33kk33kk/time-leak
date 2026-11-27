/**
 * Durable life clock for mock (and client display) mode.
 * Remaining life is anchored to deadlineEpochMs — never a fresh 24h on remount.
 */

import {
  formatDurationMs,
  formatDurationSeconds,
} from "@/lib/formatDuration";
import type { AssetId } from "@/lib/tradeAssets";
import { ASSET_IDS } from "@/lib/tradeAssets";

export const LIFE_DEADLINE_KEY = "time-leak.deadlineEpochMs";
export const LIFE_HOLDINGS_KEY = "time-leak.holdings";
export const LIFE_BOOTSTRAPPED_KEY = "time-leak.bootstrapped";
export const INITIAL_LIFE_SECONDS = 86_400;
/** Death revive pack (keep progress). Server-capped; not client-chosen. */
export const REVIVE_PACK_SECONDS = 4 * 3600;
/** Rewarded-ad revive. Server-capped; not client-chosen. */
export const REVIVE_AD_SECONDS = 2 * 3600;
export type LifeReviveKind = "pack" | "ad";

export type PersistedHoldings = Record<AssetId, number>;

export type LifeSnapshot = {
  deadlineEpochMs: number;
  remainingMs: number;
  remainingTimeT: number;
  isDead: boolean;
  holdings: PersistedHoldings;
};

export function defaultHoldings(): PersistedHoldings {
  return Object.fromEntries(ASSET_IDS.map((id) => [id, 0])) as PersistedHoldings;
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

/**
 * Locale-agnostic fallback (EN). Prefer formatDuration* with locale in UI.
 */
export function formatLifeMs(ms: number, withMillis = true): string {
  return formatDurationMs(ms, "en", { withMillis });
}

export function formatLifeSeconds(seconds: number): string {
  return formatDurationSeconds(Math.max(0, seconds), "en");
}
