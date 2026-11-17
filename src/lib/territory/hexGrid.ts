import {
  AREA_GEO_DIVISOR,
  HEX_HORIZ,
  HEX_SIZE,
  HEX_VERT,
  MAP_LAYOUT_SEED,
  REGION_BORDER_SEED,
  REGION_SCALE_MAX,
  REGION_SCALE_MIN,
  TARGET_HEX_COUNT,
} from "./constants";
import type { Axial, HexCell, HexId } from "./types";

export type Point = { x: number; y: number };

/** Axial neighbor deltas (pointy-top). */
export const AXIAL_DIRS: readonly Axial[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export function hexId(q: number, r: number): HexId {
  return `${q},${r}`;
}

export function parseHexId(id: HexId): Axial {
  const [qs, rs] = id.split(",");
  return { q: Number(qs), r: Number(rs) };
}

export function axialNeighbors(q: number, r: number): Axial[] {
  return AXIAL_DIRS.map((d) => ({ q: q + d.q, r: r + d.r }));
}

export function axialDistance(aq: number, ar: number, bq: number, br: number): number {
  const dq = aq - bq;
  const dr = ar - br;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** Pointy-top pixel center for axial (q,r). */
export function axialToPixel(q: number, r: number): { x: number; y: number } {
  const x = HEX_SIZE * (Math.sqrt(3) * q + (Math.sqrt(3) / 2) * r);
  const y = HEX_SIZE * ((3 / 2) * r);
  return { x, y };
}

/** Inverse of axialToPixel + cube round (pointy-top). */
export function pixelToAxial(
  x: number,
  y: number,
  size = HEX_SIZE
): Axial {
  const q = ((Math.sqrt(3) / 3) * x - (1 / 3) * y) / size;
  const r = ((2 / 3) * y) / size;
  return cubeRound(q, r);
}

function cubeRound(fracQ: number, fracR: number): Axial {
  const fracS = -fracQ - fracR;
  let q = Math.round(fracQ);
  let r = Math.round(fracR);
  let s = Math.round(fracS);
  const qDiff = Math.abs(q - fracQ);
  const rDiff = Math.abs(r - fracR);
  const sDiff = Math.abs(s - fracS);
  if (qDiff > rDiff && qDiff > sDiff) q = -r - s;
  else if (rDiff > sDiff) r = -q - s;
  return { q, r };
}

/** Flat pointy-top hex polygon points relative to center (legacy / debug). */
export function hexPolygonPoints(cx: number, cy: number, size = HEX_SIZE): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${cx + size * Math.cos(angle)},${cy + size * Math.sin(angle)}`);
  }
  return pts.join(" ");
}

/** Ideal pointy-top hex corner (i = 0..5) in world pixels. */
function hexCornerIdeal(q: number, r: number, i: number, size = HEX_SIZE): Point {
  const { x: cx, y: cy } = axialToPixel(q, r);
  const angle = (Math.PI / 180) * (60 * i - 30);
  return { x: cx + size * Math.cos(angle), y: cy + size * Math.sin(angle) };
}

/**
 * Stable corner key so neighboring regions share the same jittered vertex
 * (organic borders without gaps). Keys use unscaled ideal corners.
 */
function cornerKey(p: Point): string {
  return `${Math.round(p.x * 4)},${Math.round(p.y * 4)}`;
}

function jitterAt(
  kx: number,
  ky: number,
  seed: number,
  amp: number
): Point {
  const n0 = hash2(kx, ky, seed);
  const n1 = hash2(kx + 19, ky - 7, seed ^ 0xa5a5);
  return {
    x: (n0 - 0.5) * 2 * amp,
    y: (n1 - 0.5) * 2 * amp,
  };
}

/** Per-region footprint scale — drives visible polygon size variance. */
export function regionScale(
  q: number,
  r: number,
  seed = REGION_BORDER_SEED
): number {
  const n = hash2(q, r, seed ^ 0xc0ffee);
  // Ease toward extremes so large vs small reads clearly on the map.
  const t = n * n * (3 - 2 * n);
  return REGION_SCALE_MIN + t * (REGION_SCALE_MAX - REGION_SCALE_MIN);
}

type RegionGeomCache = {
  polygons: Map<string, Point[]>;
  areas: Map<string, number>;
};

let geomCache: RegionGeomCache | null = null;

export function invalidateRegionGeometry(): void {
  geomCache = null;
}

function shoelace(poly: Point[]): number {
  let sum = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    sum += b.x * a.y - a.x * b.y;
  }
  return Math.abs(sum) / 2;
}

/**
 * Build shared-vertex prefecture polygons with real size variance:
 * each region proposes scaled corners; shared corners average proposals
 * (continuous mesh, no gaps) then organic jitter is applied once.
 */
function buildRegionGeometry(
  coords: Axial[] = getContinentLayout(),
  seed = REGION_BORDER_SEED
): RegionGeomCache {
  const cornerAcc = new Map<string, { x: number; y: number; n: number }>();

  for (const { q, r } of coords) {
    const scale = regionScale(q, r, seed);
    const { x: cx, y: cy } = axialToPixel(q, r);
    for (let i = 0; i < 6; i++) {
      const ideal = hexCornerIdeal(q, r, i, HEX_SIZE);
      const key = cornerKey(ideal);
      const proposed = {
        x: cx + (ideal.x - cx) * scale,
        y: cy + (ideal.y - cy) * scale,
      };
      const cur = cornerAcc.get(key) ?? { x: 0, y: 0, n: 0 };
      cur.x += proposed.x;
      cur.y += proposed.y;
      cur.n += 1;
      cornerAcc.set(key, cur);
    }
  }

  const cornerAmp = HEX_SIZE * 0.22;
  const midAmp = HEX_SIZE * 0.2;
  const corners = new Map<string, Point>();
  for (const [key, acc] of cornerAcc) {
    const [ksx, ksy] = key.split(",");
    const kx = Number(ksx);
    const ky = Number(ksy);
    const j = jitterAt(kx, ky, seed, cornerAmp);
    corners.set(key, {
      x: acc.x / acc.n + j.x,
      y: acc.y / acc.n + j.y,
    });
  }

  const polygons = new Map<string, Point[]>();
  const areas = new Map<string, number>();

  for (const { q, r } of coords) {
    const id = hexId(q, r);
    const out: Point[] = [];
    for (let i = 0; i < 6; i++) {
      const idealA = hexCornerIdeal(q, r, i, HEX_SIZE);
      const idealB = hexCornerIdeal(q, r, (i + 1) % 6, HEX_SIZE);
      const ka = cornerKey(idealA);
      const kb = cornerKey(idealB);
      const a = corners.get(ka) ?? idealA;
      const b = corners.get(kb) ?? idealB;
      out.push(a);

      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const ekx = Math.min(
        Math.round(idealA.x * 4),
        Math.round(idealB.x * 4)
      );
      const eky = Math.min(
        Math.round(idealA.y * 4),
        Math.round(idealB.y * 4)
      );
      const ekx2 = Math.max(
        Math.round(idealA.x * 4),
        Math.round(idealB.x * 4)
      );
      const eky2 = Math.max(
        Math.round(idealA.y * 4),
        Math.round(idealB.y * 4)
      );
      const edgeKeyX = ekx * 73856093 + ekx2;
      const edgeKeyY = eky * 19349663 + eky2;
      // Shared mid-edge (absolute jitter only) so neighbors stay sealed.
      const jm = jitterAt(edgeKeyX | 0, edgeKeyY | 0, seed ^ 0x51f3, midAmp);
      out.push({ x: mx + jm.x, y: my + jm.y });
    }
    polygons.set(id, out);
    areas.set(
      id,
      Math.max(1, Math.round(shoelace(out) / AREA_GEO_DIVISOR))
    );
  }

  return { polygons, areas };
}

function ensureRegionGeometry(): RegionGeomCache {
  if (!geomCache) geomCache = buildRegionGeometry();
  return geomCache;
}

/**
 * Prefects-style region polygon with real footprint size variance.
 * Adjacent regions still share borders; buy/raid adjacency stays axial.
 */
export function regionPolygon(q: number, r: number): Point[] {
  const id = hexId(q, r);
  const poly = ensureRegionGeometry().polygons.get(id);
  if (poly) return poly;
  // Fallback (should not hit for playable cells).
  const { x: cx, y: cy } = axialToPixel(q, r);
  const scale = regionScale(q, r);
  const out: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const ideal = hexCornerIdeal(q, r, i, HEX_SIZE);
    out.push({
      x: cx + (ideal.x - cx) * scale,
      y: cy + (ideal.y - cy) * scale,
    });
  }
  return out;
}

/** 6 paint verts (cached mesh may store mid-edge jitter for area). */
export function regionPaintVerts(q: number, r: number): Point[] {
  const poly = regionPolygon(q, r);
  if (poly.length >= 12) {
    const pts: Point[] = [];
    for (let i = 0; i < poly.length; i += 2) {
      pts.push(poly[i]!);
    }
    return pts;
  }
  return poly;
}

export function regionPolygonPointsAttr(q: number, r: number): string {
  return regionPaintVerts(q, r)
    .map((p) => `${p.x},${p.y}`)
    .join(" ");
}

/** Geometric area units for a region (matches persisted HexCell.area). */
export function regionAreaUnits(q: number, r: number): number {
  return (
    ensureRegionGeometry().areas.get(hexId(q, r)) ??
    Math.max(1, Math.round(shoelace(regionPolygon(q, r)) / AREA_GEO_DIVISOR))
  );
}

/** Ray-cast point-in-polygon (inclusive edges via epsilon). */
export function pointInPolygon(x: number, y: number, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x;
    const yi = poly[i]!.y;
    const xj = poly[j]!.x;
    const yj = poly[j]!.y;
    const intersect =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Hit-test world point → region id (prefers exact polygon, then nearest). */
export function pickRegionAt(
  x: number,
  y: number,
  hexes: Record<HexId, HexCell>
): HexId | null {
  const approx = pixelToAxial(x, y);
  const ring: Axial[] = [
    approx,
    ...axialNeighbors(approx.q, approx.r),
    ...axialNeighbors(approx.q, approx.r).flatMap((n) =>
      axialNeighbors(n.q, n.r)
    ),
  ];
  const seen = new Set<string>();
  for (const c of ring) {
    const id = hexId(c.q, c.r);
    if (seen.has(id)) continue;
    seen.add(id);
    if (!hexes[id]) continue;
    if (pointInPolygon(x, y, regionPolygon(c.q, c.r))) return id;
  }
  // Fallback: nearest region center among candidates.
  let best: HexId | null = null;
  let bestD = Infinity;
  for (const id of seen) {
    if (!hexes[id]) continue;
    const cell = hexes[id]!;
    const c = axialToPixel(cell.q, cell.r);
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

function hash2(q: number, r: number, seed: number): number {
  let h = (seed >>> 0) ^ Math.imul(q | 0, 374761393) ^ Math.imul(r | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Cheap value-noise-ish field in [0,1]. */
function noise2(q: number, r: number, seed: number, scale: number): number {
  const x = q * scale;
  const y = r * scale;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2(x0, y0, seed);
  const n10 = hash2(x0 + 1, y0, seed);
  const n01 = hash2(x0, y0 + 1, seed);
  const n11 = hash2(x0 + 1, y0 + 1, seed);
  const nx0 = n00 * (1 - sx) + n10 * sx;
  const nx1 = n01 * (1 - sx) + n11 * sx;
  return nx0 * (1 - sy) + nx1 * sy;
}

function fbm(q: number, r: number, seed: number): number {
  let amp = 0.5;
  let freq = 0.11;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < 4; o++) {
    sum += amp * noise2(q, r, seed + o * 97, freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return sum / norm;
}

/**
 * Continent mask score: radial falloff + elliptical warp + fBm noise.
 * Higher = more inland. Used to carve an irregular blob (~TARGET_HEX_COUNT).
 */
function continentScore(q: number, r: number, seed: number): number {
  // Soft ellipse center (slight offset so silhouette is not perfect).
  const cx = 0.4;
  const cy = -0.2;
  const dq = q - cx;
  const dr = r - cy;
  // Stretch axes + slight rotation for organic oval, not a circle/diamond.
  const ang = 0.35;
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const x = dq * cos - dr * sin;
  const y = dq * sin + dr * cos;
  // Sized for ~1000-region continent (was ~13/11 for ~400).
  const rx = 21.5;
  const ry = 18.6;
  const radial = 1 - Math.sqrt((x * x) / (rx * rx) + (y * y) / (ry * ry));
  const n = fbm(q, r, seed);
  // Extra lobe warps so edges are coast-like.
  const lobe =
    0.12 * Math.sin(q * 0.41 + seed * 0.001) +
    0.1 * Math.cos(r * 0.37 - q * 0.19);
  return radial * 0.72 + (n - 0.5) * 0.55 + lobe;
}

/**
 * Build a connected organic set of ~TARGET_HEX_COUNT axial cells.
 */
export function generateContinentCoords(
  target = TARGET_HEX_COUNT,
  seed = MAP_LAYOUT_SEED
): Axial[] {
  const scanR = 36;
  const scored: { q: number; r: number; score: number }[] = [];
  for (let r = -scanR; r <= scanR; r++) {
    for (let q = -scanR; q <= scanR; q++) {
      const score = continentScore(q, r, seed);
      if (score > -0.08) scored.push({ q, r, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);

  // Seed from best cell; grow connected component preferring high scores.
  const scoreMap = new Map<string, number>();
  for (const s of scored) scoreMap.set(hexId(s.q, s.r), s.score);

  const start = scored[0] ?? { q: 0, r: 0, score: 1 };
  const chosen = new Map<string, Axial>();
  const frontier: { q: number; r: number; score: number }[] = [
    { q: start.q, r: start.r, score: start.score },
  ];
  chosen.set(hexId(start.q, start.r), { q: start.q, r: start.r });

  while (chosen.size < target && frontier.length > 0) {
    frontier.sort((a, b) => b.score - a.score);
    const cur = frontier.shift()!;
    for (const n of axialNeighbors(cur.q, cur.r)) {
      const id = hexId(n.q, n.r);
      if (chosen.has(id)) continue;
      const sc = scoreMap.get(id);
      if (sc == null || sc < -0.45) continue;
      chosen.set(id, n);
      frontier.push({ q: n.q, r: n.r, score: sc });
      if (chosen.size >= target) break;
    }
  }

  // If growth stalled under target, admit next-best adjacent fringe.
  if (chosen.size < target) {
    for (const s of scored) {
      if (chosen.size >= target) break;
      const id = hexId(s.q, s.r);
      if (chosen.has(id)) continue;
      const touches = axialNeighbors(s.q, s.r).some((n) =>
        chosen.has(hexId(n.q, n.r))
      );
      if (!touches && chosen.size > 0) continue;
      chosen.set(id, { q: s.q, r: s.r });
    }
  }

  return [...chosen.values()];
}

let cachedLayout: Axial[] | null = null;

export function getContinentLayout(): Axial[] {
  if (!cachedLayout) cachedLayout = generateContinentCoords();
  return cachedLayout;
}

export function mapPixelBounds(
  coords: Axial[] = getContinentLayout()
): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  pad: number;
} {
  const pad = HEX_SIZE * 0.5;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { q, r } of coords) {
    for (const p of regionPolygon(q, r)) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 1, maxY: 1, width: 2, height: 2, pad };
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
    pad,
  };
}

/** Shoelace area of the prefecture polygon (SVG units²). */
export function regionPolygonArea(q: number, r: number): number {
  return shoelace(regionPolygon(q, r));
}

/** Persist geometric area units from the drawn (scaled) polygon footprint. */
export function assignGeometricRegionAreas(
  hexes: Record<HexId, HexCell>
): void {
  const geom = ensureRegionGeometry();
  for (const h of Object.values(hexes)) {
    h.area =
      geom.areas.get(h.id) ??
      Math.max(1, Math.round(shoelace(regionPolygon(h.q, h.r)) / AREA_GEO_DIVISOR));
  }
}

/** @deprecated Use assignGeometricRegionAreas. */
export const assignUniqueRegionAreas = assignGeometricRegionAreas;

function emptyCell(q: number, r: number): HexCell {
  const id = hexId(q, r);
  return {
    id,
    q,
    r,
    area: regionAreaUnits(q, r),
    ownerFactionId: null,
    buyerPlayerId: null,
    purchasePriceT: 0,
    raidCount: 0,
    footholdReserved: false,
    lastIncomeAtMs: null,
  };
}

export function buildEmptyHexField(): Record<HexId, HexCell> {
  invalidateRegionGeometry();
  const hexes: Record<HexId, HexCell> = {};
  for (const { q, r } of getContinentLayout()) {
    hexes[hexId(q, r)] = emptyCell(q, r);
  }
  assignGeometricRegionAreas(hexes);
  return hexes;
}

export function listHexIds(): HexId[] {
  return Object.keys(buildEmptyHexField());
}

export function hexCount(): number {
  return getContinentLayout().length;
}

/** Playable if present in the organic landmass (adjacency uses this via hexes map). */
export function isPlayableHex(
  q: number,
  r: number,
  hexes?: Record<HexId, HexCell>
): boolean {
  if (hexes) return hexes[hexId(q, r)] != null;
  return getContinentLayout().some((c) => c.q === q && c.r === r);
}

/** @deprecated Prefer checking hexes[id]; kept for call sites. */
export function isInBounds(q: number, r: number): boolean {
  return isPlayableHex(q, r);
}

export { HEX_HORIZ, HEX_VERT };
