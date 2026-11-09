"use client";

import { useI18n } from "@/components/I18nProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import type { RankingRow } from "@/lib/mockMarket";

export type RankingsListProps = {
  rankings: RankingRow[];
  highlightUserId?: string;
  /** Overlay for the highlighted player (client prestige). */
  highlightTitle?: string | null;
  highlightWastedT?: number;
};

function changeLabel(change: number): string {
  if (change > 0) return `↑${change}`;
  if (change < 0) return `↓${Math.abs(change)}`;
  return "—";
}

export function RankingsList({
  rankings,
  highlightUserId,
  highlightTitle,
  highlightWastedT,
}: RankingsListProps) {
  const { t, locale } = useI18n();

  if (rankings.length === 0) {
    return (
      <p className="text-sm text-[color:var(--muted)]">{t("rankingsEmpty")}</p>
    );
  }

  return (
    <ol className="divide-y divide-[color:var(--line)] border border-[color:var(--line)] bg-[color:var(--surface)]">
      {rankings.map((row) => {
        const isYou =
          highlightUserId !== undefined && row.userId === highlightUserId;
        const title = isYou
          ? (highlightTitle ?? row.title)
          : row.title;
        const wasted = isYou
          ? (highlightWastedT ?? row.wastedT ?? 0)
          : (row.wastedT ?? 0);
        return (
          <li
            key={`${row.rank}-${row.userId}`}
            className={`flex items-start justify-between gap-3 px-3 py-3 ${
              isYou
                ? "bg-[color:var(--accent)]/8 text-[color:var(--accent)]"
                : "text-[color:var(--ink)]"
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-xs tabular-nums text-[color:var(--muted)]">
                  #{row.rank}
                </span>
                <span className="truncate text-sm font-medium">
                  {row.displayName}
                  {isYou ? ` · ${t("rankingsYou")}` : ""}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[color:var(--muted)]">
                {title ? title : t("prestigeNoTitle")}
                {wasted > 0
                  ? ` · ${t("rankingsWasted")} ${formatDurationSeconds(wasted, locale)}`
                  : ""}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5 font-mono text-xs tabular-nums">
              <span
                className={
                  row.rankChange > 0
                    ? "text-[color:var(--gain)]"
                    : row.rankChange < 0
                      ? "text-[color:var(--danger)]"
                      : "text-[color:var(--muted)]"
                }
              >
                {changeLabel(row.rankChange)}
              </span>
              <span>{formatDurationSeconds(row.totalAssetsT, locale)}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default RankingsList;
