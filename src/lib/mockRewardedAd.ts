/**
 * Rewarded-ad stub with mock mediation (two fake networks).
 * Swap for a real adapter when one is wired.
 */

import { logAdNetwork } from "@/lib/mockOps";

export function playMockRewardedAd(
  durationMs = 1400
): Promise<boolean> {
  return new Promise((resolve) => {
    const ms = Math.max(400, durationMs);
    const network = Date.now() % 2 === 0 ? "mock-a" : "mock-b";
    logAdNetwork(network);
    window.setTimeout(() => resolve(true), ms);
  });
}
