/**
 * Shared world: life, market, rankings, snatch persistence, territory.
 * Used when Supabase env is absent (hosted Postgres or local PGlite).
 */

import { applyLifeDrain } from "@/lib/applyLifeDrain";
import { computeRankings } from "@/lib/computeRankings";
import {
  INITIAL_LIFE_SECONDS,
  REVIVE_AD_SECONDS,
  REVIVE_PACK_SECONDS,
  defaultHoldings,
  type LifeReviveKind,
  type PersistedHoldings,
} from "@/lib/lifePersistence";
import {
  MOCK_BASE_PRICES,
  mockRankings,
  mockSeedPrices,
  mockSnatchRankings,
  tickMockPrices,
  type MarketPriceRow,
  type RankingRow,
} from "@/lib/mockMarket";
import type { MockSnatchMatch } from "@/lib/mockSnatchStore";
import {
  MOCK_BOT_USER_ID,
  forceMockMatchLifeDeath,
  getMockBalance,
  getMockMatch,
  injectMockMatch,
  isMockMatchOver,
  listOpenMockMatches,
  setMockBalance,
  settleMockMatch,
} from "@/lib/mockSnatchStore";
import { ASSET_IDS, applyBuy, applySell, isAssetId, type AssetId } from "@/lib/tradeAssets";
import {
  applyTerritoryMutations,
  collectIncome,
  createFaction,
  claimHex,
  freshTerritoryState,
  maybeAdvanceSeason,
  requestJoinFaction,
  resolveApplication,
  updateFactionSettings,
  type TerritoryState,
} from "@/lib/territory";
import { SNATCH_RATING_DEFAULT } from "@/lib/snatchRating";
import { sql } from "@/lib/world/db";
import type { TerritoryAction } from "@/lib/world/types";

export type { TerritoryAction } from "@/lib/world/types";

export const WORLD_MODE = "live" as const;
export const MARKET_TICK_MS = 30_000;

type PlayerRow = {
  id: string;
  display_name: string;
  remaining_time_t: number | string;
  last_calculated_at: string | Date;
  is_dead: boolean;
  holdings: PersistedHoldings | string;
  snatch_rating: number | string;
  snatch_best_streak: number | string;
};

export type WorldPlayer = {
  id: string;
  displayName: string;
  remainingTimeT: number;
  lastCalculatedAt: string;
  isDead: boolean;
  holdings: PersistedHoldings;
  snatchRating: number;
  snatchBestStreak: number;
};

type MarketKv = {
  prices: MarketPriceRow[];
  lastTickAt: number;
};

type TerritoryKv = {
  state: TerritoryState;
};

let lockTail: Promise<unknown> = Promise.resolve();
let snatchHydrated = false;

export function withWorldLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = lockTail.then(fn, fn);
  lockTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function asIso(value: string | Date): string {
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function parseHoldings(raw: unknown): PersistedHoldings {
  const base = defaultHoldings();
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return base;
    }
  }
  if (!obj || typeof obj !== "object") return base;
  const src = obj as Record<string, unknown>;
  for (const id of ASSET_IDS) {
    const n = Number(src[id]);
    if (Number.isFinite(n) && n >= 0) base[id] = n;
  }
  return base;
}

function mapPlayer(row: PlayerRow): WorldPlayer {
  return {
    id: String(row.id),
    displayName: String(row.display_name || "自分"),
    remainingTimeT: Math.max(0, Number(row.remaining_time_t) || 0),
    lastCalculatedAt: asIso(row.last_calculated_at),
    isDead: Boolean(row.is_dead),
    holdings: parseHoldings(row.holdings),
    snatchRating: Math.max(
      100,
      Math.floor(Number(row.snatch_rating) || SNATCH_RATING_DEFAULT)
    ),
    snatchBestStreak: Math.max(
      0,
      Math.floor(Number(row.snatch_best_streak) || 0)
    ),
  };
}

async function kvGet<T>(key: string): Promise<{ value: T; version: number } | null> {
  const rows = await sql<{ value: T; version: number }>(
    "select value, version from world_kv where key = $1",
    [key]
  );
  return rows[0] ?? null;
}

