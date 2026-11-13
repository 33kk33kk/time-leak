/**
 * Game-market flavor for TIME invest UI (Richman-like density).
 * Accents + short taglines — not a second design system; TIME brand stays primary.
 */

import type { MessageKey } from "@/lib/i18n/messages";
import {
  DIVIDEND_YIELD,
  dividendKind,
  type InvestGenre,
} from "@/lib/playerStats";
import type { AssetId } from "@/lib/tradeAssets";

export type UncertaintyBand = "low" | "mid" | "high";

export type AssetFlavor = {
  /** Short mark shown in a tile (JA-friendly glyph / Latin). */
  glyph: string;
  /** CSS color for left rail / chip. */
  accent: string;
  /** Soft wash behind the card header. */
  wash: string;
  tagKey: MessageKey;
  /** Forward-looking blurb on the detail page. */
  outlookKey: MessageKey;
  /** Qualitative risk band for the detail page. */
  uncertainty: UncertaintyBand;
};

export const GENRE_ACCENT: Record<
  InvestGenre,
  { accent: string; wash: string }
> = {
  stocks: { accent: "#5a9ad4", wash: "rgba(90, 154, 212, 0.18)" },
  crypto: { accent: "#d4b44a", wash: "rgba(212, 180, 74, 0.18)" },
  real_estate: { accent: "#d4886a", wash: "rgba(212, 136, 106, 0.18)" },
};

export const ASSET_FLAVOR: Record<AssetId, AssetFlavor> = {
  STOCKS: {
    glyph: "指",
    accent: "#1f4f7a",
    wash: "rgba(31, 79, 122, 0.18)",
    tagKey: "flavorSTOCKS",
    outlookKey: "outlookSTOCKS",
    uncertainty: "mid",
  },
  AAPL: {
    glyph: "A",
    accent: "#2f5d4a",
    wash: "rgba(47, 93, 74, 0.18)",
    tagKey: "flavorAAPL",
    outlookKey: "outlookAAPL",
    uncertainty: "mid",
  },
  TSLA: {
    glyph: "T",
    accent: "#9a2a2a",
    wash: "rgba(154, 42, 42, 0.18)",
    tagKey: "flavorTSLA",
    outlookKey: "outlookTSLA",
    uncertainty: "high",
  },
  NVDA: {
    glyph: "N",
    accent: "#2a6b3a",
    wash: "rgba(42, 107, 58, 0.18)",
    tagKey: "flavorNVDA",
    outlookKey: "outlookNVDA",
    uncertainty: "high",
  },
  GOOGL: {
    glyph: "G",
    accent: "#3a5a9a",
    wash: "rgba(58, 90, 154, 0.18)",
    tagKey: "flavorGOOGL",
    outlookKey: "outlookGOOGL",
    uncertainty: "mid",
  },
  AMZN: {
    glyph: "Z",
    accent: "#8a5a18",
    wash: "rgba(138, 90, 24, 0.18)",
    tagKey: "flavorAMZN",
    outlookKey: "outlookAMZN",
    uncertainty: "mid",
  },
  META: {
    glyph: "M",
    accent: "#2a4a8a",
    wash: "rgba(42, 74, 138, 0.18)",
    tagKey: "flavorMETA",
    outlookKey: "outlookMETA",
    uncertainty: "mid",
  },
  MSFT: {
    glyph: "微",
    accent: "#1a5a6a",
    wash: "rgba(26, 90, 106, 0.18)",
    tagKey: "flavorMSFT",
    outlookKey: "outlookMSFT",
    uncertainty: "low",
  },
  CRYPTO: {
    glyph: "币",
    accent: "#8a6a12",
    wash: "rgba(138, 106, 18, 0.18)",
    tagKey: "flavorCRYPTO",
    outlookKey: "outlookCRYPTO",
    uncertainty: "high",
  },
  BTC: {
    glyph: "B",
    accent: "#9a7010",
    wash: "rgba(154, 112, 16, 0.18)",
    tagKey: "flavorBTC",
    outlookKey: "outlookBTC",
    uncertainty: "high",
  },
  ETH: {
    glyph: "E",
    accent: "#4a4a8a",
    wash: "rgba(74, 74, 138, 0.18)",
    tagKey: "flavorETH",
    outlookKey: "outlookETH",
    uncertainty: "high",
  },
  SOL: {
    glyph: "S",
    accent: "#6a3a8a",
    wash: "rgba(106, 58, 138, 0.18)",
    tagKey: "flavorSOL",
    outlookKey: "outlookSOL",
    uncertainty: "high",
  },
  DOGE: {
    glyph: "Ð",
    accent: "#8a6a20",
    wash: "rgba(138, 106, 32, 0.18)",
    tagKey: "flavorDOGE",
    outlookKey: "outlookDOGE",
    uncertainty: "high",
  },
  XRP: {
    glyph: "X",
    accent: "#2a5a7a",
    wash: "rgba(42, 90, 122, 0.18)",
    tagKey: "flavorXRP",
    outlookKey: "outlookXRP",
    uncertainty: "high",
  },
  ADA: {
    glyph: "ア",
    accent: "#1a6a8a",
    wash: "rgba(26, 106, 138, 0.18)",
    tagKey: "flavorADA",
    outlookKey: "outlookADA",
    uncertainty: "high",
  },
  AVAX: {
    glyph: "V",
    accent: "#8a2a3a",
    wash: "rgba(138, 42, 58, 0.18)",
    tagKey: "flavorAVAX",
    outlookKey: "outlookAVAX",
    uncertainty: "high",
  },
  REAL_ESTATE: {
    glyph: "館",
    accent: "#7a3a28",
    wash: "rgba(122, 58, 40, 0.18)",
    tagKey: "flavorREAL_ESTATE",
    outlookKey: "outlookREAL_ESTATE",
    uncertainty: "low",
  },
  RE_TOKYO: {
    glyph: "東",
    accent: "#6a2a3a",
    wash: "rgba(106, 42, 58, 0.18)",
    tagKey: "flavorRE_TOKYO",
    outlookKey: "outlookRE_TOKYO",
    uncertainty: "low",
  },
  RE_OSAKA: {
    glyph: "阪",
    accent: "#7a4a28",
    wash: "rgba(122, 74, 40, 0.18)",
    tagKey: "flavorRE_OSAKA",
    outlookKey: "outlookRE_OSAKA",
    uncertainty: "low",
  },
  RE_OFFICE: {
    glyph: "事",
    accent: "#4a4a5a",
    wash: "rgba(74, 74, 90, 0.18)",
    tagKey: "flavorRE_OFFICE",
    outlookKey: "outlookRE_OFFICE",
    uncertainty: "mid",
  },
  RE_MALL: {
    glyph: "商",
    accent: "#8a3a4a",
    wash: "rgba(138, 58, 74, 0.18)",
    tagKey: "flavorRE_MALL",
    outlookKey: "outlookRE_MALL",
    uncertainty: "mid",
  },
  RE_LOGIS: {
    glyph: "倉",
    accent: "#3a5a4a",
    wash: "rgba(58, 90, 74, 0.18)",
    tagKey: "flavorRE_LOGIS",
    outlookKey: "outlookRE_LOGIS",
    uncertainty: "low",
  },
};

