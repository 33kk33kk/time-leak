/**
 * Browser-side mock Supabase surface for Time Snatch arena.
 * Local broadcast bus + bot opponent commands + RPC passthrough to /api/snatch/*.
 */

import {
  type ArenaSyncState,
  type PlayerSeat,
  type RealtimeChannelLike,
  type SupabaseClientLike,
  channelNameForMatch,
} from "@/lib/timeSnatchChannel";
import {
  SNATCH_COMMANDS,
  type SnatchCommand,
  isSnatchCommand,
} from "@/lib/timeSnatchRules";
import { SNATCH_BOT_USER_ID } from "@/lib/snatchApi";

type BroadcastHandler = (payload: { payload: unknown }) => void;
type PresenceHandler = (payload: unknown) => void;
type StatusHandler = (status: string) => void;

type BusChannel = {
  broadcast: Map<string, Set<BroadcastHandler>>;
  presence: Map<string, Set<PresenceHandler>>;
  status: Set<StatusHandler>;
};

const buses = new Map<string, BusChannel>();

function getBus(name: string): BusChannel {
  let bus = buses.get(name);
  if (!bus) {
    bus = {
      broadcast: new Map(),
      presence: new Map(),
      status: new Set(),
    };
    buses.set(name, bus);
  }
  return bus;
}

function randomBotCommand(): SnatchCommand {
  const i = Math.floor(Math.random() * SNATCH_COMMANDS.length);
  return SNATCH_COMMANDS[i]!;
}

export type MockSnatchClientOptions = {
  matchId: string;
  userId: string;
  seat: PlayerSeat;
  channelName?: string;
  seed?: Partial<ArenaSyncState>;
  /** Delay before bot mirrors a command (ms). */
  botDelayMs?: number;
};

/**
 * Build a SupabaseClientLike that drives connectTimeSnatchRoom without a network.
 * Seat A is human; seat B is a local bot unless you open a second client.
 */
export function createMockSnatchClient(
  opts: MockSnatchClientOptions
): SupabaseClientLike {
  const channelName = opts.channelName ?? channelNameForMatch(opts.matchId);
  const botDelayMs = opts.botDelayMs ?? 450;
  const bus = getBus(channelName);

  let botPending: ReturnType<typeof setTimeout> | null = null;

  const channel: RealtimeChannelLike = {
    on(type, filter, callback) {
      if (type === "broadcast") {
        const event = (filter as { event: string }).event;
        let set = bus.broadcast.get(event);
        if (!set) {
          set = new Set();
          bus.broadcast.set(event, set);
        }
        set.add(callback as BroadcastHandler);
      } else if (type === "presence") {
        const event = (filter as { event: string }).event;
        let set = bus.presence.get(event);
        if (!set) {
          set = new Set();
          bus.presence.set(event, set);
        }
        set.add(callback as PresenceHandler);
      }
      return channel;
    },
    subscribe(callback) {
      if (callback) bus.status.add(callback);
      // Defer SUBSCRIBED so connectTimeSnatchRoom finishes wiring handlers.
      queueMicrotask(() => {
        callback?.("SUBSCRIBED");
        const presenceHandlers = bus.presence.get("sync");
        presenceHandlers?.forEach((h) => h({}));
      });
      return channel;
    },
    async unsubscribe() {
      if (botPending) clearTimeout(botPending);
      return;
    },
    async track() {
      return;
    },
    async send(args) {
      const handlers = bus.broadcast.get(args.event);
      handlers?.forEach((h) => h({ payload: args.payload }));

      // Bot replies to human commands on the opposite seat.
      if (args.event === "snatch_command" && opts.seat === "a") {
        const body = args.payload as {
          seat?: PlayerSeat;
          command?: unknown;
        };
        if (body.seat === "a" && isSnatchCommand(body.command)) {
          if (botPending) clearTimeout(botPending);
          botPending = setTimeout(() => {
            const botHandlers = bus.broadcast.get("snatch_command");
            botHandlers?.forEach((h) =>
              h({
                payload: {
                  seat: "b",
                  command: randomBotCommand(),
                  userId: SNATCH_BOT_USER_ID,
                  matchId: opts.matchId,
                },
              })
            );
          }, botDelayMs);
        }
      }
      return;
    },
  };

  return {
    channel() {
      return channel;
    },
    async removeChannel() {
      return;
    },
    async rpc<T = unknown>(fn: string, args?: Record<string, unknown>) {
      const postJson = async (path: string, body: Record<string, unknown>) => {
        try {
          const res = await fetch(path, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            cache: "no-store",
          });
          const json = (await res.json().catch(() => null)) as {
            match?: Record<string, unknown>;
            error?: string;
          } | null;
          return { res, json };
        } catch (err) {
          return {
            res: null as Response | null,
            json: {
              error: err instanceof Error ? err.message : "network error",
            } as { match?: Record<string, unknown>; error?: string },
          };
        }
      };

      if (fn === "lock_time_snatch_stake") {
        const { res, json } = await postJson("/api/snatch/lock", {
          matchId: args?.p_match_id ?? opts.matchId,
        });
        if (!res?.ok || !json?.match) {
          return {
            data: null as T,
            error: { message: json?.error ?? "lock failed" },
          };
        }
        const m = json.match;
        return {
          data: {
            status: m.status,
            started_at: m.startedAt,
            ends_at: m.endsAt,
            stake_locked_a: m.stakeLockedA,
            stake_locked_b: m.stakeLockedB,
            player_a: m.playerA,
            player_b: m.playerB,
          } as T,
          error: null,
        };
      }

      if (fn === "submit_time_snatch_command") {
        const { res, json } = await postJson("/api/snatch/command", {
          matchId: args?.p_match_id ?? opts.matchId,
          command: args?.p_command,
        });
        if (!res?.ok || !json?.match) {
          return {
            data: null as T,
            error: { message: json?.error ?? "command failed" },
          };
        }
        const m = json.match;
        return {
          data: {
            match_life_a: m.matchLifeA,
            match_life_b: m.matchLifeB,
            damage_dealt_a: m.damageDealtA,
            damage_dealt_b: m.damageDealtB,
            round_number: m.roundNumber,
            status: m.status,
            player_a: m.playerA,
            player_b: m.playerB,
            winner_id: m.winnerId,
          } as T,
          error: null,
        };
      }

      if (fn === "settle_time_snatch_match") {
        const { res, json } = await postJson("/api/snatch/settle", {
          matchId: args?.p_match_id ?? opts.matchId,
        });
        if (!res?.ok || !json?.match) {
          return {
            data: null as T,
            error: { message: json?.error ?? "settle failed" },
          };
        }
        const m = json.match;
        return {
          data: {
            winner_id: m.winnerId,
            damage_dealt_a: m.damageDealtA,
            damage_dealt_b: m.damageDealtB,
            status: m.status,
            player_a: m.playerA,
            player_b: m.playerB,
          } as T,
          error: null,
        };
      }

      return {
        data: null as T,
        error: { message: `mock rpc unsupported: ${fn}` },
      };
    },
  };
}
