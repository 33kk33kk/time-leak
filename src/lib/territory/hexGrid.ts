import { HEX_COLS, HEX_HORIZ, HEX_SIZE, HEX_VERT, HEX_ROWS } from "./constants";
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

export function isInBounds(q: number, r: number): boolean {
  return q >= 0 && q < HEX_COLS && r >= 0 && r < HEX_ROWS;
}

/** Pointy-top pixel center for axial (q,r). */
export function axialToPixel(q: number, r: number): { x: number; y: number } {
  const x = HEX_SIZE * (Math.sqrt(3) * q + (Math.sqrt(3) / 2) * r);
  const y = HEX_SIZE * ((3 / 2) * r);
  return { x, y };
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

export function mapPixelBounds(): { width: number; height: number; pad: number } {
  const pad = HEX_SIZE + 4;
  const last = axialToPixel(HEX_COLS - 1, HEX_ROWS - 1);
  return {
    width: last.x + pad * 2,
    height: last.y + pad * 2,
    pad,
  };
}

export function buildEmptyHexField(): Record<HexId, HexCell> {
  const hexes: Record<HexId, HexCell> = {};
  for (let r = 0; r < HEX_ROWS; r++) {
    for (let q = 0; q < HEX_COLS; q++) {
      const id = hexId(q, r);
      hexes[id] = {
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
  }
  return hexes;
}

export function listHexIds(): HexId[] {
  const ids: HexId[] = [];
  for (let r = 0; r < HEX_ROWS; r++) {
    for (let q = 0; q < HEX_COLS; q++) {
      ids.push(hexId(q, r));
    }
  }
  return ids;
}

export function hexCount(): number {
  return HEX_COLS * HEX_ROWS;
}

export { HEX_HORIZ, HEX_VERT };
