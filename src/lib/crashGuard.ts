/**
 * Snapshot progress before risky ops. Unknown errors restore the last snapshot
 * and reload. Disconnect / known flashes do not use this path.
 */

import {
  applyLocalBackup,
  exportLocalBackup,
  parseLocalBackup,
  type LocalBackupFile,
} from "@/lib/localBackup";

export const CRASH_SNAPSHOT_KEY = "time-leak.crashGuard.snapshot.v1";
export const CRASH_ARMED_KEY = "time-leak.crashGuard.armed.v1";
export const CRASH_PENDING_KEY = "time-leak.crashGuard.pending.v1";
const RESTORE_LOCK = "time-leak.crashGuard.lock";

function store(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveCrashSnapshot(): boolean {
  const ls = store();
  if (!ls) return false;
  try {
    const file = exportLocalBackup();
    ls.setItem(CRASH_SNAPSHOT_KEY, JSON.stringify(file));
    ls.setItem(CRASH_ARMED_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

export function disarmCrashSnapshot(): void {
  store()?.removeItem(CRASH_ARMED_KEY);
}

function readSnapshot(): LocalBackupFile | null {
  const raw = store()?.getItem(CRASH_SNAPSHOT_KEY);
  if (!raw) return null;
  return parseLocalBackup(raw);
}

export function takeCrashRecovered(): boolean {
  const ls = store();
  if (!ls) return false;
  const pending = ls.getItem(CRASH_PENDING_KEY) === "1";
  if (pending) ls.removeItem(CRASH_PENDING_KEY);
  return pending;
}

function ignoreErrorMessage(msg: string): boolean {
  return /resizeobserver|hydration|chunkload|loading chunk|script error|cancelled|abort/i.test(
    msg
  );
}

/** Restore last snapshot and reload. Returns true if a reload was triggered. */
export function recoverFromUnknownError(reason?: string): boolean {
  if (typeof window === "undefined") return false;
  if (reason && ignoreErrorMessage(reason)) return false;
  const ls = store();
  if (!ls) return false;
  if (ls.getItem(CRASH_ARMED_KEY) !== "1") return false;
  try {
    if (window.sessionStorage.getItem(RESTORE_LOCK) === "1") return false;
    window.sessionStorage.setItem(RESTORE_LOCK, "1");
  } catch {
    /* */
  }
  const snap = readSnapshot();
  if (!snap) {
    ls.removeItem(CRASH_ARMED_KEY);
    return false;
  }
  try {
    applyLocalBackup(snap);
    ls.setItem(CRASH_PENDING_KEY, "1");
    ls.removeItem(CRASH_ARMED_KEY);
  } catch {
    return false;
  }
  window.setTimeout(() => window.location.reload(), 0);
  return true;
}

/** Settings demo: mark a recover and reload (no invented support URL). */
export function simulateCrashRecover(): boolean {
  if (!saveCrashSnapshot()) return false;
  const ls = store();
  if (!ls) return false;
  try {
    ls.setItem(CRASH_PENDING_KEY, "1");
    ls.removeItem(CRASH_ARMED_KEY);
  } catch {
    return false;
  }
  window.setTimeout(() => window.location.reload(), 0);
  return true;
}

export function installCrashGuard(): () => void {
  if (typeof window === "undefined") return () => {};
  const onError = (e: ErrorEvent) => {
    recoverFromUnknownError(e.message || String(e.error ?? ""));
  };
  const onReject = (e: PromiseRejectionEvent) => {
    const reason = e.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === "string"
          ? reason
          : "unhandledrejection";
    recoverFromUnknownError(msg);
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onReject);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onReject);
  };
}
