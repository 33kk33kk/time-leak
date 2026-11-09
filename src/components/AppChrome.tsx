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
            className={`min-h-10 min-w-10 px-2.5 py-2 transition ${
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
      <header
        className="sticky top-0 z-40 border-b border-[color:var(--line)] bg-[color:var(--header-bg)] backdrop-blur-md"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex max-w-md items-center gap-2 px-3 py-2.5">
          <Link
            href="/"
            className="shrink-0 font-display text-2xl tracking-[0.08em] text-[color:var(--ink)]"
          >
            {t("brand")}
          </Link>

          <div className="ml-auto flex items-center gap-2">
            <LifeChip compact />
            <LangSwitch />
          </div>
        </div>
      </header>

      <main
        className="relative mx-auto w-full max-w-md pb-[calc(4.75rem+env(safe-area-inset-bottom))]"
      >
        {children}
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[color:var(--line)] bg-[color:var(--header-bg)] backdrop-blur-md"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Primary"
      >
        <div className="mx-auto flex max-w-md">
          {links.map((link) => {
            const active =
              link.href === "/"
                ? pathname === "/"
                : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex min-h-14 flex-1 items-center justify-center text-sm font-medium tracking-wide transition ${
                  active
                    ? "text-[color:var(--accent)]"
                    : "text-[color:var(--muted)]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </div>
      </nav>

      <DeathOverlay />
    </>
  );
}
