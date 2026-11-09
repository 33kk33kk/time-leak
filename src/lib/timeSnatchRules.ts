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
 * Life payout on duel win (stakes already locked):
 *   勝利報酬 baseVictory = floor(stakeT × 1.5)
 *   残せた持ち点ボーナス bankBonus = floor(stakeT × winnerBank/100)
 *     → 100 left: +1× stake bonus; 0 left: +0
 *   total = baseVictory + bankBonus  (shown as two lines in result UI)
 *   Loser receives 0 (stake already spent). Draw → each recovers stakeT.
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

/** Victory base multiplier — clearly labeled 勝利報酬 in UI. */
export const VICTORY_BASE_MULT = 1.5 as const;

export type LifePayout = {
  toA: number;
  toB: number;
  /** floor(stake × 1.5) — 勝利報酬. Draw → stake each. */
  baseVictory: number;
  /** floor(stake × winnerBank/100) — 残せた持ち点ボーナス. */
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

/**
 * Win payout = 勝利報酬 (stake×1.5) + 残せた持ち点ボーナス (stake×bankKept/100).
 * Loser: 0. Draw: each stakeT back.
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
      baseVictory: stake,
      bankBonus: 0,
      bankKept: 0,
      bankRatio: 0,
      burned: 0,
      efficiency: 0,
      multiplier: 1,
    };
  }

  const winnerBank = outcome === "a" ? bankA : bankB;
  const bankKept = Math.max(0, Math.min(BANK_START, Math.floor(winnerBank)));
  const bankRatio = bankKept / BANK_START;
  const baseVictory = Math.floor(stake * VICTORY_BASE_MULT);
  const bankBonus = Math.floor(stake * bankRatio);
  const winnerGets = baseVictory + bankBonus;
  const burned = Math.max(0, pot - winnerGets);
  const multiplier = stake > 0 ? winnerGets / stake : 0;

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
};

/**
 * Stake-scaled bot under incomplete information.
 * Chooses without knowing the opponent's current commit — strength is
 * better heuristics from scoreboard / banks / revealed history / stake,
 * never peeking at the live hand.
 */
export function botCommitAmount(
  bank: number,
  myWins: number,
  oppWins: number,
  stakeT: number = SNATCH_STAKE_T,
  opts?: BotCommitOpts
): number {
  if (bank < 1) return 0;
  if (bank === 1) return 1;

  const skill = botSkillFromStake(stakeT);
  const behind = myWins < oppWins;
  const ahead = myWins > oppWins;
  const mustWin = behind && myWins === ROUNDS_TO_WIN - 1;
  const matchPoint = myWins === ROUNDS_TO_WIN - 1;
  const roll = Math.random();

  // History-only psychology: if they opened large last reveal, expect
  // another medium+ press — still a guess, not a peek.
  const lastOpp =
    opts?.lastOppCommit != null && opts.lastOppCommit > 0
      ? opts.lastOppCommit
      : null;
  const lastOwn =
    opts?.lastOwnCommit != null && opts.lastOwnCommit > 0
      ? opts.lastOwnCommit
      : null;

  if (skill >= 0.35 && lastOpp != null) {
    // Mix toward "mirror last public open ± noise" without exact overbid.
    const guess =
      lastOpp * (0.75 + Math.random() * 0.5) +
      (lastOwn != null ? (lastOwn - lastOpp) * 0.15 * skill : 0);
    const sized = clampCommit(Math.max(1, Math.round(guess)), bank);
    if (behind || mustWin) {
      if (roll < 0.35 + skill * 0.35) {
        return clampCommit(
          Math.min(bank, sized + Math.ceil(2 + skill * 4)),
          bank
        );
      }
    } else if (ahead && roll < 0.25 + skill * 0.25) {
      // Conserve when leading — still independent of live opp amount.
      return clampCommit(
        Math.max(1, Math.floor(sized * (0.35 + Math.random() * 0.25))),
        bank
      );
    } else if (roll < 0.4 + skill * 0.25) {
      return sized;
    }
  }

  // Match-point pressure from scoreboard only.
  if (mustWin && roll < 0.3 + skill * 0.4) {
    return clampCommit(
      Math.ceil(bank * (0.55 + skill * 0.25 + Math.random() * 0.2)),
      bank
    );
  }

  if (matchPoint && ahead && roll < 0.2 + skill * 0.25) {
    // Close out carefully when one win away and leading.
    return clampCommit(
      Math.max(1, Math.floor(bank * (0.2 + skill * 0.15 + Math.random() * 0.2))),
      bank
    );
  }

  if (behind && roll < 0.18 + skill * 0.4) {
    return clampCommit(
      Math.ceil(bank * (0.4 + skill * 0.3 + Math.random() * 0.25)),
      bank
    );
  }

  // Random all-in fades as skill rises (noise, not omniscience).
  if (roll < 0.12 * (1 - skill * 0.8)) {
    return clampCommit(bank, bank);
  }

  // Sandbag mostly on weak tables.
  if (roll < 0.28 * (1 - skill * 0.85)) {
    return 1;
  }

  const lo = 0.12 + skill * 0.16;
  const span = 0.32 + skill * 0.26;
  const mid = Math.max(1, Math.floor(bank * (lo + Math.random() * span)));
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