async function kvSet(key: string, value: unknown, version: number): Promise<void> {
  await sql(
    `insert into world_kv (key, value, version, updated_at)
     values ($1, $2::jsonb, $3, now())
     on conflict (key) do update set value = excluded.value, version = excluded.version, updated_at = now()`,
    [key, JSON.stringify(value), version]
  );
}

export async function ensurePlayer(
  playerId: string,
  opts?: {
    displayName?: string;
  }
): Promise<WorldPlayer> {
  const existing = await sql<PlayerRow>(
    "select id, display_name, remaining_time_t, last_calculated_at, is_dead, holdings, snatch_rating, snatch_best_streak from players where id = $1",
    [playerId]
  );
  if (existing[0]) {
    const player = mapPlayer(existing[0]);
    if (
      opts?.displayName &&
      opts.displayName.trim() &&
      opts.displayName !== player.displayName
    ) {
      return writePlayer({ ...player, displayName: opts.displayName.trim().slice(0, 16) });
    }
    return drainPlayer(player);
  }

  const seed = INITIAL_LIFE_SECONDS;
  const name = (opts?.displayName ?? "自分").trim().slice(0, 16) || "自分";
  const holdings = defaultHoldings();
  await sql(
    `insert into players (id, display_name, remaining_time_t, last_calculated_at, is_dead, holdings, snatch_rating, snatch_best_streak)
     values ($1, $2, $3, now(), $4, $5::jsonb, $6, 0)
     on conflict (id) do nothing`,
    [
      playerId,
      name,
      seed,
      seed <= 0,
      JSON.stringify(holdings),
      SNATCH_RATING_DEFAULT,
    ]
  );
  const created = await sql<PlayerRow>(
    "select id, display_name, remaining_time_t, last_calculated_at, is_dead, holdings, snatch_rating, snatch_best_streak from players where id = $1",
    [playerId]
  );
  const player = mapPlayer(created[0]!);
  mirrorBalance(player);
  return player;
}

async function writePlayer(player: WorldPlayer): Promise<WorldPlayer> {
  await sql(
    `update players
     set display_name = $2,
         remaining_time_t = $3,
         last_calculated_at = $4::timestamptz,
         is_dead = $5,
         holdings = $6::jsonb,
         snatch_rating = $7,
         snatch_best_streak = $8
     where id = $1`,
    [
      player.id,
      player.displayName,
      player.remainingTimeT,
      player.lastCalculatedAt,
      player.isDead,
      JSON.stringify(player.holdings),
      player.snatchRating,
      player.snatchBestStreak,
    ]
  );
  mirrorBalance(player);
  return player;
}

function mirrorBalance(player: WorldPlayer): void {
  setMockBalance(player.id, Math.floor(player.remainingTimeT), player.isDead);
}

export async function drainPlayer(player: WorldPlayer): Promise<WorldPlayer> {
  const next = applyLifeDrain(
    {
      remainingTimeT: player.remainingTimeT,
      lastCalculatedAt: player.lastCalculatedAt,
      isDead: player.isDead,
    },
    new Date()
  );
  const updated: WorldPlayer = {
    ...player,
    remainingTimeT: next.remainingTimeT,
    lastCalculatedAt: next.lastCalculatedAt,
    isDead: next.isDead,
  };
  if (
    updated.remainingTimeT !== player.remainingTimeT ||
    updated.isDead !== player.isDead ||
    updated.lastCalculatedAt !== player.lastCalculatedAt
  ) {
    await writePlayer(updated);
  } else {
    mirrorBalance(updated);
  }
  return updated;
}

export async function applyLifeDelta(
  playerId: string,
  deltaT: number
): Promise<WorldPlayer> {
  const player = await drainPlayer(await ensurePlayer(playerId));
  const add = Number(deltaT);
  if (!Number.isFinite(add) || add === 0) return player;
  const remainingTimeT = Math.max(0, player.remainingTimeT + add);
  return writePlayer({
    ...player,
    remainingTimeT,
    isDead: remainingTimeT <= 0,
    lastCalculatedAt: new Date().toISOString(),
  });
}

