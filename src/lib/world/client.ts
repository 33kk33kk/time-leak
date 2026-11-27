/**
 * Browser helpers for the shared world APIs.
 */

import type { TerritoryState } from "@/lib/territory/types";
import type { TerritoryAction } from "@/lib/world/types";

export const WORLD_POLL_MS = 8_000;
export const SNATCH_POLL_MS = 800;
export const TERRITORY_POLL_MS = 5_000;

export type WorldSession = {
  mode: "mock" | "live";
  backend?: "shared" | "supabase";
  playerId: string;
  displayName: string;
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
};

export async function postWorldSession(body: {
  displayName?: string;
  snatchRating?: number;
  bestStreak?: number;
  seedRemainingTimeT?: number;
}): Promise<WorldSession | null> {
  try {
    const res = await fetch("/api/world/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as WorldSession;
  } catch {
    return null;
  }
}

export async function fetchTerritory(): Promise<{
  state: TerritoryState;
  incomePaid: number;
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
  playerId: string;
  displayName: string;
} | null> {
  try {
    const res = await fetch("/api/territory", { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as {
      state: TerritoryState;
      incomePaid: number;
      remainingTimeT: number;
      isDead: boolean;
      lastCalculatedAt: string;
      playerId: string;
      displayName: string;
    };
  } catch {
    return null;
  }
}

export async function postTerritoryAction(action: TerritoryAction): Promise<{
  result: unknown;
  state: TerritoryState;
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
  lifeDelta: number;
} | null> {
  try {
    const res = await fetch("/api/territory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as {
      result: unknown;
      state: TerritoryState;
      remainingTimeT: number;
      isDead: boolean;
      lastCalculatedAt: string;
      lifeDelta: number;
    };
  } catch {
    return null;
  }
}
