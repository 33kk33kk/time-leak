"use client";

import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";

export function DeathOverlay() {
  const { t } = useI18n();
  const life = useLife();

  if (!life.ready || !life.isDead) return null;

  return (
    <motion.div
      role="alert"
      aria-live="assertive"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[color:var(--death-bg)] text-[color:var(--death-ink)]"
    >
      <div className="px-6 text-center">
        <motion.p
          initial={{ scale: 0.92, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 220, damping: 18 }}
          className="font-display text-6xl tracking-[0.04em] sm:text-8xl"
        >
          {t("deathTitle")}
        </motion.p>
        <p className="mt-5 text-base font-medium opacity-90 sm:text-xl">
          {t("deathBody")}
        </p>
        <button
          type="button"
          onClick={() => life.resetAfterDeath()}
          className="mt-10 border border-current/40 bg-black/20 px-6 py-3 text-sm font-semibold tracking-wide transition hover:bg-black/35"
        >
          {t("deathReset")}
        </button>
      </div>
    </motion.div>
  );
}