export async function resetPlayerLife(playerId: string): Promise<WorldPlayer> {
  const player = await drainPlayer(await ensurePlayer(playerId));
  if (!player.isDead) {
    throw new Error("reset only when dead");
  }
  return writePlayer({
    ...player,
    remainingTimeT: INITIAL_LIFE_SECONDS,
    isDead: false,
    lastCalculatedAt: new Date().toISOString(),
    holdings: defaultHoldings(),
  });
}

export async function revivePlayer(
  playerId: string,
  kind: LifeReviveKind
): Promise<WorldPlayer> {
  const player = await drainPlayer(await ensurePlayer(playerId));
  if (!player.isDead) {
    throw new Error("revive only when dead");
  }
  const remainingTimeT =
    kind === "pack" ? REVIVE_PACK_SECONDS : REVIVE_AD_SECONDS;
  return writePlayer({
    ...player,
    remainingTimeT,
    isDead: false,
    lastCalculatedAt: new Date().toISOString(),
  });
}

export async function setPlayerDisplayName(
  playerId: string,
  displayName: string
): Promise<WorldPlayer> {
  const player = await ensurePlayer(playerId, { displayName });
  return player;
}

export async function setPlayerSnatchStats(
  playerId: string,
  stats: { rating?: number; bestStreak?: number }
): Promise<WorldPlayer> {
  const player = await drainPlayer(await ensurePlayer(playerId));
  return writePlayer({
    ...player,
    snatchRating:
      stats.rating != null && Number.isFinite(stats.rating)
        ? Math.max(100, Math.floor(stats.rating))
        : player.snatchRating,
    snatchBestStreak:
      stats.bestStreak != null && Number.isFinite(stats.bestStreak)
        ? Math.max(0, Math.floor(stats.bestStreak))
        : player.snatchBestStreak,
  });
}

async function loadMarket(): Promise<{ data: MarketKv; version: number }> {
  const row = await kvGet<MarketKv>("market");
  if (row?.value?.prices?.length) {
    return { data: row.value, version: row.version };
  }
  const data: MarketKv = {
    prices: mockSeedPrices(),
    lastTickAt: Date.now(),
  };
  await kvSet("market", data, 1);
  return { data, version: 1 };
}

async function tickMarket(): Promise<MarketPriceRow[]> {
  const loaded = await loadMarket();
  const now = Date.now();
  if (now - loaded.data.lastTickAt < MARKET_TICK_MS) {
    return loaded.data.prices;
  }
  const steps = Math.min(
    8,
    Math.max(1, Math.floor((now - loaded.data.lastTickAt) / MARKET_TICK_MS))
  );
  let prices = loaded.data.prices;
  for (let i = 0; i < steps; i++) {
    prices = tickMockPrices(prices, new Date(loaded.data.lastTickAt + (i + 1) * MARKET_TICK_MS));
  }
  const data: MarketKv = { prices, lastTickAt: now };
  await kvSet("market", data, loaded.version + 1);
  return prices;
}

async function loadAllPlayers(): Promise<WorldPlayer[]> {
  const rows = await sql<PlayerRow>(
    "select id, display_name, remaining_time_t, last_calculated_at, is_dead, holdings, snatch_rating, snatch_best_streak from players"
  );
  return rows.map(mapPlayer);
}

function padAssetBoard(
  real: RankingRow[],
  you: WorldPlayer,
  youAssetsT: number
): RankingRow[] {
  const filler = mockRankings(youAssetsT).filter((r) => r.userId !== you.id);
  const byId = new Map<string, RankingRow>();
  for (const row of filler) byId.set(row.userId, row);
  for (const row of real) byId.set(row.userId, row);
  const merged = [...byId.values()].sort((a, b) => {
    if (b.totalAssetsT !== a.totalAssetsT) return b.totalAssetsT - a.totalAssetsT;
    return a.userId.localeCompare(b.userId);
  });
  return merged.slice(0, 100).map((row, i) => ({
    ...row,
    rank: i + 1,
    displayName: row.userId === you.id ? you.displayName : row.displayName,
  }));
}

