/** Locked design defaults for Territory MVP. */

/** Base empty / foothold price = 1 hour of life (seconds) at AREA_PRICE_REF. */
export const BASE_PRICE_T = 3_600;

/** Raid compounding: prior × 1.2^n (n = raidCount after claim). */
export const RAID_FACTOR = 1.2;

/**
 * Reference land area for BASE_PRICE_T.
 * Empty buy cost = round(BASE_PRICE_T * region.area / AREA_PRICE_REF).
 * `area` is geometric (shoelace / AREA_GEO_DIVISOR).
 */
export const AREA_PRICE_REF = 110;

/** Divide SVG shoelace area to get persisted 土地の広さ units. */
export const AREA_GEO_DIVISOR = 18;

/** Per-region footprint scale range (shared-vertex average → visible size mix). */
export const REGION_SCALE_MIN = 0.52;
export const REGION_SCALE_MAX = 1.58;

/** Playable region target for organic continent (not a rectangle). */
export const TARGET_HEX_COUNT = 1000;

/** Stable seed so fresh installs share the same landmass silhouette. */
export const MAP_LAYOUT_SEED = 0x7e99_a1c3;

/** Prefects border jitter (shared-corner noise) — bump with geometry changes. */
export const REGION_BORDER_SEED = 0x51f3_c0de;

/** Bumped when map shape / hex geometry / area schema changes. */
export const TERRITORY_STATE_VERSION = 5 as const;

/** Keep this many foothold-reserved empty tiles mid-season. */
export const FOOTHOLD_POOL_TARGET = 16;
export const FOOTHOLD_POOL_MIN = 12;
export const FOOTHOLD_POOL_MAX = 20;

/** Personal income: every 12h, 1% of that hex’s purchase price. */
export const INCOME_INTERVAL_MS = 12 * 60 * 60 * 1000;
export const INCOME_RATE = 0.01;

/** Season ≈ 1 month. */
export const SEASON_MS = 30 * 24 * 60 * 60 * 1000;

export const FACTION_MAX_MEMBERS = 10;

/** How many shuffled, joinable factions to surface as recommendations. */
export const FACTION_REC_COUNT = 3;

export const FACTION_NAME_MIN = 2;
export const FACTION_NAME_MAX = 12;

export const TERRITORY_STORAGE_KEY = "time-leak.territory.v5";
export const TERRITORY_PLAYER_KEY = "time-leak.territory.playerId";
/** Legacy keys — cleared on boot so old maps do not linger. */
export const TERRITORY_STORAGE_KEY_LEGACY = "time-leak.territory.v1";
export const TERRITORY_STORAGE_KEY_LEGACY_V2 = "time-leak.territory.v2";
export const TERRITORY_STORAGE_KEY_LEGACY_V3 = "time-leak.territory.v3";
export const TERRITORY_STORAGE_KEY_LEGACY_V4 = "time-leak.territory.v4";

/** High-contrast faction palette on dark (avoid gray mud). */
export const FACTION_COLORS = [
  "#5dcca0",
  "#5a9ad4",
  "#d4b44a",
  "#e0455f",
  "#c77dff",
  "#4fd1c5",
  "#f6ad55",
  "#63b3ed",
  "#fc8181",
  "#9ae6b4",
] as const;

/**
 * Pointy-top hex geometry (SVG units).
 * Size ~28 → ~48px flat-to-flat — phone-friendly tap targets.
 */
export const HEX_SIZE = 28;
export const HEX_HORIZ = Math.sqrt(3) * HEX_SIZE;
export const HEX_VERT = (3 / 2) * HEX_SIZE;
