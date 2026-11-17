"use client";

import { memo } from "react";

type SparklineProps = {
  values: number[];
  width?: number;
  height?: number;
  className?: string;
  /** Stroke color — defaults to accent via currentColor. */
  stroke?: string;
  ariaLabel?: string;
  /** Stretch to the parent box; viewBox still uses width/height. */
  fill?: boolean;
};

/**
 * Tiny SVG line chart for recent price history. Mobile-readable (~full card width).
 */
function SparklineInner({
  values,
  width = 160,
  height = 40,
  className = "",
  stroke = "currentColor",
  ariaLabel = "price history",
  fill = false,
}: SparklineProps) {
  const svgW = fill ? "100%" : width;
  const svgH = fill ? "100%" : height;
  if (values.length < 2) {
    return (
      <svg
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio={fill ? "none" : undefined}
        className={className}
        aria-hidden
      >
        <line
          x1={0}
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke={stroke}
          strokeOpacity={0.25}
          strokeWidth={1.5}
        />
      </svg>
    );
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const padY = 3;
  const usableH = height - padY * 2;

  const points = values.map((v, i) => {
    const x = (i / (values.length - 1)) * width;
    const y = padY + (1 - (v - min) / span) * usableH;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const first = values[0]!;
  const last = values[values.length - 1]!;
  const up = last >= first;

  return (
    <svg
      width="100%"
      height={svgH}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={className}
      role="img"
      aria-label={ariaLabel}
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth={1.75}
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points.join(" ")}
        opacity={up ? 1 : 0.9}
      />
    </svg>
  );
}

export const Sparkline = memo(SparklineInner);
export default Sparkline;
