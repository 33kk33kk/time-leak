/**
 * Pure buy / sell math mirroring sql/05_trade_assets.sql.
 * Used by the mock trade API and client-side mock fallback.
 * Production must call the Postgres RPCs for atomicity.
 */

export const ASSET_IDS = ["STOCKS", "CRYPTO", "REAL_ESTATE"] as const;
export type AssetId = (typeof ASSET_IDS)[number];

export function isAssetId(value: string): value is AssetId {
  return (ASSET_IDS as readonly string[]).includes(value);
}

/** Buy cost in integer T — ceil(amount × price). */
export function buyCostT(amount: number, priceInT: number): number {
  if (!(amount > 0) || !(priceInT >= 0)) {
    throw new RangeError("buyCostT: amount > 0 and price ≥ 0 required");
  }
  return Math.ceil(amount * priceInT);
}

/** Sell proceeds in integer T — floor(amount × price). */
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
      `insufficient life: need ${cost} T, have ${state.remainingTimeT} T`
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
