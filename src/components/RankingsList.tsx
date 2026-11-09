"use client";

import { useI18n } from "@/components/I18nProvider";
import type { RankingRow } from "@/lib/mockMarket";

export type RankingsListProps = {
  rankings: RankingRow[];
  highlightUserId?: string;
};

function formatT(n: number): string {
  return Math.floor(n).toLocaleString("en-US");
}

function changeLabel(change: number): string {
  if (change > 0) return `↑${change}`;
  if (change < 0) return `↓${Math.abs(change)}`;
  return "—";
}

export function RankingsList({ rankings, highlightUserId }: RankingsListProps) {
  const { t } = useI18n();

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
        return (
          <li
            key={`${row.rank}-${row.userId}`}
            className={`flex items-baseline justify-between gap-4 px-4 py-3 ${
              isYou
                ? "bg-[color:var(--accent)]/8 text-[color:var(--accent)]"
                : "text-[color:var(--ink)]"
            }`}
          >
            <div className="flex min-w-0 items-baseline gap-3">
              <span className="font-mono text-xs tabular-nums text-[color:var(--muted)]">
                #{row.rank}
              </span>
              <span className="truncate text-sm font-medium">
                {row.displayName}
                {isYou ? ` · ${t("rankingsYou")}` : ""}
              </span>
            </div>
            <div className="flex shrink-0 items-baseline gap-4 font-mono text-xs tabular-nums">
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
              <span>{formatT(row.totalAssetsT)} T</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default RankingsList;
