/**
 * TIME LEAK — Time Snatch Supabase Realtime channel helpers
 *
 * Pattern: one private-ish broadcast channel per match (`time-snatch:<matchId>`).
 * Presence tracks both seats; broadcast events carry commands + authoritative
 * state snapshots after resolution. Stake lock / settle go through SQL RPCs
 * (see sql/time_snatch.sql); this module only syncs the live duel.
 *
 * Minimal Supabase client surface — pass your `@supabase/supabase-js` client.
 */

import {
  type MatchOutcome,
  type RoundResolution,
  type SnatchCommand,
  MATCH_DURATION_MS,
  MATCH_LIFE_START,
  SNATCH_STAKE_T,
  buildEndsAtMs,
  decideMatchOutcome,
  isSnatchCommand,
  resolveCommands,
} from "./timeSnatchRules";

export type RealtimeChannelLike = {
  on(
    type: "broadcast",
    filter: { event: string },
    callback: (payload: { payload: unknown }) => void
  ): RealtimeChannelLike;
  on(
    type: "presence",
    filter: { event: string },
    callback: (payload: unknown) => void
  ): RealtimeChannelLike;
  subscribe(
    callback?: (status: string) => void
  ): RealtimeChannelLike;
  unsubscribe(): Promise<unknown> | unknown;
  track(payload: Record<string, unknown>): Promise<unknown> | unknown;
  send(args: {
    type: "broadcast";
    event: string;
    payload: unknown;
  }): Promise<unknown> | unknown;
};

export type SupabaseClientLike = {
  channel(
    name: string,
    opts?: { config?: { presence?: { key?: string }; broadcast?: { self?: boolean } } }
  ): RealtimeChannelLike;
  removeChannel?(channel: RealtimeChannelLike): Promise<unknown> | unknown;
  rpc?<T = unknown>(
    fn: string,
    args?: Record<string, unknown>
  ): Promise<{ data: T; error: { message: string } | null }>;
};

export type PlayerSeat = "a" | "b";

export type ArenaSyncState = {
  matchId: string;
  channelName: string;
  status: "waiting" | "staking" | "active" | "settled" | "cancelled";
  playerA: string;
  playerB: string | null;
  matchLifeA: number;
  matchLifeB: number;
  damageDealtA: number;
  damageDealtB: number;
  roundNumber: number;
  startedAtMs: number | null;
  endsAtMs: number | null;
  pendingCommandA: SnatchCommand | null;
  pendingCommandB: SnatchCommand | null;
  lastResolution: RoundResolution | null;
  outcome: MatchOutcome | null;
  winnerId: string | null;
};

export type ChannelHandlers = {
  onState?: (state: ArenaSyncState) => void;
  onCommandAck?: (seat: PlayerSeat, command: SnatchCommand) => void;
  onError?: (message: string) => void;
  onPresence?: (playerIds: string[]) => void;
};

export type JoinRoomArgs = {
  supabase: SupabaseClientLike;
  matchId: string;
  userId: string;
  /** Host seat when creating; joiners pass their assigned seat after RPC. */
  seat: PlayerSeat;
  /** Existing channel name from DB, or omit to derive `time-snatch:<matchId>`. */
  channelName?: string;
  /** Seed from create/join RPC row when available. */
  seed?: Partial<ArenaSyncState>;
  handlers?: ChannelHandlers;
};

export type TimeSnatchRoom = {
  channel: RealtimeChannelLike;
  channelName: string;
  getState: () => ArenaSyncState;
  submitCommand: (command: SnatchCommand) => Promise<void>;
  /** Host/client pushes a full state snapshot (after stake lock or settle). */
  publishState: (patch?: Partial<ArenaSyncState>) => Promise<void>;
  leave: () => Promise<void>;
};

const EVENT_STATE = "snatch_state";
const EVENT_COMMAND = "snatch_command";

export function channelNameForMatch(matchId: string): string {
  return `time-snatch:${matchId}`;
}

function defaultState(
  matchId: string,
  channelName: string,
  seed?: Partial<ArenaSyncState>
): ArenaSyncState {
  return {
    matchId,
    channelName,
    status: seed?.status ?? "waiting",
    playerA: seed?.playerA ?? "",
    playerB: seed?.playerB ?? null,
    matchLifeA: seed?.matchLifeA ?? MATCH_LIFE_START,
    matchLifeB: seed?.matchLifeB ?? MATCH_LIFE_START,
    damageDealtA: seed?.damageDealtA ?? 0,
    damageDealtB: seed?.damageDealtB ?? 0,
    roundNumber: seed?.roundNumber ?? 0,
    startedAtMs: seed?.startedAtMs ?? null,
    endsAtMs: seed?.endsAtMs ?? null,
    pendingCommandA: seed?.pendingCommandA ?? null,
    pendingCommandB: seed?.pendingCommandB ?? null,
    lastResolution: seed?.lastResolution ?? null,
    outcome: seed?.outcome ?? null,
    winnerId: seed?.winnerId ?? null,
  };
}

