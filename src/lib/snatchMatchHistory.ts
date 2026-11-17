/**
 * Time Snatch match log: result + rating only, localStorage.
 */

export const SNATCH_MATCH_HISTORY_KEY = "time-leak.snatchMatchHistory.v1";
export const SNATCH_MATCH_HISTORY_MAX = 20;
export const SNATCH_MATCH_HISTORY_SHOW = 8;

export type SnatchMatchHistoryEntry = {
  id: string;
  atMs: number;
  outcome: "win" | "lose" | "draw";
  ratingBefore: number;
  ratingAfter: number;
};

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalize(raw: unknown): SnatchMatchHistoryEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const outcome =
    o.outcome === "win" || o.outcome === "lose" || o.outcome === "draw"
      ? o.outcome
      : null;
  const ratingBefore = Math.round(Number(o.ratingBefore));
  const ratingAfter = Math.round(Number(o.ratingAfter));
  if (!outcome || !Number.isFinite(ratingBefore) || !Number.isFinite(ratingAfter)) {
    return null;
  }
  return {
    id: typeof o.id === "string" && o.id ? o.id : newId(),
    atMs:
      typeof o.atMs === "number" && Number.isFinite(o.atMs) ? o.atMs : Date.now(),
    outcome,
    ratingBefore,
    ratingAfter,
  };
}

export function listSnatchMatchHistory(): SnatchMatchHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SNATCH_MATCH_HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    return arr
      .map(normalize)
      .filter((e): e is SnatchMatchHistoryEntry => e != null)
      .slice(0, SNATCH_MATCH_HISTORY_MAX);
  } catch {
    return [];
  }
}

export function appendSnatchMatchHistory(entry: {
  outcome: "win" | "lose" | "draw";
  ratingBefore: number;
  ratingAfter: number;
}): SnatchMatchHistoryEntry {
  const row: SnatchMatchHistoryEntry = {
    id: newId(),
    atMs: Date.now(),
    outcome: entry.outcome,
    ratingBefore: Math.round(entry.ratingBefore),
    ratingAfter: Math.round(entry.ratingAfter),
  };
  if (typeof window === "undefined") return row;
  const next = [row, ...listSnatchMatchHistory()].slice(
    0,
    SNATCH_MATCH_HISTORY_MAX
  );
  try {
    window.localStorage.setItem(
      SNATCH_MATCH_HISTORY_KEY,
      JSON.stringify(next)
    );
  } catch {
    /* */
  }
  return row;
}

/** Chronological rating path for the given newest-first rows. */
export function snatchRatingSeries(
  entries: SnatchMatchHistoryEntry[]
): number[] {
  if (entries.length === 0) return [];
  const chrono = [...entries].reverse();
  return [chrono[0]!.ratingBefore, ...chrono.map((e) => e.ratingAfter)];
}
