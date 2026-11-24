"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { HomeScreen } from "@/components/HomeScreen";
import { SPLASH_DONE_EVENT } from "@/lib/splashBoot";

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

function paneClass(scroll: "auto" | "hidden"): string {
  return scroll === "auto"
    ? "tl-tab-pane overflow-x-hidden overflow-y-auto overscroll-contain pb-3"
    : "tl-tab-pane overflow-hidden overflow-x-hidden";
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

function splashIsOn(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.dataset.splashActive === "1"
  );
}

/**
 * Visible pane follows the URL. Splash only delays warming other tabs —
 * it must never pin the pane to Home after the scrim is gone.
 */
export function MainTabs() {
  const pathname = usePathname();
  const tab = tabFromPath(pathname);
  const [splashOn, setSplashOn] = useState(splashIsOn);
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
    const sync = () => setSplashOn(splashIsOn());
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-splash-active"],
    });
    window.addEventListener(SPLASH_DONE_EVENT, sync);
    return () => {
      obs.disconnect();
      window.removeEventListener(SPLASH_DONE_EVENT, sync);
    };
  }, []);

  useEffect(() => {
    if (tab === "snatch") setSnatchPhase((p) => (p === "cold" ? "warm" : p));
    if (tab === "invest") setInvestPhase((p) => (p === "cold" ? "warm" : p));
    if (tab === "territory")
      setTerritoryPhase((p) => (p === "cold" ? "warm" : p));
  }, [tab]);

  useEffect(() => {
    if (splashOn) return;
    const cancels: Array<() => void> = [];
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        void import("@/components/SnatchLobby");
        void import("@/components/InvestPanel");
        void import("@/components/TerritoryPanel");
        setSnatchPhase((p) => (p === "cold" ? "warming" : p));
        const investId = window.setTimeout(() => {
          setInvestPhase((p) => (p === "cold" ? "warming" : p));
        }, 40);
        const terrId = window.setTimeout(() => {
          setTerritoryPhase((p) => (p === "cold" ? "warming" : p));
        }, 80);
        cancels.push(() => {
          window.clearTimeout(investId);
          window.clearTimeout(terrId);
        });
      });
    });
    cancels.push(() => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    });
    return () => cancels.forEach((c) => c());
  }, [splashOn]);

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
        className={paneClass("auto")}
        aria-hidden={tab !== "home"}
        inert={tab !== "home" ? true : undefined}
        data-main-tab="home"
        data-tab-active={tab === "home" ? "1" : "0"}
      >
        <HomeScreen active={tab === "home"} />
      </div>

      <div
        className={paneClass("hidden")}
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
        className={paneClass("hidden")}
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
        className={paneClass("hidden")}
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
