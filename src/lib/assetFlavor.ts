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
  stocks: { accent: "#1f4f7a", wash: "rgba(31, 79, 122, 0.12)" },
  crypto: { accent: "#8a6a12", wash: "rgba(138, 106, 18, 0.14)" },
  real_estate: { accent: "#7a3a28", wash: "rgba(122, 58, 40, 0.14)" },
};

export const ASSET_FLAVOR: Record<AssetId, AssetFlavor> = {
  STOCKS: {
    glyph: "指",
    accent: "#1f4f7a",
    wash: "rgba(31, 79, 122, 0.12)",
    tagKey: "flavorSTOCKS",
    outlookKey: "outlookSTOCKS",
    uncertainty: "mid",
  },
  CRYPTO: {
    glyph: "币",
    accent: "#8a6a12",
    wash: "rgba(138, 106, 18, 0.14)",
    tagKey: "flavorCRYPTO",
    outlookKey: "outlookCRYPTO",
    uncertainty: "high",
  },
  REAL_ESTATE: {
    glyph: "館",
    accent: "#7a3a28",
    wash: "rgba(122, 58, 40, 0.14)",
    tagKey: "flavorREAL_ESTATE",
    outlookKey: "outlookREAL_ESTATE",
    uncertainty: "low",
  },
  AAPL: {
    glyph: "A",
    accent: "#2f5d4a",
    wash: "rgba(47, 93, 74, 0.12)",
    tagKey: "flavorAAPL",
    outlookKey: "outlookAAPL",
    uncertainty: "mid",
  },
  TSLA: {
    glyph: "T",
    accent: "#9a2a2a",
    wash: "rgba(154, 42, 42, 0.12)",
    tagKey: "flavorTSLA",
    outlookKey: "outlookTSLA",
    uncertainty: "high",
  },
  NVDA: {
    glyph: "N",
    accent: "#2a6b3a",
    wash: "rgba(42, 107, 58, 0.12)",
    tagKey: "flavorNVDA",
    outlookKey: "outlookNVDA",
    uncertainty: "high",
  },
  GOOGL: {
    glyph: "G",
    accent: "#3a5a9a",
    wash: "rgba(58, 90, 154, 0.12)",
    tagKey: "flavorGOOGL",
    outlookKey: "outlookGOOGL",
    uncertainty: "mid",
  },
  BTC: {
    glyph: "₿",
    accent: "#9a7010",
    wash: "rgba(154, 112, 16, 0.14)",
    tagKey: "flavorBTC",
    outlookKey: "outlookBTC",
    uncertainty: "high",
  },
  ETH: {
    glyph: "Ξ",
    accent: "#4a4a8a",
    wash: "rgba(74, 74, 138, 0.14)",
    tagKey: "flavorETH",
    outlookKey: "outlookETH",
    uncertainty: "high",
  },
  SOL: {
    glyph: "S",
    accent: "#6a3a8a",
    wash: "rgba(106, 58, 138, 0.14)",
    tagKey: "flavorSOL",
    outlookKey: "outlookSOL",
    uncertainty: "high",
  },
  DOGE: {
    glyph: "Ð",
    accent: "#8a6a20",
    wash: "rgba(138, 106, 32, 0.14)",
    tagKey: "flavorDOGE",
    outlookKey: "outlookDOGE",
    uncertainty: "high",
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

/** Series first→last change rate (can be negative). */
export function seriesChangeRate(series: number[]): number {
  if (series.length < 2) return 0;
  const first = series[0]!;
  const last = series[series.length - 1]!;
  if (!(first > 0)) return 0;
  return (last - first) / first;
}
