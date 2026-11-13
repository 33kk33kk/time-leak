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

/** Display symbols — near-miss spellings (not real tickers). */
export const ASSET_META: Record<
  AssetId,
  { kind: AssetKind; symbol: string }
> = {
  STOCKS: { kind: "index", symbol: "STOK" },
  AAPL: { kind: "stock", symbol: "APPL" },
  TSLA: { kind: "stock", symbol: "TSLL" },
  NVDA: { kind: "stock", symbol: "NVDIA" },
  GOOGL: { kind: "stock", symbol: "GOODL" },
  AMZN: { kind: "stock", symbol: "AMZNN" },
  META: { kind: "stock", symbol: "METTA" },
  MSFT: { kind: "stock", symbol: "MSFTX" },
  CRYPTO: { kind: "index", symbol: "CRYP" },
  BTC: { kind: "crypto", symbol: "BTCY" },
  ETH: { kind: "crypto", symbol: "ETHM" },
  SOL: { kind: "crypto", symbol: "SOLN" },
  DOGE: { kind: "crypto", symbol: "DOGX" },
  XRP: { kind: "crypto", symbol: "XRQ" },
  ADA: { kind: "crypto", symbol: "ADX" },
  AVAX: { kind: "crypto", symbol: "AVAQ" },
  REAL_ESTATE: { kind: "real_estate", symbol: "REX" },
  RE_TOKYO: { kind: "real_estate", symbol: "TYOX" },
  RE_OSAKA: { kind: "real_estate", symbol: "OSAX" },
  RE_OFFICE: { kind: "real_estate", symbol: "OFFX" },
  RE_MALL: { kind: "real_estate", symbol: "MALX" },
  RE_LOGIS: { kind: "real_estate", symbol: "LOGX" },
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

/** Largest whole-unit buy amount affordable under the 1h life floor. */
export function maxBuyAmount(remainingTimeT: number, priceInT: number): number {
  if (!(priceInT > 0)) return 0;
  const spendable = maxBuySpendableT(remainingTimeT);
  if (spendable <= 0) return 0;
  // Integer lots only — ceil(amount × price) ≤ spendable → amount ≤ spendable / price
  return Math.floor(spendable / priceInT);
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
