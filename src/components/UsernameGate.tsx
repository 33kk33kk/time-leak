"use client";

import { useEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import {
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  readProfile,
  setDisplayName,
} from "@/lib/playerProfile";
import { springSoft, stampIn } from "@/lib/motion";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";

/**
 * First-launch gate: blocks the app until a display name is saved.
 * After `nameSet`, never shows again (unless profile is cleared).
 */
export function UsernameGate({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [needsName, setNeedsName] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const p = readProfile();
    setNeedsName(!p.nameSet);
    setDraft(p.nameSet ? p.displayName : "");
    setReady(true);
  }, []);

  function submit() {
    const res = setDisplayName(draft);
    if (!res.ok) {
      setError(
        res.reason === "cooldown"
          ? t("homeSettingsNameErrorCooldown")
          : res.reason === "banned"
            ? t("homeSettingsNameErrorBanned")
            : t("homeSettingsNameErrorLen")
      );
      return;
    }
    unlockGameAudio();
    playGameSfx("bestSave");
    setError(null);
    setNeedsName(false);
    // Notify Home / Snatch listeners that hydrate from the same profile store.
    window.dispatchEvent(new Event("time-leak:profile"));
  }

  if (!ready) {
    // Avoid SSR/client name flash — blank phone chrome until profile is read.
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-[color:var(--bg-0)]">
        <span className="font-mono text-[11px] tracking-[0.2em] text-[color:var(--ink)]/70">
          …
        </span>
      </div>
    );
  }

  // Real element — keep-alive / layout hosts may attach refs; Fragment cannot.
  if (!needsName) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
        {children}
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[color:var(--bg-0)]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,rgba(196,30,58,0.28),transparent_55%),linear-gradient(180deg,#10141a_0%,#0a0c10_100%)]"
      />
      <div className="relative z-[1] flex min-h-0 flex-1 flex-col justify-center px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))]">
        <motion.div {...stampIn} transition={springSoft}>
          <p
            data-brand-landing
            className="font-display text-5xl tracking-[0.1em] text-[color:var(--ink)] [[data-splash-morph]_&]:opacity-0"
          >
            {t("brand")}
          </p>
          <p className="mt-3 text-[15px] font-semibold leading-snug text-[color:var(--ink)]">
            {t("usernameGateHeadline")}
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-[color:var(--ink)]/85">
            {t("usernameGateLead")}
          </p>

          <label className="mt-6 block">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--accent)]">
              {t("homeSettingsName")}
            </span>
            <input
              autoFocus
              value={draft}
              maxLength={DISPLAY_NAME_MAX}
              onChange={(e) => {
                setDraft(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") submit();
              }}
              placeholder={t("usernameGatePlaceholder")}
              className="mt-2 block min-h-12 w-full border border-[color:var(--line)] bg-[color:var(--surface-strong)] px-3 font-mono text-base text-[color:var(--ink)] outline-none focus:border-[color:var(--accent)]"
            />
          </label>
          <p className="mt-1.5 text-[11px] text-[color:var(--ink)]/75">
            {t("usernameGateHint", {
              min: DISPLAY_NAME_MIN,
              max: DISPLAY_NAME_MAX,
            })}
          </p>
          {error ? (
            <p className="mt-2 text-[12px] font-semibold text-[color:var(--danger)]" role="alert">
              {error}
            </p>
          ) : null}

          <button
            type="button"
            onClick={submit}
            className="btn-primary mt-5 min-h-12 w-full text-[14px] font-bold"
          >
            {t("usernameGateSubmit")}
          </button>
        </motion.div>
      </div>
    </div>
  );
}

export default UsernameGate;
