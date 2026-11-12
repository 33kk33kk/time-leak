"use client";

import { ASSET_FLAVOR } from "@/lib/assetFlavor";
import type { AssetId } from "@/lib/tradeAssets";

type AssetMarkProps = {
  assetId: AssetId;
  size?: number;
  className?: string;
};

/**
 * Circular list/detail mark — colors/shapes nod at familiar brands
 * without copying trademarks (no square tiles, no official glyphs).
 */
export function AssetMark({
  assetId,
  size = 32,
  className = "",
}: AssetMarkProps) {
  const flavor = ASSET_FLAVOR[assetId];
  const ink = "var(--death-ink)";

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}
      style={{
        width: size,
        height: size,
        background: flavor.accent,
        color: ink,
      }}
      aria-hidden
    >
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        className="block"
      >
        <MarkPath assetId={assetId} />
      </svg>
    </span>
  );
}

function MarkPath({ assetId }: { assetId: AssetId }) {
  // Abstract interiors — suggest, don't reproduce.
  switch (assetId) {
    case "AAPL":
      // Soft fruit silhouette with a tiny leaf (not a bitten logo).
      return (
        <g fill="currentColor">
          <ellipse cx="16" cy="18" rx="8" ry="9" opacity="0.95" />
          <path d="M16 7c2 1.5 3 3.5 2.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
        </g>
      );
    case "TSLA":
      // Horizontal bar + stem (letter-like, not the wordmark).
      return (
        <g fill="currentColor">
          <rect x="7" y="10" width="18" height="3.2" rx="1" />
          <rect x="14" y="10" width="4" height="13" rx="1" />
        </g>
      );
    case "NVDA":
      // Eye / arc motif (not the official shield).
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M8 16c3-5 13-5 16 0" />
          <path d="M10 18c2.5 3 9.5 3 12 0" opacity="0.7" />
          <circle cx="16" cy="15" r="2" fill="currentColor" stroke="none" />
        </g>
      );
    case "GOOGL":
      // Four soft color wedges → single ink arcs (mono in our circle).
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M8 16a8 8 0 0 1 14-4" />
          <path d="M22 12v5h-5" />
          <path d="M9 19a7.2 7.2 0 0 0 12 1" opacity="0.75" />
        </g>
      );
    case "AMZN":
      // Smile-curve under a letter stub.
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M9 12h10" />
          <path d="M11 12v8" />
          <path d="M8 22c4 3 12 3 16 0" />
        </g>
      );
    case "META":
      // Looped infinity-ish stroke (not the official M).
      return (
        <path
          d="M8 18c0-4 3-6 5-6s4 3 5 6 3 6 5 6 5-2 5-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      );
    case "MSFT":
      // Four soft dots (not a window pane grid).
      return (
        <g fill="currentColor">
          <circle cx="12" cy="12" r="3.2" />
          <circle cx="20" cy="12" r="3.2" opacity="0.85" />
          <circle cx="12" cy="20" r="3.2" opacity="0.85" />
          <circle cx="20" cy="20" r="3.2" opacity="0.7" />
        </g>
      );
    case "BTC":
      // Coin ring + B-ish bars (no bitcoin currency glyph).
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="16" cy="16" r="8.5" />
          <path d="M13 10v12M18 11.5c2 .2 3 1.4 3 2.8s-1 2.5-3 2.7c2 .3 3.2 1.4 3.2 3S20 23 18 23.2" />
          <path d="M12 10h2M12 22h2" />
        </g>
      );
    case "ETH":
      // Stacked chevrons (not the official diamond crystal).
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M16 7l7 9-7 3-7-3z" opacity="0.9" />
          <path d="M9 18l7 7 7-7" opacity="0.65" />
        </g>
      );
    case "SOL":
      // Three slanted bars.
      return (
        <g fill="currentColor">
          <rect x="8" y="9" width="16" height="3.2" rx="1.5" transform="rotate(-8 16 10.6)" />
          <rect x="8" y="14.4" width="16" height="3.2" rx="1.5" transform="rotate(-8 16 16)" opacity="0.85" />
          <rect x="8" y="19.8" width="16" height="3.2" rx="1.5" transform="rotate(-8 16 21.4)" opacity="0.7" />
        </g>
      );
    case "DOGE":
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="16" cy="15" r="7" />
          <path d="M12 14.5h7M19 14.5c1.6 0 2.6 1 2.6 2.4S20.6 19.2 19 19.2H12" />
        </g>
      );
    case "XRP":
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M9 10l7 6 7-6" />
          <path d="M9 22l7-6 7 6" />
        </g>
      );
    case "ADA":
      return (
        <g fill="currentColor">
          <circle cx="16" cy="16" r="2.2" />
          <circle cx="16" cy="8.5" r="1.6" opacity="0.85" />
          <circle cx="22.5" cy="12" r="1.6" opacity="0.85" />
          <circle cx="22.5" cy="20" r="1.6" opacity="0.75" />
          <circle cx="16" cy="23.5" r="1.6" opacity="0.75" />
          <circle cx="9.5" cy="20" r="1.6" opacity="0.75" />
          <circle cx="9.5" cy="12" r="1.6" opacity="0.85" />
        </g>
      );
    case "AVAX":
      return (
        <path
          d="M16 8l8 14H8z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      );
    case "STOCKS":
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M8 22V10M14 22V14M20 22V8" />
        </g>
      );
    case "CRYPTO":
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="16" cy="16" r="8" />
          <circle cx="16" cy="16" r="3" />
        </g>
      );
    case "REAL_ESTATE":
    case "RE_TOKYO":
    case "RE_OSAKA":
    case "RE_OFFICE":
    case "RE_MALL":
    case "RE_LOGIS":
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M7 22V14l9-6 9 6v8" />
          <path d="M13 22v-6h6v6" opacity="0.75" />
        </g>
      );
    default:
      return (
        <text
          x="16"
          y="20"
          textAnchor="middle"
          fill="currentColor"
          fontSize="14"
          fontWeight="700"
        >
          ·
        </text>
      );
  }
}

export default AssetMark;