/** Estimated life-seconds paid next dividend tick for one holding. */
export function estimateDividendT(
  assetId: AssetId,
  amount: number,
  priceInT: number
): number {
  if (!(amount > 0) || !(priceInT > 0)) return 0;
  const kind = dividendKind(assetId);
  if (!kind) return 0;
  return Math.max(0, Math.floor(amount * priceInT * DIVIDEND_YIELD[kind]));
}

/** Mock invest price tick cadence (matches InvestPanel interval). */
export const INVEST_PRICE_TICK_MS = 6_000;

/** Displayed % under price is change over this wall-clock window. */
export const INVEST_CHANGE_WINDOW_MS = 30 * 60 * 1000;

/** Samples to cover {@link INVEST_CHANGE_WINDOW_MS} at tick cadence. */
export const INVEST_CHANGE_WINDOW_POINTS = Math.ceil(
  INVEST_CHANGE_WINDOW_MS / INVEST_PRICE_TICK_MS
); // 300 @ 6s

/**
 * Change rate over the trailing window (default 30m of mock ticks).
 * Uses earliest available sample when history is still filling.
 */
export function seriesChangeRate(
  series: number[],
  lookbackPoints: number = INVEST_CHANGE_WINDOW_POINTS
): number {
  if (series.length < 2) return 0;
  const span = Math.max(2, Math.floor(lookbackPoints));
  const startIdx = Math.max(0, series.length - span);
  const first = series[startIdx]!;
  const last = series[series.length - 1]!;
  if (!(first > 0)) return 0;
  return (last - first) / first;
}
