"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  HEX_SIZE,
  axialToPixel,
  hexId,
  hexPolygonPoints,
  mapPixelBounds,
  pixelToAxial,
  type HexCell,
  type TerritoryState,
} from "@/lib/territory";
import { useI18n } from "@/components/I18nProvider";

export type HexMapProps = {
  state: TerritoryState;
  selectedId: string | null;
  myFactionId: string | null;
  onSelect: (hexId: string) => void;
};

const MIN_SCALE = 0.85;
const MAX_SCALE = 3.2;
/** Finger/mouse slop before a gesture counts as pan (not tap). */
const TAP_SLOP_PX = 10;

export function HexMap({
  state,
  selectedId,
  myFactionId,
  onSelect,
}: HexMapProps) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const [fitScale, setFitScale] = useState(1);
  const [userScale, setUserScale] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);

  // Live transform refs so hit-test on pointerup uses current values.
  const txRef = useRef(tx);
  const tyRef = useRef(ty);
  const scaleRef = useRef(1);
  txRef.current = tx;
  tyRef.current = ty;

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
  const hexSet = useMemo(() => new Set(Object.keys(state.hexes)), [state.hexes]);

  const bounds = useMemo(() => {
    const coords = hexList.map((h) => ({ q: h.q, r: h.r }));
    return mapPixelBounds(coords);
  }, [hexList]);

  const contentW = bounds.width;
  const contentH = bounds.height;
  const originX = bounds.minX - bounds.pad;
  const originY = bounds.minY - bounds.pad;
  const originXRef = useRef(originX);
  const originYRef = useRef(originY);
  originXRef.current = originX;
  originYRef.current = originY;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const apply = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      const s = Math.min(w / contentW, h / contentH) * 1.02;
      setFitScale(s);
      setTx((w - contentW * s) / 2);
      setTy((h - contentH * s) / 2);
      setUserScale(1);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [contentW, contentH]);

  const scale = fitScale * userScale;
  scaleRef.current = scale;

  const pickHexAtClient = useCallback(
    (clientX: number, clientY: number): string | null => {
      const el = hostRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const worldX =
        (sx - txRef.current) / scaleRef.current + originXRef.current;
      const worldY =
        (sy - tyRef.current) / scaleRef.current + originYRef.current;
      const { q, r } = pixelToAxial(worldX, worldY, HEX_SIZE);
      const id = hexId(q, r);
      return hexSet.has(id) ? id : null;
    },
    [hexSet]
  );

  const onWheel = useCallback((e: ReactWheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.92 : 1.08;
    setUserScale((s) =>
      Math.min(MAX_SCALE, Math.max(MIN_SCALE, s * delta))
    );
  }, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    // Ignore chrome controls (+/−).
    if ((e.target as HTMLElement).closest("[data-map-chrome]")) return;

    // Capture on the host: child polygons never see pointerup after this —
    // selection is done via hit-test on pointerup instead.
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2) {
      const pts = [...pointers.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinch.current = { dist, scale: userScale };
      drag.current = null;
      return;
    }

    drag.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      tx: txRef.current,
      ty: tyRef.current,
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
      setUserScale(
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
    if (!d.moved && Math.hypot(dx, dy) > TAP_SLOP_PX) {
      d.moved = true;
    }
    if (!d.moved) return;
    setTx(d.tx + dx);
    setTy(d.ty + dy);
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;

    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;

    // Tap (not pan / not pinch): hit-test world → axial hex.
    if (!d.moved && pointers.current.size === 0) {
      const id = pickHexAtClient(e.clientX, e.clientY);
      if (id) onSelectRef.current(id);
    }

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  const fillFor = (h: HexCell): string => {
    if (h.ownerFactionId) {
      const f = state.factions[h.ownerFactionId];
      return f?.color ?? "#5a9ad4";
    }
    if (h.footholdReserved) return "rgba(212, 180, 74, 0.55)";
    return "rgba(120, 160, 190, 0.42)";
  };

  const strokeFor = (h: HexCell): string => {
    if (selectedId === h.id) return "#f3f0ea";
    if (h.ownerFactionId && h.ownerFactionId === myFactionId) return "#e8edf4";
    if (h.footholdReserved) return "rgba(212, 180, 74, 0.98)";
    return "rgba(232, 237, 244, 0.38)";
  };

  return (
    <div
      ref={hostRef}
      className="relative h-full min-h-[320px] w-full touch-none overflow-hidden rounded-sm bg-[rgba(6,9,14,0.96)]"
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
        className="pointer-events-none h-full w-full"
        role="img"
        aria-label="Territory hex map"
      >
        <g transform={`translate(${tx},${ty}) scale(${scale})`}>
          <g transform={`translate(${-originX},${-originY})`}>
            {hexList.map((h) => {
              const { x, y } = axialToPixel(h.q, h.r);
              return (
                <polygon
                  key={h.id}
                  points={hexPolygonPoints(x, y, HEX_SIZE - 0.8)}
                  fill={fillFor(h)}
                  stroke={strokeFor(h)}
                  strokeWidth={selectedId === h.id ? 2.4 : 1.1}
                />
              );
            })}
          </g>
        </g>
      </svg>
      <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-end justify-between gap-2">
        <p className="text-[11px] font-semibold tracking-wide text-[color:var(--ink)]">
          {t("territoryMapZoomHint")}
        </p>
        <div className="pointer-events-auto flex gap-1" data-map-chrome>
          <button
            type="button"
            className="min-h-9 min-w-9 bg-[color:var(--surface-strong)] text-sm font-bold text-[color:var(--ink)]"
            onClick={() =>
              setUserScale((s) => Math.min(MAX_SCALE, s * 1.15))
            }
            aria-label="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            className="min-h-9 min-w-9 bg-[color:var(--surface-strong)] text-sm font-bold text-[color:var(--ink)]"
            onClick={() =>
              setUserScale((s) => Math.max(MIN_SCALE, s / 1.15))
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
