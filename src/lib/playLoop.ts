/**
 * First real loop helpers — daily Snatch habit, play-earned flex, newcomer cues.
 * No new game rules; wraps existing Snatch / Territory stats.
 */

import type { MessageKey } from "@/lib/i18n/messages";
import {
  hexActionHint,
  type TerritoryState,
} from "@/lib/territory";
import { readStartedAt, type SnatchStats } from "@/lib/playerStats";

export const FIRST_SESSION_MS = 30 * 60 * 1000;

export function isFirstSession(nowMs: number = Date.now()): boolean {
  const start = readStartedAt();
  if (start == null) return true;
  return nowMs - start < FIRST_SESSION_MS;
}

export const PLAY_FLEX_KEY = "time-leak.playFlex.v1";
const FOOTHOLD_PROMPT_KEY = "time-leak.footholdPrompted.session";
const JOIN_PROMPT_KEY = "time-leak.joinPrompted.session";

export type PlayFlexId = "foothold" | "first_win" | "challenger";

export type PlayFlexState = {
  challenger: boolean;
  firstWin: boolean;
  foothold: boolean;
};

const EMPTY_FLEX: PlayFlexState = {
  challenger: false,
  firstWin: false,
  foothold: false,
};

export function localDayKey(ms: number = Date.now()): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function snatchPlayedToday(
  stats: SnatchStats,
  nowMs: number = Date.now()
): boolean {
  if (stats.lastPlayedAtMs == null) return false;
  return localDayKey(stats.lastPlayedAtMs) === localDayKey(nowMs);
}

export function snatchMatchesPlayed(stats: SnatchStats): number {
  return stats.wins + stats.losses + stats.draws;
}

/** One CTA label for Home + Snatch lobby. */
export function snatchHabitCtaKey(stats: SnatchStats): MessageKey {
  const played = snatchMatchesPlayed(stats);
  if (played === 0) return "loopDailyFirst";
  if (!snatchPlayedToday(stats)) return "loopDailyCta";
  if (stats.lastOutcome === "lose") return "loopDailyRevenge";
  if (stats.winStreak >= 2) return "loopDailyStreak";
  return "loopDailyAgain";
}

export function snatchHabitHintKey(stats: SnatchStats): MessageKey {
  const played = snatchMatchesPlayed(stats);
  if (played === 0) return "loopDailyHint";
  if (stats.lastOutcome === "lose") return "loopDailyRevengeHint";
  if (stats.winStreak >= 1) return "loopDailyStreakHint";
  return "loopDailyHint";
}

export function snatchRematchCtaKey(stats: SnatchStats): MessageKey {
  if (stats.lastOutcome === "lose") return "loopDailyRevenge";
  if (stats.winStreak >= 2) return "loopDailyStreak";
  return "snatchAfterglowContinue";
}

function readFlexRaw(): PlayFlexState {
  if (typeof window === "undefined") return { ...EMPTY_FLEX };
  try {
    const raw = window.localStorage.getItem(PLAY_FLEX_KEY);
    if (!raw) return { ...EMPTY_FLEX };
    const o = JSON.parse(raw) as Partial<PlayFlexState>;
    return {
      challenger: o.challenger === true,
      firstWin: o.firstWin === true,
      foothold: o.foothold === true,
    };
  } catch {
    return { ...EMPTY_FLEX };
  }
}

function writeFlex(state: PlayFlexState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLAY_FLEX_KEY, JSON.stringify(state));
  } catch {
    /* */
  }
}

export function readPlayFlex(): PlayFlexState {
  return readFlexRaw();
}

/** Highest earned flex — one chip, play not shop. */
export function visiblePlayFlex(
  state: PlayFlexState = readFlexRaw()
): { id: PlayFlexId; nameKey: MessageKey } | null {
  if (state.foothold) return { id: "foothold", nameKey: "loopFlexFoothold" };
  if (state.firstWin) return { id: "first_win", nameKey: "loopFlexFirstWin" };
  if (state.challenger)
    return { id: "challenger", nameKey: "loopFlexChallenger" };
  return null;
}

export function grantPlayFlex(
  flag: keyof PlayFlexState
): { granted: boolean; state: PlayFlexState } {
  const prev = readFlexRaw();
  if (prev[flag]) return { granted: false, state: prev };
  const next = { ...prev, [flag]: true };
  writeFlex(next);
  return { granted: true, state: next };
}

export function firstFootholdHexId(s: TerritoryState): string | null {
  for (const h of Object.values(s.hexes)) {
    if (h.footholdReserved && !h.ownerFactionId) return h.id;
  }
  return null;
}

export function firstActionHexId(
  s: TerritoryState,
  playerId: string,
  action: "buy" | "raid"
): string | null {
  for (const h of Object.values(s.hexes)) {
    if (hexActionHint(s, h, playerId) === action) return h.id;
  }
  return null;
}

function takeSessionFlag(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.sessionStorage.getItem(key) === "1") return false;
    window.sessionStorage.setItem(key, "1");
    return true;
  } catch {
    return false;
  }
}

export function takeFootholdPrompt(): boolean {
  return takeSessionFlag(FOOTHOLD_PROMPT_KEY);
}

export function takeJoinPrompt(): boolean {
  return takeSessionFlag(JOIN_PROMPT_KEY);
}
