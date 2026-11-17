"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import {
  BEST_SNATCH_MAX,
  listBestSnatch,
  setBestSnatchPublic,
  shareBestCard,
  verifyBestTape,
  type BestSnatchEntry,
} from "@/lib/bestSnatch";
import dynamic from "next/dynamic";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";

const BestSnatchReplay = dynamic(
  () =>
    import("@/components/BestSnatchReplay").then((m) => m.BestSnatchReplay),
  { ssr: false }
);

export type BestSnatchPanelProps = {
  entries: BestSnatchEntry[];
  onChange: () => void;
};

export function BestSnatchPanel({ entries, onChange }: BestSnatchPanelProps) {
  const { t, locale } = useI18n();
  const [replay, setReplay] = useState<BestSnatchEntry | null>(null);
  const [cardFlash, setCardFlash] = useState<string | null>(null);

  useEffect(() => {
    const onReset = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab && tab !== "home") return;
      setReplay(null);
    };
    window.addEventListener("time-leak:tab-reset", onReset);
    return () => window.removeEventListener("time-leak:tab-reset", onReset);
  }, []);

  return (
    <section className="mt-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="eyebrow">
          {t("homeBestSnatchTitle")}
        </p>
        <p className="font-mono text-[10px] text-[color:var(--accent)]">
          {t("homeBestSnatchSlots", {
            n: entries.length,
            max: BEST_SNATCH_MAX,
          })}
        </p>
      </div>

      {entries.length === 0 ? (
        <p className="tl-card mt-2 px-3 py-3 text-[13px] text-[color:var(--ink)]">
          {t("homeBestSnatchEmpty")}
        </p>
      ) : (
        <ul className="mt-1.5 space-y-1.5">
          {entries.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => {
                  unlockGameAudio();
                  playGameSfx("uiSoft");
                  setReplay(e);
                }}
                className="tl-card flex w-full flex-col px-3 py-2.5 text-left transition active:scale-[0.99]"
              >
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-[13px] font-semibold text-[color:var(--ink)]">
                  {e.youName}
                  <span className="mx-1 font-mono text-[10px] font-normal text-[color:var(--ink)]/50">
                    vs
                  </span>
                  {e.oppName}
                </p>
                <span className="btn-primary min-h-11 shrink-0 px-3 text-[12px]">
                  {t("homeBestSnatchReplay")}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] font-semibold text-[color:var(--ink)]">
                {e.outcome === "win"
                  ? t("snatchVictory")
                  : e.outcome === "lose"
                    ? t("snatchDefeat")
                    : t("snatchDrawTitle")}
                <span className="ml-2 font-mono text-[11px] font-normal text-[color:var(--accent)]">
                  {formatDurationSeconds(e.deltaT, locale, { signed: true })}
                </span>
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-[color:var(--ink)]/80">
                {formatDurationSeconds(e.stakeT, locale)} · {e.winsYou}–
                {e.winsOpp}
                {e.rounds.length > 0
                  ? ` · ${e.rounds.length}${t("bestReplayRoundsShort")}`
                  : ` · ${t("bestReplayEmptyTape")}`}
                {" · "}
                {verifyBestTape(e) ? t("tapeOk") : t("tapeBad")}
              </p>
              </button>
              <div className="mt-1 flex items-center gap-3 px-1">
              <button
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  setBestSnatchPublic(e.id, !e.isPublic);
                  onChange();
                }}
                className="text-[11px] font-semibold text-[color:var(--ink)] underline-offset-2 hover:underline"
              >
                {e.isPublic
                  ? t("homeBestSnatchPublic")
                  : t("homeBestSnatchPrivate")}
              </button>
              <button
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  const outcome =
                    e.outcome === "win"
                      ? t("snatchVictory")
                      : e.outcome === "lose"
                        ? t("snatchDefeat")
                        : t("snatchDrawTitle");
                  void shareBestCard({
                    you: e.youName,
                    opp: e.oppName,
                    score: `${e.winsYou}–${e.winsOpp}`,
                    outcome,
                    stake: formatDurationSeconds(e.stakeT, locale),
                  }).then((r) => {
                    setCardFlash(
                      r === "fail"
                        ? t("bestReplayShareFail")
                        : t("bestShareCardSaved")
                    );
                    window.setTimeout(() => setCardFlash(null), 2200);
                  });
                }}
                className="text-[11px] font-semibold text-[color:var(--accent)] underline-offset-2 hover:underline"
              >
                {t("bestShareCard")}
              </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {cardFlash ? (
        <p className="mt-1.5 text-center text-[12px] font-semibold text-[color:var(--gain)]">
          {cardFlash}
        </p>
      ) : null}

      {replay ? (
        <BestSnatchReplay entry={replay} onClose={() => setReplay(null)} />
      ) : null}
    </section>
  );
}

export function refreshBestSnatchList(): BestSnatchEntry[] {
  return listBestSnatch();
}

export default BestSnatchPanel;
