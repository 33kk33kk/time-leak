/**
 * Best Snatch highlights — up to 3 saved matches (overwrite allowed).
 * v2 stores a full turn timeline + names for usable replay.
 */

export const BEST_SNATCH_KEY = "time-leak.bestSnatch.v2";
export const BEST_SNATCH_KEY_LEGACY = "time-leak.bestSnatch.v1";
export const BEST_SNATCH_MAX = 3 as const;

export type BestSnatchRound = {
  round: number;
  /** Points committed this turn. */
  commitYou: number;
  commitOpp: number;
  /** Who won the turn from your POV. */
  result: "win" | "lose" | "tie";
  /** Running round-wins after this turn. */
  winsYouAfter: number;
  winsOppAfter: number;
  /** Remaining duel bank after this turn. */
  bankYouAfter: number;
  bankOppAfter: number;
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
  youName: string;
  oppName: string;
  /** Win payout split when saved from a win (ghost display only). */
  baseVictory?: number;
  bankBonus?: number;
  isPublic: boolean;
};

const RIVAL_POOL = [
  "影野",
  "刹那",
  "零士",
  "紅蓮",
  "夜叉",
  "蒼月",
  "黒羽",
  "白狼",
  "雷切",
  "冥王",
] as const;

const RIVAL_POOL_EN = [
  "Kageno",
  "Setsuna",
  "Reiji",
  "Guren",
  "Yasha",
  "Sougetsu",
  "Kuroha",
  "Byakuro",
  "Raikiri",
  "Meioh",
] as const;

/** Stable fictional rival label from a match/room seed. */
export function rivalDisplayName(
  seed: string,
  locale: "ja" | "en" = "ja"
): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const pool = locale === "en" ? RIVAL_POOL_EN : RIVAL_POOL;
  return pool[h % pool.length]!;
}

function normalizeRound(raw: unknown, index: number): BestSnatchRound | null {
  if (!raw || typeof raw !== "object") return null;
  const rr = raw as Record<string, unknown>;
  const result =
    rr.result === "win" || rr.result === "lose" || rr.result === "tie"
      ? rr.result
      : null;
  if (!result) return null;
  const commitYou = Math.max(0, Math.floor(Number(rr.commitYou) || 0));
  const commitOpp = Math.max(0, Math.floor(Number(rr.commitOpp) || 0));
  return {
    round:
      typeof rr.round === "number" && Number.isFinite(rr.round)
        ? Math.floor(rr.round)
        : index + 1,
    commitYou,
    commitOpp,
    result,
    winsYouAfter: Math.max(0, Math.floor(Number(rr.winsYouAfter) || 0)),
    winsOppAfter: Math.max(0, Math.floor(Number(rr.winsOppAfter) || 0)),
    bankYouAfter: Math.max(0, Math.floor(Number(rr.bankYouAfter) || 0)),
    bankOppAfter: Math.max(0, Math.floor(Number(rr.bankOppAfter) || 0)),
  };
}

