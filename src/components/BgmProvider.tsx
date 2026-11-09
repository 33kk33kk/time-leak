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
import {
  BGM_SRC_MP3,
  BGM_SRC_OGG,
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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [muted, setMutedState] = useState(false);
  const [intensity, setIntensity] = useState<BgmIntensity>("soft");
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    setMutedState(readBgmMuted());
  }, []);

  useEffect(() => {
    const audio = new Audio();
    audio.loop = true;
    audio.preload = "auto";
    // Prefer ogg, fall back to mp3.
    const canOgg =
      typeof audio.canPlayType === "function" &&
      audio.canPlayType('audio/ogg; codecs="vorbis"') !== "";
    audio.src = canOgg ? BGM_SRC_OGG : BGM_SRC_MP3;
    audio.volume = 0;
    audioRef.current = audio;
    return () => {
      audio.pause();
      audio.src = "";
      audioRef.current = null;
    };
  }, []);

  const applyVolume = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volumeFor(intensity, muted);
  }, [intensity, muted]);

  useEffect(() => {
    applyVolume();
  }, [applyVolume]);

  const unlock = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setUnlocked(true);
    applyVolume();
    if (!muted) {
      void audio.play().catch(() => {
        /* autoplay blocked until next gesture */
      });
    }
  }, [applyVolume, muted]);

  useEffect(() => {
    const onFirstGesture = () => unlock();
    window.addEventListener("pointerdown", onFirstGesture, { once: true });
    window.addEventListener("keydown", onFirstGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    };
  }, [unlock]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !unlocked) return;
    applyVolume();
    if (muted) {
      audio.pause();
    } else {
      void audio.play().catch(() => {});
    }
  }, [muted, unlocked, applyVolume]);

  const setMuted = useCallback((next: boolean) => {
    writeBgmMuted(next);
    setMutedState(next);
  }, []);

  const value = useMemo(
    () => ({ muted, setMuted, intensity, setIntensity, unlock }),
    [muted, setMuted, intensity, unlock]
  );

  return <BgmContext.Provider value={value}>{children}</BgmContext.Provider>;
}

export default BgmProvider;
