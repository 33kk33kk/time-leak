"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import {
  formatDeltaSeconds,
  formatDurationSeconds,
} from "@/lib/formatDuration";
import { BANK_START } from "@/lib/timeSnatchRules";
import {
  pickHighlightRound,
  shareBestCard,
  sharePlainText,
  type BestSnatchEntry,
  type BestSnatchRound,
} from "@/lib/bestSnatch";
import { springSoft, stampIn } from "@/lib/motion";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";

export type BestSnatchReplayProps = {
  entry: BestSnatchEntry;
  onClose: () => void;
};

type Step =
  | { kind: "meta" }
  | { kind: "turn"; index: number; round: BestSnatchRound }
  | { kind: "final" };

type RevealBeat = "hide" | "you" | "ones" | "full";

/**
 * Opaque full-phone-frame takeover. Portaled into `.phone-frame` with
 * `data-replay-open` so Home / TIME chrome are hidden, not stacked under.
 * Never mutates life.
 */
export function BestSnatchReplay({ entry, onClose }: BestSnatchReplayProps) {
  const { t, locale } = useI18n();
  const rounds = entry.rounds ?? [];
  const hasTimeline = rounds.length > 0;
  const [portalEl, setPortalEl] = useState<Element | null>(null);

  const steps = useMemo<Step[]>(() => {
    const list: Step[] = [{ kind: "meta" }];
    rounds.forEach((round, index) => {
      list.push({ kind: "turn", index, round });
    });
    list.push({ kind: "final" });
    return list;
  }, [rounds]);

  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [beat, setBeat] = useState<RevealBeat>("full");
  const [shareFlash, setShareFlash] = useState<string | null>(null);

  const step = steps[Math.min(stepIdx, steps.length - 1)]!;
  const atStart = stepIdx <= 0;
  const atEnd = stepIdx >= steps.length - 1;

  useEffect(() => {
    const frame = document.querySelector(".phone-frame");
    if (!(frame instanceof HTMLElement)) return;
    frame.setAttribute("data-replay-open", "1");
    setPortalEl(frame);
    return () => {
      frame.removeAttribute("data-replay-open");
    };
  }, []);

  useEffect(() => {
    setStepIdx(0);
    setPlaying(false);
    setBeat("full");
    setShareFlash(null);
  }, [entry.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (step.kind !== "turn") {
      setBeat("full");
      return;
    }
    setBeat("hide");
    const a = window.setTimeout(() => setBeat("you"), 280);
    const b = window.setTimeout(() => setBeat("ones"), 640);
    const c = window.setTimeout(() => {
      setBeat("full");
      playGameSfx("uiSoft");
    }, 1100);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
      window.clearTimeout(c);
    };
  }, [stepIdx, step.kind]);

  useEffect(() => {
    if (!playing || atEnd) {
      if (playing && atEnd) setPlaying(false);
      return;
    }
    const wait = step.kind === "turn" ? 1800 : 1100;
    const id = window.setTimeout(() => {
      setStepIdx((n) => Math.min(steps.length - 1, n + 1));
    }, wait);
    return () => window.clearTimeout(id);
  }, [playing, atEnd, step.kind, stepIdx, steps.length]);

  const outcomeLabel =
    entry.outcome === "win"
      ? t("snatchOutcomeWinTitle")
      : entry.outcome === "lose"
        ? t("snatchOutcomeLoseTitle")
        : t("snatchOutcomeDrawTitle");

  const go = (next: number) => {
    const clamped = Math.max(0, Math.min(steps.length - 1, next));
    if (clamped === stepIdx) return;
    unlockGameAudio();
    playGameSfx("uiSoft");
    setPlaying(false);
    setStepIdx(clamped);
  };

  const turnTone = (result: BestSnatchRound["result"]) => {
    if (result === "win") return "text-[color:var(--gain)]";
    if (result === "lose") return "text-[color:var(--danger)]";
    return "text-[color:var(--accent)]";
  };

  const turnLabel = (result: BestSnatchRound["result"]) => {
    if (result === "win") return t("bestReplayTurnWin");
    if (result === "lose") return t("bestReplayTurnLose");
    return t("bestReplayTurnTie");
  };

  const scoreNow = (() => {
    if (step.kind === "turn") {
      return { you: step.round.winsYouAfter, opp: step.round.winsOppAfter };
    }
    return { you: entry.winsYou, opp: entry.winsOpp };
  })();

  const highlight = pickHighlightRound(rounds);

  async function onShare() {
    unlockGameAudio();
    const text = t("bestShareBody", {
      you: entry.youName,
      opp: entry.oppName,
      score: `${entry.winsYou}–${entry.winsOpp}`,
      outcome: outcomeLabel,
      stake: formatDurationSeconds(entry.stakeT, locale),
      n: highlight?.round ?? rounds.length,
      handYou: highlight ? String(highlight.commitYou) : "—",
      handOpp: highlight ? String(highlight.commitOpp) : "—",
    });
    const result = await sharePlainText(text);
    setShareFlash(
      result === "fail" ? t("bestReplayShareFail") : t("bestReplayShared")
    );
  }

  async function onShareCard() {
    unlockGameAudio();
    const result = await shareBestCard({
      you: entry.youName,
      opp: entry.oppName,
      score: `${entry.winsYou}–${entry.winsOpp}`,
      outcome: outcomeLabel,
      stake: formatDurationSeconds(entry.stakeT, locale),
    });
    setShareFlash(
      result === "fail" ? t("bestReplayShareFail") : t("bestShareCardSaved")
    );
  }

  const youHand =
    step.kind === "turn"
      ? beat === "hide"
        ? "?"
        : String(step.round.commitYou)
      : null;
  const oppHand =
    step.kind === "turn"
      ? beat === "hide" || beat === "you"
        ? "?"
        : beat === "ones"
          ? String(step.round.commitOpp % 10)
          : String(step.round.commitOpp)
      : null;
  const hitYou = step.kind === "turn" && beat === "full" && step.round.result === "win";
  const hitOpp = step.kind === "turn" && beat === "full" && step.round.result === "lose";

  const node = (
    <div
      className="fixed inset-0 z-[120] flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      data-testid="best-snatch-replay"
      data-best-snatch-replay
      aria-label={t("homeBestSnatchReplay")}
      style={{ background: "#07090b", isolation: "isolate" }}
    >
      <header
        className="relative z-10 flex shrink-0 items-center justify-between gap-2 px-3 py-2.5"
        style={{
          paddingTop: "max(0.65rem, env(safe-area-inset-top))",
          background: "#07090b",
        }}
      >
        <p className="min-w-0 truncate text-[15px] font-semibold text-[color:var(--ink)]">
          {entry.youName}
          <span className="mx-1.5 font-mono text-[12px] text-[color:var(--ink)]/55">
            vs
          </span>
          {entry.oppName}
        </p>
        <button
          type="button"
          onClick={() => {
            unlockGameAudio();
            playGameSfx("uiSoft");
            onClose();
          }}
          className="btn-steel min-h-11 shrink-0 px-3 text-[13px] font-semibold"
        >
          {t("bestReplayClose")}
        </button>
      </header>

      <div
        className="relative z-10 flex min-h-0 flex-1 flex-col px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        style={{ background: "#07090b" }}
      >
        <p className="font-mono text-[12px] tabular-nums text-[color:var(--ink)]/80">
          {t("bestReplayStake", {
            stake: formatDurationSeconds(entry.stakeT, locale),
          })}
          {" · "}
          {scoreNow.you}–{scoreNow.opp}
          {" · "}
          {hasTimeline
            ? t("bestReplayStep", { n: stepIdx + 1, max: steps.length })
            : t("bestReplayNoTimeline")}
        </p>

        <div className="mt-2 flex gap-1 overflow-x-auto pb-1">
          {steps.map((s, i) => {
            const active = i === stepIdx;
            const label =
              s.kind === "meta"
                ? t("bestReplayMetaShort")
                : s.kind === "final"
                  ? t("bestReplayFinalShort")
                  : `T${s.index + 1}`;
            return (
              <button
                key={`${s.kind}-${i}`}
                type="button"
                onClick={() => go(i)}
                className={`min-h-11 shrink-0 px-2.5 font-mono text-[12px] font-bold ${
                  active
                    ? "bg-[color:var(--accent)]/20 text-[color:var(--accent)]"
                    : "bg-[color:var(--surface)] text-[color:var(--ink)]/75"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${step.kind}-${stepIdx}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={springSoft}
              className="tl-card px-3 py-3"
            >
              {step.kind === "meta" ? (
                <div>
                  <motion.p
                    {...stampIn}
                    transition={springSoft}
                    className="font-display text-2xl tracking-[0.04em] text-[color:var(--ink)]"
                  >
                    {outcomeLabel}
                  </motion.p>
                  <p className="mt-1 font-mono text-[15px] text-[color:var(--accent)]">
                    {formatDeltaSeconds(entry.deltaT, locale)}
                  </p>
                  <p className="mt-3 text-[13px] font-semibold text-[color:var(--ink)]">
                    {entry.youName} {entry.winsYou}–{entry.winsOpp} {entry.oppName}
                  </p>
                  <p className="mt-1 font-mono text-[12px] text-[color:var(--ink)]/75">
                    {t("bestReplayStakeLabel")}{" "}
                    {formatDurationSeconds(entry.stakeT, locale)}
                    {" · "}
                    {hasTimeline
                      ? t("bestReplayRound", {
                          n: rounds.length,
                          max: rounds.length,
                        })
                      : t("bestReplayEmptyTape")}
                  </p>
                  <p className="mt-3 text-[12px] leading-relaxed text-[color:var(--ink)]/80">
                    {hasTimeline
                      ? t("bestReplayTimelineHint")
                      : t("bestReplayNoTimelineHint")}
                  </p>
                </div>
              ) : null}

              {step.kind === "turn" ? (
                <div>
                  <p className="eyebrow text-[color:var(--accent)]">
                    {t("bestReplayRound", {
                      n: step.index + 1,
                      max: rounds.length,
                    })}
                  </p>
                  <p
                    className={`mt-1 text-[20px] font-bold tracking-wide ${
                      beat === "full" ? turnTone(step.round.result) : "text-[color:var(--ink)]"
                    }`}
                  >
                    {beat === "full" ? turnLabel(step.round.result) : "VS"}
                  </p>

                  <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <motion.div
                      animate={
                        hitYou
                          ? {
                              boxShadow: [
                                "0 0 0 rgba(251,191,36,0)",
                                "0 0 28px rgba(251,191,36,0.65)",
                                "0 0 12px rgba(62,224,138,0.35)",
                              ],
                            }
                          : {}
                      }
                      className={`tl-card px-2.5 py-3 text-center ${
                        hitYou ? "bg-[color:var(--accent)]/25" : ""
                      }`}
                    >
                      <p className="truncate text-[11px] font-semibold text-[color:var(--ink)]/75">
                        {entry.youName}
                      </p>
                      <p className="mt-1 font-display text-5xl tabular-nums text-[color:var(--ink)]">
                        {youHand}
                      </p>
                    </motion.div>
                    <p className="font-display text-lg text-[color:var(--haze)]">
                      VS
                    </p>
                    <motion.div
                      animate={
                        hitOpp
                          ? {
                              boxShadow: [
                                "0 0 0 rgba(251,191,36,0)",
                                "0 0 28px rgba(251,191,36,0.65)",
                                "0 0 12px rgba(243,240,234,0.2)",
                              ],
                            }
                          : {}
                      }
                      className={`tl-card px-2.5 py-3 text-center ${
                        hitOpp ? "bg-[color:var(--accent)]/20" : ""
                      }`}
                    >
                      <p className="truncate text-[11px] font-semibold text-[color:var(--ink)]/75">
                        {entry.oppName}
                      </p>
                      <p className="mt-1 font-display text-5xl tabular-nums text-[color:var(--ink)]">
                        {oppHand}
                      </p>
                    </motion.div>
                  </div>

                  {beat === "full" ? (
                    <p className="mt-3 text-center font-mono text-[12px] text-[color:var(--ink)]/75">
                      {t("bestReplayRunningScore")} {step.round.winsYouAfter}–
                      {step.round.winsOppAfter}
                      {" · "}
                      {t("bestReplayBankLeft")} {step.round.bankYouAfter}/
                      {BANK_START}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {step.kind === "final" ? (
                <div>
                  <motion.p
                    {...stampIn}
                    transition={springSoft}
                    className="font-display text-2xl tracking-[0.04em] text-[color:var(--ink)]"
                  >
                    {t("bestReplayResult")}
                  </motion.p>
                  <p className="mt-1 text-[16px] font-semibold text-[color:var(--accent)]">
                    {outcomeLabel}
                  </p>
                  <p className="mt-1 font-mono text-xl tabular-nums text-[color:var(--ink)]">
                    {formatDeltaSeconds(entry.deltaT, locale)}
                  </p>
                  <p className="mt-3 text-[14px] font-semibold text-[color:var(--ink)]">
                    {entry.youName} {entry.winsYou}–{entry.winsOpp} {entry.oppName}
                  </p>
                  <p className="mt-3 text-[12px] leading-relaxed text-[color:var(--ink)]/75">
                    {t("bestReplayGhostNote")}
                  </p>
                </div>
              ) : null}
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={atStart}
            onClick={() => go(stepIdx - 1)}
            className="btn-steel min-h-11 text-[13px] font-semibold disabled:opacity-35"
          >
            {t("bestReplayPrev")}
          </button>
          <button
            type="button"
            disabled={!hasTimeline || (atEnd && !playing)}
            onClick={() => {
              unlockGameAudio();
              playGameSfx("uiSoft");
              if (atEnd) {
                setStepIdx(0);
                setPlaying(true);
                return;
              }
              setPlaying((p) => !p);
            }}
            className="btn-primary min-h-11 text-[13px] font-bold disabled:opacity-35"
          >
            {playing ? t("bestReplayPause") : t("bestReplayPlay")}
          </button>
          <button
            type="button"
            disabled={atEnd}
            onClick={() => go(stepIdx + 1)}
            className="btn-steel min-h-11 text-[13px] font-semibold disabled:opacity-35"
          >
            {t("bestReplayNext")}
          </button>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => void onShare()}
            className="btn-steel min-h-11 text-[13px] font-semibold"
          >
            {t("bestReplayShare")}
          </button>
          <button
            type="button"
            onClick={() => void onShareCard()}
            className="btn-primary min-h-11 text-[13px] font-semibold"
          >
            {t("bestShareCard")}
          </button>
        </div>
        {shareFlash ? (
          <p className="mt-1 text-center text-[12px] font-semibold text-[color:var(--gain)]">
            {shareFlash}
          </p>
        ) : null}
      </div>
    </div>
  );

  if (!portalEl) return null;
  return createPortal(node, portalEl);
}

export default BestSnatchReplay;
