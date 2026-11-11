"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  BEST_SNATCH_MAX,
  bestSnatchSlotsFull,
  listBestSnatch,
  saveBestSnatch,
  type BestSnatchEntry,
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
  /**
   * Dev/preview: play Chronos absorb without mutating life / Best economy.
   * Chip still pulses visually.
   */
  preview?: boolean;
  onContinue: () => void;
  onReturnLobby: () => void;
};

type Point = { x: number; y: number };

type ChronosPhase =
  | "idle"
  | "spawn"
  | "merge"
  | "fly"
  | "land"
  | "done";

/** EaseInExpo — cubic-bezier approximation. */
const EASE_IN_EXPO: [number, number, number, number] = [
  0.95, 0.05, 0.795, 0.035,
];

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

function stageCenter(): Point {
  const frame = document.querySelector(".phone-frame");
  if (!(frame instanceof HTMLElement)) {
    return { x: window.innerWidth / 2, y: window.innerHeight * 0.48 };
  }
  const r = frame.getBoundingClientRect();
  return { x: r.width / 2, y: r.height * 0.48 };
}

function pulseLifeChip() {
  const el = document.querySelector("[data-life-chip]");
  if (!(el instanceof HTMLElement)) return;
  el.classList.remove("life-chip-absorb");
  void el.offsetWidth;
  el.classList.add("life-chip-absorb");
  window.setTimeout(() => el.classList.remove("life-chip-absorb"), 750);
}

