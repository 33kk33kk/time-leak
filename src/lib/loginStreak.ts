/**
 * Daily login streak — rewards are items only (never life).
 * Missed calendar day → streak resets; inventory is never confiscated.
 */

import {
  grantInventoryItem,
  type InventoryItemId,
} from "@/lib/inventory";
import {
  levelBand,
  readInternalLevel,
  type LevelBand,
} from "@/lib/playerProfile";

export const LOGIN_STREAK_KEY = "time-leak.loginStreak.v1";

export type LoginStreakState = {
  streak: number;
  /** YYYY-MM-DD in local time of last successful claim. */
  lastClaimDay: string | null;
  /** Pending reward from today's claim awaiting Home calendar dismissal. */
  pendingToast: {
    streak: number;
    itemId: InventoryItemId;
    amount: number;
  } | null;
};

function dayKey(ms: number = Date.now()): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function prevDayKey(ms: number = Date.now()): string {
  return dayKey(ms - 24 * 60 * 60 * 1000);
}

function readState(): LoginStreakState {
  if (typeof window === "undefined") {
    return { streak: 0, lastClaimDay: null, pendingToast: null };
  }
  try {
    const raw = window.localStorage.getItem(LOGIN_STREAK_KEY);
    if (!raw) return { streak: 0, lastClaimDay: null, pendingToast: null };
    const o = JSON.parse(raw) as Partial<LoginStreakState>;
    return {
      streak: Math.max(0, Math.floor(Number(o.streak)) || 0),
      lastClaimDay:
        typeof o.lastClaimDay === "string" ? o.lastClaimDay : null,
      pendingToast:
        o.pendingToast && typeof o.pendingToast === "object"
          ? (o.pendingToast as LoginStreakState["pendingToast"])
          : null,
    };
  } catch {
    return { streak: 0, lastClaimDay: null, pendingToast: null };
  }
}

function writeState(state: LoginStreakState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOGIN_STREAK_KEY, JSON.stringify(state));
  } catch {
    /* */
  }
}

export function readLoginStreak(): LoginStreakState {
  return readState();
}

export type LoginWeekDayIndex = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type LoginWeekDay = {
  day: LoginWeekDayIndex;
  itemId: InventoryItemId;
  amount: number;
  isToday: boolean;
  isTomorrow: boolean;
  claimed: boolean;
};

/** 1–7 slot inside the repeating week. */
export function weekDayFromStreak(streak: number): LoginWeekDayIndex {
  const n = Math.max(1, Math.floor(streak) || 1);
  return (((n - 1) % 7) + 1) as LoginWeekDayIndex;
}

/** Pick item grant from hidden level band + streak day. */
export function pickLoginReward(
  streak: number,
  band: LevelBand
): { itemId: InventoryItemId; amount: number } {
  const day = weekDayFromStreak(streak);
  if (band === "high") {
    if (day >= 6) return { itemId: "dividend_boost", amount: 2 };
    if (day >= 4) return { itemId: "dividend_cap_extend", amount: 1 };
    if (day === 3) return { itemId: "loss_insurance_30", amount: 2 };
    return { itemId: "loss_insurance_30", amount: 1 };
  }
  if (band === "mid") {
    if (day >= 6) return { itemId: "dividend_boost", amount: 1 };
    if (day >= 4) return { itemId: "dividend_cap_extend", amount: 1 };
    return { itemId: "loss_insurance_30", amount: 1 };
  }
  // low
  if (day >= 5) return { itemId: "dividend_cap_extend", amount: 1 };
  if (day === 3) return { itemId: "dividend_boost", amount: 1 };
  return { itemId: "loss_insurance_30", amount: 1 };
}

/** This week's 7 slots: claimed / today / tomorrow / upcoming. */
export function loginWeekTrack(
  streak: number,
  band: LevelBand
): LoginWeekDay[] {
  const today = weekDayFromStreak(streak);
  const days: LoginWeekDayIndex[] = [1, 2, 3, 4, 5, 6, 7];
  return days.map((day) => {
    const reward = pickLoginReward(day, band);
    return {
      day,
      itemId: reward.itemId,
      amount: reward.amount,
      isToday: day === today,
      isTomorrow: today < 7 && day === today + 1,
      claimed: day <= today,
    };
  });
}

export type ClaimLoginResult =
  | {
      claimed: true;
      streak: number;
      itemId: InventoryItemId;
      amount: number;
    }
  | { claimed: false; reason: "already" | "error"; streak: number };

/**
 * Claim today's login reward if not yet claimed.
 * Call on Home mount. Grants items only.
 */
export function claimDailyLogin(
  nowMs: number = Date.now()
): ClaimLoginResult {
  const state = readState();
  const today = dayKey(nowMs);
  if (state.lastClaimDay === today) {
    return { claimed: false, reason: "already", streak: state.streak };
  }

  const yesterday = prevDayKey(nowMs);
  const nextStreak =
    state.lastClaimDay === yesterday ? state.streak + 1 : 1;

  const band = levelBand(readInternalLevel());
  const reward = pickLoginReward(nextStreak, band);
  grantInventoryItem(reward.itemId, reward.amount);

  const next: LoginStreakState = {
    streak: nextStreak,
    lastClaimDay: today,
    pendingToast: {
      streak: nextStreak,
      itemId: reward.itemId,
      amount: reward.amount,
    },
  };
  writeState(next);
  return {
    claimed: true,
    streak: nextStreak,
    itemId: reward.itemId,
    amount: reward.amount,
  };
}

export function clearLoginToast(): void {
  const state = readState();
  if (!state.pendingToast) return;
  writeState({ ...state, pendingToast: null });
}

export function peekLoginToast(): LoginStreakState["pendingToast"] {
  return readState().pendingToast;
}

/** Ms until local midnight — next daily claim window. */
export function msUntilNextLogin(nowMs: number = Date.now()): number {
  const d = new Date(nowMs);
  const next = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(0, next.getTime() - nowMs);
}
