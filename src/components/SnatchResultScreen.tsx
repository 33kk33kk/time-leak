"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import dynamic from "next/dynamic";
import {
  formatDeltaSeconds,
  formatDurationSeconds,
} from "@/lib/formatDuration";
import { springSoft, stampIn } from "@/lib/motion";
import { bankPct } from "@/lib/timeSnatchRules";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import { PlayerModMenu } from "@/components/PlayerModMenu";
import { readSnatchStats } from "@/lib/playerStats";
import { snatchRematchCtaKey, visiblePlayFlex } from "@/lib/playLoop";
import {
  BEST_SNATCH_MAX,
  bestSnatchSlotsFull,
  listBestSnatch,
  pickHighlightRound,
  saveBestSnatch,
  sharePlainText,
  type BestSnatchEntry,
  type BestSnatchRound,
} from "@/lib/bestSnatch";

const SnatchHowToSheet = dynamic(
  () =>
    import("@/components/SnatchHowToSheet").then((m) => m.SnatchHowToSheet),
  { ssr: false }
);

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
  /** Elo before/after this match — small auto toast modal when both set. */
  ratingBefore?: number;
  ratingAfter?: number;
  /** Mid-match life-death forfeit messaging. */
  endReason?: "life_death";
  lifeDeathSide?: "you" | "opp";
  /**
   * Dev/preview: play Chronos absorb without permanent life / Best economy change.
   * Chip still pulses + brief count-up, then reverts.
   */
  preview?: boolean;
  onContinue: () => void;
  onReturnLobby: () => void;
};

type Point = { x: number; y: number };

type ChronosPhase =
  | "idle"
  | "lift"
  | "merge"
  | "core"
  | "fly"
  | "land"
  | "done";

type CloneRect = {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
};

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

