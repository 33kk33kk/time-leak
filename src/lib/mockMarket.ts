/**
 * Deterministic mock market seed for local / no-Supabase sketches.
 * Prices can be GBM-ticked client-side; rankings are static demo rows.
 */

import { GBM_PRESETS, gbmStep } from "@/lib/gbm";
import {
  ASSET_IDS,
  type AssetId,
  type TradeState,
} from "@/lib/tradeAssets";

export type MarketPriceRow = {
  assetId: AssetId;
  priceInT: number;
  updatedAt: string;
};

export type RankingRow = {
  rank: number;
  userId: string;
  displayName: string;
  totalAssetsT: number;
  rankChange: number;
  /** Prestige title label (already localized or proper name). */
  title?: string | null;
  /** Lifetime wasted life-seconds. */
  wastedT?: number;
  /** Snatch board: Elo rating (primary sort). */
  snatchRating?: number;
  /** Snatch board: best win streak (secondary sort / display). */
  bestStreak?: number;
};

export const MOCK_DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";

/** Mock base prices in life-seconds per unit. */
export const MOCK_BASE_PRICES: Record<AssetId, number> = {
  STOCKS: 12.5,
  AAPL: 18.4,
  TSLA: 22.1,
  NVDA: 31.7,
  GOOGL: 16.8,
  AMZN: 17.2,
  META: 19.6,
  MSFT: 21.3,
  CRYPTO: 48.2,
  BTC: 96.5,
  ETH: 54.2,
  SOL: 28.9,
  DOGE: 3.4,
  XRP: 8.7,
  ADA: 6.2,
  AVAX: 14.8,
  REAL_ESTATE: 220,
  RE_TOKYO: 186,
  RE_OSAKA: 142,
  RE_OFFICE: 168,
  RE_MALL: 124,
  RE_LOGIS: 158,
};

export function emptyHoldings(): Record<AssetId, number> {
  return Object.fromEntries(ASSET_IDS.map((id) => [id, 0])) as Record<
    AssetId,
    number
  >;
}

export function mockSeedPrices(now: Date = new Date()): MarketPriceRow[] {
  const updatedAt = now.toISOString();
  return ASSET_IDS.map((assetId) => ({
    assetId,
    priceInT: MOCK_BASE_PRICES[assetId],
    updatedAt,
  }));
}

export function mockSeedTradeState(): TradeState {
  return {
    remainingTimeT: 86_400,
    isDead: false,
    holdings: {
      ...emptyHoldings(),
      STOCKS: 10,
      CRYPTO: 2,
      AAPL: 3,
      BTC: 1,
    },
  };
}

const MOCK_NAMES = [
  "Hourglass Queen",
  "Bleed Rate",
  "Second Thief",
  "Last Tick",
  "Chronos Fox",
  "砂時計",
  "秒針の狼",
  "Night Drain",
  "Vault Pulse",
  "赤砂",
  "Tick Baron",
  "寿命屋",
  "Glass Debt",
  "Midnight Yield",
  "影の利息",
] as const;

const MOCK_TITLES = ["時間王", "秒の貴族", "時間泥棒", "砂の侯爵", null] as const;

function mockName(i: number): string {
  return MOCK_NAMES[i % MOCK_NAMES.length] + (i >= MOCK_NAMES.length ? ` ${i}` : "");
}

function mockTitle(i: number): string | null {
  return MOCK_TITLES[i % MOCK_TITLES.length] ?? null;
}

/** Top-100 総資産 leaderboard (you near top by default). */
export function mockRankings(youAssetsT?: number): RankingRow[] {
  const seed = mockSeedTradeState();
  let portfolio = seed.remainingTimeT;
  for (const id of ASSET_IDS) {
    portfolio += (seed.holdings[id] ?? 0) * MOCK_BASE_PRICES[id];
  }
  const youValue = Math.floor(
    youAssetsT != null && Number.isFinite(youAssetsT) ? youAssetsT : portfolio
  );

  const others: RankingRow[] = [];
  for (let i = 0; i < 99; i++) {
    const rankHint = i + 1;
    // Spread wealth above/below the demo player.
    const totalAssetsT = Math.max(
      3_600,
      Math.floor(620_000 - i * 5_450 + ((i * 97) % 3_100))
    );
    others.push({
      rank: 0,
      userId: `00000000-0000-4000-8000-${(0xa100 + i).toString(16).padStart(12, "0")}`,
      displayName: mockName(i),
      totalAssetsT,
      rankChange: ((i * 3) % 7) - 3,
      title: mockTitle(i),
    });
    void rankHint;
  }

  const youRow: RankingRow = {
    rank: 0,
    userId: MOCK_DEMO_USER_ID,
    displayName: "自分",
    totalAssetsT: youValue,
    rankChange: 0,
    title: null,
  };

  const merged = [...others, youRow].sort((a, b) => {
    if (b.totalAssetsT !== a.totalAssetsT) return b.totalAssetsT - a.totalAssetsT;
    return a.userId.localeCompare(b.userId);
  });
  return merged.slice(0, 100).map((row, idx) => ({ ...row, rank: idx + 1 }));
}

