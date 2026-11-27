/**
 * In-memory Time Snatch match store for mock / no-Supabase mode.
 * Commit-duel: 100-point hand banks, life damage (first to 3 round wins).
 */

import { settleLossInsuranceRefundT } from "@/lib/inventory";
import {
  BANK_START,
  SNATCH_STAKE_T,
  autoStakeFromLife,
  botCommitAmount,
  canAffordStake,
  clampCommit,
  decideCommitMatchOutcome,
  lifePayoutT,
  normalizeStakeT,
  resolveCommits,
  type MatchOutcome,
  type RoundResult,
} from "@/lib/timeSnatchRules";
import { channelNameForMatch } from "@/lib/timeSnatchChannel";
import {
  SNATCH_BOT_USER_ID,
  SNATCH_DEMO_USER_ID,
  type SnatchMatchRow,
} from "@/lib/snatchApi";
import {
  SNATCH_RATING_DEFAULT,
  botSkillFromRating,
  ratingUpsetLossFraction,
  ratingWinPayoutMult,
  sampleNearRating,
} from "@/lib/snatchRating";

export const MOCK_BOT_USER_ID = SNATCH_BOT_USER_ID;
export const MOCK_DEMO_USER_ID = SNATCH_DEMO_USER_ID;

export type MockSnatchMatch = {
  id: string;
  roomCode: string;
  channelName: string;
  status: SnatchMatchRow["status"];
  playerA: string;
  playerB: string | null;
  /** Legacy alias of stakeAT for older clients. */
  stakeT: number;
  /** House-paid: each seat locks its own stake. */
  stakeAT: number;
  stakeBT: number;
  ratingA: number;
  ratingB: number;
  /** Hidden bot commit skill 0..1 from rating match. */
  botSkill: number;
  stakeLockedA: boolean;
  stakeLockedB: boolean;
  winsA: number;
  winsB: number;
  bankA: number;
  bankB: number;
  roundNumber: number;
  startedAtMs: number | null;
  endsAtMs: number | null;
  winnerId: string | null;
  isBotB: boolean;
  pendingCommitA: number | null;
  pendingCommitB: number | null;
  /** Bot's sealed commit for the open round — chosen before seeing the human hand. */
  botQueuedCommit: number | null;
  lastCommitA: number | null;
  lastCommitB: number | null;
  lastResult: RoundResult | null;
  /** Cumulative damage = sum of winning hand commits. */
  damageDealtA: number;
  damageDealtB: number;
  /** Seat A armed 敗北30%保証 at lock-in (consume already done client-side). */
  insuranceArmedA: boolean;
  /** Seat B (rare for mock bot). */
  insuranceArmedB: boolean;
  /** Refund applied on settle for A (life-seconds). */
  insuranceRefundAT: number;
  insuranceRefundBT: number;
  /**
   * Post-lock life clocks (seconds) at match start — wall-clock drain for
   * mid-match life-death retirement (player or bot).
   */
  lifeClockAT: number | null;
  lifeClockBT: number | null;
  /** Set when match ends because a seat's real life hit 0. */
  lifeDeathUserId: string | null;
};

type MockSnatchGlobals = {
  balances: Map<string, { remainingTimeT: number; isDead: boolean }>;
  matches: Map<string, MockSnatchMatch>;
  roomIndex: Map<string, string>;
};

const g = globalThis as typeof globalThis & {
  __timeLeakMockSnatch?: MockSnatchGlobals;
};

if (!g.__timeLeakMockSnatch) {
  g.__timeLeakMockSnatch = {
    balances: new Map<string, { remainingTimeT: number; isDead: boolean }>([
      [MOCK_DEMO_USER_ID, { remainingTimeT: 86_400, isDead: false }],
      [MOCK_BOT_USER_ID, { remainingTimeT: 86_400, isDead: false }],
    ]),
    matches: new Map<string, MockSnatchMatch>(),
    roomIndex: new Map<string, string>(),
  };
}

const balances = g.__timeLeakMockSnatch.balances;
const matches = g.__timeLeakMockSnatch.matches;
const roomIndex = g.__timeLeakMockSnatch.roomIndex;

function newId(): string {
  return crypto.randomUUID();
}

function roomCodeFromId(id: string): string {
  return id.replace(/-/g, "").slice(0, 6).toUpperCase();
}

