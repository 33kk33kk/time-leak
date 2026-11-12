/**
 * WebAudio dark-ambient bed — soft pads + slow pulse fallback when HTMLAudio
 * cannot start. Listenable: no square spam / sirens / chirps.
 */

import {
  AUDIO_LEVEL_GAIN,
  readBgmVolumeLevel,
  unlockGameAudio,
  type AudioLevel,
} from "@/lib/gameAudio";
import type { BgmIntensity } from "@/lib/bgm";

type BedHandle = {
  setGain: (value: number) => void;
  stop: () => void;
};

let bed: BedHandle | null = null;

const INTENSITY_GAIN: Record<BgmIntensity, number> = {
  soft: 0.55,
  normal: 0.7,
  climax: 0.42,
};

function targetGain(
  intensity: BgmIntensity,
  muted: boolean,
  level: AudioLevel
): number {
  if (muted) return 0;
  return 0.09 * INTENSITY_GAIN[intensity] * AUDIO_LEVEL_GAIN[level];
}

export function isAmbientBedRunning(): boolean {
  return bed != null;
}

export function stopAmbientBed(): void {
  bed?.stop();
  bed = null;
}

export function setAmbientBedGain(
  intensity: BgmIntensity,
  muted: boolean,
  level: AudioLevel = readBgmVolumeLevel()
): void {
  bed?.setGain(targetGain(intensity, muted, level));
}

/** Start (or keep) a looping dark ambient WebAudio bed. */
export function startAmbientBed(
  intensity: BgmIntensity = "soft",
  muted = false,
  level: AudioLevel = readBgmVolumeLevel()
): boolean {
  if (typeof window === "undefined") return false;
  if (muted) {
    stopAmbientBed();
    return false;
  }
  if (bed) {
    setAmbientBedGain(intensity, muted, level);
    return true;
  }

  try {
    unlockGameAudio();
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ac = new AC();
    void ac.resume();

    const master = ac.createGain();
    master.gain.value = targetGain(intensity, muted, level);
    master.connect(ac.destination);

    const stopFns: Array<() => void> = [];

    const startOsc = (
      freq: number,
      type: OscillatorType,
      gain: number,
      lfoHz?: number,
      lfoDepth?: number
    ) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      g.gain.value = gain;
      if (lfoHz != null && lfoDepth != null) {
        const lfo = ac.createOscillator();
        const lg = ac.createGain();
        lfo.type = "sine";
        lfo.frequency.value = lfoHz;
        lg.gain.value = lfoDepth;
        // Center around base gain so LFO breathes rather than gates to silence.
        lfo.connect(lg);
        lg.connect(g.gain);
        lfo.start();
        stopFns.push(() => {
          try {
            lfo.stop();
          } catch {
            /* */
          }
        });
      }
      osc.connect(g);
      g.connect(master);
      osc.start();
      stopFns.push(() => {
        try {
          osc.stop();
        } catch {
          /* */
        }
      });
    };

    // Soft low pads
    startOsc(55, "sine", 0.42, 0.04, 0.1);
    startOsc(82.41, "sine", 0.26, 0.055, 0.07);
    startOsc(110, "sine", 0.1, 0.03, 0.04);
    startOsc(36.71, "sine", 0.32, 0.025, 0.08);

    // Slow pulse: amplitude LFO on a low sine (subtle heartbeat feel)
    {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      const lfo = ac.createOscillator();
      const depth = ac.createGain();
      osc.type = "sine";
      osc.frequency.value = 48;
      // Base quiet floor + LFO depth → soft thumps, not beeps
      g.gain.value = 0.06;
      lfo.type = "sine";
      lfo.frequency.value = 0.8;
      depth.gain.value = 0.14;
      lfo.connect(depth);
      depth.connect(g.gain);
      osc.connect(g);
      g.connect(master);
      osc.start();
      lfo.start();
      stopFns.push(() => {
        try {
          osc.stop();
          lfo.stop();
        } catch {
          /* */
        }
      });
    }

    // Quiet dark air (looped noise through lowpass)
    {
      const n = Math.floor(ac.sampleRate * 2);
      const buf = ac.createBuffer(1, n, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 260;
      filter.Q.value = 0.4;
      const g = ac.createGain();
      g.gain.value = 0.015;
      src.connect(filter);
      filter.connect(g);
      g.connect(master);
      src.start();
      stopFns.push(() => {
        try {
          src.stop();
        } catch {
          /* */
        }
      });
    }

    bed = {
      setGain: (value: number) => {
        const t = ac.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setTargetAtTime(value, t, 0.08);
      },
      stop: () => {
        for (const fn of stopFns) fn();
        try {
          void ac.close();
        } catch {
          /* */
        }
        bed = null;
      },
    };
    return true;
  } catch {
    bed = null;
    return false;
  }
}
