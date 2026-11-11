/**
 * Idle / offline dividend accumulation (claim on Home).
 *
 * Cap = onlineHourlyRate × (6h + buff extra hours), floor 30 min life.
 * Offline segments earn at 60% of (boosted) online rate.
 * At cap: stop accruing (opportunity loss only) — never confiscate held life.
 */

import { readActiveBuffs } from "@/lib/inventory";

export const IDLE_DIV_KEY = "time-leak.idleDividends.v1";

export const IDLE_CAP_HOURS = 6 as const;
export const IDLE_OFFLINE_RATE = 0.6 as const;
/** Minimum cap floor in life-seconds (30 minutes). */
export const IDLE_CAP_FLOOR_T = 30 * 60;

export type IdleDividendState = {
  /** Unclaimed accrued life-seconds. */
  accruedT: number;
  /** Last accrual checkpoint (epoch ms). */
  lastAccrueAtMs: number;
  /** Last time the app was known online (for offline segment calc). */
  lastOnlineAtMs: number;
  /** Pending Home toast after claim. */
  pendingClaimToastT: number | null;
};

function defaultState(nowMs: number): IdleDividendState {
  return {
    accruedT: 0,
    lastAccrueAtMs: nowMs,
    lastOnlineAtMs: nowMs,
    pendingClaimToastT: null,
  };
}

function readRaw(): IdleDividendState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(IDLE_DIV_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<IdleDividendState>;
    return {
      accruedT: Math.max(0, Math.floor(Number(o.accruedT)) || 0),
      lastAccrueAtMs:
        typeof o.lastAccrueAtMs === "number" ? o.lastAccrueAtMs : Date.now(),
      lastOnlineAtMs:
        typeof o.lastOnlineAtMs === "number" ? o.lastOnlineAtMs : Date.now(),
      pendingClaimToastT:
        typeof o.pendingClaimToastT === "number"
          ? o.pendingClaimToastT
          : null,
    };
  } catch {
    return null;
  }
}

function writeState(state: IdleDividendState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(IDLE_DIV_KEY, JSON.stringify(state));
  } catch {
    /* */
  }
}

export function readIdleDividendState(
  nowMs: number = Date.now()
): IdleDividendState {
  return readRaw() ?? defaultState(nowMs);
}

/** Cap in life-seconds given online hourly rate (life-seconds per hour). */
export function idleCapT(
  onlineHourlyRateT: number,
  nowMs: number = Date.now()
): number {
  const buffs = readActiveBuffs(nowMs);
  const hours =
    IDLE_CAP_HOURS +
    (buffs.capExtendUntilMs != null ? buffs.capExtendExtraHours : 0);
  const fromRate = Math.floor(Math.max(0, onlineHourlyRateT) * hours);
  return Math.max(IDLE_CAP_FLOOR_T, fromRate);
}

function boostedOnlineHourly(
  onlineHourlyRateT: number,
  nowMs: number
): number {
  const buffs = readActiveBuffs(nowMs);
  const mult =
    buffs.boostUntilMs != null && buffs.boostUntilMs > nowMs
      ? buffs.boostMult
      : 1;
  return Math.max(0, onlineHourlyRateT) * mult;
}

/**
 * Accrue from last checkpoint to now.
 * Treats the whole gap as offline (60%) when returning after absence;
 * while the app is open, call with isOnline=true for full rate ticks.
 */
export function accrueIdleDividends(opts: {
  onlineHourlyRateT: number;
  nowMs?: number;
  /** When true, accrue at full boosted online rate for the interval. */
  isOnline?: boolean;
}): IdleDividendState {
  const nowMs = opts.nowMs ?? Date.now();
  const prev = readRaw() ?? defaultState(nowMs);
  const cap = idleCapT(opts.onlineHourlyRateT, nowMs);
  if (prev.accruedT >= cap) {
    const frozen = {
      ...prev,
      accruedT: cap,
      lastAccrueAtMs: nowMs,
      lastOnlineAtMs: opts.isOnline ? nowMs : prev.lastOnlineAtMs,
    };
    writeState(frozen);
    return frozen;
  }

  const elapsedMs = Math.max(0, nowMs - prev.lastAccrueAtMs);
  const hours = elapsedMs / 3_600_000;
  const onlineH = boostedOnlineHourly(opts.onlineHourlyRateT, nowMs);
  const rate = opts.isOnline ? onlineH : onlineH * IDLE_OFFLINE_RATE;
  const gained = Math.floor(rate * hours);
  const accruedT = Math.min(cap, prev.accruedT + Math.max(0, gained));

  const next: IdleDividendState = {
    ...prev,
    accruedT,
    lastAccrueAtMs: nowMs,
    lastOnlineAtMs: opts.isOnline ? nowMs : prev.lastOnlineAtMs,
  };
  writeState(next);
  return next;
}

/** Mark presence while app is open (shield + online accrual ticks). */
export function touchOnlinePresence(
  onlineHourlyRateT: number,
  nowMs: number = Date.now()
): IdleDividendState {
  // First accrue any offline gap since last checkpoint as offline.
  const raw = readRaw();
  if (raw && nowMs - raw.lastAccrueAtMs > 5_000) {
    accrueIdleDividends({
      onlineHourlyRateT,
      nowMs,
      isOnline: false,
    });
  }
  return accrueIdleDividends({
    onlineHourlyRateT,
    nowMs,
    isOnline: true,
  });
}

export function claimIdleDividends(
  onlineHourlyRateT: number,
  nowMs: number = Date.now()
): { claimedT: number; state: IdleDividendState } {
  const state = accrueIdleDividends({
    onlineHourlyRateT,
    nowMs,
    isOnline: true,
  });
  const claimedT = state.accruedT;
  const next: IdleDividendState = {
    ...state,
    accruedT: 0,
    lastAccrueAtMs: nowMs,
    lastOnlineAtMs: nowMs,
    pendingClaimToastT: claimedT > 0 ? claimedT : null,
  };
  writeState(next);
  return { claimedT, state: next };
}

export function clearClaimToast(): void {
  const s = readIdleDividendState();
  if (s.pendingClaimToastT == null) return;
  writeState({ ...s, pendingClaimToastT: null });
}

export function isIdleCapFull(
  onlineHourlyRateT: number,
  nowMs: number = Date.now()
): boolean {
  const s = readIdleDividendState(nowMs);
  return s.accruedT >= idleCapT(onlineHourlyRateT, nowMs);
}