export function getMockBalance(userId: string = MOCK_DEMO_USER_ID): {
  remainingTimeT: number;
  isDead: boolean;
} {
  const row = balances.get(userId);
  if (row) return { ...row };
  const fresh = { remainingTimeT: 86_400, isDead: false };
  balances.set(userId, fresh);
  return { ...fresh };
}

export function setMockBalance(
  userId: string,
  remainingTimeT: number,
  isDead = remainingTimeT <= 0
): void {
  balances.set(userId, { remainingTimeT, isDead });
}

export function syncDemoBalanceFromClient(
  remainingTimeT: number | null | undefined
): void {
  if (remainingTimeT == null || !Number.isFinite(remainingTimeT)) return;
  const t = Math.max(0, Math.floor(remainingTimeT));
  setMockBalance(MOCK_DEMO_USER_ID, t, t <= 0);
}

function seatStake(m: MockSnatchMatch, seat: "a" | "b"): number {
  return seat === "a" ? m.stakeAT : m.stakeBT;
}

export function toSnatchMatchRow(m: MockSnatchMatch): SnatchMatchRow {
  return {
    id: m.id,
    roomCode: m.roomCode,
    channelName: m.channelName,
    status: m.status,
    playerA: m.playerA,
    playerB: m.playerB,
    stakeT: m.stakeAT || m.stakeT,
    stakeAT: m.stakeAT,
    stakeBT: m.stakeBT,
    ratingA: m.ratingA,
    ratingB: m.ratingB,
    stakeLockedA: m.stakeLockedA,
    stakeLockedB: m.stakeLockedB,
    winsA: m.winsA,
    winsB: m.winsB,
    bankA: m.bankA,
    bankB: m.bankB,
    roundNumber: m.roundNumber,
    lastCommitA: m.lastCommitA,
    lastCommitB: m.lastCommitB,
    lastResult: m.lastResult,
    startedAt: m.startedAtMs != null ? new Date(m.startedAtMs).toISOString() : null,
    endsAt: m.endsAtMs != null ? new Date(m.endsAtMs).toISOString() : null,
    winnerId: m.winnerId,
    pendingCommitA: m.pendingCommitA != null,
    pendingCommitB: m.pendingCommitB != null,
    lifeClockAT: m.lifeClockAT ?? undefined,
    lifeClockBT: m.lifeClockBT ?? undefined,
    lifeDeathUserId: m.lifeDeathUserId ?? undefined,
  };
}

export function getMockMatch(matchId: string): MockSnatchMatch | null {
  return matches.get(matchId) ?? null;
}

export function getMockMatchByRoom(roomCode: string): MockSnatchMatch | null {
  const id = roomIndex.get(roomCode.trim().toUpperCase());
  if (!id) return null;
  return matches.get(id) ?? null;
}

export function injectMockMatch(match: MockSnatchMatch): void {
  matches.set(match.id, match);
  roomIndex.set(match.roomCode, match.id);
  if (match.playerA) {
    const a = balances.get(match.playerA);
    if (!a) setMockBalance(match.playerA, 86_400, false);
  }
  if (match.playerB) {
    const b = balances.get(match.playerB);
    if (!b) setMockBalance(match.playerB, 86_400, false);
  }
}

export function listOpenMockMatches(): MockSnatchMatch[] {
  return [...matches.values()].filter(
    (m) =>
      m.status === "waiting" || m.status === "staking" || m.status === "active"
  );
}

export function listWaitingMockMatches(): MockSnatchMatch[] {
  return [...matches.values()].filter(
    (m) => m.status === "waiting" && m.playerB == null
  );
}

function freshDuelFields() {
  return {
    winsA: 0,
    winsB: 0,
    bankA: BANK_START,
    bankB: BANK_START,
    roundNumber: 0,
    pendingCommitA: null as number | null,
    pendingCommitB: null as number | null,
    botQueuedCommit: null as number | null,
    lastCommitA: null as number | null,
    lastCommitB: null as number | null,
    lastResult: null as RoundResult | null,
    damageDealtA: 0,
    damageDealtB: 0,
  };
}

/** Seal bot commit from public state only — never call with a live player commit. */
function queueBotCommit(match: MockSnatchMatch): void {
  if (!match.isBotB) return;
  match.botQueuedCommit = botCommitAmount(
    match.bankB,
    match.winsB,
    match.winsA,
    match.stakeBT || match.stakeT,
    {
      lastOppCommit: match.lastCommitA,
      lastOwnCommit: match.lastCommitB,
      oppBank: match.bankA,
      skill: match.botSkill,
    }
  );
}

