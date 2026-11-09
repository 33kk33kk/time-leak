/**
 * Network-tolerant fetch for Try Live / mock mode.
 * Never throws on offline / server-restart mid-session; callers keep mock state.
 */

export type SafeFetchResult =
  | { ok: true; status: number; json: unknown }
  | { ok: false; status: number; json: unknown | null; error: string };

export async function safeFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeFetchResult> {
  try {
    const res = await fetch(input, {
      ...init,
      // Avoid caching stale RSC/API payloads across HMR restarts.
      cache: init?.cache ?? "no-store",
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        json &&
        typeof json === "object" &&
        "error" in json &&
        typeof (json as { error: unknown }).error === "string"
          ? (json as { error: string }).error
          : `request failed (${res.status})`;
      return { ok: false, status: res.status, json, error: msg };
    }
    return { ok: true, status: res.status, json };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      json: null,
      error: err instanceof Error ? err.message : "network error",
    };
  }
}
