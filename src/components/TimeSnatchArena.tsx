"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useBgmOptional } from "@/components/BgmProvider";
import type { PlayerSeat } from "@/lib/timeSnatchChannel";
import type { SnatchCommandResponse, SnatchMatchRow } from "@/lib/snatchApi";
import {
  BANK_START,
  ROUNDS_TO_WIN,
  SNATCH_STAKE_T,
  bankPct,
  lifePayoutT,
  type MatchOutcome,
  type RoundResult,
} from "@/lib/timeSnatchRules";
import { formatDurationSeconds } from "@/lib/formatDuration";
import { springSoft, stampIn } from "@/lib/motion";

export type TimeSnatchArenaProps = {
  match: SnatchMatchRow;
  userId: string;
  seat: PlayerSeat;
  /** Life stake in seconds. */
  stakeT?: number;
  className?: string;
  onSettled?: (info: {
    outcome: MatchOutcome | null;
    seat: PlayerSeat;
    winnerId: string | null;
    bankA: number;
    bankB: number;
    efficiency: number;
    multiplier: number;
    lifeWon: number;
  }) => void;
  onReturnToLobby?: () => void;
};

type RevealPhase = "idle" | "locked" | "slam" | "compare" | "verdict";

type RevealPayload = {
  commitA: number;
  commitB: number;
  result: RoundResult;
  matchOver: boolean;
  outcome: MatchOutcome | null;
  after: SnatchMatchRow;
};

function WinPips({ wins, label, you }: { wins: number; label: string; you?: boolean }) {
  return (
    <div className={`flex flex-col gap-1.5 ${you ? "" : "items-end text-right"}`}>
      <span
        className={`font-prestige text-[11px] font-semibold tracking-wide ${
          you ? "text-[color:var(--accent)]" : "text-white/55"
        }`}
      >
        {label}
      </span>
      <div className={`flex gap-1.5 ${you ? "" : "flex-row-reverse"}`}>
        {Array.from({ length: ROUNDS_TO_WIN }).map((_, i) => (
          <span
            key={i}
            className={`h-3 w-3 border ${
              i < wins
                ? "border-[color:var(--accent)] bg-[color:var(--accent)]"
                : "border-white/25 bg-transparent"
            }`}
          />
        ))}
      </div>
      <span className="font-mono text-xs tabular-nums text-white/70">
        {wins}/{ROUNDS_TO_WIN}
      </span>
    </div>
  );
}