/**
 * Post-match screen. Win: Chronos absorb VFX into header 残り chip.
 * Loss/draw: static — no time motion.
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
  preview = false,
  onContinue,
  onReturnLobby,
}: SnatchResultScreenProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const [flash, setFlash] = useState<string | null>(null);
  const [absorbDone, setAbsorbDone] = useState(outcome !== "win");
  const [chrono, setChrono] = useState<ChronosPhase>(
    outcome === "win" ? "idle" : "done"
  );
  const [chipTarget, setChipTarget] = useState<Point | null>(null);
  const [floatTotal, setFloatTotal] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [slots, setSlots] = useState<BestSnatchEntry[]>([]);
  const finalizedRef = useRef(false);
  const startedRef = useRef(false);
  const creditedRef = useRef(false);

  const totalPayout = baseVictory + bankBonus;
  const center = useMemo(() => stageCenter(), []);

  const finalizeLife = useCallback(() => {
    if (finalizedRef.current) return;
    finalizedRef.current = true;
    if (!preview) {
      life.syncFromServer({
        remainingTimeT: Math.max(0, Math.floor(remainingTimeT)),
        ...(life.mode ? { mode: life.mode } : {}),
      });
    }
    setAbsorbDone(true);
    setChrono("done");
  }, [life, remainingTimeT, preview]);

  useEffect(() => {
    return () => {
      if (preview) return;
      if (outcome === "win" && !finalizedRef.current) {
        life.syncFromServer({
          remainingTimeT: Math.max(0, Math.floor(remainingTimeT)),
          ...(life.mode ? { mode: life.mode } : {}),
        });
        finalizedRef.current = true;
      }
    };
  }, [life, outcome, remainingTimeT, preview]);

  // —— Chronos sequence (win only) ——
  useEffect(() => {
    if (outcome !== "win" || startedRef.current) return;
    startedRef.current = true;

    let cancelled = false;
    const timers: number[] = [];
    const wait = (ms: number) =>
      new Promise<void>((r) => {
        timers.push(window.setTimeout(r, ms));
      });

    const run = async () => {
      unlockGameAudio();
      setChrono("spawn");
      // 0–0.3s: two gain orbs L/R
      await wait(300);
      if (cancelled) return;

      setChrono("merge");
      playGameSfx("chronosMerge");
      // 0.3–0.8s: collide into Chronos core
      await wait(500);
      if (cancelled) return;

      const target = lifeChipPhoneCenter() ?? {
        x: center.x,
        y: 56,
      };
      setChipTarget(target);
      setChrono("fly");
      playGameSfx("chronosSuck");
      // 0.8–1.4s: fly to 残り chip (EaseInExpo handled by motion)
      await wait(600);
      if (cancelled) return;

      setChrono("land");
      if (!creditedRef.current && totalPayout > 0) {
        creditedRef.current = true;
        // Preview: visual only — do not credit life.
        if (!preview) life.adjustLifeSeconds(totalPayout);
      }
      pulseLifeChip();
      playGameSfx("chronosChime");
      setFloatTotal(true);
      await wait(1000);
      if (cancelled) return;
      finalizeLife();
    };

    void run();
    return () => {
      cancelled = true;
      for (const id of timers) window.clearTimeout(id);
    };
  }, [outcome, totalPayout, life, finalizeLife, center.x, preview]);

  const persistBest = useCallback(
    (replaceId?: string) => {
      try {
        saveBestSnatch(
          {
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
          },
          replaceId ? { replaceId } : undefined
        );
        unlockGameAudio();
        playGameSfx("bestSave");
        setFlash(t("homeBestSnatchSaved"));
        setReplaceOpen(false);
      } catch {
        setSlots(listBestSnatch());
        setReplaceOpen(true);
      }
    },
    [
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
      t,
    ]
  );

  const onSaveBest = () => {
    if (preview) {
      setFlash(t("snatchChronosPreviewNoSave"));
      return;
    }
    finalizeLife();
    if (bestSnatchSlotsFull()) {
      setSlots(listBestSnatch());
      setReplaceOpen(true);
      return;
    }
    persistBest();
  };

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

  const leftSpawn: Point = { x: center.x - 88, y: center.y + 24 };
  const rightSpawn: Point = { x: center.x + 88, y: center.y + 24 };
  const showFx = outcome === "win" && chrono !== "done" && chrono !== "idle";
  const showOrbs = chrono === "spawn" || chrono === "merge";
  const showCore =
    chrono === "merge" || chrono === "fly" || chrono === "land";
  const corePos =
    chrono === "fly" || chrono === "land"
      ? chipTarget ?? { x: center.x, y: 56 }
      : center;

  return (
    <div className="relative flex h-full min-h-0 flex-col justify-center overflow-hidden px-1">
      <motion.div
        {...stampIn}
        transition={springSoft}
        className="flex flex-col"
      >
        {preview ? (
          <p className="mb-2 border border-cyan-400/50 bg-cyan-400/10 px-2 py-1 text-[11px] font-bold tracking-wide text-cyan-200">
            {t("snatchChronosPreviewBadge")}
          </p>
        ) : null}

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
            <div className="relative min-h-[5.5rem] space-y-2">
              <AnimatePresence mode="popLayout">
                {chrono === "idle" || chrono === "spawn" ? (
                  <motion.div
                    key="split"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    className="space-y-2"
                  >
                    <div className="flex items-baseline justify-between gap-3 border border-cyan-400/40 bg-cyan-400/10 px-3 py-2.5">
                      <span className="text-[12px] font-semibold text-[color:var(--ink)]">
                        {t("snatchPureWin")}
                        <span className="ml-1 text-[color:var(--haze)]">
                          ×1.5
                        </span>
                      </span>
                      <span className="font-mono text-lg font-semibold tabular-nums text-emerald-300">
                        +{formatDurationSeconds(baseVictory, locale)}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 border border-emerald-400/40 bg-emerald-400/10 px-3 py-2.5">
                      <span className="text-[12px] font-semibold text-[color:var(--ink)]">
                        {t("snatchBankBonusLine")}
                        <span className="ml-1 text-[color:var(--haze)]">
                          {bankPct(bankKept)}%
                        </span>
                      </span>
                      <span className="font-mono text-lg font-semibold tabular-nums text-cyan-300">
                        +{formatDurationSeconds(bankBonus, locale)}
                      </span>
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>

              {!absorbDone ? (
                <p className="animate-pulse text-[12px] font-semibold text-cyan-300">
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
          onClick={onSaveBest}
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

      {/* —— Chronos absorb overlay (win only) —— */}
      <AnimatePresence>
        {showFx ? (
          <motion.div
            key="chronos-layer"
            className="pointer-events-none fixed inset-0 z-[96]"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            {showOrbs ? (
              <>
                <motion.div
                  initial={{ opacity: 0, scale: 0.6, x: leftSpawn.x, y: leftSpawn.y }}
                  animate={{
                    opacity: 1,
                    scale: chrono === "merge" ? 0.55 : 1,
                    x: chrono === "merge" ? center.x : leftSpawn.x,
                    y: chrono === "merge" ? center.y : leftSpawn.y,
                  }}
                  transition={{ duration: chrono === "merge" ? 0.45 : 0.28, ease: "easeOut" }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap border border-cyan-300/70 bg-[color:var(--surface-strong)] px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums text-cyan-200 shadow-[0_0_24px_rgba(34,211,238,0.55)]"
                  style={{ left: 0, top: 0 }}
                >
                  +{formatDurationSeconds(baseVictory, locale)}
                </motion.div>
                <motion.div
                  initial={{ opacity: 0, scale: 0.6, x: rightSpawn.x, y: rightSpawn.y }}
                  animate={{
                    opacity: 1,
                    scale: chrono === "merge" ? 0.55 : 1,
                    x: chrono === "merge" ? center.x : rightSpawn.x,
                    y: chrono === "merge" ? center.y : rightSpawn.y,
                  }}
                  transition={{ duration: chrono === "merge" ? 0.45 : 0.28, ease: "easeOut", delay: 0.04 }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap border border-emerald-300/70 bg-[color:var(--surface-strong)] px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums text-emerald-200 shadow-[0_0_24px_rgba(52,211,153,0.55)]"
                  style={{ left: 0, top: 0 }}
                >
                  +{formatDurationSeconds(bankBonus, locale)}
                </motion.div>
              </>
            ) : null}

            {showCore ? (
              <>
                {chrono === "merge" ? (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.4 }}
                    animate={{ opacity: [0, 1, 0.35], scale: [0.4, 1.8, 1.1] }}
                    transition={{ duration: 0.45 }}
                    className="absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(165,243,252,0.55),rgba(52,211,153,0.15),transparent_70%)]"
                    style={{ left: center.x, top: center.y }}
                  />
                ) : null}
                <motion.div
                  initial={false}
                  animate={{
                    left: corePos.x,
                    top: corePos.y,
                    scale: chrono === "fly" ? [1, 0.72, 0.38] : chrono === "land" ? 0.2 : 1.05,
                    opacity: chrono === "land" ? 0 : 1,
                  }}
                  transition={
                    chrono === "fly"
                      ? { duration: 0.6, ease: EASE_IN_EXPO }
                      : { duration: 0.2 }
                  }
                  className="absolute -translate-x-1/2 -translate-y-1/2"
                >
                  {chrono === "fly" ? (
                    <span
                      aria-hidden
                      className="absolute left-1/2 top-1/2 h-16 w-2 -translate-x-1/2 -translate-y-full bg-gradient-to-t from-cyan-300/80 to-transparent blur-[1px]"
                    />
                  ) : null}
                  <span className="relative flex min-w-[4.5rem] items-center justify-center border border-cyan-200 bg-[linear-gradient(135deg,rgba(34,211,238,0.35),rgba(52,211,153,0.4))] px-3 py-2 font-mono text-base font-bold tabular-nums text-white shadow-[0_0_32px_rgba(34,211,238,0.65)]">
                    +{formatDurationSeconds(totalPayout, locale)}
                  </span>
                </motion.div>
              </>
            ) : null}

            {floatTotal && chrono === "land" ? (
              <motion.p
                initial={{ opacity: 1, y: 0, scale: 1 }}
                animate={{ opacity: 0, y: -36, scale: 1.05 }}
                transition={{ duration: 1, ease: "easeOut" }}
                className="absolute -translate-x-1/2 font-mono text-lg font-bold tabular-nums text-cyan-200"
                style={{
                  left: (chipTarget ?? corePos).x,
                  top: (chipTarget ?? corePos).y - 18,
                }}
              >
                +{formatDurationSeconds(totalPayout, locale)}
              </motion.p>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Best slot replace picker when 3/3 */}
      <AnimatePresence>
        {replaceOpen ? (
          <motion.div
            key="best-replace"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[97] flex items-end justify-center px-3 pb-6"
            role="dialog"
            aria-modal="true"
            aria-label={t("homeBestSnatchReplaceTitle")}
          >
            <button
              type="button"
              className="absolute inset-0 bg-black/70"
              aria-label={t("snatchInsuranceDetailClose")}
              onClick={() => setReplaceOpen(false)}
            />
            <motion.div
              initial={{ y: 24, opacity: 0.9 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 16, opacity: 0 }}
              transition={springSoft}
              className="relative z-[1] w-full max-w-[360px] border border-[color:var(--accent)]/40 bg-[color:var(--surface-strong)] px-3 py-3"
            >
              <p className="text-[14px] font-bold text-[color:var(--ink)]">
                {t("homeBestSnatchReplaceTitle")}
              </p>
              <p className="mt-1 text-[12px] text-[color:var(--ink)]/80">
                {t("homeBestSnatchReplaceHint", { max: BEST_SNATCH_MAX })}
              </p>
              <ul className="mt-3 space-y-1.5">
                {slots.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => persistBest(e.id)}
                      className="flex w-full items-center justify-between gap-2 border border-[color:var(--line)] bg-[color:var(--surface)] px-2.5 py-2 text-left transition active:border-[color:var(--accent)]"
                    >
                      <span className="min-w-0 truncate text-[12px] font-semibold text-[color:var(--ink)]">
                        {e.youName} vs {e.oppName}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[color:var(--accent)]">
                        {formatDurationSeconds(e.deltaT, locale, {
                          signed: true,
                        })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => setReplaceOpen(false)}
                className="mt-3 min-h-10 w-full border border-[color:var(--line)] text-[12px] font-semibold text-[color:var(--ink)]"
              >
                {t("snatchInsuranceDetailClose")}
              </button>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export default SnatchResultScreen;
