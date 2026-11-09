/**
 * Geometric Brownian Motion (GBM) price step helper for TIME LEAK.
 * Pure / unit-testable: no I/O. Pass an optional RNG for deterministic tests.
 *
 * Discrete GBM step (Itô form):
 *   S_{t+dt} = S_t * exp( (μ − ½σ²) dt + σ √dt · Z )
 * where Z ~ N(0, 1).
 *
 * Params:
 * - mu    (μ): drift per unit time (expected return rate)
 * - sigma (σ): volatility (annualized if dt is in years; here dt is in
 *              "batch steps" — for a 30-minute cron, treat dt = 1 as one step)
 * - dt        : time step size in the same units as mu/sigma
 *
 * Default market presets (documented for the Edge Function):
 * - STOCKS:      mu = 0.0002, sigma = 0.02,  dt = 1  (moderate walk)
 * - CRYPTO:      mu = 0.0005, sigma = 0.05,  dt = 1  (higher vol)
 * - REAL_ESTATE: gentle mode — mu = 0.00005, sigma = 0.002, dt = 1
 *                (or pass sigma = 0 to keep price flat)
 */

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

/** Default GBM params used by the ranking batch (dt = 1 cron step). */
export const GBM_PRESETS = {
  STOCKS: { mu: 0.0002, sigma: 0.02, dt: 1 } satisfies GbmParams,
  CRYPTO: { mu: 0.0005, sigma: 0.05, dt: 1 } satisfies GbmParams,
  /**
   * REAL_ESTATE choice: gentle GBM (tiny drift + low vol), not frozen.
   * Rationale: property still drifts slowly so rankings can shift without
   * crypto-like spikes. Pass `{ mu: 0, sigma: 0, dt: 1 }` for a hard peg.
   */
  REAL_ESTATE: { mu: 0.00005, sigma: 0.002, dt: 1 } satisfies GbmParams,
} as const;

/**
 * Box–Muller transform → one N(0,1) sample from two U(0,1) draws.
 */
export function sampleStandardNormal(random: () => number = Math.random): number {
  // Avoid log(0)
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

export default gbmStep;
