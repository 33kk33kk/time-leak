"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useI18n } from "@/components/I18nProvider";
import {
  listBestSnatch,
  pickHighlightRound,
  sharePlainText,
} from "@/lib/bestSnatch";
import { lastSevenDayKeys, readDailyStamps, recordDailyStamp } from "@/lib/hitGame";
import {
  DAILY_QUESTS_EVENT,
  DAILY_QUEST_BONUS,
  DAILY_QUEST_REWARDS,
  applyQuestLife,
  dailyQuestDoneCount,
  readDailyQuests,
  syncSnatchDailyQuest,
  type DailyQuestReward,
  type DailyQuestState,
} from "@/lib/dailyQuests";
import { useLife } from "@/components/LifeProvider";
import type { InventoryItemId } from "@/lib/inventory";
import type { Locale, MessageKey } from "@/lib/i18n/messages";
import { formatDurationSeconds } from "@/lib/formatDuration";
import { snatchPlayedToday, type PlayFlexState } from "@/lib/playLoop";
import type { SnatchStats } from "@/lib/playerStats";
import { emitTabReset } from "@/lib/tabReset";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import {
  FIRST_QUESTS_EVENT,
  firstQuestsPending,
  readFirstQuests,
  type FirstQuestState,
} from "@/lib/firstQuests";

const ITEM_NAME: Record<InventoryItemId, MessageKey> = {
  loss_insurance_30: "itemLossInsurance",
  abyss_stake_90: "itemAbyssStake",
  dividend_cap_extend: "itemCapExtend",
  dividend_boost: "itemDivBoost",
  future_eye: "itemFutureEye",
  time_pact: "itemTimePact",
};

