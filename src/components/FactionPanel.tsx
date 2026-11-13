"use client";

import { useMemo, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import {
  FACTION_MAX_MEMBERS,
  contributionPct,
  createFaction,
  factionAreaTotal,
  listFactions,
  playerFactionId,
  requestJoinFaction,
  resolveApplication,
  updateFactionSettings,
  type TerritoryState,
} from "@/lib/territory";

export type FactionPanelProps = {
  state: TerritoryState;
  playerId: string;
  displayName: string;
  onChanged: () => void;
  /** Centered Territory toast — action feedback, not inline status. */
  onToast: (text: string, tone?: "ok" | "warn") => void;
};

export function FactionPanel({
  state,
  playerId,
  displayName,
  onChanged,
  onToast,
}: FactionPanelProps) {
  const { t } = useI18n();
  const myFid = playerFactionId(state, playerId);
  const myFaction = myFid ? state.factions[myFid] : null;
  const factions = useMemo(() => listFactions(state), [state]);

  const [name, setName] = useState("");
  const [joinMode, setJoinMode] = useState<"open" | "application">(
    "application"
  );
  const [settingsMode, setSettingsMode] = useState<"open" | "application">(
    myFaction?.joinMode ?? "application"
  );

  const canCreate = !myFid && !state.createdFactionOnce[playerId];

  const onCreate = () => {
    const res = createFaction({ playerId, name, joinMode });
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
  };

  const onJoin = (factionId: string) => {
    const res = requestJoinFaction({
      playerId,
      displayName,
      factionId,
    });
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
  };

  if (myFaction) {
    const isLeader = myFaction.leaderId === playerId;
    const landArea = factionAreaTotal(state, myFaction.id);
    const contrib = contributionPct(state, playerId, myFaction.id);

    return (
      <div className="flex flex-col gap-3">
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
        <p className="text-xs font-semibold text-[color:var(--haze)]">
          {myFaction.joinMode === "open"
            ? t("territoryJoinOpen")
            : t("territoryJoinApp")}
          {isLeader ? ` · ${t("territoryYouLeader")}` : ""}
        </p>

        {isLeader && (
          <div className="flex flex-col gap-2 border border-[color:var(--line)] bg-[color:var(--surface)] p-3">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[color:var(--accent)]">
              {t("territoryLeaderSettings")}
            </p>
            <label className="flex flex-col gap-1 text-sm text-[color:var(--ink)]">
              {t("territoryJoinMode")}
              <select
                className="min-h-10 bg-[color:var(--surface-strong)] px-2 text-[color:var(--ink)]"
                value={settingsMode}
                onChange={(e) =>
                  setSettingsMode(e.target.value as "open" | "application")
                }
              >
                <option value="application">{t("territoryJoinApp")}</option>
                <option value="open">{t("territoryJoinOpen")}</option>
              </select>
            </label>
            <button
              type="button"
              className="min-h-10 bg-[color:var(--accent)] px-3 text-sm font-bold text-[color:var(--death-ink)]"
              onClick={() => {
                const res = updateFactionSettings({
                  leaderId: playerId,
                  factionId: myFaction.id,
                  joinMode: settingsMode,
                });
                onToast(
                  res.ok ? t("territorySettingsSaved") : t("territorySettingsFail"),
                  res.ok ? "ok" : "warn"
                );
                onChanged();
              }}
            >
              {t("territorySaveSettings")}
            </button>

            <p className="mt-2 text-xs font-bold uppercase tracking-[0.14em] text-[color:var(--ink)]">
              {t("territoryApplications")}
            </p>
            {myFaction.applications.length === 0 ? (
              <p className="text-sm text-[color:var(--haze)]">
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
                          const res = resolveApplication({
                            leaderId: playerId,
                            factionId: myFaction.id,
                            applicantId: a.playerId,
                            accept: true,
                          });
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
                        }}
                      >
                        {t("territoryAccept")}
                      </button>
                      <button
                        type="button"
                        className="min-h-9 bg-[color:var(--surface-strong)] px-2 font-bold text-[color:var(--ink)]"
                        onClick={() => {
                          const res = resolveApplication({
                            leaderId: playerId,
                            factionId: myFaction.id,
                            applicantId: a.playerId,
                            accept: false,
                          });
                          if (!res.ok) {
                            onToast(t("territorySettingsFail"), "warn");
                          } else {
                            onToast(t("territoryRejected"), "ok");
                          }
                          onChanged();
                        }}
                      >
                        {t("territoryReject")}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-[color:var(--haze)]">
              {t("territoryChatSoon")}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {canCreate && (
        <div className="flex flex-col gap-2 border border-[color:var(--line)] bg-[color:var(--surface)] p-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[color:var(--accent)]">
            {t("territoryCreateFaction")}
          </p>
          <input
            className="min-h-10 bg-[color:var(--surface-strong)] px-3 text-[color:var(--ink)] placeholder:text-[color:var(--haze)]"
            placeholder={t("territoryFactionNamePh")}
            value={name}
            maxLength={12}
            onChange={(e) => setName(e.target.value)}
          />
          <select
            className="min-h-10 bg-[color:var(--surface-strong)] px-2 text-[color:var(--ink)]"
            value={joinMode}
            onChange={(e) =>
              setJoinMode(e.target.value as "open" | "application")
            }
          >
            <option value="application">{t("territoryJoinApp")}</option>
            <option value="open">{t("territoryJoinOpen")}</option>
          </select>
          <button
            type="button"
            className="min-h-11 bg-[color:var(--accent)] text-sm font-bold text-[color:var(--death-ink)]"
            onClick={onCreate}
          >
            {t("territoryCreateCta")}
          </button>
          <p className="text-xs text-[color:var(--haze)]">
            {t("territoryCreateHint")}
          </p>
        </div>
      )}

      {!canCreate && !myFid && (
        <p className="text-sm text-[color:var(--haze)]">
          {t("territoryCreateOnceUsed")}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[color:var(--ink)]">
          {t("territoryFactionList")}
        </p>
        {factions.length === 0 ? (
          <p className="text-sm text-[color:var(--haze)]">
            {t("territoryNoFactions")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {factions.map((f) => (
              <li
                key={f.id}
                className="flex items-center justify-between gap-2 border border-[color:var(--line)] bg-[color:var(--surface)] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 truncate font-semibold text-[color:var(--ink)]">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0"
                      style={{ background: f.color }}
                    />
                    {f.name}
                  </p>
                  <p className="text-xs text-[color:var(--haze)]">
                    {f.memberIds.length}/{FACTION_MAX_MEMBERS}
                    {" · "}
                    {f.joinMode === "open"
                      ? t("territoryJoinOpen")
                      : t("territoryJoinApp")}
                    {" · "}
                    {t("territoryFactionLand", {
                      n: factionAreaTotal(state, f.id),
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  className="min-h-9 shrink-0 bg-[color:var(--surface-strong)] px-3 text-xs font-bold text-[color:var(--ink)]"
                  onClick={() => onJoin(f.id)}
                >
                  {f.joinMode === "open"
                    ? t("territoryJoinCta")
                    : t("territoryApplyCta")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default FactionPanel;
