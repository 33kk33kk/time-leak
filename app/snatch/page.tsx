"use client";

import { motion } from "framer-motion";
import { SnatchLobby } from "@/components/SnatchLobby";
import { useI18n } from "@/components/I18nProvider";
import { easeOut, stakeSlam } from "@/lib/motion";

export default function SnatchPage() {
  const { t } = useI18n();

  return (
    <div className="relative overflow-hidden px-4 py-8">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(ellipse_at_50%_-10%,rgba(196,30,58,0.28),transparent_60%)]"
      />
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -left-10 top-24 h-40 w-40 border border-[color:var(--ink)]/10"
        initial={{ opacity: 0, rotate: -8 }}
        animate={{ opacity: 1, rotate: 0 }}
        transition={{ duration: 0.7 }}
      />

      <motion.div {...stakeSlam} transition={easeOut} className="relative">
        <p className="eyebrow text-[color:var(--accent)]">DUEL</p>
        <p className="mt-1 font-display text-6xl tracking-[0.05em] text-[color:var(--ink)]">
          {t("snatchTitle")}
        </p>
        <h1 className="mt-3 font-prestige text-lg font-medium leading-snug text-[color:var(--ink)]">
          {t("snatchHeadline")}
        </h1>
        <p className="mt-2 max-w-[22rem] text-sm leading-relaxed text-[color:var(--muted)]">
          {t("snatchLead")}
        </p>
      </motion.div>

      <div className="relative mt-8">
        <SnatchLobby />
      </div>
    </div>
  );
}
