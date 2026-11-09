"use client";

import { usePathname } from "next/navigation";

export type SceneMood = "home" | "invest" | "snatch";

function moodFromPath(pathname: string): SceneMood {
  if (pathname.startsWith("/snatch")) return "snatch";
  if (pathname.startsWith("/invest")) return "invest";
  return "home";
}

/**
 * Fixed, non-interactive atmospheric layer behind chrome.
 * Per-tab mood: Home prestige / Invest market floor / Snatch arena.
 */
export function SceneAtmosphere() {
  const pathname = usePathname();
  const mood = moodFromPath(pathname);

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      data-mood={mood}
    >
      {/* Base wash — cool chronometer stone (not cream / purple) */}
      <div className="absolute inset-0 bg-atm-base" />

      {/* Shared grain + ledger grid */}
      <div className="absolute inset-0 bg-atm-texture opacity-[0.72] mix-blend-multiply" />

      {/* Soft vignette — always on for depth */}
      <div className="absolute inset-0 bg-atm-vignette" />

      {/* Per-tab mood overlays */}
      {mood === "home" ? (
        <>
          <div className="absolute inset-0 bg-atm-home-wash" />
          <div className="atm-drift absolute -left-1/4 top-[-10%] h-[55%] w-[80%] bg-atm-home-flare" />
          <div className="atm-drift absolute bottom-[-8%] right-[-15%] h-[45%] w-[70%] bg-atm-home-ember [animation-delay:-6s]" />
          <div className="absolute inset-x-0 top-[16%] h-px bg-[color:var(--accent)]/35" />
          <div className="absolute inset-x-[10%] top-[16.45%] h-px bg-white/35" />
          <div className="absolute inset-x-[18%] bottom-[22%] h-px bg-[color:var(--steel)]/20" />
        </>
      ) : null}

      {mood === "invest" ? (
        <>
          <div className="absolute inset-0 bg-atm-invest-wash" />
          <div className="absolute inset-0 bg-atm-invest-floor opacity-70" />
          <div className="absolute inset-x-0 top-0 h-[42%] bg-atm-invest-board" />
          <div className="absolute bottom-0 left-0 right-0 h-[38%] bg-atm-invest-perspective" />
        </>
      ) : null}

      {mood === "snatch" ? (
        <>
          <div className="absolute inset-0 bg-atm-snatch-wash" />
          <div className="atm-pulse-hot absolute inset-0 bg-atm-snatch-hot" />
          <div className="absolute inset-0 opacity-40 scanline" />
          <div className="absolute left-1/2 top-[28%] h-[42%] w-[120%] -translate-x-1/2 -rotate-6 bg-atm-snatch-slash" />
          <div className="absolute inset-0 bg-atm-snatch-vignette" />
        </>
      ) : null}
    </div>
  );
}

export default SceneAtmosphere;
