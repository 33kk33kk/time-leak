/**
 * Shared Time Snatch matchmaking API shapes.
 */

import type { PlayerSeat } from "@/lib/timeSnatchChannel";
import type { MatchOutcome, RoundResult } from "@/lib/timeSnatchRules";

/** Demo human seat in mock mode (same id as market demo). */
export const SNATCH_DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
/** Simulated opponent for local 2nd-player mock. */
export const SNATCH_BOT_USER_ID = "00000000-0000-4000-8000-0000000000b2";

export type SnatchMatchStatus =
  | "waiting"
  | "staking"
  | "active"
  | "settled";

export type SnatchMatchRow = {
  id: string;
  roomCode: string;
  channelName: string;
  status: SnatchMatchStatus;
  playerA: string;
  playerB: string | null;
  /** Display / legacy — usually seat A's own stake. */
  stakeT: number;
  /** House-paid own stakes (optional; fall back to stakeT). */
  stakeAT?: number;
  stakeBT?: number;
  ratingA?: number;
  ratingB?: number;
  stakeLockedA: boolean;
  stakeLockedB: boolean;
  /** Round wins (first to 3). */
  winsA: number;
  winsB: number;
  /** Remaining duel bank (starts at 100). */
  bankA: number;
  bankB: number;
  roundNumber: number;
  lastCommitA: number | null;
  lastCommitB: number | null;
  lastResult: RoundResult | null;
  startedAt: string | null;
  endsAt: string | null;
  winnerId: string | null;
  /** True while a seat has locked a commit this round (pre-reveal). */
  pendingCommitA: boolean;
  pendingCommitB: boolean;
  /** Post-lock life seconds at duel start (wall-clock mid-match death). */
  lifeClockAT?: number;
  lifeClockBT?: number;
  /** Set when a seat retired because remaining life hit 0. */
  lifeDeathUserId?: string | null;
};

export type SnatchSessionResponse = {
  mode: "mock" | "live";
  remainingTimeT: number;
  isDead: boolean;
  canAffordStake: boolean;
  stakeT: number;
  playerId?: string;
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

export type SnatchCommandResponse = {
  mode: "mock" | "live";
  match: SnatchMatchRow;
  /** Present when both commits just resolved. */
  revealed?: {
    commitA: number;
    commitB: number;
    result: RoundResult;
    matchOver: boolean;
    outcome: MatchOutcome | null;
  };
};

export type SnatchSettleResponse = {
  mode: "mock" | "live";
  match: SnatchMatchRow;
  outcome: MatchOutcome;
  deltaT: number;
  remainingTimeT: number;
  efficiency?: number;
  multiplier?: number;
  burned?: number;
  baseVictory?: number;
  bankBonus?: number;
  bankKept?: number;
  /** 敗北30%保証 refund credited on this settle (0 if none). */
  insuranceRefundT?: number;
  /** Present when settle followed a mid-match life-death forfeit. */
  endReason?: "life_death";
  lifeDeathUserId?: string;
};

export type SnatchCreateBody = {
  accessToken?: string;
  simulateOpponent?: boolean;
  stakeT?: number;
};

export type SnatchJoinBody = {
  accessToken?: string;
  roomCode?: string;
  matchId?: string;
};

export type SnatchQueueBody = {
  accessToken?: string;
  stakeT?: number;
};

export type SnatchLockBody = {
  accessToken?: string;
  matchId: string;
};
