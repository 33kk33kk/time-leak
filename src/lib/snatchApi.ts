/**
 * Shared Time Snatch matchmaking API shapes.
 */

import type { ArenaSyncState, PlayerSeat } from "@/lib/timeSnatchChannel";
import type { MatchOutcome } from "@/lib/timeSnatchRules";

/** Demo human seat in mock mode (same id as market demo). */
export const SNATCH_DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
/** Simulated opponent for local 2nd-player mock. */
export const SNATCH_BOT_USER_ID = "00000000-0000-4000-8000-0000000000b2";

export type SnatchMatchRow = {
  id: string;
  roomCode: string;
  channelName: string;
  status: ArenaSyncState["status"];
  playerA: string;
  playerB: string | null;
  stakeT: number;
  stakeLockedA: boolean;
  stakeLockedB: boolean;
  matchLifeA: number;
  matchLifeB: number;
  damageDealtA: number;
  damageDealtB: number;
  roundNumber: number;
  startedAt: string | null;
  endsAt: string | null;
  winnerId: string | null;
};

export type SnatchSessionResponse = {
  mode: "mock" | "live";
  remainingTimeT: number;
  isDead: boolean;
  canAffordStake: boolean;
  stakeT: number;
  note: string;
};

export type SnatchMatchResponse = {
  mode: "mock" | "live";
  match: SnatchMatchRow;
  seat: PlayerSeat;
  userId: string;
  remainingTimeT: number;
  /** Present when stakes already locked and duel may start. */
  readyForArena: boolean;
  note?: string;
};

export type SnatchSettleResponse = {
  mode: "mock" | "live";
  match: SnatchMatchRow;
  outcome: MatchOutcome;
  deltaT: number;
  remainingTimeT: number;
};

export type SnatchCreateBody = {
  accessToken?: string;
  /** Mock-only: simulate a second player after create. Default true for queue-like create. */
  simulateOpponent?: boolean;
};

export type SnatchJoinBody = {
  accessToken?: string;
  roomCode?: string;
  matchId?: string;
};

export type SnatchQueueBody = {
  accessToken?: string;
};

export type SnatchLockBody = {
  accessToken?: string;
  matchId: string;
};
