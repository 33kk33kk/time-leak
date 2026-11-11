/**
 * Best Snatch highlights — up to 3 saved matches (overwrite allowed).
 * Private by default; public flag stored for future spectate.
 */

export const BEST_SNATCH_KEY = "time-leak.bestSnatch.v1";
export const BEST_SNATCH_MAX = 3 as const;

export type BestSnatchRound = {
  round: number;
  commitYou: number;
  commitOpp: number;
  result: "win" | "lose" | "tie";
};

export type BestSnatchEntry = {
  id: string;
  savedAtMs: number;
  stakeT: number;
  outcome: "win" | "lose" | "draw";
  deltaT: number;
  winsYou: number;
  winsOpp: number;
  bankYou: number;
  bankOpp: number;
  rounds: BestSnatchRound[];
  /** Private storage first; public reserved for later spectate. */
  isPublic: boolean;
};

function readAll(): BestSnatchEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(BEST_SNATCH_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as BestSnatchEntry[];
    if (!Array.isArray(arr)) return [];
    return arr.slice(0, BEST_SNATCH_MAX);
  } catch {
    return [];
  }
}

function writeAll(entries: BestSnatchEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      BEST_SNATCH_KEY,
      JSON.stringify(entries.slice(0, BEST_SNATCH_MAX))
    );
  } catch {
    /* */
  }
}

export function listBestSnatch(): BestSnatchEntry[] {
  return readAll();
}

export function getBestSnatch(id: string): BestSnatchEntry | null {
  return readAll().find((e) => e.id === id) ?? null;
}

/** Insert at front; drop oldest beyond max. */
export function saveBestSnatch(
  entry: Omit<BestSnatchEntry, "id" | "savedAtMs"> & {
    id?: string;
    savedAtMs?: number;
  }
): BestSnatchEntry {
  const full: BestSnatchEntry = {
    ...entry,
    id: entry.id ?? crypto.randomUUID(),
    savedAtMs: entry.savedAtMs ?? Date.now(),
    isPublic: Boolean(entry.isPublic),
    rounds: entry.rounds ?? [],
  };
  const next = [full, ...readAll().filter((e) => e.id !== full.id)].slice(
    0,
    BEST_SNATCH_MAX
  );
  writeAll(next);
  return full;
}

export function overwriteBestSnatchSlot(
  slotIndex: number,
  entry: Omit<BestSnatchEntry, "id" | "savedAtMs"> & {
    id?: string;
    savedAtMs?: number;
  }
): BestSnatchEntry {
  const list = readAll();
  const full: BestSnatchEntry = {
    ...entry,
    id: entry.id ?? crypto.randomUUID(),
    savedAtMs: entry.savedAtMs ?? Date.now(),
    isPublic: Boolean(entry.isPublic),
    rounds: entry.rounds ?? [],
  };
  const next = [...list];
  if (slotIndex >= 0 && slotIndex < next.length) {
    next[slotIndex] = full;
  } else if (next.length < BEST_SNATCH_MAX) {
    next.push(full);
  } else {
    next[BEST_SNATCH_MAX - 1] = full;
  }
  writeAll(next.slice(0, BEST_SNATCH_MAX));
  return full;
}

export function setBestSnatchPublic(id: string, isPublic: boolean): void {
  const list = readAll().map((e) =>
    e.id === id ? { ...e, isPublic: Boolean(isPublic) } : e
  );
  writeAll(list);
}

export function deleteBestSnatch(id: string): void {
  writeAll(readAll().filter((e) => e.id !== id));
}
