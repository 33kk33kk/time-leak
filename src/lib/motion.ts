/** Shared Framer Motion presets — TIME chronometer steel. */

export const fadeUp = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
};

export const fadeUpSoft = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
};

export const stampIn = {
  initial: { opacity: 0, scale: 0.86, rotate: -2 },
  animate: { opacity: 1, scale: 1, rotate: 0 },
};

export const stakeSlam = {
  initial: { opacity: 0, y: 28, scale: 0.94 },
  animate: { opacity: 1, y: 0, scale: 1 },
};

export const modalScrim = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
};

export const modalPanel = {
  initial: { opacity: 0, y: 36 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 24 },
};

export const staggerContainer = {
  animate: {
    transition: { staggerChildren: 0.06, delayChildren: 0.04 },
  },
};

export const staggerItem = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
};

export const springSnappy = {
  type: "spring" as const,
  stiffness: 380,
  damping: 28,
};

export const springSoft = {
  type: "spring" as const,
  stiffness: 220,
  damping: 22,
};

export const easeOut = { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const };

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
