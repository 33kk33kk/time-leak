/**
 * Mock / local consumable inventory (client localStorage).
 * Adopted items: dividend cap extend, dividend boost, Snatch 敗北30%保証.
 */

export const INVENTORY_STORAGE_KEY = "time-leak.inventory.v1";
export const INVENTORY_BUFFS_KEY = "time-leak.inventoryBuffs.v1";

/** Refund fraction of stake life returned on Snatch loss when item was armed. */
export const LOSS_INSURANCE_REFUND_RATIO = 0.3 as const;

/** Cap-extend adds this many hours of online-rate equivalent to the idle cap. */
export const CAP_EXTEND_HOURS = 2 as const;
/** Cap-extend buff duration. */
export const CAP_EXTEND_TTL_MS = 24 * 60 * 60 * 1000;
/** Dividend boost multiplier on hourly rate (before offline 60%). */
export const DIVIDEND_BOOST_MULT = 1.5 as const;
export const DIVIDEND_BOOST_TTL_MS = 4 * 60 * 60 * 1000;

export type InventoryItemId =
  | "loss_insurance_30"
  | "dividend_cap_extend"
  | "dividend_boost";

export type InventoryCounts = Record<InventoryItemId, number>;

export type ActiveBuffs = {
  /** Cap extend expiry (epoch ms); null = inactive. */
  capExtendUntilMs: number | null;
  /** Extra hours added to idle cap while buff active. */
  capExtendExtraHours: number;
  /** Dividend boost expiry. */
  boostUntilMs: number | null;
  boostMult: number;
};

const DEFAULT_COUNTS: InventoryCounts = {
  loss_insurance_30: 1,
  dividend_cap_extend: 1,
  dividend_boost: 1,
};

const EMPTY_BUFFS: ActiveBuffs = {
  capExtendUntilMs: null,
  capExtendExtraHours: 0,
  boostUntilMs: null,
  boostMult: 1,
};

export const INVENTORY_CATALOG: {
  id: InventoryItemId;
  nameKey: string;
  blurbKey: string;
}[] = [
  {
    id: "loss_insurance_30",
    nameKey: "itemLossInsurance",
    blurbKey: "itemLossInsuranceBlurb",
  },
  {
    id: "dividend_cap_extend",
    nameKey: "itemCapExtend",
    blurbKey: "itemCapExtendBlurb",
  },
  {
    id: "dividend_boost",
    nameKey: "itemDivBoost",
    blurbKey: "itemDivBoostBlurb",
  },
];

function emptyCounts(): InventoryCounts {
  return {
    loss_insurance_30: 0,
    dividend_cap_extend: 0,
    dividend_boost: 0,
  };
}

/** SSR-safe seed — zeros, never touches localStorage. */
export function emptyInventoryCounts(): InventoryCounts {
  return emptyCounts();
}

export function emptyActiveBuffs(): ActiveBuffs {
  return { ...EMPTY_BUFFS };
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

export function readActiveBuffs(nowMs: number = Date.now()): ActiveBuffs {
  if (typeof window === "undefined") return { ...EMPTY_BUFFS };
  try {
    const raw = window.localStorage.getItem(INVENTORY_BUFFS_KEY);
    if (!raw) return { ...EMPTY_BUFFS };
    const o = JSON.parse(raw) as Partial<ActiveBuffs>;
    const buffs: ActiveBuffs = {
      capExtendUntilMs:
        typeof o.capExtendUntilMs === "number" ? o.capExtendUntilMs : null,
      capExtendExtraHours: Number(o.capExtendExtraHours) || 0,
      boostUntilMs: typeof o.boostUntilMs === "number" ? o.boostUntilMs : null,
      boostMult: Number(o.boostMult) > 0 ? Number(o.boostMult) : 1,
    };
    // Expire
    if (buffs.capExtendUntilMs != null && buffs.capExtendUntilMs <= nowMs) {
      buffs.capExtendUntilMs = null;
      buffs.capExtendExtraHours = 0;
    }
    if (buffs.boostUntilMs != null && buffs.boostUntilMs <= nowMs) {
      buffs.boostUntilMs = null;
      buffs.boostMult = 1;
    }
    return buffs;
  } catch {
    return { ...EMPTY_BUFFS };
  }
}

function writeBuffs(buffs: ActiveBuffs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(INVENTORY_BUFFS_KEY, JSON.stringify(buffs));
  } catch {
    /* */
  }
}

/** Activate cap-extend from inventory (consumes 1). */
export function useCapExtend(nowMs: number = Date.now()): boolean {
  if (!consumeInventoryItem("dividend_cap_extend")) return false;
  const cur = readActiveBuffs(nowMs);
  const until = Math.max(cur.capExtendUntilMs ?? nowMs, nowMs) + CAP_EXTEND_TTL_MS;
  writeBuffs({
    ...cur,
    capExtendUntilMs: until,
    capExtendExtraHours: CAP_EXTEND_HOURS,
  });
  return true;
}

/** Activate dividend boost from inventory (consumes 1). */
export function useDividendBoost(nowMs: number = Date.now()): boolean {
  if (!consumeInventoryItem("dividend_boost")) return false;
  const cur = readActiveBuffs(nowMs);
  const until = Math.max(cur.boostUntilMs ?? nowMs, nowMs) + DIVIDEND_BOOST_TTL_MS;
  writeBuffs({
    ...cur,
    boostUntilMs: until,
    boostMult: DIVIDEND_BOOST_MULT,
  });
  return true;
}

/** Life-seconds refunded on loss when insurance was armed at match lock-in. */
export function lossInsuranceRefundT(stakeT: number): number {
  const stake = Math.max(0, Math.floor(Number(stakeT)) || 0);
  return Math.floor(stake * LOSS_INSURANCE_REFUND_RATIO);
}

export function settleLossInsuranceRefundT(opts: {
  lost: boolean;
  insuranceArmed: boolean;
  stakeT: number;
}): number {
  if (!opts.lost || !opts.insuranceArmed) return 0;
  return lossInsuranceRefundT(opts.stakeT);
}