function padSnatchBoard(players: WorldPlayer[], you: WorldPlayer): RankingRow[] {
  const filler = mockSnatchRankings({
    rating: you.snatchRating,
    bestStreak: you.snatchBestStreak,
  }).filter((r) => r.userId !== you.id);
  const real: RankingRow[] = players.map((p, i) => ({
    rank: 0,
    userId: p.id,
    displayName: p.id === you.id ? you.displayName : p.displayName,
    totalAssetsT: 0,
    rankChange: 0,
    snatchRating: p.snatchRating,
    bestStreak: p.snatchBestStreak,
    title: i === 0 ? null : undefined,
  }));
  const byId = new Map<string, RankingRow>();
  for (const row of filler) byId.set(row.userId, row);
  for (const row of real) byId.set(row.userId, row);
  const merged = [...byId.values()].sort((a, b) => {
    const ra = a.snatchRating ?? 0;
    const rb = b.snatchRating ?? 0;
    if (rb !== ra) return rb - ra;
    const sa = a.bestStreak ?? 0;
    const sb = b.bestStreak ?? 0;
    if (sb !== sa) return sb - sa;
    return a.userId.localeCompare(b.userId);
  });
  return merged.slice(0, 100).map((row, i) => ({ ...row, rank: i + 1 }));
}

export async function marketSnapshot(playerId: string): Promise<{
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
  prices: MarketPriceRow[];
  holdings: { assetId: AssetId; amount: number }[];
  rankings: RankingRow[];
  snatchRankings: RankingRow[];
  displayName: string;
  playerId: string;
}> {
  const player = await drainPlayer(await ensurePlayer(playerId));
  const prices = await tickMarket();
  const everyone = await loadAllPlayers();
  const holdingsRows = everyone.flatMap((p) =>
    ASSET_IDS.map((assetId) => ({
      userId: p.id,
      assetId,
      amount: p.holdings[assetId] ?? 0,
    }))
  );
  const computed = computeRankings({
    profiles: everyone.map((p) => ({
      userId: p.id,
      remainingTimeT: p.remainingTimeT,
    })),
    holdings: holdingsRows,
    prices: prices.map((p) => ({ assetId: p.assetId, priceInT: p.priceInT })),
  });
  const named: RankingRow[] = computed.map((row) => {
    const p = everyone.find((x) => x.id === row.userId);
    return {
      ...row,
      displayName: p?.displayName ?? row.userId.slice(0, 8),
    };
  });
  const youAssets =
    named.find((r) => r.userId === player.id)?.totalAssetsT ??
    Math.floor(player.remainingTimeT);
  return {
    remainingTimeT: player.remainingTimeT,
    isDead: player.isDead,
    lastCalculatedAt: player.lastCalculatedAt,
    prices,
    holdings: ASSET_IDS.map((assetId) => ({
      assetId,
      amount: player.holdings[assetId] ?? 0,
    })),
    rankings: padAssetBoard(named, player, youAssets),
    snatchRankings: padSnatchBoard(everyone, player),
    displayName: player.displayName,
    playerId: player.id,
  };
}

export async function executeTrade(
  playerId: string,
  side: "buy" | "sell",
  assetId: string,
  amount: number
): Promise<{
  remainingTimeT: number;
  isDead: boolean;
  assetId: AssetId;
  amount: number;
  priceInT: number;
  deltaT: number;
  holdings: { assetId: AssetId; amount: number }[];
}> {
  if (!isAssetId(assetId)) throw new Error("invalid assetId");
  if (!(amount > 0) || !Number.isFinite(amount)) {
    throw new Error("amount must be > 0");
  }
  const player = await drainPlayer(await ensurePlayer(playerId));
  const prices = await tickMarket();
  const priceRow = prices.find((p) => p.assetId === assetId);
  const priceInT = priceRow?.priceInT ?? MOCK_BASE_PRICES[assetId];
  const result =
    side === "buy"
      ? applyBuy(
          {
            remainingTimeT: Math.floor(player.remainingTimeT),
            isDead: player.isDead,
            holdings: player.holdings,
          },
          assetId,
          amount,
          priceInT
        )
      : applySell(
          {
            remainingTimeT: Math.floor(player.remainingTimeT),
            isDead: player.isDead,
            holdings: player.holdings,
          },
          assetId,
          amount,
          priceInT
        );
  const updated = await writePlayer({
    ...player,
    remainingTimeT: result.remainingTimeT,
    isDead: result.isDead,
    holdings: result.holdings,
    lastCalculatedAt: new Date().toISOString(),
  });
  return {
    remainingTimeT: updated.remainingTimeT,
    isDead: updated.isDead,
    assetId: result.assetId,
    amount: result.amount,
    priceInT: result.priceInT,
    deltaT: result.deltaT,
    holdings: ASSET_IDS.map((id) => ({
      assetId: id,
      amount: updated.holdings[id] ?? 0,
    })),
  };
}

