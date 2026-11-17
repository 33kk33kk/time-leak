"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useI18n } from "@/components/I18nProvider";
import {
  listBestSnatch,
  pickHighlightRound,
  sharePlainText,
} from "@/lib/bestSnatch";
import {
  dismissOnboard,
  lastSevenDayKeys,
  markOnboardStep,
  onboardComplete,
  readDailyStamps,
  readOnboard,
  recordDailyStamp,
  type OnboardState,
} from "@/lib/hitGame";
import { formatDurationSeconds } from "@/lib/formatDuration";
import {
  isFirstSession,
  snatchPlayedToday,
  type PlayFlexState,
} from "@/lib/playLoop";
import type { SnatchStats } from "@/lib/playerStats";
import { emitTabReset } from "@/lib/tabReset";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";

export type HitGameHomeProps = {
  snatch: SnatchStats;
  playFlex: PlayFlexState;
  youName: string;
  children?: ReactNode;
};

export function HitGameHome({
  snatch,
  playFlex,
  youName,
  children,
}: HitGameHomeProps) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [onboard, setOnboard] = useState<OnboardState>({
    dismissed: true,
    life: false,
    territory: false,
  });
  const [stamps, setStamps] = useState<string[]>([]);
  const [lifeOpen, setLifeOpen] = useState(false);
  const [shareFlash, setShareFlash] = useState<string | null>(null);

  useEffect(() => {
    setOnboard(readOnboard());
    if (snatchPlayedToday(snatch)) {
      setStamps(recordDailyStamp());
    } else {
      setStamps(readDailyStamps());
    }
  }, [snatch]);

  const snatchDone = snatch.wins + snatch.losses + snatch.draws > 0;
  const showOnboard =
    isFirstSession() &&
    !onboard.dismissed &&
    !onboardComplete(onboard, snatch);
  const week = lastSevenDayKeys();
  const best = open ? listBestSnatch()[0] ?? null : null;

  const flexSlots = useMemo(
    () =>
      [
        {
          id: "challenger" as const,
          on: playFlex.challenger,
          nameKey: "loopFlexChallenger" as const,
        },
        {
          id: "first_win" as const,
          on: playFlex.firstWin,
          nameKey: "loopFlexFirstWin" as const,
        },
        {
          id: "foothold" as const,
          on: playFlex.foothold,
          nameKey: "loopFlexFoothold" as const,
        },
      ] as const,
    [playFlex]
  );

  async function shareBest() {
    if (!best) return;
    unlockGameAudio();
    const highlight = pickHighlightRound(best.rounds);
    const outcomeLabel =
      best.outcome === "win"
        ? t("snatchOutcomeWinTitle")
        : best.outcome === "lose"
          ? t("snatchOutcomeLoseTitle")
          : t("snatchOutcomeDrawTitle");
    const text = t("bestShareBody", {
      you: best.youName,
      opp: best.oppName,
      score: `${best.winsYou}–${best.winsOpp}`,
      outcome: outcomeLabel,
      stake: formatDurationSeconds(best.stakeT, locale),
      n: highlight?.round ?? best.rounds.length,
      handYou: highlight ? String(highlight.commitYou) : "—",
      handOpp: highlight ? String(highlight.commitOpp) : "—",
    });
    const result = await sharePlainText(text);
    setShareFlash(
      result === "fail" ? t("bestReplayShareFail") : t("bestReplayShared")
    );
  }

  const heatOutcome =
    snatch.lastOutcome === "win"
      ? t("snatchOutcomeWinTitle")
      : snatch.lastOutcome === "lose"
        ? t("snatchOutcomeLoseTitle")
        : snatch.lastOutcome === "draw"
          ? t("snatchOutcomeDrawTitle")
          : null;

  return (
    <section className="tl-card mt-3 overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          unlockGameAudio();
          playGameSfx("uiSoft");
          setOpen((v) => !v);
        }}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
      >
        <span className="text-[13px] font-semibold text-[color:var(--ink)]">
          {t("hitMore")}
        </span>
        <span className="text-[12px] font-semibold text-[color:var(--accent)]">
          {open ? t("hitMoreHide") : t("hitMoreOpen")}
        </span>
      </button>

      {open ? (
        <div className="space-y-3 border-t border-[color:var(--line)] px-3.5 py-3">
          {showOnboard ? (
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="eyebrow text-[color:var(--accent)]">
                    {t("hitOnboardTitle")}
                  </p>
                  <p className="mt-1 text-[13px] font-semibold text-[color:var(--ink)]">
                    {t("hitOnboardLead")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOnboard(dismissOnboard())}
                  className="shrink-0 text-[11px] font-semibold text-[color:var(--ink)]/70 underline-offset-2 hover:underline"
                >
                  {t("hitOnboardSkip")}
                </button>
              </div>
              <ul className="mt-2 space-y-1.5">
                {(
                  [
                    {
                      id: "snatch" as const,
                      done: snatchDone,
                      title: t("hitOnboardSnatch"),
                      hint: t("hitOnboardSnatchHint"),
                      href: "/snatch",
                      tab: "snatch" as const,
                    },
                    {
                      id: "territory" as const,
                      done: onboard.territory,
                      title: t("hitOnboardMap"),
                      hint: t("hitOnboardMapHint"),
                      href: "/territory",
                      tab: "territory" as const,
                    },
                    {
                      id: "life" as const,
                      done: onboard.life,
                      title: t("hitOnboardLife"),
                      hint: t("hitOnboardLifeHint"),
                      href: null,
                      tab: null,
                    },
                  ] as const
                ).map((step) => (
                  <li
                    key={step.id}
                    className="flex items-center gap-2 bg-[color:var(--bg-1)] px-2.5 py-2"
                  >
                    <span
                      className={`shrink-0 font-mono text-[12px] font-bold ${
                        step.done
                          ? "text-[color:var(--gain)]"
                          : "text-[color:var(--haze)]"
                      }`}
                    >
                      {step.done ? "●" : "○"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-[color:var(--ink)]">
                        {step.title}
                      </span>
                      <span className="block text-[11px] text-[color:var(--ink)]/70">
                        {step.hint}
                      </span>
                    </span>
                    {step.done ? (
                      <span className="shrink-0 text-[11px] font-semibold text-[color:var(--gain)]">
                        {t("hitOnboardDone")}
                      </span>
                    ) : step.href && step.tab ? (
                      <Link
                        href={step.href}
                        prefetch={false}
                        onClick={() => {
                          unlockGameAudio();
                          playGameSfx("tabSwitch");
                          emitTabReset(step.tab);
                        }}
                        className="btn-primary shrink-0 min-h-10 px-3 text-[12px]"
                      >
                        {t("hitOnboardGo")}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          unlockGameAudio();
                          playGameSfx("uiSoft");
                          setLifeOpen(true);
                          setOnboard(markOnboardStep("life"));
                        }}
                        className="btn-primary shrink-0 min-h-10 px-3 text-[12px]"
                      >
                        {t("hitOnboardGo")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {lifeOpen ? (
                <p className="mt-2 text-[12px] leading-relaxed text-[color:var(--ink)]/80">
                  {t("hitResourceLife")}
                </p>
              ) : null}
            </div>
          ) : null}

          <div>
            <p className="eyebrow text-[color:var(--accent)]">
              {t("hitStampTitle")}
            </p>
            <div className="mt-2 flex justify-between gap-1">
              {week.map((key) => {
                const lit = stamps.includes(key);
                const today = key === week[week.length - 1];
                return (
                  <span
                    key={key}
                    className={`flex h-7 flex-1 items-center justify-center font-mono text-[11px] font-bold ${
                      lit
                        ? "bg-[color:var(--accent)] text-[color:var(--death-ink)]"
                        : "bg-[color:var(--bg-1)] text-[color:var(--haze)]"
                    }`}
                    title={key}
                  >
                    {today ? (lit ? "●" : "○") : lit ? "●" : "·"}
                  </span>
                );
              })}
            </div>
            <p className="mt-1.5 text-[12px] font-semibold text-[color:var(--ink)]/80">
              {snatchPlayedToday(snatch)
                ? t("hitStampDone")
                : t("hitStampEmpty")}
            </p>
          </div>

          <div>
            <p className="eyebrow text-[color:var(--accent)]">
              {t("hitHeatTitle")}
            </p>
            {heatOutcome && snatch.lastOppName ? (
              <>
                <p className="mt-1 text-[13px] font-semibold text-[color:var(--ink)]">
                  {t("hitHeatLine", {
                    you: youName,
                    score: `${snatch.wins}–${snatch.losses}`,
                    opp: snatch.lastOppName,
                    outcome: heatOutcome,
                  })}
                </p>
                {best ? (
                  <button
                    type="button"
                    onClick={() => void shareBest()}
                    className="btn-steel mt-2 min-h-11 w-full text-[13px] font-semibold"
                  >
                    {t("hitHeatShare")}
                  </button>
                ) : null}
                {shareFlash ? (
                  <p className="mt-1 text-center text-[12px] font-semibold text-[color:var(--gain)]">
                    {shareFlash}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="mt-1 text-[13px] text-[color:var(--ink)]/80">
                {t("hitHeatEmpty")}
              </p>
            )}
          </div>

          <div>
            <p className="eyebrow text-[color:var(--accent)]">
              {t("hitCollectTitle")}
            </p>
            <ul className="mt-2 grid grid-cols-3 gap-1.5">
              {flexSlots.map((slot) => (
                <li
                  key={slot.id}
                  className={`px-2 py-2 text-center ${
                    slot.on
                      ? "bg-[color:var(--accent)]/20"
                      : "bg-[color:var(--bg-1)]"
                  }`}
                >
                  <p
                    className={`text-[12px] font-bold ${
                      slot.on
                        ? "text-[color:var(--ink)]"
                        : "text-[color:var(--haze)]"
                    }`}
                  >
                    {t(slot.nameKey)}
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-[color:var(--ink)]/65">
                    {slot.on ? t("hitOnboardDone") : t("hitCollectLocked")}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          {children}
        </div>
      ) : null}
    </section>
  );
}

export default HitGameHome;
