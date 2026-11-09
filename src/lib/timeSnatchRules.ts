/**
 * TIME LEAK — Time Snatch commit duel rules
 *
 * Lobby wagers **life** (stakeT seconds). The duel itself uses a separate
 * **100-point bank** per player — not life.
 *
 * Round:
 * 1. Each player secretly commits 1..remaining from their bank.
 * 2. Simultaneous reveal.
 * 3. Higher commit wins the round. Spent commits leave the bank either way.
 * 4. **Tie rule:** both still lose the committed points; **no round win**
 *    (redo for win credit). Documented in UI as 同点は消費のみ・ラウンド勝ちなし.
 * 5. First to **3 round wins** takes the match.
 *
 * Life payout (after stakes locked):
 *   efficiency = winnerRemainingBank / 100   ∈ [0, 1]
 *   winnerLife = floor(stakeT × (1 + efficiency))
 *   → 100 left: full pot (2× stake). 0 left: stake back only. Remainder burned.
 *   loserLife  = 0
 *   draw       = each recovers stakeT
 */

/** Default life stake (30 minutes) — lobby default when omitted. */
export const SNATCH_STAKE_T = 1800 as const;

/** Lobby presets: 10分 / 30分 / 1時間 (life-seconds). */
export const SNATCH_STAKE_PRESETS_T = [600, 1800, 3600] as const;

export const SNATCH_STAKE_MIN_T = 60;
export const SNATCH_STAKE_MAX_T = 86_400;

/** Duel point bank (not life). */
export const BANK_START = 100 as const;
/** First to this many round wins takes the match. */
export const ROUNDS_TO_WIN = 3 as const;

/** Normalize a requested life stake within rules + affordability. */
export function normalizeStakeT(
  requested: number,
  remainingTimeT: number
): number {
  const raw = Math.floor(Number(requested));
  if (!Number.isFinite(raw)) return SNATCH_STAKE_T;
  const cappedAfford = Math.max(0, Math.floor(remainingTimeT));
  const clamped = Math.min(
    Math.max(raw, SNATCH_STAKE_MIN_T),
    SNATCH_STAKE_MAX_T,
    cappedAfford > 0 ? cappedAfford : SNATCH_STAKE_MAX_T
  );
  return clamped;
}

export type RoundResult = "a_wins" | "b_wins" | "tie";
export type MatchOutcome = "a" | "b" | "draw";

export type CommitResolution = {
  result: RoundResult;
  commitA: number;
  commitB: number;
  bankA: number;
  bankB: number;
  winsA: number;
  winsB: number;
  matchOver: boolean;
  outcome: MatchOutcome | null;
};

export function clampCommit(commit: number, bank: number): number {
  const c = Math.floor(Number(commit));
  if (!Number.isFinite(c) || bank < 1) return 0;
  return Math.min(Math.max(c, 1), bank);
}

/**
 * Resolve a simultaneous commit round.
 * Tie → both spend, no win credited.
 * If a player cannot legally commit (bank &lt; 1) when the other can, treat as
 * forfeit of the round (0 vs opponent commit) — caller should avoid that path
 * by ending the match via {@link decideCommitMatchOutcome}.
 */
export function resolveCommits(
  bankA: number,
  bankB: number,
  winsA: number,
  winsB: number,
  rawCommitA: number,
  rawCommitB: number
): CommitResolution {
  const commitA = clampCommit(rawCommitA, bankA);
  const commitB = clampCommit(rawCommitB, bankB);

  const nextBankA = Math.max(0, bankA - commitA);
  const nextBankB = Math.max(0, bankB - commitB);

  let result: RoundResult = "tie";
  let nextWinsA = winsA;
  let nextWinsB = winsB;

  if (commitA > commitB) {
    result = "a_wins";
    nextWinsA += 1;
  } else if (commitB > commitA) {
    result = "b_wins";
    nextWinsB += 1;
  }
  // tie: spend only, wins unchanged

  const outcome = decideCommitMatchOutcome(
    nextWinsA,
    nextWinsB,
    nextBankA,
    nextBankB
  );

  return {
    result,
    commitA,
    commitB,
    bankA: nextBankA,
    bankB: nextBankB,
    winsA: nextWinsA,
    winsB: nextWinsB,
    matchOver: outcome != null,
    outcome,
  };
}

