"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useBgmOptional } from "@/components/BgmProvider";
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
import { springSoft, stampIn } from "@/lib/motion";

export type TimeSnatchArenaProps = {
  supabase: SupabaseClientLike;
  matchId: string;
  userId: string;
  seat: PlayerSeat;
  channelName?: string;
  /** Match stake in life-seconds (defaults to 30 min). */
  stakeT?: number;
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

const CMD_META: Record<
  SnatchCommand,
  { accent: string; glyph: string; nameKey: "snatchCmdSnatch" | "snatchCmdGuard" | "snatchCmdCharge" }
> = {
  SNATCH: { accent: "#c41e3a", glyph: "奪", nameKey: "snatchCmdSnatch" },
  GUARD: { accent: "#1a4a72", glyph: "守", nameKey: "snatchCmdGuard" },
  CHARGE: { accent: "#6e5a14", glyph: "蓄", nameKey: "snatchCmdCharge" },
};

function HpBar({
  life,
  max = 3,
  label,
  mirror = false,
  you = false,
}: {
  life: number;
  max?: number;
  label: string;
  mirror?: boolean;
  you?: boolean;
}) {
  const pct = Math.max(0, Math.min(1, life / max)) * 100;
  return (
    <div className={`flex flex-col gap-1.5 ${mirror ? "items-end text-right" : "items-start"}`}>
      <div className={`flex items-center gap-2 ${mirror ? "flex-row-reverse" : ""}`}>
        <span
          className={`font-prestige text-[11px] font-semibold tracking-wide ${
            you ? "text-[color:var(--accent)]" : "text-[color:var(--muted)]"
          }`}
        >
          {label}
        </span>
        <span className="font-mono text-sm tabular-nums text-[color:var(--ink)]">
          {life}/{max}
        </span>
      </div>
      <div className="h-3 w-full max-w-[9.5rem] overflow-hidden border border-[color:var(--ink)]/20 bg-[color:var(--ink)]/10">
        <motion.div
          className="h-full origin-left bg-[color:var(--accent)]"
          style={mirror ? { marginLeft: "auto" } : undefined}
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ type: "spring", stiffness: 260, damping: 24 }}
        />
      </div>
      <div className={`flex gap-1 ${mirror ? "flex-row-reverse" : ""}`}>
        {Array.from({ length: max }).map((_, i) => (
          <span
            key={i}
            className={`h-2 w-2 ${
              i < life ? "bg-[color:var(--accent)]" : "bg-[color:var(--ink)]/15"
            }`}
          />
        ))}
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
  stakeT = SNATCH_STAKE_T,
  initialState,
  className = "",
  onSettled,
  onReturnToLobby,
}: TimeSnatchArenaProps) {
  const { t, locale } = useI18n();
  const bgm = useBgmOptional();
  const stakeLabel = formatDurationSeconds(stakeT, locale);
  const potLabel = formatDurationSeconds(stakeT * 2, locale);
  const roomRef = useRef<TimeSnatchRoom | null>(null);
  const [state, setState] = useState<ArenaSyncState | null>(null);
  const [timerMs, setTimerMs] = useState<number>(MATCH_DURATION_MS);
  const [error, setError] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);
  const [myCommand, setMyCommand] = useState<SnatchCommand | null>(null);
  const [pulseRound, setPulseRound] = useState(0);
  const [impactKey, setImpactKey] = useState(0);
  const [showRoundBanner, setShowRoundBanner] = useState(false);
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
              setShowRoundBanner(true);
              setImpactKey((k) => k + 1);
            }
            if (
              prev &&
              next.lastResolution &&
              next.lastResolution !== prev.lastResolution
            ) {
              setImpactKey((k) => k + 1);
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
    if (!showRoundBanner) return;
    const id = window.setTimeout(() => setShowRoundBanner(false), 900);
    return () => window.clearTimeout(id);
  }, [showRoundBanner, pulseRound]);

  // Duck BGM during active duel / climax moments.
  useEffect(() => {
    if (!bgm) return;
    if (!state) {
      bgm.setIntensity("soft");
      return;
    }
    if (state.status === "active") {
      bgm.setIntensity(timerMs <= 8_000 ? "climax" : "normal");
    } else if (state.status === "settled") {
      bgm.setIntensity("climax");
    } else {
      bgm.setIntensity("soft");
    }
    return () => bgm.setIntensity("soft");
  }, [bgm, state, timerMs]);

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
      }, 1200);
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
    setImpactKey((k) => k + 1);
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
  const myLife = seat === "a" ? state.matchLifeA : state.matchLifeB;
  const oppLife = seat === "a" ? state.matchLifeB : state.matchLifeA;
  const won = state.outcome === seat;
  const drew = state.outcome === "draw";
  const lost = Boolean(state.outcome && !won && !drew);

  return (
    <div
      className={`relative mx-auto flex w-full max-w-md flex-col overflow-hidden border border-[color:var(--ink)]/20 bg-[color:var(--steel)] text-[color:var(--death-ink)] ${className}`}
    >
      {/* Arena stage backdrop */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,rgba(196,30,58,0.35),transparent_55%),linear-gradient(180deg,#1a151c_0%,#2a323c_48%,#12151a_100%)]"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 scanline opacity-40" />

      {/* HUD */}
      <header className="relative z-[1] flex items-start justify-between gap-3 px-3 pb-2 pt-3">
        <div>
          <p className="font-display text-2xl tracking-[0.08em] text-[color:var(--accent)]">
            {t("snatchTitle")}
          </p>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-white/55">
            {stakeLabel} · POT {potLabel}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-white/45">
            {t("snatchMatchClock")}
          </p>
          <p
            className={`font-mono text-3xl tabular-nums ${
              timerMs <= 5_000 && state.status === "active"
                ? "text-[color:var(--accent)]"
                : "text-white"
            }`}
          >
            {formatTimer(timerMs)}
          </p>
        </div>
      </header>

      {/* Fighters / HP */}
      <section className="relative z-[1] grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-3">
        <HpBar life={myLife} label={t("snatchYou")} you />
        <motion.div
          key={pulseRound}
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="flex h-12 w-12 items-center justify-center border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/20 font-display text-xl tracking-widest text-[color:var(--accent)]"
        >
          VS
        </motion.div>
        <HpBar
          life={oppLife}
          label={seat === "a" ? t("snatchOppB") : t("snatchOppA")}
          mirror
        />
      </section>

      {/* Round cinema banner */}
      <AnimatePresence>
        {showRoundBanner && state.status === "active" ? (
          <motion.div
            key={`round-${pulseRound}`}
            initial={{ opacity: 0, scale: 1.2, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="relative z-[2] mx-3 mb-2 border border-[color:var(--accent)] bg-[color:var(--accent)] px-3 py-2 text-center"
          >
            <p className="font-display text-2xl tracking-[0.14em] text-[color:var(--death-ink)]">
              {t("snatchRound")} {Math.max(1, state.roundNumber)}
            </p>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Resolution flash */}
      <AnimatePresence>
        {state.lastResolution && state.status === "active" ? (
          <motion.p
            key={`res-${impactKey}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="relative z-[1] mx-3 mb-2 border border-white/15 bg-black/35 px-3 py-2 text-center font-prestige text-sm text-white/90"
          >
            {t("snatchLast")}: {state.lastResolution.result.replaceAll("_", " ")}
            {state.lastResolution.winnerCommand
              ? ` · ${state.lastResolution.winnerCommand}`
              : ""}
          </motion.p>
        ) : null}
      </AnimatePresence>

      <div className="relative z-[1] flex flex-1 flex-col gap-3 px-3 pb-4">
        {state.status === "waiting" && (
          <p className="py-6 text-center font-prestige text-sm text-white/70">
            {t("snatchWaitingOpponent")}
          </p>
        )}

        {(state.status === "staking" || state.status === "waiting") &&
          state.playerB && (
            <motion.button
              type="button"
              disabled={locking}
              whileTap={{ scale: 0.97 }}
              onClick={() => void onLockStake()}
              className="btn-primary min-h-14 w-full text-base tracking-wide"
            >
              {locking
                ? t("snatchLocking")
                : t("snatchLock", { stake: stakeLabel })}
            </motion.button>
          )}

        {state.status === "active" && (
          <>
            <p className="text-center text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45">
              {iAmWaiting ? t("snatchCmdLocked") : t("snatchChooseCommand")}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {SNATCH_COMMANDS.map((cmd) => {
                const meta = CMD_META[cmd];
                const selected = myCommand === cmd;
                return (
                  <motion.button
                    key={cmd}
                    type="button"
                    disabled={Boolean(iAmWaiting)}
                    whileTap={{ scale: 0.9 }}
                    onClick={() => void onCommand(cmd)}
                    className="relative min-h-[5.5rem] overflow-hidden border px-1 py-3 disabled:cursor-not-allowed disabled:opacity-40"
                    style={{
                      borderColor: selected ? meta.accent : "rgba(255,255,255,0.2)",
                      background: selected
                        ? meta.accent
                        : "rgba(18,21,26,0.55)",
                      color: selected ? "var(--death-ink)" : "#f3f0ea",
                    }}
                  >
                    <AnimatePresence>
                      {selected ? (
                        <motion.span
                          key={`fx-${cmd}-${impactKey}`}
                          initial={{ opacity: 0.7, scale: 0.6 }}
                          animate={{ opacity: 0, scale: 1.6 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.45 }}
                          className="pointer-events-none absolute inset-0"
                          style={{ background: meta.accent }}
                        />
                      ) : null}
                    </AnimatePresence>
                    <span className="relative font-display text-3xl leading-none tracking-wide">
                      {meta.glyph}
                    </span>
                    <span className="relative mt-2 block text-[11px] font-bold tracking-[0.14em]">
                      {cmd}
                    </span>
                    <span className="relative mt-0.5 block font-prestige text-[10px] opacity-80">
                      {t(meta.nameKey)}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </>
        )}

        {error && (
          <p className="text-center text-sm text-[color:var(--accent)]" role="alert">
            {error}
          </p>
        )}

        <p className="text-center text-[10px] leading-relaxed text-white/40">
          {t("snatchLegend")}
        </p>
      </div>

      {/* Win / lose spectacle */}
      <AnimatePresence>
        {state.status === "settled" ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 px-4 backdrop-blur-[2px]"
          >
            <motion.div
              {...stampIn}
              transition={springSoft}
              className={`w-full border px-5 py-8 text-center ${
                won
                  ? "border-[color:var(--gain)] bg-[color:var(--gain)]/20"
                  : drew
                    ? "border-white/30 bg-white/10"
                    : "border-[color:var(--accent)] bg-[color:var(--accent)]/25"
              }`}
            >
              <p className="font-display text-5xl tracking-[0.08em] text-white">
                {won
                  ? t("snatchVictory")
                  : drew
                    ? t("snatchDrawTitle")
                    : t("snatchDefeat")}
              </p>
              <p className="mt-3 font-prestige text-base text-white/90">
                {won
                  ? t("snatchWinPot", { pot: potLabel })
                  : drew
                    ? t("snatchDrawRefund")
                    : t("snatchLoseStake")}
              </p>
              {lost ? (
                <motion.div
                  aria-hidden
                  className="mx-auto mt-4 h-px w-24 bg-[color:var(--accent)]"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                />
              ) : null}
              {onReturnToLobby && (
                <button
                  type="button"
                  onClick={onReturnToLobby}
                  className="btn-primary mt-7 min-h-12 px-6"
                >
                  {t("snatchReturnLobby")}
                </button>
              )}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export default TimeSnatchArena;
