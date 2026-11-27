"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimation } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useBgmOptional } from "@/components/BgmProvider";
import { useLife } from "@/components/LifeProvider";
import type { PlayerSeat } from "@/lib/timeSnatchChannel";
import type { SnatchCommandResponse, SnatchMatchRow } from "@/lib/snatchApi";
import { mockLifeHeaders } from "@/lib/mockLifeHeader";
import {
  BANK_START,
  COMMIT_TURN_MS,
  ROUNDS_TO_WIN,
  SNATCH_STAKE_T,
  VICTORY_BASE_MULT,
  lifePayoutT,
  matchLifeRemaining,
  safestTimeoutCommit,
  type MatchOutcome,
  type RoundResult,
} from "@/lib/timeSnatchRules";
import { formatDurationSeconds } from "@/lib/formatDuration";
import { lossInsuranceRefundT } from "@/lib/inventory";
import { prefersReducedMotion, springSoft, stampIn } from "@/lib/motion";
import { playSnatchSfx, unlockSnatchSfx } from "@/lib/snatchSfx";
import {
  clearMatchRoundTape,
  persistMatchRoundTape,
  readMatchRoundTape,
  type BestSnatchRound,
} from "@/lib/bestSnatch";

export type TimeSnatchArenaProps = {
  match: SnatchMatchRow;
  userId: string;
  seat: PlayerSeat;
  stakeT?: number;
  /** Lobby already consumed a 敗北30%保証 for this match. */
  insuranceArmed?: boolean;
  /** Player display name for self labels (rankings / Home profile). */
  youDisplayName?: string | null;
  /** Pause 100ms UI timers while the Snatch tab is hidden. */
  active?: boolean;
  className?: string;
  onConnectionLost?: () => void;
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
    rounds: BestSnatchRound[];
    endReason?: "life_death";
    lifeDeathUserId?: string;
  }) => void;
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