async function loadTerritory(): Promise<{ state: TerritoryState; version: number }> {
  const row = await kvGet<TerritoryKv>("territory");
  if (row?.value?.state && row.value.state.hexes) {
    return { state: row.value.state, version: row.version };
  }
  const state = freshTerritoryState();
  await kvSet("territory", { state }, 1);
  return { state, version: 1 };
}

async function saveTerritory(state: TerritoryState, version: number): Promise<void> {
  await kvSet("territory", { state }, version);
}

export async function territorySnapshot(playerId: string): Promise<{
  state: TerritoryState;
  version: number;
  incomePaid: number;
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
  playerId: string;
  displayName: string;
}> {
  const player = await drainPlayer(await ensurePlayer(playerId));
  const loaded = await loadTerritory();
  let incomePaid = 0;
  const ran = applyTerritoryMutations(loaded.state, () => {
    maybeAdvanceSeason();
    incomePaid = collectIncome(playerId);
    return null;
  });
  if (incomePaid > 0 || ran.state.season.index !== loaded.state.season.index) {
    await saveTerritory(ran.state, loaded.version + 1);
  }
  let nextPlayer = player;
  if (incomePaid > 0) {
    nextPlayer = await applyLifeDelta(playerId, incomePaid);
  }
  return {
    state: ran.state,
    version: loaded.version,
    incomePaid,
    remainingTimeT: nextPlayer.remainingTimeT,
    isDead: nextPlayer.isDead,
    lastCalculatedAt: nextPlayer.lastCalculatedAt,
    playerId: nextPlayer.id,
    displayName: nextPlayer.displayName,
  };
}

export async function runTerritoryAction(
  playerId: string,
  action: TerritoryAction
): Promise<{
  ok: boolean;
  result: unknown;
  state: TerritoryState;
  remainingTimeT: number;
  isDead: boolean;
  lastCalculatedAt: string;
  lifeDelta: number;
}> {
  const player = await drainPlayer(await ensurePlayer(playerId));
  const loaded = await loadTerritory();
  let lifeDelta = 0;
  const ran = applyTerritoryMutations(loaded.state, () => {
    maybeAdvanceSeason();
    switch (action.type) {
      case "createFaction":
        return createFaction({
          playerId,
          name: action.name,
          joinMode: action.joinMode,
        });
      case "join":
        return requestJoinFaction({
          playerId,
          displayName: action.displayName || player.displayName,
          factionId: action.factionId,
        });
      case "resolveApp":
        return resolveApplication({
          leaderId: playerId,
          factionId: action.factionId,
          applicantId: action.applicantId,
          accept: action.accept,
        });
      case "settings":
        return updateFactionSettings({
          leaderId: playerId,
          factionId: action.factionId,
          joinMode: action.joinMode,
        });
      case "claim": {
        const res = claimHex({
          playerId,
          hexId: action.hexId,
          remainingLifeT: Math.floor(player.remainingTimeT),
        });
        if (res.ok) lifeDelta = -res.costT;
        return res;
      }
      case "collectIncome": {
        const paid = collectIncome(playerId);
        lifeDelta = paid;
        return { ok: true, paid };
      }
      case "advanceSeason":
      case "forceReset":
        throw new Error("forbidden");
      default:
        return { ok: false, reason: "unknown" };
    }
  });
  await saveTerritory(ran.state, loaded.version + 1);
  let next = player;
  if (lifeDelta !== 0) {
    next = await applyLifeDelta(playerId, lifeDelta);
  }
  return {
    ok: true,
    result: ran.result,
    state: ran.state,
    remainingTimeT: next.remainingTimeT,
    isDead: next.isDead,
    lastCalculatedAt: next.lastCalculatedAt,
    lifeDelta,
  };
}