export type SnatchRankYou = {
  rating: number;
  bestStreak: number;
  /** Kept for outside-top heuristic / legacy display. */
  winningsT?: number;
};

/** Top-100 Time Snatch leaderboard — primary Elo, secondary best streak. */
export function mockSnatchRankings(you: SnatchRankYou | number = 0): RankingRow[] {
  const youRating =
    typeof you === "number"
      ? 1000
      : Math.max(100, Math.floor(you.rating) || 1000);
  const youStreak =
    typeof you === "number"
      ? 0
      : Math.max(0, Math.floor(you.bestStreak) || 0);
  const youWinnings =
    typeof you === "number" ? you : Math.floor(you.winningsT ?? 0);

  const others: RankingRow[] = [];
  for (let i = 0; i < 99; i++) {
    const snatchRating = Math.max(
      100,
      Math.floor(1480 - i * 8 + ((i * 37) % 11))
    );
    const bestStreak = Math.max(0, Math.floor(18 - i * 0.15 + ((i * 7) % 5)));
    const totalAssetsT = Math.max(
      -18_000,
      Math.floor(96_000 - i * 1_150 + ((i * 53) % 900))
    );
    others.push({
      rank: 0,
      userId: `00000000-0000-4000-8000-${(0xb100 + i).toString(16).padStart(12, "0")}`,
      displayName: mockName(i + 3),
      totalAssetsT,
      snatchRating,
      bestStreak,
      rankChange: ((i * 5) % 7) - 3,
      title: mockTitle(i + 1),
    });
  }
  const youRow: RankingRow = {
    rank: 0,
    userId: MOCK_DEMO_USER_ID,
    displayName: "自分",
    totalAssetsT: youWinnings,
    snatchRating: youRating,
    bestStreak: youStreak,
    rankChange: 0,
    title: null,
  };
  const merged = [...others, youRow].sort((a, b) => {
    const ra = a.snatchRating ?? 0;
    const rb = b.snatchRating ?? 0;
    if (rb !== ra) return rb - ra;
    const sa = a.bestStreak ?? 0;
    const sb = b.bestStreak ?? 0;
    if (sb !== sa) return sb - sa;
    return a.userId.localeCompare(b.userId);
  });
  return merged.slice(0, 100).map((row, idx) => ({ ...row, rank: idx + 1 }));
}

/** Your absolute snatch rank when outside the published top-100 board. */
export function mockSnatchOutsideTop100(
  you: SnatchRankYou | number
): RankingRow | null {
  const youRating =
    typeof you === "number"
      ? 1000
      : Math.max(100, Math.floor(you.rating) || 1000);
  const youStreak =
    typeof you === "number"
      ? 0
      : Math.max(0, Math.floor(you.bestStreak) || 0);
  const youWinnings =
    typeof you === "number" ? you : Math.floor(you.winningsT ?? 0);
  // Demo: very low rating places beyond 100.
  if (youRating >= 700) return null;
  return {
    rank: 128,
    userId: MOCK_DEMO_USER_ID,
    displayName: "自分",
    totalAssetsT: youWinnings,
    snatchRating: youRating,
    bestStreak: youStreak,
    rankChange: -4,
    title: null,
  };
}

export type TickMockOpts = {
  /** Wall-time scale for this tick (時を削る契約 → 2). */
  dtMult?: number;
  /** 未来の目: force a strong signed move on one asset. */
  tip?: { assetId: string; direction: 1 | -1; z?: number } | null;
};

/** One soft GBM tick per asset (same presets as the ranking batch). */
export function tickMockPrices(
  prices: MarketPriceRow[],
  now: Date = new Date(),
  random: () => number = Math.random,
  opts: TickMockOpts = {}
): MarketPriceRow[] {
  const updatedAt = now.toISOString();
  const dtMult = Math.max(0.25, Number(opts.dtMult) || 1);
  return prices.map((row) => {
    const preset = GBM_PRESETS[row.assetId];
    const tipped =
      opts.tip &&
      opts.tip.assetId === row.assetId &&
      (opts.tip.direction === 1 || opts.tip.direction === -1);
    const z = tipped
      ? opts.tip!.direction * Math.max(1.6, Math.abs(opts.tip!.z ?? 2.35))
      : undefined;
    const next = gbmStep({
      price: row.priceInT,
      ...preset,
      // Soften mock UI ticks vs the 30-min batch: shrink σ locally.
      sigma: preset.sigma * 0.15,
      dt: dtMult,
      random,
      z,
    });
    return { assetId: row.assetId, priceInT: next, updatedAt };
  });
}

export function holdingsRecord(
  rows: { assetId: string; amount: number }[]
): Record<AssetId, number> {
  const out = emptyHoldings();
  for (const row of rows) {
    if ((ASSET_IDS as readonly string[]).includes(row.assetId)) {
      out[row.assetId as AssetId] = Number(row.amount) || 0;
    }
  }
  return out;
}
