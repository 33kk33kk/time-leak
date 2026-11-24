"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { HomeScreen } from "@/components/HomeScreen";

export type MainTabId = "home" | "snatch" | "invest" | "territory";

const SnatchLobby = dynamic(
  () =>
    import("@/components/SnatchLobby").then((m) => m.SnatchLobby),
  { ssr: false }
);
const InvestPanel = dynamic(
  () =>
    import("@/components/InvestPanel").then((m) => m.InvestPanel),
  { ssr: false }
);
const TerritoryPanel = dynamic(
  () =>
    import("@/components/TerritoryPanel").then((m) => m.TerritoryPanel),
  { ssr: false }
);

export function tabFromPath(pathname: string): MainTabId {
  if (pathname.startsWith("/snatch")) return "snatch";
  if (pathname.startsWith("/invest")) return "invest";
  if (pathname.startsWith("/territory")) return "territory";
  return "home";
}

type WarmPhase = "cold" | "warming" | "warm";

function paneClass(
  active: boolean,
  scroll: "auto" | "hidden",
  phase: WarmPhase,
  hide: "prepaint" | "skip-paint" = "skip-paint"
): string {
  const contain =
    hide === "prepaint"
      ? " [contain:layout_paint_style] [isolation:isolate]"
      : "";
  if (active) {
    const base =
      scroll === "auto"
        ? "flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-3"
        : "flex min-h-0 flex-1 flex-col overflow-hidden overflow-x-hidden";
    return base + contain;
  }
  // Keep Snatch laid out (opacity 0) so first tab click is a visibility
  // toggle, not a content-visibility recast that stalls LifeChip.
  if (phase === "warming" || hide === "prepaint") {
    return (
      "pointer-events-none absolute inset-0 overflow-hidden opacity-0" + contain
    );
  }
  return scroll === "auto"
    ? "pointer-events-none absolute inset-0 overflow-x-hidden overflow-y-auto [content-visibility:hidden] [contain-intrinsic-size:auto_844px]"
    : "pointer-events-none absolute inset-0 overflow-hidden overflow-x-hidden [content-visibility:hidden] [contain-intrinsic-size:auto_844px]";
}

function scheduleIdle(cb: () => void, timeout = 2400): () => void {
  const w = window as Window & {
    requestIdleCallback?: (
      fn: IdleRequestCallback,
      opts?: { timeout: number }
    ) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof w.requestIdleCallback === "function") {
    const id = w.requestIdleCallback(() => cb(), { timeout });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(cb, 160);
  return () => window.clearTimeout(id);
}

function finishWarm(setPhase: (p: WarmPhase) => void): () => void {
  let cancelled = false;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!cancelled) setPhase("warm");
    });
  });
  return () => {
    cancelled = true;
  };
}

/**
 * Home paints first. Snatch / Invest / Territory mount on idle (or on click)
 * so the first tab switch is a visibility toggle, not a cold mount.
 */
