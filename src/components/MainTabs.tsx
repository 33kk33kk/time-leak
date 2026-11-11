"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { HomeScreen } from "@/components/HomeScreen";
import { InvestPanel } from "@/components/InvestPanel";
import { SnatchLobby } from "@/components/SnatchLobby";

export type MainTabId = "home" | "snatch" | "invest";

export function tabFromPath(pathname: string): MainTabId {
  if (pathname.startsWith("/snatch")) return "snatch";
  if (pathname.startsWith("/invest")) return "invest";
  return "home";
}

/**
 * Keep visited Home / Snatch / Invest panes mounted so bottom-tab switches
 * don't remount screens (root cause of Home→* flash: full page remount +
 * scroll reset + Home-only atmosphere hard-cut). First visit mounts once;
 * later switches only toggle visibility.
 */
export function MainTabs() {
  const pathname = usePathname();
  const tab = tabFromPath(pathname);
  const [mounted, setMounted] = useState<Record<MainTabId, boolean>>(() => ({
    home: tab === "home",
    snatch: tab === "snatch",
    invest: tab === "invest",
  }));

  useEffect(() => {
    setMounted((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
  }, [tab]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {mounted.home ? (
        <div
          className={
            tab === "home"
              ? "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-3"
              : "pointer-events-none invisible absolute inset-0 overflow-y-auto"
          }
          aria-hidden={tab !== "home"}
          data-main-tab="home"
        >
          <HomeScreen />
        </div>
      ) : null}

      {mounted.snatch ? (
        <div
          className={
            tab === "snatch"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "pointer-events-none invisible absolute inset-0 overflow-hidden"
          }
          aria-hidden={tab !== "snatch"}
          data-main-tab="snatch"
          data-scene="snatch"
        >
          <div className="snatch-fit px-3 pt-2 sm:px-4">
            <SnatchLobby />
          </div>
        </div>
      ) : null}

      {mounted.invest ? (
        <div
          className={
            tab === "invest"
              ? "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-3"
              : "pointer-events-none invisible absolute inset-0 overflow-y-auto"
          }
          aria-hidden={tab !== "invest"}
          data-main-tab="invest"
        >
          <div className="relative px-3 pb-4 pt-2 sm:px-4">
            <InvestPanel />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default MainTabs;
