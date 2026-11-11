"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";

/** Brand hold, then soft dissolve + TIME morph into home/gate brand. */
const HOLD_MS = 2800;
const FADE_MS = 3500;

type Box = {
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number;
  letterSpacing: string;
};

/**
 * Cold-start splash: TIME as hero, then FLIP-morphs onto Home hero TIME
 * (`data-brand-landing="home"`) while the scrim fades.
 *
 * Uses absolute coords relative to the splash root (inside `.phone-frame`)
 * — not viewport translate — so letterbox scale cannot miss the target.
 */
export function LaunchSplash({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<"hold" | "out" | "done">("hold");
  const [fromBox, setFromBox] = useState<Box | null>(null);
  const [toBox, setToBox] = useState<Box | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const logoRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    const hold = window.setTimeout(() => setPhase("out"), HOLD_MS);
    return () => window.clearTimeout(hold);
  }, []);

  useEffect(() => {
    if (phase !== "out") return;
    const done = window.setTimeout(() => setPhase("done"), FADE_MS);
    return () => window.clearTimeout(done);
  }, [phase]);

  // Hide landing brand while the flying glyph is in transit.
  useEffect(() => {
    const root = document.documentElement;
    if (phase === "out") root.dataset.splashMorph = "1";
    else delete root.dataset.splashMorph;
    return () => {
      delete root.dataset.splashMorph;
    };
  }, [phase]);

  useLayoutEffect(() => {
    if (phase !== "out") return;

    const pickTarget = (): HTMLElement | null => {
      const home = document.querySelector(
        'p.font-display[data-brand-landing="home"]'
      );
      if (home instanceof HTMLElement) {
        // content-visibility:hidden panes can report empty boxes — skip those.
        const r = home.getBoundingClientRect();
        if (r.width >= 1 && r.height >= 1) return home;
      }
      const gate = document.querySelector(
        'p.font-display[data-brand-landing="gate"]'
      );
      return gate instanceof HTMLElement ? gate : null;
    };

    const readBox = (
      el: HTMLElement,
      rootRect: DOMRect
    ): Box | null => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      const cs = window.getComputedStyle(el);
      const fontSize = parseFloat(cs.fontSize) || r.height;
      return {
        left: r.left - rootRect.left,
        top: r.top - rootRect.top,
        width: r.width,
        height: r.height,
        fontSize,
        letterSpacing: cs.letterSpacing || "0.08em",
      };
    };

    const measure = (): boolean => {
      const root = rootRef.current;
      const logo = logoRef.current;
      const target = pickTarget();
      if (!root || !(logo instanceof HTMLElement) || !target) return false;
      const rootRect = root.getBoundingClientRect();
      const from = readBox(logo, rootRect);
      const to = readBox(target, rootRect);
      if (!from || !to) return false;
      setFromBox(from);
      setToBox(to);
      return true;
    };

    // Children start at opacity 0 but still lay out; retry until Home is found.
    let tries = 0;
    let raf = 0;
    const tick = () => {
      if (measure() || tries > 45) return;
      tries += 1;
      raf = window.requestAnimationFrame(tick);
    };
    tick();
    const t1 = window.setTimeout(() => void measure(), 50);
    const t2 = window.setTimeout(() => void measure(), 160);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [phase]);

  // Hand off: reveal Home brand just before splash unmounts.
  useEffect(() => {
    if (phase !== "out") return;
    const handoff = window.setTimeout(() => {
      delete document.documentElement.dataset.splashMorph;
    }, Math.max(0, FADE_MS - 180));
    return () => window.clearTimeout(handoff);
  }, [phase]);

  const revealing = phase === "out" || phase === "done";
  const flying = phase === "out" && fromBox != null && toBox != null;

  return (
    <div
      ref={rootRef}
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden"
    >
      <motion.div
        className="relative flex h-full min-h-0 flex-1 flex-col"
        initial={{ opacity: 0 }}
        animate={{ opacity: revealing ? 1 : 0 }}
        transition={{
          duration: FADE_MS / 1000,
          ease: [0.22, 1, 0.36, 1],
          delay: phase === "out" ? 0.05 : 0,
        }}
      >
        {children}
      </motion.div>

      <AnimatePresence>
        {phase !== "done" ? (
          <motion.div
            key="launch-splash"
            className="absolute inset-0 z-[100] overflow-hidden"
            aria-hidden={phase === "out"}
          >
            <motion.div
              className="absolute inset-0 bg-[#0a0c10]"
              initial={{ opacity: 1 }}
              animate={{ opacity: phase === "out" ? 0 : 1 }}
              transition={{
                duration: FADE_MS / 1000,
                ease: [0.33, 1, 0.32, 1],
              }}
            />
            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              initial={{ opacity: 0.55 }}
              animate={{
                opacity: phase === "out" ? 0 : [0.55, 0.85, 0.65],
              }}
              transition={
                phase === "out"
                  ? { duration: FADE_MS / 1000, ease: [0.33, 1, 0.32, 1] }
                  : { duration: 1.55, ease: "easeInOut" }
              }
              style={{
                background:
                  "radial-gradient(ellipse at 50% 38%, rgba(110,15,34,0.55), transparent 58%), linear-gradient(180deg, #141018 0%, #0a0c10 55%, #12080c 100%)",
              }}
            />

            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-[18%] h-px origin-center bg-[color:var(--accent)]"
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{
                scaleX: phase === "out" ? 0.2 : 1,
                opacity: phase === "out" ? 0 : [0, 1, 0.55],
              }}
              transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
            />

            {/* Hold-state centered TIME (hidden once FLIP flyer takes over). */}
            <div
              className={`absolute inset-0 z-[1] flex flex-col items-center justify-center px-6 text-center ${
                flying ? "opacity-0" : ""
              }`}
            >
              <motion.p
                ref={logoRef}
                className="font-display text-[4.6rem] leading-none tracking-[0.14em] text-[color:var(--ink)]"
                initial={{ opacity: 0, scale: 0.88, y: 18 }}
                animate={
                  phase === "out"
                    ? { opacity: flying ? 0 : 0.5, scale: 1, y: 0 }
                    : { opacity: 1, scale: 1, y: 0 }
                }
                transition={
                  phase === "out"
                    ? { duration: 0.2 }
                    : {
                        type: "spring",
                        stiffness: 220,
                        damping: 20,
                        delay: 0.12,
                      }
                }
              >
                {t("brand")}
              </motion.p>

              <motion.span
                aria-hidden
                className="mt-3 h-0.5 w-16 origin-center bg-[color:var(--accent)]"
                initial={{ scaleX: 0, opacity: 0 }}
                animate={
                  phase === "out"
                    ? { scaleX: 0, opacity: 0 }
                    : { scaleX: 1, opacity: 1 }
                }
                transition={{
                  delay: phase === "out" ? 0 : 0.45,
                  duration: phase === "out" ? 0.55 : 0.5,
                  ease: [0.22, 1, 0.36, 1],
                }}
              />
              <motion.p
                className="mt-4 font-mono text-[10px] font-semibold uppercase tracking-[0.28em] text-[color:var(--accent)]"
                initial={{ opacity: 0, y: 6 }}
                animate={
                  phase === "out"
                    ? { opacity: 0, y: -8 }
                    : { opacity: 1, y: 0 }
                }
                transition={{
                  delay: phase === "out" ? 0 : 0.62,
                  duration: phase === "out" ? 0.55 : 0.4,
                }}
              >
                {t("launchSplashTag")}
              </motion.p>
            </div>

            {/* Absolute FLIP flyer — root-local left/top, no originX/originY. */}
            {flying && fromBox && toBox ? (
              <motion.p
                key="brand-flyer"
                aria-hidden
                className="pointer-events-none absolute z-[2] m-0 font-display leading-none text-[color:var(--ink)] whitespace-nowrap"
                initial={{
                  left: fromBox.left,
                  top: fromBox.top,
                  fontSize: fromBox.fontSize,
                  letterSpacing: "0.14em",
                  opacity: 1,
                }}
                animate={{
                  left: toBox.left,
                  top: toBox.top,
                  fontSize: toBox.fontSize,
                  letterSpacing: toBox.letterSpacing,
                  opacity: [1, 1, 1, 0],
                }}
                transition={{
                  duration: FADE_MS / 1000,
                  ease: [0.22, 1, 0.36, 1],
                  opacity: {
                    duration: FADE_MS / 1000,
                    times: [0, 0.82, 0.92, 1],
                  },
                }}
              >
                {t("brand")}
              </motion.p>
            ) : null}

            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-40"
              initial={{ opacity: 0 }}
              animate={{ opacity: phase === "out" ? 0 : 0.7 }}
              transition={{
                delay: phase === "out" ? 0 : 0.3,
                duration: 0.8,
              }}
              style={{
                background:
                  "linear-gradient(to top, rgba(196,30,58,0.18), transparent)",
              }}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export default LaunchSplash;
