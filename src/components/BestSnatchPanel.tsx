"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import {
  BEST_SNATCH_MAX,
  listBestSnatch,
  setBestSnatchPublic,
  type BestSnatchEntry,
} from "@/lib/bestSnatch";
import { BestSnatchReplay } from "@/components/BestSnatchReplay";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";

export type BestSnatchPanelProps = {
  entries: BestSnatchEntry[];
  onChange: () => void;
};

export function BestSnatchPanel({ entries, onChange }: BestSnatchPanelProps) {
  const { t, locale } = useI18n();
  const [replay, setReplay] = useState<BestSnatchEntry | null>(null);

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
        <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--ink)]">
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
        <p className="mt-1.5 border border-[color:var(--line)] bg-[color:var(--surface)] px-2.5 py-2 text-[12px] text-[color:var(--ink)]">
          {t("homeBestSnatchEmpty")}
        </p>
      ) : (
        <ul className="mt-1.5 space-y-1.5">
          {entries.map((e) => (
            <li
              key={e.id}
              className="border border-[color:var(--line)] bg-[color:var(--surface)] px-2.5 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-[13px] font-semibold text-[color:var(--ink)]">
                  {e.youName}
                  <span className="mx-1 font-mono text-[10px] font-normal text-[color:var(--ink)]/50">
                    vs
                  </span>
                  {e.oppName}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    unlockGameAudio();
                    playGameSfx("uiSoft");
                    setReplay(e);
                  }}
                  className="min-h-8 shrink-0 border border-[color:var(--accent)] px-2 text-[11px] font-bold text-[color:var(--accent)]"
                >
                  {t("homeBestSnatchReplay")}
                </button>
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
              </p>
              <button
                type="button"
                onClick={() => {
                  setBestSnatchPublic(e.id, !e.isPublic);
                  onChange();
                }}
                className="mt-1 text-[10px] font-semibold text-[color:var(--ink)] underline-offset-2 hover:underline"
              >
                {e.isPublic
                  ? t("homeBestSnatchPublic")
                  : t("homeBestSnatchPrivate")}
              </button>
            </li>
          ))}
        </ul>
      )}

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