export function createMockMatch(
  playerId: string = MOCK_DEMO_USER_ID,
  requestedStakeT: number = SNATCH_STAKE_T,
  opts?: { rating?: number }
): MockSnatchMatch {
  const bal = getMockBalance(playerId);
  const auto = autoStakeFromLife(bal.remainingTimeT);
  const stakeAT = normalizeStakeT(
    requestedStakeT > 0 ? requestedStakeT : auto,
    bal.remainingTimeT
  );
  if (bal.isDead || !canAffordStake(bal.remainingTimeT, stakeAT)) {
    throw new Error(
      `insufficient remaining_time_t to stake ${stakeAT} (have ${bal.remainingTimeT})`
    );
  }

  const ratingA = Math.max(
    100,
    Math.floor(opts?.rating ?? SNATCH_RATING_DEFAULT)
  );
  const id = newId();
  const roomCode = roomCodeFromId(id);
  const match: MockSnatchMatch = {
    id,
    roomCode,
    channelName: channelNameForMatch(id),
    status: "waiting",
    playerA: playerId,
    playerB: null,
    stakeT: stakeAT,
    stakeAT,
    stakeBT: stakeAT,
    ratingA,
    ratingB: ratingA,
    botSkill: 0.5,
    stakeLockedA: false,
    stakeLockedB: false,
    ...freshDuelFields(),
    startedAtMs: null,
    endsAtMs: null,
    winnerId: null,
    isBotB: false,
    insuranceArmedA: false,
    insuranceArmedB: false,
    insuranceRefundAT: 0,
    insuranceRefundBT: 0,
    lifeClockAT: null,
    lifeClockBT: null,
    lifeDeathUserId: null,
  };
  matches.set(id, match);
  roomIndex.set(roomCode, id);
  return match;
}

export function joinMockMatch(
  matchIdOrRoom: string,
  playerId: string
): MockSnatchMatch {
  const byRoom = getMockMatchByRoom(matchIdOrRoom);
  const match = byRoom ?? getMockMatch(matchIdOrRoom);
  if (!match) throw new Error("match not found");
  if (match.status !== "waiting" || match.playerB != null) {
    throw new Error(`match is not joinable (status=${match.status})`);
  }
  if (match.playerA === playerId) {
    throw new Error("host cannot join as opponent");
  }

  const bal = getMockBalance(playerId);
  const stakeBT = autoStakeFromLife(bal.remainingTimeT) || match.stakeAT;
  if (bal.isDead || !canAffordStake(bal.remainingTimeT, stakeBT)) {
    throw new Error(
      `insufficient remaining_time_t to stake ${stakeBT} (have ${bal.remainingTimeT})`
    );
  }

  match.playerB = playerId;
  match.stakeBT = stakeBT;
  match.status = "staking";
  match.isBotB = playerId === MOCK_BOT_USER_ID;
  return match;
}

export function simulateMockOpponent(matchId: string): MockSnatchMatch {
  const host = getMockMatch(matchId);
  if (!host) throw new Error("match not found");
  const ratingB = sampleNearRating(host.ratingA);
  // Near-rate bot: own stake near host's (house-paid, not identical pot).
  const botBal = getMockBalance(MOCK_BOT_USER_ID);
  const jitter = 0.9 + Math.random() * 0.2;
  const stakeBT = normalizeStakeT(
    Math.floor(host.stakeAT * jitter),
    botBal.remainingTimeT
  );
  setMockBalance(
    MOCK_BOT_USER_ID,
    Math.max(stakeBT + 3_600, botBal.remainingTimeT),
    false
  );
  const match = joinMockMatch(matchId, MOCK_BOT_USER_ID);
  match.isBotB = true;
  match.ratingB = ratingB;
  match.stakeBT = stakeBT;
  match.botSkill = botSkillFromRating(host.ratingA, ratingB);
  return match;
}

