"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ArenaSyncState,
  type PlayerSeat,
  type SupabaseClientLike,
  activateMatchClock,
  connectTimeSnatchRoom,
  rpcLockStake,
  rpcSettleMatch,
  type TimeSnatchRoom,
} from "@/lib/timeSnatchChannel";
import {
  MATCH_DURATION_MS,
  SNATCH_COMMANDS,
  SNATCH_STAKE_T,
  type SnatchCommand,
  matchTimeRemainingMs,
} from "@/lib/timeSnatchRules";

export type TimeSnatchArenaProps = {
  /** Browser Supabase client (`createClient` from @supabase/supabase-js). */
  supabase: SupabaseClientLike;
  matchId: string;
  userId: string;
  seat: PlayerSeat;
  channelName?: string;
  /** Seed from create/join RPC so both lives + opponent id render immediately. */
  initialState?: Partial<ArenaSyncState>;
  className?: string;
  /** Fired once when the duel reaches settled (after channel + optional RPC). */
  onSettled?: (info: {
    outcome: "a" | "b" | "draw" | null;
    seat: PlayerSeat;
    winnerId: string | null;
  }) => void;
  /** Optional CTA under the result panel. */
  onReturnToLobby?: () => void;
};

function formatTimer(ms: number): string {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const mm = String(Math.floor(clamped / 60)).padStart(2, "0");
  const ss = String(clamped % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function LifePips({ life, label }: { life: number; label: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs uppercase tracking-widest text-stone-400">
        {label}
      </span>
      <div className="flex items-center gap-2">
        <div className="flex gap-1" aria-label={`${label} life ${life}`}>
          {Array.from({ length: 3 }).map((_, i) => (
            <span
              key={i}
              className={`h-3 w-3 rounded-sm ${
                i < life ? "bg-amber-400" : "bg-stone-700"
              }`}
            />
          ))}
        </div>
        <span className="font-mono text-lg text-stone-100">{life}</span>
      </div>
    </div>
  );
}

export function TimeSnatchArena({
  supabase,
  matchId,
  userId,
  seat,
  channelName,
  initialState,
  className = "",
  onSettled,
  onReturnToLobby,
}: TimeSnatchArenaProps) {
  const roomRef = useRef<TimeSnatchRoom | null>(null);
  const [state, setState] = useState<ArenaSyncState | null>(null);
  const [timerMs, setTimerMs] = useState<number>(MATCH_DURATION_MS);
  const [error, setError] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);
  const [myCommand, setMyCommand] = useState<SnatchCommand | null>(null);
  const settledRef = useRef(false);
  const notifiedSettledRef = useRef(false);
  const seedRef = useRef(initialState);
  seedRef.current = initialState;
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  useEffect(() => {
    settledRef.current = false;
    notifiedSettledRef.current = false;
    const room = connectTimeSnatchRoom({
      supabase,
      matchId,
      userId,
      seat,
      channelName,
      seed: seedRef.current,
      handlers: {
        onState: (next) => {
          setState(next);
          if (next.pendingCommandA == null && next.pendingCommandB == null) {
            setMyCommand(null);
          }
        },
        onError: (message) => setError(message),
      },
    });
    roomRef.current = room;
    setState(room.getState());

    return () => {
      void room.leave();
      roomRef.current = null;
    };
  }, [supabase, matchId, userId, seat, channelName]);

  // Local 45s countdown mirrored from endsAtMs.
  useEffect(() => {
    if (!state || state.status !== "active" || state.endsAtMs == null) {
      setTimerMs(
        state?.status === "settled" ? 0 : MATCH_DURATION_MS
      );
      return;
    }

    const tick = () => {
      const left = matchTimeRemainingMs({
        matchLifeA: state.matchLifeA,
        matchLifeB: state.matchLifeB,
        damageDealtA: state.damageDealtA,
        damageDealtB: state.damageDealtB,
        startedAtMs: state.startedAtMs,
        endsAtMs: state.endsAtMs,
        nowMs: Date.now(),
      });
      setTimerMs(left);

      if (left <= 0 && seat === "a" && !settledRef.current) {
        settledRef.current = true;
        void (async () => {
          const room = roomRef.current;
          if (!room) return;
          const snap = room.getState();
          // Host settles on timeout; winner derived from synced combat state.
          const { data, error: rpcErr } = await rpcSettleMatch(supabase, matchId, {
            matchLifeA: snap.matchLifeA,
            matchLifeB: snap.matchLifeB,
            damageDealtA: snap.damageDealtA,
            damageDealtB: snap.damageDealtB,
            roundNumber: snap.roundNumber,
          });
          if (rpcErr) {
            setError(rpcErr.message);
            settledRef.current = false;
            return;
          }
          const row = data as {
            winner_id?: string | null;
            damage_dealt_a?: number;
            damage_dealt_b?: number;
          } | null;
          const winnerId = row?.winner_id ?? null;
          const outcome =
            winnerId === snap.playerA
              ? "a"
              : winnerId === snap.playerB
                ? "b"
                : "draw";
          await room.publishState({
            status: "settled",
            outcome,
            winnerId,
          });
        })();
      }
    };

    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [state, seat, supabase, matchId]);

  // KO / remote settle: seat A runs idempotent RPC, then notify parent once.
  useEffect(() => {
    if (!state || state.status !== "settled" || notifiedSettledRef.current) {
      return;
    }

    let cancelled = false;

    void (async () => {
      if (seat === "a" && !settledRef.current) {
        settledRef.current = true;
        const { error: rpcErr } = await rpcSettleMatch(supabase, matchId, {
          matchLifeA: state.matchLifeA,
          matchLifeB: state.matchLifeB,
          damageDealtA: state.damageDealtA,
          damageDealtB: state.damageDealtB,
          roundNumber: state.roundNumber,
        });
        if (rpcErr) {
          setError(rpcErr.message);
          settledRef.current = false;
          return;
        }
      }

      if (cancelled || notifiedSettledRef.current) return;
      notifiedSettledRef.current = true;
      // Brief beat so the in-arena result can paint before lobby swap.
      window.setTimeout(() => {
        if (cancelled) return;
        onSettledRef.current?.({
          outcome: state.outcome,
          seat,
          winnerId: state.winnerId,
        });
      }, 600);
    })();

    return () => {
      cancelled = true;
    };
  }, [state, seat, supabase, matchId]);

  const onLockStake = useCallback(async () => {
    setLocking(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await rpcLockStake(supabase, matchId);
      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }
      const row = data as {
        status?: string;
        started_at?: string | null;
        ends_at?: string | null;
        stake_locked_a?: boolean;
        stake_locked_b?: boolean;
        player_a?: string;
        player_b?: string | null;
      } | null;

      const room = roomRef.current;
      if (!room || !row) return;

      if (row.status === "active") {
        const startedAtMs = row.started_at
          ? Date.parse(row.started_at)
          : Date.now();
        const endsAtMs = row.ends_at
          ? Date.parse(row.ends_at)
          : startedAtMs + MATCH_DURATION_MS;
        await activateMatchClock(room, {
          playerA: row.player_a ?? room.getState().playerA,
          playerB: row.player_b ?? room.getState().playerB,
          startedAtMs,
          endsAtMs,
        });
      } else {
        await room.publishState({
          status: "staking",
          playerA: row.player_a ?? room.getState().playerA,
          playerB: row.player_b ?? room.getState().playerB,
        });
      }
    } finally {
      setLocking(false);
    }
  }, [supabase, matchId, userId]);

  const onCommand = useCallback(
    async (command: SnatchCommand) => {
      setMyCommand(command);
      setError(null);
      await roomRef.current?.submitCommand(command);
    },
    []
  );

  if (!state) {
    return (
      <div className={`p-6 text-stone-400 ${className}`}>
        Connecting to Time Snatch…
      </div>
    );
  }

  const iAmWaiting =
    (seat === "a" && state.pendingCommandA) ||
    (seat === "b" && state.pendingCommandB);
  const outcomeLabel =
    state.outcome === "draw"
      ? "Draw — stakes refunded"
      : state.outcome === seat
        ? `You win +${SNATCH_STAKE_T * 2}T`
        : state.outcome
          ? "You lose the stake"
          : null;

  return (
    <div
      className={`mx-auto flex w-full max-w-lg flex-col gap-6 bg-gradient-to-b from-stone-950 via-stone-900 to-black p-6 text-stone-100 ${className}`}
    >
      <header className="flex items-end justify-between border-b border-stone-800 pb-4">
        <div>
          <p className="font-serif text-3xl tracking-tight text-amber-300">
            Time Snatch
          </p>
          <p className="mt-1 text-sm text-stone-400">
            Stake {SNATCH_STAKE_T}T · 45s duel · seat {seat.toUpperCase()}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs uppercase tracking-widest text-stone-500">
            Match clock
          </p>
          <p
            className={`font-mono text-3xl tabular-nums ${
              timerMs <= 5_000 && state.status === "active"
                ? "text-red-400"
                : "text-amber-200"
            }`}
          >
            {formatTimer(timerMs)}
          </p>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-6">
        <LifePips
          life={state.matchLifeA}
          label={seat === "a" ? "You" : "Opponent A"}
        />
        <LifePips
          life={state.matchLifeB}
          label={seat === "b" ? "You" : "Opponent B"}
        />
      </section>

      <section className="flex justify-between text-xs text-stone-500">
        <span>Dmg dealt A: {state.damageDealtA}</span>
        <span>Round {Math.max(1, state.roundNumber)}</span>
        <span>Dmg dealt B: {state.damageDealtB}</span>
      </section>

      {state.lastResolution && (
        <p className="rounded border border-stone-800 bg-stone-950/60 px-3 py-2 text-center text-sm text-stone-300">
          Last: {state.lastResolution.result.replace("_", " ")}
          {state.lastResolution.winnerCommand
            ? ` (${state.lastResolution.winnerCommand})`
            : ""}
        </p>
      )}

      {state.status === "waiting" && (
        <p className="text-center text-stone-400">
          Waiting for opponent to join…
        </p>
      )}

      {(state.status === "staking" || state.status === "waiting") &&
        state.playerB && (
          <button
            type="button"
            disabled={locking}
            onClick={() => void onLockStake()}
            className="rounded bg-amber-500 px-4 py-3 font-medium text-stone-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            {locking ? "Locking…" : `Lock stake ${SNATCH_STAKE_T}T`}
          </button>
        )}

      {state.status === "active" && (
        <div className="grid grid-cols-3 gap-2">
          {SNATCH_COMMANDS.map((cmd) => {
            const selected = myCommand === cmd;
            return (
              <button
                key={cmd}
                type="button"
                disabled={Boolean(iAmWaiting)}
                onClick={() => void onCommand(cmd)}
                className={`rounded border px-2 py-4 text-sm font-semibold tracking-wide transition ${
                  selected
                    ? "border-amber-400 bg-amber-500/20 text-amber-200"
                    : "border-stone-700 bg-stone-900 text-stone-200 hover:border-amber-600"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {cmd}
              </button>
            );
          })}
        </div>
      )}

      {state.status === "active" && iAmWaiting && (
        <p className="text-center text-sm text-stone-400">
          Command locked — waiting for opponent…
        </p>
      )}

      {state.status === "settled" && outcomeLabel && (
        <div className="border border-life/40 bg-life/5 px-4 py-6 text-center">
          <p className="font-display text-2xl text-life">Result</p>
          <p className="mt-2 text-lg text-stone-100">{outcomeLabel}</p>
          {onReturnToLobby && (
            <button
              type="button"
              onClick={onReturnToLobby}
              className="mt-5 border border-life/40 bg-life/10 px-4 py-2 text-sm font-medium text-life transition hover:bg-life/20"
            >
              Return to lobby
            </button>
          )}
        </div>
      )}

      {error && (
        <p className="text-center text-sm text-red-400" role="alert">
          {error}
        </p>
      )}

      {/* RPS legend for players */}
      <footer className="border-t border-stone-800 pt-3 text-[11px] leading-relaxed text-stone-500">
        SNATCH &gt; CHARGE &gt; GUARD &gt; SNATCH · same command = tie
      </footer>
    </div>
  );
}

export default TimeSnatchArena;
