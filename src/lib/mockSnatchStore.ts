/**
 * In-memory Time Snatch match store for mock / no-Supabase mode.
 * Process-local only — not durable across serverless isolates.
 */

import {
  MATCH_DURATION_MS,
  MATCH_LIFE_START,
  SNATCH_STAKE_T,
  applyRoundDamage,
  canAffordStake,
  isSnatchCommand,
  normalizeStakeT,
  potPayoutT,
  resolveCommands,
  type MatchOutcome,
  type SnatchCommand,
} from "@/lib/timeSnatchRules";
import { channelNameForMatch } from "@/lib/timeSnatchChannel";
import {
  SNATCH_BOT_USER_ID,
  SNATCH_DEMO_USER_ID,
  type SnatchMatchRow,
} from "@/lib/snatchApi";

export const MOCK_BOT_USER_ID = SNATCH_BOT_USER_ID;
export const MOCK_DEMO_USER_ID = SNATCH_DEMO_USER_ID;

export type MockSnatchMatch = {
  id: string;
  roomCode: string;
  channelName: string;
  status: SnatchMatchRow["status"];
  playerA: string;
  playerB: string | null;
  stakeT: number;
  stakeLockedA: boolean;
  stakeLockedB: boolean;
  matchLifeA: number;
  matchLifeB: number;
  damageDealtA: number;
  damageDealtB: number;
  roundNumber: number;
  startedAtMs: number | null;
  endsAtMs: number | null;
  winnerId: string | null;
  isBotB: boolean;
  /** Authoritative open-round commands (server-resolved; not client combat). */
  pendingCommandA: SnatchCommand | null;
  pendingCommandB: SnatchCommand | null;
};

/**
 * Process-wide mock state. Next.js may evaluate this module once per route
 * chunk; keep Maps on globalThis so queue/settle/lock share the same store.
 */
type MockSnatchGlobals = {
  balances: Map<string, { remainingTimeT: number; isDead: boolean }>;
  matches: Map<string, MockSnatchMatch>;
  roomIndex: Map<string, string>;
};

const g = globalThis as typeof globalThis & {
  __timeLeakMockSnatch?: MockSnatchGlobals;
};

if (!g.__timeLeakMockSnatch) {
  g.__timeLeakMockSnatch = {
    balances: new Map<string, { remainingTimeT: number; isDead: boolean }>([
      [MOCK_DEMO_USER_ID, { remainingTimeT: 86_400, isDead: false }],
      [MOCK_BOT_USER_ID, { remainingTimeT: 86_400, isDead: false }],
    ]),
    matches: new Map<string, MockSnatchMatch>(),
    roomIndex: new Map<string, string>(),
  };
}

const balances = g.__timeLeakMockSnatch.balances;
const matches = g.__timeLeakMockSnatch.matches;
const roomIndex = g.__timeLeakMockSnatch.roomIndex; // roomCode → matchId

function newId(): string {
  return crypto.randomUUID();
}

function roomCodeFromId(id: string): string {
  return id.replace(/-/g, "").slice(0, 6).toUpperCase();
}

export function getMockBalance(userId: string = MOCK_DEMO_USER_ID): {
  remainingTimeT: number;
  isDead: boolean;
} {
  const row = balances.get(userId);
  if (row) return { ...row };
  const fresh = { remainingTimeT: 86_400, isDead: false };
  balances.set(userId, fresh);
  return { ...fresh };
}

export function setMockBalance(
  userId: string,
  remainingTimeT: number,
  isDead = remainingTimeT <= 0
): void {
  balances.set(userId, { remainingTimeT, isDead });
}

/** Align in-process mock life with the durable client deadline (header). */
export function syncDemoBalanceFromClient(
  remainingTimeT: number | null | undefined
): void {
  if (remainingTimeT == null || !Number.isFinite(remainingTimeT)) return;
  const t = Math.max(0, Math.floor(remainingTimeT));
  setMockBalance(MOCK_DEMO_USER_ID, t, t <= 0);
}

export function toSnatchMatchRow(m: MockSnatchMatch): SnatchMatchRow {
  return {
    id: m.id,
    roomCode: m.roomCode,
    channelName: m.channelName,
    status: m.status,
    playerA: m.playerA,
    playerB: m.playerB,
    stakeT: m.stakeT,
    stakeLockedA: m.stakeLockedA,
    stakeLockedB: m.stakeLockedB,
    matchLifeA: m.matchLifeA,
    matchLifeB: m.matchLifeB,
    damageDealtA: m.damageDealtA,
    damageDealtB: m.damageDealtB,
    roundNumber: m.roundNumber,
    startedAt: m.startedAtMs != null ? new Date(m.startedAtMs).toISOString() : null,
    endsAt: m.endsAtMs != null ? new Date(m.endsAtMs).toISOString() : null,
    winnerId: m.winnerId,
  };
}

export function getMockMatch(matchId: string): MockSnatchMatch | null {
  return matches.get(matchId) ?? null;
}

