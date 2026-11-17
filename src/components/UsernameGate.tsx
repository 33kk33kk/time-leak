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
import { readConsent, writeConsent } from "@/lib/haptics";

/**
 * First-launch gate: display name + 13+ age. Audio/haptics use defaults
 * and live only in Settings.
 */
export function UsernameGate({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [needsGate, setNeedsGate] = useState(false);
  const [draft, setDraft] = useState("");
  const [age13, setAge13] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameSet, setNameSet] = useState(false);

  useEffect(() => {
    const p = readProfile();
    const c = readConsent();
    setDraft(p.nameSet ? p.displayName : "");
    setNameSet(p.nameSet);
    setAge13(c.age13);
    setNeedsGate(!p.nameSet || !c.age13);
    setReady(true);
  }, []);

  function submit() {
    if (!age13) {
      setError(t("ageGateNeed"));
      return;
    }
    if (!nameSet) {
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
      setNameSet(true);
      window.dispatchEvent(new Event("time-leak:profile"));
    }
    writeConsent({ age13: true });
    setError(null);
    unlockGameAudio();
    playGameSfx("bestSave");
    setNeedsGate(false);
  }

  if (!ready) {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-[color:var(--bg-0)]">
        <span className="font-mono text-[11px] tracking-[0.2em] text-[color:var(--ink)]/70">
          …
        </span>
      </div>
    );
  }

  if (!needsGate) {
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
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_20%,rgba(62,224,138,0.22),transparent_55%),linear-gradient(180deg,#0c1410_0%,#050706_100%)]"
      />
      <div className="relative z-[1] flex min-h-0 flex-1 flex-col justify-center px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))]">
        <motion.div {...stampIn} transition={springSoft}>
          <p
            data-brand-landing="gate"
            className="font-display text-5xl tracking-[0.1em] text-[color:var(--ink)]"
          >
            {t("brand")}
          </p>
          <p className="mt-3 text-[15px] font-semibold leading-snug text-[color:var(--ink)]">
            {t("usernameGateHeadline")}
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-[color:var(--ink)]/85">
            {t("usernameGateLead")}
          </p>

          {!nameSet ? (
            <>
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
                  className="tl-input mt-2 block min-h-12 w-full font-mono text-base"
                />
              </label>
              <p className="mt-1.5 text-[11px] text-[color:var(--ink)]/75">
                {t("usernameGateHint", {
                  min: DISPLAY_NAME_MIN,
                  max: DISPLAY_NAME_MAX,
                })}
              </p>
            </>
          ) : null}

          <label className="mt-5 flex items-start gap-2 text-[13px] leading-snug text-[color:var(--ink)]">
            <input
              type="checkbox"
              checked={age13}
              onChange={(e) => {
                setAge13(e.target.checked);
                setError(null);
              }}
              className="mt-0.5 h-4 w-4 accent-[color:var(--accent)]"
            />
            <span>
              <span className="block font-semibold">{t("ageGateTitle")}</span>
              <span className="mt-0.5 block text-[12px] text-[color:var(--ink)]/80">
                {t("ageGateBody")}
              </span>
              <span className="mt-1 block font-bold text-[color:var(--accent)]">
                {t("ageGateAgree")}
              </span>
            </span>
          </label>
          {error ? (
            <p
              className="mt-2 text-[12px] font-semibold text-[color:var(--danger)]"
              role="alert"
            >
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
