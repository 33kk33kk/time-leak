"use client";

import { usePathname } from "next/navigation";
import { tabFromPath, type MainTabId } from "@/components/MainTabs";

export type SceneMood = MainTabId;

/**
 * Lightweight fixed atmosphere — gradients + soft grid only.
 * All mood washes stay mounted and crossfade so Home→other tabs
 * don't hard-cut Home-only chrome (accent rails) or flash the phone frame.
 */
export function SceneAtmosphere() {
  const pathname = usePathname();
  const mood = tabFromPath(pathname);

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      data-mood={mood}
    >
      <div className="absolute inset-0 bg-atm-base" />
      <div className="absolute inset-0 bg-atm-texture opacity-50" />
      <div className="absolute inset-0 bg-atm-vignette" />

      <div
        className={`absolute inset-0 transition-opacity duration-300 ease-out ${
          mood === "home" ? "opacity-100" : "opacity-0"
        }`}
      >
        <div className="absolute inset-0 bg-atm-home-wash" />
        <div className="absolute inset-x-0 top-[16%] h-px bg-[color:var(--accent)]/30" />
        <div className="absolute inset-x-[10%] top-[16.45%] h-px bg-white/30" />
      </div>

      <div
        className={`absolute inset-0 transition-opacity duration-300 ease-out ${
          mood === "invest" ? "opacity-100" : "opacity-0"
        }`}
      >
        <div className="absolute inset-0 bg-atm-invest-wash" />
        <div className="absolute inset-x-0 top-0 h-[40%] bg-atm-invest-board" />
      </div>

      <div
        className={`absolute inset-0 transition-opacity duration-300 ease-out ${
          mood === "snatch" ? "opacity-100" : "opacity-0"
        }`}
      >
        <div className="absolute inset-0 bg-atm-snatch-wash" />
        <div className="absolute inset-0 bg-atm-snatch-hot" />
        <div className="absolute inset-0 bg-atm-snatch-vignette" />
      </div>
    </div>
  );
}

export default SceneAtmosphere;
