"use client";

import { useCallback, useMemo, useRef } from "react";
import { useI18n } from "@/components/I18nProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import type { RankingRow } from "@/lib/mockMarket";

export type RankingBoardKind = "assets" | "snatch";

export type RankingBoardProps = {
  kind: RankingBoardKind;
  onKindChange: (kind: RankingBoardKind) => void;
  rankings: RankingRow[];
  /** Your row when outside the top-100 list (still used for sticky footer). */
  outsideYou?: RankingRow | null;
  highlightUserId?: string;
  highlightTitle?: string | null;
  /** Shown for the sticky/list 「自分」 row. */
  highlightDisplayName?: string | null;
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
  valueLabel,
  secondaryLabel,
  sticky,
  youLabel,
}: {
  row: RankingRow;
  isYou: boolean;
  title: string | null | undefined;
  valueLabel: string;
  secondaryLabel?: string | null;
  sticky?: boolean;
  youLabel?: string | null;
}) {
  const { t } = useI18n();
  return (
    <li
      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 ${
        isYou
          ? "bg-[color:var(--accent)] text-[color:var(--death-ink)]"
          : "text-[color:var(--ink)]"
      } ${sticky ? "shadow-[0_-4px_12px_rgba(0,0,0,0.25)]" : ""}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span
            className={`w-7 shrink-0 font-mono text-[11px] tabular-nums ${
              isYou
                ? "text-[color:var(--death-ink)]/80"
                : "text-[color:var(--ink)]/70"
            }`}
          >
            #{row.rank}
          </span>
          <span className="truncate text-[13px] font-semibold">
            {isYou
              ? youLabel?.trim() || t("rankingsYou")
              : row.displayName}
          </span>
        </div>
        <p
          className={`mt-0.5 truncate pl-8 font-prestige text-[10px] ${
            isYou
              ? "text-[color:var(--death-ink)]/75"
              : "text-[color:var(--ink)]/75"
          }`}
        >
          {title ? title : t("prestigeNoTitle")}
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
        {secondaryLabel ? (
          <span
            className={
              isYou
                ? "text-[color:var(--death-ink)]/80"
                : "text-[color:var(--ink)]/65"
            }
          >
            {secondaryLabel}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function findScrollParent(from: HTMLElement | null): HTMLElement | null {
  let node: HTMLElement | null = from?.parentElement ?? null;
  while (node) {
    const style = window.getComputedStyle(node);
    const oy = style.overflowY;
    if (
      (oy === "auto" || oy === "scroll" || oy === "overlay") &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

export function RankingBoard({
  kind,
  onKindChange,
  rankings,
  outsideYou = null,
  highlightUserId,
  highlightTitle,
  highlightDisplayName,
  viewportRows = 10,
}: RankingBoardProps) {
  const { t, locale } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowH = kind === "snatch" ? 52 : 44;
  // Leave room for sticky footer inside the visual frame.
  const listH = rowH * Math.max(3, viewportRows - 1);

  const youInList = useMemo(() => {
    if (!highlightUserId) return null;
    return rankings.find((r) => r.userId === highlightUserId) ?? null;
  }, [rankings, highlightUserId]);

  /** Always pin 自分 at the bottom of the frame. */
  const stickyYou: RankingRow | null = useMemo(() => {
    if (youInList) return youInList;
    if (outsideYou) return outsideYou;
    if (!highlightUserId) return null;
    return {
      rank: rankings.length + 1,
      userId: highlightUserId,
      displayName: "You",
      totalAssetsT: 0,
      snatchRating: kind === "snatch" ? 1000 : undefined,
      bestStreak: kind === "snatch" ? 0 : undefined,
      rankChange: 0,
      title: null,
    };
  }, [youInList, outsideYou, highlightUserId, rankings.length, kind]);

  const valueFor = useCallback(
    (row: RankingRow) => {
      if (kind === "snatch") {
        const rate = row.snatchRating ?? 0;
        return `${t("snatchRatingLabel")} ${rate}`;
      }
      return formatDurationSeconds(row.totalAssetsT, locale, {
        signed: false,
      });
    },
    [kind, locale, t]
  );

  const secondaryFor = useCallback(
    (row: RankingRow) => {
      if (kind !== "snatch") return null;
      return t("snatchBestStreak", { n: row.bestStreak ?? 0 });
    },
    [kind, t]
  );

  /** At list edge, forward wheel to the Home/page scroller (scroll chaining). */
  const onWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    const atTop = el.scrollTop <= 0;
    const atBottom =
      el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    if ((e.deltaY < 0 && atTop) || (e.deltaY > 0 && atBottom)) {
      const parent = findScrollParent(el);
      if (parent) {
        parent.scrollTop += e.deltaY;
      }
    }
  }, []);

  if (rankings.length === 0 && !stickyYou) {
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
          ref={scrollRef}
          data-testid="ranking-scroll"
          className="overflow-y-auto overscroll-y-auto"
          style={{ maxHeight: listH }}
          onWheel={onWheel}
        >
          <ol className="divide-y divide-[color:var(--line)]">
            {rankings.map((row) => {
              const isYou =
                highlightUserId !== undefined &&
                row.userId === highlightUserId;
              const title = isYou ? (highlightTitle ?? row.title) : row.title;
              return (
                <RankingRowView
                  key={`${kind}-${row.rank}-${row.userId}`}
                  row={row}
                  isYou={isYou}
                  title={title}
                  valueLabel={valueFor(row)}
                  secondaryLabel={secondaryFor(row)}
                  youLabel={highlightDisplayName}
                />
              );
            })}
          </ol>
        </div>

        {stickyYou ? (
          <div
            className="border-t-2 border-[color:var(--accent)]"
            data-testid="ranking-you-sticky"
          >
            <ol>
              <RankingRowView
                row={stickyYou}
                isYou
                sticky
                title={highlightTitle ?? stickyYou.title}
                valueLabel={valueFor(stickyYou)}
                secondaryLabel={secondaryFor(stickyYou)}
                youLabel={highlightDisplayName}
              />
            </ol>
            {!youInList && outsideYou ? (
              <p className="bg-[color:var(--steel)] px-2.5 py-1 text-[10px] text-[color:var(--ink)]">
                {t("homeRankingOutsideTop", { rank: stickyYou.rank })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default RankingBoard;