function rewardLabel(
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  locale: Locale,
  reward: DailyQuestReward
): string {
  if (reward.kind === "life") {
    return t("questRewardLife", {
      amount: formatDurationSeconds(reward.seconds, locale, { signed: true }),
    });
  }
  return t("questRewardItem", {
    item: t(ITEM_NAME[reward.itemId]),
    amount: reward.amount,
  });
}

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
  const life = useLife();
  const [open, setOpen] = useState(false);
  const [stamps, setStamps] = useState<string[]>([]);
  const [shareFlash, setShareFlash] = useState<string | null>(null);
  const [quests, setQuests] = useState<DailyQuestState>(() =>
    readDailyQuests()
  );
  const [first, setFirst] = useState<FirstQuestState>(() => readFirstQuests());

  useEffect(() => {
    if (snatchPlayedToday(snatch)) {
      setStamps(recordDailyStamp());
    } else {
      setStamps(readDailyStamps());
    }
    const reward = syncSnatchDailyQuest(snatch);
    applyQuestLife(reward, life.adjustLifeSeconds);
    setQuests(readDailyQuests());
  }, [snatch, life.adjustLifeSeconds]);

  useEffect(() => {
    const sync = () => setQuests(readDailyQuests());
    window.addEventListener(DAILY_QUESTS_EVENT, sync);
    return () => window.removeEventListener(DAILY_QUESTS_EVENT, sync);
  }, []);

  useEffect(() => {
    const sync = () => setFirst(readFirstQuests());
    window.addEventListener(FIRST_QUESTS_EVENT, sync);
    return () => window.removeEventListener(FIRST_QUESTS_EVENT, sync);
  }, []);

  const week = lastSevenDayKeys();
  const questDone = dailyQuestDoneCount(quests);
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
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-[color:var(--ink)]">
            {t("hitMore")}
          </span>
          <span className="mt-0.5 block text-[11px] font-semibold text-[color:var(--ink)]/60">
            {t("questTitle")} {t("questProgress", { n: questDone, total: 3 })}
          </span>
        </span>
        <span className="text-[12px] font-semibold text-[color:var(--accent)]">
          {open ? t("hitMoreHide") : t("hitMoreOpen")}
        </span>
      </button>

      {open ? (
        <div className="space-y-3 border-t border-[color:var(--line)] px-3.5 py-3">
          {firstQuestsPending(first) ? (
            <div data-first-quests>
              <p className="eyebrow text-[color:var(--accent)]">
                {t("firstQuestTitle")}
              </p>
              <p className="mt-1 text-[13px] font-semibold text-[color:var(--ink)]">
                {t("firstQuestLead")}
              </p>
              <ul className="mt-2 space-y-1.5">
                {(
                  [
                    {
                      id: "snatch" as const,
                      title: t("firstQuestSnatch"),
                      hint: t("firstQuestSnatchHint"),
                      href: "/snatch",
                      tab: "snatch" as const,
                    },
                    {
                      id: "invest" as const,
                      title: t("firstQuestInvest"),
                      hint: t("firstQuestInvestHint"),
                      href: "/invest",
                      tab: "invest" as const,
                    },
                    {
                      id: "territory" as const,
                      title: t("firstQuestLand"),
                      hint: t("firstQuestLandHint"),
                      href: "/territory",
                      tab: "territory" as const,
                    },
                  ] as const
                ).map((row) => {
                  const done = first.done[row.id];
                  return (
                    <li
                      key={row.id}
                      className="flex items-center gap-2 bg-[color:var(--bg-1)] px-2.5 py-2"
                    >
                      <span
                        className={`shrink-0 font-mono text-[12px] font-bold ${
                          done
                            ? "text-[color:var(--gain)]"
                            : "text-[color:var(--haze)]"
                        }`}
                      >
                        {done ? "●" : "○"}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-[color:var(--ink)]">
                          {row.title}
                        </span>
                        <span className="block text-[11px] text-[color:var(--ink)]/70">
                          {row.hint}
                        </span>
                      </span>
                      {done ? (
                        <span className="shrink-0 text-[11px] font-semibold text-[color:var(--gain)]">
                          {t("questDone")}
                        </span>
                      ) : (
                        <Link
                          href={row.href}
                          prefetch={false}
                          onClick={() => {
                            unlockGameAudio();
                            playGameSfx("tabSwitch");
                            emitTabReset(row.tab);
                          }}
                          className="btn-primary shrink-0 min-h-10 px-3 text-[12px]"
                        >
                          {t("questGo")}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <div data-daily-quests>
            <p className="eyebrow text-[color:var(--accent)]">
              {t("questTitle")}
            </p>
            <p className="mt-1 text-[13px] font-semibold text-[color:var(--ink)]">
              {t("questLead")}
            </p>
            <ul className="mt-2 space-y-1.5">
              {(
                [
                  {
                    id: "snatch" as const,
                    title: t("questSnatch"),
                    hint: t("questSnatchHint"),
                    href: "/snatch",
                    tab: "snatch" as const,
                  },
                  {
                    id: "invest" as const,
                    title: t("questInvest"),
                    hint: t("questInvestHint"),
                    href: "/invest",
                    tab: "invest" as const,
                  },
                  {
                    id: "territory" as const,
                    title: t("questTerritory"),
                    hint: t("questTerritoryHint"),
                    href: "/territory",
                    tab: "territory" as const,
                  },
                ] as const
              ).map((row) => {
                const done = quests.done[row.id];
                return (
                  <li
                    key={row.id}
                    className="flex items-center gap-2 bg-[color:var(--bg-1)] px-2.5 py-2"
                  >
                    <span
                      className={`shrink-0 font-mono text-[12px] font-bold ${
                        done
                          ? "text-[color:var(--gain)]"
                          : "text-[color:var(--haze)]"
                      }`}
                    >
                      {done ? "●" : "○"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-[color:var(--ink)]">
                        {row.title}
                      </span>
                      <span className="block text-[11px] text-[color:var(--ink)]/70">
                        {row.hint}
                      </span>
                      <span className="mt-0.5 block text-[10px] font-semibold text-[color:var(--accent)]">
                        {rewardLabel(t, locale, DAILY_QUEST_REWARDS[row.id])}
                      </span>
                    </span>
                    {done ? (
                      <span className="shrink-0 text-[11px] font-semibold text-[color:var(--gain)]">
                        {t("questDone")}
                      </span>
                    ) : (
                      <Link
                        href={row.href}
                        prefetch={false}
                        onClick={() => {
                          unlockGameAudio();
                          playGameSfx("tabSwitch");
                          emitTabReset(row.tab);
                        }}
                        className="btn-primary shrink-0 min-h-10 px-3 text-[12px]"
                      >
                        {t("questGo")}
                      </Link>
                    )}
                  </li>
                );
              })}
              <li className="flex items-center gap-2 bg-[color:var(--bg-1)] px-2.5 py-2">
                <span
                  className={`shrink-0 font-mono text-[12px] font-bold ${
                    quests.bonusClaimed
                      ? "text-[color:var(--gain)]"
                      : "text-[color:var(--haze)]"
                  }`}
                >
                  {quests.bonusClaimed ? "●" : "○"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-[color:var(--ink)]">
                    {t("questBonus")}
                  </span>
                  <span className="block text-[11px] text-[color:var(--ink)]/70">
                    {t("questBonusHint")}
                  </span>
                  <span className="mt-0.5 block text-[10px] font-semibold text-[color:var(--accent)]">
                    {rewardLabel(t, locale, DAILY_QUEST_BONUS)}
                  </span>
                </span>
                {quests.bonusClaimed ? (
                  <span className="shrink-0 text-[11px] font-semibold text-[color:var(--gain)]">
                    {t("questDone")}
                  </span>
                ) : null}
              </li>
            </ul>
          </div>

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
