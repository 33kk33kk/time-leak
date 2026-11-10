/**
 * Mock / local consumable inventory (client localStorage).
 * First adopted item: Snatch 敗北30%保証 (loss insurance).
 */

export const INVENTORY_STORAGE_KEY = "time-leak.inventory.v1";

/** Refund fraction of stake life returned on Snatch loss when item was armed. */
export const LOSS_INSURANCE_REFUND_RATIO = 0.3 as const;

export type InventoryItemId = "loss_insurance_30";

export type InventoryCounts = Record<InventoryItemId, number>;

const DEFAULT_COUNTS: InventoryCounts = {
  // Seed one for Try Live — Home settings can set to 0 to demo disabled.
  loss_insurance_30: 1,
};

function emptyCounts(): InventoryCounts {
  return { loss_insurance_30: 0 };
}

function normalizeCounts(raw: unknown): InventoryCounts {
  const base = emptyCounts();
  if (!raw || typeof raw !== "object") return { ...DEFAULT_COUNTS };
  const obj = raw as Record<string, unknown>;
  for (const id of Object.keys(base) as InventoryItemId[]) {
    const n = Number(obj[id]);
    base[id] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return base;
}

export function readInventory(): InventoryCounts {
  if (typeof window === "undefined") return { ...DEFAULT_COUNTS };
  try {
    const raw = window.localStorage.getItem(INVENTORY_STORAGE_KEY);
    if (raw == null) {
      writeInventory(DEFAULT_COUNTS);
      return { ...DEFAULT_COUNTS };
    }
    return normalizeCounts(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_COUNTS };
  }
}

export function writeInventory(counts: InventoryCounts): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      INVENTORY_STORAGE_KEY,
      JSON.stringify(normalizeCounts(counts))
    );
  } catch {
    /* ignore quota */
  }
}

export function getInventoryCount(id: InventoryItemId): number {
  return readInventory()[id] ?? 0;
}

export function setInventoryCount(id: InventoryItemId, count: number): number {
  const next = Math.max(0, Math.floor(Number(count)) || 0);
  const inv = readInventory();
  inv[id] = next;
  writeInventory(inv);
  return next;
}

export function grantInventoryItem(
  id: InventoryItemId,
  amount: number = 1
): number {
  const add = Math.max(0, Math.floor(Number(amount)) || 0);
  const inv = readInventory();
  inv[id] = (inv[id] ?? 0) + add;
  writeInventory(inv);
  return inv[id];
}

/** Consume one; returns false if none owned. */
export function consumeInventoryItem(id: InventoryItemId): boolean {
  const inv = readInventory();
  if ((inv[id] ?? 0) < 1) return false;
  inv[id] -= 1;
  writeInventory(inv);
  return true;
}

/** Life-seconds refunded on loss when insurance was armed at match lock-in. */
export function lossInsuranceRefundT(stakeT: number): number {
  const stake = Math.max(0, Math.floor(Number(stakeT)) || 0);
  return Math.floor(stake * LOSS_INSURANCE_REFUND_RATIO);
}

/**
 * Pure settle helper for tests / server: loser refund when insurance was armed.
 * Returns 0 unless `lost && insuranceArmed`.
 */
export function settleLossInsuranceRefundT(opts: {
  lost: boolean;
  insuranceArmed: boolean;
  stakeT: number;
}): number {
  if (!opts.lost || !opts.insuranceArmed) return 0;
  return lossInsuranceRefundT(opts.stakeT);
}