export function getMockMatchByRoom(roomCode: string): MockSnatchMatch | null {
  const id = roomIndex.get(roomCode.trim().toUpperCase());
  if (!id) return null;
  return matches.get(id) ?? null;
}

export function listWaitingMockMatches(): MockSnatchMatch[] {
  return [...matches.values()].filter(
    (m) => m.status === "waiting" && m.playerB == null
  );
}

export function createMockMatch(
  playerId: string = MOCK_DEMO_USER_ID,
  requestedStakeT: number = SNATCH_STAKE_T
): MockSnatchMatch {
  const bal = getMockBalance(playerId);
  const stakeT = normalizeStakeT(requestedStakeT, bal.remainingTimeT);
  if (bal.isDead || !canAffordStake(bal.remainingTimeT, stakeT)) {
    throw new Error(
      `insufficient remaining_time_t to stake ${stakeT} (have ${bal.remainingTimeT})`
    );
  }

  const id = newId();
  const roomCode = roomCodeFromId(id);
  const match: MockSnatchMatch = {
    id,
    roomCode,
    channelName: channelNameForMatch(id),
    status: "waiting",
    playerA: playerId,
    playerB: null,
    stakeT,
    stakeLockedA: false,
    stakeLockedB: false,
    matchLifeA: MATCH_LIFE_START,
    matchLifeB: MATCH_LIFE_START,
    damageDealtA: 0,
    damageDealtB: 0,
    roundNumber: 0,
    startedAtMs: null,
    endsAtMs: null,
    winnerId: null,
    isBotB: false,
    pendingCommandA: null,
    pendingCommandB: null,
  };
  matches.set(id, match);
  roomIndex.set(roomCode, id);
  return match;
}

export function joinMockMatch(
  matchIdOrRoom: string,
  playerId: string
): MockSnatchMatch {
  const byRoom = getMockMatchByRoom(matchIdOrRoom);
  const match = byRoom ?? getMockMatch(matchIdOrRoom);
  if (!match) throw new Error("match not found");
  if (match.status !== "waiting" || match.playerB != null) {
    throw new Error(`match is not joinable (status=${match.status})`);
  }
  if (match.playerA === playerId) {
    throw new Error("host cannot join as opponent");
  }

  const bal = getMockBalance(playerId);
  if (bal.isDead || !canAffordStake(bal.remainingTimeT, match.stakeT)) {
    throw new Error(
      `insufficient remaining_time_t to stake ${match.stakeT} (have ${bal.remainingTimeT})`
    );
  }

  match.playerB = playerId;
  match.status = "staking";
  match.isBotB = playerId === MOCK_BOT_USER_ID;
  return match;
}

/** Seat a bot as player B and move to staking. */
export function simulateMockOpponent(matchId: string): MockSnatchMatch {
  const match = joinMockMatch(matchId, MOCK_BOT_USER_ID);
  match.isBotB = true;
  return match;
}

export function lockMockStake(
  matchId: string,
  playerId: string
): MockSnatchMatch {
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");
  if (match.status !== "staking" && match.status !== "active") {
    throw new Error(`match cannot lock stakes (status=${match.status})`);
  }

  const isA = match.playerA === playerId;
  const isB = match.playerB === playerId;
  if (!isA && !isB) throw new Error("user is not a player in match");

  if ((isA && match.stakeLockedA) || (isB && match.stakeLockedB)) {
    return match;
  }

  const bal = getMockBalance(playerId);
  if (bal.isDead || bal.remainingTimeT < match.stakeT) {
    throw new Error(
      `insufficient remaining_time_t to lock stake ${match.stakeT} (have ${bal.remainingTimeT})`
    );
  }

  setMockBalance(playerId, bal.remainingTimeT - match.stakeT, false);

  if (isA) match.stakeLockedA = true;
  else match.stakeLockedB = true;

  if (
    match.stakeLockedA &&
    match.stakeLockedB &&
    match.status === "staking"
  ) {
    const startedAtMs = Date.now();
    match.status = "active";
    match.startedAtMs = startedAtMs;
    match.endsAtMs = startedAtMs + MATCH_DURATION_MS;
    match.roundNumber = 1;
    match.matchLifeA = MATCH_LIFE_START;
    match.matchLifeB = MATCH_LIFE_START;
    match.damageDealtA = 0;
    match.damageDealtB = 0;
  }

  return match;
}

/** Lock both seats (used when mock bot is seated). */
export function lockBothMockStakes(matchId: string): MockSnatchMatch {
  const match = getMockMatch(matchId);
  if (!match || !match.playerB) throw new Error("match not ready to lock");
  lockMockStake(matchId, match.playerA);
  lockMockStake(matchId, match.playerB);
  return getMockMatch(matchId)!;
}

