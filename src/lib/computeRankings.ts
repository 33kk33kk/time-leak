/**
 * Pure total-asset ranking + rank_change for TIME LEAK.
 * Unit-testable: no I/O. Mirrors what the Edge Function writes to asset_rankings.
 *
 * total_assets_t =
 *   remaining_time_t  (cash life balance; use current DB values, or
 *                      conceptually post life-drain — caller decides)
 *   + Σ (user_assets.amount × market_prices.price_in_t)
 *
 * Ranking: descending total_assets_t; ties broken by user_id ascending
 * (stable, deterministic).
 *
 * rank_change = previousRank − newRank
 *   positive → moved up the board
 *   negative → dropped
 *   0        → unchanged (or no previous rank → treated as 0 change)
 */

export type ProfileRow = {
  userId: string;
  /** Remaining life / cash T. Dead users still rank on holdings + 0 life. */
  remainingTimeT: number;
};

export type HoldingRow = {
  userId: string;
  assetId: string;
  amount: number;
};

export type PriceRow = {
  assetId: string;
  priceInT: number;
};

export type PreviousRankRow = {
  userId: string;
  rank: number;
};

export type RankingRow = {
  rank: number;
  userId: string;
  totalAssetsT: number;
  rankChange: number;
  updatedAt: string; // ISO timestamptz
};

export type ComputeRankingsInput = {
  profiles: ProfileRow[];
  holdings: HoldingRow[];
  prices: PriceRow[];
  previousRanks?: PreviousRankRow[];
  /** Defaults to new Date(). */
  now?: Date;
};

function priceMap(prices: PriceRow[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of prices) {
    const v = Number(p.priceInT);
    m.set(p.assetId, Number.isFinite(v) && v >= 0 ? v : 0);
  }
  return m;
}

/**
 * Portfolio value in T for one user: Σ amount × price.
 * Missing prices count as 0.
 */
export function portfolioValueT(
  userId: string,
  holdings: HoldingRow[],
  prices: Map<string, number>
): number {
  let sum = 0;
  for (const h of holdings) {
    if (h.userId !== userId) continue;
    const px = prices.get(h.assetId) ?? 0;
    const amt = Number(h.amount);
    if (!Number.isFinite(amt) || amt <= 0 || !Number.isFinite(px)) continue;
    sum += amt * px;
  }
  return sum;
}

/**
 * Floor to non-negative bigint-compatible integer (matches schema bigint).
 */
export function toTotalAssetsT(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.floor(raw);
}

/**
 * Build the full ranked board and rewrite-ready rows.
 */
export function computeRankings(input: ComputeRankingsInput): RankingRow[] {
  const nowIso = (input.now ?? new Date()).toISOString();
  const prices = priceMap(input.prices);
  const prev = new Map<string, number>();
  for (const r of input.previousRanks ?? []) {
    prev.set(r.userId, r.rank);
  }

  // Aggregate holdings once per user for O(H + P) rather than O(P·H).
  const holdingsByUser = new Map<string, number>();
  for (const h of input.holdings) {
    const px = prices.get(h.assetId) ?? 0;
    const amt = Number(h.amount);
    if (!Number.isFinite(amt) || amt <= 0 || !Number.isFinite(px)) continue;
    const add = amt * px;
    holdingsByUser.set(h.userId, (holdingsByUser.get(h.userId) ?? 0) + add);
  }

  type Scored = { userId: string; totalAssetsT: number };
  const scored: Scored[] = input.profiles.map((p) => {
    const life = Math.max(0, Math.floor(Number(p.remainingTimeT) || 0));
    const book = holdingsByUser.get(p.userId) ?? 0;
    return {
      userId: p.userId,
      totalAssetsT: toTotalAssetsT(life + book),
    };
  });

  scored.sort((a, b) => {
    if (b.totalAssetsT !== a.totalAssetsT) {
      return b.totalAssetsT - a.totalAssetsT;
    }
    return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
  });

  return scored.map((row, i) => {
    const rank = i + 1;
    const previousRank = prev.get(row.userId);
    const rankChange =
      previousRank === undefined ? 0 : previousRank - rank;
    return {
      rank,
      userId: row.userId,
      totalAssetsT: row.totalAssetsT,
      rankChange,
      updatedAt: nowIso,
    };
  });
}

export default computeRankings;
