"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import {
  formatDeltaSeconds,
  formatDurationSeconds,
} from "@/lib/formatDuration";
import { BANK_START } from "@/lib/timeSnatchRules";
import type { BestSnatchEntry, BestSnatchRound } from "@/lib/bestSnatch";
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

/**
 * Ghost Best Snatch replay — chronological turn timeline (scrubbable).
 * Never mutates life / economy.
 */
export function BestSnatchReplay({ entry, onClose }: BestSnatchReplayProps) {
  const { t, locale } = useI18n();
  const rounds = entry.rounds ?? [];
  const hasTimeline = rounds.length > 0;

  const steps = useMemo<Step[]>(() => {
    const list: Step[] = [{ kind: "meta" }];
    rounds.forEach((round, index) => {
      list.push({ kind: "turn", index, round });
    });
    list.push({ kind: "final" });
    return list;
  }, [rounds]);

  const [stepIdx, setStepIdx] = useState(0);
  const step = steps[Math.min(stepIdx, steps.length - 1)]!;
  const atStart = stepIdx <= 0;
  const atEnd = stepIdx >= steps.length - 1;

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

  return (
    <div
      className="absolute inset-0 z-[80] flex flex-col bg-[color:var(--bg)]"
      role="dialog"
      aria-modal="true"
      aria-label={t("homeBestSnatchReplay")}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            "radial-gradient(ellipse 90% 55% at 50% -10%, color-mix(in srgb, var(--accent) 28%, transparent), transparent 60%), linear-gradient(180deg, color-mix(in srgb, var(--surface-strong) 90%, #0a0c10), var(--bg))",
        }}
      />

      <header className="relative z-10 flex items-center justify-between gap-2 border-b border-[color:var(--line)] px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--accent)]">
            {t("bestReplayBadge")}
          </p>
          <p className="truncate text-[13px] font-semibold text-[color:var(--ink)]">
            {entry.youName}
            <span className="mx-1.5 font-mono text-[11px] text-[color:var(--ink)]/55">
              vs
            </span>
            {entry.oppName}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            unlockGameAudio();
            playGameSfx("uiSoft");
            onClose();
          }}
          className="min-h-9 shrink-0 border border-[color:var(--line)] px-3 text-[12px] font-semibold text-[color:var(--ink)]"
        >
          {t("bestReplayClose")}
        </button>
      </header>

      <div className="relative z-10 flex flex-1 flex-col overflow-hidden px-3 pb-3 pt-2">
        <p className="font-mono text-[10px] tabular-nums text-[color:var(--ink)]/70">
          {t("bestReplayStake", {
            stake: formatDurationSeconds(entry.stakeT, locale),
          })}
          {" · "}
          {hasTimeline
            ? t("bestReplayStep", {
                n: stepIdx + 1,
                max: steps.length,
              })
            : t("bestReplayNoTimeline")}
        </p>

        {/* Timeline scrubber */}
        <div className="mt-2 flex gap-1 overflow-x-auto pb-1">
          {steps.map((s, i) => {
            const active = i === stepIdx;
            const label =
              s.kind === "meta"
                ? t("bestReplayMetaShort")
                : s.kind === "final"
                  ? t("bestReplayFinalShort")
                  : `R${s.index + 1}`;
            return (
              <button
                key={`${s.kind}-${i}`}
                type="button"
                onClick={() => go(i)}
                className={`min-h-8 shrink-0 border px-2 font-mono text-[11px] font-bold transition ${
                  active
                    ? "border-[color:var(--accent)] bg-[color:var(--accent)]/15 text-[color:var(--accent)]"
                    : "border-[color:var(--line)] text-[color:var(--ink)]/75"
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
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={springSoft}
              className="border border-[color:var(--line)] bg-[color:var(--surface)] px-3 py-3"
            >
              {step.kind === "meta" ? (
                <div>
                  <motion.p
                    {...stampIn}
                    transition={springSoft}
                    className="text-[18px] font-bold tracking-wide text-[color:var(--ink)]"
                  >
                    {outcomeLabel}
                  </motion.p>
                  <p className="mt-1 font-mono text-[12px] text-[color:var(--accent)]">
                    {formatDeltaSeconds(entry.deltaT, locale)}
                  </p>
                  <dl className="mt-3 space-y-1.5 text-[13px] text-[color:var(--ink)]">
                    <div className="flex justify-between gap-3">
                      <dt className="text-[color:var(--ink)]/70">
                        {t("bestReplayVs")}
                      </dt>
                      <dd className="font-semibold">
                        {entry.youName} · {entry.oppName}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[color:var(--ink)]/70">
                        {t("bestReplayStakeLabel")}
                      </dt>
                      <dd className="font-mono">
                        {formatDurationSeconds(entry.stakeT, locale)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[color:var(--ink)]/70">
                        {t("bestReplayFinalScore")}
                      </dt>
                      <dd className="font-mono">
                        {entry.winsYou}–{entry.winsOpp}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[color:var(--ink)]/70">
                        {t("bestReplayTurns")}
                      </dt>
                      <dd className="font-mono">
                        {hasTimeline
                          ? rounds.length
                          : t("bestReplayEmptyTape")}
                      </dd>
                    </div>
                  </dl>
                  {!hasTimeline ? (
                    <p className="mt-3 border border-[color:var(--danger)]/40 bg-[color:var(--danger)]/10 px-2.5 py-2 text-[12px] leading-snug text-[color:var(--ink)]">
                      {t("bestReplayNoTimelineHint")}
                    </p>
                  ) : (
                    <p className="mt-3 text-[12px] leading-snug text-[color:var(--ink)]/80">
                      {t("bestReplayTimelineHint")}
                    </p>
                  )}
                </div>
              ) : null}

              {step.kind === "turn" ? (
                <div>
                  <p className="text-[10px] uppercase tracking-[0.16em] text-[color:var(--accent)]">
                    {t("bestReplayRound", {
                      n: step.index + 1,
                      max: rounds.length,
                    })}
                  </p>
                  <p
                    className={`mt-1 text-[20px] font-bold tracking-wide ${turnTone(step.round.result)}`}
                  >
                    {turnLabel(step.round.result)}
                  </p>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <div className="border border-[color:var(--line)] bg-[color:var(--surface-strong)] px-2.5 py-2">
                      <p className="truncate text-[11px] text-[color:var(--ink)]/70">
                        {entry.youName}
                      </p>
                      <p className="mt-0.5 font-mono text-[22px] font-bold tabular-nums text-[color:var(--ink)]">
                        {step.round.commitYou}
                      </p>
                      <p className="mt-1 font-mono text-[10px] text-[color:var(--ink)]/65">
                        {t("bestReplayRunningScore")}{" "}
                        {step.round.winsYouAfter}–
                        {step.round.winsOppAfter}
                      </p>
                      <p className="font-mono text-[10px] text-[color:var(--ink)]/65">
                        {t("bestReplayBankLeft")} {step.round.bankYouAfter}
                        <span className="text-[color:var(--ink)]/40">
                          /{BANK_START}
                        </span>
                      </p>
                    </div>
                    <div className="border border-[color:var(--line)] bg-[color:var(--surface-strong)] px-2.5 py-2">
                      <p className="truncate text-[11px] text-[color:var(--ink)]/70">
                        {entry.oppName}
                      </p>
                      <p className="mt-0.5 font-mono text-[22px] font-bold tabular-nums text-[color:var(--ink)]">
                        {step.round.commitOpp}
                      </p>
                      <p className="mt-1 font-mono text-[10px] text-[color:var(--ink)]/65">
                        {t("bestReplayRunningScore")}{" "}
                        {step.round.winsOppAfter}–
                        {step.round.winsYouAfter}
                      </p>
                      <p className="font-mono text-[10px] text-[color:var(--ink)]/65">
                        {t("bestReplayBankLeft")} {step.round.bankOppAfter}
                        <span className="text-[color:var(--ink)]/40">
                          /{BANK_START}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {step.kind === "final" ? (
                <div>
                  <motion.p
                    {...stampIn}
                    transition={springSoft}
                    className="text-[20px] font-bold tracking-wide text-[color:var(--ink)]"
                  >
                    {t("bestReplayResult")}
                  </motion.p>
                  <p className="mt-1 text-[15px] font-semibold text-[color:var(--accent)]">
                    {outcomeLabel}
                  </p>
                  <p className="mt-1 font-mono text-[18px] tabular-nums text-[color:var(--ink)]">
                    {formatDeltaSeconds(entry.deltaT, locale)}
                  </p>
                  <dl className="mt-3 space-y-1.5 text-[13px] text-[color:var(--ink)]">
                    <div className="flex justify-between gap-3">
                      <dt className="text-[color:var(--ink)]/70">
                        {entry.youName}
                      </dt>
                      <dd className="font-mono">
                        {entry.winsYou}W · bank {entry.bankYou}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[color:var(--ink)]/70">
                        {entry.oppName}
                      </dt>
                      <dd className="font-mono">
                        {entry.winsOpp}W · bank {entry.bankOpp}
                      </dd>
                    </div>
                    {entry.outcome === "win" &&
                    (entry.baseVictory != null || entry.bankBonus != null) ? (
                      <div className="flex justify-between gap-3">
                        <dt className="text-[color:var(--ink)]/70">
                          {t("bestReplayPayoutGhost")}
                        </dt>
                        <dd className="font-mono text-[color:var(--gain)]">
                          {formatDurationSeconds(
                            (entry.baseVictory ?? 0) + (entry.bankBonus ?? 0),
                            locale
                          )}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                  <p className="mt-3 text-[12px] leading-snug text-[color:var(--ink)]/75">
                    {t("bestReplayGhostNote")}
                  </p>
                </div>
              ) : null}
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="mt-2 flex gap-2">
          <button
            type="button"
            disabled={atStart}
            onClick={() => go(stepIdx - 1)}
            className="min-h-11 flex-1 border border-[color:var(--line)] text-[13px] font-semibold text-[color:var(--ink)] disabled:opacity-35"
          >
            {t("bestReplayPrev")}
          </button>
          <button
            type="button"
            disabled={atEnd}
            onClick={() => go(stepIdx + 1)}
            className="min-h-11 flex-1 border border-[color:var(--accent)] text-[13px] font-bold text-[color:var(--accent)] disabled:opacity-35"
          >
            {t("bestReplayNext")}
          </button>
        </div>
      </div>
    </div>
  );
}

export default BestSnatchReplay;
