/**
 * Soft tension BGM — royalty-free generated loop in public/audio/.
 */

export const BGM_MUTE_KEY = "time-leak.bgmMuted";
export const BGM_SRC_OGG = "/audio/time-tension-loop.ogg";
export const BGM_SRC_MP3 = "/audio/time-tension-loop.mp3";

export type BgmIntensity = "soft" | "normal" | "climax";

const VOLUME: Record<BgmIntensity, number> = {
  soft: 0.18,
  normal: 0.28,
  climax: 0.12, // duck during Snatch climax
};

export function readBgmMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(BGM_MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeBgmMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BGM_MUTE_KEY, muted ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function volumeFor(intensity: BgmIntensity, muted: boolean): number {
  if (muted) return 0;
  return VOLUME[intensity];
}
