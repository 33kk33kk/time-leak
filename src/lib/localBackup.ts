/**
 * Local account backup — export / import all `time-leak*` storage keys.
 * No cloud; file stays on this device.
 */

export const BACKUP_KIND = "time-leak-backup";
export const BACKUP_VERSION = 1;

export type LocalBackupFile = {
  kind: typeof BACKUP_KIND;
  v: number;
  exportedAt: string;
  keys: Record<string, string>;
};

function isProgressKey(k: string): boolean {
  if (!k.startsWith("time-leak")) return false;
  if (k.startsWith("time-leak.crashGuard.")) return false;
  if (k.startsWith("time-leak.snatchDisconnect")) return false;
  if (k.startsWith("time-leak.snatchInFlight")) return false;
  return true;
}

function collect(store: Storage): Record<string, string> {
  const keys: Record<string, string> = {};
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (!k || !isProgressKey(k)) continue;
    const v = store.getItem(k);
    if (v != null) keys[k] = v;
  }
  return keys;
}

export function exportLocalBackup(): LocalBackupFile {
  const keys =
    typeof window === "undefined" ? {} : collect(window.localStorage);
  return {
    kind: BACKUP_KIND,
    v: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    keys,
  };
}

export function downloadLocalBackup(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const blob = new Blob([JSON.stringify(exportLocalBackup(), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `time-leak-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
    return true;
  } catch {
    return false;
  }
}

export function parseLocalBackup(raw: string): LocalBackupFile | null {
  try {
    const o = JSON.parse(raw) as Partial<LocalBackupFile>;
    if (o.kind !== BACKUP_KIND) return null;
    if (typeof o.v !== "number" || o.v < 1) return null;
    if (!o.keys || typeof o.keys !== "object") return null;
    const keys: Record<string, string> = {};
    for (const [k, v] of Object.entries(o.keys)) {
      if (!k.startsWith("time-leak")) continue;
      if (typeof v !== "string") continue;
      keys[k] = v;
    }
    return {
      kind: BACKUP_KIND,
      v: BACKUP_VERSION,
      exportedAt: typeof o.exportedAt === "string" ? o.exportedAt : "",
      keys,
    };
  } catch {
    return null;
  }
}

export function applyLocalBackup(file: LocalBackupFile): number {
  if (typeof window === "undefined") return 0;
  const store = window.localStorage;
  const drop: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && k.startsWith("time-leak")) drop.push(k);
  }
  for (const k of drop) store.removeItem(k);
  let n = 0;
  for (const [k, v] of Object.entries(file.keys)) {
    store.setItem(k, v);
    n += 1;
  }
  return n;
}