function normalizeEntry(raw: unknown): BestSnatchEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string") return null;
  const roundsRaw = Array.isArray(o.rounds) ? o.rounds : [];
  const rounds: BestSnatchRound[] = [];
  for (let i = 0; i < roundsRaw.length; i++) {
    const row = normalizeRound(roundsRaw[i], i);
    if (row) rounds.push(row);
  }

  const outcome =
    o.outcome === "win" || o.outcome === "lose" || o.outcome === "draw"
      ? o.outcome
      : "draw";

  const stakeT = Math.max(0, Math.floor(Number(o.stakeT) || 0));
  const winsYou = Math.max(0, Math.floor(Number(o.winsYou) || 0));
  const winsOpp = Math.max(0, Math.floor(Number(o.winsOpp) || 0));

  return {
    id: o.id,
    savedAtMs:
      typeof o.savedAtMs === "number" && Number.isFinite(o.savedAtMs)
        ? o.savedAtMs
        : Date.now(),
    stakeT,
    outcome,
    deltaT: Math.floor(Number(o.deltaT) || 0),
    winsYou,
    winsOpp,
    bankYou: Math.max(0, Math.floor(Number(o.bankYou) || 0)),
    bankOpp: Math.max(0, Math.floor(Number(o.bankOpp) || 0)),
    rounds,
    youName:
      typeof o.youName === "string" && o.youName.trim()
        ? o.youName.trim().slice(0, 16)
        : "自分",
    oppName:
      typeof o.oppName === "string" && o.oppName.trim()
        ? o.oppName.trim().slice(0, 16)
        : rivalDisplayName(o.id),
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

function readRaw(key: string): unknown[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function readAll(): BestSnatchEntry[] {
  const primary = readRaw(BEST_SNATCH_KEY)
    .map(normalizeEntry)
    .filter((e): e is BestSnatchEntry => e != null);
  if (primary.length > 0) return primary.slice(0, BEST_SNATCH_MAX);

  // One-shot migrate legacy v1 (often empty rounds).
  const legacy = readRaw(BEST_SNATCH_KEY_LEGACY)
    .map(normalizeEntry)
    .filter((e): e is BestSnatchEntry => e != null)
    .slice(0, BEST_SNATCH_MAX);
  if (legacy.length > 0) writeAll(legacy);
  return legacy;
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

/** True when all 3 slots are filled (new save needs an explicit replace). */
export function bestSnatchSlotsFull(): boolean {
  return readAll().length >= BEST_SNATCH_MAX;
}

/**
 * Insert at front. When slots are full and `replaceId` is set, that slot is
 * removed first. Without `replaceId` on a full list, throws — UI must pick.
 */
export function saveBestSnatch(
  entry: Omit<BestSnatchEntry, "id" | "savedAtMs"> & {
    id?: string;
    savedAtMs?: number;
  },
  opts?: { replaceId?: string }
): BestSnatchEntry {
  const full: BestSnatchEntry = {
    ...entry,
    id: entry.id ?? crypto.randomUUID(),
    savedAtMs: entry.savedAtMs ?? Date.now(),
    isPublic: Boolean(entry.isPublic),
    rounds: entry.rounds ?? [],
    youName: (entry.youName || "自分").trim().slice(0, 16),
    oppName: (entry.oppName || rivalDisplayName(entry.id ?? "x")).trim().slice(0, 16),
  };
  let existing = readAll().filter((e) => e.id !== full.id);
  if (existing.length >= BEST_SNATCH_MAX) {
    const replaceId = opts?.replaceId;
    if (!replaceId || !existing.some((e) => e.id === replaceId)) {
      throw new Error("best_snatch_slots_full");
    }
    existing = existing.filter((e) => e.id !== replaceId);
  }
  const next = [full, ...existing].slice(0, BEST_SNATCH_MAX);
  writeAll(next);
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

/** Mid-match round tape backup so remounts don't lose the timeline. */
export function persistMatchRoundTape(
  matchId: string,
  rounds: BestSnatchRound[]
): void {
  if (typeof window === "undefined" || !matchId) return;
  try {
    window.sessionStorage.setItem(
      `time-leak.snatchTape.${matchId}`,
      JSON.stringify(rounds)
    );
  } catch {
    /* */
  }
}

export function readMatchRoundTape(matchId: string): BestSnatchRound[] {
  if (typeof window === "undefined" || !matchId) return [];
  try {
    const raw = window.sessionStorage.getItem(
      `time-leak.snatchTape.${matchId}`
    );
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    const out: BestSnatchRound[] = [];
    for (let i = 0; i < arr.length; i++) {
      const row = normalizeRound(arr[i], i);
      if (row) out.push(row);
    }
    return out;
  } catch {
    return [];
  }
}

/** Biggest swing turn — used as the share highlight. */
export function pickHighlightRound(
  rounds: BestSnatchRound[]
): BestSnatchRound | null {
  if (!rounds.length) return null;
  let best = rounds[0]!;
  let bestScore = -1;
  for (const r of rounds) {
    const swing =
      Math.abs(r.commitYou - r.commitOpp) + (r.result === "win" ? 3 : 0);
    if (swing > bestScore) {
      best = r;
      bestScore = swing;
    }
  }
  return best;
}

export type ShareableMatch = {
  youName: string;
  oppName: string;
  outcome: "win" | "lose" | "draw";
  winsYou: number;
  winsOpp: number;
  stakeT: number;
  rounds: BestSnatchRound[];
};

export async function sharePlainText(
  text: string,
  title = "TIME SNATCH"
): Promise<"shared" | "copied" | "fail"> {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      await navigator.share({ title, text });
      return "shared";
    }
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (name === "AbortError") return "fail";
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "fail";
  }
}

export function clearMatchRoundTape(matchId: string): void {
  if (typeof window === "undefined" || !matchId) return;
  try {
    window.sessionStorage.removeItem(`time-leak.snatchTape.${matchId}`);
  } catch {
    /* */
  }
}
