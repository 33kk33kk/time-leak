"use client";

import { motion } from "framer-motion";
import { SnatchLobby } from "@/components/SnatchLobby";
import { useI18n } from "@/components/I18nProvider";
import { easeOut, stakeSlam } from "@/lib/motion";

export default function SnatchPage() {
  const { t } = useI18n();

  return (
    <div className="relative overflow-hidden px-3 pb-6 pt-5 sm:px-4">
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -left-10 top-8 h-40 w-40 border border-[color:var(--accent)]/25"
        initial={{ opacity: 0, rotate: -10 }}
        animate={{ opacity: 1, rotate: 0 }}
        transition={{ duration: 0.8 }}
      />

      <motion.div {...stakeSlam} transition={easeOut} className="relative mb-5">
        <p className="eyebrow text-[color:var(--accent)]">ARENA</p>
        <p className="mt-1 font-display text-6xl tracking-[0.06em] text-[color:var(--ink)] drop-shadow-[0_1px_0_rgba(255,255,255,0.25)]">
          {t("snatchTitle")}
        </p>
        <h1 className="mt-2 font-prestige text-base font-medium leading-snug text-[color:var(--ink)]">
          {t("snatchHeadline")}
        </h1>
        <p className="mt-2 max-w-[22rem] text-sm leading-relaxed text-[color:var(--muted)]">
          {t("snatchLead")}
        </p>
      </motion.div>

      <div className="relative">
        <SnatchLobby />
      </div>
    </div>
  );
}
