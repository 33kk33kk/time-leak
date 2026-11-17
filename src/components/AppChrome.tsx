"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { LifeChip } from "@/components/LifeChip";
import { DeathOverlay } from "@/components/DeathOverlay";
import { MainTabs } from "@/components/MainTabs";
import { SceneAtmosphere } from "@/components/SceneAtmosphere";
import { playGameSfx, unlockGameAudio } from "@/lib/gameAudio";
import { haptic } from "@/lib/haptics";
import { emitTabReset, tabFromHref } from "@/lib/tabReset";
import { useBgmOptional } from "@/components/BgmProvider";
import { FirstRunTutorial } from "@/components/FirstRunTutorial";
import { takeCrashRecovered } from "@/lib/crashGuard";
import { takeSnatchDisconnectToast } from "@/lib/snatchDisconnect";

export function AppChrome({ children: _children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const bgm = useBgmOptional();
  const pathname = usePathname();
  const router = useRouter();
  const coldHomeDone = useRef(false);
  const [launchNotice, setLaunchNotice] = useState<string | null>(null);
  void _children; // Routes are markers; screens stay mounted in MainTabs.

  useEffect(() => {
    const recovered = takeCrashRecovered();
    const dc = takeSnatchDisconnectToast();
    let text: string | null = null;
    if (recovered) text = t("crashRecovered");
    else if (dc) {
      const delta = dc.ratingAfter - dc.ratingBefore;
      text = t("snatchDisconnectToast", {
        before: dc.ratingBefore,
        after: dc.ratingAfter,
        signed: delta > 0 ? `+${delta}` : String(delta),
      });
    }
    if (!text) return;
    const id = window.setTimeout(() => setLaunchNotice(text), 3200);
    const hide = window.setTimeout(() => setLaunchNotice(null), 8200);
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(hide);
    };
  }, [t]);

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
        className="chrome-glass relative z-40 shrink-0"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex w-full items-center gap-3 px-4 py-2.5">
          <Link
            href="/"
            prefetch={false}
            className="group relative shrink-0"
          >
            <span className="font-display text-[1.7rem] leading-none tracking-[0.18em] text-[color:var(--ink)]">
              {t("brand")}
            </span>
            <span
              aria-hidden
              className="absolute -bottom-0.5 left-0 h-[2px] w-8 rounded-full bg-[color:var(--accent)] transition group-active:w-6"
            />
          </Link>
          <div className="ml-auto flex items-center gap-1.5">
            {bgm && bgm.muted && bgm.sfxMuted ? (
              <span className="shrink-0 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide text-[color:var(--haze)]">
                {t("hitMuteHud")}
              </span>
            ) : null}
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
        className="chrome-glass relative z-40 shrink-0"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Primary"
      >
        <div className="tl-nav">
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
                data-active={active ? "1" : "0"}
                onClick={() => {
                  unlockGameAudio();
                  playGameSfx("tabSwitch");
                  haptic(8);
                  // Always reset the target tab to its default start screen
                  // (even when already active). Snatch mid-match is protected
                  // inside SnatchLobby.
                  emitTabReset(tabFromHref(link.href));
                }}
                className="tl-nav-item font-body"
              >
                {link.label}
              </Link>
            );
          })}
        </div>
      </nav>

      {launchNotice ? (
        <p
          role="status"
          className="pointer-events-none absolute inset-x-3 bottom-[calc(var(--app-bottom-nav-h,3.25rem)+0.75rem)] z-[120] tl-toast px-3 py-2.5 text-center text-[12px] font-semibold text-[color:var(--ink)]"
        >
          {launchNotice}
        </p>
      ) : null}

      <FirstRunTutorial />
      <DeathOverlay />
    </div>
  );
}
