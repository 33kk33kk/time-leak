/**
 * Territory + faction mock store (localStorage).
 * First-request-wins races are serialized on the main thread.
 */

import {
  AREA_PRICE_REF,
  BASE_PRICE_T,
  FACTION_COLORS,
  FACTION_MAX_MEMBERS,
  FACTION_NAME_MAX,
  FACTION_NAME_MIN,
  FACTION_REC_COUNT,
  FOOTHOLD_POOL_MAX,
  FOOTHOLD_POOL_MIN,
  FOOTHOLD_POOL_TARGET,
  INCOME_INTERVAL_MS,
  INCOME_RATE,
  MAP_LAYOUT_SEED,
  RAID_FACTOR,
  SEASON_MS,
  TARGET_HEX_COUNT,
  TERRITORY_PLAYER_KEY,
  TERRITORY_STATE_VERSION,
  TERRITORY_STORAGE_KEY,
  TERRITORY_STORAGE_KEY_LEGACY,
  TERRITORY_STORAGE_KEY_LEGACY_V2,
  TERRITORY_STORAGE_KEY_LEGACY_V3,
  TERRITORY_STORAGE_KEY_LEGACY_V4,
} from "./constants";
import {
  axialNeighbors,
  buildEmptyHexField,
  hexId,
} from "./hexGrid";
import type {
  BuyRaidResult,
  Faction,
  FactionCreateResult,
  FactionJoinResult,
  HexCell,
  HexId,
  JoinMode,
  SeasonArchive,
  TerritoryState,
} from "./types";

type Listener = () => void;

const listeners = new Set<Listener>();

let state: TerritoryState | null = null;
let playerIdCache: string | null = null;
/** When false, mutations stay in memory (shared-world server / remote hydrate). */
let persistToStorage = true;
/** Bumped on every persist so useSyncExternalStore sees a new snapshot. */
let revision = 0;

function emit(): void {
  revision += 1;
  listeners.forEach((l) => l());
}

function readJson(key: string): unknown {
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

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export function getTerritoryPlayerId(): string {
  if (typeof window === "undefined") return "ssr";
  if (playerIdCache) return playerIdCache;
  const existing = window.localStorage.getItem(TERRITORY_PLAYER_KEY);
  if (existing && existing.length > 4) {
    playerIdCache = existing;
    return existing;
  }
  const id = uid("p");
  window.localStorage.setItem(TERRITORY_PLAYER_KEY, id);
  playerIdCache = id;
  return id;
}

function emptySeason(index: number, now: number): TerritoryState["season"] {
  return {
    id: uid("season"),
    index,
    startedAtMs: now,
    endsAtMs: now + SEASON_MS,
    archives: [],
  };
}

function freshState(now = Date.now()): TerritoryState {
  const hexes = buildEmptyHexField();
  seedFootholdPool(hexes, FOOTHOLD_POOL_TARGET, now);
  return {
    version: TERRITORY_STATE_VERSION,
    layoutSeed: MAP_LAYOUT_SEED,
    season: emptySeason(1, now),
    hexes,
    factions: {},
    membership: {},
    createdFactionOnce: {},
    incomePaidT: {},
    buyerHexCount: {},
  };
}

function isValidState(raw: unknown): raw is TerritoryState {
  if (!raw || typeof raw !== "object") return false;
  const o = raw as TerritoryState;
  if (o.version !== TERRITORY_STATE_VERSION) return false;
  if (o.layoutSeed !== MAP_LAYOUT_SEED) return false;
  if (o.hexes == null || o.season == null) return false;
  const n = Object.keys(o.hexes).length;
  // Reject stale / wrong-size maps.
  if (n < TARGET_HEX_COUNT - 40 || n > TARGET_HEX_COUNT + 40) return false;
  // Require per-region area (v4 schema).
  for (const h of Object.values(o.hexes)) {
    if (typeof h.area !== "number" || !(h.area > 0)) return false;
  }
  return true;
}

function clearLegacyStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(TERRITORY_STORAGE_KEY_LEGACY);
    window.localStorage.removeItem(TERRITORY_STORAGE_KEY_LEGACY_V2);
    window.localStorage.removeItem(TERRITORY_STORAGE_KEY_LEGACY_V3);
    window.localStorage.removeItem(TERRITORY_STORAGE_KEY_LEGACY_V4);
  } catch {
    /* ignore */
  }
}

