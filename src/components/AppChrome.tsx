"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/components/I18nProvider";
import { LifeChip } from "@/components/LifeChip";
import { DeathOverlay } from "@/components/DeathOverlay";
import type { Locale } from "@/lib/i18n/messages";

function LangSwitch() {
  const { locale, setLocale, t } = useI18n();
  const options: Locale[] = ["ja", "en"];
  return (
    <div
      className="flex overflow-hidden border border-[color:var(--line)] text-[11px] font-semibold tracking-wider"
      role="group"
      aria-label="Language"
    >
      {options.map((opt) => {
        const active = locale === opt;
        return (
          <button
            key={opt}
            type="button"
            onClick={() => setLocale(opt)}
            className={`px-2 py-1 transition ${
              active
                ? "bg-[color:var(--ink)] text-[color:var(--bg-0)]"
                : "bg-transparent text-[color:var(--muted)] hover:text-[color:var(--ink)]"
            }`}
          >
            {opt === "ja" ? t("langJa") : t("langEn")}
          </button>
        );
      })}
    </div>
  );
}

export function AppChrome({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();

  const links = [
    { href: "/", label: t("navLife") },
    { href: "/invest", label: t("navInvest") },
    { href: "/snatch", label: t("navSnatch") },
  ] as const;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[color:var(--line)] bg-[color:var(--header-bg)] backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:gap-5 sm:px-6">
          <Link
            href="/"
            className="shrink-0 font-display text-xl tracking-[0.06em] text-[color:var(--ink)] sm:text-2xl"
          >
            {t("brand")}
          </Link>

          <nav className="hidden items-center gap-4 text-sm sm:flex">
            {links.map((link) => {
              const active =
                link.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`tracking-wide transition ${
                    active
                      ? "text-[color:var(--accent)]"
                      : "text-[color:var(--muted)] hover:text-[color:var(--ink)]"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <LifeChip />
            <LangSwitch />
          </div>
        </div>

        <nav className="flex gap-1 border-t border-[color:var(--line)] px-4 py-2 sm:hidden">
          {links.map((link) => {
            const active =
              link.href === "/"
                ? pathname === "/"
                : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex-1 py-1.5 text-center text-xs tracking-wide ${
                  active
                    ? "text-[color:var(--accent)]"
                    : "text-[color:var(--muted)]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="relative">{children}</main>
      <DeathOverlay />
    </>
  );
}
