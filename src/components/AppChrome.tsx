"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/components/I18nProvider";
import { LifeChip } from "@/components/LifeChip";
import { DeathOverlay } from "@/components/DeathOverlay";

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
      style={{
        // Invest genre tabs stick just under sticky chrome.
        ["--app-chrome-h" as string]:
          "calc(env(safe-area-inset-top) + 6.25rem)",
      }}
    >
      <header
        className="sticky top-0 z-40 border-b border-[color:var(--line)] bg-[color:var(--header-bg)] backdrop-blur-md"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex max-w-md items-center gap-2 px-3 py-2">
          <Link
            href="/"
            prefetch={false}
            className="shrink-0 font-display text-2xl tracking-[0.08em] text-[color:var(--ink)]"
          >
            {t("brand")}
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
                className={`flex min-h-11 items-center justify-center rounded-sm px-1 text-center text-[13px] font-semibold tracking-wide transition ${
                  active
                    ? "bg-[color:var(--accent)] text-[color:var(--death-ink)]"
                    : "bg-[color:var(--surface)] text-[color:var(--muted)] active:bg-[color:var(--surface-strong)]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="relative mx-auto w-full max-w-md pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        {children}
      </main>

      <DeathOverlay />
    </div>
  );
}