/** Local demo clans so recs + name search work on an empty store. */
const DEMO_FACTIONS: {
  id: string;
  name: string;
  joinMode: JoinMode;
  members: number;
}[] = [
  { id: "fac_demo_obsidian", name: "黒曜の時計", joinMode: "open", members: 3 },
  {
    id: "fac_demo_hourglass",
    name: "砂時計同盟",
    joinMode: "application",
    members: 7,
  },
  { id: "fac_demo_chronos", name: "クロノス夜会", joinMode: "open", members: 5 },
  {
    id: "fac_demo_dawn",
    name: "黎明ギルド",
    joinMode: "application",
    members: 2,
  },
  { id: "fac_demo_end", name: "終焉の庭", joinMode: "open", members: 10 },
  {
    id: "fac_demo_leak",
    name: "時漏党",
    joinMode: "application",
    members: 4,
  },
  { id: "fac_demo_hand", name: "秒針結社", joinMode: "open", members: 8 },
];

function seedDemoFactionsIfEmpty(s: TerritoryState): boolean {
  if (Object.keys(s.factions).length > 0) return false;
  const now = Date.now();
  DEMO_FACTIONS.forEach((def, i) => {
    const n = Math.min(Math.max(1, def.members), FACTION_MAX_MEMBERS);
    const memberIds = Array.from(
      { length: n },
      (_, j) => `mock_p_${def.id}_${j}`
    );
    s.factions[def.id] = {
      id: def.id,
      name: def.name,
      leaderId: memberIds[0],
      joinMode: def.joinMode,
      memberIds,
      color: FACTION_COLORS[i % FACTION_COLORS.length],
      applications: [],
      createdAtMs: now - (i + 1) * 3_600_000,
    };
    for (const pid of memberIds) {
      s.membership[pid] = def.id;
    }
  });
  return true;
}

function loadState(): TerritoryState {
  clearLegacyStorage();
  const raw = readJson(TERRITORY_STORAGE_KEY);
  const next = isValidState(raw) ? raw : freshState();
  const seeded = seedDemoFactionsIfEmpty(next);
  if (!isValidState(raw) || seeded) writeJson(TERRITORY_STORAGE_KEY, next);
  return next;
}

function persist(): void {
  if (!state) return;
  if (persistToStorage) writeJson(TERRITORY_STORAGE_KEY, state);
  emit();
}

/** Run mutations against a cloned snapshot without touching localStorage. */
export function applyTerritoryMutations<T>(
  snapshot: TerritoryState,
  fn: () => T
): { state: TerritoryState; result: T } {
  const prevState = state;
  const prevPersist = persistToStorage;
  const cloned = structuredClone(snapshot) as TerritoryState;
  state = cloned;
  persistToStorage = false;
  try {
    const result = fn();
    return { state: cloned, result };
  } finally {
    state = prevState;
    persistToStorage = prevPersist;
  }
}

export function setTerritoryPersistToStorage(on: boolean): void {
  persistToStorage = on;
}

export function hydrateTerritoryState(next: TerritoryState): TerritoryState {
  state = next;
  persistToStorage = false;
  emit();
  return state;
}

export function freshTerritoryState(now = Date.now()): TerritoryState {
  const next = freshState(now);
  seedDemoFactionsIfEmpty(next);
  return next;
}

export function ensureTerritoryState(): TerritoryState {
  if (!state) state = loadState();
  return state;
}

export function getTerritoryState(): TerritoryState {
  return ensureTerritoryState();
}

/** Stable snapshot identity for React — includes revision. */
export function getTerritorySnapshot(): {
  state: TerritoryState;
  revision: number;
} {
  return { state: ensureTerritoryState(), revision };
}

export function getTerritoryRevision(): number {
  ensureTerritoryState();
  return revision;
}

