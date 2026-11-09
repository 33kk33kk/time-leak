"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { InvestPanel } from "@/components/InvestPanel";
import { useI18n } from "@/components/I18nProvider";

export default function InvestPage() {
  const { t } = useI18n();

  return (
    <div className="mx-auto max-w-6xl px-6 py-12">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="max-w-2xl"
      >
        <p className="font-display text-5xl tracking-[0.04em] text-[color:var(--ink)] sm:text-6xl">
          {t("investTitle")}
        </p>
        <h1 className="mt-4 text-lg font-medium text-[color:var(--ink)] sm:text-xl">
          {t("investHeadline")}
        </h1>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-[color:var(--muted)]">
          {t("investLead")}
        </p>
      </motion.div>

      <div className="mt-10">
        <InvestPanel />
      </div>

      <Link
        href="/"
        className="mt-14 inline-block text-sm text-[color:var(--accent)] underline-offset-4 hover:underline"
      >
        {t("backHome")}
      </Link>
    </div>
  );
}