export function lockMockStake(
  matchId: string,
  playerId: string
): MockSnatchMatch {
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");
  if (match.status !== "staking" && match.status !== "active") {
    throw new Error(`match cannot lock stakes (status=${match.status})`);
  }

  const isA = match.playerA === playerId;
  const isB = match.playerB === playerId;
  if (!isA && !isB) throw new Error("user is not a player in match");

  if ((isA && match.stakeLockedA) || (isB && match.stakeLockedB)) {
    return match;
  }

  const bal = getMockBalance(playerId);
  const stake = isA ? match.stakeAT : match.stakeBT;
  if (bal.isDead || bal.remainingTimeT < stake) {
    throw new Error(
      `insufficient remaining_time_t to lock stake ${stake} (have ${bal.remainingTimeT})`
    );
  }

  setMockBalance(playerId, bal.remainingTimeT - stake, false);

  if (isA) match.stakeLockedA = true;
  else match.stakeLockedB = true;

  if (
    match.stakeLockedA &&
    match.stakeLockedB &&
    match.status === "staking"
  ) {
    const startedAtMs = Date.now();
    match.status = "active";
    match.startedAtMs = startedAtMs;
    match.endsAtMs = null;
    match.roundNumber = 1;
    Object.assign(match, freshDuelFields(), { roundNumber: 1 });
    const balA = getMockBalance(match.playerA);
    const balB = match.playerB
      ? getMockBalance(match.playerB)
      : { remainingTimeT: 0 };
    match.lifeClockAT = Math.max(0, Math.floor(balA.remainingTimeT));
    match.lifeClockBT = Math.max(0, Math.floor(balB.remainingTimeT));
    match.lifeDeathUserId = null;
    // Seal bot hand for round 1 before any human commit exists.
    queueBotCommit(match);
  }

  return match;
}

export function lockBothMockStakes(matchId: string): MockSnatchMatch {
  const match = getMockMatch(matchId);
  if (!match || !match.playerB) throw new Error("match not ready to lock");
  lockMockStake(matchId, match.playerA);
  lockMockStake(matchId, match.playerB);
  return getMockMatch(matchId)!;
}

/** Mark loss-insurance as armed for a seat (consume already done client-side). */
export function armMockInsurance(
  matchId: string,
  playerId: string,
  armed: boolean
): MockSnatchMatch {
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");
  if (match.playerA === playerId) match.insuranceArmedA = Boolean(armed);
  else if (match.playerB === playerId) match.insuranceArmedB = Boolean(armed);
  else throw new Error("user is not a player in match");
  return match;
}

/**
 * Mid-match real-life death → forfeit. Survivor wins; retiring seat loses.
 * Stake already locked (house-paid); settle pays normal win/loss payouts.
 */
export function isMockMatchOver(match: MockSnatchMatch): boolean {
  if (match.status === "settled") return true;
  if (match.lifeDeathUserId) return true;
  return (
    decideCommitMatchOutcome(
      match.winsA,
      match.winsB,
      match.bankA,
      match.bankB,
      match.damageDealtA,
      match.damageDealtB
    ) != null
  );
}

export function forceMockMatchLifeDeath(
  matchId: string,
  deadUserId: string
): MockSnatchMatch {
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");
  if (match.status === "settled") return match;
  if (match.status !== "active") {
    throw new Error(`match cannot life-retire (status=${match.status})`);
  }
  const isA = match.playerA === deadUserId;
  const isB = match.playerB === deadUserId;
  if (!isA && !isB) throw new Error("dead user is not a player in match");
  const survivorId = isA ? match.playerB : match.playerA;
  if (!survivorId) throw new Error("no survivor seat");
  match.winnerId = survivorId;
  match.lifeDeathUserId = deadUserId;
  setMockBalance(deadUserId, 0, true);
  return match;
}

