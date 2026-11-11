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
import { saveBestSnatch } from "@/lib/bestSnatch";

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
  insuranceRefundT?: number;
  onContinue: () => void;
  onReturnLobby: () => void;
};

type FlyOrb = {
  id: string;
  label: string;
  amountT: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
};

function chipCenter(): { x: number; y: number } | null {
  const el = document.querySelector("[data-life-chip]");
  if (!(el instanceof HTMLElement)) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function pulseLifeChip() {
  const el = document.querySelector("[data-life-chip]");
  if (!(el instanceof HTMLElement)) return;
  el.classList.remove("life-chip-absorb");
  // Retrigger CSS animation.
  void el.offsetWidth;
  el.classList.add("life-chip-absorb");
  window.setTimeout(() => el.classList.remove("life-chip-absorb"), 700);
}

/**
 * Single post-match screen: win shows pure stake payout + bank bonus, then
 * sucks both into the header 残り chip. Loss/draw stay static. Lobby return
 * is always available (no intermediate chooser).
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
  insuranceRefundT,
  onContinue,
  onReturnLobby,
}: SnatchResultScreenProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const [flash, setFlash] = useState<string | null>(null);
  const [absorbDone, setAbsorbDone] = useState(outcome !== "win");
  const [hideWinLines, setHideWinLines] = useState(false);
  const [orbs, setOrbs] = useState<FlyOrb[]>([]);
  const pureRef = useRef<HTMLDivElement | null>(null);
  const bonusRef = useRef<HTMLDivElement | null>(null);
  const finalizedRef = useRef(false);
  const startedRef = useRef(false);
  const creditedOrbsRef = useRef(new Set<string>());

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
      // Leaving mid-animation must not leave life short of the settle balance.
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
      await new Promise<void>((r) => {
        timers.push(window.setTimeout(r, 520));
      });
      if (cancelled) return;

      const target = chipCenter();
      const pureBox = pureRef.current?.getBoundingClientRect();
      const bonusBox = bonusRef.current?.getBoundingClientRect();
      if (!target || !pureBox) {
        life.adjustLifeSeconds(baseVictory + bankBonus);
        pulseLifeChip();
        finalizeLife();
        return;
      }

      const queue: FlyOrb[] = [
        {
          id: "pure",
          label: t("snatchPureWin"),
          amountT: baseVictory,
          from: {
            x: pureBox.left + pureBox.width / 2,
            y: pureBox.top + pureBox.height / 2,
          },
          to: target,
        },
      ];
      if (bankBonus > 0 && bonusBox) {
        queue.push({
          id: "bonus",
          label: t("snatchBankBonusLine"),
          amountT: bankBonus,
          from: {
            x: bonusBox.left + bonusBox.width / 2,
            y: bonusBox.top + bonusBox.height / 2,
          },
          to: target,
        });
      }

      setHideWinLines(true);
      setOrbs(queue);
    };

    void run();
    return () => {
      cancelled = true;
      for (const id of timers) window.clearTimeout(id);
    };
  }, [
    outcome,
    baseVictory,
    bankBonus,
    t,
    life,
    finalizeLife,
  ]);

  const onOrbComplete = useCallback(
    (orb: FlyOrb) => {
      if (creditedOrbsRef.current.has(orb.id)) return;
      creditedOrbsRef.current.add(orb.id);
      if (orb.amountT > 0) {
        life.adjustLifeSeconds(orb.amountT);
        pulseLifeChip();
        unlockGameAudio();
        playGameSfx(orb.id === "bonus" ? "bestSave" : "tabSwitch");
      }
      setOrbs((prev) => {
        const next = prev.filter((o) => o.id !== orb.id);
        if (next.length === 0) {
          window.setTimeout(() => finalizeLife(), 120);
        }
        return next;
      });
    },
    [life, finalizeLife]
  );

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
            <AnimatePresence>
              {!hideWinLines ? (
                <>
                  <motion.div
                    key="pure"
                    ref={pureRef}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.88 }}
                    className="flex items-baseline justify-between gap-3 border border-[color:var(--gain)]/45 bg-[color:var(--gain)]/10 px-3 py-2.5"
                  >
                    <span className="text-[12px] font-semibold text-[color:var(--ink)]">
                      {t("snatchPureWin")}
                      <span className="ml-1 text-[color:var(--haze)]">×1.5</span>
                    </span>
                    <span className="font-mono text-lg font-semibold tabular-nums text-[color:var(--gain)]">
                      +{formatDurationSeconds(baseVictory, locale)}
                    </span>
                  </motion.div>
                  <motion.div
                    key="bonus"
                    ref={bonusRef}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.88 }}
                    transition={{ delay: 0.08 }}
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
            </AnimatePresence>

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
              rounds: [],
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
        {orbs.map((orb) => (
          <motion.div
            key={orb.id}
            initial={{
              opacity: 1,
              left: orb.from.x,
              top: orb.from.y,
              scale: 1,
            }}
            animate={{
              opacity: [1, 1, 0.2],
              left: orb.to.x,
              top: orb.to.y,
              scale: [1, 1.1, 0.4],
            }}
            transition={{
              duration: 0.72,
              delay: orb.id === "bonus" ? 0.18 : 0,
              ease: [0.22, 1, 0.36, 1],
            }}
            onAnimationComplete={() => onOrbComplete(orb)}
            className="pointer-events-none fixed z-[90] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap border border-[color:var(--gain)] bg-[color:var(--surface-strong)] px-2.5 py-1 font-mono text-sm font-semibold tabular-nums text-[color:var(--gain)] shadow-[0_0_24px_rgba(93,204,160,0.35)]"
          >
            +{formatDurationSeconds(orb.amountT, locale)}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export default SnatchResultScreen;
