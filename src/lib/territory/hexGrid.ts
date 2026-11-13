import {
  HEX_HORIZ,
  HEX_SIZE,
  HEX_VERT,
  MAP_LAYOUT_SEED,
  TARGET_HEX_COUNT,
} from "./constants";
import type { Axial, HexCell, HexId } from "./types";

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

/** Flat pointy-top hex polygon points relative to center. */
export function hexPolygonPoints(cx: number, cy: number, size = HEX_SIZE): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${cx + size * Math.cos(angle)},${cy + size * Math.sin(angle)}`);
  }
  return pts.join(" ");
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
  const rx = 13.2;
  const ry = 11.4;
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
  const scanR = 22;
  const scored: { q: number; r: number; score: number }[] = [];
  for (let r = -scanR; r <= scanR; r++) {
    for (let q = -scanR; q <= scanR; q++) {
      const score = continentScore(q, r, seed);
      if (score > -0.05) scored.push({ q, r, score });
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
      if (sc == null || sc < -0.35) continue;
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
  const pad = HEX_SIZE * 1.15;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { q, r } of coords) {
    const { x, y } = axialToPixel(q, r);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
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

function emptyCell(q: number, r: number): HexCell {
  const id = hexId(q, r);
  return {
    id,
    q,
    r,
    ownerFactionId: null,
    buyerPlayerId: null,
    purchasePriceT: 0,
    raidCount: 0,
    footholdReserved: false,
    lastIncomeAtMs: null,
  };
}

export function buildEmptyHexField(): Record<HexId, HexCell> {
  const hexes: Record<HexId, HexCell> = {};
  for (const { q, r } of getContinentLayout()) {
    hexes[hexId(q, r)] = emptyCell(q, r);
  }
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
