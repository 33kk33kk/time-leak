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
import { useI18n } from "@/components/I18nProvider";
import {
  BGM_SRC_MP3,
  intensityForPath,
  readBgmMuted,
  volumeFor,
  writeBgmMuted,
  type BgmIntensity,
} from "@/lib/bgm";
import {
  applySfxMasterGain,
  playUnlockBlast,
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
  started: boolean;
};

const BgmContext = createContext<BgmContextValue | null>(null);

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

function AudioStatusBanner({
  status,
  started,
  muted,
  sfxMuted,
  onEnable,
}: {
  status: AudioUnlockStatus;
  started: boolean;
  muted: boolean;
  sfxMuted: boolean;
  onEnable: () => void;
}) {
  const { t } = useI18n();
  const showFail = status.kind === "fail";
  const showOk = status.kind === "ok";
  const showTapHint = !started && !showOk && !showFail && status.kind === "idle";
  const showEnable = muted || sfxMuted;

  if (!showFail && !showOk && !showTapHint && !showEnable) return null;

  let body = "";
  if (showOk) body = t("audioUnlockOk");
  else if (showFail) {
    if (status.reason === "muted") body = t("audioUnlockFailMuted");
    else if (status.reason === "suspended") body = t("audioUnlockFailSuspended");
    else if (status.reason === "no-element") body = t("audioUnlockFailNoElement");
    else if (status.reason === "no-output") body = t("audioUnlockFailNoOutput");
    else body = t("audioUnlockFailPlay", { reason: status.reason });
  } else if (showTapHint) body = t("audioUnlockTap");

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(3.25rem+env(safe-area-inset-top))] z-[80] flex justify-center px-3">
      <div className="pointer-events-auto flex w-full max-w-[390px] flex-col gap-1.5">
        {body ? (
          <div
            role="status"
            className={`border px-3 py-2 text-[13px] font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.35)] ${
              showOk
                ? "border-[color:var(--gain)] bg-[color:var(--surface-strong)] text-[color:var(--gain)]"
                : showFail
                  ? "border-[color:var(--accent)] bg-[color:var(--surface-strong)] text-[color:var(--ink)]"
                  : "border-[color:var(--line)] bg-[color:var(--surface-strong)] text-[color:var(--ink)]"
            }`}
          >
            {body}
          </div>
        ) : null}
        {showEnable ? (
          <button
            type="button"
            onClick={onEnable}
            className="min-h-11 w-full bg-[color:var(--accent)] text-[13px] font-bold text-[color:var(--death-ink)]"
          >
            {t("audioEnableCta")}
          </button>
        ) : null}
      </div>
    </div>
  );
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
  const chirpedRef = useRef(false);
  const arenaOverrideRef = useRef(false);
  const droneRef = useRef<{ stop: () => void } | null>(null);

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
    audio.src = BGM_SRC_MP3;
    audio.volume = volumeFor("soft", false, 2);
    audioRef.current = audio;
    void audio.load();
    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
      droneRef.current?.stop();
      droneRef.current = null;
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
    audio.volume = mutedRef.current ? 0 : Math.max(0.2, v);
  }, []);

  /** Soft oscillator drone if mp3 cannot start — still proves WebAudio path. */
  const startOscillatorDrone = useCallback(() => {
    if (mutedRef.current) return false;
    if (droneRef.current) return true;
    try {
      unlockGameAudio();
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ac = new AC();
      void ac.resume();
      const osc = ac.createOscillator();
      const lfo = ac.createOscillator();
      const g = ac.createGain();
      const lg = ac.createGain();
      osc.type = "sine";
      osc.frequency.value = 110;
      lfo.frequency.value = 0.15;
      lg.gain.value = 8;
      lfo.connect(lg);
      lg.connect(osc.frequency);
      g.gain.value = 0.06 * (bgmVolRef.current === 0 ? 0.5 : bgmVolRef.current === 2 ? 1.2 : 1);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start();
      lfo.start();
      droneRef.current = {
        stop: () => {
          try {
            osc.stop();
            lfo.stop();
            void ac.close();
          } catch {
            /* */
          }
          droneRef.current = null;
        },
      };
      return true;
    } catch {
      return false;
    }
  }, []);

  const playIfAllowed = useCallback(async (): Promise<{
    ok: boolean;
    reason?: string;
  }> => {
    if (mutedRef.current) return { ok: false, reason: "muted" };
    const audio = audioRef.current;
    if (!audio) return { ok: false, reason: "no-element" };
    applyVolume();
    try {
      await audio.play();
      if (audio.paused) return { ok: false, reason: "still-paused" };
      startedRef.current = true;
      setStarted(true);
      droneRef.current?.stop();
      return { ok: true };
    } catch (e) {
      const reason = e instanceof Error ? e.name || e.message : "play-fail";
      // Fallback drone so WebAudio still makes energy on this machine.
      if (startOscillatorDrone()) {
        startedRef.current = true;
        setStarted(true);
        return { ok: true, reason: `mp3-fail:${reason}+drone` };
      }
      return { ok: false, reason };
    }
  }, [applyVolume, startOscillatorDrone]);

  const reportStatus = useCallback((next: AudioUnlockStatus) => {
    setUnlockStatus(next);
    if (next.kind === "ok") {
      window.setTimeout(() => {
        setUnlockStatus((cur) => (cur.kind === "ok" ? { kind: "idle" } : cur));
      }, 3200);
    }
  }, []);

  const unlock = useCallback(() => {
    unlockedRef.current = true;
    setUnlocked(true);
    unlockGameAudio();
    applySfxMasterGain();

    if (mutedRef.current && sfxMutedRef.current) {
      reportStatus({ kind: "fail", reason: "muted" });
      return;
    }

    // Loud blast first — independent of HTMLAudio element timing.
    if (!chirpedRef.current && !sfxMutedRef.current) {
      chirpedRef.current = true;
      const blast = playUnlockBlast();
      if (!blast.ok) {
        reportStatus({
          kind: "fail",
          reason: blast.reason ?? "blast-fail",
        });
      }
    }

    void (async () => {
      const probe = await probeAudioOutput();
      const play = await playIfAllowed();
      if (typeof window !== "undefined") {
        (window as unknown as { __timeLeakAudio?: unknown }).__timeLeakAudio = {
          play,
          probe,
          muted: mutedRef.current,
          sfxMuted: sfxMutedRef.current,
          started: startedRef.current,
          audioPaused: audioRef.current?.paused ?? null,
          audioTime: audioRef.current?.currentTime ?? null,
        };
      }
      // Empty audiooutput list ⇒ VM/desktop has nowhere to route sound.
      // Still start engines for when the user opens a published preview locally.
      if (!probe.hasOutput) {
        reportStatus({ kind: "fail", reason: "no-output" });
        return;
      }
      if (play.ok) {
        reportStatus({ kind: "ok" });
        return;
      }
      reportStatus({ kind: "fail", reason: play.reason ?? "play-fail" });
    })();
  }, [playIfAllowed, reportStatus]);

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
    chirpedRef.current = false; // allow fresh blast
    unlock();
  }, [unlock]);

  // Any pointer/key on document — including letterbox outside phone frame.
  useEffect(() => {
    const onGesture = () => unlock();
    const opts: AddEventListenerOptions = { capture: true };
    window.addEventListener("pointerdown", onGesture, opts);
    window.addEventListener("touchstart", onGesture, opts);
    window.addEventListener("keydown", onGesture, opts);
    document.addEventListener("pointerdown", onGesture, opts);
    document.documentElement.addEventListener("pointerdown", onGesture, opts);
    const shell = document.querySelector("[data-phone-shell]");
    shell?.addEventListener("pointerdown", onGesture, opts);
    return () => {
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("touchstart", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
      document.removeEventListener("pointerdown", onGesture, true);
      document.documentElement.removeEventListener("pointerdown", onGesture, true);
      shell?.removeEventListener("pointerdown", onGesture, true);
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
      droneRef.current?.stop();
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
        chirpedRef.current = false;
        unlock();
      } else {
        audioRef.current?.pause();
        droneRef.current?.stop();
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
    playUnlockBlast();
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
      started,
    ]
  );

  return (
    <BgmContext.Provider value={value}>
      <AudioStatusBanner
        status={unlockStatus}
        started={started}
        muted={muted}
        sfxMuted={sfxMuted}
        onEnable={enableSound}
      />
      {children}
    </BgmContext.Provider>
  );
}

export default BgmProvider;
