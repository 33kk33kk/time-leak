/**
 * Progressive tax on realized Invest profits (not losses).
 * Bands track JP 所得税, mapping 1h of profit ≈ ¥1,000,000 of taxable income.
 * Marginal slices — crossing a band does not re-rate earlier profit.
 */

export const INVEST_TAX_KEY = "time-leak.investTax.v1";

/** upToT is exclusive upper bound of the band (seconds of YTD profit). */
export const INVEST_TAX_BANDS: readonly { upToT: number; rate: number }[] = [
  { upToT: Math.round(1.95 * 3600), rate: 0.05 },
  { upToT: Math.round(3.3 * 3600), rate: 0.1 },
  { upToT: Math.round(6.95 * 3600), rate: 0.2 },
  { upToT: 9 * 3600, rate: 0.23 },
  { upToT: 18 * 3600, rate: 0.33 },
  { upToT: 40 * 3600, rate: 0.4 },
  { upToT: Number.POSITIVE_INFINITY, rate: 0.45 },
];

export type InvestTaxResult = {
  taxT: number;
  topRate: number;
  ytdAfter: number;
};

type Stored = {
  day: string;
  ytdProfitT: number;
};

function dayKey(ms: number = Date.now()): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function readStored(nowMs: number = Date.now()): Stored {
  const today = dayKey(nowMs);
  if (typeof window === "undefined") return { day: today, ytdProfitT: 0 };
  try {
    const raw = window.localStorage.getItem(INVEST_TAX_KEY);
    if (!raw) return { day: today, ytdProfitT: 0 };
    const o = JSON.parse(raw) as Partial<Stored>;
    const day = typeof o.day === "string" ? o.day : today;
    const ytdProfitT = Math.max(0, Math.floor(Number(o.ytdProfitT) || 0));
    if (day !== today) return { day: today, ytdProfitT: 0 };
    return { day, ytdProfitT };
  } catch {
    return { day: today, ytdProfitT: 0 };
  }
}

function writeStored(state: Stored): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(INVEST_TAX_KEY, JSON.stringify(state));
  } catch {
    /* */
  }
}

/** Cumulative tax on YTD profit using marginal bands. */
export function taxOnCumulativeProfit(profitT: number): number {
  const cap = Math.max(0, profitT);
  if (cap <= 0) return 0;
  let tax = 0;
  let prev = 0;
  for (const band of INVEST_TAX_BANDS) {
    const slice = Math.min(cap, band.upToT) - prev;
    if (slice > 0) tax += slice * band.rate;
    if (cap <= band.upToT) break;
    prev = band.upToT;
  }
  return Math.floor(tax);
}

function topRateForYtd(ytdProfitT: number): number {
  const y = Math.max(0, ytdProfitT);
  for (const band of INVEST_TAX_BANDS) {
    if (y <= band.upToT) return band.rate;
  }
  return 0.45;
}

function marginalOnGain(ytd: number, gainT: number): InvestTaxResult {
  const gain = Math.max(0, Math.floor(gainT));
  const base = Math.max(0, Math.floor(ytd));
  if (gain <= 0) {
    return { taxT: 0, topRate: topRateForYtd(base), ytdAfter: base };
  }
  const ytdAfter = base + gain;
  const taxT = Math.max(
    0,
    taxOnCumulativeProfit(ytdAfter) - taxOnCumulativeProfit(base)
  );
  return { taxT, topRate: topRateForYtd(ytdAfter), ytdAfter };
}

/** Preview tax for a pending sell. Does not write YTD. */
export function peekInvestProfitTax(
  realizedT: number,
  nowMs: number = Date.now()
): InvestTaxResult {
  const stored = readStored(nowMs);
  if (!(realizedT > 0)) {
    return {
      taxT: 0,
      topRate: topRateForYtd(stored.ytdProfitT),
      ytdAfter: stored.ytdProfitT,
    };
  }
  return marginalOnGain(stored.ytdProfitT, realizedT);
}

/**
 * Apply tax for a realized sell. Positive gains are taxed and added to YTD.
 * Losses lower today's YTD (floor 0) and never refund prior tax.
 */
export function takeInvestProfitTax(
  realizedT: number,
  nowMs: number = Date.now()
): InvestTaxResult {
  const stored = readStored(nowMs);
  const realized = Math.floor(Number(realizedT) || 0);
  if (realized <= 0) {
    const ytdAfter = Math.max(0, stored.ytdProfitT + realized);
    writeStored({ day: stored.day, ytdProfitT: ytdAfter });
    return {
      taxT: 0,
      topRate: topRateForYtd(ytdAfter),
      ytdAfter,
    };
  }
  const result = marginalOnGain(stored.ytdProfitT, realized);
  writeStored({ day: stored.day, ytdProfitT: result.ytdAfter });
  return result;
}

export function clearInvestTax(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(INVEST_TAX_KEY);
  } catch {
    /* */
  }
}
