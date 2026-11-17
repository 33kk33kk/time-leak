/**
 * First-run cross-tab tutorial. Local-only; skip is permanent.
 */

import { unlockFirstQuests } from "@/lib/firstQuests";
import { isFirstSession, snatchMatchesPlayed } from "@/lib/playLoop";
import { readSnatchStats } from "@/lib/playerStats";

export const TUTORIAL_KEY = "time-leak.tutorial.v1";

export type TutorialStatus = "pending" | "active" | "done" | "skipped";

export type TutorialState = {
  status: TutorialStatus;
  step: number;
};

const EMPTY: TutorialState = { status: "pending", step: 0 };

function readRaw(): TutorialState {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(TUTORIAL_KEY);
    if (!raw) return EMPTY;
    const o = JSON.parse(raw) as Partial<TutorialState>;
    const status: TutorialStatus =
      o.status === "active" ||
      o.status === "done" ||
      o.status === "skipped" ||
      o.status === "pending"
        ? o.status
        : "pending";
    const step = Math.max(0, Math.floor(Number(o.step) || 0));
    return { status, step };
  } catch {
    return EMPTY;
  }
}

function writeState(state: TutorialState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TUTORIAL_KEY, JSON.stringify(state));
  } catch {
    /* */
  }
}

export function readTutorial(): TutorialState {
  return readRaw();
}

/**
 * New profiles see the walkthrough. Existing play data is treated as done
 * so returning testers are not ambushed.
 */
export function shouldShowTutorial(): boolean {
  const s = readRaw();
  if (s.status === "done" || s.status === "skipped") return false;
  if (s.status === "active") return true;
  if (snatchMatchesPlayed(readSnatchStats()) > 0 || !isFirstSession()) {
    writeState({ status: "done", step: 0 });
    unlockFirstQuests();
    return false;
  }
  return true;
}

export function startTutorial(): TutorialState {
  const next: TutorialState = { status: "active", step: 0 };
  writeState(next);
  return next;
}

export function setTutorialStep(step: number): TutorialState {
  const next: TutorialState = {
    status: "active",
    step: Math.max(0, Math.floor(step)),
  };
  writeState(next);
  return next;
}

export function completeTutorial(): TutorialState {
  const next: TutorialState = { status: "done", step: 0 };
  writeState(next);
  unlockFirstQuests();
  return next;
}

export function skipTutorial(): TutorialState {
  const next: TutorialState = { status: "skipped", step: 0 };
  writeState(next);
  unlockFirstQuests();
  return next;
}
