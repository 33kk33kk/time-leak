"use client";

import { motion } from "framer-motion";
import { InvestPanel } from "@/components/InvestPanel";
import { useI18n } from "@/components/I18nProvider";

export default function InvestPage() {
  const { t } = useI18n();

  return (
    <div className="px-3 py-4 sm:px-4">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="mb-4 flex items-end justify-between gap-3 border-b border-[color:var(--line)] pb-3"
      >
        <div>
          <p className="font-display text-4xl tracking-[0.04em] text-[color:var(--ink)]">
            {t("investTitle")}
          </p>
          <p className="mt-1 text-sm text-[color:var(--muted)]">
            {t("investHeadline")}
          </p>
        </div>
      </motion.div>

      <InvestPanel />
    </div>
  );
}
