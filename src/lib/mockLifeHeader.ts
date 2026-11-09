/** Client → mock API: keep in-process snatch/market balance aligned with local deadline. */

export const MOCK_LIFE_HEADER = "x-mock-life-t";

export function mockLifeHeaders(remainingTimeT: number): HeadersInit {
  return {
    [MOCK_LIFE_HEADER]: String(Math.max(0, Math.floor(remainingTimeT))),
  };
}

export function readMockLifeHeader(
  headers: Headers
): number | null {
  const raw = headers.get(MOCK_LIFE_HEADER);
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}
