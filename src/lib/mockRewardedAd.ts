/**
 * Rewarded-ad stub. No SDK on this client — always "watched" after a short beat.
 * Swap for a real adapter when one is wired.
 */

export function playMockRewardedAd(
  durationMs = 1400
): Promise<boolean> {
  return new Promise((resolve) => {
    const ms = Math.max(400, durationMs);
    window.setTimeout(() => resolve(true), ms);
  });
}
