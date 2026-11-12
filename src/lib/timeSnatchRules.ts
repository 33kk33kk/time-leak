import {
  filterSuicidalCommits,
  sampleLearnedCommit,
  safestTimeoutCommit,
} from "@/lib/snatchBotPolicy";

export { filterSuicidalCommits, safestTimeoutCommit };

/**
 * TIME LEAK — Time Snatch commit duel (life-damage framing)
 *
 * Lobby wagers **life seconds** (stakeT). The duel uses a **100-point hand bank**
 * per player. Round wins deal **1 life damage** (first to deal 3 wins).
 *
 * Round:
 * 1. Each player secretly commits a hand from their bank (1..remaining).
 * 2. Simultaneous reveal.
 * 3. **Hand = 0 loses the round immediately** (forfeit vs a real hand).
 * 4. Otherwise higher commit wins the round. Both spend either way.
 * 5. Tie (both > 0 equal): spend only, no life damage.
 * 6. First to **3 round wins** (opp life → 0) takes the match.
 * 7. Either hand bank hitting **0** mid-match ends the duel immediately
 *    (opponent wins). Both banks empty → wins/damage/draw tiebreak.
 *
 * Both lives at 0 (or both banks empty with equal wins): **more damage wins**,
 * else draw. Damage = sum of winning hand commits.
 *
 * Life payout on duel win (stakes already locked, **house-paid**):
 *   Each seat locks its **own** stake (not a shared pot).
 *   勝利報酬 baseVictory = floor(ownStake × 1.5 × ratingWinMult)
 *   勝者ボーナス bankBonus = floor(ownStake × max(0, remainingHands − oppLife) / 100)
 *   Loser: 0 (+ optional upset tax if lost to lower rating). Draw → each recovers own stake.
 *   Insurance refund still applies on loss when armed.
 */

/** Default life stake fallback when life unknown (30 minutes). */
export const SNATCH_STAKE_T = 1800 as const;

/** Lobby auto-stake: 60% of current remaining life. */
export const SNATCH_STAKE_LIFE_RATIO = 0.6 as const;
/** 深淵ステーク: one-match 90% of remaining life. */
export const SNATCH_STAKE_LIFE_RATIO_ABYSS = 0.9 as const;

/** @deprecated Presets removed from lobby — kept for older callers. */
export const SNATCH_STAKE_PRESETS_T = [600, 1800, 3600] as const;

export const SNATCH_STAKE_MIN_T = 60;
export const SNATCH_STAKE_MAX_T = 86_400;

/** Duel hand bank (commit points — “hands”). */
export const BANK_START = 100 as const;
/** Life / damage to win the match (round wins). */
export const ROUNDS_TO_WIN = 3 as const;

/** Match life remaining from opponent’s round wins. */
export function matchLifeRemaining(oppWins: number): number {
  return Math.max(0, ROUNDS_TO_WIN - Math.max(0, Math.floor(oppWins)));
}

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

/**
 * Lobby stake = ratio of current life (default 60%; abyss item → 90%).
 * Clamped to affordability / min-max stake rules.
 */
export function autoStakeFromLife(
  remainingTimeT: number,
  ratio: number = SNATCH_STAKE_LIFE_RATIO
): number {
  const life = Math.max(0, Math.floor(Number(remainingTimeT)) || 0);
  if (life < SNATCH_STAKE_MIN_T) return 0;
  const r =
    Number.isFinite(ratio) && ratio > 0 ? ratio : SNATCH_STAKE_LIFE_RATIO;
  const raw = Math.floor(life * r);
  return normalizeStakeT(Math.max(SNATCH_STAKE_MIN_T, raw), life);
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
  /** Cumulative damage (sum of winning hand commits). */
  damageDealtA: number;
  damageDealtB: number;
  matchOver: boolean;
  outcome: MatchOutcome | null;
};

/**
 * Clamp a deliberate commit into 1..bank. Empty bank → 0 (forfeit hand).
 */
export function clampCommit(commit: number, bank: number): number {
  const c = Math.floor(Number(commit));
  if (!Number.isFinite(c) || bank < 1) return 0;
  return Math.min(Math.max(c, 1), bank);
}

/**
 * Resolve a simultaneous commit round.
 * Hand 0 loses immediately against any positive hand.
 * Both 0 → tie (spend nothing); match-end uses damage / banks.
 */