/**
 * Match ends when someone reaches ROUNDS_TO_WIN, or neither can continue
 * (both banks &lt; 1) — then compare wins, else banks, else draw.
 */
export function decideCommitMatchOutcome(
  winsA: number,
  winsB: number,
  bankA: number,
  bankB: number
): MatchOutcome | null {
  if (winsA >= ROUNDS_TO_WIN && winsB >= ROUNDS_TO_WIN) {
    if (winsA === winsB) return "draw";
    return winsA > winsB ? "a" : "b";
  }
  if (winsA >= ROUNDS_TO_WIN) return "a";
  if (winsB >= ROUNDS_TO_WIN) return "b";

  const aStuck = bankA < 1;
  const bStuck = bankB < 1;
  if (aStuck && bStuck) {
    if (winsA > winsB) return "a";
    if (winsB > winsA) return "b";
    return "draw";
  }
  // One stuck with bank 0 and trailing/equal wins: other can keep committing
  // until ROUNDS_TO_WIN — do not end early.
  return null;
}

export type LifePayout = {
  toA: number;
  toB: number;
  /** Life seconds removed from the pot (not returned to either player). */
  burned: number;
  /** Winner efficiency used (0..1). Draw → 0. */
  efficiency: number;
  /** Multiplier applied to stake for the winner: (1 + efficiency). */
  multiplier: number;
};

/**
 * Life stake payout scaled by winner's leftover bank %.
 *
 * winnerLife = floor(stakeT × (1 + winnerBank/100))
 *   100 left → 2× stake (full pot)
 *     0 left → 1× stake (break-even; opponent stake burned)
 * Loser gets 0. Draw → each stakeT.
 */
export function lifePayoutT(
  outcome: MatchOutcome,
  stakeT: number,
  bankA: number,
  bankB: number
): LifePayout {
  const stake = Math.max(0, Math.floor(stakeT));
  const pot = stake * 2;

  if (outcome === "draw") {
    return {
      toA: stake,
      toB: stake,
      burned: 0,
      efficiency: 0,
      multiplier: 1,
    };
  }

  const winnerBank = outcome === "a" ? bankA : bankB;
  const efficiency = Math.max(
    0,
    Math.min(1, winnerBank / BANK_START)
  );
  const multiplier = 1 + efficiency;
  const winnerGets = Math.floor(stake * multiplier);
  const burned = Math.max(0, pot - winnerGets);

  if (outcome === "a") {
    return { toA: winnerGets, toB: 0, burned, efficiency, multiplier };
  }
  return { toA: 0, toB: winnerGets, burned, efficiency, multiplier };
}

/** @deprecated Prefer lifePayoutT — kept for call sites that only know outcome+stake. */
export function potPayoutT(
  outcome: MatchOutcome,
  stakeT: number = SNATCH_STAKE_T,
  bankA = BANK_START,
  bankB = BANK_START
): { toA: number; toB: number } {
  const p = lifePayoutT(outcome, stakeT, bankA, bankB);
  return { toA: p.toA, toB: p.toB };
}

export function canAffordStake(
  remainingTimeT: number,
  stakeT: number = SNATCH_STAKE_T
): boolean {
  return remainingTimeT >= stakeT && stakeT > 0;
}

export function bankPct(bank: number): number {
  return Math.round((Math.max(0, bank) / BANK_START) * 100);
}

/** Simple bot: sometimes pressure, sometimes conserve. */
export function botCommitAmount(bank: number, myWins: number, oppWins: number): number {
  if (bank < 1) return 0;
  if (bank === 1) return 1;
  const behind = myWins < oppWins;
  const roll = Math.random();
  if (behind && roll < 0.35) {
    return clampCommit(Math.ceil(bank * (0.55 + Math.random() * 0.45)), bank);
  }
  if (roll < 0.12) return clampCommit(bank, bank); // all-in spice
  if (roll < 0.28) return 1; // sandbag
  const mid = Math.max(1, Math.floor(bank * (0.2 + Math.random() * 0.45)));
  return clampCommit(mid, bank);
}

