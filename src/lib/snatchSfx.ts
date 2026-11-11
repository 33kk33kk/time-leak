/**
 * Snatch SFX — thin wrapper over shared multi-layer game audio.
 */

import {
  playGameSfx,
  unlockGameAudio,
  type GameSfxKind,
} from "@/lib/gameAudio";

export type SfxKind = Extract<
  GameSfxKind,
  | "tick"
  | "heartbeat"
  | "lock"
  | "whoosh"
  | "slam"
  | "compare"
  | "winRound"
  | "loseRound"
  | "tie"
  | "victory"
  | "defeat"
  | "bonus"
  | "step"
>;

export function unlockSnatchSfx(): void {
  unlockGameAudio();
}

export function playSnatchSfx(kind: SfxKind): void {
  playGameSfx(kind);
}