export function settleMockMatch(
  matchId: string
): { match: MockSnatchMatch; outcome: MatchOutcome; deltaTFor: (userId: string) => number } {
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");

  if (match.status === "settled") {
    const outcome: MatchOutcome =
      match.winnerId === match.playerA
        ? "a"
        : match.winnerId === match.playerB
          ? "b"
          : "draw";
    const payout = potPayoutT(outcome, match.stakeT);
    return {
      match,
      outcome,
      deltaTFor: (userId) => {
        if (userId === match.playerA) return payout.toA - (match.stakeLockedA ? 0 : 0);
        if (userId === match.playerB) return payout.toB;
        return 0;
      },
    };
  }

  if (match.status !== "active") {
    throw new Error(`match cannot settle (status=${match.status})`);
  }

  // Winner derived only from persisted mock match HP / damage.
  let winner: string | null = null;
  if (match.matchLifeA <= 0 && match.matchLifeB > 0) winner = match.playerB;
  else if (match.matchLifeB <= 0 && match.matchLifeA > 0) winner = match.playerA;
  else if (match.damageDealtA > match.damageDealtB) winner = match.playerA;
  else if (match.damageDealtB > match.damageDealtA) winner = match.playerB;
  else winner = null;

  const outcome: MatchOutcome =
    winner === match.playerA ? "a" : winner === match.playerB ? "b" : "draw";
  const payout = potPayoutT(outcome, match.stakeT);

  const balA = getMockBalance(match.playerA);
  setMockBalance(match.playerA, balA.remainingTimeT + payout.toA, false);
  if (match.playerB) {
    const balB = getMockBalance(match.playerB);
    setMockBalance(match.playerB, balB.remainingTimeT + payout.toB, false);
  }

  match.status = "settled";
  match.winnerId = winner;
  match.stakeLockedA = false;
  match.stakeLockedB = false;

  return {
    match,
    outcome,
    deltaTFor: (userId) => {
      // Net vs pre-lock: winner +stake (pot − own stake), loser −stake, draw 0.
      if (outcome === "draw") return 0;
      if (userId === winner) return match.stakeT;
      if (userId === match.playerA || userId === match.playerB) return -match.stakeT;
      return 0;
    },
  };
}

const BOT_COMMANDS: SnatchCommand[] = ["SNATCH", "GUARD", "CHARGE"];

function randomBotCommand(): SnatchCommand {
  return BOT_COMMANDS[Math.floor(Math.random() * BOT_COMMANDS.length)]!;
}

/**
 * Authoritative mock command submit. Server resolves RPS when both seats have
 * commands. Bot matches auto-play seat B after the human submits.
 */
export function submitMockCommand(
  matchId: string,
  playerId: string,
  command: SnatchCommand
): MockSnatchMatch {
  if (!isSnatchCommand(command)) throw new Error("invalid command");
  const match = getMockMatch(matchId);
  if (!match) throw new Error("match not found");
  if (match.status !== "active") throw new Error("match is not active");

  const isA = match.playerA === playerId;
  const isB = match.playerB === playerId;
  if (!isA && !isB) throw new Error("user is not a player in match");

  if (match.roundNumber < 1) match.roundNumber = 1;

  if (isA) {
    if (match.pendingCommandA) throw new Error("command already submitted");
    match.pendingCommandA = command;
  } else {
    if (match.pendingCommandB) throw new Error("command already submitted");
    match.pendingCommandB = command;
  }

  // Bot opponent: fill seat B after human A submits.
  if (
    match.isBotB &&
    match.pendingCommandA &&
    !match.pendingCommandB &&
    isA
  ) {
    match.pendingCommandB = randomBotCommand();
  }

  if (match.pendingCommandA && match.pendingCommandB) {
    const resolution = resolveCommands(
      match.pendingCommandA,
      match.pendingCommandB
    );
    const next = applyRoundDamage(match, resolution);
    match.matchLifeA = next.matchLifeA;
    match.matchLifeB = next.matchLifeB;
    match.damageDealtA = next.damageDealtA;
    match.damageDealtB = next.damageDealtB;
    match.pendingCommandA = null;
    match.pendingCommandB = null;
    if (match.matchLifeA > 0 && match.matchLifeB > 0) {
      match.roundNumber += 1;
    }
  }

  return match;
}

/** Open queue: join oldest waiting human match, else create + bot + lock. */
export function queueMockMatch(
  playerId: string = MOCK_DEMO_USER_ID,
  requestedStakeT: number = SNATCH_STAKE_T
): { match: MockSnatchMatch; seat: "a" | "b" } {
  const waiting = listWaitingMockMatches().find((m) => m.playerA !== playerId);
  if (waiting) {
    const joined = joinMockMatch(waiting.id, playerId);
    const locked = lockBothMockStakes(joined.id);
    return { match: locked, seat: "b" };
  }

  const created = createMockMatch(playerId, requestedStakeT);
  simulateMockOpponent(created.id);
  const locked = lockBothMockStakes(created.id);
  return { match: locked, seat: "a" };
}
