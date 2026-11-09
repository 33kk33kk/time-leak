"use client";

import { motion } from "framer-motion";
import { SnatchLobby } from "@/components/SnatchLobby";
import { useI18n } from "@/components/I18nProvider";
import { easeOut, stakeSlam } from "@/lib/motion";

export default function SnatchPage() {
  const { t } = useI18n();

  return (
    <div className="relative overflow-hidden px-3 pb-6 pt-5 sm:px-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_at_50%_-20%,rgba(196,30,58,0.38),transparent_58%)]"
      />
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -right-8 top-10 h-36 w-36 border border-[color:var(--accent)]/20"
        initial={{ opacity: 0, rotate: 12 }}
        animate={{ opacity: 1, rotate: 0 }}
        transition={{ duration: 0.8 }}
      />

      <motion.div {...stakeSlam} transition={easeOut} className="relative mb-5">
        <p className="eyebrow text-[color:var(--accent)]">ARENA</p>
        <p className="mt-1 font-display text-6xl tracking-[0.06em] text-[color:var(--ink)]">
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
