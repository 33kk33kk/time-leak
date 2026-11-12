/**
 * Display name + hidden internal level (login drop tables only).
 * Level is NEVER shown in UI.
 */

import { isBannedDisplayName } from "@/lib/bannedUsernames";

export const PROFILE_STORAGE_KEY = "time-leak.profile.v1";
export const LIFETIME_EARNED_KEY = "time-leak.lifetimeEarnedT";

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 16;
/** Name change cooldown after first set (ms). */
export const NAME_CHANGE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export type PlayerProfile = {
  displayName: string;
  /** Epoch ms of last name change (or first set). */
  nameChangedAtMs: number | null;
  /** True after the player has set a custom name at least once. */
  nameSet: boolean;
};

const DEFAULT_PROFILE: PlayerProfile = {
  displayName: "自分",
  nameChangedAtMs: null,
  nameSet: false,
};

/** SSR-safe seed — never reads localStorage. */
export function defaultPlayerProfile(): PlayerProfile {
  return { ...DEFAULT_PROFILE };
}

function readJson<T>(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw == null) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota */
  }
}

export function normalizeDisplayName(raw: string): string {
  // Strip zero-width / bidi tricks before store; collapse whitespace.
  return raw
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF\u00AD\u2060\u200E\u200F]/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * @returns null if ok, else reason key: `len` | `banned`
 */
export function validateDisplayName(raw: string): "len" | "banned" | null {
  const name = normalizeDisplayName(raw);
  if (name.length < DISPLAY_NAME_MIN || name.length > DISPLAY_NAME_MAX) {
    return "len";
  }
  if (isBannedDisplayName(name)) return "banned";
  return null;
}

export function readProfile(): PlayerProfile {
  const raw = readJson(PROFILE_STORAGE_KEY);
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PROFILE };
  const o = raw as Record<string, unknown>;
  const displayName =
    typeof o.displayName === "string" && o.displayName.trim()
      ? normalizeDisplayName(o.displayName).slice(0, DISPLAY_NAME_MAX)
      : DEFAULT_PROFILE.displayName;
  const nameChangedAtMs =
    typeof o.nameChangedAtMs === "number" && Number.isFinite(o.nameChangedAtMs)
      ? o.nameChangedAtMs
      : null;
  return {
    displayName,
    nameChangedAtMs,
    nameSet: Boolean(o.nameSet),
  };
}

export function writeProfile(profile: PlayerProfile): void {
  writeJson(PROFILE_STORAGE_KEY, profile);
}

export function canChangeDisplayName(
  nowMs: number = Date.now()
): { ok: true } | { ok: false; nextAtMs: number } {
  const p = readProfile();
  if (!p.nameSet || p.nameChangedAtMs == null) return { ok: true };
  const next = p.nameChangedAtMs + NAME_CHANGE_COOLDOWN_MS;
  if (nowMs >= next) return { ok: true };
  return { ok: false, nextAtMs: next };
}

/** First set free; later changes require 7-day cooldown. */
export function setDisplayName(
  raw: string,
  nowMs: number = Date.now()
):
  | { ok: true; profile: PlayerProfile }
  | { ok: false; reason: "len" | "banned" | "cooldown" } {
  const bad = validateDisplayName(raw);
  if (bad) return { ok: false, reason: bad };
  const gate = canChangeDisplayName(nowMs);
  if (!gate.ok) return { ok: false, reason: "cooldown" };
  const profile: PlayerProfile = {
    displayName: normalizeDisplayName(raw),
    nameChangedAtMs: nowMs,
    nameSet: true,
  };
  writeProfile(profile);
  return { ok: true, profile };
}

export function readLifetimeEarnedT(): number {
  if (typeof window === "undefined") return 0;
  try {
    const n = Number(window.localStorage.getItem(LIFETIME_EARNED_KEY));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function addLifetimeEarnedT(deltaT: number): number {
  const add = Math.max(0, Math.floor(Number(deltaT)) || 0);
  const next = readLifetimeEarnedT() + add;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LIFETIME_EARNED_KEY, String(next));
    } catch {
      /* */
    }
  }
  return next;
}

/**
 * Hidden internal level — UI must never display this number.
 * `1 + floor(lifetime earned life-hours / 24)`.
 */
export function internalLevelFromEarnedT(earnedT: number): number {
  const hours = Math.max(0, Math.floor(earnedT) / 3600);
  return 1 + Math.floor(hours / 24);
}

export function readInternalLevel(): number {
  return internalLevelFromEarnedT(readLifetimeEarnedT());
}

/** Drop-table band only (still not shown). */
export type LevelBand = "low" | "mid" | "high";

export function levelBand(level: number): LevelBand {
  if (level >= 26) return "high";
  if (level >= 11) return "mid";
  return "low";
}
