/**
 * Organic continent size / connectivity smoke test.
 * Run: node scripts/test-territory-map.mjs
 */

import assert from "node:assert/strict";

const TARGET = 400;
const SEED = 0x7e99_a1c3;

function hexId(q, r) {
  return `${q},${r}`;
}

const AXIAL_DIRS = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

function hash2(q, r, seed) {
  let h = (seed >>> 0) ^ Math.imul(q | 0, 374761393) ^ Math.imul(r | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise2(q, r, seed, scale) {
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

function fbm(q, r, seed) {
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

function continentScore(q, r, seed) {
  const cx = 0.4;
  const cy = -0.2;
  const dq = q - cx;
  const dr = r - cy;
  const ang = 0.35;
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const x = dq * cos - dr * sin;
  const y = dq * sin + dr * cos;
  const rx = 13.2;
  const ry = 11.4;
  const radial = 1 - Math.sqrt((x * x) / (rx * rx) + (y * y) / (ry * ry));
  const n = fbm(q, r, seed);
  const lobe =
    0.12 * Math.sin(q * 0.41 + seed * 0.001) +
    0.1 * Math.cos(r * 0.37 - q * 0.19);
  return radial * 0.72 + (n - 0.5) * 0.55 + lobe;
}

function generate(target = TARGET, seed = SEED) {
  const scanR = 22;
  const scored = [];
  for (let r = -scanR; r <= scanR; r++) {
    for (let q = -scanR; q <= scanR; q++) {
      const score = continentScore(q, r, seed);
      if (score > -0.05) scored.push({ q, r, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const scoreMap = new Map();
  for (const s of scored) scoreMap.set(hexId(s.q, s.r), s.score);
  const start = scored[0];
  const chosen = new Map();
  const frontier = [{ q: start.q, r: start.r, score: start.score }];
  chosen.set(hexId(start.q, start.r), { q: start.q, r: start.r });
  while (chosen.size < target && frontier.length > 0) {
    frontier.sort((a, b) => b.score - a.score);
    const cur = frontier.shift();
    for (const d of AXIAL_DIRS) {
      const nq = cur.q + d.q;
      const nr = cur.r + d.r;
      const id = hexId(nq, nr);
      if (chosen.has(id)) continue;
      const sc = scoreMap.get(id);
      if (sc == null || sc < -0.35) continue;
      chosen.set(id, { q: nq, r: nr });
      frontier.push({ q: nq, r: nr, score: sc });
      if (chosen.size >= target) break;
    }
  }
  if (chosen.size < target) {
    for (const s of scored) {
      if (chosen.size >= target) break;
      const id = hexId(s.q, s.r);
      if (chosen.has(id)) continue;
      const touches = AXIAL_DIRS.some((d) =>
        chosen.has(hexId(s.q + d.q, s.r + d.r))
      );
      if (!touches && chosen.size > 0) continue;
      chosen.set(id, { q: s.q, r: s.r });
    }
  }
  return [...chosen.values()];
}

const cells = generate();
assert.ok(
  cells.length >= TARGET - 5 && cells.length <= TARGET + 5,
  `hex count ${cells.length}`
);

// Not a filled rectangle: bounding box area >> cell count (coastline).
let minQ = Infinity,
  maxQ = -Infinity,
  minR = Infinity,
  maxR = -Infinity;
for (const c of cells) {
  if (c.q < minQ) minQ = c.q;
  if (c.q > maxQ) maxQ = c.q;
  if (c.r < minR) minR = c.r;
  if (c.r > maxR) maxR = c.r;
}
const box = (maxQ - minQ + 1) * (maxR - minR + 1);
assert.ok(box > cells.length * 1.15, `organic: box ${box} vs n ${cells.length}`);

// Connected
const set = new Set(cells.map((c) => hexId(c.q, c.r)));
const start = cells[0];
const seen = new Set();
const q = [start];
seen.add(hexId(start.q, start.r));
while (q.length) {
  const cur = q.pop();
  for (const d of AXIAL_DIRS) {
    const id = hexId(cur.q + d.q, cur.r + d.r);
    if (!set.has(id) || seen.has(id)) continue;
    seen.add(id);
    q.push({ q: cur.q + d.q, r: cur.r + d.r });
  }
}
assert.equal(seen.size, cells.length, "connected");

console.log(`ok: hex count ${cells.length}`);
console.log(`ok: organic bbox ${box} > n*1.15`);
console.log("ok: connected continent");
