"use client";

import { useMemo } from "react";
import { useI18n } from "@/components/I18nProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import type { RankingRow } from "@/lib/mockMarket";

export type RankingBoardKind = "assets" | "snatch";

export type RankingBoardProps = {
  kind: RankingBoardKind;
  onKindChange: (kind: RankingBoardKind) => void;
  rankings: RankingRow[];
  /** Your row when outside the top-100 list (pinned under the scroll frame). */
  outsideYou?: RankingRow | null;
  highlightUserId?: string;
  highlightTitle?: string | null;
  highlightWastedT?: number;
  /** Approx visible rows before scrolling (~10). */
  viewportRows?: number;
};

function changeLabel(change: number): string {
  if (change > 0) return `↑${change}`;
  if (change < 0) return `↓${Math.abs(change)}`;
  return "—";
}

function RankingRowView({
  row,
  isYou,
  title,
  wasted,
  valueLabel,
}: {
  row: RankingRow;
  isYou: boolean;
  title: string | null | undefined;
  wasted: number;
  valueLabel: string;
}) {
  const { t, locale } = useI18n();
  return (
    <li
      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 ${
        isYou
          ? "bg-[color:var(--accent)] text-[color:var(--death-ink)]"
          : "text-[color:var(--ink)]"
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span
            className={`w-7 shrink-0 font-mono text-[11px] tabular-nums ${
              isYou ? "text-[color:var(--death-ink)]/80" : "text-[color:var(--ink)]/70"
            }`}
          >
            #{row.rank}
          </span>
          <span className="truncate text-[13px] font-semibold">
            {row.displayName}
            {isYou ? ` · ${t("rankingsYou")}` : ""}
          </span>
        </div>
        <p
          className={`mt-0.5 truncate pl-8 font-prestige text-[10px] ${
            isYou ? "text-[color:var(--death-ink)]/75" : "text-[color:var(--ink)]/75"
          }`}
        >
          {title ? title : t("prestigeNoTitle")}
          {wasted > 0
            ? ` · ${t("rankingsWasted")} ${formatDurationSeconds(wasted, locale)}`
            : ""}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5 font-mono text-[11px] tabular-nums">
        <span
          className={
            isYou
              ? "text-[color:var(--death-ink)]"
              : row.rankChange > 0
                ? "text-[color:var(--gain)]"
                : row.rankChange < 0
                  ? "text-[color:var(--danger)]"
                  : "text-[color:var(--ink)]/70"
          }
        >
          {changeLabel(row.rankChange)}
        </span>
        <span className="font-semibold">{valueLabel}</span>
      </div>
    </li>
  );
}

export function RankingBoard({
  kind,
  onKindChange,
  rankings,
  outsideYou = null,
  highlightUserId,
  highlightTitle,
  highlightWastedT,
  viewportRows = 10,
}: RankingBoardProps) {
  const { t, locale } = useI18n();
  const rowH = 44;
  const frameH = rowH * viewportRows;

  const youInList = useMemo(() => {
    if (!highlightUserId) return null;
    return rankings.find((r) => r.userId === highlightUserId) ?? null;
  }, [rankings, highlightUserId]);

  const pinned = !youInList && outsideYou ? outsideYou : null;

  if (rankings.length === 0 && !pinned) {
    return (
      <p className="text-sm text-[color:var(--ink)]">{t("rankingsEmpty")}</p>
    );
  }

  return (
    <section className="relative">
      <div
        role="tablist"
        aria-label={t("homeRankingsTitle")}
        className="grid grid-cols-2 gap-1"
      >
        {(
          [
            ["assets", "homeRankingAssets"],
            ["snatch", "homeRankingSnatch"],
          ] as const
        ).map(([id, key]) => {
          const active = kind === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onKindChange(id)}
              className={`min-h-10 px-2 text-[12px] font-semibold tracking-wide transition active:scale-[0.98] ${
                active
                  ? "bg-[color:var(--accent)] text-[color:var(--death-ink)]"
                  : "border border-[color:var(--ink)]/30 bg-[color:var(--surface)] text-[color:var(--ink)]"
              }`}
            >
              {t(key)}
            </button>
          );
        })}
      </div>

      <div className="mt-2 overflow-hidden border border-[color:var(--line)] bg-[color:var(--surface)]">
        <div
          className="overflow-y-auto overscroll-contain"
          style={{ maxHeight: frameH }}
        >
          <ol className="divide-y divide-[color:var(--line)]">
            {rankings.map((row) => {
              const isYou =
                highlightUserId !== undefined &&
                row.userId === highlightUserId;
              const title = isYou ? (highlightTitle ?? row.title) : row.title;
              const wasted = isYou
                ? (highlightWastedT ?? row.wastedT ?? 0)
                : (row.wastedT ?? 0);
              return (
                <RankingRowView
                  key={`${kind}-${row.rank}-${row.userId}`}
                  row={row}
                  isYou={isYou}
                  title={title}
                  wasted={wasted}
                  valueLabel={formatDurationSeconds(row.totalAssetsT, locale, {
                    signed: kind === "snatch",
                  })}
                />
              );
            })}
          </ol>
        </div>

        {pinned ? (
          <div className="border-t-2 border-[color:var(--accent)]">
            <ol>
              <RankingRowView
                row={pinned}
                isYou
                title={highlightTitle ?? pinned.title}
                wasted={highlightWastedT ?? pinned.wastedT ?? 0}
                valueLabel={formatDurationSeconds(pinned.totalAssetsT, locale, {
                  signed: kind === "snatch",
                })}
              />
            </ol>
            <p className="bg-[color:var(--steel)] px-2.5 py-1 text-[10px] text-[color:var(--ink)]">
              {t("homeRankingOutsideTop", { rank: pinned.rank })}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default RankingBoard;