export async function hydrateSnatchFromDb(): Promise<void> {
  if (snatchHydrated) return;
  const rows = await sql<{ payload: MockSnatchMatch | string }>(
    "select payload from snatch_matches where status in ('waiting', 'staking', 'active')"
  );
  for (const row of rows) {
    const raw = row.payload;
    const match =
      typeof raw === "string" ? (JSON.parse(raw) as MockSnatchMatch) : raw;
    if (match?.id) injectMockMatch(match);
  }
  snatchHydrated = true;
}

export async function persistSnatchMatch(matchId: string): Promise<void> {
  const match = getMockMatch(matchId);
  if (!match) return;
  await sql(
    `insert into snatch_matches (id, room_code, status, player_a, player_b, payload, updated_at)
     values ($1, $2, $3, $4, $5, $6::jsonb, now())
     on conflict (id) do update set
       room_code = excluded.room_code,
       status = excluded.status,
       player_a = excluded.player_a,
       player_b = excluded.player_b,
       payload = excluded.payload,
       updated_at = now()`,
    [
      match.id,
      match.roomCode,
      match.status,
      match.playerA,
      match.playerB,
      JSON.stringify(match),
    ]
  );
}

export async function persistOpenSnatchMatches(): Promise<void> {
  for (const match of listOpenMockMatches()) {
    await persistSnatchMatch(match.id);
  }
}

function seatIsBot(match: MockSnatchMatch, userId: string): boolean {
  return (
    userId === MOCK_BOT_USER_ID ||
    (Boolean(match.isBotB) && match.playerB === userId)
  );
}

async function seatIsDeadOnServer(
  match: MockSnatchMatch,
  userId: string
): Promise<boolean> {
  if (seatIsBot(match, userId)) {
    const startedMs = match.startedAtMs;
    const clock =
      userId === match.playerA ? match.lifeClockAT : match.lifeClockBT;
    if (
      startedMs == null ||
      typeof clock !== "number" ||
      !Number.isFinite(startedMs) ||
      !Number.isFinite(clock)
    ) {
      return false;
    }
    const elapsed = Math.max(0, (Date.now() - startedMs) / 1000);
    return clock - elapsed <= 0;
  }
  const player = await drainPlayer(await ensurePlayer(userId));
  return player.isDead || player.remainingTimeT <= 0;
}

async function detectMatchLifeDeath(
  match: MockSnatchMatch,
  callerId: string
): Promise<string | null> {
  if (await seatIsDeadOnServer(match, callerId)) return callerId;
  const oppId =
    match.playerA === callerId
      ? match.playerB
      : match.playerB === callerId
        ? match.playerA
        : null;
  if (!oppId) return null;
  if (await seatIsDeadOnServer(match, oppId)) return oppId;
  return null;
}

export async function settleSharedSnatchMatch(playerId: string, matchId: string) {
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");
  if (playerId !== match.playerA && playerId !== match.playerB) {
    throw new Error("forbidden");
  }
  if (match.status === "settled") {
    return settleMockMatch(matchId);
  }
  if (match.status !== "active") {
    throw new Error(`match cannot settle (status=${match.status})`);
  }

  const deadUserId = await detectMatchLifeDeath(match, playerId);
  if (deadUserId) {
    forceMockMatchLifeDeath(matchId, deadUserId);
  } else if (!isMockMatchOver(match)) {
    throw new Error("match still active");
  }

  const settled = settleMockMatch(matchId);
  await persistSnatchMatch(settled.match.id);
  await syncMatchPlayers(settled.match);
  return settled;
}

export async function syncPlayerBalanceFromStore(
  playerId: string
): Promise<WorldPlayer> {
  const bal = getMockBalance(playerId);
  const player = await ensurePlayer(playerId);
  return writePlayer({
    ...player,
    remainingTimeT: bal.remainingTimeT,
    isDead: bal.isDead,
    lastCalculatedAt: new Date().toISOString(),
  });
}

export async function syncMatchPlayers(match: {
  playerA: string;
  playerB: string | null;
}): Promise<void> {
  await syncPlayerBalanceFromStore(match.playerA);
  if (match.playerB) await syncPlayerBalanceFromStore(match.playerB);
}
