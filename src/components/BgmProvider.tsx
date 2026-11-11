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
import {
  applySfxMasterGain,
  playGameSfx,
  readBgmVolumeLevel,
  readSfxMuted,
  readSfxVolumeLevel,
  unlockGameAudio,
  writeBgmVolumeLevel,
  writeSfxMuted,
  writeSfxVolumeLevel,
  type AudioLevel,
} from "@/lib/gameAudio";

type BgmContextValue = {
  muted: boolean;
  setMuted: (muted: boolean) => void;
  bgmVolume: AudioLevel;
  setBgmVolume: (level: AudioLevel) => void;
  sfxMuted: boolean;
  setSfxMuted: (muted: boolean) => void;
  sfxVolume: AudioLevel;
  setSfxVolume: (level: AudioLevel) => void;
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
  const bgmVolRef = useRef<AudioLevel>(1);
  const intensityRef = useRef<BgmIntensity>("soft");
  const unlockedRef = useRef(false);
  const startedRef = useRef(false);
  const arenaOverrideRef = useRef(false);
  const [muted, setMutedState] = useState(false);
  const [bgmVolume, setBgmVolumeState] = useState<AudioLevel>(1);
  const [sfxMuted, setSfxMutedState] = useState(false);
  const [sfxVolume, setSfxVolumeState] = useState<AudioLevel>(1);
  const [intensity, setIntensityState] = useState<BgmIntensity>("soft");
  const [unlocked, setUnlocked] = useState(false);

  mutedRef.current = muted;
  bgmVolRef.current = bgmVolume;
  intensityRef.current = intensity;

  useEffect(() => {
    setMutedState(readBgmMuted());
    setBgmVolumeState(readBgmVolumeLevel());
    setSfxMutedState(readSfxMuted());
    setSfxVolumeState(readSfxVolumeLevel());
  }, []);

  useEffect(() => {
    const audio = new Audio();
    audio.loop = true;
    audio.preload = "auto";
    audio.crossOrigin = "anonymous";
    const canOgg =
      typeof audio.canPlayType === "function" &&
      audio.canPlayType('audio/ogg; codecs="vorbis"') === "probably";
    // Prefer mp3 — Chromium / Try Live is most reliable with it.
    audio.src = BGM_SRC_MP3;
    if (canOgg) {
      // Keep mp3 primary; ogg only if mp3 somehow fails later.
      void canOgg;
    }
    audio.volume = volumeFor("soft", false, 1);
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
    // Floor so "Low" still clearly audible on Try Live speakers.
    const v = volumeFor(
      intensityRef.current,
      mutedRef.current,
      bgmVolRef.current
    );
    audio.volume = mutedRef.current ? 0 : Math.max(0.12, v);
  }, []);

  const playIfAllowed = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || mutedRef.current) return false;
    applyVolume();
    try {
      const p = audio.play();
      if (p && typeof p.then === "function") {
        void p
          .then(() => {
            startedRef.current = true;
          })
          .catch(() => {
            /* still blocked — next gesture retries */
          });
      } else {
        startedRef.current = true;
      }
      return true;
    } catch {
      return false;
    }
  }, [applyVolume]);

  const chirpedRef = useRef(false);

  const unlock = useCallback(() => {
    const first = !unlockedRef.current;
    unlockedRef.current = true;
    setUnlocked(true);
    unlockGameAudio();
    applySfxMasterGain();
    // One audible confirmation of unlock (even if BGM file is slow).
    if (first && !chirpedRef.current && !readSfxMuted()) {
      chirpedRef.current = true;
      playGameSfx("uiSoft");
      window.setTimeout(() => playGameSfx("loginReward"), 60);
    }
    const audio = audioRef.current;
    if (!audio) return;
    applyVolume();
    if (!mutedRef.current) {
      playIfAllowed();
    }
  }, [applyVolume, playIfAllowed]);

  // Keep listening until BGM actually starts (once:true alone fails if
  // first tap races before <audio> exists, or play() is rejected).
  useEffect(() => {
    const onGesture = () => {
      unlock();
    };
    const opts: AddEventListenerOptions = { capture: true };
    window.addEventListener("pointerdown", onGesture, opts);
    window.addEventListener("touchstart", onGesture, opts);
    window.addEventListener("keydown", onGesture, opts);
    document.addEventListener("pointerdown", onGesture, opts);
    return () => {
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("touchstart", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
      document.removeEventListener("pointerdown", onGesture, true);
    };
  }, [unlock]);

  // If unlock happened before audio element mounted, start when ready.
  useEffect(() => {
    if (!unlocked) return;
    if (mutedRef.current) return;
    playIfAllowed();
  }, [unlocked, playIfAllowed]);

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
  }, [muted, unlocked, intensity, bgmVolume, applyVolume, playIfAllowed]);

  const setMuted = useCallback((next: boolean) => {
    writeBgmMuted(next);
    mutedRef.current = next;
    setMutedState(next);
    if (!next) {
      unlockedRef.current = true;
      setUnlocked(true);
      unlockGameAudio();
      const audio = audioRef.current;
      if (audio) {
        applyVolume();
        void audio.play()
          .then(() => {
            startedRef.current = true;
          })
          .catch(() => {});
      }
    } else {
      audioRef.current?.pause();
    }
  }, [applyVolume]);

  const setBgmVolume = useCallback(
    (level: AudioLevel) => {
      writeBgmVolumeLevel(level);
      bgmVolRef.current = level;
      setBgmVolumeState(level);
      applyVolume();
      if (!mutedRef.current) playIfAllowed();
    },
    [applyVolume, playIfAllowed]
  );

  const setSfxMuted = useCallback((next: boolean) => {
    writeSfxMuted(next);
    setSfxMutedState(next);
    unlockGameAudio();
  }, []);

  const setSfxVolume = useCallback((level: AudioLevel) => {
    writeSfxVolumeLevel(level);
    setSfxVolumeState(level);
    unlockGameAudio();
    applySfxMasterGain(level);
  }, []);

  const setIntensity = useCallback(
    (next: BgmIntensity) => {
      arenaOverrideRef.current = next === "climax" || next === "normal";
      if (next === "soft") arenaOverrideRef.current = false;
      intensityRef.current = next;
      setIntensityState(next);
      applyVolume();
    },
    [applyVolume]
  );

  const value = useMemo(
    () => ({
      muted,
      setMuted,
      bgmVolume,
      setBgmVolume,
      sfxMuted,
      setSfxMuted,
      sfxVolume,
      setSfxVolume,
      intensity,
      setIntensity,
      unlock,
    }),
    [
      muted,
      setMuted,
      bgmVolume,
      setBgmVolume,
      sfxMuted,
      setSfxMuted,
      sfxVolume,
      setSfxVolume,
      intensity,
      setIntensity,
      unlock,
    ]
  );

  return <BgmContext.Provider value={value}>{children}</BgmContext.Provider>;
}

export default BgmProvider;
