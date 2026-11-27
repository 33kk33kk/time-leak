"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { springSoft, stampIn } from "@/lib/motion";
import {
  isSnatchDeathDeferred,
  subscribeSnatchDeathDefer,
} from "@/lib/snatchDeathDefer";
import { isFirstSession } from "@/lib/playLoop";
import { playMockRewardedAd } from "@/lib/mockRewardedAd";
import { haptic } from "@/lib/haptics";

export function DeathOverlay() {
  const { t } = useI18n();
  const life = useLife();
  const [, setDeferEpoch] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeSnatchDeathDefer(() => setDeferEpoch((n) => n + 1)), []);

  if (!life.ready || !life.isDead) return null;
  if (isSnatchDeathDeferred()) return null;

  function revive(kind: "pack" | "ad") {
    haptic(20);
    life.reviveFromDeath(kind);
  }

  return (
    <motion.div
      role="alert"
      aria-live="assertive"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-[color:var(--death-bg)] text-[color:var(--death-ink)]"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-40 scanline"
      />
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -left-1/4 top-1/3 h-64 w-[150%] -rotate-6 bg-black/25"
        initial={{ x: "-20%", opacity: 0 }}
        animate={{ x: "0%", opacity: 1 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      />

      <div className="relative px-6 text-center">
        <motion.p
          {...stampIn}
          transition={springSoft}
          className="font-display text-7xl tracking-[0.06em] sm:text-8xl"
        >
          {t("deathTitle")}
        </motion.p>
        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.18, duration: 0.45 }}
          className="mt-5 font-prestige text-base font-medium opacity-90 sm:text-xl"
        >
          {isFirstSession() ? t("deathFirstSession") : t("deathBody")}
        </motion.p>
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.24, duration: 0.4 }}
          className="mt-3 text-[13px] font-semibold leading-relaxed opacity-85"
        >
          {t("hitDeathSafety")}
        </motion.p>
        {life.mode !== "live" ? (
          <>
            <p className="mt-5 text-[12px] font-semibold opacity-80">
              {t("deathReviveHint")}
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => revive("pack")}
                className="border border-current/45 bg-black/25 px-7 py-3 text-sm font-semibold tracking-[0.08em] transition hover:bg-black/40 active:scale-[0.98] disabled:opacity-40"
              >
                {t("deathRevivePack")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (busy) return;
                  setBusy(true);
                  void playMockRewardedAd(1200).then((ok) => {
                    setBusy(false);
                    if (ok) revive("ad");
                  });
                }}
                className="border border-current/30 bg-black/15 px-7 py-3 text-sm font-semibold tracking-[0.08em] disabled:opacity-40"
              >
                {busy ? t("deathReviveBusy") : t("deathReviveAd")}
              </button>
            </div>
          </>
        ) : null}
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.32 }}
          onClick={() => life.resetAfterDeath()}
          className="mt-8 border border-current/45 bg-black/25 px-7 py-3.5 text-sm font-semibold tracking-[0.14em] transition hover:bg-black/40 active:scale-[0.98]"
        >
          {t("deathReset")}
        </motion.button>
      </div>
    </motion.div>
  );
}
