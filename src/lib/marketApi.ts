/**
 * Shared request/response shapes for /api/market and /api/trade.
 */

import type { MarketPriceRow, RankingRow } from "@/lib/mockMarket";
import type { AssetId } from "@/lib/tradeAssets";

export type MarketResponse = {
  mode: "mock" | "live";
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
  prices: MarketPriceRow[];
  holdings: { assetId: AssetId; amount: number }[];
  rankings: RankingRow[];
  snatchRankings?: RankingRow[];
  playerId?: string;
  displayName?: string;
  tradeNote: string;
};

export type TradeRequestBody = {
  side: "buy" | "sell";
  assetId: string;
  amount: number;
  mockState?: {
    remainingTimeT: number;
    isDead: boolean;
    holdings: Partial<Record<AssetId, number>>;
    priceInT: number;
  };
};

export type TradeResponse = {
  mode: "mock" | "live";
  remainingTimeT: number;
  isDead: boolean;
  assetId: AssetId;
  amount: number;
  priceInT: number;
  deltaT: number;
  holdings: { assetId: AssetId; amount: number }[];
  note: string;
};
