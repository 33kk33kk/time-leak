"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimation } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useBgmOptional } from "@/components/BgmProvider";
import type { PlayerSeat } from "@/lib/timeSnatchChannel";
import type { SnatchCommandResponse, SnatchMatchRow } from "@/lib/snatchApi";
import {
  BANK_START,
  COMMIT_TURN_MS,
  ROUNDS_TO_WIN,
  SNATCH_STAKE_T,
  VICTORY_BASE_MULT,
  bankPct,
  lifePayoutT,
  type MatchOutcome,
  type RoundResult,
} from "@/lib/timeSnatchRules";
import { formatDurationSeconds } from "@/lib/formatDuration";
import { lossInsuranceRefundT } from "@/lib/inventory";
import { springSoft, stampIn } from "@/lib/motion";
import { playSnatchSfx, unlockSnatchSfx } from "@/lib/snatchSfx";

export type TimeSnatchArenaProps = {
  match: SnatchMatchRow;
  userId: string;
  seat: PlayerSeat;
  stakeT?: number;
  /** Lobby already consumed a 敗北30%保証 for this match. */
  insuranceArmed?: boolean;
  /** Player display name for self labels (rankings / Home profile). */
  youDisplayName?: string | null;
  className?: string;
  onSettled?: (info: {
    outcome: MatchOutcome | null;
    seat: PlayerSeat;
    winnerId: string | null;
    bankA: number;
    bankB: number;
    winsA: number;
    winsB: number;
    efficiency: number;
    multiplier: number;
    lifeWon: number;
    baseVictory: number;
    bankBonus: number;
    bankKept: number;
    insuranceRefundT?: number;
    remainingTimeT?: number;
  }) => void;
  onReturnToLobby?: () => void;
};

type CinemaPhase =
  | "idle"
  | "locking"
  | "suspense"
  | "blackout"
  | "reveal"
  | "slam"
  | "compare"
  | "verdict"
  | "matchEnd";

type RevealPayload = {
  commitA: number;
  commitB: number;
  result: RoundResult;
  matchOver: boolean;
  outcome: MatchOutcome | null;
  after: SnatchMatchRow;
};

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

function WinPips({
  wins,
  label,
  you,
  pulse,
}: {
  wins: number;
  label: string;
  you?: boolean;
  pulse?: boolean;
}) {
  return (
    <div className={`flex flex-col gap-0.5 ${you ? "" : "items-end text-right"}`}>
      <span
        className={`font-prestige text-[10px] font-semibold tracking-wide ${
          you ? "text-[color:var(--accent)]" : "text-[color:var(--muted)]"
        }`}
      >
        {label}
      </span>
      <div className={`flex gap-1 ${you ? "" : "flex-row-reverse"}`}>
        {Array.from({ length: ROUNDS_TO_WIN }).map((_, i) => (
          <motion.span
            key={i}
            animate={
              pulse && i === wins - 1
                ? { scale: [1, 1.45, 1], boxShadow: ["0 0 0 0 rgba(196,30,58,0)", "0 0 16px 4px rgba(196,30,58,0.7)", "0 0 0 0 rgba(196,30,58,0)"] }
                : {}
            }
            transition={{ duration: 0.55 }}
            className={`h-2.5 w-2.5 border ${
              i < wins
                ? "border-[color:var(--accent)] bg-[color:var(--accent)]"
                : "border-[color:var(--line)] bg-transparent"
            }`}
          />
        ))}
      </div>
      <span className="font-mono text-[10px] tabular-nums text-[color:var(--fog)]">
        {wins}/{ROUNDS_TO_WIN}
      </span>
    </div>
  );
}

