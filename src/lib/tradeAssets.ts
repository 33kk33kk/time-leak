/**
 * Pure buy / sell math mirroring sql/05_trade_assets.sql (+ expanded tickers).
 * Used by the mock trade API and client-side mock fallback.
 * Production must call the Postgres RPCs for atomicity.
 */

/** Index classes + named stock / crypto / real-estate tickers. */
export const ASSET_IDS = [
  // Stocks (~8)
  "STOCKS",
  "AAPL",
  "TSLA",
  "NVDA",
  "GOOGL",
  "AMZN",
  "META",
  "MSFT",
  // Crypto (~8)
  "CRYPTO",
  "BTC",
  "ETH",
  "SOL",
  "DOGE",
  "XRP",
  "ADA",
  "AVAX",
  // Real estate (~6)
  "REAL_ESTATE",
  "RE_TOKYO",
  "RE_OSAKA",
  "RE_OFFICE",
  "RE_MALL",
  "RE_LOGIS",
] as const;

export type AssetId = (typeof ASSET_IDS)[number];

export type AssetKind = "index" | "stock" | "crypto" | "real_estate";

export const ASSET_META: Record<
  AssetId,
  { kind: AssetKind; symbol: string }
> = {
  STOCKS: { kind: "index", symbol: "STOCKS" },
  AAPL: { kind: "stock", symbol: "AAPL" },
  TSLA: { kind: "stock", symbol: "TSLA" },
  NVDA: { kind: "stock", symbol: "NVDA" },
  GOOGL: { kind: "stock", symbol: "GOOGL" },
  AMZN: { kind: "stock", symbol: "AMZN" },
  META: { kind: "stock", symbol: "META" },
  MSFT: { kind: "stock", symbol: "MSFT" },
  CRYPTO: { kind: "index", symbol: "CRYPTO" },
  BTC: { kind: "crypto", symbol: "BTC" },
  ETH: { kind: "crypto", symbol: "ETH" },
  SOL: { kind: "crypto", symbol: "SOL" },
  DOGE: { kind: "crypto", symbol: "DOGE" },
  XRP: { kind: "crypto", symbol: "XRP" },
  ADA: { kind: "crypto", symbol: "ADA" },
  AVAX: { kind: "crypto", symbol: "AVAX" },
  REAL_ESTATE: { kind: "real_estate", symbol: "RE" },
  RE_TOKYO: { kind: "real_estate", symbol: "TYO" },
  RE_OSAKA: { kind: "real_estate", symbol: "OSA" },
  RE_OFFICE: { kind: "real_estate", symbol: "OFF" },
  RE_MALL: { kind: "real_estate", symbol: "MALL" },
  RE_LOGIS: { kind: "real_estate", symbol: "LOG" },
};

export function isAssetId(value: string): value is AssetId {
  return (ASSET_IDS as readonly string[]).includes(value);
}

/**
 * Buys must leave at least this many life-seconds (1 hour).
 * Max spendable cash for a buy = remainingTimeT − MIN_LIFE_AFTER_BUY_T.
 */
export const MIN_LIFE_AFTER_BUY_T = 3600;

/** Integer life-seconds that may be spent on a buy without breaching the 1h floor. */
export function maxBuySpendableT(remainingTimeT: number): number {
  return Math.max(0, Math.floor(remainingTimeT) - MIN_LIFE_AFTER_BUY_T);
}

/** Largest buy amount (units) affordable under the 1h life floor. */
export function maxBuyAmount(remainingTimeT: number, priceInT: number): number {
  if (!(priceInT > 0)) return 0;
  const spendable = maxBuySpendableT(remainingTimeT);
  if (spendable <= 0) return 0;
  // ceil(amount × price) ≤ spendable → amount ≤ spendable / price
  return Math.floor((spendable / priceInT) * 1e8) / 1e8;
}

/** Buy cost in integer life-seconds — ceil(amount × price). */
export function buyCostT(amount: number, priceInT: number): number {
  if (!(amount > 0) || !(priceInT >= 0)) {
    throw new RangeError("buyCostT: amount > 0 and price ≥ 0 required");
  }
  return Math.ceil(amount * priceInT);
}

/** Sell proceeds in integer life-seconds — floor(amount × price). */
export function sellProceedsT(amount: number, priceInT: number): number {
  if (!(amount > 0) || !(priceInT >= 0)) {
    throw new RangeError("sellProceedsT: amount > 0 and price ≥ 0 required");
  }
  return Math.floor(amount * priceInT);
}

export type TradeState = {
  remainingTimeT: number;
  isDead: boolean;
  holdings: Record<AssetId, number>;
};

export type TradeOk = TradeState & {
  assetId: AssetId;
  amount: number;
  priceInT: number;
  deltaT: number;
};

export function applyBuy(
  state: TradeState,
  assetId: AssetId,
  amount: number,
  priceInT: number
): TradeOk {
  if (state.isDead || state.remainingTimeT <= 0) {
    throw new Error("cannot trade while dead");
  }
  const cost = buyCostT(amount, priceInT);
  if (cost <= 0) throw new Error("trade cost must be > 0");
  const spendable = maxBuySpendableT(state.remainingTimeT);
  if (cost > spendable) {
    throw new Error("BUY_LIFE_FLOOR");
  }
  const remainingTimeT = state.remainingTimeT - cost;
  const nextHeld = (state.holdings[assetId] ?? 0) + amount;
  return {
    remainingTimeT,
    isDead: remainingTimeT <= 0,
    holdings: { ...state.holdings, [assetId]: nextHeld },
    assetId,
    amount: nextHeld,
    priceInT,
    deltaT: -cost,
  };
}

export function applySell(
  state: TradeState,
  assetId: AssetId,
  amount: number,
  priceInT: number
): TradeOk {
  if (state.isDead) {
    throw new Error("cannot trade while dead");
  }
  const held = state.holdings[assetId] ?? 0;
  if (held < amount) {
    throw new Error(`insufficient holdings for ${assetId}`);
  }
  const proceeds = sellProceedsT(amount, priceInT);
  const remainingTimeT = state.remainingTimeT + proceeds;
  const nextHeld = held - amount;
  return {
    remainingTimeT,
    isDead: false,
    holdings: { ...state.holdings, [assetId]: nextHeld },
    assetId,
    amount: nextHeld,
    priceInT,
    deltaT: proceeds,
  };
}
