"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "@/components/I18nProvider";

const HOLD_MS = 1650;
const FADE_MS = 480;

/**
 * Cold-start splash: TIME as hero brand signal, then fades into
 * username gate / main app. Short — never a permanent block.
 * Children mount underneath so the gate can hydrate during the intro.
 */
export function LaunchSplash({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<"hold" | "out" | "done">("hold");

  useEffect(() => {
    const hold = window.setTimeout(() => setPhase("out"), HOLD_MS);
    return () => window.clearTimeout(hold);
  }, []);

  useEffect(() => {
    if (phase !== "out") return;
    const done = window.setTimeout(() => setPhase("done"), FADE_MS);
    return () => window.clearTimeout(done);
  }, [phase]);

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {children}

      <AnimatePresence>
        {phase !== "done" ? (
          <motion.div
            key="launch-splash"
            initial={{ opacity: 1 }}
            animate={{ opacity: phase === "out" ? 0 : 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: FADE_MS / 1000, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-[#0a0c10]"
            aria-hidden={phase === "out"}
          >
            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              initial={{ opacity: 0.55 }}
              animate={{ opacity: [0.55, 0.85, 0.65] }}
              transition={{ duration: 1.6, ease: "easeInOut" }}
              style={{
                background:
                  "radial-gradient(ellipse at 50% 38%, rgba(110,15,34,0.55), transparent 58%), linear-gradient(180deg, #141018 0%, #0a0c10 55%, #12080c 100%)",
              }}
            />

            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-[18%] h-px origin-center bg-[color:var(--accent)]"
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: [0, 1, 0.55] }}
              transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
            />

            <div className="relative z-[1] flex flex-col items-center px-6 text-center">
              <motion.p
                className="font-display text-[4.6rem] leading-none tracking-[0.14em] text-[color:var(--ink)]"
                initial={{ opacity: 0, scale: 0.88, y: 18 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{
                  type: "spring",
                  stiffness: 220,
                  damping: 20,
                  delay: 0.12,
                }}
              >
                {t("brand")}
              </motion.p>

              <motion.span
                aria-hidden
                className="mt-3 h-0.5 w-16 origin-center bg-[color:var(--accent)]"
                initial={{ scaleX: 0, opacity: 0 }}
                animate={{ scaleX: 1, opacity: 1 }}
                transition={{
                  delay: 0.45,
                  duration: 0.5,
                  ease: [0.22, 1, 0.36, 1],
                }}
              />
              <motion.p
                className="mt-4 font-mono text-[10px] font-semibold uppercase tracking-[0.28em] text-[color:var(--accent)]"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.62, duration: 0.4 }}
              >
                {t("launchSplashTag")}
              </motion.p>
            </div>

            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-40"
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.7 }}
              transition={{ delay: 0.3, duration: 0.8 }}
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
