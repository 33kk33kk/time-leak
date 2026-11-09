"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useI18n } from "@/components/I18nProvider";
import { LifeChip } from "@/components/LifeChip";
import { DeathOverlay } from "@/components/DeathOverlay";
import { SceneAtmosphere } from "@/components/SceneAtmosphere";

export function AppChrome({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const isSnatch = pathname.startsWith("/snatch");
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  const links = [
    { href: "/", label: t("navHome") },
    { href: "/snatch", label: t("navSnatch") },
    { href: "/invest", label: t("navInvest") },
  ] as const;

  useEffect(() => {
    const header = headerRef.current;
    const root = rootRef.current;
    if (!header || !root) return;
    const apply = () => {
      root.style.setProperty("--app-chrome-h", `${header.offsetHeight}px`);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={rootRef}
      className={`relative flex flex-1 flex-col ${
        isSnatch ? "h-full min-h-0 overflow-hidden" : "min-h-full"
      }`}
      style={{
        ["--app-chrome-h" as string]:
          "calc(env(safe-area-inset-top) + 6.25rem)",
      }}
    >
      <SceneAtmosphere />

      <header
        ref={headerRef}
        className="chrome-glass sticky top-0 z-40 shrink-0 border-b border-[color:var(--line)]"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex w-full items-center gap-2 px-3 py-2">
          <Link
            href="/"
            prefetch={false}
            className="group relative shrink-0"
          >
            <span className="font-display text-[1.85rem] leading-none tracking-[0.12em] text-[color:var(--ink)]">
              {t("brand")}
            </span>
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
          className="mx-auto grid w-full grid-cols-3 gap-1 px-2 pb-2"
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
                <span
                  className={`absolute inset-0 ${
                    active
                      ? "bg-[color:var(--accent)]"
                      : "bg-[color:var(--surface)]"
                  }`}
                />
                <span className="relative z-[1]">{link.label}</span>
              </Link>
            );
          })}
        </nav>
      </header>

      <main
        className={`relative z-10 mx-auto flex w-full min-h-0 flex-col ${
          isSnatch
            ? "flex-1 overflow-hidden pb-[env(safe-area-inset-bottom)]"
            : "pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        }`}
      >
        {children}
      </main>

      <DeathOverlay />
    </div>
  );
}
