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
  setAmbientBedGain,
  startAmbientBed,
  stopAmbientBed,
} from "@/lib/ambientBed";
import {
  applySfxMasterGain,
  probeAudioOutput,
  readBgmVolumeLevel,
  readSfxMuted,
  readSfxVolumeLevel,
  unlockGameAudio,
  writeBgmVolumeLevel,
  writeSfxMuted,
  writeSfxVolumeLevel,
  type AudioLevel,
} from "@/lib/gameAudio";

export type AudioUnlockStatus =
  | { kind: "idle" }
  | { kind: "ok" }
  | { kind: "fail"; reason: string };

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
  enableSound: () => void;
  unlockStatus: AudioUnlockStatus;
  /** One-shot env note for settings (e.g. no audiooutput). */
  envWarning: string | null;
  clearEnvWarning: () => void;
  started: boolean;
};

const BgmContext = createContext<BgmContextValue | null>(null);

const NO_OUTPUT_SEEN_KEY = "time-leak.audioNoOutputSeen";

export function useBgm(): BgmContextValue {
  const ctx = useContext(BgmContext);
  if (!ctx) {
    throw new Error("useBgm must be used within BgmProvider");
  }
  return ctx;
}

export function useBgmOptional(): BgmContextValue | null {
  return useContext(BgmContext);
}

