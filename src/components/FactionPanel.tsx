"use client";

import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { IosToggle } from "@/components/IosToggle";
import { haptic } from "@/lib/haptics";
import {
  FACTION_MAX_MEMBERS,
  FACTION_REC_COUNT,
  areaRanking,
  contributionPct,
  createFaction,
  ensureDemoFactions,
  factionAreaTotal,
  pickRecommendedFactions,
  playerFactionId,
  requestJoinFaction,
  resolveApplication,
  searchFactions,
  updateFactionSettings,
  type Faction,
  type FactionCreateResult,
  type FactionJoinResult,
  type TerritoryState,
} from "@/lib/territory";
import type { TerritoryAction } from "@/lib/world/types";

/** Stable until a full page reload — not on tab remount or shuffle clicks. */
const REC_SEED = Date.now();

export type FactionPanelProps = {
  state: TerritoryState;
  playerId: string;
  displayName: string;
  onChanged: () => void;
  /** Centered Territory toast — action feedback, not inline status. */
  onToast: (text: string, tone?: "ok" | "warn") => void;
  dispatch?: (
    action: TerritoryAction
  ) => Promise<{ result: unknown } | null>;
};

function FactionJoinRow({
  faction,
  landArea,
  onJoin,
}: {
  faction: Faction;
  landArea: number;
  onJoin: (factionId: string) => void;
}) {
  const { t } = useI18n();
  const full = faction.memberIds.length >= FACTION_MAX_MEMBERS;
  const cta = full
    ? t("territoryJoinFullCta")
    : faction.joinMode === "open"
      ? t("territoryJoinCta")
      : t("territoryApplyCta");

  return (
    <li className="tl-card flex items-center justify-between gap-2 px-3 py-2.5">
      <div className="min-w-0">
        <p className="flex items-center gap-2 truncate font-semibold text-[color:var(--ink)]">
          <span
            className="inline-block h-2.5 w-2.5 shrink-0"
            style={{ background: faction.color }}
          />
          {faction.name}
        </p>
        <p className="text-xs font-semibold text-[color:var(--ink)]">
          {faction.memberIds.length}/{FACTION_MAX_MEMBERS}
          {" · "}
          {faction.joinMode === "open"
            ? t("territoryJoinOpen")
            : t("territoryJoinApp")}
          {" · "}
          {t("territoryFactionLand", { n: landArea })}
        </p>
      </div>
      <button
        type="button"
        disabled={full}
        aria-disabled={full}
        className={`min-h-12 shrink-0 px-3 text-[13px] font-bold ${
          full
            ? "btn-steel cursor-not-allowed opacity-40"
            : "btn-primary"
        }`}
        onClick={() => {
          haptic(10);
          onJoin(faction.id);
        }}
      >
        {cta}
      </button>
    </li>
  );
}

