/**
 * Durable player stats for Home hub: start time, cost basis, snatch record,
 * realized invest PnL, and dividend clock.
 */

import {
  ASSET_IDS,
  ASSET_META,
  type AssetId,
  type AssetKind,
} from "@/lib/tradeAssets";
import { clearInvestTax } from "@/lib/investTax";

export const PLAYER_START_KEY = "time-leak.startedAtEpochMs";
export const PLAYER_COST_BASIS_KEY = "time-leak.costBasis";
export const PLAYER_REALIZED_PNL_KEY = "time-leak.realizedPnlT";
export const PLAYER_SNATCH_STATS_KEY = "time-leak.snatchStats";
export const PLAYER_DIVIDEND_AT_KEY = "time-leak.lastDividendAtMs";
/** Home setting: show full-screen buy/sell confirm. Default ON. */
export const TRADE_CONFIRM_KEY = "time-leak.tradeConfirm";

/** ~1 hour between dividend payouts (stocks + real estate). */
export const DIVIDEND_INTERVAL_MS = 3_600_000;

/** Dividend yield per interval as fraction of mark value. */
export const DIVIDEND_YIELD: Record<"stock" | "real_estate", number> = {
  stock: 0.0025, // small
  real_estate: 0.012, // larger
};

export type InvestGenre = "stocks" | "crypto" | "real_estate";

export type SnatchStats = {
  wins: number;
  losses: number;
  draws: number;
  /** Net life-seconds won across matches (can be negative). */
  winningsT: number;
  /** Current consecutive wins (resets on lose/draw). */
  winStreak: number;
  /** Best consecutive wins ever. */
  bestWinStreak: number;
  lastOutcome: "win" | "lose" | "draw" | null;
  lastPlayedAtMs: number | null;
  lastOppName: string | null;
};

export type CostBasisMap = Record<AssetId, number>;

export function emptyCostBasis(): CostBasisMap {
  return Object.fromEntries(ASSET_IDS.map((id) => [id, 0])) as CostBasisMap;
}

export function emptySnatchStats(): SnatchStats {
  return {
    wins: 0,
    losses: 0,
    draws: 0,
    winningsT: 0,
    winStreak: 0,
    bestWinStreak: 0,
    lastOutcome: null,
    lastPlayedAtMs: null,
    lastOppName: null,
  };
}

export function genreOf(assetId: AssetId): InvestGenre {
  const kind = ASSET_META[assetId].kind;
  // CRYPTO is kind "index" but belongs on the crypto tab.
  if (kind === "crypto" || assetId === "CRYPTO") return "crypto";
  if (kind === "real_estate") return "real_estate";
  // index STOCKS + named stocks
  return "stocks";
}

export function assetsInGenre(genre: InvestGenre): AssetId[] {
  return ASSET_IDS.filter((id) => genreOf(id) === genre);
}

export function paysDividend(assetId: AssetId): boolean {
  const kind = ASSET_META[assetId].kind;
  if (kind === "stock" || kind === "real_estate") return true;
  // index STOCKS pays; CRYPTO index does not.
  return kind === "index" && assetId === "STOCKS";
}

export function dividendKind(
  assetId: AssetId
): "stock" | "real_estate" | null {
  const kind = ASSET_META[assetId].kind;
  if (kind === "real_estate") return "real_estate";
  if (kind === "stock" || (kind === "index" && assetId === "STOCKS")) {
    return "stock";
  }
  return null;
}

export function readStartedAt(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PLAYER_START_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function ensureStartedAt(nowMs: number = Date.now()): number {
  const existing = readStartedAt();
  if (existing != null) return existing;
  try {
    window.localStorage.setItem(PLAYER_START_KEY, String(nowMs));
  } catch {
    /* ignore */
  }
  return nowMs;
}

export function clearStartedAt(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PLAYER_START_KEY);
  } catch {
    /* ignore */
  }
}