export function subscribeTerritory(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function shuffleInPlace<T>(arr: T[], seed: number): T[] {
  let s = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function countFootholdReserved(hexes: Record<HexId, HexCell>): number {
  let n = 0;
  for (const h of Object.values(hexes)) {
    if (h.footholdReserved && !h.ownerFactionId) n += 1;
  }
  return n;
}

/** Pick empty unowned non-reserved tiles for the foothold pool. */
export function seedFootholdPool(
  hexes: Record<HexId, HexCell>,
  target: number,
  seed = Date.now()
): void {
  const need = Math.max(0, target - countFootholdReserved(hexes));
  if (need <= 0) return;
  const candidates = Object.values(hexes).filter(
    (h) => !h.ownerFactionId && !h.footholdReserved
  );
  shuffleInPlace(candidates, seed);
  for (let i = 0; i < need && i < candidates.length; i++) {
    candidates[i].footholdReserved = true;
  }
}

/** Clear reserved flags then seed exactly `target` empty tiles (season wipe). */
export function reseedFootholdPool(
  hexes: Record<HexId, HexCell>,
  target: number = FOOTHOLD_POOL_TARGET,
  seed = Date.now()
): void {
  for (const h of Object.values(hexes)) {
    if (!h.ownerFactionId) h.footholdReserved = false;
  }
  seedFootholdPool(hexes, target, seed);
  // Absolute fallback — never leave a wipe with zero footholds.
  if (countFootholdReserved(hexes) === 0) {
    const empties = Object.values(hexes).filter((h) => !h.ownerFactionId);
    shuffleInPlace(empties, seed ^ 0x9e3779b9);
    for (let i = 0; i < target && i < empties.length; i++) {
      empties[i].footholdReserved = true;
    }
  }
}

function refillFootholdPool(s: TerritoryState): void {
  seedFootholdPool(s.hexes, FOOTHOLD_POOL_TARGET, Date.now());
}

/**
 * Self-heal: wipe / empty field must keep a foothold pool for highlights + entry.
 * Safe to call from map render; only mutates + persists when pool is broken.
 */
export function ensureFootholdPool(s: TerritoryState = ensureTerritoryState()): number {
  const reserved = countFootholdReserved(s.hexes);
  const emptyField = isFootholdOnlyField(s);
  const broken =
    reserved === 0 ||
    (emptyField && reserved < FOOTHOLD_POOL_MIN) ||
    reserved > FOOTHOLD_POOL_MAX + 4;
  if (!broken && reserved >= FOOTHOLD_POOL_MIN) return reserved;
  // Mid-season with land: only refill up to target (don't wipe flags).
  if (!emptyField) {
    seedFootholdPool(s.hexes, FOOTHOLD_POOL_TARGET, Date.now());
  } else {
    reseedFootholdPool(s.hexes, FOOTHOLD_POOL_TARGET, Date.now());
  }
  persist();
  return countFootholdReserved(s.hexes);
}

/** Empty-land buy cost from unique region area (土地の広さ). */
export function emptyBuyCostT(hex: HexCell): number {
  const area = Math.max(1, hex.area || AREA_PRICE_REF);
  return Math.max(1, Math.round((BASE_PRICE_T * area) / AREA_PRICE_REF));
}

export function publicPriceT(hex: HexCell): number {
  if (!hex.ownerFactionId) return emptyBuyCostT(hex);
  return Math.ceil(hex.purchasePriceT * Math.pow(RAID_FACTOR, 1));
  // Equivalent: prior × 1.2 for next raid; raidCount tracks claims.
}

/** Display / next action cost. Empty = area-scaled base; owned = prior × 1.2. */
export function nextClaimCostT(hex: HexCell): number {
  if (!hex.ownerFactionId) return emptyBuyCostT(hex);
  // Compounded each raid: base path is purchasePriceT × 1.2 (prior is last paid).
  return Math.ceil(hex.purchasePriceT * RAID_FACTOR);
}

export function playerFactionId(
  s: TerritoryState,
  playerId: string
): string | null {
  return s.membership[playerId] ?? null;
}

export function playerOwnedHexCount(
  s: TerritoryState,
  playerId: string
): number {
  let n = 0;
  const fid = playerFactionId(s, playerId);
  if (!fid) return 0;
  for (const h of Object.values(s.hexes)) {
    if (h.ownerFactionId === fid && h.buyerPlayerId === playerId) n += 1;
  }
  return n;
}

export function factionHexCount(s: TerritoryState, factionId: string): number {
  let n = 0;
  for (const h of Object.values(s.hexes)) {
    if (h.ownerFactionId === factionId) n += 1;
  }
  return n;
}

export function factionHasFoothold(
  s: TerritoryState,
  factionId: string
): boolean {
  return factionHexCount(s, factionId) > 0;
}

export function isAdjacentToFaction(
  s: TerritoryState,
  hex: HexCell,
  factionId: string
): boolean {
  for (const n of axialNeighbors(hex.q, hex.r)) {
    const cell = s.hexes[hexId(n.q, n.r)];
    if (!cell) continue;
    if (cell.ownerFactionId === factionId) return true;
  }
  return false;
}

/** Map chrome: what the local player can do on this hex (ignores life balance). */
export type HexActionHint = "buy" | "raid" | "none";

export function hexActionHint(
  s: TerritoryState,
  hex: HexCell,
  playerId: string
): HexActionHint {
  const fid = playerFactionId(s, playerId);
  if (!fid) return "none";

  const hasLand = factionHasFoothold(s, fid);
  const empty = !hex.ownerFactionId;

  if (empty) {
    // First land for a faction: yellow foothold tiles only.
    if (!hasLand) return hex.footholdReserved ? "buy" : "none";
    if (hex.footholdReserved) return "none";
    if (!isAdjacentToFaction(s, hex, fid)) return "none";
    return "buy";
  }

  if (hex.ownerFactionId === fid) return "none";
  if (!hasLand) return "none";
  if (!isAdjacentToFaction(s, hex, fid)) return "none";
  return "raid";
}

function recomputeBuyerCounts(s: TerritoryState): void {
  const next: Record<string, number> = {};
  for (const h of Object.values(s.hexes)) {
    if (h.ownerFactionId && h.buyerPlayerId) {
      next[h.buyerPlayerId] = (next[h.buyerPlayerId] ?? 0) + 1;
    }
  }
  s.buyerHexCount = next;
}

/** Sum of geometric area units owned by a faction. */
export function factionAreaTotal(
  s: TerritoryState,
  factionId: string
): number {
  let n = 0;
  for (const h of Object.values(s.hexes)) {
    if (h.ownerFactionId === factionId) n += h.area;
  }
  return n;
}

/** Contribution % from geometric area the player bought vs faction total. */
export function contributionPct(
  s: TerritoryState,
  playerId: string,
  factionId: string
): number {
  const total = factionAreaTotal(s, factionId);
  if (total <= 0) return 0;
  let mine = 0;
  for (const h of Object.values(s.hexes)) {
    if (h.ownerFactionId === factionId && h.buyerPlayerId === playerId) {
      mine += h.area;
    }
  }
  return Math.round((mine / total) * 1000) / 10;
}

/** Season ranking by 総面積 (sum of region.area), not tile count. */
export function areaRanking(
  s: TerritoryState
): { factionId: string; name: string; color: string; area: number }[] {
  const rows = Object.values(s.factions).map((f) => ({
    factionId: f.id,
    name: f.name,
    color: f.color,
    area: factionAreaTotal(s, f.id),
  }));
  rows.sort((a, b) => b.area - a.area || a.name.localeCompare(b.name));
  return rows;
}

function normalizeFactionName(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
}

export function createFaction(args: {
  playerId: string;
  name: string;
  joinMode: "open" | "application";
}): FactionCreateResult {
  const s = ensureTerritoryState();
  if (playerFactionId(s, args.playerId)) {
    return { ok: false, reason: "already_in_faction" };
  }
  if (s.createdFactionOnce[args.playerId]) {
    return { ok: false, reason: "already_created" };
  }
  const name = normalizeFactionName(args.name);
  if (name.length < FACTION_NAME_MIN || name.length > FACTION_NAME_MAX) {
    return { ok: false, reason: "name_invalid" };
  }
  for (const f of Object.values(s.factions)) {
    if (f.name.toLowerCase() === name.toLowerCase()) {
      return { ok: false, reason: "name_taken" };
    }
  }
  const used = new Set(Object.values(s.factions).map((f) => f.color));
  const color =
    FACTION_COLORS.find((c) => !used.has(c)) ??
    FACTION_COLORS[Object.keys(s.factions).length % FACTION_COLORS.length];
  const faction: Faction = {
    id: uid("fac"),
    name,
    leaderId: args.playerId,
    joinMode: args.joinMode,
    memberIds: [args.playerId],
    color,
    applications: [],
    createdAtMs: Date.now(),
  };
  s.factions[faction.id] = faction;
  s.membership[args.playerId] = faction.id;
  s.createdFactionOnce[args.playerId] = true;
  persist();
  return { ok: true, factionId: faction.id };
}

export function requestJoinFaction(args: {
  playerId: string;
  displayName: string;
  factionId: string;
}): FactionJoinResult {
  const s = ensureTerritoryState();
  if (playerFactionId(s, args.playerId)) {
    return { ok: false, reason: "already_in_faction" };
  }
  const f = s.factions[args.factionId];
  if (!f) return { ok: false, reason: "not_found" };
  if (f.memberIds.includes(args.playerId)) {
    return { ok: false, reason: "already_member" };
  }
  if (f.memberIds.length >= FACTION_MAX_MEMBERS) {
    return { ok: false, reason: "full" };
  }
  if (f.joinMode === "open") {
    f.memberIds.push(args.playerId);
    s.membership[args.playerId] = f.id;
    persist();
    return { ok: true, status: "joined" };
  }
  if (f.applications.some((a) => a.playerId === args.playerId)) {
    return { ok: false, reason: "already_applied" };
  }
  f.applications.push({
    playerId: args.playerId,
    displayName: args.displayName,
    atMs: Date.now(),
  });
  persist();
  return { ok: true, status: "applied" };
}

export function resolveApplication(args: {
  leaderId: string;
  factionId: string;
  applicantId: string;
  accept: boolean;
}): { ok: boolean; reason?: string } {
  const s = ensureTerritoryState();
  const f = s.factions[args.factionId];
  if (!f || f.leaderId !== args.leaderId) {
    return { ok: false, reason: "not_leader" };
  }
  const idx = f.applications.findIndex((a) => a.playerId === args.applicantId);
  if (idx < 0) return { ok: false, reason: "not_found" };
  f.applications.splice(idx, 1);
  if (args.accept) {
    if (playerFactionId(s, args.applicantId)) {
      persist();
      return { ok: false, reason: "already_in_faction" };
    }
    if (f.memberIds.length >= FACTION_MAX_MEMBERS) {
      persist();
      return { ok: false, reason: "full" };
    }
    f.memberIds.push(args.applicantId);
    s.membership[args.applicantId] = f.id;
  }
  persist();
  return { ok: true };
}

export function updateFactionSettings(args: {
  leaderId: string;
  factionId: string;
  joinMode?: "open" | "application";
  name?: string;
}): { ok: boolean; reason?: string } {
  const s = ensureTerritoryState();
  const f = s.factions[args.factionId];
  if (!f || f.leaderId !== args.leaderId) {
    return { ok: false, reason: "not_leader" };
  }
  if (args.joinMode) f.joinMode = args.joinMode;
  if (args.name != null) {
    const name = normalizeFactionName(args.name);
    if (name.length < FACTION_NAME_MIN || name.length > FACTION_NAME_MAX) {
      return { ok: false, reason: "name_invalid" };
    }
    for (const other of Object.values(s.factions)) {
      if (
        other.id !== f.id &&
        other.name.toLowerCase() === name.toLowerCase()
      ) {
        return { ok: false, reason: "name_taken" };
      }
    }
    f.name = name;
  }
  persist();
  return { ok: true };
}

/**
 * Buy empty or raid owned hex. First caller wins (sync).
 * Land title → faction; cost → personal life (caller applies adjustLife).
 */
export function claimHex(args: {
  playerId: string;
  hexId: HexId;
  remainingLifeT: number;
  /** After wipe / early: only foothold reserved if `footholdOnlyField`. */
  footholdOnlyField?: boolean;
}): BuyRaidResult {
  const s = ensureTerritoryState();
  const hex = s.hexes[args.hexId];
  if (!hex) return { ok: false, reason: "not_found" };

  const fid = playerFactionId(s, args.playerId);
  if (!fid) return { ok: false, reason: "no_faction" };

  const hasLand = factionHasFoothold(s, fid);
  const empty = !hex.ownerFactionId;
  // footholdOnlyField kept on args for callers; first buy always yellow-only.
  void (args.footholdOnlyField ?? isFootholdOnlyField(s));

  if (empty) {
    if (!hasLand) {
      // First territory for a faction: yellow foothold only (any season state).
      if (!hex.footholdReserved) {
        return { ok: false, reason: "need_foothold" };
      }
    } else {
      if (hex.footholdReserved) return { ok: false, reason: "foothold_only" };
      if (!isAdjacentToFaction(s, hex, fid)) {
        return { ok: false, reason: "not_adjacent" };
      }
    }
  } else {
    if (hex.ownerFactionId === fid) return { ok: false, reason: "owned_by_self" };
    if (!hasLand) return { ok: false, reason: "need_foothold" };
    if (!isAdjacentToFaction(s, hex, fid)) {
      return { ok: false, reason: "not_adjacent" };
    }
  }

  const costT = nextClaimCostT(hex);
  if (args.remainingLifeT < costT) {
    return { ok: false, reason: "insufficient_life" };
  }

  // Race: re-read ownership after cost check (same tick — still first wins).
  const live = s.hexes[args.hexId];
  if (!live) return { ok: false, reason: "not_found" };
  if (empty && live.ownerFactionId) return { ok: false, reason: "race_lost" };
  if (!empty && live.ownerFactionId !== hex.ownerFactionId) {
    return { ok: false, reason: "race_lost" };
  }

  const kind: "buy" | "raid" = empty ? "buy" : "raid";
  const prevBuyer = live.buyerPlayerId;

  live.ownerFactionId = fid;
  live.buyerPlayerId = args.playerId;
  live.purchasePriceT = costT;
  live.raidCount = kind === "raid" ? live.raidCount + 1 : 0;
  live.footholdReserved = false;
  live.lastIncomeAtMs = Date.now();

  if (prevBuyer && prevBuyer !== args.playerId) {
    s.buyerHexCount[prevBuyer] = Math.max(
      0,
      (s.buyerHexCount[prevBuyer] ?? 1) - 1
    );
  }
  s.buyerHexCount[args.playerId] = (s.buyerHexCount[args.playerId] ?? 0) + 1;

  refillFootholdPool(s);
  persist();
  return { ok: true, costT, kind };
}

/**
 * Tick personal income for hexes this player bought.
 * Returns life seconds to credit.
 */
export function collectIncome(playerId: string, now = Date.now()): number {
  const s = ensureTerritoryState();
  let paid = 0;
  for (const h of Object.values(s.hexes)) {
    if (h.buyerPlayerId !== playerId || !h.ownerFactionId) continue;
    if (h.purchasePriceT <= 0) continue;
    const last = h.lastIncomeAtMs ?? s.season.startedAtMs;
    let cursor = last;
    while (cursor + INCOME_INTERVAL_MS <= now) {
      cursor += INCOME_INTERVAL_MS;
      paid += h.purchasePriceT * INCOME_RATE;
    }
    if (cursor !== last) h.lastIncomeAtMs = cursor;
  }
  if (paid > 0) {
    const whole = Math.floor(paid);
    s.incomePaidT[playerId] = (s.incomePaidT[playerId] ?? 0) + whole;
    persist();
    return whole;
  }
  return 0;
}

function archiveSeason(s: TerritoryState, now: number): SeasonArchive {
  const ranking = areaRanking(s);
  const top = ranking[0] && ranking[0].area > 0 ? ranking[0] : null;
  const contribMap = new Map<
    string,
    { playerId: string; displayName: string; areaBought: number; contribT: number }
  >();
  for (const h of Object.values(s.hexes)) {
    if (!h.ownerFactionId || !h.buyerPlayerId) continue;
    const cur = contribMap.get(h.buyerPlayerId) ?? {
      playerId: h.buyerPlayerId,
      displayName: h.buyerPlayerId.slice(0, 8),
      areaBought: 0,
      contribT: 0,
    };
    cur.areaBought += h.area;
    cur.contribT += h.purchasePriceT;
    contribMap.set(h.buyerPlayerId, cur);
  }
  return {
    seasonId: s.season.id,
    index: s.season.index,
    endedAtMs: now,
    winnerFactionId: top?.factionId ?? null,
    winnerName: top?.name ?? null,
    areaTotal: top?.area ?? 0,
    contributions: [...contribMap.values()],
  };
}

/** Reset land / income / contrib; archive prior season. */
export function resetSeason(now = Date.now()): SeasonArchive {
  const s = ensureTerritoryState();
  const archive = archiveSeason(s, now);
  const archives = [...s.season.archives, archive].slice(-12);
  const hexes = buildEmptyHexField();
  // Wipe → foothold-only entry: must reseed reserved tiles or map highlights vanish.
  reseedFootholdPool(hexes, FOOTHOLD_POOL_TARGET, now);
  s.hexes = hexes;
  s.incomePaidT = {};
  s.buyerHexCount = {};
  s.season = {
    id: uid("season"),
    index: s.season.index + 1,
    startedAtMs: now,
    endsAtMs: now + SEASON_MS,
    archives,
  };
  // Keep factions / membership across seasons (CoC-like clan persistence).
  persist();
  return archive;
}

/** Auto-reset when season end elapsed (call on panel mount). */
export function maybeAdvanceSeason(now = Date.now()): SeasonArchive | null {
  const s = ensureTerritoryState();
  if (now < s.season.endsAtMs) return null;
  return resetSeason(now);
}

/** After wipe / brand-new season with no owned land: foothold-only field. */
export function isFootholdOnlyField(s: TerritoryState): boolean {
  for (const h of Object.values(s.hexes)) {
    if (h.ownerFactionId) return false;
  }
  return true;
}

export function listFactions(s: TerritoryState): Faction[] {
  return Object.values(s.factions).sort(
    (a, b) => a.createdAtMs - b.createdAtMs
  );
}

export function isFactionJoinable(f: Faction): boolean {
  return f.memberIds.length < FACTION_MAX_MEMBERS;
}

/** Shuffled sample of factions that still have a free slot. */
export function pickRecommendedFactions(
  s: TerritoryState,
  count: number = FACTION_REC_COUNT,
  seed: number = Date.now()
): Faction[] {
  const pool = listFactions(s).filter(isFactionJoinable);
  shuffleInPlace(pool, seed >>> 0);
  return pool.slice(0, Math.max(0, count));
}

/** Substring name search (NFKC, case-insensitive). Empty query → no rows. */
export function searchFactions(s: TerritoryState, query: string): Faction[] {
  const q = normalizeFactionName(query).toLowerCase();
  if (!q) return [];
  return listFactions(s).filter((f) =>
    normalizeFactionName(f.name).toLowerCase().includes(q)
  );
}

/**
 * If the live store still has zero factions (HMR / empty v5 persist), seed
 * demo clans. Safe after mount — persists + emits.
 */
export function ensureDemoFactions(): boolean {
  const s = ensureTerritoryState();
  if (!seedDemoFactionsIfEmpty(s)) return false;
  persist();
  return true;
}

/** Dev / season stub control. */
export function forceResetSeason(): SeasonArchive {
  return resetSeason(Date.now());
}

export function clearTerritoryStorage(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TERRITORY_STORAGE_KEY);
  window.localStorage.removeItem(TERRITORY_STORAGE_KEY_LEGACY);
  window.localStorage.removeItem(TERRITORY_STORAGE_KEY_LEGACY_V2);
  window.localStorage.removeItem(TERRITORY_STORAGE_KEY_LEGACY_V3);
  window.localStorage.removeItem(TERRITORY_STORAGE_KEY_LEGACY_V4);
  state = null;
  emit();
}
