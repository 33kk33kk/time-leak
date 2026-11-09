"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  BGM_SRC_MP3,
  BGM_SRC_OGG,
  intensityForPath,
  readBgmMuted,
  volumeFor,
  writeBgmMuted,
  type BgmIntensity,
} from "@/lib/bgm";

type BgmContextValue = {
  muted: boolean;
  setMuted: (muted: boolean) => void;
  intensity: BgmIntensity;
  setIntensity: (intensity: BgmIntensity) => void;
  unlock: () => void;
};

const BgmContext = createContext<BgmContextValue | null>(null);

export function useBgm(): BgmContextValue {
  const ctx = useContext(BgmContext);
  if (!ctx) {
    throw new Error("useBgm must be used within BgmProvider");
  }
  return ctx;
}

/** Optional hook that no-ops outside provider (for defensive use). */
export function useBgmOptional(): BgmContextValue | null {
  return useContext(BgmContext);
}

export function BgmProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mutedRef = useRef(false);
  const intensityRef = useRef<BgmIntensity>("soft");
  const unlockedRef = useRef(false);
  const arenaOverrideRef = useRef(false);
  const [muted, setMutedState] = useState(false);
  const [intensity, setIntensityState] = useState<BgmIntensity>("soft");
  const [unlocked, setUnlocked] = useState(false);

  mutedRef.current = muted;
  intensityRef.current = intensity;

  useEffect(() => {
    // Hydrate mute preference; default remains ON when unset.
    setMutedState(readBgmMuted());
  }, []);

  useEffect(() => {
    const audio = new Audio();
    audio.loop = true;
    audio.preload = "auto";
    // Chromium is most reliable with mp3; ogg as progressive enhancement.
    const canOgg =
      typeof audio.canPlayType === "function" &&
      audio.canPlayType('audio/ogg; codecs="vorbis"') === "probably";
    audio.src = canOgg ? BGM_SRC_OGG : BGM_SRC_MP3;
    audio.volume = volumeFor("soft", false);
    audioRef.current = audio;
    void audio.load();
    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
    };
  }, []);

  const applyVolume = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volumeFor(intensityRef.current, mutedRef.current);
  }, []);

  const playIfAllowed = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || mutedRef.current) return;
    applyVolume();
    const p = audio.play();
    if (p && typeof p.then === "function") {
      void p.catch(() => {
        /* still blocked — next gesture retries via unlock */
      });
    }
  }, [applyVolume]);

  const unlock = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    unlockedRef.current = true;
    setUnlocked(true);
    applyVolume();
    if (!mutedRef.current) {
      playIfAllowed();
    }
  }, [applyVolume, playIfAllowed]);

  // First user gesture unlocks autoplay (capture so nav taps count).
  useEffect(() => {
    const onFirstGesture = () => unlock();
    const opts: AddEventListenerOptions = { once: true, capture: true };
    window.addEventListener("pointerdown", onFirstGesture, opts);
    window.addEventListener("touchstart", onFirstGesture, opts);
    window.addEventListener("keydown", onFirstGesture, opts);
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture, true);
      window.removeEventListener("touchstart", onFirstGesture, true);
      window.removeEventListener("keydown", onFirstGesture, true);
    };
  }, [unlock]);

  // Scene intensity when arena is not overriding.
  useEffect(() => {
    if (arenaOverrideRef.current) return;
    const next = intensityForPath(pathname || "/");
    intensityRef.current = next;
    setIntensityState(next);
    applyVolume();
  }, [pathname, applyVolume]);

  useEffect(() => {
    applyVolume();
    if (!unlockedRef.current && !unlocked) return;
    if (muted) {
      audioRef.current?.pause();
    } else {
      playIfAllowed();
    }
  }, [muted, unlocked, intensity, applyVolume, playIfAllowed]);

  const setMuted = useCallback((next: boolean) => {
    writeBgmMuted(next);
    mutedRef.current = next;
    setMutedState(next);
    if (!next) {
      // Turning BGM ON counts as a gesture path — try play immediately.
      unlockedRef.current = true;
      setUnlocked(true);
      const audio = audioRef.current;
      if (audio) {
        audio.volume = volumeFor(intensityRef.current, false);
        void audio.play().catch(() => {});
      }
    } else {
      audioRef.current?.pause();
    }
  }, []);

  const setIntensity = useCallback(
    (next: BgmIntensity) => {
      arenaOverrideRef.current = next === "climax" || next === "normal";
      // Leaving snatch arena resets override via path effect when soft is set.
      if (next === "soft") arenaOverrideRef.current = false;
      intensityRef.current = next;
      setIntensityState(next);
      applyVolume();
    },
    [applyVolume]
  );

  const value = useMemo(
    () => ({ muted, setMuted, intensity, setIntensity, unlock }),
    [muted, setMuted, intensity, setIntensity, unlock]
  );

  return <BgmContext.Provider value={value}>{children}</BgmContext.Provider>;
}

export default BgmProvider;
