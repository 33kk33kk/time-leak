"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { HexMap } from "@/components/HexMap";
import { FactionPanel } from "@/components/FactionPanel";
import { formatDurationSeconds } from "@/lib/formatDuration";
import type { MessageKey } from "@/lib/i18n/messages";
import { readProfile } from "@/lib/playerProfile";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import { TAB_RESET_EVENT, type TabResetId } from "@/lib/tabReset";
import {
  areaRanking,
  claimHex,
  collectIncome,
  ensureTerritoryState,
  factionHasFoothold,
  forceResetSeason,
  getTerritoryPlayerId,
  getTerritoryRevision,
  hexActionHint,
  isFootholdOnlyField,
  maybeAdvanceSeason,
  nextClaimCostT,
  playerFactionId,
  subscribeTerritory,
  type HexCell,
  type TerritoryState,
} from "@/lib/territory";
import {
  firstActionHexId,
  firstFootholdHexId,
  grantPlayFlex,
  takeFootholdPrompt,
  takeJoinPrompt,
} from "@/lib/playLoop";
import { markOnboardStep } from "@/lib/hitGame";
import { applyQuestLife, markDailyQuest } from "@/lib/dailyQuests";
import { wipeLocalTimeLeakData } from "@/lib/wipeLocalData";

export type TerritoryPanelProps = {
  active: boolean;
};

type SubView = "map" | "faction" | "season";

function useTerritoryStore(): TerritoryState {
  const rev = useSyncExternalStore(
    subscribeTerritory,
    getTerritoryRevision,
    () => 0
  );
  // rev read forces resubscribe consumers to re-render after persist().
  void rev;
  return ensureTerritoryState();
}

