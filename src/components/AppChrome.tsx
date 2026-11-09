"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";
import { LifeChip } from "@/components/LifeChip";
import { DeathOverlay } from "@/components/DeathOverlay";
import { SceneAtmosphere } from "@/components/SceneAtmosphere";
import { springSnappy } from "@/lib/motion";

export function AppChrome({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();

  const links = [
    { href: "/", label: t("navHome") },
    { href: "/snatch", label: t("navSnatch") },
    { href: "/invest", label: t("navInvest") },
  ] as const;

  return (
    <div
      className="relative min-h-dvh"
      style={{
        ["--app-chrome-h" as string]:
          "calc(env(safe-area-inset-top) + 6.5rem)",
      }}
    >
      <SceneAtmosphere />

      <header
        className="chrome-glass sticky top-0 z-40 border-b border-[color:var(--line)]"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex max-w-md items-center gap-2 px-3 py-2">
          <Link
            href="/"
            prefetch={false}
            className="group relative shrink-0"
          >
            <motion.span
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={springSnappy}
              className="font-display text-[1.85rem] leading-none tracking-[0.12em] text-[color:var(--ink)]"
            >
              {t("brand")}
            </motion.span>
            <span
              aria-hidden
              className="absolute -bottom-0.5 left-0 h-px w-full origin-left scale-x-100 bg-[color:var(--accent)] transition group-active:scale-x-75"
            />
          </Link>
          <div className="ml-auto">
            <LifeChip compact />
          </div>
        </div>

        <nav
          className="mx-auto grid max-w-md grid-cols-3 gap-1 px-2 pb-2"
          aria-label="Primary"
        >
          {links.map((link) => {
            const active =
              link.href === "/"
                ? pathname === "/"
                : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                prefetch={false}
                className={`relative flex min-h-11 items-center justify-center px-1 text-center text-[13px] font-semibold tracking-wide transition ${
                  active
                    ? "text-[color:var(--death-ink)]"
                    : "text-[color:var(--muted)] active:text-[color:var(--ink)]"
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="tab-pill"
                    className="absolute inset-0 bg-[color:var(--accent)]"
                    transition={springSnappy}
                  />
                ) : (
                  <span className="absolute inset-0 bg-[color:var(--surface)]" />
                )}
                <span className="relative z-[1]">{link.label}</span>
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-md pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        {children}
      </main>

      <DeathOverlay />
    </div>
  );
}