export function resolveCommits(
  bankA: number,
  bankB: number,
  winsA: number,
  winsB: number,
  rawCommitA: number,
  rawCommitB: number,
  damageDealtA = 0,
  damageDealtB = 0
): CommitResolution {
  const commitA =
    bankA < 1 ? 0 : clampCommit(rawCommitA, bankA);
  const commitB =
    bankB < 1 ? 0 : clampCommit(rawCommitB, bankB);

  const nextBankA = Math.max(0, bankA - commitA);
  const nextBankB = Math.max(0, bankB - commitB);

  let result: RoundResult = "tie";
  let nextWinsA = winsA;
  let nextWinsB = winsB;
  let nextDmgA = damageDealtA;
  let nextDmgB = damageDealtB;

  if (commitA === 0 && commitB === 0) {
    result = "tie";
  } else if (commitA === 0) {
    // Hand 0 loses immediately.
    result = "b_wins";
    nextWinsB += 1;
    nextDmgB += commitB;
  } else if (commitB === 0) {
    result = "a_wins";
    nextWinsA += 1;
    nextDmgA += commitA;
  } else if (commitA > commitB) {
    result = "a_wins";
    nextWinsA += 1;
    nextDmgA += commitA;
  } else if (commitB > commitA) {
    result = "b_wins";
    nextWinsB += 1;
    nextDmgB += commitB;
  }
  // equal positive commits: spend only, no damage

  const outcome = decideCommitMatchOutcome(
    nextWinsA,
    nextWinsB,
    nextBankA,
    nextBankB,
    nextDmgA,
    nextDmgB
  );

  return {
    result,
    commitA,
    commitB,
    bankA: nextBankA,
    bankB: nextBankB,
    winsA: nextWinsA,
    winsB: nextWinsB,
    damageDealtA: nextDmgA,
    damageDealtB: nextDmgB,
    matchOver: outcome != null,
    outcome,
  };
}

/**
 * Match ends at ROUNDS_TO_WIN life damage, or when a hand bank hits 0.
 * Both lives at 0 (or both banks empty): more damage wins, else draw.
 */
export function decideCommitMatchOutcome(
  winsA: number,
  winsB: number,
  bankA: number,
  bankB: number,
  damageDealtA = 0,
  damageDealtB = 0
): MatchOutcome | null {
  const aKo = winsA >= ROUNDS_TO_WIN;
  const bKo = winsB >= ROUNDS_TO_WIN;

  if (aKo && bKo) {
    if (damageDealtA > damageDealtB) return "a";
    if (damageDealtB > damageDealtA) return "b";
    if (winsA !== winsB) return winsA > winsB ? "a" : "b";
    return "draw";
  }
  if (aKo) return "a";
  if (bKo) return "b";

  const aStuck = bankA < 1;
  const bStuck = bankB < 1;
  // Hand bank 0 → immediate match end (no more forfeiting rounds).
  if (aStuck && bStuck) {
    if (winsA > winsB) return "a";
    if (winsB > winsA) return "b";
    if (damageDealtA > damageDealtB) return "a";
    if (damageDealtB > damageDealtA) return "b";
    return "draw";
  }
  if (aStuck) return "b";
  if (bStuck) return "a";
  return null;
}

/** Victory base multiplier — clearly labeled 勝利報酬 in UI. */
export const VICTORY_BASE_MULT = 1.5 as const;

export type LifePayout = {
  toA: number;
  toB: number;
  /** floor(stake × 1.5) — 勝利報酬. Draw → stake each. */
  baseVictory: number;
  /**
   * floor(stake × max(0, remainingHands − oppLife) / 100)
   * remainingHands = winner bank; oppLife = opp match-life remaining.
   */
  bankBonus: number;
  /** Winner bank points kept (0..100). Draw → 0. */
  bankKept: number;
  /** bankKept / 100. */
  bankRatio: number;
  /** Life seconds not returned from the 2×stake pot (when total &lt; pot). */
  burned: number;
  /** @deprecated alias of bankRatio for older callers */
  efficiency: number;
  /** @deprecated total/stake for display; prefer baseVictory+bankBonus */
  multiplier: number;
};

export type LifePayoutOpts = {
  /** Seat A own stake (house-paid). Defaults to stakeT. */
  stakeA?: number;
  /** Seat B own stake. Defaults to stakeT. */
  stakeB?: number;
  /** Rating mult applied to winner baseVictory (default 1). */
  winPayoutMult?: number;
};

/**
 * House-paid win payout from **winner's own stake** ×1.5×ratingMult + margin bonus.
 * Loser: 0. Draw: each recovers **own** stake. Insurance applied by settle separately.
 */
