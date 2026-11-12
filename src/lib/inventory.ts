/**
 * Mock / local consumable inventory (client localStorage).
 * Items: dividend buffs, Snatch 敗北30%保証 / 深淵ステーク, 未来の目, 時を削る契約.
 */

export const INVENTORY_STORAGE_KEY = "time-leak.inventory.v1";
export const INVENTORY_BUFFS_KEY = "time-leak.inventoryBuffs.v1";
export const FUTURE_EYE_TIP_KEY = "time-leak.futureEyeTip.v1";

/** Refund fraction of stake life returned on Snatch loss when item was armed. */
export const LOSS_INSURANCE_REFUND_RATIO = 0.3 as const;
/** Cap-extend adds this many hours of online-rate equivalent to the idle cap. */
export const CAP_EXTEND_HOURS = 2 as const;
export const CAP_EXTEND_TTL_MS = 24 * 60 * 60 * 1000;
/** Dividend boost multiplier on hourly rate (before offline 60%). */
export const DIVIDEND_BOOST_MULT = 1.5 as const;
export const DIVIDEND_BOOST_TTL_MS = 4 * 60 * 60 * 1000;

/** 時を削る契約: life + market move at 2× for the same wall time. */
export const TIME_PACT_TTL_MS = 15 * 60 * 1000;
export const TIME_PACT_LIFE_MULT = 2 as const;
export const TIME_PACT_MARKET_DT_MULT = 2 as const;

/** 未来の目: catch chance after tip resolves; life penalty seconds. */
export const FUTURE_EYE_CATCH_CHANCE = 0.32 as const;
export const FUTURE_EYE_PENALTY_LIFE_T = 20 * 60;
export const FUTURE_EYE_WAGE_PENALTY_MULT = 0.5 as const;
export const FUTURE_EYE_WAGE_PENALTY_TTL_MS = 30 * 60 * 1000;
/** Forced tip move strength (|Z| floor) — high upside if positioned right. */
export const FUTURE_EYE_TIP_Z = 2.35 as const;
/** Bonus life on tip success (held long into ↑ tip). */
export const FUTURE_EYE_SUCCESS_BONUS_T = 12 * 60;

export type InventoryItemId =
  | "loss_insurance_30"
  | "abyss_stake_90"
  | "dividend_cap_extend"
  | "dividend_boost"
  | "future_eye"
  | "time_pact";

export type InventoryCounts = Record<InventoryItemId, number>;

export type ActiveBuffs = {
  /** Cap extend expiry (epoch ms); null = inactive. */
  capExtendUntilMs: number | null;
  /** Extra hours added to idle cap while buff active. */
  capExtendExtraHours: number;
  /** Dividend boost expiry. */
  boostUntilMs: number | null;
  boostMult: number;
  /** 時を削る契約 expiry. */
  timePactUntilMs: number | null;
  /** Wage penalty after 未来の目「バレて」. */
  wagePenaltyUntilMs: number | null;
  wagePenaltyMult: number;
};

export type FutureEyeTip = {
  assetId: string;
  /** +1 up / −1 down for the next mock tick. */
  direction: 1 | -1;
  createdAtMs: number;
};

const DEFAULT_COUNTS: InventoryCounts = {
  loss_insurance_30: 1,
  abyss_stake_90: 1,
  dividend_cap_extend: 1,
  dividend_boost: 1,
  future_eye: 0,
  time_pact: 0,
};

const EMPTY_BUFFS: ActiveBuffs = {
  capExtendUntilMs: null,
  capExtendExtraHours: 0,
  boostUntilMs: null,
  boostMult: 1,
  timePactUntilMs: null,
  wagePenaltyUntilMs: null,
  wagePenaltyMult: 1,
};

/** Liquid names for insider tips (avoid indexes / slow real-estate). */
export const FUTURE_EYE_ASSET_POOL = [
  "AAPL",
  "TSLA",
  "NVDA",
  "GOOGL",
  "AMZN",
  "META",
  "MSFT",
  "BTC",
  "ETH",
  "SOL",
] as const;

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
    id: "abyss_stake_90",
    nameKey: "itemAbyssStake",
    blurbKey: "itemAbyssStakeBlurb",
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
  {
    id: "future_eye",
    nameKey: "itemFutureEye",
    blurbKey: "itemFutureEyeBlurb",
  },
  {
    id: "time_pact",
    nameKey: "itemTimePact",
    blurbKey: "itemTimePactBlurb",
  },
];

