"use client";

import { motion } from "framer-motion";
import { InvestPanel } from "@/components/InvestPanel";
import { useI18n } from "@/components/I18nProvider";
import { easeOut, fadeUp } from "@/lib/motion";

export default function InvestPage() {
  const { t } = useI18n();

  return (
    <div className="relative overflow-hidden px-3 pb-4 pt-3 sm:px-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(ellipse_at_80%_0%,rgba(26,74,114,0.16),transparent_65%)]"
      />
      <motion.div
        {...fadeUp}
        transition={easeOut}
        className="relative mb-3 flex items-end justify-between gap-2"
      >
        <div>
          <p className="eyebrow">{t("investMarket")}</p>
          <p className="font-display text-4xl tracking-[0.05em] text-[color:var(--ink)]">
            {t("investTitle")}
          </p>
        </div>
        <p className="max-w-[9.5rem] truncate text-right font-prestige text-[11px] leading-snug text-[color:var(--muted)]">
          {t("investHeadline")}
        </p>
      </motion.div>

      <InvestPanel />
    </div>
  );
}