function BankMeter({
  bank,
  label,
  tense,
}: {
  bank: number;
  label: string;
  tense?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, (bank / BANK_START) * 100));
  return (
    <div className="min-w-0 space-y-0.5">
      <div className="flex items-baseline justify-between gap-1">
        <span className="truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-[color:var(--muted)]">
          {label}
        </span>
        <motion.span
          animate={tense ? { opacity: [1, 0.55, 1] } : { opacity: 1 }}
          transition={tense ? { repeat: Infinity, duration: 1.1 } : undefined}
          className="font-mono text-sm font-semibold tabular-nums text-[color:var(--ink)]"
        >
          {bank}
          <span className="text-[color:var(--haze)]">/{BANK_START}</span>
        </motion.span>
      </div>
      <div className="h-1.5 overflow-hidden bg-black/40">
        <motion.div
          className="h-full origin-left bg-[color:var(--accent)]"
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ type: "spring", stiffness: 260, damping: 22 }}
        />
      </div>
    </div>
  );
}

export function TimeSnatchArena({
  match: initialMatch,
  userId,
  seat,
  stakeT = SNATCH_STAKE_T,
  className = "",
  insuranceArmed = false,
  youDisplayName = null,
  onSettled,
  onReturnToLobby,
}: TimeSnatchArenaProps) {
  const { t, locale } = useI18n();
  const bgm = useBgmOptional();
  const stageShake = useAnimation();
  const stakeLabel = formatDurationSeconds(stakeT, locale);
  const youLabel =
    youDisplayName?.trim() || t("snatchYou");

  const [match, setMatch] = useState(initialMatch);
  const [commitStr, setCommitStr] = useState("10");
  const [turnLeftMs, setTurnLeftMs] = useState<number>(COMMIT_TURN_MS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnDeadlineRef = useRef<number>(0);
  const autoCommitRef = useRef(false);
  const onCommitRef = useRef<() => void>(() => {});
  const [phase, setPhase] = useState<CinemaPhase>("idle");
  const [reveal, setReveal] = useState<RevealPayload | null>(null);
  const [displayYou, setDisplayYou] = useState<number | null>(null);
  const [displayOpp, setDisplayOpp] = useState<number | null>(null);
  const [suspenseTick, setSuspenseTick] = useState(0);
  const [pipPulse, setPipPulse] = useState(false);
  const [settledOverlay, setSettledOverlay] = useState(false);
  const [payoutPreview, setPayoutPreview] = useState<{
    baseVictory: number;
    bankBonus: number;
    bankKept: number;
    lifeWon: number;
    efficiency: number;
    multiplier: number;
  } | null>(null);

  const settledRef = useRef(false);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const cinemaLock = useRef(false);

  const myBank = seat === "a" ? match.bankA : match.bankB;
  const oppBank = seat === "a" ? match.bankB : match.bankA;
  const myWins = seat === "a" ? match.winsA : match.winsB;
  const oppWins = seat === "a" ? match.winsB : match.winsA;
  const myPending = seat === "a" ? match.pendingCommitA : match.pendingCommitB;

  const commitMax = myBank;
  const commitVal = useMemo(() => {
    const n = Math.floor(Number(commitStr));
    if (!Number.isFinite(n)) return 1;
    return Math.min(Math.max(n, 1), Math.max(1, commitMax));
  }, [commitStr, commitMax]);

  const previewIfWin = lifePayoutT(
    seat === "a" ? "a" : "b",
    stakeT,
    seat === "a" ? myBank : oppBank,
    seat === "a" ? oppBank : myBank
  );

  // Allocation-phase heartbeat + BGM tension.
  useEffect(() => {
    unlockSnatchSfx();
    if (phase !== "idle" || match.status !== "active") return;
    const id = window.setInterval(() => {
      playSnatchSfx("heartbeat");
    }, 1400);
    return () => window.clearInterval(id);
  }, [phase, match.status]);

  useEffect(() => {
    if (!bgm) return;
    if (
      phase === "suspense" ||
      phase === "blackout" ||
      phase === "reveal" ||
      phase === "slam" ||
      phase === "compare" ||
      phase === "verdict"
    ) {
      bgm.setIntensity("climax");
    } else if (phase === "matchEnd" || settledOverlay) {
      bgm.setIntensity("climax");
    } else if (match.status === "active") {
      bgm.setIntensity("normal");
    } else {
      bgm.setIntensity("soft");
    }
    return () => bgm.setIntensity("soft");
  }, [bgm, phase, match.status, settledOverlay]);

  useEffect(() => {
    if (myBank >= 1 && Number(commitStr) > myBank) {
      setCommitStr(String(myBank));
    }
  }, [myBank, commitStr]);

  // Reset per-turn timer when a new commit window opens.
  useEffect(() => {
    if (match.status !== "active" || phase !== "idle" || myPending) {
      return;
    }
    autoCommitRef.current = false;
    turnDeadlineRef.current = Date.now() + COMMIT_TURN_MS;
    setTurnLeftMs(COMMIT_TURN_MS);
    let raf = 0;
    const tick = () => {
      const left = Math.max(0, turnDeadlineRef.current - Date.now());
      setTurnLeftMs(left);
      if (left <= 0 && !autoCommitRef.current) {
        autoCommitRef.current = true;
        onCommitRef.current();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [match.status, phase, myPending, match.roundNumber]);

  const nudgeCommit = useCallback(
    (delta: number) => {
      if (busy || myPending || commitMax < 1) return;
      const next = Math.min(commitMax, Math.max(1, commitVal + delta));
      setCommitStr(String(next));
      playSnatchSfx(Math.abs(delta) >= 10 ? "step" : "tick");
    },
    [busy, myPending, commitMax, commitVal]
  );

  const shake = useCallback(
    async (strength = 6) => {
      await stageShake.start({
        x: [0, -strength, strength, -strength * 0.6, strength * 0.4, 0],
        transition: { duration: 0.28 },
      });
    },
    [stageShake]
  );

  const runRevealCinema = useCallback(
    async (payload: RevealPayload) => {
      if (cinemaLock.current) return;
      cinemaLock.current = true;
      setReveal(payload);
      setDisplayYou(null);
      setDisplayOpp(null);
      setPipPulse(false);

      setPhase("locking");
      playSnatchSfx("lock");
      await shake(4);
      await sleep(320);

      setPhase("suspense");
      for (let i = 0; i < 5; i++) {
        setSuspenseTick(i);
        playSnatchSfx(i % 2 === 0 ? "heartbeat" : "tick");
        await sleep(220 + i * 40);
      }

      setPhase("blackout");
      playSnatchSfx("whoosh");
      await sleep(380);

      setPhase("reveal");
      playSnatchSfx("slam");
      await shake(8);
      await sleep(420);

      setPhase("slam");
      await sleep(160);
      setDisplayYou(seat === "a" ? payload.commitA : payload.commitB);
      playSnatchSfx("slam");
      await shake(10);
      await sleep(340);
      setDisplayOpp(seat === "a" ? payload.commitB : payload.commitA);
      playSnatchSfx("slam");
      await shake(10);
      await sleep(480);

      setPhase("compare");
      playSnatchSfx("compare");
      await sleep(700);

      setPhase("verdict");
      setMatch(payload.after);
      setPipPulse(true);
      const youWinRound =
        (seat === "a" && payload.result === "a_wins") ||
        (seat === "b" && payload.result === "b_wins");
      if (payload.result === "tie") playSnatchSfx("tie");
      else if (youWinRound) playSnatchSfx("winRound");
      else playSnatchSfx("loseRound");
      await sleep(980);
      setPipPulse(false);

      setPhase("idle");
      setReveal(null);
      setDisplayYou(null);
      setDisplayOpp(null);
      cinemaLock.current = false;

      if (!payload.matchOver) return;

      setPhase("matchEnd");
      try {
        const res = await fetch("/api/snatch/settle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ matchId: payload.after.id }),
          cache: "no-store",
        });
        const json = (await res.json().catch(() => null)) as {
          match?: SnatchMatchRow;
          outcome?: MatchOutcome;
          efficiency?: number;
          multiplier?: number;
          baseVictory?: number;
          bankBonus?: number;
          bankKept?: number;
          insuranceRefundT?: number;
          remainingTimeT?: number;
          error?: string;
        } | null;
        if (!res.ok || !json?.match) {
          setError(json?.error ?? "settle failed");
          setPhase("idle");
          return;
        }
        setMatch(json.match);
        const outcome = json.outcome ?? payload.outcome ?? "draw";
        const payout = lifePayoutT(
          outcome,
          stakeT,
          json.match.bankA,
          json.match.bankB
        );
        const lost =
          (seat === "a" && outcome === "b") ||
          (seat === "b" && outcome === "a");
        const insuranceRefundT = Math.max(
          0,
          Math.floor(
            typeof json.insuranceRefundT === "number"
              ? json.insuranceRefundT
              : insuranceArmed && lost
                ? lossInsuranceRefundT(stakeT)
                : 0
          )
        );
        const lifeWon =
          (seat === "a" ? payout.toA : seat === "b" ? payout.toB : 0) +
          (lost ? insuranceRefundT : 0);
        const baseVictory = json.baseVictory ?? payout.baseVictory;
        const bankBonus = json.bankBonus ?? payout.bankBonus;
        const bankKept = json.bankKept ?? payout.bankKept;
        setPayoutPreview({
          baseVictory,
          bankBonus,
          bankKept,
          lifeWon,
          efficiency: json.efficiency ?? payout.efficiency,
          multiplier: json.multiplier ?? payout.multiplier,
        });
        setSettledOverlay(true);
        const won =
          (seat === "a" && outcome === "a") ||
          (seat === "b" && outcome === "b");
        if (won) {
          playSnatchSfx("victory");
          await sleep(280);
          if (bankBonus > 0) playSnatchSfx("bonus");
        } else if (outcome === "draw") {
          playSnatchSfx("tie");
        } else {
          playSnatchSfx("defeat");
        }
        await shake(won ? 7 : 5);
        if (!settledRef.current) {
          settledRef.current = true;
          window.setTimeout(() => {
            onSettledRef.current?.({
              outcome,
              seat,
              winnerId: json.match!.winnerId,
              bankA: json.match!.bankA,
              bankB: json.match!.bankB,
              winsA: json.match!.winsA,
              winsB: json.match!.winsB,
              efficiency: json.efficiency ?? payout.efficiency,
              multiplier: json.multiplier ?? payout.multiplier,
              lifeWon,
              baseVictory,
              bankBonus,
              bankKept,
              insuranceRefundT:
                insuranceRefundT > 0 ? insuranceRefundT : undefined,
              remainingTimeT: json.remainingTimeT,
            });
          }, 1800);
        }
      } catch {
        setError("settle failed");
        setPhase("idle");
      }
    },
    [seat, stakeT, shake, insuranceArmed]
  );

  const onCommit = useCallback(async () => {
    if (busy || myPending || myBank < 1 || phase !== "idle" || cinemaLock.current)
      return;
    unlockSnatchSfx();
    bgm?.unlock();
    setBusy(true);
    setError(null);
    playSnatchSfx("lock");
    try {
      const res = await fetch("/api/snatch/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchId: match.id, commit: commitVal }),
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as
        | (SnatchCommandResponse & { error?: string })
        | null;
      if (!res.ok || !json?.match) {
        setError(json?.error ?? "commit failed");
        return;
      }
      if (json.revealed) {
        await runRevealCinema({
          ...json.revealed,
          after: json.match,
        });
      } else {
        setMatch(json.match);
        setPhase("suspense");
        playSnatchSfx("heartbeat");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "commit failed");
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    myPending,
    myBank,
    phase,
    match.id,
    commitVal,
    runRevealCinema,
    bgm,
  ]);
  onCommitRef.current = () => {
    void onCommit();
  };

  const turnSec = (turnLeftMs / 1000).toFixed(1);
  const turnUrgent = turnLeftMs <= 5_000;

  const won =
    match.status === "settled" &&
    ((seat === "a" && match.winnerId === match.playerA) ||
      (seat === "b" && match.winnerId === match.playerB));
  const drew = match.status === "settled" && match.winnerId == null;
  const lost = match.status === "settled" && !won && !drew;

  void userId;

  return (
    <motion.div
      data-scene="snatch"
      animate={stageShake}
      className={`relative mx-auto flex h-full min-h-0 w-full flex-col overflow-hidden border border-[color:var(--line)] bg-[color:var(--steel)] text-[color:var(--ink)] ${className}`}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_18%,rgba(196,30,58,0.42),transparent_55%),linear-gradient(180deg,#141018_0%,#2a323c_50%,#0e1014_100%)]"
      />
      {phase === "idle" && match.status === "active" ? (
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[1]"
          animate={{
            background: [
              "radial-gradient(ellipse at 50% 80%, rgba(196,30,58,0.12), transparent 55%)",
              "radial-gradient(ellipse at 50% 80%, rgba(196,30,58,0.28), transparent 55%)",
              "radial-gradient(ellipse at 50% 80%, rgba(196,30,58,0.12), transparent 55%)",
            ],
          }}
          transition={{ repeat: Infinity, duration: 1.4 }}
        />
      ) : null}

      <header className="relative z-[2] flex shrink-0 items-center justify-between gap-2 px-2.5 pb-0.5 pt-1.5">
        <div className="min-w-0">
          <p className="font-display text-base tracking-[0.08em] text-[color:var(--accent)]">
            {t("snatchTitle")}
          </p>
          <p className="truncate font-mono text-[9px] uppercase tracking-[0.12em] text-[color:var(--muted)]">
            {stakeLabel} · ×{VICTORY_BASE_MULT}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[8px] font-semibold uppercase tracking-[0.16em] text-[color:var(--muted)]">
            {t("snatchRound")}
          </p>
          <p className="font-mono text-xl leading-none tabular-nums text-[color:var(--ink)]">
            {Math.max(1, match.roundNumber)}
          </p>
        </div>
      </header>

      <section className="relative z-[2] grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-1.5 px-2.5 py-1">
        <WinPips wins={myWins} label={youLabel} you pulse={pipPulse} />
        <motion.div
          key={match.roundNumber}
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="flex h-8 w-8 items-center justify-center border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/20 font-display text-sm tracking-widest text-[color:var(--accent)]"
        >
          VS
        </motion.div>
        <WinPips
          wins={oppWins}
          label={seat === "a" ? t("snatchOppB") : t("snatchOppA")}
          pulse={pipPulse}
        />
      </section>

      <section className="relative z-[2] grid shrink-0 grid-cols-2 gap-2 px-2.5 pb-0.5">
        <BankMeter
          bank={myBank}
          label={t("snatchBankYou")}
          tense={phase === "idle"}
        />
        <BankMeter bank={oppBank} label={t("snatchBankOpp")} />
      </section>

      <p className="relative z-[2] shrink-0 truncate px-2.5 pb-0.5 text-[9px] text-[color:var(--muted)]">
        {t("snatchPayoutFormula", {
          base: formatDurationSeconds(previewIfWin.baseVictory, locale),
          bonus: formatDurationSeconds(previewIfWin.bankBonus, locale),
          total: formatDurationSeconds(previewIfWin.toA || previewIfWin.toB, locale),
        })}
      </p>

      <div className="relative z-[2] flex min-h-0 flex-1 flex-col gap-1.5 px-2.5 pb-2 pt-1">
        {match.status === "active" && phase === "idle" ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--muted)]">
                {myPending ? t("snatchCommitLocked") : t("snatchChooseCommit")}
              </p>
              {!myPending ? (
                <p
                  className={`font-mono text-sm tabular-nums ${
                    turnUrgent
                      ? "text-[color:var(--accent)]"
                      : "text-[color:var(--fog)]"
                  }`}
                  aria-live="polite"
                >
                  {t("snatchTurnTimer", { sec: turnSec })}
                </p>
              ) : null}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={busy || myPending || commitVal <= 1}
                onClick={() => nudgeCommit(-10)}
                className="min-h-11 min-w-10 border border-[color:var(--line)] bg-black/35 font-mono text-[11px] text-[color:var(--fog)] disabled:opacity-40"
              >
                −10
              </button>
              <button
                type="button"
                disabled={busy || myPending || commitVal <= 1}
                onClick={() => nudgeCommit(-5)}
                className="min-h-11 min-w-9 border border-[color:var(--line)] bg-black/35 font-mono text-[11px] text-[color:var(--fog)] disabled:opacity-40"
              >
                −5
              </button>
              <button
                type="button"
                disabled={busy || myPending || commitVal <= 1}
                onClick={() => nudgeCommit(-1)}
                className="min-h-11 min-w-9 border border-[color:var(--line)] bg-black/35 font-mono text-sm text-[color:var(--fog)] disabled:opacity-40"
              >
                −1
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={commitMax}
                value={commitStr}
                disabled={busy || myPending || commitMax < 1}
                onChange={(e) => setCommitStr(e.target.value)}
                aria-label={t("snatchCommitAmount")}
                className="min-h-11 min-w-0 flex-1 border border-[color:var(--line)] bg-black/45 px-1.5 text-center font-mono text-xl tabular-nums text-[color:var(--ink)] outline-none focus:border-[color:var(--accent)]"
              />
              <button
                type="button"
                disabled={busy || myPending || commitVal >= commitMax}
                onClick={() => nudgeCommit(1)}
                className="min-h-11 min-w-9 border border-[color:var(--line)] bg-black/35 font-mono text-sm text-[color:var(--fog)] disabled:opacity-40"
              >
                +1
              </button>
              <button
                type="button"
                disabled={busy || myPending || commitVal >= commitMax}
                onClick={() => nudgeCommit(5)}
                className="min-h-11 min-w-9 border border-[color:var(--line)] bg-black/35 font-mono text-[11px] text-[color:var(--fog)] disabled:opacity-40"
              >
                +5
              </button>
              <button
                type="button"
                disabled={busy || myPending || commitVal >= commitMax}
                onClick={() => nudgeCommit(10)}
                className="min-h-11 min-w-10 border border-[color:var(--line)] bg-black/35 font-mono text-[11px] text-[color:var(--fog)] disabled:opacity-40"
              >
                +10
              </button>
            </div>

            <input
              type="range"
              min={1}
              max={Math.max(1, commitMax)}
              step={1}
              value={commitVal}
              disabled={busy || myPending || commitMax < 1}
              onChange={(e) => {
                setCommitStr(e.target.value);
                playSnatchSfx("tick");
              }}
              className="w-full accent-[color:var(--accent)]"
            />

            <div className="grid grid-cols-6 gap-1">
              {[1, 5, 10, 20, 50]
                .filter((n) => n <= commitMax)
                .map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={busy || myPending}
                    onClick={() => {
                      setCommitStr(String(n));
                      playSnatchSfx("tick");
                    }}
                    className={`min-h-10 font-mono text-[12px] disabled:opacity-40 ${
                      commitVal === n
                        ? "border border-[color:var(--accent)] bg-[color:var(--accent)]/25 text-[color:var(--accent)]"
                        : "border border-[color:var(--line)] bg-black/30 text-[color:var(--fog)]"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              <button
                type="button"
                disabled={busy || myPending || commitMax < 1}
                onClick={() => {
                  setCommitStr(String(commitMax));
                  playSnatchSfx("tick");
                }}
                className="min-h-10 border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/20 font-mono text-[11px] font-bold tracking-wide text-[color:var(--accent)] disabled:opacity-40"
              >
                MAX
              </button>
            </div>

            <motion.button
              type="button"
              disabled={busy || myPending || commitMax < 1}
              whileTap={{ scale: 0.96 }}
              onClick={() => void onCommit()}
              className="btn-primary relative mt-auto min-h-12 w-full overflow-hidden text-sm tracking-wide"
            >
              <motion.span
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[color:var(--fog)]/20"
                animate={{ x: ["-120%", "120%"] }}
                transition={{ repeat: Infinity, duration: 2.4, ease: "linear" }}
              />
              <span className="relative">
                {busy
                  ? "…"
                  : myPending
                    ? t("snatchCommitLocked")
                    : t("snatchLockCommit", { n: commitVal })}
              </span>
            </motion.button>
          </>
        ) : (
          <div className="mt-auto" />
        )}

        {error ? (
          <p className="text-center text-sm text-[color:var(--accent)]" role="alert">
            {error}
          </p>
        ) : null}

        <p className="truncate text-center text-[9px] text-[color:var(--haze)]">
          {t("snatchLegend")}
        </p>
      </div>

      {/* —— Cinema overlays —— */}
      <AnimatePresence>
        {phase !== "idle" && phase !== "matchEnd" ? (
          <motion.div
            key="cinema"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-30 flex flex-col items-center justify-center px-4"
            style={{
              background:
                phase === "blackout"
                  ? "#000"
                  : "rgba(0,0,0,0.82)",
            }}
          >
            {phase === "locking" || phase === "suspense" ? (
              <div className="text-center">
                <motion.p
                  key={suspenseTick}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="font-display text-3xl tracking-[0.28em] text-[color:var(--ink)]"
                >
                  {phase === "locking"
                    ? t("snatchCinemaLock")
                    : t("snatchCinemaSuspense")}
                </motion.p>
                <div className="mt-6 flex justify-center gap-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <motion.span
                      key={i}
                      className="h-2 w-2 rounded-full bg-[color:var(--accent)]"
                      animate={{
                        opacity: i <= suspenseTick ? 1 : 0.2,
                        scale: i === suspenseTick ? 1.4 : 1,
                      }}
                    />
                  ))}
                </div>
              </div>
            ) : null}

            {phase === "blackout" ? (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 1, 0] }}
                transition={{ duration: 0.38 }}
                className="font-display text-5xl tracking-[0.3em] text-[color:var(--ink)]"
              >
                …
              </motion.p>
            ) : null}

            {phase === "reveal" ? (
              <motion.p
                {...stampIn}
                transition={springSoft}
                className="font-display text-5xl tracking-[0.22em] text-[color:var(--accent)]"
              >
                {t("snatchReveal")}
              </motion.p>
            ) : null}

            {(phase === "slam" || phase === "compare" || phase === "verdict") &&
            reveal ? (
              <div className="grid w-full grid-cols-3 items-center gap-2">
                <motion.div
                  key={`you-${displayYou ?? "q"}`}
                  initial={{ scale: 2.2, y: -56, opacity: 0, rotate: -6 }}
                  animate={{ scale: 1, y: 0, opacity: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 420, damping: 14 }}
                  className="border border-[color:var(--line)] bg-[color:var(--accent)]/30 py-6 text-center shadow-[0_0_40px_rgba(196,30,58,0.35)]"
                >
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--muted)]">
                    {youLabel}
                  </p>
                  <p className="mt-1 font-display text-6xl tabular-nums text-[color:var(--ink)]">
                    {displayYou ?? "?"}
                  </p>
                </motion.div>
                <motion.p
                  animate={
                    phase === "compare" || phase === "verdict"
                      ? { scale: [1, 1.35, 1], color: ["#fff", "#c41e3a", "#fff"] }
                      : {}
                  }
                  transition={{ duration: 0.55 }}
                  className="text-center font-display text-3xl text-[color:var(--fog)]"
                >
                  VS
                </motion.p>
                <motion.div
                  key={`opp-${displayOpp ?? "q"}`}
                  initial={{ scale: 2.2, y: -56, opacity: 0, rotate: 6 }}
                  animate={{ scale: 1, y: 0, opacity: 1, rotate: 0 }}
                  transition={{
                    type: "spring",
                    stiffness: 420,
                    damping: 14,
                    delay: 0.05,
                  }}
                  className="border border-[color:var(--line)] bg-[color:var(--surface)] py-6 text-center"
                >
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--muted)]">
                    {t("snatchOppB")}
                  </p>
                  <p className="mt-1 font-display text-6xl tabular-nums text-[color:var(--ink)]">
                    {displayOpp ?? "?"}
                  </p>
                </motion.div>
              </div>
            ) : null}

            {phase === "verdict" && reveal ? (
              <motion.p
                initial={{ opacity: 0, scale: 0.6, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={springSoft}
                className={`mt-8 border px-5 py-3 font-display text-3xl tracking-[0.12em] ${
                  reveal.result === "tie"
                    ? "border-[color:var(--line)] text-[color:var(--ink)]"
                    : (seat === "a" && reveal.result === "a_wins") ||
                        (seat === "b" && reveal.result === "b_wins")
                      ? "border-[color:var(--gain)] bg-[color:var(--gain)]/25 text-[color:var(--gain)]"
                      : "border-[color:var(--accent)] bg-[color:var(--accent)]/30 text-[color:var(--accent)]"
                }`}
              >
                {reveal.result === "tie"
                  ? t("snatchRoundTie")
                  : (seat === "a" && reveal.result === "a_wins") ||
                      (seat === "b" && reveal.result === "b_wins")
                    ? t("snatchRoundWin")
                    : t("snatchRoundLose")}
              </motion.p>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {settledOverlay ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 px-4"
          >
            <motion.div
              {...stampIn}
              transition={springSoft}
              className={`w-full border px-5 py-7 text-center ${
                won
                  ? "border-[color:var(--gain)] bg-[color:var(--gain)]/20"
                  : drew
                    ? "border-[color:var(--line)] bg-[color:var(--surface)]"
                    : "border-[color:var(--accent)] bg-[color:var(--accent)]/25"
              }`}
            >
              <p className="font-display text-5xl tracking-[0.08em] text-[color:var(--ink)]">
                {won
                  ? t("snatchVictory")
                  : drew
                    ? t("snatchDrawTitle")
                    : t("snatchDefeat")}
              </p>

              {won && payoutPreview ? (
                <div className="mt-5 space-y-2 border border-[color:var(--line)] bg-black/35 px-3 py-3 text-left font-mono text-[12px] text-[color:var(--ink)]">
                  <p className="flex justify-between gap-2">
                    <span className="text-[color:var(--muted)]">{t("snatchVictoryReward")}</span>
                    <span>
                      +{formatDurationSeconds(payoutPreview.baseVictory, locale)}
                      <span className="text-[color:var(--haze)]"> (×{VICTORY_BASE_MULT})</span>
                    </span>
                  </p>
                  <p className="flex justify-between gap-2">
                    <span className="text-[color:var(--muted)]">
                      {t("snatchBankKeepBonus")}
                      <span className="text-[color:var(--haze)]">
                        {" "}
                        ({bankPct(payoutPreview.bankKept)}%)
                      </span>
                    </span>
                    <motion.span
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.35 }}
                      className="text-[color:var(--gain)]"
                    >
                      +{formatDurationSeconds(payoutPreview.bankBonus, locale)}
                    </motion.span>
                  </p>
                  <p className="flex justify-between gap-2 border-t border-[color:var(--line)] pt-2 text-sm font-semibold text-[color:var(--gain)]">
                    <span>{t("snatchPayoutTotal")}</span>
                    <span>
                      +{formatDurationSeconds(payoutPreview.lifeWon, locale)}
                    </span>
                  </p>
                </div>
              ) : (
                <p className="mt-3 font-prestige text-base text-[color:var(--ink)]">
                  {drew ? t("snatchDrawRefund") : t("snatchLoseStake")}
                </p>
              )}

              {lost ? (
                <motion.div
                  aria-hidden
                  className="mx-auto mt-4 h-px w-24 bg-[color:var(--accent)]"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                />
              ) : null}
              {onReturnToLobby ? (
                <button
                  type="button"
                  onClick={onReturnToLobby}
                  className="btn-primary mt-7 min-h-12 px-6"
                >
                  {t("snatchReturnLobby")}
                </button>
              ) : null}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}

export default TimeSnatchArena;
