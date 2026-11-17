/**
 * Post-tutorial first Snatch / trade / land. Persist until done (not daily).
 */

import {
  ensureTerritoryState,
  factionHasFoothold,
  getTerritoryPlayerId,
  playerFactionId,
} from "@/lib/territory";
import { snatchMatchesPlayed } from "@/lib/playLoop";
import { readSnatchStats } from "@/lib/playerStats";
import { readHoldings } from "@/lib/lifePersistence";
import { ASSET_IDS } from "@/lib/tradeAssets";

export const FIRST_QUESTS_KEY = "time-leak.firstQuests.v1";
export const FIRST_QUESTS_EVENT = "time-leak:first-quests";

export type FirstQuestId = "snatch" | "invest" | "territory";

export type FirstQuestState = {
  unlocked: boolean;
  done: Record<FirstQuestId, boolean>;
};

const EMPTY_DONE: Record<FirstQuestId, boolean> = {
  snatch: false,
  invest: false,
  territory: false,
};

function empty(): FirstQuestState {
  return { unlocked: false, done: { ...EMPTY_DONE } };
}

function readRaw(): FirstQuestState {
  if (typeof window === "undefined") return empty();
  try {
    const raw = window.localStorage.getItem(FIRST_QUESTS_KEY);
    if (!raw) return empty();
    const o = JSON.parse(raw) as Partial<FirstQuestState>;
    return {
      unlocked: o.unlocked === true,
      done: {
        snatch: o.done?.snatch === true,
        invest: o.done?.invest === true,
        territory: o.done?.territory === true,
      },
    };
  } catch {
    return empty();
  }
}

function writeState(state: FirstQuestState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FIRST_QUESTS_KEY, JSON.stringify(state));
  } catch {
    /* */
  }
  try {
    window.dispatchEvent(new Event(FIRST_QUESTS_EVENT));
  } catch {
    /* */
  }
}

export function readFirstQuests(): FirstQuestState {
  return readRaw();
}

export function firstQuestsPending(state: FirstQuestState = readRaw()): boolean {
  if (!state.unlocked) return false;
  return !(state.done.snatch && state.done.invest && state.done.territory);
}

function hasAnyHolding(): boolean {
  const h = readHoldings();
  return ASSET_IDS.some((id) => (h[id] ?? 0) > 0);
}

function hasLand(): boolean {
  try {
    const state = ensureTerritoryState();
    const pid = getTerritoryPlayerId();
    const fid = playerFactionId(state, pid);
    return fid ? factionHasFoothold(state, fid) : false;
  } catch {
    return false;
  }
}

/** Unlock after tutorial skip/complete. Already-done actions start checked. */
export function unlockFirstQuests(): FirstQuestState {
  const prev = readRaw();
  if (prev.unlocked) return prev;
  const next: FirstQuestState = {
    unlocked: true,
    done: {
      snatch: prev.done.snatch || snatchMatchesPlayed(readSnatchStats()) > 0,
      invest: prev.done.invest || hasAnyHolding(),
      territory: prev.done.territory || hasLand(),
    },
  };
  writeState(next);
  return next;
}

export function markFirstQuest(id: FirstQuestId): boolean {
  const state = readRaw();
  if (!state.unlocked) return false;
  if (state.done[id]) return false;
  state.done[id] = true;
  writeState(state);
  return true;
}