function measurePhoneRect(el: HTMLElement): CloneRect {
  const r = el.getBoundingClientRect();
  const p = toPhonePoint(r.left, r.top);
  return {
    x: p.x,
    y: p.y,
    w: r.width,
    h: r.height,
    text: (el.textContent ?? "").trim(),
  };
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
  ratingBefore,
  ratingAfter,
  endReason,
  lifeDeathSide,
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
  const [pureClone, setPureClone] = useState<CloneRect | null>(null);
  const [bonusClone, setBonusClone] = useState<CloneRect | null>(null);
  const [valuesHidden, setValuesHidden] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [chipTarget, setChipTarget] = useState<Point | null>(null);
  const [floatTotal, setFloatTotal] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [slots, setSlots] = useState<BestSnatchEntry[]>([]);
  const [ratingToast, setRatingToast] = useState(false);
  const finalizedRef = useRef(false);
  const startedRef = useRef(false);
  const creditedRef = useRef(false);
  const previewSnapRef = useRef<number | null>(null);
  const pureValRef = useRef<HTMLSpanElement>(null);
  const bonusValRef = useRef<HTMLSpanElement>(null);

  const showRatingChange =
    typeof ratingBefore === "number" &&
    typeof ratingAfter === "number" &&
    Number.isFinite(ratingBefore) &&
    Number.isFinite(ratingAfter) &&
    !preview;

  useEffect(() => {
    if (!showRatingChange) return;
    setRatingToast(true);
    const id = window.setTimeout(() => setRatingToast(false), 4200);
    return () => window.clearTimeout(id);
  }, [showRatingChange, ratingBefore, ratingAfter]);

  const totalPayout = baseVictory + bankBonus;
  const totalLabel = `+${formatDurationSeconds(totalPayout, locale)}`;
  const center = stageCenter();

  const finalizeLife = useCallback(() => {
    if (finalizedRef.current) return;
    finalizedRef.current = true;
    if (preview) {
      const snap = previewSnapRef.current;
      if (snap != null) {
        life.syncFromServer({
          remainingTimeT: Math.max(0, Math.floor(snap)),
          ...(life.mode ? { mode: life.mode } : {}),
        });
      }
    } else {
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
      if (outcome === "win" && !finalizedRef.current) {
        if (preview) {
          const snap = previewSnapRef.current;
          if (snap != null) {
            life.syncFromServer({
              remainingTimeT: Math.max(0, Math.floor(snap)),
              ...(life.mode ? { mode: life.mode } : {}),
            });
          }
        } else {
          life.syncFromServer({
            remainingTimeT: Math.max(0, Math.floor(remainingTimeT)),
            ...(life.mode ? { mode: life.mode } : {}),
          });
        }
        finalizedRef.current = true;
      }
    };
  }, [life, outcome, remainingTimeT, preview]);

  // —— Chronos: clone visible reward values → merge → suck into 残り ——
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
      // Let reward rows paint, then clone the actual value nodes.
      await wait(420);
      if (cancelled) return;

      const pureEl = pureValRef.current;
      const bonusEl = bonusValRef.current;
      if (!(pureEl instanceof HTMLElement) || !(bonusEl instanceof HTMLElement)) {
        // Fallback: still credit without motion if DOM missing.
        if (!creditedRef.current && totalPayout > 0) {
          creditedRef.current = true;
          if (!preview) life.adjustLifeSeconds(totalPayout);
        }
        finalizeLife();
        return;
      }

      const pure = measurePhoneRect(pureEl);
      const bonus = measurePhoneRect(bonusEl);
      setPureClone(pure);
      setBonusClone(bonus);
      setValuesHidden(true); // hide sources — clones are the only visible values
      setChrono("lift");
      await wait(280);
      if (cancelled) return;

      setChrono("merge");
      playGameSfx("chronosMerge");
      await wait(480);
      if (cancelled) return;

      setChrono("core");
      await wait(320);
      if (cancelled) return;

      const target = lifeChipPhoneCenter() ?? { x: center.x, y: 56 };
      setChipTarget(target);
      setChrono("fly");
      playGameSfx("chronosSuck");
      await wait(620);
      if (cancelled) return;

      setChrono("land");
      if (!creditedRef.current && totalPayout > 0) {
        creditedRef.current = true;
        if (preview) {
          previewSnapRef.current = Math.floor(life.remainingTimeT);
        }
        life.adjustLifeSeconds(totalPayout);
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

  const lifeDeathNote =
    endReason === "life_death"
      ? lifeDeathSide === "you"
        ? t("snatchLifeDeathYouRetired")
        : t("snatchLifeDeathOppRetired")
      : null;

  const subtitle =
    lifeDeathNote ??
    (outcome === "win"
      ? null
      : outcome === "lose"
        ? t("snatchLose", {
            stake: formatDurationSeconds(stakeT, locale),
          })
        : t("snatchDraw"));

  const showFx =
    outcome === "win" &&
    pureClone != null &&
    bonusClone != null &&
    chrono !== "idle" &&
    chrono !== "done";

  const showPair = chrono === "lift" || chrono === "merge";
  const showCore =
    chrono === "core" || chrono === "fly" || chrono === "land";
  const mergePoint = {
    x: (pureClone && bonusClone
      ? (pureClone.x + pureClone.w / 2 + bonusClone.x + bonusClone.w / 2) / 2
      : center.x),
    y: (pureClone && bonusClone
      ? (pureClone.y + pureClone.h / 2 + bonusClone.y + bonusClone.h / 2) / 2
      : center.y),
  };
  const corePos =
    chrono === "fly" || chrono === "land"
      ? chipTarget ?? { x: center.x, y: 56 }
      : mergePoint;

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

        {oppName ? (
          <div className="mt-2 flex items-center justify-end gap-1">
            <span className="truncate text-[12px] font-semibold text-[color:var(--ink)]/80">
              {oppName}
            </span>
            <PlayerModMenu id={`snatch:${oppName}`} name={oppName} />
          </div>
        ) : null}

        {outcome === "win" ? (
          <div className="mt-4 space-y-2">
            <div className="relative min-h-[5.5rem] space-y-2">
              {/* Real reward rows stay mounted — value nodes are cloned for flight. */}
              <div
                className={`space-y-2 transition-opacity duration-200 ${
                  chrono === "done" || absorbDone ? "opacity-100" : ""
                }`}
              >
                <div className="flex items-baseline justify-between gap-3 border border-cyan-400/40 bg-cyan-400/10 px-3 py-2.5">
                  <span className="text-[12px] font-semibold text-[color:var(--ink)]">
                    {t("snatchPureWin")}
                    <span className="ml-1 text-[color:var(--haze)]">×1.5</span>
                  </span>
                  <span
                    ref={pureValRef}
                    data-chronos-value="pure"
                    className={`font-mono text-lg font-semibold tabular-nums text-emerald-300 ${
                      valuesHidden && !absorbDone ? "opacity-0" : ""
                    }`}
                  >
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
                  <span
                    ref={bonusValRef}
                    data-chronos-value="bonus"
                    className={`font-mono text-lg font-semibold tabular-nums text-cyan-300 ${
                      valuesHidden && !absorbDone ? "opacity-0" : ""
                    }`}
                  >
                    +{formatDurationSeconds(bankBonus, locale)}
                  </span>
                </div>
              </div>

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

        {outcome === "win" && visiblePlayFlex()?.id === "first_win" && readSnatchStats().wins === 1 ? (
          <p className="mt-3 text-center text-[13px] font-semibold text-[color:var(--accent)]">
            {t("loopFlexToastWin")}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => {
            const highlight = pickHighlightRound(rounds);
            const outcomeLabel =
              outcome === "win"
                ? t("snatchOutcomeWinTitle")
                : outcome === "lose"
                  ? t("snatchOutcomeLoseTitle")
                  : t("snatchOutcomeDrawTitle");
            const text = t("bestShareBody", {
              you: youName,
              opp: oppName,
              score: `${winsYou}–${winsOpp}`,
              outcome: outcomeLabel,
              stake: formatDurationSeconds(stakeT, locale),
              n: highlight?.round ?? rounds.length,
              handYou: highlight ? String(highlight.commitYou) : "—",
              handOpp: highlight ? String(highlight.commitOpp) : "—",
            });
            void sharePlainText(text).then((result) => {
              setFlash(
                result === "fail"
                  ? t("bestReplayShareFail")
                  : t("bestReplayShared")
              );
            });
          }}
          className="btn-steel mt-3 min-h-11 w-full text-[13px] font-semibold"
        >
          {t("bestReplayShare")}
        </button>
        <button
          type="button"
          onClick={() => {
            finalizeLife();
            onContinue();
          }}
          className="btn-primary mt-2 min-h-12 w-full"
        >
          {(() => {
            const st = readSnatchStats();
            const key = snatchRematchCtaKey(st);
            return key === "loopDailyStreak"
              ? t(key, { n: st.winStreak })
              : t(key);
          })()}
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
        <button
          type="button"
          onClick={() => {
            unlockGameAudio();
            playGameSfx("uiSoft");
            setHowToOpen(true);
          }}
          className="mt-2 min-h-10 w-full text-[12px] font-bold tracking-wide text-[color:var(--accent)]"
        >
          {t("snatchHowToOpen")}
        </button>
      </motion.div>

      <SnatchHowToSheet open={howToOpen} onClose={() => setHowToOpen(false)} />

      {/* —— Chronos: flying clones of the real value nodes only —— */}
      <AnimatePresence>
        {showFx ? (
          <motion.div
            key="chronos-layer"
            className="pointer-events-none fixed inset-0 z-[96]"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            {showPair && pureClone && bonusClone ? (
              <>
                <motion.span
                  initial={{
                    left: pureClone.x,
                    top: pureClone.y,
                    opacity: 1,
                    scale: 1,
                  }}
                  animate={{
                    left:
                      chrono === "merge"
                        ? mergePoint.x - pureClone.w / 2
                        : pureClone.x,
                    top:
                      chrono === "merge"
                        ? mergePoint.y - pureClone.h / 2
                        : pureClone.y,
                    scale: chrono === "merge" ? 0.88 : 1.04,
                    opacity: 1,
                  }}
                  transition={{ duration: chrono === "merge" ? 0.45 : 0.22 }}
                  className="absolute whitespace-nowrap font-mono text-lg font-semibold tabular-nums text-emerald-300 drop-shadow-[0_0_12px_rgba(52,211,153,0.65)]"
                  style={{ width: pureClone.w, height: pureClone.h }}
                >
                  {pureClone.text}
                </motion.span>
                <motion.span
                  initial={{
                    left: bonusClone.x,
                    top: bonusClone.y,
                    opacity: 1,
                    scale: 1,
                  }}
                  animate={{
                    left:
                      chrono === "merge"
                        ? mergePoint.x - bonusClone.w / 2
                        : bonusClone.x,
                    top:
                      chrono === "merge"
                        ? mergePoint.y - bonusClone.h / 2
                        : bonusClone.y,
                    scale: chrono === "merge" ? 0.88 : 1.04,
                    opacity: 1,
                  }}
                  transition={{
                    duration: chrono === "merge" ? 0.45 : 0.22,
                    delay: 0.03,
                  }}
                  className="absolute whitespace-nowrap font-mono text-lg font-semibold tabular-nums text-cyan-300 drop-shadow-[0_0_12px_rgba(34,211,238,0.65)]"
                  style={{ width: bonusClone.w, height: bonusClone.h }}
                >
                  {bonusClone.text}
                </motion.span>
              </>
            ) : null}

            {showCore ? (
              <motion.div
                initial={false}
                animate={{
                  left: corePos.x,
                  top: corePos.y,
                  scale:
                    chrono === "fly"
                      ? [1, 0.72, 0.4]
                      : chrono === "land"
                        ? 0.15
                        : 1.08,
                  opacity: chrono === "land" ? 0 : 1,
                }}
                transition={
                  chrono === "fly"
                    ? { duration: 0.62, ease: EASE_IN_EXPO }
                    : { duration: 0.22 }
                }
                className="absolute -translate-x-1/2 -translate-y-1/2"
              >
                {chrono === "core" ? (
                  <span
                    aria-hidden
                    className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(165,243,252,0.5),rgba(52,211,153,0.12),transparent_70%)]"
                  />
                ) : null}
                {chrono === "fly" ? (
                  <span
                    aria-hidden
                    className="absolute left-1/2 top-1/2 h-16 w-2 -translate-x-1/2 -translate-y-full bg-gradient-to-t from-cyan-300/80 to-transparent blur-[1px]"
                  />
                ) : null}
                <span className="relative flex min-w-[4.5rem] items-center justify-center border border-cyan-200 bg-[linear-gradient(135deg,rgba(34,211,238,0.35),rgba(52,211,153,0.4))] px-3 py-2 font-mono text-base font-bold tabular-nums text-white shadow-[0_0_32px_rgba(34,211,238,0.65)]">
                  {totalLabel}
                </span>
              </motion.div>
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
                {totalLabel}
              </motion.p>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Rating-change modal — large delta first, then before→after */}
      <AnimatePresence>
        {ratingToast && showRatingChange ? (
          <motion.div
            key="rating-toast"
            initial={{ opacity: 0, y: 16, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={springSoft}
            className="pointer-events-none absolute inset-x-3 bottom-[4.75rem] z-[95] flex justify-center"
            role="status"
            aria-live="polite"
          >
            <div className="w-full max-w-[300px] border border-[color:var(--accent)]/55 bg-[color:var(--surface-strong)] px-4 py-4 shadow-[0_14px_36px_rgba(0,0,0,0.5)]">
              <p className="text-[11px] font-bold tracking-[0.14em] text-[color:var(--accent)]">
                {t("snatchRatingChangeTitle")}
              </p>
              <p
                className={`mt-2 font-display text-4xl tabular-nums leading-none ${
                  (ratingAfter! - ratingBefore!) > 0
                    ? "text-[color:var(--gain)]"
                    : (ratingAfter! - ratingBefore!) < 0
                      ? "text-[color:var(--danger)]"
                      : "text-[color:var(--muted)]"
                }`}
              >
                {t("snatchRatingChangeDelta", {
                  signed:
                    (ratingAfter! - ratingBefore!) > 0
                      ? `+${ratingAfter! - ratingBefore!}`
                      : String(ratingAfter! - ratingBefore!),
                })}
              </p>
              <p className="mt-2 font-mono text-[13px] tabular-nums text-[color:var(--ink)]">
                {t("snatchRatingDelta", {
                  before: ratingBefore!,
                  after: ratingAfter!,
                })}
              </p>
            </div>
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
