"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  ensureFootholdPool,
  getTerritoryRevision,
  hexActionHint,
  mapPixelBounds,
  pickRegionAt,
  regionPolygonPointsAttr,
  subscribeTerritory,
  type HexActionHint,
  type HexCell,
  type TerritoryState,
} from "@/lib/territory";
import { useI18n } from "@/components/I18nProvider";

export type HexMapProps = {
  state: TerritoryState;
  selectedId: string | null;
  myFactionId: string | null;
  playerId: string;
  onSelect: (hexId: string) => void;
};

/** High-contrast action colors on the dark map (avoid gray mud). */
/** Buyable / foothold: outline only — no solid fill (reads as “claimable”, not “owned”). */
const BUY_FILL = "transparent";
const BUY_STROKE = "#5eead4";
const BUY_FOOTHOLD_FILL = "transparent";
const BUY_FOOTHOLD_STROKE = "#f5d76e";
const RAID_STROKE = "#ff6b81";
const EMPTY_DIM_FILL = "rgba(70, 100, 130, 0.28)";
const EMPTY_DIM_STROKE = "rgba(200, 220, 240, 0.22)";
const OWN_STROKE = "#f3f0ea";
const ENEMY_STROKE = "rgba(232, 237, 244, 0.22)";

const MIN_USER_SCALE = 0.85;
const MAX_USER_SCALE = 3.2;
/** Finger/mouse slop before a gesture counts as pan (not tap). */
const TAP_SLOP_PX = 10;

function clampUserScale(s: number): number {
  return Math.min(MAX_USER_SCALE, Math.max(MIN_USER_SCALE, s));
}

/**
 * Zoom so the world point under host-local (fx,fy) stays put.
 * screen = translate + scale * worldLocal
 * ⇒ tx' = fx - (fx - tx) * (newScale / oldScale)
 */
function zoomTowardFocal(
  fx: number,
  fy: number,
  oldScale: number,
  newScale: number,
  tx: number,
  ty: number
): { tx: number; ty: number } {
  if (oldScale <= 0 || newScale <= 0 || oldScale === newScale) {
    return { tx, ty };
  }
  const k = newScale / oldScale;
  return {
    tx: fx - (fx - tx) * k,
    ty: fy - (fy - ty) * k,
  };
}

