"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useI18n } from "@/components/I18nProvider";
import { LifeChip } from "@/components/LifeChip";
import { DeathOverlay } from "@/components/DeathOverlay";
import { MainTabs } from "@/components/MainTabs";
import { SceneAtmosphere } from "@/components/SceneAtmosphere";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import { markAppAway, markAppReturn } from "@/lib/idleReturnSignal";
import { emitTabReset, tabFromHref } from "@/lib/tabReset";

export function AppChrome({ children: _children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const coldHomeDone = useRef(false);
  void _children; // Routes are markers; screens stay mounted in MainTabs.

  // Cold document start (layout remount): always land on Home — ignore last URL tab.
  // Client Link switches do not remount AppChrome, so in-session tab memory stays.
  useEffect(() => {
    if (coldHomeDone.current) return;
    coldHomeDone.current = true;
    const path = window.location.pathname || "/";
    if (path !== "/") {
      emitTabReset("home");
      router.replace("/");
    }
  }, [router]);

  // Always-on away/return latch so idle claim works from any tab.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") markAppAway();
      else markAppReturn();
    };
    const onBlur = () => markAppAway();
    const onFocus = () => markAppReturn();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const links = [
    { href: "/", label: t("navHome") },
    { href: "/snatch", label: t("navSnatch") },
    { href: "/invest", label: t("navInvest") },
    { href: "/territory", label: t("navTerritory") },
  ] as const;

  return (
    <div
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        ["--app-chrome-h" as string]: "0px",
        ["--app-bottom-nav-h" as string]:
          "calc(3.25rem + env(safe-area-inset-bottom))",
      }}
    >
      <SceneAtmosphere />

      {/* Top: brand + life only */}
      <header
        className="chrome-glass relative z-40 shrink-0 shadow-[0_1px_0_0_var(--line)]"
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
      </header>

      {/* Stable overflow host — each tab pane owns its own scroll. */}
      <main className="relative z-10 mx-auto flex w-full min-h-0 flex-1 flex-col overflow-hidden">
        <MainTabs />
      </main>

      {/* Bottom primary tabs — thumb-friendly */}
      <nav
        className="chrome-glass relative z-40 shrink-0 shadow-[0_-1px_0_0_var(--line)]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Primary"
      >
        <div className="mx-auto grid w-full grid-cols-4 gap-1 px-1.5 py-1.5">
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
                onClick={() => {
                  unlockGameAudio();
                  playGameSfx("tabSwitch");
                  // Always reset the target tab to its default start screen
                  // (even when already active). Snatch mid-match is protected
                  // inside SnatchLobby.
                  emitTabReset(tabFromHref(link.href));
                }}
                className={`relative flex min-h-11 items-center justify-center px-0.5 text-center text-[12px] font-semibold tracking-wide transition sm:text-[13px] ${
                  active
                    ? "text-[color:var(--death-ink)]"
                    : "text-[color:var(--ink)] active:text-[color:var(--ink)]"
                }`}
              >
                <span
                  className={`absolute inset-0 ${
                    active
                      ? "bg-[color:var(--accent)]"
                      : "bg-[color:var(--surface-strong)]"
                  }`}
                />
                <span className="relative z-[1]">{link.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <DeathOverlay />
    </div>
  );
}
