"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";

/** Brand hold, then soft dissolve + TIME morph into home/gate brand. */
const HOLD_MS = 2800;
const FADE_MS = 3500;

type FlyTo = {
  x: number;
  y: number;
  scale: number;
};

/**
 * Cold-start splash: TIME as hero brand signal, then morphs into the
 * Home / username-gate brand mark while the scrim fades.
 */
export function LaunchSplash({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<"hold" | "out" | "done">("hold");
  const [flyTo, setFlyTo] = useState<FlyTo | null>(null);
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

  // Hide destination brand while TIME is in flight (avoid double logo).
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
      // Prefer Home hero TIME — never the chrome header chip.
      const home = document.querySelector(
        'p.font-display[data-brand-landing="home"]'
      );
      if (home instanceof HTMLElement) return home;
      const gate = document.querySelector(
        'p.font-display[data-brand-landing="gate"]'
      );
      return gate instanceof HTMLElement ? gate : null;
    };

    const measure = () => {
      const logo = logoRef.current;
      const target = pickTarget();
      if (!(logo instanceof HTMLElement) || !target) {
        setFlyTo(null);
        return;
      }
      // Top-left origin: map splash glyph box flush onto landing glyph box.
      const a = logo.getBoundingClientRect();
      const b = target.getBoundingClientRect();
      if (a.width < 1 || a.height < 1 || b.width < 1 || b.height < 1) return;
      const scale = Math.max(0.2, Math.min(1.2, b.height / a.height));
      setFlyTo({
        x: b.left - a.left,
        y: b.top - a.top,
        scale,
      });
    };

    measure();
    const t1 = window.setTimeout(measure, 32);
    const t2 = window.setTimeout(measure, 100);
    const t3 = window.setTimeout(measure, 220);
    window.addEventListener("resize", measure);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener("resize", measure);
    };
  }, [phase]);

  const revealing = phase === "out" || phase === "done";

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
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
            className="absolute inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden"
            aria-hidden={phase === "out"}
          >
            {/* Scrim — fades independently so TIME can fly clear of it. */}
            <motion.div
              className="absolute inset-0 bg-[#0a0c10]"
              initial={{ opacity: 1 }}
              animate={{ opacity: phase === "out" ? 0 : 1 }}
              transition={{ duration: FADE_MS / 1000, ease: [0.33, 1, 0.32, 1] }}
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

            <div className="relative z-[1] flex flex-col items-center px-6 text-center">
              <motion.p
                ref={logoRef}
                className="font-display text-[4.6rem] leading-none text-[color:var(--ink)] will-change-transform"
                originX={0}
                originY={0}
                initial={{
                  opacity: 0,
                  scale: 0.88,
                  y: 18,
                  x: 0,
                  letterSpacing: "0.14em",
                }}
                animate={
                  phase === "out"
                    ? {
                        opacity: flyTo ? 1 : 0.85,
                        x: flyTo?.x ?? 0,
                        y: flyTo?.y ?? 0,
                        scale: flyTo?.scale ?? 0.72,
                        // Match Home hero tracking so glyphs sit flush.
                        letterSpacing: "0.08em",
                      }
                    : {
                        opacity: 1,
                        scale: 1,
                        x: 0,
                        y: 0,
                        letterSpacing: "0.14em",
                      }
                }
                transition={
                  phase === "out"
                    ? {
                        duration: FADE_MS / 1000,
                        ease: [0.22, 1, 0.36, 1],
                      }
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

            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-40"
              initial={{ opacity: 0 }}
              animate={{ opacity: phase === "out" ? 0 : 0.7 }}
              transition={{ delay: phase === "out" ? 0 : 0.3, duration: 0.8 }}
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