export function readCostBasis(): CostBasisMap {
  if (typeof window === "undefined") return emptyCostBasis();
  try {
    const raw = window.localStorage.getItem(PLAYER_COST_BASIS_KEY);
    if (!raw) return emptyCostBasis();
    const parsed = JSON.parse(raw) as Partial<CostBasisMap>;
    const out = emptyCostBasis();
    for (const id of ASSET_IDS) {
      const n = Number(parsed[id]);
      if (Number.isFinite(n) && n >= 0) out[id] = n;
    }
    return out;
  } catch {
    return emptyCostBasis();
  }
}

export function writeCostBasis(map: CostBasisMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLAYER_COST_BASIS_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function clearCostBasis(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PLAYER_COST_BASIS_KEY);
  } catch {
    /* ignore */
  }
}

/** Weighted-average cost after a buy. */
export function applyBuyCostBasis(
  basis: CostBasisMap,
  holdingsBefore: number,
  assetId: AssetId,
  amount: number,
  priceInT: number
): CostBasisMap {
  const prevAmt = Math.max(0, holdingsBefore);
  const prevCost = basis[assetId] ?? 0;
  const nextAmt = prevAmt + amount;
  const nextAvg =
    nextAmt > 0 ? (prevCost * prevAmt + priceInT * amount) / nextAmt : 0;
  return { ...basis, [assetId]: nextAvg };
}

/** Keep avg cost on partial sell; clear when flat. Returns { basis, realized }. */
export function applySellCostBasis(
  basis: CostBasisMap,
  holdingsBefore: number,
  assetId: AssetId,
  amount: number,
  priceInT: number
): { basis: CostBasisMap; realizedT: number } {
  const avg = basis[assetId] ?? 0;
  const realizedT = Math.floor((priceInT - avg) * amount);
  const nextHeld = holdingsBefore - amount;
  const next = { ...basis };
  if (nextHeld <= 1e-9) next[assetId] = 0;
  return { basis: next, realizedT };
}

export function readRealizedPnlT(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(PLAYER_REALIZED_PNL_KEY);
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

export function writeRealizedPnlT(n: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLAYER_REALIZED_PNL_KEY, String(n));
  } catch {
    /* ignore */
  }
}

export function clearRealizedPnlT(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PLAYER_REALIZED_PNL_KEY);
  } catch {
    /* ignore */
  }
}

export function readSnatchStats(): SnatchStats {
  if (typeof window === "undefined") return emptySnatchStats();
  try {
    const raw = window.localStorage.getItem(PLAYER_SNATCH_STATS_KEY);
    if (!raw) return emptySnatchStats();
    const parsed = JSON.parse(raw) as Partial<SnatchStats>;
    return {
      wins: Math.max(0, Math.floor(Number(parsed.wins) || 0)),
      losses: Math.max(0, Math.floor(Number(parsed.losses) || 0)),
      draws: Math.max(0, Math.floor(Number(parsed.draws) || 0)),
      winningsT: Number.isFinite(Number(parsed.winningsT))
        ? Number(parsed.winningsT)
        : 0,
      winStreak: Math.max(0, Math.floor(Number(parsed.winStreak) || 0)),
      bestWinStreak: Math.max(
        0,
        Math.floor(Number(parsed.bestWinStreak) || 0)
      ),
      lastOutcome:
        parsed.lastOutcome === "win" ||
        parsed.lastOutcome === "lose" ||
        parsed.lastOutcome === "draw"
          ? parsed.lastOutcome
          : null,
      lastPlayedAtMs:
        typeof parsed.lastPlayedAtMs === "number" &&
        Number.isFinite(parsed.lastPlayedAtMs)
          ? parsed.lastPlayedAtMs
          : null,
      lastOppName:
        typeof parsed.lastOppName === "string" && parsed.lastOppName.trim()
          ? parsed.lastOppName.trim().slice(0, 24)
          : null,
    };
  } catch {
    return emptySnatchStats();
  }
}

export function writeSnatchStats(stats: SnatchStats): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLAYER_SNATCH_STATS_KEY, JSON.stringify(stats));
  } catch {
    /* ignore */
  }
}

