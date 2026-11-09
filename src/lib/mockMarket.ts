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
};

export const MOCK_DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";

/** Mock base prices in life-seconds per unit. */
export const MOCK_BASE_PRICES: Record<AssetId, number> = {
  STOCKS: 12.5,
  CRYPTO: 48.2,
  REAL_ESTATE: 220,
  AAPL: 18.4,
  TSLA: 22.1,
  NVDA: 31.7,
  GOOGL: 16.8,
  BTC: 96.5,
  ETH: 54.2,
  SOL: 28.9,
  DOGE: 3.4,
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

/** Static leaderboard for mock mode (you sit at rank 4 conceptually). */
export function mockRankings(): RankingRow[] {
  const seed = mockSeedTradeState();
  let portfolio = seed.remainingTimeT;
  for (const id of ASSET_IDS) {
    portfolio += (seed.holdings[id] ?? 0) * MOCK_BASE_PRICES[id];
  }
  return [
    {
      rank: 1,
      userId: "00000000-0000-4000-8000-0000000000a1",
      displayName: "Hourglass Queen",
      totalAssetsT: 512_000,
      rankChange: 1,
      title: "時間王",
      wastedT: 86_400,
    },
    {
      rank: 2,
      userId: "00000000-0000-4000-8000-0000000000a2",
      displayName: "Bleed Rate",
      totalAssetsT: 401_200,
      rankChange: -1,
      title: "浪費家",
      wastedT: 14_400,
    },
    {
      rank: 3,
      userId: "00000000-0000-4000-8000-0000000000a3",
      displayName: "Second Thief",
      totalAssetsT: 288_640,
      rankChange: 2,
      title: "時間泥棒",
      wastedT: 7_200,
    },
    {
      rank: 4,
      userId: MOCK_DEMO_USER_ID,
      displayName: "You (demo)",
      totalAssetsT: Math.floor(portfolio),
      rankChange: 0,
      // Client overlays equipped title + wasted for "you".
      title: null,
      wastedT: 0,
    },
    {
      rank: 5,
      userId: "00000000-0000-4000-8000-0000000000a5",
      displayName: "Last Tick",
      totalAssetsT: 41_000,
      rankChange: -2,
      title: null,
      wastedT: 600,
    },
  ];
}

/** One soft GBM tick per asset (same presets as the ranking batch). */
export function tickMockPrices(
  prices: MarketPriceRow[],
  now: Date = new Date(),
  random: () => number = Math.random
): MarketPriceRow[] {
  const updatedAt = now.toISOString();
  return prices.map((row) => {
    const preset = GBM_PRESETS[row.assetId];
    const next = gbmStep({
      price: row.priceInT,
      ...preset,
      // Soften mock UI ticks vs the 30-min batch: shrink σ locally.
      sigma: preset.sigma * 0.15,
      dt: 1,
      random,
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
