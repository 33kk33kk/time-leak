"use client";

import { useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import {
  BEST_SNATCH_MAX,
  listBestSnatch,
  setBestSnatchPublic,
  type BestSnatchEntry,
} from "@/lib/bestSnatch";

export type BestSnatchPanelProps = {
  entries: BestSnatchEntry[];
  onChange: () => void;
};

export function BestSnatchPanel({ entries, onChange }: BestSnatchPanelProps) {
  const { t, locale } = useI18n();
  const [replay, setReplay] = useState<BestSnatchEntry | null>(null);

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
                <p className="text-[13px] font-semibold text-[color:var(--ink)]">
                  {e.outcome === "win"
                    ? t("snatchVictory")
                    : e.outcome === "lose"
                      ? t("snatchDefeat")
                      : t("snatchDrawTitle")}
                  <span className="ml-2 font-mono text-[11px] text-[color:var(--accent)]">
                    {formatDurationSeconds(e.deltaT, locale, { signed: true })}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => setReplay(e)}
                  className="min-h-8 border border-[color:var(--accent)] px-2 text-[11px] font-bold text-[color:var(--accent)]"
                >
                  {t("homeBestSnatchReplay")}
                </button>
              </div>
              <p className="mt-0.5 font-mono text-[10px] text-[color:var(--ink)]/80">
                {formatDurationSeconds(e.stakeT, locale)} · {e.winsYou}–
                {e.winsOpp}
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
        <div
          className="fixed inset-0 z-[75] flex items-end justify-center"
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            className="absolute inset-0 bg-black/55"
            aria-label="close"
            onClick={() => setReplay(null)}
          />
          <div className="relative z-[1] w-full max-w-[390px] border-t border-[color:var(--line)] bg-[color:var(--surface-strong)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4">
            <p className="font-display text-2xl text-[color:var(--ink)]">
              {t("homeBestSnatchReplay")}
            </p>
            <p className="mt-1 font-mono text-sm text-[color:var(--accent)]">
              {formatDurationSeconds(replay.deltaT, locale, { signed: true })} ·
              stake {formatDurationSeconds(replay.stakeT, locale)}
            </p>
            <ol className="mt-3 max-h-56 space-y-1 overflow-y-auto">
              {replay.rounds.map((r) => (
                <li
                  key={r.round}
                  className="flex justify-between border border-[color:var(--line)] px-2 py-1.5 font-mono text-[12px] text-[color:var(--ink)]"
                >
                  <span>R{r.round}</span>
                  <span>
                    {r.commitYou} vs {r.commitOpp}
                  </span>
                  <span
                    className={
                      r.result === "win"
                        ? "text-[color:var(--gain)]"
                        : r.result === "lose"
                          ? "text-[color:var(--danger)]"
                          : "text-[color:var(--ink)]"
                    }
                  >
                    {r.result}
                  </span>
                </li>
              ))}
              {replay.rounds.length === 0 ? (
                <li className="text-[12px] text-[color:var(--ink)]">
                  {replay.winsYou}–{replay.winsOpp} · bank {replay.bankYou}/
                  {replay.bankOpp}
                </li>
              ) : null}
            </ol>
            <button
              type="button"
              onClick={() => setReplay(null)}
              className="btn-primary mt-4 min-h-11 w-full"
            >
              OK
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function refreshBestSnatchList(): BestSnatchEntry[] {
  return listBestSnatch();
}

export default BestSnatchPanel;
