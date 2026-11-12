/** Locked design defaults for Territory MVP. */

/** Base empty / foothold price = 1 hour of life (seconds). */
export const BASE_PRICE_T = 3_600;

/** Raid compounding: prior × 1.2^n (n = raidCount after claim). */
export const RAID_FACTOR = 1.2;

/** ~400 hex field (20×20 axial rectangle). */
export const HEX_COLS = 20;
export const HEX_ROWS = 20;

/** Keep this many foothold-reserved empty tiles mid-season. */
export const FOOTHOLD_POOL_TARGET = 10;
export const FOOTHOLD_POOL_MIN = 8;
export const FOOTHOLD_POOL_MAX = 12;

/** Personal income: every 12h, 1% of that hex’s purchase price. */
export const INCOME_INTERVAL_MS = 12 * 60 * 60 * 1000;
export const INCOME_RATE = 0.01;

/** Season ≈ 1 month. */
export const SEASON_MS = 30 * 24 * 60 * 60 * 1000;

export const FACTION_MAX_MEMBERS = 10;

export const FACTION_NAME_MIN = 2;
export const FACTION_NAME_MAX = 12;

export const TERRITORY_STORAGE_KEY = "time-leak.territory.v1";
export const TERRITORY_PLAYER_KEY = "time-leak.territory.playerId";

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

/** Pointy-top hex geometry (SVG units). */
export const HEX_SIZE = 18;
export const HEX_HORIZ = Math.sqrt(3) * HEX_SIZE;
export const HEX_VERT = (3 / 2) * HEX_SIZE;