export function BgmProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mutedRef = useRef(false);
  const sfxMutedRef = useRef(false);
  const bgmVolRef = useRef<AudioLevel>(2);
  const intensityRef = useRef<BgmIntensity>("soft");
  const unlockedRef = useRef(false);
  const startedRef = useRef(false);
  const unlockingRef = useRef(false);
  const arenaOverrideRef = useRef(false);

  const [muted, setMutedState] = useState(false);
  const [bgmVolume, setBgmVolumeState] = useState<AudioLevel>(2);
  const [sfxMuted, setSfxMutedState] = useState(false);
  const [sfxVolume, setSfxVolumeState] = useState<AudioLevel>(2);
  const [intensity, setIntensityState] = useState<BgmIntensity>("soft");
  const [unlocked, setUnlocked] = useState(false);
  const [started, setStarted] = useState(false);
  const [unlockStatus, setUnlockStatus] = useState<AudioUnlockStatus>({
    kind: "idle",
  });
  const [envWarning, setEnvWarning] = useState<string | null>(null);

  mutedRef.current = muted;
  sfxMutedRef.current = sfxMuted;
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
    // Prefer ogg when supported; mp3 otherwise.
    const canOgg =
      typeof audio.canPlayType === "function" &&
      audio.canPlayType('audio/ogg; codecs="vorbis"') !== "";
    audio.src = canOgg ? BGM_SRC_OGG : BGM_SRC_MP3;
    audio.volume = volumeFor("soft", false, 2);
    audioRef.current = audio;
    void audio.load();
    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
      stopAmbientBed();
    };
  }, []);

  const applyVolume = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const v = volumeFor(
      intensityRef.current,
      mutedRef.current,
      bgmVolRef.current
    );
    audio.volume = Math.max(0, Math.min(1, v));
    setAmbientBedGain(
      intensityRef.current,
      mutedRef.current,
      bgmVolRef.current
    );
  }, []);

  const playIfAllowed = useCallback(async (): Promise<{
    ok: boolean;
    reason?: string;
  }> => {
    if (mutedRef.current) {
      audioRef.current?.pause();
      stopAmbientBed();
      return { ok: false, reason: "muted" };
    }
    const audio = audioRef.current;
    if (!audio) return { ok: false, reason: "no-element" };
    applyVolume();
    try {
      await audio.play();
      if (audio.paused) throw new Error("still-paused");
      startedRef.current = true;
      setStarted(true);
      stopAmbientBed();
      return { ok: true };
    } catch (e) {
      const reason = e instanceof Error ? e.name || e.message : "play-fail";
      // Soft WebAudio bed so the app still has real looping BGM energy.
      if (
        startAmbientBed(
          intensityRef.current,
          mutedRef.current,
          bgmVolRef.current
        )
      ) {
        startedRef.current = true;
        setStarted(true);
        return { ok: true, reason: `html-fail:${reason}+bed` };
      }
      return { ok: false, reason };
    }
  }, [applyVolume]);

  const clearEnvWarning = useCallback(() => setEnvWarning(null), []);

  const unlock = useCallback(() => {
    unlockedRef.current = true;
    setUnlocked(true);
    unlockGameAudio();
    applySfxMasterGain();

    // Already running — keep bed/loop alive, never re-toast.
    if (startedRef.current) {
      if (!mutedRef.current) void playIfAllowed();
      return;
    }

    if (unlockingRef.current) return;

    if (mutedRef.current && sfxMutedRef.current) {
      setUnlockStatus({ kind: "fail", reason: "muted" });
      return;
    }

    unlockingRef.current = true;
    void (async () => {
      try {
        const probe = await probeAudioOutput();
        const play = await playIfAllowed();
        if (typeof window !== "undefined") {
          (window as unknown as { __timeLeakAudio?: unknown }).__timeLeakAudio =
            {
              play,
              probe,
              muted: mutedRef.current,
              sfxMuted: sfxMutedRef.current,
              started: startedRef.current,
              audioPaused: audioRef.current?.paused ?? null,
              audioTime: audioRef.current?.currentTime ?? null,
            };
        }

        // No success toast. Env warning at most once → settings only.
        if (!probe.hasOutput) {
          setUnlockStatus({ kind: "fail", reason: "no-output" });
          try {
            if (window.localStorage.getItem(NO_OUTPUT_SEEN_KEY) !== "1") {
              window.localStorage.setItem(NO_OUTPUT_SEEN_KEY, "1");
              setEnvWarning("no-output");
            }
          } catch {
            setEnvWarning("no-output");
          }
          return;
        }

        if (play.ok) {
          setUnlockStatus({ kind: "ok" });
          return;
        }
        setUnlockStatus({ kind: "fail", reason: play.reason ?? "play-fail" });
      } finally {
        unlockingRef.current = false;
      }
    })();
  }, [playIfAllowed]);

  const enableSound = useCallback(() => {
    writeBgmMuted(false);
    writeSfxMuted(false);
    mutedRef.current = false;
    sfxMutedRef.current = false;
    setMutedState(false);
    setSfxMutedState(false);
    writeBgmVolumeLevel(2);
    writeSfxVolumeLevel(2);
    bgmVolRef.current = 2;
    setBgmVolumeState(2);
    setSfxVolumeState(2);
    applySfxMasterGain(2);
    unlockingRef.current = false;
    unlock();
  }, [unlock]);

  // First gesture anywhere in the app unlocks audio — no UI.
  useEffect(() => {
    const onGesture = () => unlock();
    const opts: AddEventListenerOptions = { capture: true };
    window.addEventListener("pointerdown", onGesture, opts);
    window.addEventListener("touchstart", onGesture, opts);
    window.addEventListener("keydown", onGesture, opts);
    return () => {
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("touchstart", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
    };
  }, [unlock]);

  useEffect(() => {
    if (!unlocked) return;
    if (mutedRef.current) return;
    void playIfAllowed();
  }, [unlocked, playIfAllowed]);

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
      stopAmbientBed();
    } else {
      void playIfAllowed();
    }
  }, [muted, unlocked, intensity, bgmVolume, applyVolume, playIfAllowed]);

  const setMuted = useCallback(
    (next: boolean) => {
      writeBgmMuted(next);
      mutedRef.current = next;
      setMutedState(next);
      if (!next) {
        unlockingRef.current = false;
        unlock();
      } else {
        audioRef.current?.pause();
        stopAmbientBed();
      }
    },
    [unlock]
  );

  const setBgmVolume = useCallback(
    (level: AudioLevel) => {
      writeBgmVolumeLevel(level);
      bgmVolRef.current = level;
      setBgmVolumeState(level);
      applyVolume();
      if (!mutedRef.current) void playIfAllowed();
    },
    [applyVolume, playIfAllowed]
  );

  const setSfxMuted = useCallback((next: boolean) => {
    writeSfxMuted(next);
    sfxMutedRef.current = next;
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
      enableSound,
      unlockStatus,
      envWarning,
      clearEnvWarning,
      started,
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
      enableSound,
      unlockStatus,
      envWarning,
      clearEnvWarning,
      started,
    ]
  );

  return (
    <BgmContext.Provider value={value}>{children}</BgmContext.Provider>
  );
}

export default BgmProvider;
