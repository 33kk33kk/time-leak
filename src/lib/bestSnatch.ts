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
  /** Optional bank / score after this round (newer saves). */
  bankYouAfter?: number;
  bankOppAfter?: number;
  winsYouAfter?: number;
  winsOppAfter?: number;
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
  /** Win payout split when saved from a win (ghost display only). */
  baseVictory?: number;
  bankBonus?: number;
  /** Private storage first; public reserved for later spectate. */
  isPublic: boolean;
};

function normalizeEntry(raw: unknown): BestSnatchEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string") return null;
  const roundsRaw = Array.isArray(o.rounds) ? o.rounds : [];
  const rounds: BestSnatchRound[] = [];
  for (let i = 0; i < roundsRaw.length; i++) {
    const r = roundsRaw[i];
    if (!r || typeof r !== "object") continue;
    const rr = r as Record<string, unknown>;
    const result =
      rr.result === "win" || rr.result === "lose" || rr.result === "tie"
        ? rr.result
        : null;
    if (!result) continue;
    const row: BestSnatchRound = {
      round:
        typeof rr.round === "number" && Number.isFinite(rr.round)
          ? Math.floor(rr.round)
          : i + 1,
      commitYou: Math.max(0, Math.floor(Number(rr.commitYou) || 0)),
      commitOpp: Math.max(0, Math.floor(Number(rr.commitOpp) || 0)),
      result,
    };
    if (typeof rr.bankYouAfter === "number")
      row.bankYouAfter = Math.floor(rr.bankYouAfter);
    if (typeof rr.bankOppAfter === "number")
      row.bankOppAfter = Math.floor(rr.bankOppAfter);
    if (typeof rr.winsYouAfter === "number")
      row.winsYouAfter = Math.floor(rr.winsYouAfter);
    if (typeof rr.winsOppAfter === "number")
      row.winsOppAfter = Math.floor(rr.winsOppAfter);
    rounds.push(row);
  }

  const outcome =
    o.outcome === "win" || o.outcome === "lose" || o.outcome === "draw"
      ? o.outcome
      : "draw";

  return {
    id: o.id,
    savedAtMs:
      typeof o.savedAtMs === "number" && Number.isFinite(o.savedAtMs)
        ? o.savedAtMs
        : Date.now(),
    stakeT: Math.max(0, Math.floor(Number(o.stakeT) || 0)),
    outcome,
    deltaT: Math.floor(Number(o.deltaT) || 0),
    winsYou: Math.max(0, Math.floor(Number(o.winsYou) || 0)),
    winsOpp: Math.max(0, Math.floor(Number(o.winsOpp) || 0)),
    bankYou: Math.max(0, Math.floor(Number(o.bankYou) || 0)),
    bankOpp: Math.max(0, Math.floor(Number(o.bankOpp) || 0)),
    rounds,
    baseVictory:
      typeof o.baseVictory === "number"
        ? Math.max(0, Math.floor(o.baseVictory))
        : undefined,
    bankBonus:
      typeof o.bankBonus === "number"
        ? Math.max(0, Math.floor(o.bankBonus))
        : undefined,
    isPublic: Boolean(o.isPublic),
  };
}

function readAll(): BestSnatchEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(BEST_SNATCH_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown[];
    if (!Array.isArray(arr)) return [];
    return arr
      .map(normalizeEntry)
      .filter((e): e is BestSnatchEntry => e != null)
      .slice(0, BEST_SNATCH_MAX);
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