export function settleMockMatch(matchId: string): {
  match: MockSnatchMatch;
  outcome: MatchOutcome;
  deltaTFor: (userId: string) => number;
  efficiency: number;
  multiplier: number;
  burned: number;
  baseVictory: number;
  bankBonus: number;
  bankKept: number;
  insuranceRefundAT: number;
  insuranceRefundBT: number;
} {
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");

  const outcomeFromWinner = (): MatchOutcome =>
    match.winnerId === match.playerA
      ? "a"
      : match.winnerId === match.playerB
        ? "b"
        : "draw";

  if (match.status === "settled") {
    const outcome = outcomeFromWinner();
    const winMult =
      outcome === "a"
        ? ratingWinPayoutMult(match.ratingA, match.ratingB)
        : outcome === "b"
          ? ratingWinPayoutMult(match.ratingB, match.ratingA)
          : 1;
    const payout = lifePayoutT(
      outcome,
      match.stakeAT,
      match.bankA,
      match.bankB,
      match.winsA,
      match.winsB,
      {
        stakeA: match.stakeAT,
        stakeB: match.stakeBT,
        winPayoutMult: winMult,
      }
    );
    const refundA = match.insuranceRefundAT || 0;
    const refundB = match.insuranceRefundBT || 0;
    return {
      match,
      outcome,
      efficiency: payout.efficiency,
      multiplier: payout.multiplier,
      burned: payout.burned,
      baseVictory: payout.baseVictory,
      bankBonus: payout.bankBonus,
      bankKept: payout.bankKept,
      insuranceRefundAT: refundA,
      insuranceRefundBT: refundB,
      deltaTFor: (userId) => {
        if (userId === match.playerA) return payout.toA + refundA;
        if (userId === match.playerB) return payout.toB + refundB;
        return 0;
      },
    };
  }

  if (match.status !== "active") {
    throw new Error(`match cannot settle (status=${match.status})`);
  }

  let outcome: MatchOutcome = "draw";
  if (match.winsA >= match.winsB && match.winsA > 0 && match.winnerId === match.playerA) {
    outcome = "a";
  } else if (match.winnerId === match.playerA) outcome = "a";
  else if (match.winnerId === match.playerB) outcome = "b";
  else if (match.winsA > match.winsB) outcome = "a";
  else if (match.winsB > match.winsA) outcome = "b";
  else outcome = "draw";

  if (match.winnerId == null && outcome !== "draw") {
    match.winnerId =
      outcome === "a" ? match.playerA : match.playerB;
  }

  const winMult =
    outcome === "a"
      ? ratingWinPayoutMult(match.ratingA, match.ratingB)
      : outcome === "b"
        ? ratingWinPayoutMult(match.ratingB, match.ratingA)
        : 1;
  const payout = lifePayoutT(
    outcome,
    match.stakeAT,
    match.bankA,
    match.bankB,
    match.winsA,
    match.winsB,
    {
      stakeA: match.stakeAT,
      stakeB: match.stakeBT,
      winPayoutMult: winMult,
    }
  );
  const refundA = settleLossInsuranceRefundT({
    lost: outcome === "b",
    insuranceArmed: match.insuranceArmedA,
    stakeT: match.stakeAT,
  });
  const refundB = settleLossInsuranceRefundT({
    lost: outcome === "a",
    insuranceArmed: match.insuranceArmedB,
    stakeT: match.stakeBT,
  });
  match.insuranceRefundAT = refundA;
  match.insuranceRefundBT = refundB;

  // Upset tax: lose to lower rating → extra life burn (house).
  const upsetA =
    outcome === "b"
      ? Math.floor(
          match.stakeAT * ratingUpsetLossFraction(match.ratingA, match.ratingB)
        )
      : 0;
  const upsetB =
    outcome === "a"
      ? Math.floor(
          match.stakeBT * ratingUpsetLossFraction(match.ratingB, match.ratingA)
        )
      : 0;

  const balA = getMockBalance(match.playerA);
  setMockBalance(
    match.playerA,
    Math.max(0, balA.remainingTimeT + payout.toA + refundA - upsetA),
    false
  );
  if (match.playerB) {
    const balB = getMockBalance(match.playerB);
    setMockBalance(
      match.playerB,
      Math.max(0, balB.remainingTimeT + payout.toB + refundB - upsetB),
      false
    );
  }

  match.status = "settled";
  match.stakeLockedA = false;
  match.stakeLockedB = false;

  return {
    match,
    outcome,
    efficiency: payout.efficiency,
    multiplier: payout.multiplier,
    burned: payout.burned,
    baseVictory: payout.baseVictory,
    bankBonus: payout.bankBonus,
    bankKept: payout.bankKept,
    insuranceRefundAT: refundA,
    insuranceRefundBT: refundB,
    deltaTFor: (userId) => {
      if (userId === match.playerA) return payout.toA + refundA;
      if (userId === match.playerB) return payout.toB + refundB;
      return 0;
    },
  };
}

export type SubmitCommitResult = {
  match: MockSnatchMatch;
  revealed: {
    commitA: number;
    commitB: number;
    result: RoundResult;
    matchOver: boolean;
    outcome: MatchOutcome | null;
  } | null;
};

