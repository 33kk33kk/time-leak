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
import { releaseSplashHomeLock } from "@/lib/splashBoot";

/** Brand hold, then soft dissolve + TIME morph into home brand. */
const HOLD_MS = 2800;
const FADE_MS = 3500;
/** Show HomeReturnPops mid-morph (~2/3 of FADE_MS) so resume chips aren't empty wait. */
const RETURN_POPS_AT_MS = Math.round((FADE_MS * 2) / 3);

type Rect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type MorphKeyframes = {
  start: Rect;
  end: Rect;
};

function localRect(el: HTMLElement, root: DOMRect): Rect | null {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  return {
    left: r.left - root.left,
    top: r.top - root.top,
    width: r.width,
    height: r.height,
  };
}

/**
 * Splash TIME → Home hero TIME.
 * Measure splash logo + `[data-brand-landing=home]` **once** at morph start,
 * then interpolate only those two fixed rects (no mid-flight remasure).
 */
export function LaunchSplash({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<"hold" | "out" | "done">("hold");
  const [morph, setMorph] = useState<MorphKeyframes | null>(null);
  const morphLocked = useRef(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const childrenRef = useRef<HTMLDivElement | null>(null);
  const logoRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    document.documentElement.dataset.splashActive = "1";
    const hold = window.setTimeout(() => setPhase("out"), HOLD_MS);
    return () => window.clearTimeout(hold);
  }, []);

  useEffect(() => {
    if (phase !== "out") return;
    const done = window.setTimeout(() => setPhase("done"), FADE_MS);
    return () => window.clearTimeout(done);
  }, [phase]);

  useLayoutEffect(() => {
    if (phase !== "out") return;
    if (morphLocked.current) return;

    const root = rootRef.current;
    const logo = logoRef.current;
    const childLayer = childrenRef.current;
    if (!root || !logo) return;

    // Force Home under the scrim to paint/layout for a reliable end rect.
    const prevOpacity = childLayer?.style.opacity ?? "";
    const prevVisibility = childLayer?.style.visibility ?? "";
    if (childLayer) {
      childLayer.style.opacity = "1";
      childLayer.style.visibility = "visible";
    }

    const home = document.querySelector(
      'p.font-display[data-brand-landing="home"]'
    );
    // Ensure landing mark is measurable (not opacity-hidden yet).
    delete document.documentElement.dataset.splashMorph;

    const rootRect = root.getBoundingClientRect();
    const start = localRect(logo, rootRect);
    const end =
      home instanceof HTMLElement ? localRect(home, rootRect) : null;

    if (childLayer) {
      childLayer.style.opacity = prevOpacity;
      childLayer.style.visibility = prevVisibility;
    }

    if (!start || !end) {
      // Fallback: gate brand if Home not mounted (first-launch name gate).
      const gate = document.querySelector(
        'p.font-display[data-brand-landing="gate"]'
      );
      const gateEnd =
        gate instanceof HTMLElement ? localRect(gate, rootRect) : null;
      if (!start || !gateEnd) return;
      morphLocked.current = true;
      setMorph({ start, end: gateEnd });
      document.documentElement.dataset.splashMorph = "1";
      return;
    }

    // Lock forever — never remasure mid-flight.
    morphLocked.current = true;
    setMorph({ start, end });
    document.documentElement.dataset.splashMorph = "1";
  }, [phase]);

  useEffect(() => {
    if (phase !== "out") return;
    const handoff = window.setTimeout(() => {
      delete document.documentElement.dataset.splashMorph;
    }, Math.max(0, FADE_MS - 120));
    return () => window.clearTimeout(handoff);
  }, [phase]);

  // Mid-morph: lift HomeReturnPops above the splash scrim (same content as home resume).
  useEffect(() => {
    if (phase !== "out") {
      delete document.documentElement.dataset.splashReturnPops;
      return;
    }
    const show = window.setTimeout(() => {
      document.documentElement.dataset.splashReturnPops = "1";
    }, RETURN_POPS_AT_MS);
    return () => {
      window.clearTimeout(show);
    };
  }, [phase]);

  useEffect(() => {
    if (phase === "done") {
      delete document.documentElement.dataset.splashReturnPops;
      delete document.documentElement.dataset.splashActive;
      releaseSplashHomeLock();
    }
  }, [phase]);

  useEffect(() => {
    return () => {
      delete document.documentElement.dataset.splashMorph;
      delete document.documentElement.dataset.splashReturnPops;
      delete document.documentElement.dataset.splashActive;
      releaseSplashHomeLock();
    };
  }, []);

  const revealing = phase === "out" || phase === "done";
  const flying = phase === "out" && morph != null;
  const scaleX = morph ? morph.end.width / morph.start.width : 1;
  const scaleY = morph ? morph.end.height / morph.start.height : 1;

  return (
    <div
      ref={rootRef}
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div
        ref={childrenRef}
        className="relative flex h-full min-h-0 flex-1 flex-col"
        style={{
          opacity: revealing ? 1 : 0,
          transition:
            phase === "out"
              ? `opacity ${FADE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
              : "none",
        }}
      >
        {children}
      </div>

      <AnimatePresence>
        {phase !== "done" ? (
          <motion.div
            key="launch-splash"
            className={`absolute inset-0 z-[100] overflow-hidden ${
              phase === "out" ? "pointer-events-none" : ""
            }`}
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

            {/* Hold TIME — measured once, then hidden while flyer runs. */}
            <div
              className={`absolute inset-0 z-[1] flex flex-col items-center justify-center px-6 text-center ${
                flying ? "invisible" : ""
              }`}
            >
              <motion.p
                ref={logoRef}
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
                animate={
                  phase === "out"
                    ? { scaleX: 0, opacity: 0 }
                    : { scaleX: 1, opacity: 1 }
                }
                transition={{
                  delay: phase === "out" ? 0 : 0.45,
                  duration: phase === "out" ? 0.45 : 0.5,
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
                  duration: 0.4,
                }}
              >
                {t("launchSplashTag")}
              </motion.p>
            </div>

            {/*
              Explicit start→end keyframes only.
              Box at start rect; scaleX/Y + left/top → end rect (origin top-left).
            */}
            {flying && morph ? (
              <motion.div
                key="brand-flyer"
                aria-hidden
                className="pointer-events-none absolute z-[2] overflow-visible"
                style={{
                  width: morph.start.width,
                  height: morph.start.height,
                  transformOrigin: "0% 0%",
                }}
                initial={{
                  left: morph.start.left,
                  top: morph.start.top,
                  scaleX: 1,
                  scaleY: 1,
                  opacity: 1,
                }}
                animate={{
                  left: morph.end.left,
                  top: morph.end.top,
                  scaleX,
                  scaleY,
                  opacity: 1,
                }}
                transition={{
                  duration: FADE_MS / 1000,
                  ease: [0.22, 1, 0.36, 1],
                }}
              >
                <p className="m-0 whitespace-nowrap font-display text-[4.6rem] leading-none tracking-[0.14em] text-[color:var(--ink)]">
                  {t("brand")}
                </p>
              </motion.div>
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
                  "linear-gradient(to top, rgba(62,224,138,0.18), transparent)",
              }}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export default LaunchSplash;
