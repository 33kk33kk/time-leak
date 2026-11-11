"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import {
  formatCountdownClock,
  formatDeltaSeconds,
  formatDurationSeconds,
} from "@/lib/formatDuration";
import { springSoft, stampIn } from "@/lib/motion";
import { bankPct } from "@/lib/timeSnatchRules";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import {
  saveBestSnatch,
  type BestSnatchRound,
} from "@/lib/bestSnatch";

export type SnatchResultScreenProps = {
  outcome: "win" | "lose" | "draw";
  deltaT: number;
  /** Final life after settle (absolute). */
  remainingTimeT: number;
  stakeT: number;
  baseVictory: number;
  bankBonus: number;
  bankKept: number;
  winsYou: number;
  winsOpp: number;
  bankYou: number;
  bankOpp: number;
  rounds?: BestSnatchRound[];
  youName?: string;
  oppName?: string;
  insuranceRefundT?: number;
  onContinue: () => void;
  onReturnLobby: () => void;
};

type Point = { x: number; y: number };

type FlyOrb = {
  id: string;
  amountT: number;
  from: Point;
  to: Point;
};

/** `.phone-frame` uses transform, so `fixed` is frame-local — convert viewport → frame. */
function toPhonePoint(clientX: number, clientY: number): Point {
  const frame = document.querySelector(".phone-frame");
  if (!(frame instanceof HTMLElement)) return { x: clientX, y: clientY };
  const r = frame.getBoundingClientRect();
  return { x: clientX - r.left, y: clientY - r.top };
}

function lifeChipPhoneCenter(): Point | null {
  const el = document.querySelector("[data-life-chip]");
  if (!(el instanceof HTMLElement)) return null;
  const r = el.getBoundingClientRect();
  return toPhonePoint(r.left + r.width / 2, r.top + r.height / 2);
}

function pulseLifeChip() {
  const el = document.querySelector("[data-life-chip]");
  if (!(el instanceof HTMLElement)) return;
  el.classList.remove("life-chip-absorb");
  void el.offsetWidth;
  el.classList.add("life-chip-absorb");
  window.setTimeout(() => el.classList.remove("life-chip-absorb"), 700);
}

/**
 * Single post-match screen. Win: show pure + bonus, merge into one total,
 * fly that total into the header 残り chip and increment it. Loss: static.
 */
