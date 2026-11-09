/**
 * Pure buy / sell math mirroring sql/05_trade_assets.sql (+ expanded tickers).
 * Used by the mock trade API and client-side mock fallback.
 * Production must call the Postgres RPCs for atomicity.
 */

/** Index classes + named stock / crypto tickers. */
export const ASSET_IDS = [
  "STOCKS",
  "CRYPTO",
  "REAL_ESTATE",
  "AAPL",
  "TSLA",
  "NVDA",
  "GOOGL",
  "BTC",
  "ETH",
  "SOL",
  "DOGE",
] as const;

export type AssetId = (typeof ASSET_IDS)[number];

export type AssetKind = "index" | "stock" | "crypto" | "real_estate";

export const ASSET_META: Record<
  AssetId,
  { kind: AssetKind; symbol: string }
> = {
  STOCKS: { kind: "index", symbol: "STOCKS" },
  CRYPTO: { kind: "index", symbol: "CRYPTO" },
  REAL_ESTATE: { kind: "real_estate", symbol: "RE" },
  AAPL: { kind: "stock", symbol: "AAPL" },
  TSLA: { kind: "stock", symbol: "TSLA" },
  NVDA: { kind: "stock", symbol: "NVDA" },
  GOOGL: { kind: "stock", symbol: "GOOGL" },
  BTC: { kind: "crypto", symbol: "BTC" },
  ETH: { kind: "crypto", symbol: "ETH" },
  SOL: { kind: "crypto", symbol: "SOL" },
  DOGE: { kind: "crypto", symbol: "DOGE" },
};

export function isAssetId(value: string): value is AssetId {
  return (ASSET_IDS as readonly string[]).includes(value);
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
  if (state.remainingTimeT < cost) {
    throw new Error(
      `insufficient life: need ${cost}s, have ${state.remainingTimeT}s`
    );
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