/**
 * Authoritative mock commit. Bot auto-fills seat B after human A.
 * When both commits are in, resolves and (if match over) leaves status active
 * until settle — or auto-marks winnerId.
 */
export function submitMockCommit(
  matchId: string,
  playerId: string,
  rawCommit: number
): SubmitCommitResult {
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");
  if (match.status !== "active") throw new Error("match is not active");

  const isA = match.playerA === playerId;
  const isB = match.playerB === playerId;
  if (!isA && !isB) throw new Error("user is not a player in match");

  const myBank = isA ? match.bankA : match.bankB;
  // Hand 0 is a legal forfeit when the bank is empty.
  const commit = myBank < 1 ? 0 : clampCommit(rawCommit, myBank);
  if (myBank >= 1 && commit < 1) throw new Error("invalid commit");

  if (match.roundNumber < 1) match.roundNumber = 1;

  if (isA) {
    if (match.pendingCommitA != null) throw new Error("commit already locked");
    match.pendingCommitA = commit;
  } else {
    if (match.pendingCommitB != null) throw new Error("commit already locked");
    match.pendingCommitB = commit;
  }

  // Reveal bot's pre-sealed commit (chosen without seeing the live human hand).
  if (
    match.isBotB &&
    match.pendingCommitA != null &&
    match.pendingCommitB == null &&
    isA
  ) {
    if (match.bankB < 1) {
      match.pendingCommitB = 0;
    } else {
      const sealed = match.botQueuedCommit;
      match.pendingCommitB =
        sealed != null && sealed >= 1
          ? clampCommit(sealed, match.bankB)
          : botCommitAmount(
              match.bankB,
              match.winsB,
              match.winsA,
              match.stakeT,
              {
                lastOppCommit: match.lastCommitA,
                lastOwnCommit: match.lastCommitB,
                oppBank: match.bankA,
              }
            );
    }
    match.botQueuedCommit = null;
  }

  if (match.pendingCommitA == null || match.pendingCommitB == null) {
    return { match, revealed: null };
  }

  const resolution = resolveCommits(
    match.bankA,
    match.bankB,
    match.winsA,
    match.winsB,
    match.pendingCommitA,
    match.pendingCommitB,
    match.damageDealtA,
    match.damageDealtB
  );

  match.bankA = resolution.bankA;
  match.bankB = resolution.bankB;
  match.winsA = resolution.winsA;
  match.winsB = resolution.winsB;
  match.damageDealtA = resolution.damageDealtA;
  match.damageDealtB = resolution.damageDealtB;
  match.lastCommitA = resolution.commitA;
  match.lastCommitB = resolution.commitB;
  match.lastResult = resolution.result;
  match.pendingCommitA = null;
  match.pendingCommitB = null;
  match.botQueuedCommit = null;

  if (resolution.matchOver && resolution.outcome) {
    match.winnerId =
      resolution.outcome === "a"
        ? match.playerA
        : resolution.outcome === "b"
          ? match.playerB
          : null;
    // Keep status active until settle pays life — arena triggers settle after FX.
  } else {
    match.roundNumber += 1;
    // Next-round bot hand sealed from updated public banks/scores/history only.
    queueBotCommit(match);
  }

  return {
    match,
    revealed: {
      commitA: resolution.commitA,
      commitB: resolution.commitB,
      result: resolution.result,
      matchOver: resolution.matchOver,
      outcome: resolution.outcome,
    },
  };
}

export function queueMockMatch(
  playerId: string = MOCK_DEMO_USER_ID,
  requestedStakeT: number = SNATCH_STAKE_T,
  opts?: { rating?: number }
): { match: MockSnatchMatch; seat: "a" | "b" } {
  const waiting = listWaitingMockMatches().find((m) => m.playerA !== playerId);
  if (waiting) {
    const joined = joinMockMatch(waiting.id, playerId);
    if (opts?.rating != null) joined.ratingB = Math.floor(opts.rating);
    const locked = lockBothMockStakes(joined.id);
    return { match: locked, seat: "b" };
  }

  const created = createMockMatch(playerId, requestedStakeT, opts);
  return { match: created, seat: "a" };
}

/** Silent bot fill for a still-waiting host room. */
export function fillWaitingMatchWithBot(matchId: string): MockSnatchMatch {
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");
  if (match.status !== "waiting" || match.playerB != null) return match;
  simulateMockOpponent(match.id);
  return lockBothMockStakes(match.id);
}
