/**
 * Daily quests — one list, local day reset.
 * Completing a row grants a mini life or item reward (once per day).
 */

import {
  grantInventoryItem,
  type InventoryItemId,
} from "@/lib/inventory";
import { localDayKey, snatchPlayedToday } from "@/lib/playLoop";
import type { SnatchStats } from "@/lib/playerStats";

export const DAILY_QUESTS_KEY = "time-leak.dailyQuests.v1";
export const DAILY_QUESTS_EVENT = "time-leak:quests";

export type DailyQuestId = "snatch" | "invest" | "territory";

export type DailyQuestReward =
  | { kind: "life"; seconds: number }
  | { kind: "item"; itemId: InventoryItemId; amount: number };

export type DailyQuestState = {
  day: string;
  done: Record<DailyQuestId, boolean>;
  claimed: Record<DailyQuestId, boolean>;
  bonusClaimed: boolean;
};

const QUEST_IDS: DailyQuestId[] = ["snatch", "invest", "territory"];

const EMPTY_FLAGS: Record<DailyQuestId, boolean> = {
  snatch: false,
  invest: false,
  territory: false,
};

export const DAILY_QUEST_REWARDS: Record<DailyQuestId, DailyQuestReward> = {
  snatch: { kind: "item", itemId: "loss_insurance_30", amount: 1 },
  invest: { kind: "life", seconds: 180 },
  territory: { kind: "life", seconds: 180 },
};

export const DAILY_QUEST_BONUS: DailyQuestReward = {
  kind: "item",
  itemId: "dividend_boost",
  amount: 1,
};

function emptyState(day: string): DailyQuestState {
  return {
    day,
    done: { ...EMPTY_FLAGS },
    claimed: { ...EMPTY_FLAGS },
    bonusClaimed: false,
  };
}

function readRaw(): DailyQuestState {
  const day = localDayKey();
  if (typeof window === "undefined") return emptyState(day);
  try {
    const raw = window.localStorage.getItem(DAILY_QUESTS_KEY);
    if (!raw) return emptyState(day);
    const o = JSON.parse(raw) as Partial<DailyQuestState>;
    if (typeof o.day !== "string" || o.day !== day) return emptyState(day);
    return {
      day,
      done: {
        snatch: o.done?.snatch === true,
        invest: o.done?.invest === true,
        territory: o.done?.territory === true,
      },
      claimed: {
        snatch: o.claimed?.snatch === true,
        invest: o.claimed?.invest === true,
        territory: o.claimed?.territory === true,
      },
      bonusClaimed: o.bonusClaimed === true,
    };
  } catch {
    return emptyState(day);
  }
}

function writeState(state: DailyQuestState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DAILY_QUESTS_KEY, JSON.stringify(state));
  } catch {
    /* */
  }
  try {
    window.dispatchEvent(new Event(DAILY_QUESTS_EVENT));
  } catch {
    /* */
  }
}

export function readDailyQuests(): DailyQuestState {
  return readRaw();
}

export function dailyQuestDoneCount(state: DailyQuestState = readRaw()): number {
  return QUEST_IDS.filter((id) => state.done[id]).length;
}

function grantReward(reward: DailyQuestReward): void {
  if (reward.kind === "item") {
    grantInventoryItem(reward.itemId, reward.amount);
  }
}

/** Mark a quest complete. Returns the reward if this was the first complete today. */
export function markDailyQuest(id: DailyQuestId): DailyQuestReward | null {
  const state = readRaw();
  if (state.done[id]) return null;
  state.done[id] = true;
  state.claimed[id] = true;
  const reward = DAILY_QUEST_REWARDS[id];
  grantReward(reward);
  if (QUEST_IDS.every((q) => state.done[q]) && !state.bonusClaimed) {
    state.bonusClaimed = true;
    grantReward(DAILY_QUEST_BONUS);
  }
  writeState(state);
  return reward;
}

/** If today's Snatch already happened, complete that quest (Home / lobby sync). */
export function syncSnatchDailyQuest(
  stats: SnatchStats
): DailyQuestReward | null {
  if (!snatchPlayedToday(stats)) return null;
  return markDailyQuest("snatch");
}

export function applyQuestLife(
  reward: DailyQuestReward | null,
  adjustLifeSeconds: (deltaT: number) => void
): void {
  if (reward?.kind === "life") adjustLifeSeconds(reward.seconds);
}