export function HexMap({
  state,
  selectedId,
  myFactionId,
  playerId,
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

  const txRef = useRef(tx);
  const tyRef = useRef(ty);
  const fitScaleRef = useRef(fitScale);
  const userScaleRef = useRef(userScale);
  const scaleRef = useRef(1);
  txRef.current = tx;
  tyRef.current = ty;
  fitScaleRef.current = fitScale;
  userScaleRef.current = userScale;

  /** Last zoom focal in host-local px (wheel/pinch); buttons fall back to this or center. */
  const lastFocalRef = useRef<{ x: number; y: number } | null>(null);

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
    userScale: number;
    midX: number;
    midY: number;
  } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  // Bust memos after season reset (same state object, new hexes / footholds).
  const storeRev = useSyncExternalStore(
    subscribeTerritory,
    getTerritoryRevision,
    () => 0
  );

  const hexList = useMemo(
    () => Object.values(state.hexes),
    // storeRev: in-place store updates (reset/reseed) must rebuild the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.hexes, storeRev]
  );

  // Heal empty foothold pool after wipe/reset (side-effect — not during paint).
  useEffect(() => {
    ensureFootholdPool(state);
  }, [state, storeRev]);

  const actionById = useMemo(() => {
    const map = new Map<string, HexActionHint>();
    for (const h of Object.values(state.hexes)) {
      map.set(h.id, hexActionHint(state, h, playerId));
    }
    return map;
  }, [state, playerId, storeRev, hexList]);

  const bounds = useMemo(() => {
    const coords = hexList.map((h) => ({ q: h.q, r: h.r }));
    return mapPixelBounds(coords);
  }, [hexList]);

  const regionPointsById = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of hexList) {
      map.set(h.id, regionPolygonPointsAttr(h.q, h.r));
    }
    return map;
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
      fitScaleRef.current = s;
      setTx((w - contentW * s) / 2);
      setTy((h - contentH * s) / 2);
      setUserScale(1);
      userScaleRef.current = 1;
      scaleRef.current = s;
      lastFocalRef.current = { x: w / 2, y: h / 2 };
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [contentW, contentH]);

  const scale = fitScale * userScale;
  scaleRef.current = scale;

  const hostLocal = useCallback((clientX: number, clientY: number) => {
    const el = hostRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  /** Apply a new userScale zoomed toward host-local focal. */
  const applyZoomAt = useCallback((nextUserScale: number, fx: number, fy: number) => {
    const clamped = clampUserScale(nextUserScale);
    const oldScale = scaleRef.current;
    const newScale = fitScaleRef.current * clamped;
    const next = zoomTowardFocal(
      fx,
      fy,
      oldScale,
      newScale,
      txRef.current,
      tyRef.current
    );
    userScaleRef.current = clamped;
    scaleRef.current = newScale;
    txRef.current = next.tx;
    tyRef.current = next.ty;
    lastFocalRef.current = { x: fx, y: fy };
    setUserScale(clamped);
    setTx(next.tx);
    setTy(next.ty);
  }, []);

  const zoomButton = useCallback(
    (factor: number) => {
      const el = hostRef.current;
      const w = el?.clientWidth ?? 1;
      const h = el?.clientHeight ?? 1;
      const focal = lastFocalRef.current ?? { x: w / 2, y: h / 2 };
      applyZoomAt(userScaleRef.current * factor, focal.x, focal.y);
    },
    [applyZoomAt]
  );

  const pickHexAtClient = useCallback(
    (clientX: number, clientY: number): string | null => {
      const { x: sx, y: sy } = hostLocal(clientX, clientY);
      const worldX =
        (sx - txRef.current) / scaleRef.current + originXRef.current;
      const worldY =
        (sy - tyRef.current) / scaleRef.current + originYRef.current;
      return pickRegionAt(worldX, worldY, state.hexes);
    },
    [hostLocal, state.hexes]
  );

  const onWheel = useCallback(
    (e: ReactWheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.92 : 1.08;
      const { x, y } = hostLocal(e.clientX, e.clientY);
      applyZoomAt(userScaleRef.current * factor, x, y);
    },
    [applyZoomAt, hostLocal]
  );

  const onPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-map-chrome]")) return;

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2) {
      const pts = [...pointers.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const midClientX = (pts[0].x + pts[1].x) / 2;
      const midClientY = (pts[0].y + pts[1].y) / 2;
      const mid = hostLocal(midClientX, midClientY);
      pinch.current = {
        dist,
        userScale: userScaleRef.current,
        midX: mid.x,
        midY: mid.y,
      };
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
      const midClientX = (pts[0].x + pts[1].x) / 2;
      const midClientY = (pts[0].y + pts[1].y) / 2;
      const mid = hostLocal(midClientX, midClientY);
      const ratio = dist / Math.max(1, pinch.current.dist);
      const nextUser = clampUserScale(pinch.current.userScale * ratio);

      // Zoom toward previous pinch midpoint, then pan by midpoint delta
      // so the land under the fingers tracks as they move.
      const oldScale = scaleRef.current;
      const newScale = fitScaleRef.current * nextUser;
      const zoomed = zoomTowardFocal(
        pinch.current.midX,
        pinch.current.midY,
        oldScale,
        newScale,
        txRef.current,
        tyRef.current
      );
      const panDx = mid.x - pinch.current.midX;
      const panDy = mid.y - pinch.current.midY;
      const nextTx = zoomed.tx + panDx;
      const nextTy = zoomed.ty + panDy;

      pinch.current.midX = mid.x;
      pinch.current.midY = mid.y;
      // Rebase so continuous pinch stays smooth (avoid compounding from start only).
      pinch.current.dist = dist;
      pinch.current.userScale = nextUser;

      userScaleRef.current = nextUser;
      scaleRef.current = newScale;
      txRef.current = nextTx;
      tyRef.current = nextTy;
      lastFocalRef.current = { x: mid.x, y: mid.y };
      setUserScale(nextUser);
      setTx(nextTx);
      setTy(nextTy);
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
    const nextTx = d.tx + dx;
    const nextTy = d.ty + dy;
    txRef.current = nextTx;
    tyRef.current = nextTy;
    setTx(nextTx);
    setTy(nextTy);
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;

    // If one finger remains after pinch, start a fresh drag from current transform.
    if (pointers.current.size === 1) {
      const [remaining] = pointers.current.entries();
      drag.current = {
        pointerId: remaining[0],
        x: remaining[1].x,
        y: remaining[1].y,
        tx: txRef.current,
        ty: tyRef.current,
        moved: true,
      };
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      return;
    }

    const d = drag.current;
    if (d && d.pointerId === e.pointerId) {
      drag.current = null;
      if (!d.moved && pointers.current.size === 0) {
        const id = pickHexAtClient(e.clientX, e.clientY);
        if (id) onSelectRef.current(id);
      }
    }

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  const fillFor = (h: HexCell, action: HexActionHint): string => {
    if (action === "buy") {
      return h.footholdReserved ? BUY_FOOTHOLD_FILL : BUY_FILL;
    }
    if (h.ownerFactionId) {
      const f = state.factions[h.ownerFactionId];
      const base = f?.color ?? "#5a9ad4";
      // Own land full; enemy a bit quieter unless raidable (stroke carries that).
      if (h.ownerFactionId === myFactionId) return base;
      return action === "raid" ? base : `${base}99`;
    }
    // Empty but not currently buyable — dim, still readable.
    return EMPTY_DIM_FILL;
  };

  const strokeFor = (h: HexCell, action: HexActionHint): string => {
    if (selectedId === h.id) return "#ffffff";
    if (action === "buy") {
      return h.footholdReserved ? BUY_FOOTHOLD_STROKE : BUY_STROKE;
    }
    if (action === "raid") return RAID_STROKE;
    if (h.ownerFactionId && h.ownerFactionId === myFactionId) return OWN_STROKE;
    if (h.ownerFactionId) return ENEMY_STROKE;
    return EMPTY_DIM_STROKE;
  };

  const strokeWidthFor = (h: HexCell, action: HexActionHint): number => {
    if (selectedId === h.id) return 2.6;
    // Slightly thicker rings so outline-only buy/foothold stay readable.
    if (action === "buy") return 2.4;
    if (action === "raid") return 2.1;
    return 1;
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
        aria-label="Territory region map"
      >
        <g transform={`translate(${tx},${ty}) scale(${scale})`}>
          <g transform={`translate(${-originX},${-originY})`}>
            {hexList.map((h) => {
              const action = actionById.get(h.id) ?? "none";
              return (
                <polygon
                  key={h.id}
                  points={regionPointsById.get(h.id)}
                  fill={fillFor(h, action)}
                  stroke={strokeFor(h, action)}
                  strokeWidth={strokeWidthFor(h, action)}
                  strokeLinejoin="round"
                />
              );
            })}
          </g>
        </g>
      </svg>
      <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-end justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <p className="text-[11px] font-semibold tracking-wide text-[color:var(--ink)]">
            {t("territoryMapZoomHint")}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-bold text-[color:var(--ink)]">
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5 bg-transparent"
                style={{ boxShadow: `inset 0 0 0 2px ${BUY_STROKE}` }}
                aria-hidden
              />
              {t("territoryLegendBuy")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5 bg-transparent"
                style={{ boxShadow: `inset 0 0 0 2px ${BUY_FOOTHOLD_STROKE}` }}
                aria-hidden
              />
              {t("territoryLegendFoothold")}
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5 bg-transparent"
                style={{ boxShadow: `inset 0 0 0 2px ${RAID_STROKE}` }}
                aria-hidden
              />
              {t("territoryLegendRaid")}
            </span>
          </p>
        </div>
        <div className="pointer-events-auto flex gap-1" data-map-chrome>
          <button
            type="button"
            className="min-h-9 min-w-9 bg-[color:var(--surface-strong)] text-sm font-bold text-[color:var(--ink)]"
            onClick={() => zoomButton(1.15)}
            aria-label="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            className="min-h-9 min-w-9 bg-[color:var(--surface-strong)] text-sm font-bold text-[color:var(--ink)]"
            onClick={() => zoomButton(1 / 1.15)}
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
