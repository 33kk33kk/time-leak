"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import {
  banPlayer,
  isBanned,
  isMuted,
  mutePlayer,
  submitReport,
  unbanPlayer,
  unmutePlayer,
  type ReportReason,
} from "@/lib/moderation";
import { haptic } from "@/lib/haptics";

export function PlayerModMenu({
  id,
  name,
}: {
  id: string;
  name: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [banned, setBanned] = useState(false);
  const [report, setReport] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    setMuted(isMuted(id));
    setBanned(isBanned(id));
  }, [id, open]);

  if (!id) return null;

  return (
    <span className="relative shrink-0">
      <button
        type="button"
        className="min-h-8 min-w-8 px-1 text-[11px] font-bold text-[color:var(--ink)]/70"
        aria-label={t("reportTitle")}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
          setReport(false);
        }}
      >
        ···
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-1 min-w-[9.5rem] bg-[color:var(--bg-1)] px-2 py-2 shadow-[var(--elev-1)]">
          <button
            type="button"
            className="min-h-9 w-full text-left text-[12px] font-semibold"
            onClick={(e) => {
              e.stopPropagation();
              if (muted) unmutePlayer(id);
              else mutePlayer(id, name);
              setMuted(!muted);
              haptic(10);
            }}
          >
            {muted ? t("unmuteAction") : t("muteAction")}
          </button>
          <button
            type="button"
            className="min-h-9 w-full text-left text-[12px] font-semibold"
            onClick={(e) => {
              e.stopPropagation();
              setReport(true);
            }}
          >
            {t("reportAction")}
          </button>
          <button
            type="button"
            className="min-h-9 w-full text-left text-[12px] font-semibold"
            onClick={(e) => {
              e.stopPropagation();
              if (banned) unbanPlayer(id);
              else banPlayer(id, name);
              setBanned(!banned);
              haptic(12);
            }}
          >
            {banned ? t("unbanAction") : t("banAction")}
          </button>
          {report ? (
            <div className="mt-1 grid grid-cols-2 gap-1">
              {(
                [
                  ["spam", "reportSpam"],
                  ["abuse", "reportAbuse"],
                  ["cheat", "reportCheat"],
                  ["other", "reportOther"],
                ] as const
              ).map(([reason, key]) => (
                <button
                  key={reason}
                  type="button"
                  className="min-h-8 bg-[color:var(--bg-2)] px-1 text-[10px] font-bold"
                  onClick={(e) => {
                    e.stopPropagation();
                    submitReport(id, name, reason as ReportReason);
                    setFlash(t("reportSent"));
                    haptic(16);
                    window.setTimeout(() => {
                      setFlash(null);
                      setOpen(false);
                      setReport(false);
                    }, 900);
                  }}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          ) : null}
          {flash ? (
            <p className="mt-1 text-[10px] font-semibold text-[color:var(--gain)]">
              {flash}
            </p>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
