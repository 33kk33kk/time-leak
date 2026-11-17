/**
 * Improvement reports to HQ — in-app form, mock send (stays on device).
 */

export const HQ_REPORT_KEY = "time-leak.hqReports.v1";

export type HqReport = {
  body: string;
  atMs: number;
};

export function listHqReports(): HqReport[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HQ_REPORT_KEY);
    if (!raw) return [];
    const o = JSON.parse(raw) as { list?: HqReport[] };
    if (!Array.isArray(o.list)) return [];
    return o.list.filter((e) => e && typeof e.body === "string");
  } catch {
    return [];
  }
}

/** Mock send. Always succeeds after a short beat. */
export function sendHqReport(body: string): Promise<HqReport> {
  const entry: HqReport = {
    body: body.trim().slice(0, 500),
    atMs: Date.now(),
  };
  return new Promise((resolve) => {
    window.setTimeout(() => {
      const list = [entry, ...listHqReports()].slice(0, 20);
      try {
        window.localStorage.setItem(HQ_REPORT_KEY, JSON.stringify({ list }));
      } catch {
        /* */
      }
      resolve(entry);
    }, 420);
  });
}