function LifeReadout({
  life,
  label,
  you,
  hit,
}: {
  life: number;
  label: string;
  you?: boolean;
  hit?: boolean;
}) {
  return (
    <motion.div
      className={`relative flex flex-col gap-0.5 ${
        you ? "" : "items-end text-right"
      }`}
      animate={
        hit
          ? {
              x: you ? [0, -7, 6, -5, 3, 0] : [0, 7, -6, 5, -3, 0],
              filter: [
                "brightness(1)",
                "brightness(1.85)",
                "brightness(0.85)",
                "brightness(1.35)",
                "brightness(1)",
              ],
            }
          : { x: 0, filter: "brightness(1)" }
      }
      transition={{ duration: 0.55, ease: "easeOut" }}
    >
      {hit ? (
        <>
          <motion.span
            aria-hidden
            initial={{ opacity: 0.95, scale: 0.45 }}
            animate={{ opacity: 0, scale: 2.8 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className="pointer-events-none absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(248,113,113,0.7),transparent_68%)]"
          />
          <motion.span
            aria-hidden
            initial={{ opacity: 0.8, scale: 0.8 }}
            animate={{ opacity: [0.8, 0], scale: [0.8, 1.6] }}
            transition={{ duration: 0.4 }}
            className="pointer-events-none absolute inset-[-6px] border border-[#ff6b81]/80 shadow-[0_0_22px_rgba(255,107,129,0.55)]"
          />
        </>
      ) : null}
      <span
        className={`font-prestige text-[10px] font-semibold tracking-wide ${
          you ? "text-[color:var(--accent)]" : "text-[color:var(--muted)]"
        }`}
      >
        {label}
      </span>
      <motion.p
        key={`${life}-${hit ? "hit" : "ok"}`}
        initial={
          hit
            ? { scale: 1.85, x: you ? -10 : 10, color: "#fecaca" }
            : false
        }
        animate={{
          scale: hit ? [1.85, 0.92, 1.12, 1] : 1,
          x: 0,
          color: life <= 1 ? "#f87171" : "#f4f0ea",
        }}
        transition={{ duration: 0.55, ease: "easeOut" }}
        className={`font-display text-[2.6rem] leading-none tabular-nums tracking-tight ${
          hit ? "drop-shadow-[0_0_18px_rgba(248,113,113,0.85)]" : ""
        }`}
      >
        {life}
      </motion.p>
      <div
        className={`flex gap-0.5 ${you ? "" : "flex-row-reverse"}`}
        aria-label={`${life} / ${ROUNDS_TO_WIN}`}
      >
        {Array.from({ length: ROUNDS_TO_WIN }).map((_, i) => {
          const filled = i < life;
          const critical = filled && life <= 1;
          return (
            <motion.span
              key={i}
              animate={
                hit && i === life
                  ? {
                      scale: [1, 1.55, 0.85, 1],
                      opacity: [1, 1, 0.45, 0.4],
                    }
                  : { scale: filled ? 1 : 0.82, opacity: filled ? 1 : 0.32 }
              }
              transition={{ duration: 0.45 }}
              className={`inline-flex items-center justify-center select-none font-display leading-none ${
                filled ? "text-[1.45rem]" : "text-[0.95rem]"
              } ${
                critical
                  ? "text-[#ff6b81] drop-shadow-[0_0_8px_rgba(255,107,129,0.75)]"
                  : filled
                    ? you
                      ? "text-[color:var(--accent)] drop-shadow-[0_0_6px_rgba(62,224,138,0.55)]"
                      : "text-[#f3f0ea] drop-shadow-[0_0_5px_rgba(243,240,234,0.35)]"
                    : "text-[color:var(--ink)]/30"
              }`}
              aria-hidden
            >
              {filled ? "♥" : "♡"}
            </motion.span>
          );
        })}
      </div>
    </motion.div>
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
  active = true,
  onConnectionLost,
  onSettled,
}: TimeSnatchArenaProps) {
  const { t, locale } = useI18n();
  const life = useLife();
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
  const [timeoutNote, setTimeoutNote] = useState<string | null>(null);
  const turnDeadlineRef = useRef<number>(0);
  const autoCommitRef = useRef(false);
  const onCommitRef = useRef<(opts?: { timeout?: boolean }) => void>(() => {});
  const [phase, setPhase] = useState<CinemaPhase>("idle");
  const [reveal, setReveal] = useState<RevealPayload | null>(null);
  const [displayYou, setDisplayYou] = useState<number | null>(null);
  /** Opp hand: ones first, then tens (null tens = still hidden). */
  const [oppOnes, setOppOnes] = useState<number | null>(null);
  const [oppTens, setOppTens] = useState<number | null>(null);
  const [suspenseTick, setSuspenseTick] = useState(0);
  const [lifeHitSide, setLifeHitSide] = useState<"you" | "opp" | null>(null);
  /** Winning hand box celebrate during verdict (per-turn, not only match end). */
  const [handWinSide, setHandWinSide] = useState<"you" | "opp" | null>(null);
  const settledRef = useRef(false);
  const lifeRetireRef = useRef(false);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const cinemaLock = useRef(false);
  const handledRevealRef = useRef("");
  const emitSettledFromJsonRef = useRef<
    (
      json: {
        match: SnatchMatchRow;
        outcome?: MatchOutcome;
        efficiency?: number;
        multiplier?: number;
        baseVictory?: number;
        bankBonus?: number;
        bankKept?: number;
        insuranceRefundT?: number;
        remainingTimeT?: number;
        endReason?: "life_death";
        lifeDeathUserId?: string;
      },
      fallbackOutcome: MatchOutcome | null
    ) => Promise<void>
  >(async () => {});
  /** Round timeline for Best Snatch replay. */
  const roundLogRef = useRef<BestSnatchRound[]>(
    readMatchRoundTape(initialMatch.id)
  );

  useEffect(() => {
    const taped = readMatchRoundTape(initialMatch.id);
    if (taped.length > roundLogRef.current.length) {
      roundLogRef.current = taped;
    }
  }, [initialMatch.id]);

  const myBank = seat === "a" ? match.bankA : match.bankB;
  const oppBank = seat === "a" ? match.bankB : match.bankA;
  const myWins = seat === "a" ? match.winsA : match.winsB;
  const oppWins = seat === "a" ? match.winsB : match.winsA;
  const myLife = matchLifeRemaining(oppWins);
  const oppLife = matchLifeRemaining(myWins);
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
    seat === "a" ? oppBank : myBank,
    seat === "a" ? myWins + 1 : oppWins,
    seat === "a" ? oppWins : myWins + 1
  );

  // Allocation-phase heartbeat + BGM tension.
  useEffect(() => {
    unlockSnatchSfx();
    if (!active || phase !== "idle" || match.status !== "active") return;
    const id = window.setInterval(() => {
      playSnatchSfx("heartbeat");
    }, 1400);
    return () => window.clearInterval(id);
  }, [active, phase, match.status]);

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
    } else if (phase === "matchEnd") {
      bgm.setIntensity("climax");
    } else if (match.status === "active") {
      bgm.setIntensity("normal");
    } else {
      bgm.setIntensity("soft");
    }
    return () => bgm.setIntensity("soft");
  }, [bgm, phase, match.status]);

  useEffect(() => {
    if (myBank >= 1 && Number(commitStr) > myBank) {
      setCommitStr(String(myBank));
    }
  }, [myBank, commitStr]);

  // Empty hand → auto-forfeit (hand 0 loses immediately).
  useEffect(() => {
    if (
      match.status !== "active" ||
      phase !== "idle" ||
      myPending ||
      myBank >= 1 ||
      cinemaLock.current
    ) {
      return;
    }
    const id = window.setTimeout(() => {
      void onCommitRef.current();
    }, 280);
    return () => window.clearTimeout(id);
  }, [match.status, phase, myPending, myBank]);

  // Reset per-turn deadline when a new commit window opens (not on tab hide).
  useEffect(() => {
    if (match.status !== "active" || phase !== "idle" || myPending) {
      return;
    }
    autoCommitRef.current = false;
    turnDeadlineRef.current = Date.now() + COMMIT_TURN_MS;
    setTurnLeftMs(COMMIT_TURN_MS);
    setTimeoutNote(null);
  }, [match.status, phase, myPending, match.roundNumber]);

  useEffect(() => {
    if (!active || match.status !== "active" || phase !== "idle" || myPending) {
      return;
    }
    const tick = () => {
      const left = Math.max(0, turnDeadlineRef.current - Date.now());
      setTurnLeftMs(left);
      if (left <= 0 && !autoCommitRef.current) {
        autoCommitRef.current = true;
        onCommitRef.current({ timeout: true });
      }
    };
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [active, match.status, phase, myPending, match.roundNumber]);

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
      const heavy = strength >= 14;
      await stageShake.start({
        x: heavy
          ? [0, -strength, strength, -strength * 0.85, strength * 0.7, -strength * 0.35, 0]
          : [0, -strength, strength, -strength * 0.6, strength * 0.4, 0],
        y: heavy ? [0, 4, -3, 5, -2, 0] : 0,
        transition: { duration: heavy ? 0.48 : 0.28 },
      });
    },
    [stageShake]
  );

  const runRevealCinema = useCallback(
    async (payload: RevealPayload) => {
      if (cinemaLock.current) return;
      cinemaLock.current = true;
      const skipCinema = prefersReducedMotion();
      const wait = (ms: number) => (skipCinema ? Promise.resolve() : sleep(ms));
      const rumble = (n: number) => (skipCinema ? Promise.resolve() : shake(n));
      setReveal(payload);
      setDisplayYou(null);
      setOppOnes(null);
      setOppTens(null);
      setLifeHitSide(null);
      setHandWinSide(null);

      setPhase("locking");
      playSnatchSfx("lock");
      await rumble(4);
      await wait(160);

      setPhase("suspense");
      for (let i = 0; i < 7; i++) {
        setSuspenseTick(i);
        playSnatchSfx(i % 2 === 0 ? "heartbeat" : "tick");
        await wait(150 + i * 28);
      }

      setPhase("blackout");
      playSnatchSfx("whoosh");
      await wait(210);

      setPhase("reveal");
      playSnatchSfx("slam");
      await rumble(8);
      await wait(240);

      setPhase("slam");
      await wait(180);
      setDisplayYou(seat === "a" ? payload.commitA : payload.commitB);
      playSnatchSfx("slam");
      await rumble(10);
      // Hold after your digits — halved empty wait; tens ため below stays.
      await wait(460);
      playSnatchSfx("heartbeat");
      await wait(210);
      const oppCommit =
        seat === "a" ? payload.commitB : payload.commitA;
      const ones = ((Math.floor(oppCommit) % 10) + 10) % 10;
      const tens = Math.floor(Math.max(0, Math.floor(oppCommit)) / 10);
      // Ones first; tens gets a heavier ため (pause + heartbeat) before landing.
      setOppOnes(ones);
      playSnatchSfx("tick");
      await rumble(6);
      // Was a single 1100ms hold → now 1450 + heartbeat + 700 = 2150ms ため.
      await wait(1450);
      playSnatchSfx("heartbeat");
      await wait(700);
      setOppTens(tens);
      playSnatchSfx("slam");
      await rumble(12);
      await wait(720);

      setPhase("compare");
      playSnatchSfx("compare");
      await wait(780);

      setPhase("verdict");
      setMatch(payload.after);
      const youWinRound =
        (seat === "a" && payload.result === "a_wins") ||
        (seat === "b" && payload.result === "b_wins");
      if (payload.result !== "tie") {
        setLifeHitSide(youWinRound ? "opp" : "you");
        setHandWinSide(youWinRound ? "you" : "opp");
        await rumble(youWinRound ? 14 : 18);
      } else {
        setHandWinSide(null);
      }
      const roundResult: BestSnatchRound["result"] =
        payload.result === "tie"
          ? "tie"
          : youWinRound
            ? "win"
            : "lose";
      const commitYou =
        seat === "a" ? payload.commitA : payload.commitB;
      const commitOpp =
        seat === "a" ? payload.commitB : payload.commitA;
      const winsYouAfter =
        seat === "a" ? payload.after.winsA : payload.after.winsB;
      const winsOppAfter =
        seat === "a" ? payload.after.winsB : payload.after.winsA;
      const bankYouAfter =
        seat === "a" ? payload.after.bankA : payload.after.bankB;
      const bankOppAfter =
        seat === "a" ? payload.after.bankB : payload.after.bankA;
      const nextTape: BestSnatchRound[] = [
        ...roundLogRef.current,
        {
          round: roundLogRef.current.length + 1,
          commitYou,
          commitOpp,
          result: roundResult,
          bankYouAfter,
          bankOppAfter,
          winsYouAfter,
          winsOppAfter,
        },
      ];
      roundLogRef.current = nextTape;
      persistMatchRoundTape(payload.after.id, nextTape);
      if (payload.result === "tie") playSnatchSfx("tie");
      else if (youWinRound) playSnatchSfx("winRound");
      else playSnatchSfx("loseRound");
      await wait(1180);
      setLifeHitSide(null);
      setHandWinSide(null);

      setPhase("idle");
      setReveal(null);
      setDisplayYou(null);
      setOppOnes(null);
      setOppTens(null);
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
          endReason?: "life_death";
          lifeDeathUserId?: string;
          error?: string;
        } | null;
        if (!res.ok || !json?.match) {
          setError(json?.error ?? "settle failed");
          setPhase("idle");
          return;
        }
        await emitSettledFromJsonRef.current(
          { ...json, match: json.match },
          payload.outcome ?? null
        );
      } catch {
        setError("settle failed");
        setPhase("idle");
      }
    },
    [seat, stakeT, shake, insuranceArmed]
  );

  const emitSettledFromJson = useCallback(
    async (
      json: {
        match: SnatchMatchRow;
        outcome?: MatchOutcome;
        efficiency?: number;
        multiplier?: number;
        baseVictory?: number;
        bankBonus?: number;
        bankKept?: number;
        insuranceRefundT?: number;
        remainingTimeT?: number;
        endReason?: "life_death";
        lifeDeathUserId?: string;
      },
      fallbackOutcome: MatchOutcome | null
    ) => {
      setMatch(json.match);
      const outcome = json.outcome ?? fallbackOutcome ?? "draw";
      const payout = lifePayoutT(
        outcome,
        stakeT,
        json.match.bankA,
        json.match.bankB,
        json.match.winsA,
        json.match.winsB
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
        const fromRef = [...roundLogRef.current];
        const fromTape = readMatchRoundTape(json.match.id);
        const rounds =
          fromRef.length >= fromTape.length ? fromRef : fromTape;
        clearMatchRoundTape(json.match.id);
        onSettledRef.current?.({
          outcome,
          seat,
          winnerId: json.match.winnerId,
          bankA: json.match.bankA,
          bankB: json.match.bankB,
          winsA: json.match.winsA,
          winsB: json.match.winsB,
          efficiency: json.efficiency ?? payout.efficiency,
          multiplier: json.multiplier ?? payout.multiplier,
          lifeWon,
          baseVictory,
          bankBonus,
          bankKept,
          insuranceRefundT:
            insuranceRefundT > 0 ? insuranceRefundT : undefined,
          remainingTimeT: json.remainingTimeT,
          rounds,
          endReason: json.endReason,
          lifeDeathUserId: json.lifeDeathUserId,
        });
      }
    },
    [seat, stakeT, shake, insuranceArmed]
  );
  emitSettledFromJsonRef.current = emitSettledFromJson;

  const retireByLifeDeath = useCallback(
    async (deadUserId: string) => {
      if (
        settledRef.current ||
        lifeRetireRef.current ||
        match.status !== "active"
      ) {
        return;
      }
      lifeRetireRef.current = true;
      cinemaLock.current = true;
      setBusy(true);
      setPhase("matchEnd");
      setError(null);
      const outcome: MatchOutcome =
        deadUserId === match.playerA
          ? "b"
          : deadUserId === match.playerB
            ? "a"
            : seat === "a"
              ? "b"
              : "a";
      try {
        const res = await fetch("/api/snatch/settle", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(mockLifeHeaders(Math.floor(life.remainingTimeT)) as Record<
              string,
              string
            >),
          },
          body: JSON.stringify({
            matchId: match.id,
          }),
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
          endReason?: "life_death";
          lifeDeathUserId?: string;
          error?: string;
        } | null;
        if (res.ok && json?.match) {
          await emitSettledFromJson(
            {
              ...json,
              match: json.match,
              endReason: "life_death",
              lifeDeathUserId: json.lifeDeathUserId,
            },
            outcome
          );
          return;
        }
        if (res.status === 409 || res.status === 403) {
          lifeRetireRef.current = false;
          cinemaLock.current = false;
          setBusy(false);
          setPhase("idle");
          return;
        }
      } catch {
        // fall through only for your own death so the arena never sticks
      }
      if (!life.isDead) {
        lifeRetireRef.current = false;
        cinemaLock.current = false;
        setBusy(false);
        setPhase("idle");
        return;
      }
      // Local fallback — house-paid: stake already locked; survivor wins.
      const payout = lifePayoutT(
        outcome,
        stakeT,
        match.bankA,
        match.bankB,
        match.winsA,
        match.winsB
      );
      const lost =
        (seat === "a" && outcome === "b") ||
        (seat === "b" && outcome === "a");
      const insuranceRefundT =
        insuranceArmed && lost ? lossInsuranceRefundT(stakeT) : 0;
      const lifeWon =
        (seat === "a" ? payout.toA : seat === "b" ? payout.toB : 0) +
        insuranceRefundT;
      if (!settledRef.current) {
        settledRef.current = true;
        playSnatchSfx(lost ? "defeat" : "victory");
        clearMatchRoundTape(match.id);
        onSettledRef.current?.({
          outcome,
          seat,
          winnerId:
            outcome === "a"
              ? match.playerA
              : outcome === "b"
                ? match.playerB
                : null,
          bankA: match.bankA,
          bankB: match.bankB,
          winsA: match.winsA,
          winsB: match.winsB,
          efficiency: payout.efficiency,
          multiplier: payout.multiplier,
          lifeWon,
          baseVictory: payout.baseVictory,
          bankBonus: payout.bankBonus,
          bankKept: payout.bankKept,
          insuranceRefundT:
            insuranceRefundT > 0 ? insuranceRefundT : undefined,
          remainingTimeT: Math.floor(life.remainingTimeT),
          rounds: [...roundLogRef.current],
          endReason: "life_death",
          lifeDeathUserId: deadUserId,
        });
      }
    },
    [
      match,
      seat,
      stakeT,
      insuranceArmed,
      life.isDead,
      life.remainingTimeT,
      emitSettledFromJson,
    ]
  );

  // Mid-match real-life death (you or opp clock) → forfeit / retire.
  useEffect(() => {
    if (match.status !== "active" || settledRef.current || lifeRetireRef.current) {
      return;
    }
    const youDead = life.ready && life.isDead;
    const startedMs = match.startedAt ? Date.parse(match.startedAt) : NaN;
    let oppDead = false;
    let oppId: string | null = null;
    if (Number.isFinite(startedMs)) {
      const elapsed = Math.max(0, (Date.now() - startedMs) / 1000);
      const oppClock =
        seat === "a" ? match.lifeClockBT : match.lifeClockAT;
      oppId = seat === "a" ? match.playerB : match.playerA;
      if (
        typeof oppClock === "number" &&
        Number.isFinite(oppClock) &&
        oppId &&
        oppClock - elapsed <= 0
      ) {
        oppDead = true;
      }
    }
    if (youDead) {
      void retireByLifeDeath(userId);
      return;
    }
    if (oppDead && oppId) {
      void retireByLifeDeath(oppId);
    }
    const id = window.setInterval(() => {
      if (settledRef.current || lifeRetireRef.current) return;
      if (life.ready && life.isDead) {
        void retireByLifeDeath(userId);
        return;
      }
      if (!Number.isFinite(startedMs)) return;
      const elapsed = Math.max(0, (Date.now() - startedMs) / 1000);
      const oppClock =
        seat === "a" ? match.lifeClockBT : match.lifeClockAT;
      const oid = seat === "a" ? match.playerB : match.playerA;
      if (
        typeof oppClock === "number" &&
        Number.isFinite(oppClock) &&
        oid &&
        oppClock - elapsed <= 0
      ) {
        void retireByLifeDeath(oid);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [
    match.status,
    match.startedAt,
    match.lifeClockAT,
    match.lifeClockBT,
    match.playerA,
    match.playerB,
    life.ready,
    life.isDead,
    seat,
    userId,
    retireByLifeDeath,
  ]);

  const onCommit = useCallback(
    async (opts?: { timeout?: boolean }) => {
      if (busy || myPending || phase !== "idle" || cinemaLock.current) return;

      let sendCommit: number;
      if (myBank < 1) {
        sendCommit = 0;
      } else if (opts?.timeout) {
        const lastOpp =
          seat === "a" ? match.lastCommitB : match.lastCommitA;
        sendCommit = safestTimeoutCommit(
          myBank,
          myWins,
          oppWins,
          oppBank,
          lastOpp
        );
        setCommitStr(String(Math.max(1, sendCommit)));
        setTimeoutNote(
          t("snatchTurnExpired", { n: String(sendCommit) })
        );
      } else {
        sendCommit = commitVal;
      }
      if (myBank >= 1 && sendCommit < 1) return;

      unlockSnatchSfx();
      bgm?.unlock();
      setBusy(true);
      setError(null);
      playSnatchSfx("lock");
      try {
        const res = await fetch("/api/snatch/command", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ matchId: match.id, commit: sendCommit }),
          cache: "no-store",
        });
        const json = (await res.json().catch(() => null)) as
          | (SnatchCommandResponse & { error?: string })
          | null;
        if (!res.ok || !json?.match) {
          const raw = json?.error ?? "commit failed";
          // Never surface raw EN validation like "commit must be ≥ 1".
          if (/commit must|invalid commit/i.test(raw)) {
            setError(null);
          } else {
            setError(raw);
          }
          return;
        }
        if (json.revealed) {
          handledRevealRef.current = `${json.match.roundNumber}:${json.revealed.commitA}:${json.revealed.commitB}:${json.revealed.result}`;
          await runRevealCinema({
            ...json.revealed,
            after: json.match,
          });
        } else {
          setMatch(json.match);
          setPhase("suspense");
          playSnatchSfx("heartbeat");
        }
      } catch {
        onConnectionLost?.();
      } finally {
        setBusy(false);
      }
    },
    [
      busy,
      myPending,
      myBank,
      phase,
      match.id,
      match.lastCommitA,
      match.lastCommitB,
      commitVal,
      myWins,
      oppWins,
      oppBank,
      seat,
      runRevealCinema,
      bgm,
      t,
      onConnectionLost,
    ]
  );
  onCommitRef.current = (opts) => {
    void onCommit(opts);
  };

  useEffect(() => {
    if (!active || match.status !== "active") return;
    if (phase !== "idle" && phase !== "suspense") return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/snatch/command?matchId=${encodeURIComponent(match.id)}`,
          { cache: "no-store" }
        );
        const json = (await res.json().catch(() => null)) as {
          match?: SnatchMatchRow;
        } | null;
        if (cancelled || !json?.match) return;
        const next = json.match;
        if (
          next.lastResult &&
          next.lastCommitA != null &&
          next.lastCommitB != null
        ) {
          const key = `${next.roundNumber}:${next.lastCommitA}:${next.lastCommitB}:${next.lastResult}`;
          if (handledRevealRef.current !== key && !cinemaLock.current) {
            handledRevealRef.current = key;
            await runRevealCinema({
              commitA: next.lastCommitA,
              commitB: next.lastCommitB,
              result: next.lastResult,
              matchOver:
                Boolean(next.winnerId) || next.winsA >= 3 || next.winsB >= 3,
              outcome:
                next.winnerId === next.playerA
                  ? "a"
                  : next.winnerId === next.playerB
                    ? "b"
                    : null,
              after: next,
            });
            return;
          }
        }
        setMatch((prev) => {
          if (
            prev.roundNumber === next.roundNumber &&
            prev.pendingCommitA === next.pendingCommitA &&
            prev.pendingCommitB === next.pendingCommitB &&
            prev.bankA === next.bankA &&
            prev.status === next.status
          ) {
            return prev;
          }
          return next;
        });
        const minePending =
          seat === "a" ? next.pendingCommitA : next.pendingCommitB;
        if (minePending && phase === "idle") setPhase("suspense");
      } catch {
        /* keep local match */
      }
    };
    const id = window.setInterval(() => {
      void poll();
    }, 800);
    void poll();
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [active, match.id, match.status, phase, seat, runRevealCinema]);

  const turnSec = (turnLeftMs / 1000).toFixed(1);
  const turnUrgent = turnLeftMs <= 5_000;

  return (
    <motion.div
      data-scene="snatch"
      animate={stageShake}
      className={`relative mx-auto flex h-full min-h-0 w-full flex-col overflow-hidden border border-[color:var(--line)] bg-[color:var(--steel)] text-[color:var(--ink)] ${className}`}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_18%,rgba(62,224,138,0.42),transparent_55%),linear-gradient(180deg,#141018_0%,#2a323c_50%,#0e1014_100%)]"
      />
      {phase === "idle" && match.status === "active" ? (
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[1]"
          animate={{
            background: [
              "radial-gradient(ellipse at 50% 80%, rgba(62,224,138,0.12), transparent 55%)",
              "radial-gradient(ellipse at 50% 80%, rgba(62,224,138,0.28), transparent 55%)",
              "radial-gradient(ellipse at 50% 80%, rgba(62,224,138,0.12), transparent 55%)",
            ],
          }}
          transition={{ repeat: Infinity, duration: 1.4 }}
        />
      ) : null}

      <AnimatePresence>
        {lifeHitSide ? (
          <motion.div
            key={`life-hit-${lifeHitSide}`}
            aria-hidden
            initial={{ opacity: 0.85 }}
            animate={{ opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, ease: "easeOut" }}
            className="pointer-events-none absolute inset-0 z-[28]"
            style={{
              background:
                lifeHitSide === "you"
                  ? "radial-gradient(ellipse at 18% 22%, rgba(248,113,113,0.55), transparent 55%), linear-gradient(180deg, rgba(127,29,29,0.35), transparent 60%)"
                  : "radial-gradient(ellipse at 82% 22%, rgba(248,113,113,0.45), transparent 55%), linear-gradient(180deg, rgba(127,29,29,0.28), transparent 60%)",
            }}
          />
        ) : null}
      </AnimatePresence>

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
        <LifeReadout
          life={myLife}
          label={youLabel}
          you
          hit={lifeHitSide === "you"}
        />
        <motion.div
          key={match.roundNumber}
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="flex h-8 w-8 items-center justify-center border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/20 font-display text-sm tracking-widest text-[color:var(--accent)]"
        >
          VS
        </motion.div>
        <LifeReadout
          life={oppLife}
          label={seat === "a" ? t("snatchOppB") : t("snatchOppA")}
          hit={lifeHitSide === "opp"}
        />
      </section>

      <section className="relative z-[2] grid shrink-0 grid-cols-2 gap-2 px-2.5 pb-0.5">
        <BankMeter
          bank={myBank}
          label={t("snatchHandBank")}
          tense={phase === "idle"}
        />
        <BankMeter bank={oppBank} label={t("snatchHandBank")} />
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

            {/* Thumb-first hand select: big −/+ steppers, huge value, few presets. */}
            <div className="mt-1 grid grid-cols-[4.25rem_minmax(0,1fr)_4.25rem] items-center gap-2">
              <button
                type="button"
                disabled={busy || myPending || commitVal <= 1}
                onClick={() => nudgeCommit(-1)}
                aria-label="−1"
                className="flex min-h-16 items-center justify-center border border-[color:var(--line)] bg-black/40 font-display text-3xl text-[color:var(--fog)] disabled:opacity-35 active:bg-[color:var(--accent)]/20"
              >
                −
              </button>
              <div className="flex min-h-16 flex-col items-center justify-center border border-[color:var(--line)] bg-black/45 px-2">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={commitMax}
                  value={commitStr}
                  disabled={busy || myPending || commitMax < 1}
                  onChange={(e) => setCommitStr(e.target.value)}
                  aria-label={t("snatchCommitAmount")}
                  className="w-full bg-transparent text-center font-display text-4xl tabular-nums leading-none text-[color:var(--ink)] outline-none"
                />
                <p className="mt-1 text-[9px] uppercase tracking-[0.16em] text-[color:var(--haze)]">
                  / {commitMax}
                </p>
              </div>
              <button
                type="button"
                disabled={busy || myPending || commitVal >= commitMax}
                onClick={() => nudgeCommit(1)}
                aria-label="+1"
                className="flex min-h-16 items-center justify-center border border-[color:var(--line)] bg-black/40 font-display text-3xl text-[color:var(--fog)] disabled:opacity-35 active:bg-[color:var(--accent)]/20"
              >
                +
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy || myPending || commitVal <= 1}
                onClick={() => nudgeCommit(-5)}
                className="min-h-12 border border-[color:var(--line)] bg-black/30 font-mono text-base font-semibold text-[color:var(--fog)] disabled:opacity-35"
              >
                −5
              </button>
              <button
                type="button"
                disabled={busy || myPending || commitVal >= commitMax}
                onClick={() => nudgeCommit(5)}
                className="min-h-12 border border-[color:var(--line)] bg-black/30 font-mono text-base font-semibold text-[color:var(--fog)] disabled:opacity-35"
              >
                +5
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[1, 10, 25]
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
                    className={`min-h-11 font-mono text-sm disabled:opacity-40 ${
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
                className={`min-h-11 font-mono text-sm font-bold tracking-wide disabled:opacity-40 ${
                  commitVal === commitMax
                    ? "border border-[color:var(--accent)] bg-[color:var(--accent)]/30 text-[color:var(--accent)]"
                    : "border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/15 text-[color:var(--accent)]"
                }`}
              >
                MAX
              </button>
            </div>

            <motion.button
              type="button"
              disabled={busy || myPending || commitMax < 1}
              whileTap={{ scale: 0.97 }}
              onClick={() => void onCommit()}
              className="btn-primary relative mt-auto min-h-14 w-full overflow-hidden text-base tracking-wide"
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

        {timeoutNote ? (
          <p
            className="text-center text-[11px] font-semibold tracking-wide text-[color:var(--fog)]"
            role="status"
            aria-live="polite"
          >
            {timeoutNote}
          </p>
        ) : null}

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
                  initial={{ opacity: 0, scale: 0.86, y: 8 }}
                  animate={{ opacity: 1, scale: [1, 1.06, 1], y: 0 }}
                  transition={{ duration: 0.28 }}
                  className="font-display text-3xl tracking-[0.28em] text-[color:var(--ink)]"
                >
                  {phase === "locking"
                    ? t("snatchCinemaLock")
                    : suspenseTick >= 5
                      ? t("snatchCinemaAnticipate")
                      : t("snatchCinemaSuspense")}
                </motion.p>
                <motion.div
                  aria-hidden
                  className="mx-auto mt-4 h-1 w-40 origin-center bg-[color:var(--accent)]"
                  animate={{ scaleX: [0.35, 1, 0.55], opacity: [0.4, 1, 0.55] }}
                  transition={{ repeat: Infinity, duration: 0.7 }}
                />
                <div className="mt-6 flex justify-center gap-2">
                  {Array.from({ length: 7 }).map((_, i) => (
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
                  animate={
                    handWinSide === "you" && phase === "verdict"
                      ? {
                          scale: [1, 1.12, 1.04, 1.1, 1],
                          y: 0,
                          opacity: 1,
                          rotate: 0,
                          boxShadow: [
                            "0 0 40px rgba(62,224,138,0.35)",
                            "0 0 56px rgba(251,191,36,0.75)",
                            "0 0 36px rgba(62,224,138,0.45)",
                            "0 0 52px rgba(251,191,36,0.65)",
                            "0 0 40px rgba(62,224,138,0.35)",
                          ],
                        }
                      : { scale: 1, y: 0, opacity: 1, rotate: 0 }
                  }
                  transition={
                    handWinSide === "you" && phase === "verdict"
                      ? { duration: 0.85, ease: "easeInOut" }
                      : { type: "spring", stiffness: 420, damping: 14 }
                  }
                  className={`border py-6 text-center ${
                    handWinSide === "you" && phase === "verdict"
                      ? "border-[#fbbf24] bg-[color:var(--accent)]/45 shadow-[0_0_48px_rgba(251,191,36,0.55)]"
                      : "border-[color:var(--line)] bg-[color:var(--accent)]/30 shadow-[0_0_40px_rgba(62,224,138,0.35)]"
                  }`}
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
                      ? { scale: [1, 1.35, 1], color: ["#fff", "#3ee08a", "#fff"] }
                      : {}
                  }
                  transition={{ duration: 0.55 }}
                  className="text-center font-display text-3xl text-[color:var(--fog)]"
                >
                  VS
                </motion.p>
                <motion.div
                  key={`opp-${oppOnes ?? "q"}-${oppTens ?? "h"}`}
                  initial={{ scale: 2.2, y: -56, opacity: 0, rotate: 6 }}
                  animate={
                    handWinSide === "opp" && phase === "verdict"
                      ? {
                          scale: [1, 1.12, 1.04, 1.1, 1],
                          y: 0,
                          opacity: 1,
                          rotate: 0,
                          boxShadow: [
                            "0 0 24px rgba(243,240,234,0.15)",
                            "0 0 56px rgba(251,191,36,0.75)",
                            "0 0 28px rgba(243,240,234,0.25)",
                            "0 0 52px rgba(251,191,36,0.65)",
                            "0 0 24px rgba(243,240,234,0.15)",
                          ],
                        }
                      : { scale: 1, y: 0, opacity: 1, rotate: 0 }
                  }
                  transition={
                    handWinSide === "opp" && phase === "verdict"
                      ? { duration: 0.85, ease: "easeInOut" }
                      : {
                          type: "spring",
                          stiffness: 420,
                          damping: 14,
                          delay: 0.05,
                        }
                  }
                  className={`border py-6 text-center ${
                    handWinSide === "opp" && phase === "verdict"
                      ? "border-[#fbbf24] bg-[color:var(--surface-strong)] shadow-[0_0_48px_rgba(251,191,36,0.55)]"
                      : "border-[color:var(--line)] bg-[color:var(--surface)]"
                  }`}
                >
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--muted)]">
                    {t("snatchOppB")}
                  </p>
                  <p className="mt-1 flex items-baseline justify-center font-display text-6xl tabular-nums text-[color:var(--ink)]">
                    {oppOnes == null ? (
                      <span className="tracking-tight text-[color:var(--fog)]">
                        ??
                      </span>
                    ) : (
                      <>
                        <motion.span
                          key={`tens-${oppTens ?? "?"}`}
                          initial={
                            oppTens != null
                              ? { opacity: 0, y: 22, scale: 0.55 }
                              : false
                          }
                          animate={
                            oppTens == null
                              ? { opacity: [0.4, 1, 0.4], scale: [1, 1.08, 1] }
                              : { opacity: 1, y: 0, scale: 1 }
                          }
                          transition={
                            oppTens == null
                              ? { repeat: Infinity, duration: 0.9, ease: "easeInOut" }
                              : {
                                  type: "spring",
                                  stiffness: 260,
                                  damping: 18,
                                }
                          }
                          className={
                            oppTens == null
                              ? "text-[color:var(--fog)]"
                              : undefined
                          }
                        >
                          {oppTens == null ? "?" : oppTens}
                        </motion.span>
                        <motion.span
                          key={`ones-${oppOnes}`}
                          initial={{ opacity: 0, y: 22, scale: 0.65 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{
                            type: "spring",
                            stiffness: 400,
                            damping: 15,
                          }}
                        >
                          {oppOnes}
                        </motion.span>
                      </>
                    )}
                  </p>
                </motion.div>
              </div>
            ) : null}

            {phase === "verdict" && reveal ? (
              <div className="relative mt-8 flex flex-col items-center">
                {reveal.result !== "tie" ? (
                  <motion.div
                    aria-hidden
                    initial={{ opacity: 0, scale: 0.4 }}
                    animate={{ opacity: [0, 1, 0], scale: [0.4, 1.8, 2.4] }}
                    transition={{ duration: 0.55 }}
                    className="pointer-events-none absolute inset-0 -m-10 rounded-full bg-[radial-gradient(circle,rgba(248,113,113,0.55),transparent_65%)]"
                  />
                ) : null}
                <motion.p
                  initial={{ opacity: 0, scale: 0.6, y: 20 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={springSoft}
                  className={`relative border px-5 py-3 font-display text-3xl tracking-[0.12em] ${
                    reveal.result === "tie"
                      ? "border-[color:var(--line)] text-[color:var(--ink)]"
                      : (seat === "a" && reveal.result === "a_wins") ||
                          (seat === "b" && reveal.result === "b_wins")
                        ? "border-[color:var(--gain)] bg-[color:var(--gain)]/25 text-[color:var(--gain)] shadow-[0_0_28px_rgba(93,204,160,0.45)]"
                        : "border-[color:var(--accent)] bg-[color:var(--accent)]/30 text-[color:var(--accent)] shadow-[0_0_28px_rgba(248,113,113,0.4)]"
                  }`}
                >
                  {reveal.result === "tie"
                    ? t("snatchRoundTie")
                    : (seat === "a" && reveal.result === "a_wins") ||
                        (seat === "b" && reveal.result === "b_wins")
                      ? t("snatchHitDamage")
                      : t("snatchRoundLose")}
                </motion.p>
              </div>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}

export default TimeSnatchArena;
