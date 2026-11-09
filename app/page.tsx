"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { useLife } from "@/components/LifeProvider";
import { formatDurationMs } from "@/lib/formatDuration";

export default function HomePage() {
  const { t, locale } = useI18n();
  const life = useLife();
  const withMillis = life.displayMs > 0 && life.displayMs < 60_000;

  return (
    <div className="relative flex min-h-[calc(100dvh-8.5rem)] flex-col justify-center overflow-hidden px-4 py-8">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(circle_at_70%_0%,rgba(180,20,42,0.2),transparent_65%)]"
      />

      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="relative"
      >
        <p className="font-display text-7xl leading-[0.85] tracking-[0.06em] text-[color:var(--ink)]">
          {t("brand")}
        </p>
        <h1 className="mt-6 text-xl font-medium tracking-tight text-[color:var(--ink)]">
          {t("homeHeadline")}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-[color:var(--muted)]">
          {t("homeLead")}
        </p>
      </motion.section>

      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.12, duration: 0.5 }}
        className="relative mt-10 border-t border-[color:var(--line)] pt-6"
      >
        <p className="text-[11px] uppercase tracking-[0.22em] text-[color:var(--muted)]">
          {t("homeRemainingLabel")}
        </p>
        <p
          className={`mt-3 font-mono text-3xl tabular-nums tracking-tight ${
            life.isDead
              ? "text-[color:var(--danger)]"
              : "text-[color:var(--accent)]"
          }`}
        >
          {!life.ready
            ? t("lifeSyncing")
            : life.isDead
              ? t("lifeTimeUp")
              : formatDurationMs(life.displayMs, locale, { withMillis })}
        </p>
        <p className="mt-3 text-sm text-[color:var(--muted)]">
          {t("homeSyncHint")}
        </p>
      </motion.section>

      <motion.nav
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.22, duration: 0.45 }}
        className="relative mt-10 flex flex-col gap-3"
      >
        <Link
          href="/invest"
          className="flex min-h-12 items-center justify-center border border-[color:var(--accent)] bg-[color:var(--accent)] px-6 py-3 text-sm font-semibold tracking-wide text-[color:var(--death-ink)] transition hover:bg-[color:var(--accent-deep)]"
        >
          {t("homeCtaInvest")}
        </Link>
        <Link
          href="/snatch"
          className="flex min-h-12 items-center justify-center border border-[color:var(--ink)]/30 bg-[color:var(--surface)] px-6 py-3 text-sm font-semibold tracking-wide text-[color:var(--ink)] transition hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
        >
          {t("homeCtaSnatch")}
        </Link>
      </motion.nav>
    </div>
  );
}