function mergeState(
  current: ArenaSyncState,
  patch: Partial<ArenaSyncState>
): ArenaSyncState {
  return { ...current, ...patch, matchId: current.matchId };
}

/**
 * Create or join a realtime room. Call after `create_time_snatch_match` /
 * `join_time_snatch_match` RPCs so `matchId` + seats are authoritative.
 */
export function connectTimeSnatchRoom(args: JoinRoomArgs): TimeSnatchRoom {
  const {
    supabase,
    matchId,
    userId,
    seat,
    channelName = channelNameForMatch(matchId),
    seed,
    handlers = {},
  } = args;

  let state = defaultState(matchId, channelName, seed);

  const emit = () => {
    handlers.onState?.(state);
  };

  const channel = supabase.channel(channelName, {
    config: {
      presence: { key: userId },
      broadcast: { self: true },
    },
  });

  /** UI-only clash flash. HP / settle come from submit_time_snatch_command RPC. */
  const tryResolveRound = async () => {
    if (state.status !== "active") return;
    if (!state.pendingCommandA || !state.pendingCommandB) return;

    const resolution = resolveCommands(
      state.pendingCommandA,
      state.pendingCommandB
    );
    state = mergeState(state, {
      lastResolution: resolution,
      pendingCommandA: null,
      pendingCommandB: null,
    });
    emit();
  };

  channel.on("broadcast", { event: EVENT_STATE }, ({ payload }) => {
    if (!payload || typeof payload !== "object") return;
    state = mergeState(state, payload as Partial<ArenaSyncState>);
    emit();
  });

  channel.on("broadcast", { event: EVENT_COMMAND }, ({ payload }) => {
    if (!payload || typeof payload !== "object") return;
    const body = payload as {
      seat?: PlayerSeat;
      command?: unknown;
      userId?: string;
    };
    if (!isSnatchCommand(body.command)) return;
    if (body.seat !== "a" && body.seat !== "b") return;

    if (body.seat === "a") {
      state = mergeState(state, { pendingCommandA: body.command });
    } else {
      state = mergeState(state, { pendingCommandB: body.command });
    }
    handlers.onCommandAck?.(body.seat, body.command);
    emit();

    // Seat A acts as round arbiter when both commands are in (deterministic).
    if (seat === "a") {
      void tryResolveRound().catch((err: unknown) => {
        handlers.onError?.(
          err instanceof Error ? err.message : "round resolve failed"
        );
      });
    }
  });

  channel.on("presence", { event: "sync" }, () => {
    // Presence payload shape varies; callers may re-query via handlers.
    handlers.onPresence?.([userId]);
  });

  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") {
      void Promise.resolve(
        channel.track({
          user_id: userId,
          seat,
          stake_t: SNATCH_STAKE_T,
        })
      ).catch((err: unknown) => {
        handlers.onError?.(
          err instanceof Error ? err.message : "presence track failed"
        );
      });
      emit();
    }
  });

  return {
    channel,
    channelName,
    getState: () => state,
    async submitCommand(command: SnatchCommand) {
      if (state.status !== "active") {
        handlers.onError?.("match is not active");
        return;
      }
      if (!isSnatchCommand(command)) {
        handlers.onError?.("invalid command");
        return;
      }
      // Local optimistic mark for UI latency.
      if (seat === "a") {
        state = mergeState(state, { pendingCommandA: command });
      } else {
        state = mergeState(state, { pendingCommandB: command });
      }
      emit();
      await channel.send({
        type: "broadcast",
        event: EVENT_COMMAND,
        payload: { seat, command, userId, matchId },
      });

      // Authoritative combat: server stores the command and resolves RPS.
      if (supabase.rpc) {
        const { data, error } = await rpcSubmitCommand(
          supabase,
          matchId,
          command
        );
        if (error) {
          handlers.onError?.(error.message);
          return;
        }
        const row = (
          Array.isArray(data) ? data[0] : data
        ) as Record<string, unknown> | null;
        if (row) {
          const matchLifeA = Number(row.match_life_a ?? state.matchLifeA);
          const matchLifeB = Number(row.match_life_b ?? state.matchLifeB);
          const damageDealtA = Number(
            row.damage_dealt_a ?? state.damageDealtA
          );
          const damageDealtB = Number(
            row.damage_dealt_b ?? state.damageDealtB
          );
          const roundNumber = Number(row.round_number ?? state.roundNumber);
          const patch: Partial<ArenaSyncState> = {
            matchLifeA,
            matchLifeB,
            damageDealtA,
            damageDealtB,
            roundNumber,
            pendingCommandA: null,
            pendingCommandB: null,
          };
          const outcome = decideMatchOutcome({
            matchLifeA,
            matchLifeB,
            damageDealtA,
            damageDealtB,
            startedAtMs: state.startedAtMs,
            endsAtMs: state.endsAtMs,
            nowMs: Date.now(),
          });
          if (outcome) {
            patch.status = "settled";
            patch.outcome = outcome;
            patch.winnerId =
              outcome === "a"
                ? state.playerA
                : outcome === "b"
                  ? state.playerB
                  : null;
          }
          state = mergeState(state, patch);
          emit();
          await channel.send({
            type: "broadcast",
            event: EVENT_STATE,
            payload: state,
          });
        }
      }
    },
    async publishState(patch = {}) {
      if (
        patch.status === "active" &&
        state.startedAtMs == null &&
        patch.startedAtMs == null
      ) {
        const startedAtMs = Date.now();
        patch = {
          ...patch,
          startedAtMs,
          endsAtMs: buildEndsAtMs(startedAtMs),
          roundNumber: patch.roundNumber ?? 1,
          matchLifeA: patch.matchLifeA ?? MATCH_LIFE_START,
          matchLifeB: patch.matchLifeB ?? MATCH_LIFE_START,
        };
      }
      state = mergeState(state, patch);
      emit();
      await channel.send({
        type: "broadcast",
        event: EVENT_STATE,
        payload: state,
      });
    },
    async leave() {
      await channel.unsubscribe();
      if (supabase.removeChannel) {
        await supabase.removeChannel(channel);
      }
    },
  };
}