export function recordSnatchOutcome(
  outcome: "win" | "lose" | "draw",
  deltaT: number,
  meta?: { oppName?: string }
): SnatchStats {
  const prev = readSnatchStats();
  const next: SnatchStats = {
    ...prev,
    winningsT: prev.winningsT + deltaT,
    lastOutcome: outcome,
    lastPlayedAtMs: Date.now(),
    lastOppName: meta?.oppName?.trim()
      ? meta.oppName.trim().slice(0, 24)
      : prev.lastOppName,
  };
  if (outcome === "win") {
    next.wins += 1;
    next.winStreak = prev.winStreak + 1;
    next.bestWinStreak = Math.max(prev.bestWinStreak, next.winStreak);
  } else if (outcome === "lose") {
    next.losses += 1;
    next.winStreak = 0;
  } else {
    next.draws += 1;
    next.winStreak = 0;
  }
  writeSnatchStats(next);
  return next;
}

export function clearSnatchStats(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PLAYER_SNATCH_STATS_KEY);
  } catch {
    /* ignore */
  }
}

export function readLastDividendAt(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PLAYER_DIVIDEND_AT_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function writeLastDividendAt(ms: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLAYER_DIVIDEND_AT_KEY, String(ms));
  } catch {
    /* ignore */
  }
}

export function ensureLastDividendAt(nowMs: number = Date.now()): number {
  const existing = readLastDividendAt();
  if (existing != null) return existing;
  writeLastDividendAt(nowMs);
  return nowMs;
}

export function clearLastDividendAt(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PLAYER_DIVIDEND_AT_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Compute integer life-seconds of dividends owed for one interval
 * based on current holdings × prices.
 */
export function computeDividendPayoutT(
  holdings: Record<AssetId, number>,
  prices: Partial<Record<AssetId, number>>
): number {
  let total = 0;
  for (const id of ASSET_IDS) {
    const amt = holdings[id] ?? 0;
    if (!(amt > 0)) continue;
    const kind = dividendKind(id);
    if (!kind) continue;
    const price = prices[id];
    if (!(typeof price === "number") || !(price > 0)) continue;
    const yieldRate = DIVIDEND_YIELD[kind];
    total += amt * price * yieldRate;
  }
  return Math.max(0, Math.floor(total));
}

export function unrealizedPnl(
  amount: number,
  avgCost: number,
  priceInT: number
): { amountT: number; rate: number } {
  if (!(amount > 0)) return { amountT: 0, rate: 0 };
  const cost = avgCost * amount;
  const mark = priceInT * amount;
  const amountT = mark - cost;
  const rate = cost > 0 ? amountT / cost : 0;
  return { amountT, rate };
}

export function clearAllPlayerStats(): void {
  clearStartedAt();
  clearCostBasis();
  clearRealizedPnlT();
  clearSnatchStats();
  clearLastDividendAt();
  clearInvestTax();
}

/** Default ON — full-screen confirm before buy/sell. */
export function readTradeConfirmEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(TRADE_CONFIRM_KEY);
    if (raw == null) return true;
    return raw !== "0" && raw !== "false";
  } catch {
    return true;
  }
}

export function writeTradeConfirmEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TRADE_CONFIRM_KEY, enabled ? "1" : "0");
  } catch {
    /* ignore */
  }
}

/** Seed avg cost ≈ current price when migrating old holdings without basis. */
export function seedCostBasisFromPrices(
  holdings: Record<AssetId, number>,
  prices: Partial<Record<AssetId, number>>
): CostBasisMap {
  const existing = readCostBasis();
  let dirty = false;
  const next = { ...existing };
  for (const id of ASSET_IDS) {
    const amt = holdings[id] ?? 0;
    if (amt > 0 && !(next[id] > 0)) {
      const p = prices[id];
      if (typeof p === "number" && p > 0) {
        next[id] = p;
        dirty = true;
      }
    }
  }
  if (dirty) writeCostBasis(next);
  return next;
}

export type { AssetKind };