export function lifePayoutT(
  outcome: MatchOutcome,
  stakeT: number,
  bankA: number,
  bankB: number,
  winsA: number = ROUNDS_TO_WIN,
  winsB: number = 0,
  opts: LifePayoutOpts = {}
): LifePayout {
  const stakeA = Math.max(
    0,
    Math.floor(opts.stakeA != null ? opts.stakeA : stakeT)
  );
  const stakeB = Math.max(
    0,
    Math.floor(opts.stakeB != null ? opts.stakeB : stakeT)
  );
  const winMult = Math.max(0.5, Number(opts.winPayoutMult) || 1);

  if (outcome === "draw") {
    return {
      toA: stakeA,
      toB: stakeB,
      baseVictory: Math.max(stakeA, stakeB),
      bankBonus: 0,
      bankKept: 0,
      bankRatio: 0,
      burned: 0,
      efficiency: 0,
      multiplier: 1,
    };
  }

  const winnerStake = outcome === "a" ? stakeA : stakeB;
  const winnerBank = outcome === "a" ? bankA : bankB;
  const winnerWins = outcome === "a" ? winsA : winsB;
  const bankKept = Math.max(0, Math.min(BANK_START, Math.floor(winnerBank)));
  const oppLife = matchLifeRemaining(winnerWins);
  const margin = Math.max(0, bankKept - oppLife);
  const bankRatio = margin / BANK_START;
  const baseVictory = Math.floor(winnerStake * VICTORY_BASE_MULT * winMult);
  const bankBonus = Math.floor(winnerStake * bankRatio);
  const winnerGets = baseVictory + bankBonus;
  const burned = 0; // house-paid — no shared pot burn
  const multiplier = winnerStake > 0 ? winnerGets / winnerStake : 0;

  if (outcome === "a") {
    return {
      toA: winnerGets,
      toB: 0,
      baseVictory,
      bankBonus,
      bankKept,
      bankRatio,
      burned,
      efficiency: bankRatio,
      multiplier,
    };
  }
  return {
    toA: 0,
    toB: winnerGets,
    baseVictory,
    bankBonus,
    bankKept,
    bankRatio,
    burned,
    efficiency: bankRatio,
    multiplier,
  };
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

/**
 * Hidden skill 0..1 from life stake. 10分≈weak, 30分≈mid, 1時間+≈strong.
 * Never surfaced in UI — opponent always reads as a player.
 */
export function botSkillFromStake(stakeT: number): number {
  const lo = SNATCH_STAKE_PRESETS_T[0];
  const hi = SNATCH_STAKE_PRESETS_T[2];
  return Math.min(1, Math.max(0, (stakeT - lo) / (hi - lo)));
}

export type BotCommitOpts = {
  /**
   * Only **already revealed** past-round commits (public history).
   * Never pass the opponent's live/pending commit for this round.
   */
  lastOppCommit?: number | null;
  lastOwnCommit?: number | null;
  /** Opponent remaining bank (public). */
  oppBank?: number;
  /** Override skill 0..1 (from rating match). */
  skill?: number;
};

/** Per-turn commit deadline (player must lock or auto-commit). */
export const COMMIT_TURN_MS = 20_000 as const;

/**
 * Silent bot commit from the offline self-play Q policy.
 * Stake → skill → softmax temperature (weak explores learned top actions;
 * strong plays near-greedy). Never peeks the live sealed hand.
 */
export function botCommitAmount(
  bank: number,
  myWins: number,
  oppWins: number,
  stakeT: number = SNATCH_STAKE_T,
  opts?: BotCommitOpts
): number {
  const skill =
    opts?.skill != null && Number.isFinite(opts.skill)
      ? Math.min(1, Math.max(0, opts.skill))
      : botSkillFromStake(stakeT);
  const oppBank =
    opts?.oppBank != null && Number.isFinite(opts.oppBank)
      ? Math.max(0, Math.floor(opts.oppBank))
      : BANK_START;
  return sampleLearnedCommit(
    bank,
    myWins,
    oppWins,
    oppBank,
    opts?.lastOppCommit,
    skill
  );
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
  const winsA = ROUNDS_TO_WIN - state.matchLifeA;
  const winsB = ROUNDS_TO_WIN - state.matchLifeB;
  return decideCommitMatchOutcome(
    winsA,
    winsB,
    state.matchLifeA > 0 ? 1 : 0,
    state.matchLifeB > 0 ? 1 : 0,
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
