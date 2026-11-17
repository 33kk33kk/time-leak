"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { HomeScreen } from "@/components/HomeScreen";
import { InvestPanel } from "@/components/InvestPanel";
import { SnatchLobby } from "@/components/SnatchLobby";
import { TerritoryPanel } from "@/components/TerritoryPanel";

export type MainTabId = "home" | "snatch" | "invest" | "territory";

export function tabFromPath(pathname: string): MainTabId {
  if (pathname.startsWith("/snatch")) return "snatch";
  if (pathname.startsWith("/invest")) return "invest";
  if (pathname.startsWith("/territory")) return "territory";
  return "home";
}

function paneClass(active: boolean, scroll: "auto" | "hidden"): string {
  // Keep all panes mounted. Inactive panes skip paint via content-visibility
  // (cheaper than opacity crossfade / layout thrash) while preserving scroll.
  if (active) {
    return scroll === "auto"
      ? "flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-3"
      : "flex min-h-0 flex-1 flex-col overflow-hidden overflow-x-hidden";
  }
  return scroll === "auto"
    ? "pointer-events-none absolute inset-0 overflow-x-hidden overflow-y-auto [content-visibility:hidden] [contain-intrinsic-size:auto_844px]"
    : "pointer-events-none absolute inset-0 overflow-hidden overflow-x-hidden [content-visibility:hidden] [contain-intrinsic-size:auto_844px]";
}

/**
 * Eager keep-alive for Home / Snatch / Invest.
 * All three mount once on first paint so Home→* never cold-mounts a tab;
 * switches only toggle visibility + content-visibility (no remount, no
 * suspense boundary, no atmosphere hard-cut).
 */
export function MainTabs() {
  const pathname = usePathname();
  const tab = tabFromPath(pathname);
  const [sawInvest, setSawInvest] = useState(false);
  const [sawTerritory, setSawTerritory] = useState(false);

  useEffect(() => {
    if (tab === "invest") setSawInvest(true);
    if (tab === "territory") setSawTerritory(true);
  }, [tab]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden overflow-x-hidden">
      <div
        className={paneClass(tab === "home", "auto")}
        aria-hidden={tab !== "home"}
        inert={tab !== "home" ? true : undefined}
        data-main-tab="home"
        data-tab-active={tab === "home" ? "1" : "0"}
      >
        <HomeScreen active={tab === "home"} />
      </div>

      <div
        className={paneClass(tab === "snatch", "hidden")}
        aria-hidden={tab !== "snatch"}
        inert={tab !== "snatch" ? true : undefined}
        data-main-tab="snatch"
        data-scene="snatch"
        data-tab-active={tab === "snatch" ? "1" : "0"}
      >
        <div className="snatch-fit px-3 pt-2 sm:px-4">
          <SnatchLobby active={tab === "snatch"} />
        </div>
      </div>

      <div
        className={paneClass(tab === "invest", "hidden")}
        aria-hidden={tab !== "invest"}
        inert={tab !== "invest" ? true : undefined}
        data-main-tab="invest"
        data-tab-active={tab === "invest" ? "1" : "0"}
      >
        {/* overflow-hidden host — list scrolls inside InvestPanel; detail fits viewport. */}
        <div className="relative flex min-h-0 flex-1 flex-col px-3 pb-2 pt-2 sm:px-4">
          {sawInvest ? <InvestPanel active={tab === "invest"} /> : null}
        </div>
      </div>

      <div
        className={paneClass(tab === "territory", "hidden")}
        aria-hidden={tab !== "territory"}
        inert={tab !== "territory" ? true : undefined}
        data-main-tab="territory"
        data-tab-active={tab === "territory" ? "1" : "0"}
      >
        <div className="relative flex min-h-0 flex-1 flex-col px-3 pb-2 pt-2 sm:px-4">
          {sawTerritory ? (
            <TerritoryPanel active={tab === "territory"} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default MainTabs;
