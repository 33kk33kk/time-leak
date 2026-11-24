/**
 * Cold launch always finishes on Home. MainTabs ignores the last URL tab
 * until LaunchSplash releases this lock.
 */

export const SPLASH_DONE_EVENT = "time-leak:splash-done";

let homeLock = true;

export function isSplashHomeLock(): boolean {
  return homeLock;
}

export function releaseSplashHomeLock(): void {
  if (!homeLock) return;
  homeLock = false;
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(SPLASH_DONE_EVENT));
  } catch {
    /* */
  }
}
