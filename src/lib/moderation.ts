/**
 * Local mute + report. No servers — reports stay on device.
 */

export const MUTE_KEY = "time-leak.muted.v1";
export const REPORT_KEY = "time-leak.reports.v1";
export const BAN_KEY = "time-leak.banned.v1";
export const MOD_EVENT = "time-leak:moderation";

export type MuteEntry = {
  id: string;
  name: string;
  atMs: number;
};

export type ReportReason = "spam" | "abuse" | "cheat" | "other";

export type ReportEntry = {
  id: string;
  name: string;
  reason: ReportReason;
  note: string;
  atMs: number;
};

function emit(): void {
  try {
    window.dispatchEvent(new Event(MOD_EVENT));
  } catch {
    /* */
  }
}

function readMutes(): MuteEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(MUTE_KEY);
    if (!raw) return [];
    const o = JSON.parse(raw) as { list?: MuteEntry[] };
    if (!Array.isArray(o.list)) return [];
    return o.list.filter(
      (e) => e && typeof e.id === "string" && typeof e.name === "string"
    );
  } catch {
    return [];
  }
}

function writeMutes(list: MuteEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MUTE_KEY, JSON.stringify({ list }));
  } catch {
    /* */
  }
  emit();
}

export function listMuted(): MuteEntry[] {
  return readMutes();
}

export function isMuted(id: string): boolean {
  const key = id.trim();
  if (!key) return false;
  return readMutes().some((e) => e.id === key);
}

export function mutePlayer(id: string, name: string): void {
  const key = id.trim();
  if (!key) return;
  const list = readMutes().filter((e) => e.id !== key);
  list.unshift({
    id: key,
    name: name.trim().slice(0, 24) || key,
    atMs: Date.now(),
  });
  writeMutes(list.slice(0, 80));
}

export function unmutePlayer(id: string): void {
  writeMutes(readMutes().filter((e) => e.id !== id));
}

export function displayMutedName(id: string, name: string, mutedLabel: string): string {
  return isMuted(id) ? mutedLabel : name;
}

function readReports(): ReportEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(REPORT_KEY);
    if (!raw) return [];
    const o = JSON.parse(raw) as { list?: ReportEntry[] };
    if (!Array.isArray(o.list)) return [];
    return o.list;
  } catch {
    return [];
  }
}

/** Mock send — stored locally, never leaves the device. */
export function submitReport(
  id: string,
  name: string,
  reason: ReportReason,
  note = ""
): ReportEntry {
  const entry: ReportEntry = {
    id: id.trim() || "unknown",
    name: name.trim().slice(0, 24) || id,
    reason,
    note: note.trim().slice(0, 200),
    atMs: Date.now(),
  };
  const list = [entry, ...readReports()].slice(0, 40);
  try {
    window.localStorage.setItem(REPORT_KEY, JSON.stringify({ list }));
  } catch {
    /* */
  }
  return entry;
}

export function listReports(): ReportEntry[] {
  return readReports();
}

export type BanEntry = {
  id: string;
  name: string;
  atMs: number;
};

function readBans(): BanEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(BAN_KEY);
    if (!raw) return [];
    const o = JSON.parse(raw) as { list?: BanEntry[] };
    if (!Array.isArray(o.list)) return [];
    return o.list.filter(
      (e) => e && typeof e.id === "string" && typeof e.name === "string"
    );
  } catch {
    return [];
  }
}

function writeBans(list: BanEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BAN_KEY, JSON.stringify({ list }));
  } catch {
    /* */
  }
  emit();
}

export function listBanned(): BanEntry[] {
  return readBans();
}

export function isBanned(id: string): boolean {
  const key = id.trim();
  if (!key) return false;
  return readBans().some((e) => e.id === key);
}

export function banPlayer(id: string, name: string): void {
  const key = id.trim();
  if (!key) return;
  const list = readBans().filter((e) => e.id !== key);
  list.unshift({
    id: key,
    name: name.trim().slice(0, 24) || key,
    atMs: Date.now(),
  });
  writeBans(list.slice(0, 80));
  mutePlayer(key, name);
}

export function unbanPlayer(id: string): void {
  writeBans(readBans().filter((e) => e.id !== id));
}

export function displayModName(
  id: string,
  name: string,
  mutedLabel: string,
  bannedLabel: string
): string {
  if (isBanned(id)) return bannedLabel;
  return displayMutedName(id, name, mutedLabel);
}
