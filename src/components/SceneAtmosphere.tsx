"use client";

/**
 * Static death-tension atmosphere — one dark wash for every tab.
 * No per-mood crossfade (was a measurable Home→* cost and caused bright jumps).
 * Accent heat is a fixed low-cost layer, not toggled on route change.
 */
export function SceneAtmosphere() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      data-mood="death"
    >
      <div className="absolute inset-0 bg-atm-base" />
      <div className="absolute inset-0 bg-atm-texture opacity-40" />
      <div className="absolute inset-0 bg-atm-vignette" />
      <div className="absolute inset-0 bg-atm-death-wash" />
      <div className="absolute inset-x-0 top-[14%] h-px bg-[color:var(--accent)]/25" />
    </div>
  );
}

export default SceneAtmosphere;