/** Convenience: start the 45s clock locally + broadcast. */
export function activateMatchClock(
  room: TimeSnatchRoom,
  extra?: Partial<ArenaSyncState>
): Promise<void> {
  const startedAtMs = Date.now();
  return room.publishState({
    status: "active",
    startedAtMs,
    endsAtMs: startedAtMs + MATCH_DURATION_MS,
    roundNumber: 1,
    matchLifeA: MATCH_LIFE_START,
    matchLifeB: MATCH_LIFE_START,
    damageDealtA: 0,
    damageDealtB: 0,
    pendingCommandA: null,
    pendingCommandB: null,
    lastResolution: null,
    outcome: null,
    winnerId: null,
    ...extra,
  });
}

/**
 * Optional RPC wrappers — thin passthroughs so UI never hardcodes arg names.
 * Require `supabase.rpc` (browser anon or server client).
 */
export async function rpcCreateMatch(
  supabase: SupabaseClientLike,
  channelName?: string
) {
  if (!supabase.rpc) throw new Error("supabase.rpc unavailable");
  return supabase.rpc("create_time_snatch_match", {
    p_channel_name: channelName ?? null,
  });
}

export async function rpcJoinMatch(
  supabase: SupabaseClientLike,
  matchId: string
) {
  if (!supabase.rpc) throw new Error("supabase.rpc unavailable");
  return supabase.rpc("join_time_snatch_match", {
    p_match_id: matchId,
  });
}

export async function rpcLockStake(
  supabase: SupabaseClientLike,
  matchId: string
) {
  if (!supabase.rpc) throw new Error("supabase.rpc unavailable");
  return supabase.rpc("lock_time_snatch_stake", {
    p_match_id: matchId,
  });
}

/** Submit a duel command; server resolves damage when both seats have played. */
export async function rpcSubmitCommand(
  supabase: SupabaseClientLike,
  matchId: string,
  command: SnatchCommand
) {
  if (!supabase.rpc) throw new Error("supabase.rpc unavailable");
  return supabase.rpc("submit_time_snatch_command", {
    p_match_id: matchId,
    p_command: command,
  });
}

/** Settle via RPC. Winner is derived only from persisted match HP/damage. */
export async function rpcSettleMatch(
  supabase: SupabaseClientLike,
  matchId: string
) {
  if (!supabase.rpc) throw new Error("supabase.rpc unavailable");
  return supabase.rpc("settle_time_snatch_match", {
    p_match_id: matchId,
  });
}