export function FactionPanel({
  state,
  playerId,
  displayName,
  onChanged,
  onToast,
  dispatch,
}: FactionPanelProps) {
  const { t } = useI18n();
  const myFid = playerFactionId(state, playerId);
  const myFaction = myFid ? state.factions[myFid] : null;

  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [joinMode, setJoinMode] = useState<"open" | "application">(
    "application"
  );
  const [settingsMode, setSettingsMode] = useState<"open" | "application">(
    myFaction?.joinMode ?? "application"
  );

  const canCreate = !myFid && !state.createdFactionOnce[playerId];

  useEffect(() => {
    if (myFid) return;
    if (dispatch) return;
    if (ensureDemoFactions()) onChanged();
  }, [myFid, onChanged, dispatch]);

  const recommended = useMemo(
    () => pickRecommendedFactions(state, FACTION_REC_COUNT, REC_SEED),
    [state]
  );
  const searchHits = useMemo(
    () => searchFactions(state, query),
    [state, query]
  );

  const onCreate = () => {
    void (async () => {
      let res: FactionCreateResult;
      if (dispatch) {
        const out = await dispatch({ type: "createFaction", name, joinMode });
        res = (out?.result ?? { ok: false, reason: "name_invalid" }) as FactionCreateResult;
      } else {
        res = createFaction({ playerId, name, joinMode });
      }
      if (!res.ok) {
        onToast(
          t(
            `territoryFactionErr_${res.reason}` as "territoryFactionErr_name_invalid"
          ),
          "warn"
        );
        return;
      }
      onToast(t("territoryFactionCreated"), "ok");
      setName("");
      onChanged();
    })();
  };

  const onJoin = (factionId: string) => {
    void (async () => {
      let res: FactionJoinResult;
      if (dispatch) {
        const out = await dispatch({
          type: "join",
          factionId,
          displayName,
        });
        res = (out?.result ?? { ok: false, reason: "not_found" }) as FactionJoinResult;
      } else {
        res = requestJoinFaction({
          playerId,
          displayName,
          factionId,
        });
      }
      if (!res.ok) {
        onToast(
          t(`territoryJoinErr_${res.reason}` as "territoryJoinErr_full"),
          "warn"
        );
        return;
      }
      onToast(
        res.status === "joined" ? t("territoryJoined") : t("territoryApplied"),
        "ok"
      );
      onChanged();
    })();
  };

  if (myFaction) {
    const isLeader = myFaction.leaderId === playerId;
    const landArea = factionAreaTotal(state, myFaction.id);
    const contrib = contributionPct(state, playerId, myFaction.id);

    const leader = areaRanking(state).find((row) => row.area > 0) ?? null;

    return (
      <div className="flex flex-col gap-3">
        <p className="text-[12px] font-semibold leading-snug text-[color:var(--ink)]/80">
          {t("territoryHubLead")}
        </p>
        {leader ? (
          <p className="text-sm font-semibold text-[color:var(--ink)]">
            {t("loopSeasonLead", { name: leader.name, n: leader.area })}
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-3 w-3 shrink-0"
            style={{ background: myFaction.color }}
            aria-hidden
          />
          <h2 className="font-display text-xl tracking-[0.06em] text-[color:var(--ink)]">
            {myFaction.name}
          </h2>
        </div>
        <p className="text-sm font-semibold text-[color:var(--ink)]">
          {t("territoryFactionMembers", {
            n: myFaction.memberIds.length,
            max: FACTION_MAX_MEMBERS,
          })}
          {" · "}
          {t("territoryFactionLand", { n: landArea })}
          {" · "}
          {t("territoryContrib", { pct: contrib })}
        </p>
        <p className="text-xs font-semibold text-[color:var(--ink)]">
          {myFaction.joinMode === "open"
            ? t("territoryJoinOpen")
            : t("territoryJoinApp")}
          {isLeader ? ` · ${t("territoryYouLeader")}` : ""}
        </p>

        {isLeader && (
          <div className="tl-card flex flex-col gap-2 p-3.5">
            <p className="text-xs font-bold tracking-[0.06em] text-[color:var(--accent)]">
              {t("territoryLeaderSettings")}
            </p>
            <div className="tl-group">
              <div className="tl-group-row">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-[color:var(--ink)]">
                    {t("territoryJoinOpen")}
                  </p>
                  <p className="mt-0.5 text-[12px] leading-snug text-[color:var(--ink)]/70">
                    {settingsMode === "open"
                      ? t("territoryJoinOpen")
                      : t("territoryJoinApp")}
                  </p>
                </div>
                <IosToggle
                  on={settingsMode === "open"}
                  onChange={(on) =>
                    setSettingsMode(on ? "open" : "application")
                  }
                  label={t("territoryJoinMode")}
                />
              </div>
            </div>
            <button
              type="button"
              className="btn-primary min-h-12 px-3 text-[15px]"
              onClick={() => {
                haptic(12);
                void (async () => {
                  let res: { ok: boolean };
                  if (dispatch) {
                    const out = await dispatch({
                      type: "settings",
                      factionId: myFaction.id,
                      joinMode: settingsMode,
                    });
                    res = (out?.result ?? { ok: false }) as { ok: boolean };
                  } else {
                    res = updateFactionSettings({
                      leaderId: playerId,
                      factionId: myFaction.id,
                      joinMode: settingsMode,
                    });
                  }
                  onToast(
                    res.ok ? t("territorySettingsSaved") : t("territorySettingsFail"),
                    res.ok ? "ok" : "warn"
                  );
                  onChanged();
                })();
              }}
            >
              {t("territorySaveSettings")}
            </button>

            <p className="eyebrow mt-3">
              {t("territoryApplications")}
            </p>
            {myFaction.applications.length === 0 ? (
              <p className="text-sm font-semibold text-[color:var(--ink)]">
                {t("territoryApplicationsEmpty")}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {myFaction.applications.map((a) => (
                  <li
                    key={a.playerId}
                    className="flex items-center justify-between gap-2 text-sm text-[color:var(--ink)]"
                  >
                    <span className="font-semibold">{a.displayName}</span>
                    <span className="flex gap-1">
                      <button
                        type="button"
                        className="min-h-9 bg-[color:var(--gain)] px-2 font-bold text-[#0a0c10]"
                        onClick={() => {
                          void (async () => {
                            let res: { ok: boolean; reason?: string };
                            if (dispatch) {
                              const out = await dispatch({
                                type: "resolveApp",
                                factionId: myFaction.id,
                                applicantId: a.playerId,
                                accept: true,
                              });
                              res = (out?.result ?? { ok: false }) as {
                                ok: boolean;
                                reason?: string;
                              };
                            } else {
                              res = resolveApplication({
                                leaderId: playerId,
                                factionId: myFaction.id,
                                applicantId: a.playerId,
                                accept: true,
                              });
                            }
                            if (!res.ok) {
                              onToast(
                                res.reason === "full"
                                  ? t("territoryJoinErr_full")
                                  : res.reason === "already_in_faction"
                                    ? t("territoryJoinErr_already_in_faction")
                                    : t("territorySettingsFail"),
                                "warn"
                              );
                            } else {
                              onToast(t("territoryAccepted"), "ok");
                            }
                            onChanged();
                          })();
                        }}
                      >
                        {t("territoryAccept")}
                      </button>
                      <button
                        type="button"
                        className="min-h-9 bg-[color:var(--surface-strong)] px-2 font-bold text-[color:var(--ink)]"
                        onClick={() => {
                          void (async () => {
                            let res: { ok: boolean };
                            if (dispatch) {
                              const out = await dispatch({
                                type: "resolveApp",
                                factionId: myFaction.id,
                                applicantId: a.playerId,
                                accept: false,
                              });
                              res = (out?.result ?? { ok: false }) as { ok: boolean };
                            } else {
                              res = resolveApplication({
                                leaderId: playerId,
                                factionId: myFaction.id,
                                applicantId: a.playerId,
                                accept: false,
                              });
                            }
                            if (!res.ok) {
                              onToast(t("territorySettingsFail"), "warn");
                            } else {
                              onToast(t("territoryRejected"), "ok");
                            }
                            onChanged();
                          })();
                        }}
                      >
                        {t("territoryReject")}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs font-semibold text-[color:var(--ink)]">
              {t("territoryChatSoon")}
            </p>
          </div>
        )}
      </div>
    );
  }

  const joinLeader = areaRanking(state).find((row) => row.area > 0) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[12px] font-semibold leading-snug text-[color:var(--ink)]/80">
        {t("territoryHubLead")}
      </p>
      {joinLeader ? (
        <p className="text-sm font-semibold text-[color:var(--ink)]">
          {t("loopSeasonLead", {
            name: joinLeader.name,
            n: joinLeader.area,
          })}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <p className="eyebrow text-[color:var(--accent)]">
          {t("territoryJoinRecs")}
        </p>
        {recommended.length === 0 ? (
          <p className="tl-card px-3 py-3 text-sm font-semibold text-[color:var(--ink)]">
            {t("territoryJoinRecsEmpty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {recommended.map((f) => (
              <FactionJoinRow
                key={f.id}
                faction={f}
                landArea={factionAreaTotal(state, f.id)}
                onJoin={onJoin}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="tl-card flex flex-col gap-2 p-3.5">
        <p className="text-xs font-bold tracking-[0.06em] text-[color:var(--accent)]">
          {t("territoryJoinSearch")}
        </p>
        <input
          className="tl-input min-h-12"
          value={query}
          maxLength={12}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          aria-label={t("territoryJoinSearch")}
        />
        {query.trim() !== "" && searchHits.length === 0 ? (
          <p className="text-sm font-semibold text-[color:var(--ink)]">
            {t("territoryJoinSearchEmpty")}
          </p>
        ) : searchHits.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {searchHits.map((f) => (
              <FactionJoinRow
                key={f.id}
                faction={f}
                landArea={factionAreaTotal(state, f.id)}
                onJoin={onJoin}
              />
            ))}
          </ul>
        ) : null}
      </div>

      {canCreate && (
        <div className="tl-card flex flex-col gap-2 p-3.5">
          <p className="text-xs font-bold tracking-[0.06em] text-[color:var(--accent)]">
            {t("territoryCreateFaction")}
          </p>
          <input
            className="tl-input min-h-10 placeholder:text-[color:var(--ink)] placeholder:opacity-70"
            placeholder={t("territoryFactionNamePh")}
            value={name}
            maxLength={12}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="tl-group">
            <div className="tl-group-row">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[color:var(--ink)]">
                  {t("territoryJoinOpen")}
                </p>
                <p className="mt-0.5 text-[12px] leading-snug text-[color:var(--ink)]/70">
                  {joinMode === "open"
                    ? t("territoryJoinOpen")
                    : t("territoryJoinApp")}
                </p>
              </div>
              <IosToggle
                on={joinMode === "open"}
                onChange={(on) => setJoinMode(on ? "open" : "application")}
                label={t("territoryJoinMode")}
              />
            </div>
          </div>
          <button
            type="button"
            className="btn-primary min-h-12 text-[15px]"
            onClick={() => {
              haptic(12);
              onCreate();
            }}
          >
            {t("territoryCreateCta")}
          </button>
          <p className="text-xs font-semibold text-[color:var(--ink)]">
            {t("territoryCreateHint")}
          </p>
        </div>
      )}

      {!canCreate && !myFid && (
        <p className="text-sm font-semibold text-[color:var(--ink)]">
          {t("territoryCreateOnceUsed")}
        </p>
      )}
    </div>
  );
}

export default FactionPanel;
