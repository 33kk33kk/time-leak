"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { formatLifeMs, useLife } from "@/components/LifeProvider";

export default function HomePage() {
  const { t } = useI18n();
  const life = useLife();

  return (
    <div className="relative mx-auto flex min-h-[calc(100vh-5.5rem)] max-w-6xl flex-col justify-center overflow-hidden px-6 py-16">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-8 right-[-10%] hidden w-[55%] bg-[radial-gradient(circle_at_center,rgba(180,20,42,0.18),transparent_62%)] sm:block"
      />

      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="relative max-w-2xl"
      >
        <p className="font-display text-6xl leading-[0.9] tracking-[0.04em] text-[color:var(--ink)] sm:text-8xl">
          {t("brand")}
        </p>
        <h1 className="mt-7 text-xl font-medium tracking-tight text-[color:var(--ink)] sm:text-2xl">
          {t("homeHeadline")}
        </h1>
        <p className="mt-3 max-w-lg text-base leading-relaxed text-[color:var(--muted)]">
          {t("homeLead")}
        </p>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.12, duration: 0.5 }}
        className="relative mt-12 border-t border-[color:var(--line)] pt-8"
      >
        <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--muted)]">
          {t("homeRemainingLabel")}
        </p>
        <p
          className={`mt-3 font-mono text-4xl tabular-nums tracking-tight sm:text-5xl ${
            life.isDead
              ? "text-[color:var(--danger)]"
              : "text-[color:var(--accent)]"
          }`}
        >
          {!life.ready
            ? t("lifeSyncing")
            : life.isDead
              ? t("lifeTimeUp")
              : formatLifeMs(life.displayMs, true)}
        </p>
        <p className="mt-3 max-w-md text-sm text-[color:var(--muted)]">
          {t("homeSyncHint")}
        </p>
      </motion.section>

      <motion.nav
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.22, duration: 0.45 }}
        className="relative mt-12 flex flex-wrap gap-3"
      >
        <Link
          href="/invest"
          className="border border-[color:var(--accent)] bg-[color:var(--accent)] px-6 py-3 text-sm font-semibold tracking-wide text-[color:var(--death-ink)] transition hover:bg-[color:var(--accent-deep)]"
        >
          {t("homeCtaInvest")}
        </Link>
        <Link
          href="/snatch"
          className="border border-[color:var(--ink)]/30 bg-[color:var(--surface)] px-6 py-3 text-sm font-semibold tracking-wide text-[color:var(--ink)] transition hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
        >
          {t("homeCtaSnatch")}
        </Link>
      </motion.nav>
    </div>
  );
}