export function MainTabs() {
  const pathname = usePathname();
  const tab = tabFromPath(pathname);
  const [snatchPhase, setSnatchPhase] = useState<WarmPhase>(
    tab === "snatch" ? "warm" : "cold"
  );
  const [investPhase, setInvestPhase] = useState<WarmPhase>(
    tab === "invest" ? "warm" : "cold"
  );
  const [territoryPhase, setTerritoryPhase] = useState<WarmPhase>(
    tab === "territory" ? "warm" : "cold"
  );

  useEffect(() => {
    if (tab === "snatch") setSnatchPhase((p) => (p === "cold" ? "warm" : p));
    if (tab === "invest") setInvestPhase((p) => (p === "cold" ? "warm" : p));
    if (tab === "territory")
      setTerritoryPhase((p) => (p === "cold" ? "warm" : p));
  }, [tab]);

  useEffect(() => {
    const cancels: Array<() => void> = [];
    // Snatch first: pre-mount as soon as Home has painted so a quick tab
    // click does not cold-start the lobby on the LifeChip 100Hz thread.
    let snatchRaf2 = 0;
    const snatchRaf1 = window.requestAnimationFrame(() => {
      snatchRaf2 = window.requestAnimationFrame(() => {
        void import("@/components/SnatchLobby");
        setSnatchPhase((p) => (p === "cold" ? "warming" : p));
      });
    });
    cancels.push(() => {
      window.cancelAnimationFrame(snatchRaf1);
      window.cancelAnimationFrame(snatchRaf2);
    });
    const start = window.setTimeout(() => {
      cancels.push(
        scheduleIdle(() => {
          void import("@/components/InvestPanel");
          void import("@/components/TerritoryPanel");
          const investId = window.setTimeout(() => {
            setInvestPhase((p) => (p === "cold" ? "warming" : p));
          }, 90);
          const terrId = window.setTimeout(() => {
            setTerritoryPhase((p) => (p === "cold" ? "warming" : p));
          }, 200);
          cancels.push(() => {
            window.clearTimeout(investId);
            window.clearTimeout(terrId);
          });
        })
      );
    }, 420);
    cancels.push(() => window.clearTimeout(start));
    return () => cancels.forEach((c) => c());
  }, []);

  useEffect(() => {
    if (snatchPhase !== "warming") return;
    return finishWarm(setSnatchPhase);
  }, [snatchPhase]);
  useEffect(() => {
    if (investPhase !== "warming") return;
    return finishWarm(setInvestPhase);
  }, [investPhase]);
  useEffect(() => {
    if (territoryPhase !== "warming") return;
    return finishWarm(setTerritoryPhase);
  }, [territoryPhase]);

  const showSnatch = snatchPhase !== "cold" || tab === "snatch";
  const showInvest = investPhase !== "cold" || tab === "invest";
  const showTerritory = territoryPhase !== "cold" || tab === "territory";

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden overflow-x-hidden">
      <div
        className={paneClass(tab === "home", "auto", "warm")}
        aria-hidden={tab !== "home"}
        inert={tab !== "home" ? true : undefined}
        data-main-tab="home"
        data-tab-active={tab === "home" ? "1" : "0"}
      >
        <HomeScreen active={tab === "home"} />
      </div>

      <div
        className={paneClass(
          tab === "snatch",
          "hidden",
          snatchPhase,
          "prepaint"
        )}
        aria-hidden={tab !== "snatch"}
        inert={tab !== "snatch" ? true : undefined}
        data-main-tab="snatch"
        data-scene="snatch"
        data-tab-active={tab === "snatch" ? "1" : "0"}
      >
        <div className="snatch-fit px-3 pt-2 sm:px-4">
          {showSnatch ? (
            <SnatchLobby
              active={tab === "snatch"}
              warmed={snatchPhase !== "cold"}
            />
          ) : null}
        </div>
      </div>

      <div
        className={paneClass(tab === "invest", "hidden", investPhase)}
        aria-hidden={tab !== "invest"}
        inert={tab !== "invest" ? true : undefined}
        data-main-tab="invest"
        data-tab-active={tab === "invest" ? "1" : "0"}
      >
        <div className="relative flex min-h-0 flex-1 flex-col px-3 pb-2 pt-2 sm:px-4">
          {showInvest ? (
            <InvestPanel
              active={tab === "invest"}
              warmed={investPhase !== "cold"}
            />
          ) : null}
        </div>
      </div>

      <div
        className={paneClass(tab === "territory", "hidden", territoryPhase)}
        aria-hidden={tab !== "territory"}
        inert={tab !== "territory" ? true : undefined}
        data-main-tab="territory"
        data-tab-active={tab === "territory" ? "1" : "0"}
      >
        <div className="relative flex min-h-0 flex-1 flex-col px-3 pb-2 pt-2 sm:px-4">
          {showTerritory ? (
            <TerritoryPanel
              active={tab === "territory"}
              warmed={territoryPhase !== "cold"}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default MainTabs;
