"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import {
  formatDeltaSeconds,
  formatDurationSeconds,
} from "@/lib/formatDuration";
import {
  BANK_START,
  ROUNDS_TO_WIN,
} from "@/lib/timeSnatchRules";
import type { BestSnatchEntry } from "@/lib/bestSnatch";
import { springSoft, stampIn } from "@/lib/motion";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";

export type BestSnatchReplayProps = {
  entry: BestSnatchEntry;
  onClose: () => void;
};

type Phase = "intro" | "round" | "result";

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

/**
 * Read-only cinematic Best Snatch replay — arena look, auto-plays rounds,
 * lands on a ghost result. Never mutates life / economy.
 */
export function BestSnatchReplay({ entry, onClose }: BestSnatchReplayProps) {
  const { t, locale } = useI18n();
  const rounds = entry.rounds ?? [];
  const hasTimeline = rounds.length > 0;

  const [phase, setPhase] = useState<Phase>("intro");
  const [roundIdx, setRoundIdx] = useState(0);
  const [showCommits, setShowCommits] = useState(false);
  const [showVerdict, setShowVerdict] = useState(false);
  const [winsYou, setWinsYou] = useState(0);
  const [winsOpp, setWinsOpp] = useState(0);
  const [bankYou, setBankYou] = useState<number>(BANK_START);
  const [bankOpp, setBankOpp] = useState<number>(BANK_START);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  const current = rounds[roundIdx] ?? null;

  const outcomeLabel =
    entry.outcome === "win"
      ? t("snatchOutcomeWinTitle")
      : entry.outcome === "lose"
        ? t("snatchOutcomeLoseTitle")
        : t("snatchOutcomeDrawTitle");

  const progressLabel = useMemo(() => {
    if (phase === "intro") return t("bestReplayIntro");
    if (phase === "result") return t("bestReplayResult");
    return t("bestReplayRound", {
      n: roundIdx + 1,
      max: Math.max(1, rounds.length),
    });
  }, [phase, roundIdx, rounds.length, t]);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      unlockGameAudio();
      playGameSfx("uiSoft");
      setPhase("intro");
      await sleep(900);
      if (cancelled) return;

      if (!hasTimeline) {
        setWinsYou(entry.winsYou);
        setWinsOpp(entry.winsOpp);
        setBankYou(entry.bankYou);
        setBankOpp(entry.bankOpp);
        setPhase("result");
        return;
      }

      let wy = 0;
      let wo = 0;
      let by: number = BANK_START;
      let bo: number = BANK_START;

      for (let i = 0; i < rounds.length; i++) {
        if (cancelled) return;
        while (pausedRef.current && !cancelled) await sleep(120);
        if (cancelled) return;

        const r = rounds[i]!;
        setRoundIdx(i);
        setPhase("round");
        setShowCommits(false);
        setShowVerdict(false);
        playGameSfx("tabSwitch");
        await sleep(480);
        if (cancelled) return;

        setShowCommits(true);
        playGameSfx("uiSoft");
        await sleep(700);
        if (cancelled) return;

        setShowVerdict(true);
        if (r.result === "win") {
          wy += 1;
          playGameSfx("bestSave");
        } else if (r.result === "lose") {
          wo += 1;
          playGameSfx("tabSwitch");
        } else {
          playGameSfx("uiSoft");
        }
        wy = r.winsYouAfter ?? wy;
        wo = r.winsOppAfter ?? wo;
        by = r.bankYouAfter ?? Math.max(0, by - r.commitYou);
        bo = r.bankOppAfter ?? Math.max(0, bo - r.commitOpp);
        setWinsYou(wy);
        setWinsOpp(wo);
        setBankYou(by);
        setBankOpp(bo);
        await sleep(900);
        if (cancelled) return;
      }

      setPhase("result");
      playGameSfx("bestSave");
    };

    void run();
    return () => {
      cancelled = true;
    };
    // Intentionally replay once per entry open; pause is polled inside.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id]);

  function skipToResult() {
    setWinsYou(entry.winsYou);
    setWinsOpp(entry.winsOpp);
    setBankYou(entry.bankYou);
    setBankOpp(entry.bankOpp);
    setPhase("result");
    setPaused(false);
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={t("homeBestSnatchReplay")}
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/75"
        aria-label={t("homeInventoryClose")}
        onClick={onClose}
      />

      <motion.div
        {...stampIn}
        transition={springSoft}
        className="relative z-[1] flex h-full max-h-[min(100%,844px)] w-full max-w-[390px] flex-col overflow-hidden border border-[color:var(--accent)]/40 bg-[#121018] shadow-[0_0_0_1px_#1a1a1a]"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_18%,rgba(196,30,58,0.35),transparent_55%),linear-gradient(180deg,#141018_0%,#2a323c_50%,#0e1014_100%)]"
        />

        <header className="relative z-[2] flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--line)] px-3 py-2">
          <div className="min-w-0">
            <p className="font-display text-lg tracking-[0.08em] text-[color:var(--accent)]">
              {t("snatchTitle")}
            </p>
            <p className="truncate font-mono text-[10px] text-[color:var(--ink)]/80">
              {progressLabel}
            </p>
          </div>
          <span className="shrink-0 border border-[color:var(--accent)] bg-[color:var(--accent)]/20 px-2 py-1 text-[10px] font-bold tracking-wide text-[color:var(--accent)]">
            {t("bestReplayBadge")}
          </span>
        </header>

        <section className="relative z-[2] grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-2">
          <div>
            <p className="text-[10px] font-semibold text-[color:var(--accent)]">
              {t("snatchYou")}
            </p>
            <div className="mt-1 flex gap-1">
              {Array.from({ length: ROUNDS_TO_WIN }).map((_, i) => (
                <span
                  key={`y${i}`}
                  className={`h-2.5 w-2.5 border ${
                    i < winsYou
                      ? "border-[color:var(--accent)] bg-[color:var(--accent)]"
                      : "border-[color:var(--line)]"
                  }`}
                />
              ))}
            </div>
            <p className="mt-1 font-mono text-[11px] tabular-nums text-[color:var(--ink)]">
              {bankYou}/{BANK_START}
            </p>
          </div>
          <div className="flex h-8 w-8 items-center justify-center border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/20 font-display text-sm text-[color:var(--accent)]">
            VS
          </div>
          <div className="text-right">
            <p className="text-[10px] font-semibold text-[color:var(--ink)]/75">
              {t("snatchOppB")}
            </p>
            <div className="mt-1 flex justify-end gap-1">
              {Array.from({ length: ROUNDS_TO_WIN }).map((_, i) => (
                <span
                  key={`o${i}`}
                  className={`h-2.5 w-2.5 border ${
                    i < winsOpp
                      ? "border-[color:var(--accent)] bg-[color:var(--accent)]"
                      : "border-[color:var(--line)]"
                  }`}
                />
              ))}
            </div>
            <p className="mt-1 font-mono text-[11px] tabular-nums text-[color:var(--ink)]">
              {bankOpp}/{BANK_START}
            </p>
          </div>
        </section>

        <div className="relative z-[2] flex min-h-0 flex-1 flex-col items-center justify-center px-4">
          <AnimatePresence mode="wait">
            {phase === "intro" ? (
              <motion.div
                key="intro"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="text-center"
              >
                <p className="font-display text-4xl tracking-[0.08em] text-[color:var(--ink)]">
                  {t("homeBestSnatchReplay")}
                </p>
                <p className="mt-2 font-mono text-sm text-[color:var(--accent)]">
                  {formatDurationSeconds(entry.stakeT, locale)} · {entry.winsYou}
                  –{entry.winsOpp}
                </p>
                {!hasTimeline ? (
                  <p className="mt-3 text-[12px] text-[color:var(--ink)]/80">
                    {t("bestReplayNoTimeline")}
                  </p>
                ) : null}
              </motion.div>
            ) : null}

            {phase === "round" && current ? (
              <motion.div
                key={`r-${roundIdx}`}
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="w-full text-center"
              >
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[color:var(--muted)]">
                  {t("snatchRound")} {current.round}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="border border-[color:var(--line)] bg-black/35 px-2 py-4">
                    <p className="text-[10px] text-[color:var(--accent)]">
                      {t("snatchYou")}
                    </p>
                    <p className="mt-1 font-display text-4xl tabular-nums text-[color:var(--ink)]">
                      {showCommits ? current.commitYou : "?"}
                    </p>
                  </div>
                  <div className="border border-[color:var(--line)] bg-black/35 px-2 py-4">
                    <p className="text-[10px] text-[color:var(--ink)]/75">
                      {t("snatchOppB")}
                    </p>
                    <p className="mt-1 font-display text-4xl tabular-nums text-[color:var(--ink)]">
                      {showCommits ? current.commitOpp : "?"}
                    </p>
                  </div>
                </div>
                {showVerdict ? (
                  <motion.p
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`mt-5 border px-4 py-2 font-display text-2xl tracking-[0.1em] ${
                      current.result === "win"
                        ? "border-[color:var(--gain)] text-[color:var(--gain)]"
                        : current.result === "lose"
                          ? "border-[color:var(--accent)] text-[color:var(--accent)]"
                          : "border-[color:var(--line)] text-[color:var(--ink)]"
                    }`}
                  >
                    {current.result === "win"
                      ? t("snatchRoundWin")
                      : current.result === "lose"
                        ? t("snatchRoundLose")
                        : t("snatchRoundTie")}
                  </motion.p>
                ) : null}
              </motion.div>
            ) : null}

            {phase === "result" ? (
              <motion.div
                key="result"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full text-center"
              >
                <p
                  className={`font-display text-5xl tracking-[0.06em] ${
                    entry.outcome === "win"
                      ? "text-[color:var(--gain)]"
                      : entry.outcome === "lose"
                        ? "text-[color:var(--accent)]"
                        : "text-[color:var(--ink)]"
                  }`}
                >
                  {outcomeLabel}
                </p>
                <p
                  className={`mt-3 font-mono text-2xl tabular-nums ${
                    entry.deltaT > 0
                      ? "text-[color:var(--gain)]"
                      : entry.deltaT < 0
                        ? "text-[color:var(--danger)]"
                        : "text-[color:var(--ink)]"
                  }`}
                >
                  {formatDeltaSeconds(entry.deltaT, locale)}
                </p>
                {entry.outcome === "win" &&
                (entry.baseVictory != null || entry.bankBonus != null) ? (
                  <p className="mt-2 font-mono text-[12px] text-[color:var(--ink)]/85">
                    {t("snatchPayoutResult", {
                      base: formatDurationSeconds(
                        entry.baseVictory ?? 0,
                        locale
                      ),
                      bonus: formatDurationSeconds(entry.bankBonus ?? 0, locale),
                      life: formatDurationSeconds(
                        (entry.baseVictory ?? 0) + (entry.bankBonus ?? 0),
                        locale
                      ),
                    })}
                  </p>
                ) : null}
                <p className="mt-3 text-[12px] font-semibold text-[color:var(--accent)]">
                  {t("bestReplayGhostNote")}
                </p>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        <footer className="relative z-[2] flex shrink-0 gap-2 border-t border-[color:var(--line)] px-3 py-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))]">
          {phase !== "result" ? (
            <>
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="min-h-10 flex-1 border border-[color:var(--line)] text-[12px] font-semibold text-[color:var(--ink)]"
              >
                {paused ? t("bestReplayResume") : t("bestReplayPause")}
              </button>
              <button
                type="button"
                onClick={skipToResult}
                className="min-h-10 flex-1 border border-[color:var(--accent)] text-[12px] font-bold text-[color:var(--accent)]"
              >
                {t("bestReplaySkip")}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="btn-primary min-h-11 w-full text-[13px] font-bold"
            >
              {t("homeInventoryClose")}
            </button>
          )}
        </footer>
      </motion.div>
    </div>
  );
}

export default BestSnatchReplay;
