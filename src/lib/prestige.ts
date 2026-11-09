/**
 * Prestige / 浪費 — burn life for status flex (titles, chip flair, VIP vanity).
 */

import type { MessageKey } from "@/lib/i18n/messages";

export const PRESTIGE_OWNED_KEY = "time-leak.prestigeOwned";
export const PRESTIGE_TITLE_KEY = "time-leak.prestigeTitle";
export const PRESTIGE_FLAIR_KEY = "time-leak.prestigeFlair";
export const PRESTIGE_WASTED_KEY = "time-leak.wastedT";
export const PRESTIGE_VIP_PREF_KEY = "time-leak.vipTablePref";

/** Extra life burned to enter VIP Snatch table (vanity). */
export const VIP_ENTRY_FEE_T = 1_800;

export type PrestigeKind = "title" | "flair" | "pass";

export type PrestigeItemId =
  | "title_waster"
  | "title_thief"
  | "title_noble"
  | "title_king"
  | "flair_crimson"
  | "flair_gilt"
  | "flair_void"
  | "pass_vip";

export type PrestigeItem = {
  id: PrestigeItemId;
  kind: PrestigeKind;
  /** Cost in life-seconds. */
  costT: number;
  nameKey: MessageKey;
  blurbKey: MessageKey;
  /** Accent for badges / chip. */
  accent: string;
};

export const PRESTIGE_CATALOG: PrestigeItem[] = [
  {
    id: "title_waster",
    kind: "title",
    costT: 600,
    nameKey: "prestigeTitleWaster",
    blurbKey: "prestigeTitleWasterBlurb",
    accent: "#b4142a",
  },
  {
    id: "title_thief",
    kind: "title",
    costT: 1_800,
    nameKey: "prestigeTitleThief",
    blurbKey: "prestigeTitleThiefBlurb",
    accent: "#5a534c",
  },
  {
    id: "title_noble",
    kind: "title",
    costT: 3_600,
    nameKey: "prestigeTitleNoble",
    blurbKey: "prestigeTitleNobleBlurb",
    accent: "#8a6a12",
  },
  {
    id: "title_king",
    kind: "title",
    costT: 7_200,
    nameKey: "prestigeTitleKing",
    blurbKey: "prestigeTitleKingBlurb",
    accent: "#7a3a28",
  },
  {
    id: "flair_crimson",
    kind: "flair",
    costT: 900,
    nameKey: "prestigeFlairCrimson",
    blurbKey: "prestigeFlairCrimsonBlurb",
    accent: "#b4142a",
  },
  {
    id: "flair_gilt",
    kind: "flair",
    costT: 1_800,
    nameKey: "prestigeFlairGilt",
    blurbKey: "prestigeFlairGiltBlurb",
    accent: "#8a6a12",
  },
  {
    id: "flair_void",
    kind: "flair",
    costT: 3_600,
    nameKey: "prestigeFlairVoid",
    blurbKey: "prestigeFlairVoidBlurb",
    accent: "#1a1511",
  },
  {
    id: "pass_vip",
    kind: "pass",
    costT: 3_600,
    nameKey: "prestigePassVip",
    blurbKey: "prestigePassVipBlurb",
    accent: "#7a3a28",
  },
];

const CATALOG_BY_ID = Object.fromEntries(
  PRESTIGE_CATALOG.map((i) => [i.id, i])
) as Record<PrestigeItemId, PrestigeItem>;

export function getPrestigeItem(id: string): PrestigeItem | null {
  return (CATALOG_BY_ID as Record<string, PrestigeItem | undefined>)[id] ?? null;
}

export function isPrestigeItemId(id: string): id is PrestigeItemId {
  return id in CATALOG_BY_ID;
}

function readJsonArray(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string");
  } catch {
    return [];
  }
}

export function readOwnedPrestige(): PrestigeItemId[] {
  return readJsonArray(PRESTIGE_OWNED_KEY).filter(isPrestigeItemId);
}

export function writeOwnedPrestige(ids: PrestigeItemId[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PRESTIGE_OWNED_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

export function ownsPrestige(id: PrestigeItemId): boolean {
  return readOwnedPrestige().includes(id);
}

export function readEquippedTitle(): PrestigeItemId | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PRESTIGE_TITLE_KEY);
    if (raw && isPrestigeItemId(raw) && getPrestigeItem(raw)?.kind === "title") {
      return raw;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function writeEquippedTitle(id: PrestigeItemId | null): void {
  if (typeof window === "undefined") return;
  try {
    if (id == null) window.localStorage.removeItem(PRESTIGE_TITLE_KEY);
    else window.localStorage.setItem(PRESTIGE_TITLE_KEY, id);
  } catch {
    /* ignore */
  }
}

export function readEquippedFlair(): PrestigeItemId | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PRESTIGE_FLAIR_KEY);
    if (raw && isPrestigeItemId(raw) && getPrestigeItem(raw)?.kind === "flair") {
      return raw;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function writeEquippedFlair(id: PrestigeItemId | null): void {
  if (typeof window === "undefined") return;
  try {
    if (id == null) window.localStorage.removeItem(PRESTIGE_FLAIR_KEY);
    else window.localStorage.setItem(PRESTIGE_FLAIR_KEY, id);
  } catch {
    /* ignore */
  }
}

export function readWastedT(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(PRESTIGE_WASTED_KEY);
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function writeWastedT(n: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      PRESTIGE_WASTED_KEY,
      String(Math.max(0, Math.floor(n)))
    );
  } catch {
    /* ignore */
  }
}

export function addWastedT(delta: number): number {
  const next = readWastedT() + Math.max(0, Math.floor(delta));
  writeWastedT(next);
  return next;
}

export function readVipPref(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PRESTIGE_VIP_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeVipPref(on: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PRESTIGE_VIP_PREF_KEY, on ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function clearPrestige(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PRESTIGE_OWNED_KEY);
    window.localStorage.removeItem(PRESTIGE_TITLE_KEY);
    window.localStorage.removeItem(PRESTIGE_FLAIR_KEY);
    window.localStorage.removeItem(PRESTIGE_WASTED_KEY);
    window.localStorage.removeItem(PRESTIGE_VIP_PREF_KEY);
  } catch {
    /* ignore */
  }
}

/** Purchase: mark owned, equip if title/flair, bump wasted. Caller drains life. */
export function applyPrestigePurchase(id: PrestigeItemId): PrestigeItem {
  const item = CATALOG_BY_ID[id];
  const owned = readOwnedPrestige();
  if (!owned.includes(id)) {
    writeOwnedPrestige([...owned, id]);
  }
  if (item.kind === "title") writeEquippedTitle(id);
  if (item.kind === "flair") writeEquippedFlair(id);
  addWastedT(item.costT);
  return item;
}

export type PrestigeSnapshot = {
  owned: PrestigeItemId[];
  titleId: PrestigeItemId | null;
  flairId: PrestigeItemId | null;
  wastedT: number;
  vipPref: boolean;
  hasVipPass: boolean;
};

export function readPrestigeSnapshot(): PrestigeSnapshot {
  const owned = readOwnedPrestige();
  return {
    owned,
    titleId: readEquippedTitle(),
    flairId: readEquippedFlair(),
    wastedT: readWastedT(),
    vipPref: readVipPref(),
    hasVipPass: owned.includes("pass_vip"),
  };
}