export function TerritoryPanel({ active }: TerritoryPanelProps) {
  const { t, locale } = useI18n();
  const life = useLife();
  const state = useTerritoryStore();
  const [playerId, setPlayerId] = useState("local");
  const [displayName, setDisplayName] = useState("自分");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<SubView>("faction");
  /** Ephemeral overlay toast — never a sticky line inside the hex sheet. */
  const [popup, setPopup] = useState<{
    text: string;
    tone: "ok" | "warn";
  } | null>(null);
  const popupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tick, setTick] = useState(0);
  /** DEV-only: hours input for rewriting remaining life (TIM-109). */
  const [devLifeHours, setDevLifeHours] = useState("24");
  const wipeArmedRef = useRef(false);

  const bump = useCallback(() => setTick((n) => n + 1), []);

  const showPopup = useCallback((text: string, tone: "ok" | "warn" = "ok") => {
    if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
    setPopup({ text, tone });
    popupTimerRef.current = setTimeout(() => {
      setPopup(null);
      popupTimerRef.current = null;
    }, 1800);
  }, []);

  const applyDevLifeHours = useCallback(
    (hoursRaw: string) => {
      const hours = Number(hoursRaw);
      if (!Number.isFinite(hours) || hours <= 0) {
        showPopup(t("territoryDevLifeInvalid"), "warn");
        return;
      }
      const seconds = Math.floor(hours * 3600);
      life.syncFromServer({ remainingTimeT: seconds, mode: "mock" });
      showPopup(
        t("territoryDevLifeDone", {
          amount: formatDurationSeconds(seconds, locale),
        }),
        "ok"
      );
    },
    [life, locale, showPopup, t]
  );

  useEffect(() => {
    const id = getTerritoryPlayerId();
    setPlayerId(id);
    setDisplayName(readProfile().displayName);
    setView(
      playerFactionId(ensureTerritoryState(), id) ? "map" : "faction"
    );
  }, []);

  useEffect(() => {
    return () => {
      if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    markOnboardStep("territory");
    applyQuestLife(markDailyQuest("territory"), life.adjustLifeSeconds);
    maybeAdvanceSeason();
    const paid = collectIncome(getTerritoryPlayerId());
    if (paid > 0) {
      life.adjustLifeSeconds(paid);
      showPopup(
        t("territoryIncomeClaimed", {
          amount: formatDurationSeconds(paid, locale),
        }),
        "ok"
      );
      playGameSfx("tabSwitch");
    }
    bump();
  }, [active, life, t, locale, bump, showPopup]);

  useEffect(() => {
    const onReset = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab: TabResetId }>).detail;
      if (detail?.tab !== "territory") return;
      setView(
        playerFactionId(ensureTerritoryState(), getTerritoryPlayerId())
          ? "map"
          : "faction"
      );
      setSelectedId(null);
      setPopup(null);
    };
    window.addEventListener(TAB_RESET_EVENT, onReset);
    return () => window.removeEventListener(TAB_RESET_EVENT, onReset);
  }, []);

  const myFid = playerFactionId(state, playerId);
  const selected: HexCell | null = selectedId
    ? state.hexes[selectedId] ?? null
    : null;
  const ranking = useMemo(() => areaRanking(state), [state, tick]);
  const seasonLeader = ranking.find((row) => row.area > 0) ?? null;
  const hasLand = myFid ? factionHasFoothold(state, myFid) : false;
  const nextHexId = !myFid
    ? null
    : !hasLand
      ? firstFootholdHexId(state)
      : firstActionHexId(state, playerId, "raid") ??
        firstActionHexId(state, playerId, "buy");
  const nextActionKey: MessageKey = !myFid
    ? "loopNextJoin"
    : !hasLand
      ? "loopNextFoothold"
      : firstActionHexId(state, playerId, "raid")
        ? "loopNextRaid"
        : "loopNextExpand";
  const seasonStoryKey: MessageKey = !myFid
    ? "hitSeasonStoryJoin"
    : !hasLand
      ? "hitSeasonStoryFoothold"
      : seasonLeader && myFid && seasonLeader.factionId === myFid
        ? "hitSeasonStoryLead"
        : "hitSeasonStoryHold";

  useEffect(() => {
    if (!active) return;
    if (!myFid) {
      if (takeJoinPrompt()) showPopup(t("loopJoinPrompt"), "ok");
      return;
    }
    if (!hasLand && takeFootholdPrompt()) {
      const id = firstFootholdHexId(state);
      if (id) setSelectedId(id);
      showPopup(t("loopFootholdPrompt"), "ok");
    }
  }, [active, myFid, hasLand, state, showPopup, t]);

  const seasonLeftMs = Math.max(0, state.season.endsAtMs - Date.now());
  const seasonLeftLabel = formatDurationSeconds(
    Math.floor(seasonLeftMs / 1000),
    locale
  );

  const onClaim = useCallback(() => {
    const hex = selectedId ? state.hexes[selectedId] : null;
    if (!hex) return;
    unlockGameAudio();
    const fid = playerFactionId(state, playerId);
    if (!fid) {
      showPopup(t("territoryNeedFaction"), "warn");
      playGameSfx("tabSwitch");
      return;
    }
    const hasLand = factionHasFoothold(state, fid);
    if (!hasLand && !hex.footholdReserved) {
      showPopup(t("territoryClaimErr_need_foothold"), "warn");
      playGameSfx("tabSwitch");
      return;
    }
    const action = hexActionHint(state, hex, playerId);
    if (action !== "buy" && action !== "raid") {
      showPopup(t("territoryUnbuyableArea"), "warn");
      playGameSfx("tabSwitch");
      return;
    }
    const remainingLifeT = Math.floor(life.remainingMs / 1000);
    const res = claimHex({
      playerId,
      hexId: hex.id,
      remainingLifeT,
      footholdOnlyField: isFootholdOnlyField(state),
    });
    if (!res.ok) {
      const unbuyableReasons = new Set([
        "not_adjacent",
        "foothold_only",
        "owned_by_self",
        "need_foothold",
      ]);
      showPopup(
        res.reason === "no_faction"
          ? t("territoryNeedFaction")
          : unbuyableReasons.has(res.reason)
            ? res.reason === "need_foothold"
              ? t("territoryClaimErr_need_foothold")
              : t("territoryUnbuyableArea")
            : t(`territoryClaimErr_${res.reason}` as "territoryClaimErr_no_faction"),
        "warn"
      );
      playGameSfx("tabSwitch");
      bump();
      return;
    }
    life.adjustLifeSeconds(-res.costT);
    const firstLand = !hasLand && res.kind === "buy";
    if (firstLand) {
      const flex = grantPlayFlex("foothold");
      showPopup(
        flex.granted
          ? t("loopFlexToastLand")
          : t("territoryBought", {
              cost: formatDurationSeconds(res.costT, locale),
            }),
        "ok"
      );
    } else {
      showPopup(
        res.kind === "buy"
          ? t("territoryBought", {
              cost: formatDurationSeconds(res.costT, locale),
            })
          : t("territoryRaided", {
              cost: formatDurationSeconds(res.costT, locale),
            }),
        "ok"
      );
    }
    playGameSfx("tabSwitch");
    bump();
  }, [selectedId, state, playerId, life, t, locale, bump, showPopup]);

  /** TIM-105: retap selected buyable/raidable hex confirms claim if life allows. */
  const onSelectHex = useCallback(
    (id: string) => {
      const hex = state.hexes[id];
      if (!hex) return;
      const fid = playerFactionId(state, playerId);
      const hasLand = fid ? factionHasFoothold(state, fid) : false;
      // First land: non-yellow tap → centered toast (same style as insufficient-life).
      const needsYellowFirst =
        !!fid && !hasLand && !hex.footholdReserved;

      if (selectedId === id) {
        if (!fid) {
          showPopup(t("territoryNeedFaction"), "warn");
          playGameSfx("tabSwitch");
          return;
        }
        if (needsYellowFirst) {
          showPopup(t("territoryClaimErr_need_foothold"), "warn");
          playGameSfx("tabSwitch");
          return;
        }
        const action = hexActionHint(state, hex, playerId);
        if (action === "buy" || action === "raid") {
          const cost = nextClaimCostT(hex);
          const remainingLifeT = Math.floor(life.remainingMs / 1000);
          if (remainingLifeT >= cost) {
            onClaim();
            return;
          }
          showPopup(t("territoryClaimErr_insufficient_life"), "warn");
          playGameSfx("tabSwitch");
          return;
        }
        showPopup(t("territoryUnbuyableArea"), "warn");
        playGameSfx("tabSwitch");
        return;
      }
      setSelectedId(id);
      if (needsYellowFirst) {
        showPopup(t("territoryClaimErr_need_foothold"), "warn");
        playGameSfx("tabSwitch");
      }
    },
    [selectedId, state, playerId, life.remainingMs, onClaim, showPopup, t]
  );

  const ownerFaction = selected?.ownerFactionId
    ? state.factions[selected.ownerFactionId]
    : null;
  const selectedAction = selected
    ? hexActionHint(state, selected, playerId)
    : "none";
  const canClaim =
    selectedAction === "buy" || selectedAction === "raid";

  if (!active) {
    return null;
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {popup ? (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center px-4"
          data-territory-popup
        >
          <div
            className={`max-w-[min(92%,20rem)] rounded-[var(--radius)] px-4 py-2.5 text-center text-sm font-bold tracking-wide shadow-[0_12px_32px_rgba(0,0,0,0.5)] ${
              popup.tone === "warn"
                ? "bg-[color:var(--danger)] text-[#f3f0ea]"
                : "bg-[color:var(--gain)] text-[#0a0c10]"
            }`}
          >
            {popup.text}
          </div>
        </div>
      ) : null}

      <div className="flex shrink-0 items-center justify-between gap-2 px-0.5">
        <h1 className="font-display text-2xl tracking-[0.1em] text-[color:var(--ink)]">
          {t("territoryTitle")}
        </h1>
        <p className="text-xs font-semibold text-[color:var(--haze)]">
          {t("territorySeason", { n: state.season.index })} · {seasonLeftLabel}
        </p>
      </div>

      <div className="tl-seg grid-cols-3 shrink-0">
        {(
          [
            ["map", "territoryTabMap"],
            ["faction", "territoryTabFaction"],
            ["season", "territoryTabSeason"],
          ] as const
        ).map(([id, key]) => (
          <button
            key={id}
            type="button"
            data-active={view === id ? "1" : "0"}
            onClick={() => {
              unlockGameAudio();
              setView(id);
            }}
            className="tl-seg-item"
          >
            {t(key)}
          </button>
        ))}
      </div>

      {view === "map" && (
        <div className="relative flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
          <div className="tl-card shrink-0 px-3.5 py-3">
            <p className="text-sm font-semibold text-[color:var(--ink)]">
              {seasonLeader
                ? t("loopSeasonLead", {
                    name: seasonLeader.name,
                    n: seasonLeader.area,
                  })
                : t("loopSeasonOpen")}
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-[color:var(--ink)]/80">
              {t(seasonStoryKey)}
            </p>
            {ranking.filter((row) => row.area > 0).length > 0 ? (
              <ol className="mt-2 flex flex-col gap-1">
                {ranking
                  .filter((row) => row.area > 0)
                  .slice(0, 3)
                  .map((row, i) => (
                    <li
                      key={row.factionId}
                      className="flex items-center justify-between gap-2 text-[12px] font-semibold text-[color:var(--ink)]"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="tabular-nums text-[color:var(--haze)]">
                          #{i + 1}
                        </span>
                        <span
                          className="inline-block h-2 w-2 shrink-0"
                          style={{ background: row.color }}
                          aria-hidden
                        />
                        <span className="truncate">{row.name}</span>
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {t("territorySheetAreaValue", { n: row.area })}
                      </span>
                    </li>
                  ))}
              </ol>
            ) : null}
            <button
              type="button"
              data-testid="territory-season-next"
              className="btn-primary mt-2 min-h-11 w-full text-sm"
              onClick={() => {
                unlockGameAudio();
                playGameSfx("tabSwitch");
                if (!myFid) {
                  setView("faction");
                  return;
                }
                if (nextHexId) setSelectedId(nextHexId);
              }}
            >
              {t(nextActionKey)}
            </button>
          </div>
          <div className="min-h-0 flex-1">
            {active ? (
              <HexMap
                key={state.season.id}
                state={state}
                selectedId={selectedId}
                myFactionId={myFid}
                playerId={playerId}
                onSelect={onSelectHex}
              />
            ) : null}
          </div>

          {selected && (
            <div
              role="dialog"
              aria-label={t("territoryTitle")}
              className="tl-card shrink-0 p-3.5"
              data-territory-hex-sheet
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="eyebrow text-[color:var(--accent)]">
                    {selected.footholdReserved
                      ? t("territoryFootholdTile")
                      : selected.ownerFactionId
                        ? t("territoryOwnedTile")
                        : t("territoryEmptyTile")}
                  </p>
                </div>
                <button
                  type="button"
                  className="tl-icon-btn min-h-10 min-w-10 shrink-0 text-sm font-bold"
                  onClick={() => setSelectedId(null)}
                >
                  {t("territorySheetClose")}
                </button>
              </div>

              <dl className="mt-2 flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-sm font-semibold text-[color:var(--haze)]">
                    {t("territorySheetArea")}
                  </dt>
                  <dd className="text-right font-display text-xl tracking-wide text-[color:var(--ink)]">
                    {t("territorySheetAreaValue", { n: selected.area })}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-sm font-semibold text-[color:var(--haze)]">
                    {t("territorySheetPrice")}
                  </dt>
                  <dd className="text-right font-display text-xl tracking-wide text-[color:var(--ink)]">
                    {formatDurationSeconds(nextClaimCostT(selected), locale)}
                  </dd>
                </div>
                <p className="text-xs font-semibold text-[color:var(--ink)]">
                  {selected.ownerFactionId
                    ? t("territoryRaidHint")
                    : t("territoryPublicPrice")}
                </p>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-sm font-semibold text-[color:var(--haze)]">
                    {t("territorySheetFaction")}
                  </dt>
                  <dd className="flex min-w-0 items-center gap-2 text-right text-sm font-bold text-[color:var(--ink)]">
                    {ownerFaction ? (
                      <>
                        <span
                          className="inline-block h-3 w-3 shrink-0"
                          style={{ background: ownerFaction.color }}
                          aria-hidden
                        />
                        <span className="truncate">{ownerFaction.name}</span>
                      </>
                    ) : (
                      t("territoryNoFaction")
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-sm font-semibold text-[color:var(--haze)]">
                    {t("territorySheetOwner")}
                  </dt>
                  <dd className="text-right text-sm font-bold text-[color:var(--ink)]">
                    {ownerFaction
                      ? ownerFaction.name
                      : t("territoryUnowned")}
                  </dd>
                </div>
              </dl>

              <button
                type="button"
                disabled={!canClaim}
                aria-disabled={!canClaim}
                onClick={onClaim}
                className={`btn-primary mt-3 min-h-12 w-full text-base ${
                  canClaim ? "" : "cursor-not-allowed opacity-40"
                }`}
              >
                {selected.ownerFactionId
                  ? t("territoryRaidCta")
                  : t("territoryBuyCta")}
                {" · "}
                {formatDurationSeconds(nextClaimCostT(selected), locale)}
              </button>
              {canClaim ? (
                <p className="mt-2 text-center text-[12px] font-semibold text-[color:var(--ink)]/80">
                  {t("spendRemainingAfter", {
                    amount: formatDurationSeconds(
                      Math.max(
                        0,
                        Math.floor(life.remainingMs / 1000) -
                          nextClaimCostT(selected)
                      ),
                      locale
                    ),
                  })}
                </p>
              ) : null}
            </div>
          )}
        </div>
      )}

      {view === "faction" && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
          <FactionPanel
            state={state}
            playerId={playerId}
            displayName={displayName}
            onChanged={bump}
            onToast={showPopup}
          />
        </div>
      )}

      {view === "season" && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
          <p className="text-sm font-semibold text-[color:var(--ink)]">
            {t("territorySeasonLead")}
          </p>
          <p className="mt-1 text-xs text-[color:var(--haze)]">
            {t("territorySeasonEnds", { when: seasonLeftLabel })}
          </p>

          <p className="eyebrow mt-4 text-[color:var(--accent)]">
            {t("territoryAreaRanking")}
          </p>
          {ranking.length === 0 ? (
            <p className="tl-card mt-2 px-3 py-3 text-sm text-[color:var(--haze)]">
              {t("territoryRankingEmpty")}
            </p>
          ) : (
            <ol className="mt-2 flex flex-col gap-1">
              {ranking.map((row, i) => (
                <li
                  key={row.factionId}
                  className="tl-card flex items-center justify-between gap-2 px-3 py-2 text-sm text-[color:var(--ink)]"
                >
                  <span className="flex min-w-0 items-center gap-2 font-semibold">
                    <span className="tabular-nums text-[color:var(--haze)]">
                      #{i + 1}
                    </span>
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0"
                      style={{ background: row.color }}
                    />
                    <span className="truncate">{row.name}</span>
                  </span>
                  <span className="shrink-0 tabular-nums font-bold">
                    {t("territorySheetAreaValue", { n: row.area })}
                  </span>
                </li>
              ))}
            </ol>
          )}

          <p className="eyebrow mt-4">
            {t("territoryArchiveTitle")}
          </p>
          {state.season.archives.length === 0 ? (
            <p className="tl-card mt-2 px-3 py-3 text-sm text-[color:var(--haze)]">
              {t("territoryArchiveEmpty")}
            </p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {[...state.season.archives].reverse().map((a) => (
                <li
                  key={a.seasonId}
                  className="tl-card px-3 py-2 text-sm text-[color:var(--ink)]"
                >
                  <p className="font-semibold">
                    {t("territorySeason", { n: a.index })}
                    {a.winnerName
                      ? ` · ${t("territoryWinner", { name: a.winnerName, n: a.areaTotal })}`
                      : ` · ${t("territoryNoWinner")}`}
                  </p>
                  <p className="text-xs text-[color:var(--haze)]">
                    {t("territoryArchiveContrib", {
                      n: a.contributions.length,
                    })}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {process.env.NODE_ENV === "development" ? (
          <button
            type="button"
            className="btn-steel mt-4 min-h-11 w-full text-sm"
            onClick={() => {
              forceResetSeason();
              setSelectedId(null);
              showPopup(t("territorySeasonReset"), "ok");
              bump();
            }}
          >
            {t("territoryForceReset")}
          </button>
          ) : null}

          {process.env.NODE_ENV === "development" ? (
            <div className="tl-card mt-4 px-3 py-3">
              <p className="eyebrow text-[color:var(--accent)]">
                {t("territoryDevLifeTitle")}
              </p>
              <p className="mt-1 text-[11px] text-[color:var(--haze)]">
                {t("territoryDevLifeHint")}
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                {(["1", "6", "24", "100"] as const).map((h) => (
                  <button
                    key={h}
                    type="button"
                    className="min-h-9 bg-[color:var(--surface-strong)] px-2.5 text-xs font-bold text-[color:var(--ink)]"
                    onClick={() => {
                      setDevLifeHours(h);
                      applyDevLifeHours(h);
                    }}
                  >
                    {h}
                    {t("territoryDevLifeHours")}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-[color:var(--ink)]">
                  <input
                    type="number"
                    min={0.1}
                    step={0.5}
                    inputMode="decimal"
                    value={devLifeHours}
                    onChange={(e) => setDevLifeHours(e.target.value)}
                    className="tl-input min-h-11 w-full font-bold tabular-nums"
                    aria-label={t("territoryDevLifeTitle")}
                  />
                  <span className="shrink-0 text-xs font-semibold text-[color:var(--haze)]">
                    {t("territoryDevLifeHours")}
                  </span>
                </label>
                <button
                  type="button"
                  className="btn-primary min-h-11 shrink-0 px-3 text-sm"
                  onClick={() => applyDevLifeHours(devLifeHours)}
                >
                  {t("territoryDevLifeApply")}
                </button>
              </div>
              <p className="eyebrow mt-4 text-[color:var(--accent)]">
                {t("territoryDevWipeTitle")}
              </p>
              <p className="mt-1 text-[11px] text-[color:var(--haze)]">
                {t("territoryDevWipeHint")}
              </p>
              <button
                type="button"
                className="btn-steel mt-2 min-h-11 w-full text-sm"
                onClick={() => {
                  if (!wipeArmedRef.current) {
                    wipeArmedRef.current = true;
                    showPopup(t("territoryDevWipeArm"), "warn");
                    window.setTimeout(() => {
                      wipeArmedRef.current = false;
                    }, 4000);
                    return;
                  }
                  showPopup(t("territoryDevWipeDone"), "ok");
                  wipeLocalTimeLeakData();
                  window.setTimeout(() => window.location.reload(), 450);
                }}
              >
                {t("territoryDevWipeCta")}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export default TerritoryPanel;
