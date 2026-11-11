/**
 * Remember last seen ranking position for Home "rank delta" chip.
 */

export const RANK_MEMORY_KEY = "time-leak.rankMemory.v1";

export type RankMemory = {
  assetsRank: number | null;
  snatchRank: number | null;
  updatedAtMs: number;
};

export type RankDelta = {
  assetsDelta: number | null;
  snatchDelta: number | null;
};

function read(): RankMemory {
  if (typeof window === "undefined") {
    return { assetsRank: null, snatchRank: null, updatedAtMs: 0 };
  }
  try {
    const raw = window.localStorage.getItem(RANK_MEMORY_KEY);
    if (!raw) return { assetsRank: null, snatchRank: null, updatedAtMs: 0 };
    const o = JSON.parse(raw) as Partial<RankMemory>;
    return {
      assetsRank:
        typeof o.assetsRank === "number" ? Math.floor(o.assetsRank) : null,
      snatchRank:
        typeof o.snatchRank === "number" ? Math.floor(o.snatchRank) : null,
      updatedAtMs: Number(o.updatedAtMs) || 0,
    };
  } catch {
    return { assetsRank: null, snatchRank: null, updatedAtMs: 0 };
  }
}

function write(m: RankMemory): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RANK_MEMORY_KEY, JSON.stringify(m));
  } catch {
    /* */
  }
}

export function readRankMemory(): RankMemory {
  return read();
}

/**
 * Compare current ranks to memory, then update memory.
 * Positive delta = climbed (rank number decreased).
 */
export function consumeRankDelta(opts: {
  assetsRank: number | null;
  snatchRank: number | null;
  nowMs?: number;
}): RankDelta {
  const prev = read();
  const nowMs = opts.nowMs ?? Date.now();
  const assetsDelta =
    prev.assetsRank != null && opts.assetsRank != null
      ? prev.assetsRank - opts.assetsRank
      : null;
  const snatchDelta =
    prev.snatchRank != null && opts.snatchRank != null
      ? prev.snatchRank - opts.snatchRank
      : null;
  write({
    assetsRank: opts.assetsRank,
    snatchRank: opts.snatchRank,
    updatedAtMs: nowMs,
  });
  return { assetsDelta, snatchDelta };
}
