"use client";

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
  if (rankings.length === 0) {
    return (
      <p className="text-sm text-stone-500">No rankings yet.</p>
    );
  }

  return (
    <ol className="divide-y divide-white/10 border-t border-white/10">
      {rankings.map((row) => {
        const isYou =
          highlightUserId !== undefined && row.userId === highlightUserId;
        return (
          <li
            key={`${row.rank}-${row.userId}`}
            className={`flex items-baseline justify-between gap-4 py-3 ${
              isYou ? "text-life" : "text-stone-300"
            }`}
          >
            <div className="flex min-w-0 items-baseline gap-3">
              <span className="font-mono text-xs tabular-nums text-stone-500">
                #{row.rank}
              </span>
              <span className="truncate text-sm">
                {row.displayName}
                {isYou ? " · you" : ""}
              </span>
            </div>
            <div className="flex shrink-0 items-baseline gap-4 font-mono text-xs tabular-nums">
              <span className={row.rankChange > 0 ? "text-emerald-400/80" : row.rankChange < 0 ? "text-red-400/80" : "text-stone-600"}>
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
