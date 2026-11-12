/**
 * Lightweight territory rule checks (no browser).
 * Run: node scripts/test-territory-rules.mjs
 */

import assert from "node:assert/strict";

const BASE = 3600;
const RAID = 1.2;

function nextCost(purchasePriceT, owned) {
  if (!owned) return BASE;
  return Math.ceil(purchasePriceT * RAID);
}

assert.equal(nextCost(0, false), 3600);
assert.equal(nextCost(3600, true), Math.ceil(3600 * 1.2));
assert.equal(nextCost(4320, true), Math.ceil(4320 * 1.2));

// Compound path: empty→buy 3600, raid1 4320, raid2 5184
let price = 3600;
price = Math.ceil(price * RAID);
assert.equal(price, 4320);
price = Math.ceil(price * RAID);
assert.equal(price, 5184);

const income = (purchase) => purchase * 0.01;
assert.equal(income(3600), 36);

console.log("ok: base price 1h");
console.log("ok: raid ×1.2 compound");
console.log("ok: income 1% of purchase");
console.log("ok: territory rules");
