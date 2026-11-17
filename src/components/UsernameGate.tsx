"use client";

import { useEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useBgmOptional } from "@/components/BgmProvider";
import {
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  readProfile,
  setDisplayName,
} from "@/lib/playerProfile";
import { springSoft, stampIn } from "@/lib/motion";
import { playGameSfx, unlockGameAudio, writeSfxMuted } from "@/lib/gameAudio";
import { haptic, readConsent, writeConsent } from "@/lib/haptics";

type Phase = "boot" | "name" | "audio" | "ok";

/**
 * First-launch gate: name + age, then audio/haptics. Skip-safe for returners
 * who already stored consent.
 */
export function UsernameGate({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const bgm = useBgmOptional();
  const [phase, setPhase] = useState<Phase>("boot");
  const [draft, setDraft] = useState("");
  const [age13, setAge13] = useState(false);
  const [audioOn, setAudioOn] = useState(true);
  const [hapticsOn, setHapticsOn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nameSet, setNameSet] = useState(false);

  useEffect(() => {
    const p = readProfile();
    const c = readConsent();
    setDraft(p.nameSet ? p.displayName : "");
    setNameSet(p.nameSet);
    setAge13(c.age13);
    setAudioOn(c.audioOn);
    setHapticsOn(c.haptics);
    if (!p.nameSet || !c.age13) setPhase("name");
    else if (!c.audioAsked) setPhase("audio");
    else setPhase("ok");
  }, []);

  function submitName() {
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
    haptic(12);
    const c = readConsent();
    if (!c.audioAsked) setPhase("audio");
    else setPhase("ok");
  }

  function submitAudio() {
    writeConsent({
      audioAsked: true,
      audioOn,
      haptics: hapticsOn,
    });
    writeSfxMuted(!audioOn);
    if (bgm) {
      bgm.setMuted(!audioOn);
      bgm.setSfxMuted(!audioOn);
      if (audioOn) {
        bgm.unlock();
        bgm.enableSound();
      }
    }
    if (audioOn) {
      unlockGameAudio();
      playGameSfx("bestSave");
    }
    if (hapticsOn) haptic(18);
    setPhase("ok");
  }

  if (phase === "boot") {
    return (
      <div className="flex h-full min-h-0 flex-1 items-center justify-center bg-[color:var(--bg-0)]">
        <span className="font-mono text-[11px] tracking-[0.2em] text-[color:var(--ink)]/70">
          …
        </span>
      </div>
    );
  }

  if (phase === "ok") {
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

          {phase === "name" ? (
            <>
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
                        if (e.key === "Enter") submitName();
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
                onClick={submitName}
                className="btn-primary mt-5 min-h-12 w-full text-[14px] font-bold"
              >
                {t("usernameGateSubmit")}
              </button>
            </>
          ) : (
            <>
              <p className="mt-3 text-[15px] font-semibold leading-snug text-[color:var(--ink)]">
                {t("consentAudioTitle")}
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-[color:var(--ink)]/85">
                {t("consentAudioBody")}
              </p>
              <div className="tl-seg mt-5 grid-cols-2 text-[12px] font-semibold">
                {(
                  [
                    [true, "consentAudioOn"],
                    [false, "consentAudioOff"],
                  ] as const
                ).map(([on, key]) => (
                  <button
                    key={key}
                    type="button"
                    data-active={audioOn === on ? "1" : "0"}
                    className="tl-seg-item min-h-11 flex-1"
                    onClick={() => setAudioOn(on)}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
              <div className="tl-seg mt-2 grid-cols-2 text-[12px] font-semibold">
                {(
                  [
                    [true, "consentHapticsOn"],
                    [false, "consentHapticsOff"],
                  ] as const
                ).map(([on, key]) => (
                  <button
                    key={key}
                    type="button"
                    data-active={hapticsOn === on ? "1" : "0"}
                    className="tl-seg-item min-h-11 flex-1"
                    onClick={() => setHapticsOn(on)}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={submitAudio}
                className="btn-primary mt-5 min-h-12 w-full text-[14px] font-bold"
              >
                {t("consentContinue")}
              </button>
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
}

export default UsernameGate;
