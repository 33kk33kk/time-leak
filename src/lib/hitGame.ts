/**
 * Hit-game retention helpers — first 30min, daily stamps, in-app remind.
 * Local-only; no OS push, no 5th tab.
 */

import { localDayKey, snatchPlayedToday } from "@/lib/playLoop";
import type { SnatchStats } from "@/lib/playerStats";

const ONBOARD_KEY = "time-leak.onboard30.v1";
const STAMP_KEY = "time-leak.dailyStamp.v1";
const REMIND_KEY = "time-leak.dailyRemind.v1";

export type OnboardStepId = "snatch" | "life" | "territory";

export type OnboardState = {
  dismissed: boolean;
  life: boolean;
  territory: boolean;
};

const EMPTY_ONBOARD: OnboardState = {
  dismissed: false,
  life: false,
  territory: false,
};

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* */
  }
}

export function readOnboard(): OnboardState {
  const o = readJson<Partial<OnboardState>>(ONBOARD_KEY, {});
  return {
    dismissed: o.dismissed === true,
    life: o.life === true,
    territory: o.territory === true,
  };
}

function writeOnboard(next: OnboardState): void {
  writeJson(ONBOARD_KEY, next);
}

export function dismissOnboard(): OnboardState {
  const next = { ...readOnboard(), dismissed: true };
  writeOnboard(next);
  return next;
}

export function markOnboardStep(id: "life" | "territory"): OnboardState {
  const prev = readOnboard();
  const next = { ...prev, [id]: true };
  writeOnboard(next);
  return next;
}

export function onboardComplete(
  state: OnboardState,
  stats: SnatchStats
): boolean {
  const snatchDone = stats.wins + stats.losses + stats.draws > 0;
  return snatchDone && state.life && state.territory;
}

export function readDailyStamps(): string[] {
  const o = readJson<{ days?: unknown }>(STAMP_KEY, {});
  if (!Array.isArray(o.days)) return [];
  return o.days.filter((d): d is string => typeof d === "string").slice(-14);
}

export function recordDailyStamp(nowMs: number = Date.now()): string[] {
  const key = localDayKey(nowMs);
  const days = readDailyStamps();
  if (days.includes(key)) return days;
  const next = [...days, key].slice(-14);
  writeJson(STAMP_KEY, { days: next });
  return next;
}

/** Last 7 local calendar days, oldest first. */
export function lastSevenDayKeys(nowMs: number = Date.now()): string[] {
  const out: string[] = [];
  for (let i = 6; i >= 0; i--) {
    out.push(localDayKey(nowMs - i * 86400000));
  }
  return out;
}

export function readRemindEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(REMIND_KEY);
    if (raw === null) return true;
    return raw === "1";
  } catch {
    return true;
  }
}

export function writeRemindEnabled(on: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(REMIND_KEY, on ? "1" : "0");
  } catch {
    /* */
  }
}

export function shouldShowDailyNudge(
  stats: SnatchStats,
  nowMs: number = Date.now()
): boolean {
  return readRemindEnabled() && !snatchPlayedToday(stats, nowMs);
}
