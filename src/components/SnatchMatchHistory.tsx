"use client";

import { Sparkline } from "@/components/Sparkline";
import { useI18n } from "@/components/I18nProvider";
import {
  SNATCH_MATCH_HISTORY_SHOW,
  snatchRatingSeries,
  type SnatchMatchHistoryEntry,
} from "@/lib/snatchMatchHistory";

const OUTCOME_KEY = {
  win: "snatchHistoryWin",
  lose: "snatchHistoryLose",
  draw: "snatchHistoryDraw",
} as const;

const OUTCOME_TONE = {
  win: "text-[color:var(--accent)]",
  lose: "text-[color:var(--danger)]",
  draw: "text-[color:var(--fog)]",
} as const;

export function SnatchMatchHistory({
  entries,
}: {
  entries: SnatchMatchHistoryEntry[];
}) {
  const { t } = useI18n();
  const shown = entries.slice(0, SNATCH_MATCH_HISTORY_SHOW);
  if (shown.length === 0) return null;

  const series = snatchRatingSeries(shown);
  const first = series[0] ?? 0;
  const last = series[series.length - 1] ?? first;
  const up = last >= first;

  return (
    <section
      className="flex min-h-0 items-stretch gap-3"
      aria-label={t("snatchHistoryTitle")}
    >
      <ol className="max-h-[7.5rem] min-w-0 flex-1 space-y-0.5 overflow-y-auto">
        {shown.map((row) => (
          <li
            key={row.id}
            className="flex items-baseline justify-between gap-3 font-mono text-[12px] tabular-nums leading-5"
          >
            <span className={`font-bold tracking-wide ${OUTCOME_TONE[row.outcome]}`}>
              {t(OUTCOME_KEY[row.outcome])}
            </span>
            <span className="text-[color:var(--ink)]">{row.ratingAfter}</span>
          </li>
        ))}
      </ol>
      <div
        className={`flex w-[5.75rem] shrink-0 flex-col justify-center ${
          up
            ? "text-[color:var(--accent)]"
            : "text-[color:var(--danger)]"
        }`}
      >
        <Sparkline
          values={series}
          width={92}
          height={48}
          className="block"
          ariaLabel={t("snatchHistoryChart")}
        />
      </div>
    </section>
  );
}