function BankMeter({ bank, label }: { bank: number; label: string }) {
  const pct = Math.max(0, Math.min(100, (bank / BANK_START) * 100));
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/45">
          {label}
        </span>
        <span className="font-mono text-lg font-semibold tabular-nums text-white">
          {bank}
          <span className="text-white/40">/{BANK_START}</span>
        </span>
      </div>
      <div className="h-2 overflow-hidden bg-black/40">
        <motion.div
          className="h-full bg-[color:var(--accent)]"
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ type: "spring", stiffness: 220, damping: 22 }}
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
  onSettled,
  onReturnToLobby,
}: TimeSnatchArenaProps) {
  const { t, locale } = useI18n();
  const bgm = useBgmOptional();
  const stakeLabel = formatDurationSeconds(stakeT, locale);
  const potLabel = formatDurationSeconds(stakeT * 2, locale);

  const [match, setMatch] = useState(initialMatch);
  const [commitStr, setCommitStr] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<RevealPhase>("idle");
  const [reveal, setReveal] = useState<RevealPayload | null>(null);
  const [displayYou, setDisplayYou] = useState<number | null>(null);
  const [displayOpp, setDisplayOpp] = useState<number | null>(null);
  const [settledOverlay, setSettledOverlay] = useState(false);
  const [payoutPreview, setPayoutPreview] = useState<{
    efficiency: number;
    multiplier: number;
    lifeWon: number;
  } | null>(null);

  const settledRef = useRef(false);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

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

  useEffect(() => {
    if (!bgm) return;
    if (phase === "slam" || phase === "compare" || phase === "verdict") {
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

  const runRevealCinema = useCallback(async (payload: RevealPayload) => {
    setReveal(payload);
    setDisplayYou(null);
    setDisplayOpp(null);
    setPhase("locked");
    await new Promise((r) => setTimeout(r, 480));
    setPhase("slam");
    // Stagger number slam
    await new Promise((r) => setTimeout(r, 220));
    setDisplayYou(seat === "a" ? payload.commitA : payload.commitB);
    await new Promise((r) => setTimeout(r, 280));
    setDisplayOpp(seat === "a" ? payload.commitB : payload.commitA);
    await new Promise((r) => setTimeout(r, 520));
    setPhase("compare");
    await new Promise((r) => setTimeout(r, 700));
    setPhase("verdict");
    setMatch(payload.after);
    await new Promise((r) => setTimeout(r, 900));
    setPhase("idle");
    setReveal(null);
    setDisplayYou(null);
    setDisplayOpp(null);

    if (payload.matchOver) {
      // Settle life pot after spectacle.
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
          deltaT?: number;
          error?: string;
        } | null;
        if (res.ok && json?.match) {
          setMatch(json.match);
          const outcome = json.outcome ?? payload.outcome ?? "draw";
          const payout = lifePayoutT(
            outcome,
            stakeT,
            json.match.bankA,
            json.match.bankB
          );
          const lifeWon =
            seat === "a" ? payout.toA : seat === "b" ? payout.toB : 0;
          setPayoutPreview({
            efficiency: json.efficiency ?? payout.efficiency,
            multiplier: json.multiplier ?? payout.multiplier,
            lifeWon,
          });
          setSettledOverlay(true);
          if (!settledRef.current) {
            settledRef.current = true;
            window.setTimeout(() => {
              onSettledRef.current?.({
                outcome,
                seat,
                winnerId: json.match!.winnerId,
                bankA: json.match!.bankA,
                bankB: json.match!.bankB,
                efficiency: json.efficiency ?? payout.efficiency,
                multiplier: json.multiplier ?? payout.multiplier,
                lifeWon,
              });
            }, 1400);
          }
        }
      } catch {
        setError("settle failed");
      }
    }
  }, [seat, stakeT]);

  const onCommit = useCallback(async () => {
    if (busy || myPending || myBank < 1 || phase !== "idle") return;
    setBusy(true);
    setError(null);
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
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "commit failed");
    } finally {
      setBusy(false);
    }
  }, [busy, myPending, myBank, phase, match.id, commitVal, runRevealCinema]);

  const won =
    match.status === "settled" &&
    ((seat === "a" && match.winnerId === match.playerA) ||
      (seat === "b" && match.winnerId === match.playerB));
  const drew = match.status === "settled" && match.winnerId == null;
  const lost = match.status === "settled" && !won && !drew;

  const previewPayout = lifePayoutT(
    "a",
    stakeT,
    seat === "a" ? myBank : oppBank,
    seat === "a" ? oppBank : myBank
  );

  void userId;

  return (
    <div
      className={`relative mx-auto flex w-full flex-col overflow-hidden border border-[color:var(--ink)]/20 bg-[color:var(--steel)] text-[color:var(--death-ink)] ${className}`}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_18%,rgba(196,30,58,0.42),transparent_55%),linear-gradient(180deg,#141018_0%,#2a323c_50%,#0e1014_100%)]"
      />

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
            {t("snatchRound")}
          </p>
          <p className="font-mono text-3xl tabular-nums text-white">
            {Math.max(1, match.roundNumber)}
          </p>
        </div>
      </header>

      <section className="relative z-[1] grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-3">
        <WinPips wins={myWins} label={t("snatchYou")} you />
        <motion.div
          key={match.roundNumber}
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="flex h-12 w-12 items-center justify-center border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/20 font-display text-xl tracking-widest text-[color:var(--accent)]"
        >
          VS
        </motion.div>
        <WinPips
          wins={oppWins}
          label={seat === "a" ? t("snatchOppB") : t("snatchOppA")}
        />
      </section>

      <section className="relative z-[1] space-y-3 px-3 pb-2">
        <BankMeter bank={myBank} label={t("snatchBankYou")} />
        <BankMeter bank={oppBank} label={t("snatchBankOpp")} />
      </section>

      <p className="relative z-[1] px-3 pb-2 text-[10px] leading-relaxed text-white/45">
        {t("snatchPayoutFormula", {
          example: formatDurationSeconds(
            Math.floor(stakeT * previewPayout.multiplier),
            locale
          ),
        })}
      </p>

      <div className="relative z-[1] flex flex-1 flex-col gap-3 px-3 pb-4">
        {match.status === "active" && phase === "idle" ? (
          <>
            <p className="text-center text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45">
              {myPending ? t("snatchCommitLocked") : t("snatchChooseCommit")}
            </p>
            <label className="block">
              <span className="text-[10px] uppercase tracking-[0.14em] text-white/50">
                {t("snatchCommitAmount")} (1–{commitMax})
              </span>
              <div className="mt-1.5 flex gap-2">
                <input
                  type="range"
                  min={1}
                  max={Math.max(1, commitMax)}
                  step={1}
                  value={commitVal}
                  disabled={busy || myPending || commitMax < 1}
                  onChange={(e) => setCommitStr(e.target.value)}
                  className="min-w-0 flex-1 accent-[color:var(--accent)]"
                />
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={commitMax}
                  value={commitStr}
                  disabled={busy || myPending || commitMax < 1}
                  onChange={(e) => setCommitStr(e.target.value)}
                  className="w-16 border border-white/20 bg-black/40 px-2 py-2 font-mono text-sm text-white outline-none focus:border-[color:var(--accent)]"
                />
              </div>
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {[1, 5, 10, 25]
                .filter((n) => n <= commitMax)
                .map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={busy || myPending}
                    onClick={() => setCommitStr(String(n))}
                    className="min-h-9 border border-white/15 bg-black/30 font-mono text-xs text-white/80 disabled:opacity-40"
                  >
                    {n}
                  </button>
                ))}
              <button
                type="button"
                disabled={busy || myPending || commitMax < 1}
                onClick={() => setCommitStr(String(commitMax))}
                className="col-span-4 min-h-10 border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/20 font-mono text-xs font-bold tracking-[0.14em] text-[color:var(--accent)] disabled:opacity-40"
              >
                MAX {commitMax}
              </button>
            </div>
            <motion.button
              type="button"
              disabled={busy || myPending || commitMax < 1}
              whileTap={{ scale: 0.97 }}
              onClick={() => void onCommit()}
              className="btn-primary min-h-14 w-full text-base tracking-wide"
            >
              {busy
                ? "…"
                : myPending
                  ? t("snatchCommitLocked")
                  : t("snatchLockCommit", { n: commitVal })}
            </motion.button>
          </>
        ) : null}

        {error ? (
          <p className="text-center text-sm text-[color:var(--accent)]" role="alert">
            {error}
          </p>
        ) : null}

        <p className="text-center text-[10px] leading-relaxed text-white/40">
          {t("snatchLegend")}
        </p>
      </div>

      {/* —— Cinematic reveal —— */}
      <AnimatePresence>
        {phase !== "idle" && reveal ? (
          <motion.div
            key="reveal-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/80 px-4"
          >
            {phase === "locked" ? (
              <motion.p
                {...stampIn}
                transition={springSoft}
                className="font-display text-4xl tracking-[0.2em] text-white"
              >
                {t("snatchReveal")}
              </motion.p>
            ) : null}

            {(phase === "slam" || phase === "compare" || phase === "verdict") && (
              <div className="grid w-full grid-cols-3 items-center gap-2">
                <motion.div
                  key={`you-${displayYou ?? "q"}`}
                  initial={{ scale: 1.8, y: -40, opacity: 0 }}
                  animate={{ scale: 1, y: 0, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 380, damping: 16 }}
                  className="border border-white/20 bg-[color:var(--accent)]/25 py-6 text-center"
                >
                  <p className="text-[10px] uppercase tracking-[0.18em] text-white/50">
                    {t("snatchYou")}
                  </p>
                  <p className="mt-1 font-display text-6xl tabular-nums text-white">
                    {displayYou ?? "?"}
                  </p>
                </motion.div>
                <motion.p
                  animate={
                    phase === "compare" || phase === "verdict"
                      ? { scale: [1, 1.25, 1], color: "#c41e3a" }
                      : {}
                  }
                  className="text-center font-display text-3xl text-white/70"
                >
                  VS
                </motion.p>
                <motion.div
                  key={`opp-${displayOpp ?? "q"}`}
                  initial={{ scale: 1.8, y: -40, opacity: 0 }}
                  animate={{ scale: 1, y: 0, opacity: 1 }}
                  transition={{
                    type: "spring",
                    stiffness: 380,
                    damping: 16,
                    delay: 0.08,
                  }}
                  className="border border-white/20 bg-white/10 py-6 text-center"
                >
                  <p className="text-[10px] uppercase tracking-[0.18em] text-white/50">
                    {t("snatchOppB")}
                  </p>
                  <p className="mt-1 font-display text-6xl tabular-nums text-white">
                    {displayOpp ?? "?"}
                  </p>
                </motion.div>
              </div>
            )}

            {phase === "verdict" ? (
              <motion.p
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={springSoft}
                className={`mt-8 border px-5 py-3 font-display text-3xl tracking-[0.12em] ${
                  reveal.result === "tie"
                    ? "border-white/30 text-white"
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
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/75 px-4"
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
              {payoutPreview ? (
                <p className="mt-3 font-mono text-sm text-white/85">
                  {t("snatchPayoutResult", {
                    mult: payoutPreview.multiplier.toFixed(2),
                    pct: bankPct(
                      seat === "a" ? match.bankA : match.bankB
                    ),
                    life: formatDurationSeconds(payoutPreview.lifeWon, locale),
                  })}
                </p>
              ) : (
                <p className="mt-3 font-prestige text-base text-white/90">
                  {won
                    ? t("snatchWinPot", { pot: potLabel })
                    : drew
                      ? t("snatchDrawRefund")
                      : t("snatchLoseStake")}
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
    </div>
  );
}

export default TimeSnatchArena;
