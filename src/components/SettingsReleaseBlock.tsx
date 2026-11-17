"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import {
  applyLocalBackup,
  downloadLocalBackup,
  parseLocalBackup,
} from "@/lib/localBackup";
import { haptic, readConsent, writeConsent } from "@/lib/haptics";
import { sendHqReport } from "@/lib/hqReport";
import { listMuted, unmutePlayer, MOD_EVENT } from "@/lib/moderation";
import { MOCK_OPS_EVENT, unreadMailCount } from "@/lib/mockOps";
import { SettingsOpsBlock } from "@/components/SettingsOpsBlock";
import { MoreOpsPanel } from "@/components/MoreOpsPanel";

export function SettingsReleaseBlock() {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [hapticsOn, setHapticsOn] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [hqBody, setHqBody] = useState("");
  const [hqBusy, setHqBusy] = useState(false);
  const [mutes, setMutes] = useState(listMuted());
  const [socialOpen, setSocialOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    setHapticsOn(readConsent().haptics);
    const sync = () => setMutes(listMuted());
    const syncMail = () => setUnread(unreadMailCount());
    syncMail();
    window.addEventListener(MOD_EVENT, sync);
    window.addEventListener(MOCK_OPS_EVENT, syncMail);
    return () => {
      window.removeEventListener(MOD_EVENT, sync);
      window.removeEventListener(MOCK_OPS_EVENT, syncMail);
    };
  }, []);

  function note(msg: string) {
    setFlash(msg);
    window.setTimeout(() => setFlash(null), 2200);
  }

  return (
    <>
      <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
        <p className="eyebrow">{t("homeSettingsHaptics")}</p>
        <div className="tl-seg grid-cols-2 text-[12px] font-semibold">
          {(
            [
              [true, "homeSettingsHapticsOn"],
              [false, "homeSettingsHapticsOff"],
            ] as const
          ).map(([on, key]) => (
            <button
              key={key}
              type="button"
              data-active={hapticsOn === on ? "1" : "0"}
              className="tl-seg-item min-h-9 flex-1 px-2"
              onClick={() => {
                setHapticsOn(on);
                writeConsent({ haptics: on });
                if (on) haptic(14);
              }}
            >
              {t(key)}
            </button>
          ))}
        </div>
      </div>

      <div className="tl-card px-3 py-3">
        <p className="eyebrow">{t("homeSettingsBackup")}</p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-[color:var(--ink)]/80">
          {t("homeSettingsBackupHint")}
        </p>
        <div className="mt-2 flex gap-1.5">
          <button
            type="button"
            className="btn-steel min-h-11 flex-1 text-[12px]"
            onClick={() => {
              note(
                downloadLocalBackup()
                  ? t("homeSettingsBackupDone")
                  : t("homeSettingsBackupFail")
              );
            }}
          >
            {t("homeSettingsBackupExport")}
          </button>
          <button
            type="button"
            className="btn-primary min-h-11 flex-1 text-[12px]"
            onClick={() => fileRef.current?.click()}
          >
            {t("homeSettingsBackupImport")}
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
              const parsed = parseLocalBackup(String(reader.result ?? ""));
              if (!parsed) {
                note(t("homeSettingsRestoreFail"));
                return;
              }
              applyLocalBackup(parsed);
              note(t("homeSettingsRestoreDone"));
              window.setTimeout(() => window.location.reload(), 500);
            };
            reader.readAsText(file);
          }}
        />
      </div>

      <div className="tl-card px-3 py-3">
        <p className="eyebrow">{t("hqTitle")}</p>
        <p className="mt-1.5 text-[12px] leading-relaxed text-[color:var(--ink)]/80">
          {t("hqHint")}
        </p>
        <textarea
          value={hqBody}
          onChange={(e) => setHqBody(e.target.value.slice(0, 500))}
          placeholder={t("hqPlaceholder")}
          rows={3}
          className="tl-input mt-2 block w-full resize-none py-2 text-[13px]"
        />
        <button
          type="button"
          disabled={hqBusy}
          className="btn-primary mt-2 min-h-11 w-full text-[12px] disabled:opacity-40"
          onClick={() => {
            if (!hqBody.trim()) {
              note(t("hqNeedBody"));
              return;
            }
            setHqBusy(true);
            void sendHqReport(hqBody).then(() => {
              setHqBusy(false);
              setHqBody("");
              note(t("hqSent"));
              haptic(12);
            });
          }}
        >
          {hqBusy ? t("hqSending") : t("hqSend")}
        </button>
      </div>

      <div className="tl-card px-3 py-3">
        <p className="eyebrow">{t("mutedListTitle")}</p>
        {mutes.length === 0 ? (
          <p className="mt-1.5 text-[12px] text-[color:var(--ink)]/70">
            {t("mutedListEmpty")}
          </p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {mutes.map((m) => (
              <li
                key={m.id}
                className="flex items-center justify-between gap-2"
              >
                <span className="truncate text-[13px] font-semibold">
                  {m.name}
                </span>
                <button
                  type="button"
                  className="min-h-8 px-2 text-[11px] font-bold text-[color:var(--accent)]"
                  onClick={() => unmutePlayer(m.id)}
                >
                  {t("unmuteAction")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <SettingsOpsBlock />

      <div className="tl-card overflow-hidden">
        <button
          type="button"
          aria-expanded={socialOpen}
          onClick={() => setSocialOpen((v) => !v)}
          className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="eyebrow">{t("opsSocialTitle")}</span>
            {unread > 0 ? (
              <span className="rounded-[var(--radius-sm)] bg-[color:var(--accent)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#052010]">
                {unread}
              </span>
            ) : null}
          </span>
          <span className="text-[12px] font-semibold text-[color:var(--accent)]">
            {socialOpen ? t("hitMoreHide") : t("hitMoreOpen")}
          </span>
        </button>
        {socialOpen ? (
          <div className="border-t border-[color:var(--line)] px-3 py-3">
            <MoreOpsPanel />
          </div>
        ) : null}
      </div>

      {flash ? (
        <p
          role="status"
          className="text-center text-[12px] font-semibold text-[color:var(--gain)]"
        >
          {flash}
        </p>
      ) : null}
    </>
  );
}