function emptyCounts(): InventoryCounts {
  return {
    loss_insurance_30: 0,
    abyss_stake_90: 0,
    dividend_cap_extend: 0,
    dividend_boost: 0,
    future_eye: 0,
    time_pact: 0,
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

/** Mock ad reward — grant ×1 of each new demo item. */
export function grantMockAdInventory(): InventoryCounts {
  grantInventoryItem("future_eye", 1);
  grantInventoryItem("time_pact", 1);
  return readInventory();
}

/** Consume one; returns false if none owned. */
export function consumeInventoryItem(id: InventoryItemId): boolean {
  const inv = readInventory();
  if ((inv[id] ?? 0) < 1) return false;
  inv[id] -= 1;
  writeInventory(inv);
  return true;
}

function expireBuffs(buffs: ActiveBuffs, nowMs: number): ActiveBuffs {
  const next = { ...buffs };
  if (next.capExtendUntilMs != null && next.capExtendUntilMs <= nowMs) {
    next.capExtendUntilMs = null;
    next.capExtendExtraHours = 0;
  }
  if (next.boostUntilMs != null && next.boostUntilMs <= nowMs) {
    next.boostUntilMs = null;
    next.boostMult = 1;
  }
  if (next.timePactUntilMs != null && next.timePactUntilMs <= nowMs) {
    next.timePactUntilMs = null;
  }
  if (next.wagePenaltyUntilMs != null && next.wagePenaltyUntilMs <= nowMs) {
    next.wagePenaltyUntilMs = null;
    next.wagePenaltyMult = 1;
  }
  return next;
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
      timePactUntilMs:
        typeof o.timePactUntilMs === "number" ? o.timePactUntilMs : null,
      wagePenaltyUntilMs:
        typeof o.wagePenaltyUntilMs === "number" ? o.wagePenaltyUntilMs : null,
      wagePenaltyMult:
        Number(o.wagePenaltyMult) > 0 ? Number(o.wagePenaltyMult) : 1,
    };
    return expireBuffs(buffs, nowMs);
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

export function isTimePactActive(nowMs: number = Date.now()): boolean {
  const b = readActiveBuffs(nowMs);
  return b.timePactUntilMs != null && b.timePactUntilMs > nowMs;
}

/** Effective hourly mult including boost and wage penalty. */
export function effectiveWageMult(nowMs: number = Date.now()): number {
  const b = readActiveBuffs(nowMs);
  let mult = 1;
  if (b.boostUntilMs != null && b.boostUntilMs > nowMs) {
    mult *= b.boostMult > 0 ? b.boostMult : 1;
  }
  if (b.wagePenaltyUntilMs != null && b.wagePenaltyUntilMs > nowMs) {
    mult *= b.wagePenaltyMult > 0 ? b.wagePenaltyMult : 1;
  }
  return mult;
}

/** Activate cap-extend from inventory (consumes 1). */
export function useCapExtend(nowMs: number = Date.now()): boolean {
  if (!consumeInventoryItem("dividend_cap_extend")) return false;
  const cur = readActiveBuffs(nowMs);
  const until =
    Math.max(cur.capExtendUntilMs ?? nowMs, nowMs) + CAP_EXTEND_TTL_MS;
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

/** Activate 時を削る契約 (consumes 1). */
export function useTimePact(nowMs: number = Date.now()): boolean {
  if (!consumeInventoryItem("time_pact")) return false;
  const cur = readActiveBuffs(nowMs);
  const until =
    Math.max(cur.timePactUntilMs ?? nowMs, nowMs) + TIME_PACT_TTL_MS;
  writeBuffs({
    ...cur,
    timePactUntilMs: until,
  });
  return true;
}

export function readFutureEyeTip(): FutureEyeTip | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(FUTURE_EYE_TIP_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<FutureEyeTip>;
    if (typeof o.assetId !== "string" || !o.assetId) return null;
    if (o.direction !== 1 && o.direction !== -1) return null;
    return {
      assetId: o.assetId,
      direction: o.direction,
      createdAtMs:
        typeof o.createdAtMs === "number" ? o.createdAtMs : Date.now(),
    };
  } catch {
    return null;
  }
}

export function writeFutureEyeTip(tip: FutureEyeTip | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!tip) {
      window.localStorage.removeItem(FUTURE_EYE_TIP_KEY);
      return;
    }
    window.localStorage.setItem(FUTURE_EYE_TIP_KEY, JSON.stringify(tip));
  } catch {
    /* */
  }
}

/**
 * Consume 未来の目 and arm a next-move tip for Invest.
 * Returns null if none owned or a tip is already armed.
 */
export function useFutureEye(
  nowMs: number = Date.now(),
  random: () => number = Math.random
): FutureEyeTip | null {
  if (readFutureEyeTip()) return null;
  if (!consumeInventoryItem("future_eye")) return null;
  const pool = FUTURE_EYE_ASSET_POOL;
  const assetId = pool[Math.floor(random() * pool.length)] ?? "AAPL";
  const direction: 1 | -1 = random() < 0.5 ? 1 : -1;
  const tip: FutureEyeTip = { assetId, direction, createdAtMs: nowMs };
  writeFutureEyeTip(tip);
  return tip;
}

export type FutureEyeResolveResult = {
  caught: boolean;
  /** Prefer life hit; wage hit when random says so. */
  penalty: "life" | "wage" | null;
  successBonusT: number;
};

/**
 * After the tipped tick applies: clear tip, roll catch, optional success bonus.
 * `heldAmount` = shares of tipped asset after the move.
 */
export function resolveFutureEyeTip(opts: {
  tip: FutureEyeTip;
  heldAmount: number;
  random?: () => number;
  nowMs?: number;
}): FutureEyeResolveResult {
  const random = opts.random ?? Math.random;
  const nowMs = opts.nowMs ?? Date.now();
  writeFutureEyeTip(null);

  const alignedLong = opts.tip.direction === 1 && opts.heldAmount > 0;
  const alignedFlat = opts.tip.direction === -1 && opts.heldAmount <= 0;
  const successBonusT =
    alignedLong || alignedFlat ? FUTURE_EYE_SUCCESS_BONUS_T : 0;

  const caught = random() < FUTURE_EYE_CATCH_CHANCE;
  if (!caught) {
    return { caught: false, penalty: null, successBonusT };
  }

  // 55% life / 45% wage when caught.
  if (random() < 0.55) {
    return { caught: true, penalty: "life", successBonusT };
  }
  const cur = readActiveBuffs(nowMs);
  writeBuffs({
    ...cur,
    wagePenaltyUntilMs: nowMs + FUTURE_EYE_WAGE_PENALTY_TTL_MS,
    wagePenaltyMult: FUTURE_EYE_WAGE_PENALTY_MULT,
  });
  return { caught: true, penalty: "wage", successBonusT };
}

export function applyFutureEyeLifePenalty(): number {
  return FUTURE_EYE_PENALTY_LIFE_T;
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
