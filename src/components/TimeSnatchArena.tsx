"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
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
import { formatDurationSeconds } from "@/lib/formatDuration";

export type TimeSnatchArenaProps = {
  supabase: SupabaseClientLike;
  matchId: string;
  userId: string;
  seat: PlayerSeat;
  channelName?: string;
  initialState?: Partial<ArenaSyncState>;
  className?: string;
  onSettled?: (info: {
    outcome: "a" | "b" | "draw" | null;
    seat: PlayerSeat;
    winnerId: string | null;
  }) => void;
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
      <span className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--muted)]">
        {label}
      </span>
      <div className="flex items-center gap-2">
        <div className="flex gap-1" aria-label={`${label} life ${life}`}>
          {Array.from({ length: 3 }).map((_, i) => (
            <span
              key={i}
              className={`h-3.5 w-3.5 ${
                i < life
                  ? "bg-[color:var(--accent)]"
                  : "bg-[color:var(--ink)]/15"
              }`}
            />
          ))}
        </div>
        <span className="font-mono text-lg text-[color:var(--ink)]">{life}</span>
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
  const { t, locale } = useI18n();
  const stakeLabel = formatDurationSeconds(SNATCH_STAKE_T, locale);
  const potLabel = formatDurationSeconds(SNATCH_STAKE_T * 2, locale);
  const roomRef = useRef<TimeSnatchRoom | null>(null);
  const [state, setState] = useState<ArenaSyncState | null>(null);
  const [timerMs, setTimerMs] = useState<number>(MATCH_DURATION_MS);
  const [error, setError] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);
  const [myCommand, setMyCommand] = useState<SnatchCommand | null>(null);
  const [pulseRound, setPulseRound] = useState(0);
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
          setState((prev) => {
            if (prev && next.roundNumber !== prev.roundNumber) {
              setPulseRound(next.roundNumber);
            }
            return next;
          });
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

  useEffect(() => {
    if (!state || state.status !== "active" || state.endsAtMs == null) {
      setTimerMs(state?.status === "settled" ? 0 : MATCH_DURATION_MS);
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
          const { data, error: rpcErr } = await rpcSettleMatch(
            supabase,
            matchId
          );
          if (rpcErr) {
            setError(rpcErr.message);
            settledRef.current = false;
            return;
          }
          const row = data as {
            winner_id?: string | null;
            player_a?: string;
            player_b?: string | null;
          } | null;
          const winnerId = row?.winner_id ?? null;
          const playerA = String(row?.player_a ?? snap.playerA);
          const playerB =
            (row?.player_b as string | null | undefined) ?? snap.playerB;
          const outcome =
            winnerId === playerA
              ? "a"
              : winnerId === playerB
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

  useEffect(() => {
    if (!state || state.status !== "settled" || notifiedSettledRef.current) {
      return;
    }

    let cancelled = false;

    void (async () => {
      if (seat === "a" && !settledRef.current) {
        settledRef.current = true;
        const { error: rpcErr } = await rpcSettleMatch(supabase, matchId);
        if (rpcErr) {
          setError(rpcErr.message);
          settledRef.current = false;
          return;
        }
      }

      if (cancelled || notifiedSettledRef.current) return;
      notifiedSettledRef.current = true;
      window.setTimeout(() => {
        if (cancelled) return;
        onSettledRef.current?.({
          outcome: state.outcome,
          seat,
          winnerId: state.winnerId,
        });
      }, 700);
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
  }, [supabase, matchId]);

  const onCommand = useCallback(async (command: SnatchCommand) => {
    setMyCommand(command);
    setError(null);
    await roomRef.current?.submitCommand(command);
  }, []);

  if (!state) {
    return (
      <div className={`p-6 text-[color:var(--muted)] ${className}`}>
        {t("snatchConnecting")}
      </div>
    );
  }

  const iAmWaiting =
    (seat === "a" && state.pendingCommandA) ||
    (seat === "b" && state.pendingCommandB);
  const outcomeLabel =
    state.outcome === "draw"
      ? t("snatchDrawRefund")
      : state.outcome === seat
        ? t("snatchWinPot", { pot: potLabel })
        : state.outcome
          ? t("snatchLoseStake")
          : null;

  return (
    <div
      className={`mx-auto flex w-full max-w-md flex-col gap-5 border border-[color:var(--line)] bg-[color:var(--surface-strong)] p-4 text-[color:var(--ink)] ${className}`}
    >
      <header className="flex items-end justify-between gap-3 border-b border-[color:var(--line)] pb-4">
        <div>
          <p className="font-display text-3xl tracking-[0.04em] text-[color:var(--accent)]">
            {t("snatchTitle")}
          </p>
          <p className="mt-1 text-sm text-[color:var(--muted)]">
            {stakeLabel} · {formatDurationSeconds(45, locale)} ·{" "}
            {t("snatchSeat")} {seat.toUpperCase()}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--muted)]">
            {t("snatchMatchClock")}
          </p>
          <p
            className={`font-mono text-3xl tabular-nums ${
              timerMs <= 5_000 && state.status === "active"
                ? "text-[color:var(--danger)]"
                : "text-[color:var(--ink)]"
            }`}
          >
            {formatTimer(timerMs)}
          </p>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-6">
        <LifePips
          life={state.matchLifeA}
          label={seat === "a" ? t("snatchYou") : t("snatchOppA")}
        />
        <LifePips
          life={state.matchLifeB}
          label={seat === "b" ? t("snatchYou") : t("snatchOppB")}
        />
      </section>

      <section className="flex justify-between font-mono text-[11px] text-[color:var(--muted)]">
        <span>
          {t("snatchDmgA")}: {state.damageDealtA}
        </span>
        <motion.span
          key={pulseRound}
          initial={{ scale: 1.15, color: "var(--accent)" }}
          animate={{ scale: 1 }}
          className="tracking-wide"
        >
          {t("snatchRound")} {Math.max(1, state.roundNumber)}
        </motion.span>
        <span>
          {t("snatchDmgB")}: {state.damageDealtB}
        </span>
      </section>

      {state.lastResolution && (
        <motion.p
          key={`${state.roundNumber}-${state.lastResolution.result}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-[color:var(--line)] bg-[color:var(--surface)] px-3 py-2 text-center text-sm text-[color:var(--ink)]"
        >
          {t("snatchLast")}: {state.lastResolution.result.replace("_", " ")}
          {state.lastResolution.winnerCommand
            ? ` (${state.lastResolution.winnerCommand})`
            : ""}
        </motion.p>
      )}

      {state.status === "waiting" && (
        <p className="text-center text-[color:var(--muted)]">
          {t("snatchWaitingOpponent")}
        </p>
      )}

      {(state.status === "staking" || state.status === "waiting") &&
        state.playerB && (
          <button
            type="button"
            disabled={locking}
            onClick={() => void onLockStake()}
            className="border border-[color:var(--accent)] bg-[color:var(--accent)] px-4 py-4 font-semibold text-[color:var(--death-ink)] transition hover:bg-[color:var(--accent-deep)] disabled:opacity-50"
          >
            {locking
              ? t("snatchLocking")
              : t("snatchLock", { stake: stakeLabel })}
          </button>
        )}

      {state.status === "active" && (
        <div className="grid grid-cols-3 gap-2">
          {SNATCH_COMMANDS.map((cmd) => {
            const selected = myCommand === cmd;
            return (
              <motion.button
                key={cmd}
                type="button"
                disabled={Boolean(iAmWaiting)}
                whileTap={{ scale: 0.94 }}
                onClick={() => void onCommand(cmd)}
                className={`border px-2 py-5 text-sm font-bold tracking-[0.12em] transition ${
                  selected
                    ? "border-[color:var(--accent)] bg-[color:var(--accent)] text-[color:var(--death-ink)]"
                    : "border-[color:var(--ink)]/20 bg-[color:var(--surface)] text-[color:var(--ink)] hover:border-[color:var(--accent)]"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {cmd}
              </motion.button>
            );
          })}
        </div>
      )}

      {state.status === "active" && iAmWaiting && (
        <p className="text-center text-sm text-[color:var(--muted)]">
          {t("snatchCmdLocked")}
        </p>
      )}

      {state.status === "settled" && outcomeLabel && (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className={`border px-4 py-7 text-center ${
            state.outcome === seat
              ? "border-[color:var(--gain)] bg-[color:var(--gain)]/10"
              : state.outcome === "draw"
                ? "border-[color:var(--line)] bg-[color:var(--surface)]"
                : "border-[color:var(--danger)] bg-[color:var(--danger)]/10"
          }`}
        >
          <p className="font-display text-3xl tracking-[0.04em]">
            {t("snatchResult")}
          </p>
          <p className="mt-2 text-lg">{outcomeLabel}</p>
          {onReturnToLobby && (
            <button
              type="button"
              onClick={onReturnToLobby}
              className="mt-5 border border-[color:var(--accent)] bg-[color:var(--accent)] px-4 py-2 text-sm font-semibold text-[color:var(--death-ink)] transition hover:bg-[color:var(--accent-deep)]"
            >
              {t("snatchReturnLobby")}
            </button>
          )}
        </motion.div>
      )}

      {error && (
        <p className="text-center text-sm text-[color:var(--danger)]" role="alert">
          {error}
        </p>
      )}

      <footer className="border-t border-[color:var(--line)] pt-3 text-[11px] leading-relaxed text-[color:var(--muted)]">
        {t("snatchLegend")}
      </footer>
    </div>
  );
}

export default TimeSnatchArena;
