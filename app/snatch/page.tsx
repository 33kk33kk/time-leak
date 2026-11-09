"use client";

import { motion } from "framer-motion";
import { SnatchLobby } from "@/components/SnatchLobby";
import { useI18n } from "@/components/I18nProvider";

export default function SnatchPage() {
  const { t } = useI18n();

  return (
    <div className="px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
      >
        <p className="font-display text-5xl tracking-[0.04em] text-[color:var(--ink)]">
          {t("snatchTitle")}
        </p>
        <h1 className="mt-3 text-lg font-medium text-[color:var(--ink)]">
          {t("snatchHeadline")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[color:var(--muted)]">
          {t("snatchLead")}
        </p>
      </motion.div>

      <div className="mt-8">
        <SnatchLobby />
      </div>
    </div>
  );
}
