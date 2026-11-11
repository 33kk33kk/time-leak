/**
 * Soft tension BGM — royalty-free generated loop in public/audio/.
 * Default unmuted; volumes tuned so Try Live hears music after first tap.
 */

import {
  AUDIO_LEVEL_GAIN,
  readBgmVolumeLevel,
  type AudioLevel,
} from "@/lib/gameAudio";

export const BGM_MUTE_KEY = "time-leak.bgmMuted";
export const BGM_SRC_OGG = "/audio/time-tension-loop.ogg";
export const BGM_SRC_MP3 = "/audio/time-tension-loop.mp3";

export type BgmIntensity = "soft" | "normal" | "climax";

/** Base audible levels before user volume multiplier (Try Live-tuned). */
const VOLUME: Record<BgmIntensity, number> = {
  soft: 0.48,
  normal: 0.58,
  climax: 0.52,
};

export function readBgmMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    // Default ON — only mute when the user explicitly chose OFF.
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

export function volumeFor(
  intensity: BgmIntensity,
  muted: boolean,
  level: AudioLevel = readBgmVolumeLevel()
): number {
  if (muted) return 0;
  return VOLUME[intensity] * AUDIO_LEVEL_GAIN[level];
}

/** Scene defaults — arena may raise to climax during reveal. */
export function intensityForPath(pathname: string): BgmIntensity {
  if (pathname.startsWith("/snatch")) return "normal";
  if (pathname.startsWith("/invest")) return "normal";
  return "soft";
}