/* —— Legacy RPS stubs (live channel compatibility; mock arena uses commits) —— */
export const MATCH_DURATION_MS = 180_000 as const;
export const MATCH_LIFE_START = ROUNDS_TO_WIN;
export const DAMAGE_PER_WIN = 1 as const;
export type SnatchCommand = "SNATCH" | "GUARD" | "CHARGE";
export const SNATCH_COMMANDS: readonly SnatchCommand[] = [
  "SNATCH",
  "GUARD",
  "CHARGE",
] as const;
export function isSnatchCommand(value: unknown): value is SnatchCommand {
  return value === "SNATCH" || value === "GUARD" || value === "CHARGE";
}
export type RoundResolution = {
  result: RoundResult;
  damageToA: number;
  damageToB: number;
  winnerCommand: SnatchCommand | null;
};
export function resolveCommands(
  commandA: SnatchCommand,
  commandB: SnatchCommand
): RoundResolution {
  if (commandA === commandB) {
    return { result: "tie", damageToA: 0, damageToB: 0, winnerCommand: null };
  }
  const beats: Record<SnatchCommand, SnatchCommand> = {
    SNATCH: "CHARGE",
    GUARD: "SNATCH",
    CHARGE: "GUARD",
  };
  if (beats[commandA] === commandB) {
    return {
      result: "a_wins",
      damageToA: 0,
      damageToB: 1,
      winnerCommand: commandA,
    };
  }
  return {
    result: "b_wins",
    damageToA: 1,
    damageToB: 0,
    winnerCommand: commandB,
  };
}
export type MatchStateSnapshot = {
  matchLifeA: number;
  matchLifeB: number;
  damageDealtA: number;
  damageDealtB: number;
  startedAtMs: number | null;
  endsAtMs: number | null;
  nowMs: number;
};
export function applyRoundDamage(
  state: Pick<
    MatchStateSnapshot,
    "matchLifeA" | "matchLifeB" | "damageDealtA" | "damageDealtB"
  >,
  resolution: Pick<RoundResolution, "damageToA" | "damageToB">
): Pick<
  MatchStateSnapshot,
  "matchLifeA" | "matchLifeB" | "damageDealtA" | "damageDealtB"
> {
  return {
    matchLifeA: Math.max(0, state.matchLifeA - resolution.damageToA),
    matchLifeB: Math.max(0, state.matchLifeB - resolution.damageToB),
    damageDealtA: state.damageDealtA + resolution.damageToB,
    damageDealtB: state.damageDealtB + resolution.damageToA,
  };
}
export function matchTimeRemainingMs(state: MatchStateSnapshot): number {
  if (state.endsAtMs == null) return MATCH_DURATION_MS;
  return Math.max(0, state.endsAtMs - state.nowMs);
}
export function isMatchTimeUp(state: MatchStateSnapshot): boolean {
  return matchTimeRemainingMs(state) <= 0;
}
export function decideMatchOutcome(
  state: MatchStateSnapshot,
  opts: { forceTimeUp?: boolean } = {}
): MatchOutcome | null {
  void opts;
  // Prefer commit-duel outcome helper; this stub maps HP fields loosely.
  return decideCommitMatchOutcome(
    ROUNDS_TO_WIN - state.matchLifeA,
    ROUNDS_TO_WIN - state.matchLifeB,
    state.damageDealtA,
    state.damageDealtB
  );
}
export function buildEndsAtMs(startedAtMs: number): number {
  return startedAtMs + MATCH_DURATION_MS;
}
export function initialMatchLives(): {
  matchLifeA: number;
  matchLifeB: number;
} {
  return { matchLifeA: MATCH_LIFE_START, matchLifeB: MATCH_LIFE_START };
}
