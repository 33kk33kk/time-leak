/**
 * Snatch player rating (Elo-like) + near-rate match helpers.
 * Client localStorage for mock; never zero-sum between players (house pays).
 */

import { appendSnatchMatchHistory } from "@/lib/snatchMatchHistory";

export const SNATCH_RATING_KEY = "time-leak.snatchRating.v1";
export const SNATCH_RATING_DEFAULT = 1000;
export const SNATCH_RATING_K = 32;
/** Matchmaking band around your rating for bots / nearby players. */
export const SNATCH_RATING_MATCH_BAND = 80;
/** Max |Δrating| used for payout / loss scaling. */
export const SNATCH_RATING_PAYOUT_SPAN = 400;

export type SnatchRatingState = {
  rating: number;
  matches: number;
  wins: number;
  losses: number;
  draws: number;
};

const DEFAULT: SnatchRatingState = {
  rating: SNATCH_RATING_DEFAULT,
  matches: 0,
  wins: 0,
  losses: 0,
  draws: 0,
};

function clampRating(n: number): number {
  return Math.max(100, Math.min(3000, Math.round(n)));
}

export function readSnatchRating(): SnatchRatingState {
  if (typeof window === "undefined") return { ...DEFAULT };
  try {
    const raw = window.localStorage.getItem(SNATCH_RATING_KEY);
    if (!raw) return { ...DEFAULT };
    const o = JSON.parse(raw) as Partial<SnatchRatingState>;
    return {
      rating: clampRating(Number(o.rating) || SNATCH_RATING_DEFAULT),
      matches: Math.max(0, Math.floor(Number(o.matches) || 0)),
      wins: Math.max(0, Math.floor(Number(o.wins) || 0)),
      losses: Math.max(0, Math.floor(Number(o.losses) || 0)),
      draws: Math.max(0, Math.floor(Number(o.draws) || 0)),
    };
  } catch {
    return { ...DEFAULT };
  }
}

export function writeSnatchRating(state: SnatchRatingState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SNATCH_RATING_KEY, JSON.stringify(state));
  } catch {
    /* */
  }
}

export function expectedScore(myRating: number, oppRating: number): number {
  return 1 / (1 + Math.pow(10, (oppRating - myRating) / 400));
}

export function nextRating(
  myRating: number,
  oppRating: number,
  score: 0 | 0.5 | 1
): number {
  const exp = expectedScore(myRating, oppRating);
  return clampRating(myRating + SNATCH_RATING_K * (score - exp));
}

export function applySnatchRatingResult(
  oppRating: number,
  outcome: "win" | "lose" | "draw"
): SnatchRatingState {
  const cur = readSnatchRating();
  const score: 0 | 0.5 | 1 =
    outcome === "win" ? 1 : outcome === "draw" ? 0.5 : 0;
  const rating = nextRating(cur.rating, oppRating, score);
  const next: SnatchRatingState = {
    rating,
    matches: cur.matches + 1,
    wins: cur.wins + (outcome === "win" ? 1 : 0),
    losses: cur.losses + (outcome === "lose" ? 1 : 0),
    draws: cur.draws + (outcome === "draw" ? 1 : 0),
  };
  writeSnatchRating(next);
  appendSnatchMatchHistory({
    outcome,
    ratingBefore: cur.rating,
    ratingAfter: rating,
  });
  return next;
}

/** Bot / peer rating near yours. */
export function sampleNearRating(
  myRating: number,
  random: () => number = Math.random
): number {
  const jitter = (random() * 2 - 1) * SNATCH_RATING_MATCH_BAND;
  return clampRating(myRating + jitter);
}

/**
 * Win payout scale from rating gap.
 * Beat higher rating → up to ~1.4×; beat lower → down to ~0.65×.
 */
export function ratingWinPayoutMult(
  myRating: number,
  oppRating: number
): number {
  const t = Math.max(
    -1,
    Math.min(1, (oppRating - myRating) / SNATCH_RATING_PAYOUT_SPAN)
  );
  return 1 + 0.4 * t;
}

/**
 * Extra loss fraction of own stake when you lose to a lower-rated opponent.
 * Lose to much weaker → up to +25% extra life burned (house tax).
 * Lose to stronger → 0 extra.
 */
export function ratingUpsetLossFraction(
  myRating: number,
  oppRating: number
): number {
  if (oppRating >= myRating) return 0;
  const t = Math.min(1, (myRating - oppRating) / SNATCH_RATING_PAYOUT_SPAN);
  return 0.25 * t;
}

/** Map rating gap → bot skill 0..1 for commit policy. */
export function botSkillFromRating(
  myRating: number,
  botRating: number
): number {
  const t = (botRating - (myRating - SNATCH_RATING_MATCH_BAND)) /
    (SNATCH_RATING_MATCH_BAND * 2);
  return Math.min(1, Math.max(0.15, t));
}
