/**
 * Geometric Brownian Motion (GBM) price step helper for TIME.
 * Pure / unit-testable: no I/O. Pass an optional RNG for deterministic tests.
 *
 * Discrete GBM step (Itô form):
 *   S_{t+dt} = S_t * exp( (μ − ½σ²) dt + σ √dt · Z )
 * where Z ~ N(0, 1).
 */

import type { AssetId } from "@/lib/tradeAssets";

export type GbmParams = {
  /** Drift μ per unit time. */
  mu: number;
  /** Volatility σ (≥ 0). */
  sigma: number;
  /** Time step dt (> 0). */
  dt: number;
};

export type GbmStepInput = GbmParams & {
  /** Current price S_t (> 0 recommended; 0 stays 0). */
  price: number;
  /**
   * Optional standard-normal draw Z. If omitted, generated via Box–Muller
   * using `random` (defaults to Math.random).
   */
  z?: number;
  /** Uniform [0,1) RNG used only when `z` is omitted. */
  random?: () => number;
};

const STOCK_GBM = { mu: 0.00025, sigma: 0.025, dt: 1 } satisfies GbmParams;
const CRYPTO_GBM = { mu: 0.0006, sigma: 0.055, dt: 1 } satisfies GbmParams;
const INDEX_STOCK = { mu: 0.0002, sigma: 0.02, dt: 1 } satisfies GbmParams;
const INDEX_CRYPTO = { mu: 0.0005, sigma: 0.05, dt: 1 } satisfies GbmParams;
const REAL_ESTATE_GBM = {
  mu: 0.00005,
  sigma: 0.002,
  dt: 1,
} satisfies GbmParams;

/** Default GBM params used by the ranking batch (dt = 1 cron step). */
export const GBM_PRESETS: Record<AssetId, GbmParams> = {
  STOCKS: INDEX_STOCK,
  AAPL: STOCK_GBM,
  TSLA: { mu: 0.0003, sigma: 0.04, dt: 1 },
  NVDA: { mu: 0.00035, sigma: 0.038, dt: 1 },
  GOOGL: { mu: 0.00022, sigma: 0.022, dt: 1 },
  AMZN: { mu: 0.00028, sigma: 0.028, dt: 1 },
  META: { mu: 0.0003, sigma: 0.032, dt: 1 },
  MSFT: { mu: 0.00024, sigma: 0.02, dt: 1 },
  CRYPTO: INDEX_CRYPTO,
  BTC: CRYPTO_GBM,
  ETH: { mu: 0.00055, sigma: 0.06, dt: 1 },
  SOL: { mu: 0.0007, sigma: 0.08, dt: 1 },
  DOGE: { mu: 0.0004, sigma: 0.09, dt: 1 },
  XRP: { mu: 0.00045, sigma: 0.07, dt: 1 },
  ADA: { mu: 0.0005, sigma: 0.075, dt: 1 },
  AVAX: { mu: 0.00065, sigma: 0.085, dt: 1 },
  REAL_ESTATE: REAL_ESTATE_GBM,
  RE_TOKYO: { mu: 0.00006, sigma: 0.0022, dt: 1 },
  RE_OSAKA: { mu: 0.00005, sigma: 0.0024, dt: 1 },
  RE_OFFICE: { mu: 0.00004, sigma: 0.003, dt: 1 },
  RE_MALL: { mu: 0.000045, sigma: 0.0035, dt: 1 },
  RE_LOGIS: { mu: 0.00007, sigma: 0.002, dt: 1 },
};

/**
 * Box–Muller transform → one N(0,1) sample from two U(0,1) draws.
 */
export function sampleStandardNormal(random: () => number = Math.random): number {
  let u1 = random();
  let u2 = random();
  while (u1 <= Number.EPSILON) u1 = random();
  while (u2 <= Number.EPSILON) u2 = random();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * One GBM price step. Clamps the result to ≥ 0.
 * If price ≤ 0, returns 0 (absorbing floor — no resurrection from zero).
 * If sigma = 0 and mu = 0, returns the same price (stable peg).
 */
export function gbmStep(input: GbmStepInput): number {
  const { price, mu, sigma, dt } = input;
  if (!(price > 0) || !Number.isFinite(price)) return 0;
  if (!(dt > 0) || !Number.isFinite(dt)) {
    throw new RangeError(`gbmStep: dt must be > 0, got ${dt}`);
  }
  if (!(sigma >= 0) || !Number.isFinite(sigma) || !Number.isFinite(mu)) {
    throw new RangeError(`gbmStep: mu/sigma must be finite; sigma ≥ 0`);
  }

  const z =
    input.z !== undefined
      ? input.z
      : sampleStandardNormal(input.random ?? Math.random);

  const drift = (mu - 0.5 * sigma * sigma) * dt;
  const shock = sigma * Math.sqrt(dt) * z;
  const next = price * Math.exp(drift + shock);

  if (!Number.isFinite(next) || next < 0) return 0;
  return next;
}

/**
 * Apply GBM to a price map for known asset ids.
 * Unknown ids are left unchanged. Returns a new object (does not mutate).
 */
export function applyGbmToPrices(
  prices: Record<string, number>,
  presets: Record<string, GbmParams> = GBM_PRESETS,
  random: () => number = Math.random
): Record<string, number> {
  const out: Record<string, number> = { ...prices };
  for (const [assetId, params] of Object.entries(presets)) {
    if (!(assetId in out)) continue;
    out[assetId] = gbmStep({ price: out[assetId], ...params, random });
  }
  return out;
}

/**
 * Generate a short mock price history ending at `price` via reverse soft ticks.
 * Useful for sparklines before live ticks accumulate.
 */
export function generateMockHistory(
  assetId: AssetId,
  price: number,
  points = 24,
  random: () => number = Math.random
): number[] {
  const preset = GBM_PRESETS[assetId];
  const soft = { ...preset, sigma: preset.sigma * 0.2 };
  const series: number[] = [price];
  let cursor = price;
  for (let i = 1; i < points; i++) {
    // Walk backward with inverse-ish noise, then reverse.
    const step = gbmStep({ price: cursor, ...soft, random });
    // Pull toward prior so the series ends near `price`.
    cursor = Math.max(0.0001, cursor + (cursor - step));
    series.push(cursor);
  }
  series.reverse();
  series[series.length - 1] = price;
  return series;
}

export default gbmStep;
