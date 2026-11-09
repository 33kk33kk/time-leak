/**
 * TIME LEAK — Time Snatch pure rules (Feature 2)
 *
 * RPS matrix (attacker → defender):
 *
 *            │ SNATCH  │ GUARD   │ CHARGE
 *   ─────────┼─────────┼─────────┼─────────
 *   SNATCH   │  tie    │ GUARD   │ SNATCH
 *   GUARD    │ GUARD   │  tie    │ CHARGE
 *   CHARGE   │ SNATCH  │ CHARGE  │  tie
 *
 * Thematic reads:
 * - SNATCH beats CHARGE — snatch drains a charging foe
 * - GUARD beats SNATCH  — guard blocks the snatch
 * - CHARGE beats GUARD  — charged strike breaks the guard
 * - Same command        — clash / tie, no damage
 */

/** Default stake (30 minutes) — used when caller omits an explicit stake. */
export const SNATCH_STAKE_T = 1800 as const;

/** Lobby presets: 10分 / 30分 / 1時間 (life-seconds). */
export const SNATCH_STAKE_PRESETS_T = [600, 1800, 3600] as const;

/** Custom stake bounds (seconds). Upper bound still clamped to affordability. */
export const SNATCH_STAKE_MIN_T = 60;
export const SNATCH_STAKE_MAX_T = 86_400;

export const MATCH_DURATION_MS = 45_000 as const;
export const MATCH_LIFE_START = 3 as const;
export const DAMAGE_PER_WIN = 1 as const;

/** Normalize a requested stake to a positive integer within rules + affordability. */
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

export type SnatchCommand = "SNATCH" | "GUARD" | "CHARGE";
export type RoundResult = "a_wins" | "b_wins" | "tie";
export type MatchOutcome = "a" | "b" | "draw";

export const SNATCH_COMMANDS: readonly SnatchCommand[] = [
  "SNATCH",
  "GUARD",
  "CHARGE",
] as const;

/** What beats what. Value beats the key. */
export const BEATS: Readonly<Record<SnatchCommand, SnatchCommand>> = {
  SNATCH: "CHARGE", // SNATCH > CHARGE
  GUARD: "SNATCH", // GUARD > SNATCH
  CHARGE: "GUARD", // CHARGE > GUARD
};

export type RoundResolution = {
  result: RoundResult;
  damageToA: number;
  damageToB: number;
  winnerCommand: SnatchCommand | null;
};

export type MatchStateSnapshot = {
  matchLifeA: number;
  matchLifeB: number;
  damageDealtA: number;
  damageDealtB: number;
  startedAtMs: number | null;
  endsAtMs: number | null;
  nowMs: number;
};

export function isSnatchCommand(value: unknown): value is SnatchCommand {
  return (
    value === "SNATCH" || value === "GUARD" || value === "CHARGE"
  );
}

/**
 * Resolve simultaneous commands.
 * Damage is applied to the loser (DAMAGE_PER_WIN). Ties deal 0.
 */
export function resolveCommands(
  commandA: SnatchCommand,
  commandB: SnatchCommand
): RoundResolution {
  if (commandA === commandB) {
    return {
      result: "tie",
      damageToA: 0,
      damageToB: 0,
      winnerCommand: null,
    };
  }

  if (BEATS[commandA] === commandB) {
    return {
      result: "a_wins",
      damageToA: 0,
      damageToB: DAMAGE_PER_WIN,
      winnerCommand: commandA,
    };
  }

  return {
    result: "b_wins",
    damageToA: DAMAGE_PER_WIN,
    damageToB: 0,
    winnerCommand: commandB,
  };
}

/** Apply round damage to match-local lives + cumulative damage dealt. */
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
    // damageDealtX = damage inflicted on the opponent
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

/**
 * Win conditions (checked after each round and when the 45s timer ends):
 * 1. Opponent match life ≤ 0 (and yours > 0) → knockout
 * 2. Time up → higher damageDealt wins
 * 3. Time up + equal damage → draw
 * Mutual KO (both ≤ 0 same round) → compare damageDealt, else draw
 */
export function decideMatchOutcome(
  state: MatchStateSnapshot,
  opts: { forceTimeUp?: boolean } = {}
): MatchOutcome | null {
  const timeUp = opts.forceTimeUp === true || isMatchTimeUp(state);
  const aDead = state.matchLifeA <= 0;
  const bDead = state.matchLifeB <= 0;

  if (aDead && !bDead) return "b";
  if (bDead && !aDead) return "a";

  if (aDead && bDead) {
    if (state.damageDealtA > state.damageDealtB) return "a";
    if (state.damageDealtB > state.damageDealtA) return "b";
    return "draw";
  }

  if (!timeUp) return null; // still fighting

  if (state.damageDealtA > state.damageDealtB) return "a";
  if (state.damageDealtB > state.damageDealtA) return "b";
  return "draw";
}

/** Pot paid to the winner (both stakes). Draw → each recovers own stake. */
export function potPayoutT(
  outcome: MatchOutcome,
  stakeT: number = SNATCH_STAKE_T
): {
  toA: number;
  toB: number;
} {
  const stake = Math.max(0, Math.floor(stakeT));
  const pot = stake * 2;
  if (outcome === "a") return { toA: pot, toB: 0 };
  if (outcome === "b") return { toA: 0, toB: pot };
  return { toA: stake, toB: stake };
}

export function canAffordStake(
  remainingTimeT: number,
  stakeT: number = SNATCH_STAKE_T
): boolean {
  return remainingTimeT >= stakeT && stakeT > 0;
}

export function buildEndsAtMs(startedAtMs: number): number {
  return startedAtMs + MATCH_DURATION_MS;
}

export function initialMatchLives(): {
  matchLifeA: number;
  matchLifeB: number;
} {
  return {
    matchLifeA: MATCH_LIFE_START,
    matchLifeB: MATCH_LIFE_START,
  };
}