export function SnatchResultScreen({
  outcome,
  deltaT,
  remainingTimeT,
  stakeT,
  baseVictory,
  bankBonus,
  bankKept,
  winsYou,
  winsOpp,
  bankYou,
  bankOpp,
  rounds = [],
  youName = "自分",
  oppName = "相手",
  insuranceRefundT,
  onContinue,
  onReturnLobby,
}: SnatchResultScreenProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const [flash, setFlash] = useState<string | null>(null);
  const [absorbDone, setAbsorbDone] = useState(outcome !== "win");
  const [hideWinLines, setHideWinLines] = useState(false);
  const [mergedLabel, setMergedLabel] = useState(false);
  const [orb, setOrb] = useState<FlyOrb | null>(null);
  const stackRef = useRef<HTMLDivElement | null>(null);
  const finalizedRef = useRef(false);
  const startedRef = useRef(false);
  const creditedRef = useRef(false);

  const totalPayout = baseVictory + bankBonus;

  const finalizeLife = useCallback(() => {
    if (finalizedRef.current) return;
    finalizedRef.current = true;
    life.syncFromServer({
      remainingTimeT: Math.max(0, Math.floor(remainingTimeT)),
      ...(life.mode ? { mode: life.mode } : {}),
    });
    setAbsorbDone(true);
  }, [life, remainingTimeT]);

  useEffect(() => {
    return () => {
      if (outcome === "win" && !finalizedRef.current) {
        life.syncFromServer({
          remainingTimeT: Math.max(0, Math.floor(remainingTimeT)),
          ...(life.mode ? { mode: life.mode } : {}),
        });
        finalizedRef.current = true;
      }
    };
  }, [life, outcome, remainingTimeT]);

  useEffect(() => {
    if (outcome !== "win" || startedRef.current) return;
    startedRef.current = true;

    let cancelled = false;
    const timers: number[] = [];

    const run = async () => {
      // Let both payout rows settle on screen.
      await new Promise<void>((r) => {
        timers.push(window.setTimeout(r, 700));
      });
      if (cancelled) return;

      // Combine visually, then fly the single total into 残り.
      setMergedLabel(true);
      await new Promise<void>((r) => {
        timers.push(window.setTimeout(r, 420));
      });
      if (cancelled) return;

      const target = lifeChipPhoneCenter();
      const stack = stackRef.current?.getBoundingClientRect();
      if (!target || !stack || !(totalPayout > 0)) {
        if (totalPayout > 0) {
          life.adjustLifeSeconds(totalPayout);
          pulseLifeChip();
        }
        setHideWinLines(true);
        finalizeLife();
        return;
      }

      const from = toPhonePoint(
        stack.left + stack.width / 2,
        stack.top + stack.height / 2
      );
      setHideWinLines(true);
      setOrb({
        id: "combined",
        amountT: totalPayout,
        from,
        to: target,
      });
    };

    void run();
    return () => {
      cancelled = true;
      for (const id of timers) window.clearTimeout(id);
    };
  }, [outcome, totalPayout, life, finalizeLife]);

  const onOrbComplete = useCallback(() => {
    if (creditedRef.current) return;
    creditedRef.current = true;
    if (totalPayout > 0) {
      life.adjustLifeSeconds(totalPayout);
      pulseLifeChip();
      unlockGameAudio();
      playGameSfx("bestSave");
    }
    setOrb(null);
    window.setTimeout(() => finalizeLife(), 140);
  }, [life, finalizeLife, totalPayout]);

  const title =
    outcome === "win"
      ? t("snatchOutcomeWinTitle")
      : outcome === "lose"
        ? t("snatchOutcomeLoseTitle")
        : t("snatchOutcomeDrawTitle");

  const afterglowCopy =
    outcome === "win"
      ? t("snatchAfterglowWin")
      : outcome === "lose"
        ? t("snatchAfterglowLose")
        : t("snatchAfterglowDraw");

  const subtitle =
    outcome === "win"
      ? null
      : outcome === "lose"
        ? t("snatchLose", {
            stake: formatDurationSeconds(stakeT, locale),
          })
        : t("snatchDraw");

  return (
    <div className="relative flex h-full min-h-0 flex-col justify-center overflow-hidden px-1">
      <motion.div
        {...stampIn}
        transition={springSoft}
        className="flex flex-col"
      >
        <p
          className={`font-display text-[2.6rem] leading-none tracking-[0.06em] ${
            outcome === "win"
              ? "text-[color:var(--gain)]"
              : outcome === "lose"
                ? "text-[color:var(--accent)]"
                : "text-[color:var(--ink)]"
          }`}
        >
          {title}
        </p>

        {subtitle ? (
          <p className="mt-3 text-base text-[color:var(--ink)]">{subtitle}</p>
        ) : null}

        {outcome === "win" ? (
          <div className="mt-4 space-y-2">
            <div ref={stackRef} className="relative space-y-2">
              <AnimatePresence mode="popLayout">
                {!hideWinLines && !mergedLabel ? (
                  <>
                    <motion.div
                      key="pure"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      className="flex items-baseline justify-between gap-3 border border-[color:var(--gain)]/45 bg-[color:var(--gain)]/10 px-3 py-2.5"
                    >
                      <span className="text-[12px] font-semibold text-[color:var(--ink)]">
                        {t("snatchPureWin")}
                        <span className="ml-1 text-[color:var(--haze)]">
                          ×1.5
                        </span>
                      </span>
                      <span className="font-mono text-lg font-semibold tabular-nums text-[color:var(--gain)]">
                        +{formatDurationSeconds(baseVictory, locale)}
                      </span>
                    </motion.div>
                    <motion.div
                      key="bonus"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      transition={{ delay: 0.06 }}
                      className="flex items-baseline justify-between gap-3 border border-[color:var(--accent)]/40 bg-[color:var(--accent)]/10 px-3 py-2.5"
                    >
                      <span className="text-[12px] font-semibold text-[color:var(--ink)]">
                        {t("snatchBankBonusLine")}
                        <span className="ml-1 text-[color:var(--haze)]">
                          {bankPct(bankKept)}%
                        </span>
                      </span>
                      <span className="font-mono text-lg font-semibold tabular-nums text-[color:var(--accent)]">
                        +{formatDurationSeconds(bankBonus, locale)}
                      </span>
                    </motion.div>
                  </>
                ) : null}

                {!hideWinLines && mergedLabel ? (
                  <motion.div
                    key="merged"
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.85 }}
                    className="flex items-baseline justify-between gap-3 border border-[color:var(--gain)] bg-[color:var(--gain)]/15 px-3 py-3"
                  >
                    <span className="text-[12px] font-semibold text-[color:var(--ink)]">
                      {t("snatchPayoutTotal")}
                    </span>
                    <span className="font-mono text-xl font-bold tabular-nums text-[color:var(--gain)]">
                      +{formatDurationSeconds(totalPayout, locale)}
                    </span>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>

            {!absorbDone ? (
              <p className="animate-pulse text-[12px] font-semibold text-[color:var(--accent)]">
                {t("snatchAbsorbHint")}
              </p>
            ) : (
              <motion.p
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={`font-mono text-2xl tabular-nums ${
                  deltaT > 0
                    ? "text-[color:var(--gain)]"
                    : "text-[color:var(--ink)]"
                }`}
              >
                {formatDeltaSeconds(deltaT, locale)}
              </motion.p>
            )}
          </div>
        ) : (
          <p
            className={`mt-2 font-mono text-2xl tabular-nums ${
              deltaT > 0
                ? "text-[color:var(--gain)]"
                : deltaT < 0
                  ? "text-[color:var(--danger)]"
                  : "text-[color:var(--ink)]"
            }`}
          >
            {formatDeltaSeconds(deltaT, locale)}
          </p>
        )}

        {insuranceRefundT != null && insuranceRefundT > 0 ? (
          <p className="mt-1 font-mono text-sm tabular-nums text-[color:var(--gain)]">
            {t("snatchInsuranceRefund", {
              amount: formatDurationSeconds(insuranceRefundT, locale),
            })}
          </p>
        ) : null}

        <p className="mt-2 font-mono text-sm tabular-nums text-[color:var(--ink)]/85">
          {t("snatchLifeNow")}{" "}
          {formatCountdownClock(Math.max(0, remainingTimeT * 1000))}
        </p>

        <p className="mt-4 text-[14px] font-semibold leading-snug text-[color:var(--accent)]">
          {afterglowCopy}
        </p>

        <button
          type="button"
          onClick={() => {
            finalizeLife();
            saveBestSnatch({
              stakeT,
              outcome,
              deltaT,
              winsYou,
              winsOpp,
              bankYou,
              bankOpp,
              rounds,
              youName,
              oppName,
              baseVictory,
              bankBonus,
              isPublic: false,
            });
            unlockGameAudio();
            playGameSfx("bestSave");
            setFlash(t("homeBestSnatchSaved"));
          }}
          className="mt-4 min-h-11 w-full border border-[color:var(--accent)] text-[13px] font-bold text-[color:var(--accent)]"
        >
          {t("homeBestSnatchSave")}
        </button>
        {flash ? (
          <p className="mt-1 text-center text-[12px] text-[color:var(--gain)]">
            {flash}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => {
            finalizeLife();
            onContinue();
          }}
          className="btn-primary mt-3 min-h-12 w-full"
        >
          {t("snatchAfterglowContinue")}
        </button>
        <button
          type="button"
          onClick={() => {
            finalizeLife();
            onReturnLobby();
          }}
          className="mt-2 min-h-11 w-full border border-[color:var(--line)] text-[13px] font-semibold text-[color:var(--ink)] transition active:border-[color:var(--accent)] active:text-[color:var(--accent)]"
        >
          {t("snatchReturnLobby")}
        </button>
      </motion.div>

      <AnimatePresence>
        {orb ? (
          <motion.div
            key={orb.id}
            initial={{
              opacity: 1,
              left: orb.from.x,
              top: orb.from.y,
              scale: 1,
            }}
            animate={{
              opacity: [1, 1, 0.25],
              left: orb.to.x,
              top: orb.to.y,
              scale: [1, 1.12, 0.35],
            }}
            transition={{
              duration: 0.78,
              ease: [0.22, 1, 0.36, 1],
            }}
            onAnimationComplete={onOrbComplete}
            className="pointer-events-none fixed z-[95] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap border border-[color:var(--gain)] bg-[color:var(--surface-strong)] px-3 py-1.5 font-mono text-base font-bold tabular-nums text-[color:var(--gain)] shadow-[0_0_28px_rgba(93,204,160,0.45)]"
          >
            +{formatDurationSeconds(orb.amountT, locale)}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export default SnatchResultScreen;
