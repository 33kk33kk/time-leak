"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  HEX_SIZE,
  axialToPixel,
  hexPolygonPoints,
  mapPixelBounds,
  nextClaimCostT,
  type HexCell,
  type TerritoryState,
} from "@/lib/territory";
import { formatDurationSeconds } from "@/lib/formatDuration";
import type { Locale } from "@/lib/i18n/messages";
import { useI18n } from "@/components/I18nProvider";

export type HexMapProps = {
  state: TerritoryState;
  selectedId: string | null;
  myFactionId: string | null;
  locale: Locale;
  onSelect: (hexId: string) => void;
};

const MIN_SCALE = 0.35;
const MAX_SCALE = 2.4;

export function HexMap({
  state,
  selectedId,
  myFactionId,
  locale,
  onSelect,
}: HexMapProps) {
  const { t } = useI18n();
  const bounds = useMemo(() => mapPixelBounds(), []);
  const [scale, setScale] = useState(0.55);
  const [tx, setTx] = useState(8);
  const [ty, setTy] = useState(8);
  const drag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    tx: number;
    ty: number;
    moved: boolean;
  } | null>(null);
  const pinch = useRef<{
    dist: number;
    scale: number;
  } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  const hexList = useMemo(() => Object.values(state.hexes), [state.hexes]);

  const onWheel = useCallback((e: ReactWheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.92 : 1.08;
    setScale((s) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s * delta)));
  }, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const pts = [...pointers.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinch.current = { dist, scale };
      drag.current = null;
      return;
    }
    drag.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      tx,
      ty,
      moved: false,
    };
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const pts = [...pointers.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = dist / Math.max(1, pinch.current.dist);
      setScale(
        Math.min(
          MAX_SCALE,
          Math.max(MIN_SCALE, pinch.current.scale * ratio)
        )
      );
      return;
    }
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    setTx(d.tx + dx);
    setTy(d.ty + dy);
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const d = drag.current;
    if (d && d.pointerId === e.pointerId) {
      drag.current = null;
    }
  };

  const fillFor = (h: HexCell): string => {
    if (h.ownerFactionId) {
      const f = state.factions[h.ownerFactionId];
      return f?.color ?? "#5a9ad4";
    }
    if (h.footholdReserved) return "rgba(212, 180, 74, 0.45)";
    return "rgba(232, 237, 244, 0.08)";
  };

  const strokeFor = (h: HexCell): string => {
    if (selectedId === h.id) return "#f3f0ea";
    if (h.ownerFactionId && h.ownerFactionId === myFactionId) return "#e8edf4";
    if (h.footholdReserved) return "rgba(212, 180, 74, 0.95)";
    return "rgba(232, 237, 244, 0.28)";
  };

  return (
    <div
      className="relative h-full min-h-[280px] w-full touch-none overflow-hidden rounded-sm bg-[rgba(8,10,14,0.92)]"
      data-territory-map
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${bounds.width} ${bounds.height}`}
        className="h-full w-full"
        role="img"
        aria-label="Territory hex map"
      >
        <g transform={`translate(${tx},${ty}) scale(${scale})`}>
          <g transform={`translate(${bounds.pad},${bounds.pad})`}>
            {hexList.map((h) => {
              const { x, y } = axialToPixel(h.q, h.r);
              const cx = x;
              const cy = y;
              return (
                <g key={h.id}>
                  <polygon
                    points={hexPolygonPoints(cx, cy, HEX_SIZE - 0.6)}
                    fill={fillFor(h)}
                    stroke={strokeFor(h)}
                    strokeWidth={selectedId === h.id ? 2.2 : 1}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      if (drag.current?.moved) return;
                      ev.stopPropagation();
                      onSelect(h.id);
                    }}
                    onPointerUp={(ev) => {
                      if (drag.current?.moved) return;
                      if (ev.pointerType === "touch") onSelect(h.id);
                    }}
                  />
                  {scale > 0.85 && (
                    <text
                      x={cx}
                      y={cy + 1}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill="#e8edf4"
                      fontSize={5.5}
                      style={{ pointerEvents: "none", userSelect: "none" }}
                    >
                      {formatDurationSeconds(nextClaimCostT(h), locale)}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </g>
      </svg>
      <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-end justify-between gap-2">
        <p className="text-[11px] font-semibold tracking-wide text-[color:var(--ink)]">
          {t("territoryMapZoomHint")}
        </p>
        <div className="pointer-events-auto flex gap-1">
          <button
            type="button"
            className="min-h-9 min-w-9 bg-[color:var(--surface-strong)] text-sm font-bold text-[color:var(--ink)]"
            onClick={() =>
              setScale((s) => Math.min(MAX_SCALE, s * 1.15))
            }
            aria-label="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            className="min-h-9 min-w-9 bg-[color:var(--surface-strong)] text-sm font-bold text-[color:var(--ink)]"
            onClick={() =>
              setScale((s) => Math.max(MIN_SCALE, s / 1.15))
            }
            aria-label="Zoom out"
          >
            −
          </button>
        </div>
      </div>
    </div>
  );
}

export default HexMap;
