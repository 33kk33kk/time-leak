"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { formatDurationSeconds } from "@/lib/formatDuration";
import {
  MOCK_OPS_EVENT,
  PASS_NODES,
  claimEventDrop,
  claimMail,
  claimPassNode,
  clanName,
  isWeekendHeat,
  mockHeatFeed,
  passXp,
  rankedSeasonRewardT,
  readMockOps,
  sendClanLine,
  sendWhisper,
} from "@/lib/mockOps";
import { addLifetimeEarnedT } from "@/lib/playerProfile";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import { haptic } from "@/lib/haptics";

export function MoreOpsPanel() {
  const { t, locale } = useI18n();
  const life = useLife();
  const [ops, setOps] = useState(readMockOps);
  const [whisper, setWhisper] = useState("");
  const [clanBody, setClanBody] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const clan = clanName();

  useEffect(() => {
    const sync = () => setOps(readMockOps());
    window.addEventListener(MOCK_OPS_EVENT, sync);
    return () => window.removeEventListener(MOCK_OPS_EVENT, sync);
  }, []);

  function note(msg: string) {
    setFlash(msg);
    window.setTimeout(() => setFlash(null), 2200);
  }

  function grantLife(seconds: number) {
    if (seconds <= 0) return;
    life.adjustLifeSeconds(seconds);
    addLifetimeEarnedT(seconds);
  }

  const xp = passXp();

  return (
    <div className="space-y-3">
      {isWeekendHeat() ? (
        <p className="text-[12px] font-semibold text-[color:var(--accent)]">
          {t("opsWeekendHeat")}
        </p>
      ) : null}

      <div>
        <p className="eyebrow text-[color:var(--accent)]">{t("opsMailTitle")}</p>
        {ops.mail.length === 0 ? (
          <p className="mt-1 text-[12px] text-[color:var(--ink)]/70">
            {t("opsMailEmpty")}
          </p>
        ) : (
          <ul className="mt-1.5 space-y-1.5">
            {ops.mail.slice(0, 4).map((m) => (
              <li key={m.id} className="bg-[color:var(--bg-1)] px-2.5 py-2">
                <p className="text-[13px] font-semibold">{t(m.titleKey)}</p>
                <p className="mt-0.5 text-[11px] text-[color:var(--ink)]/75">
                  {t(m.bodyKey)}
                </p>
                {!m.claimed && m.rewardT > 0 ? (
                  <button
                    type="button"
                    className="btn-primary mt-1.5 min-h-9 w-full text-[12px]"
                    onClick={() => {
                      grantLife(claimMail(m.id));
                      setOps(readMockOps());
                      note(t("opsMailClaimed"));
                      haptic(10);
                    }}
                  >
                    {t("opsMailClaim", {
                      amount: formatDurationSeconds(m.rewardT, locale),
                    })}
                  </button>
                ) : (
                  <p className="mt-1 text-[11px] text-[color:var(--gain)]">
                    {t("questDone")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <p className="eyebrow text-[color:var(--accent)]">{t("opsPassTitle")}</p>
        <p className="mt-1 text-[12px] font-semibold text-[color:var(--ink)]/80">
          {t("opsPassXp", { n: xp, max: PASS_NODES[PASS_NODES.length - 1] })}
        </p>
        <ul className="mt-1.5 grid grid-cols-4 gap-1">
          {PASS_NODES.map((need, i) => {
            const got = ops.passClaimed.includes(i);
            const ready = xp >= need && !got;
            return (
              <li key={need}>
                <button
                  type="button"
                  disabled={!ready}
                  className={`min-h-11 w-full text-[11px] font-bold ${
                    got
                      ? "bg-[color:var(--accent)]/20 text-[color:var(--gain)]"
                      : ready
                        ? "btn-primary"
                        : "bg-[color:var(--bg-1)] text-[color:var(--haze)]"
                  }`}
                  onClick={() => {
                    const tsec = claimPassNode(i);
                    grantLife(tsec);
                    setOps(readMockOps());
                    if (tsec) note(t("opsPassClaimed"));
                  }}
                >
                  {got ? "✓" : `${need}`}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <p className="eyebrow text-[color:var(--accent)]">
          {t("opsSeasonTitle")}
        </p>
        <p className="mt-1 text-[12px] text-[color:var(--ink)]/80">
          {t("opsSeasonId", { id: ops.seasonId })}
        </p>
        <button
          type="button"
          disabled={ops.seasonClaimed}
          className="btn-primary mt-1.5 min-h-10 w-full text-[12px] disabled:opacity-40"
          onClick={() => {
            const tsec = rankedSeasonRewardT();
            setOps(readMockOps());
            if (tsec) {
              grantLife(tsec);
              note(t("opsSeasonClaimed"));
            } else {
              note(t("opsSeasonLocked"));
            }
          }}
        >
          {ops.seasonClaimed ? t("questDone") : t("opsSeasonClaim")}
        </button>
      </div>

      <div>
        <p className="eyebrow text-[color:var(--accent)]">{t("opsEventTitle")}</p>
        <p className="mt-1 text-[12px] text-[color:var(--ink)]/80">
          {t("opsEventBody")}
        </p>
        <button
          type="button"
          disabled={ops.eventDropClaimed}
          className="btn-steel mt-1.5 min-h-10 w-full text-[12px] disabled:opacity-40"
          onClick={() => {
            unlockGameAudio();
            playGameSfx("uiSoft");
            note(
              claimEventDrop() ? t("opsEventClaimed") : t("questDone")
            );
            setOps(readMockOps());
          }}
        >
          {ops.eventDropClaimed ? t("questDone") : t("opsEventClaim")}
        </button>
      </div>

      <div>
        <p className="eyebrow text-[color:var(--accent)]">{t("opsFriendsTitle")}</p>
        <ul className="mt-1.5 space-y-1">
          {ops.friends.map((f) => (
            <li key={f.id} className="bg-[color:var(--bg-1)] px-2.5 py-2">
              <p className="text-[13px] font-semibold">{f.name}</p>
              <p className="text-[11px] text-[color:var(--ink)]/70">
                {f.lastWhisper}
              </p>
            </li>
          ))}
        </ul>
        <div className="mt-1.5 flex gap-1.5">
          <input
            value={whisper}
            onChange={(e) => setWhisper(e.target.value.slice(0, 80))}
            placeholder={t("opsWhisperPh")}
            className="tl-input min-h-10 min-w-0 flex-1 text-[12px]"
          />
          <button
            type="button"
            className="btn-primary min-h-10 shrink-0 px-3 text-[12px]"
            onClick={() => {
              const target = ops.friends[0];
              if (!target || !whisper.trim()) return;
              sendWhisper(target.id, whisper);
              setWhisper("");
              setOps(readMockOps());
              note(t("opsWhisperSent"));
            }}
          >
            {t("opsWhisperSend")}
          </button>
        </div>
      </div>

      <div>
        <p className="eyebrow text-[color:var(--accent)]">
          {t("opsClanTitle")}
          {clan ? ` · ${clan}` : ` · ${t("opsClanNone")}`}
        </p>
        <ul className="mt-1.5 max-h-24 space-y-1 overflow-y-auto">
          {ops.clanChat.slice(-6).map((c, i) => (
            <li key={`${c.atMs}-${i}`} className="text-[12px] text-[color:var(--ink)]/85">
              <span className="font-semibold">{c.from}</span>
              {" · "}
              {c.body}
            </li>
          ))}
        </ul>
        <div className="mt-1.5 flex gap-1.5">
          <input
            value={clanBody}
            onChange={(e) => setClanBody(e.target.value.slice(0, 80))}
            placeholder={t("opsClanPh")}
            className="tl-input min-h-10 min-w-0 flex-1 text-[12px]"
          />
          <button
            type="button"
            className="btn-steel min-h-10 shrink-0 px-3 text-[12px]"
            onClick={() => {
              sendClanLine(clanBody);
              setClanBody("");
              setOps(readMockOps());
            }}
          >
            {t("opsClanSend")}
          </button>
        </div>
      </div>

      <div>
        <p className="eyebrow text-[color:var(--accent)]">{t("opsFeedTitle")}</p>
        <ul className="mt-1.5 space-y-1">
          {mockHeatFeed().map((h) => (
            <li
              key={h.id}
              className="flex items-center justify-between bg-[color:var(--bg-1)] px-2.5 py-1.5 text-[12px]"
            >
              <span>
                {h.you} vs {h.opp}
              </span>
              <span className="font-mono text-[color:var(--accent)]">
                {h.score}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-[11px] text-[color:var(--ink)]/60">
          {t("opsFeedHint")}
        </p>
      </div>

      {flash ? (
        <p className="text-center text-[12px] font-semibold text-[color:var(--gain)]">
          {flash}
        </p>
      ) : null}
    </div>
  );
}
