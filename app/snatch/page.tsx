"use client";

import { motion } from "framer-motion";
import { SnatchLobby } from "@/components/SnatchLobby";
import { useI18n } from "@/components/I18nProvider";
import { easeOut, stakeSlam } from "@/lib/motion";

export default function SnatchPage() {
  const { t } = useI18n();

  return (
    <div className="relative overflow-hidden px-3 pb-6 pt-5 sm:px-4">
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
