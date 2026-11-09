"use client";

import { usePathname } from "next/navigation";

export type SceneMood = "home" | "invest" | "snatch";

function moodFromPath(pathname: string): SceneMood {
  if (pathname.startsWith("/snatch")) return "snatch";
  if (pathname.startsWith("/invest")) return "invest";
  return "home";
}

/**
 * Lightweight fixed atmosphere — gradients + soft grid only.
 * No blur filters, blend modes, or continuous CSS animations (mobile FPS).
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
      <div className="absolute inset-0 bg-atm-base" />
      <div className="absolute inset-0 bg-atm-texture opacity-50" />
      <div className="absolute inset-0 bg-atm-vignette" />

      {mood === "home" ? (
        <>
          <div className="absolute inset-0 bg-atm-home-wash" />
          <div className="absolute inset-x-0 top-[16%] h-px bg-[color:var(--accent)]/30" />
          <div className="absolute inset-x-[10%] top-[16.45%] h-px bg-white/30" />
        </>
      ) : null}

      {mood === "invest" ? (
        <>
          <div className="absolute inset-0 bg-atm-invest-wash" />
          <div className="absolute inset-x-0 top-0 h-[40%] bg-atm-invest-board" />
        </>
      ) : null}

      {mood === "snatch" ? (
        <>
          <div className="absolute inset-0 bg-atm-snatch-wash" />
          <div className="absolute inset-0 bg-atm-snatch-hot" />
          <div className="absolute inset-0 bg-atm-snatch-vignette" />
        </>
      ) : null}
    </div>
  );
}

export default SceneAtmosphere;
