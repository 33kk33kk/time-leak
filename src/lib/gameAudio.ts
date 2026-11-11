/**
 * Multi-layer game audio — shared WebAudio SFX + prefs.
 * BGM stays on HTMLAudioElement (see bgm.ts / BgmProvider);
 * SFX are procedural one-shots through this module.
 */

export const SFX_MUTE_KEY = "time-leak.sfxMuted";
export const SFX_VOLUME_KEY = "time-leak.sfxVolume";
export const BGM_VOLUME_KEY = "time-leak.bgmVolume";

/** Discrete preference steps stored as 0|1|2. */
export type AudioLevel = 0 | 1 | 2;

export const AUDIO_LEVEL_GAIN: Record<AudioLevel, number> = {
  0: 0.35,
  1: 0.7,
  2: 1,
};

export type GameSfxKind =
  | "tick"
  | "step"
  | "heartbeat"
  | "lock"
  | "whoosh"
  | "slam"
  | "compare"
  | "winRound"
  | "loseRound"
  | "tie"
  | "victory"
  | "defeat"
  | "bonus"
  | "tabSwitch"
  | "loginReward"
  | "dividendClaim"
  | "bestSave"
  | "insuranceToggle"
  | "insuranceConsume"
  | "uiSoft";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let lastPlayAt: Partial<Record<GameSfxKind, number>> = {};

function clampLevel(n: unknown): AudioLevel {
  const v = Math.floor(Number(n));
  if (v <= 0) return 0;
  if (v >= 2) return 2;
  return 1;
}

export function readSfxMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SFX_MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeSfxMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SFX_MUTE_KEY, muted ? "1" : "0");
  } catch {
    /* */
  }
}

export function readSfxVolumeLevel(): AudioLevel {
  // Fresh profiles default HIGH so first chirp is unmistakable.
  if (typeof window === "undefined") return 2;
  try {
    const raw = window.localStorage.getItem(SFX_VOLUME_KEY);
    if (raw == null) return 2;
    return clampLevel(raw);
  } catch {
    return 2;
  }
}

export function writeSfxVolumeLevel(level: AudioLevel): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SFX_VOLUME_KEY, String(clampLevel(level)));
  } catch {
    /* */
  }
}

export function readBgmVolumeLevel(): AudioLevel {
  // Fresh profiles default HIGH.
  if (typeof window === "undefined") return 2;
  try {
    const raw = window.localStorage.getItem(BGM_VOLUME_KEY);
    if (raw == null) return 2;
    return clampLevel(raw);
  } catch {
    return 2;
  }
}

export function writeBgmVolumeLevel(level: AudioLevel): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BGM_VOLUME_KEY, String(clampLevel(level)));
  } catch {
    /* */
  }
}

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = AUDIO_LEVEL_GAIN[readSfxVolumeLevel()];
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function unlockGameAudio(): void {
  const ac = getCtx();
  if (ac && ac.state === "suspended") {
    void ac.resume().catch(() => {});
  }
}

/** Loud unmistakable chirp — bypasses soft SFX gains for unlock proof. */
export function playUnlockBlast(): { ok: boolean; reason?: string } {
  const ac = getCtx();
  const out = dest();
  if (!ac || !out) return { ok: false, reason: "no-context" };
  if (ac.state === "suspended") {
    void ac.resume().catch(() => {});
  }
  try {
    const t0 = ac.currentTime;
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((f, i) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(f, t0 + i * 0.07);
      const peak = 0.22;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.07);
      g.gain.exponentialRampToValueAtTime(peak, t0 + i * 0.07 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.07 + 0.18);
      osc.connect(g);
      // Direct to destination AND master so mute-bypass for unlock proof
      // still respects hardware; master may be 0 if user muted SFX — use destination.
      g.connect(ac.destination);
      osc.start(t0 + i * 0.07);
      osc.stop(t0 + i * 0.07 + 0.2);
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "blast-fail" };
  }
}

export async function probeAudioOutput(): Promise<{
  hasOutput: boolean;
  labels: string[];
}> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return { hasOutput: true, labels: [] }; // unknown — don't block
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outs = devices.filter((d) => d.kind === "audiooutput");
    return {
      hasOutput: outs.length > 0,
      labels: outs.map((d) => d.label || d.deviceId.slice(0, 8)),
    };
  } catch {
    return { hasOutput: true, labels: [] };
  }
}

export function applySfxMasterGain(level: AudioLevel = readSfxVolumeLevel()): void {
  const ac = getCtx();
  if (!ac || !master) return;
  master.gain.setValueAtTime(AUDIO_LEVEL_GAIN[level], ac.currentTime);
}

function dest(): AudioNode | null {
  const ac = getCtx();
  if (!ac) return null;
  if (!master) {
    master = ac.createGain();
    master.gain.value = AUDIO_LEVEL_GAIN[readSfxVolumeLevel()];
    master.connect(ac.destination);
  }
  return master;
}

function tone(
  frequency: number,
  duration: number,
  type: OscillatorType,
  gain = 0.08,
  when = 0,
  slideTo?: number
): void {
  const ac = getCtx();
  const out = dest();
  if (!ac || !out) return;
  const t0 = ac.currentTime + when;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, t0);
  if (slideTo != null) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, slideTo),
      t0 + duration
    );
  }
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g);
  g.connect(out);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

function noiseBurst(duration: number, gain = 0.05, when = 0): void {
  const ac = getCtx();
  const out = dest();
  if (!ac || !out) return;
  const n = Math.floor(ac.sampleRate * duration);
  const buf = ac.createBuffer(1, n, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const g = ac.createGain();
  const t0 = ac.currentTime + when;
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  src.connect(g);
  g.connect(out);
  src.start(t0);
}

/** Min ms between identical cues (anti-spam). */
const DEBOUNCE_MS: Partial<Record<GameSfxKind, number>> = {
  tick: 40,
  step: 50,
  tabSwitch: 180,
  heartbeat: 120,
  uiSoft: 120,
};

function allowed(kind: GameSfxKind): boolean {
  if (readSfxMuted()) return false;
  const min = DEBOUNCE_MS[kind] ?? 0;
  if (min <= 0) return true;
  const now = Date.now();
  const prev = lastPlayAt[kind] ?? 0;
  if (now - prev < min) return false;
  lastPlayAt[kind] = now;
  return true;
}

export function playGameSfx(kind: GameSfxKind): void {
  if (!allowed(kind)) return;
  applySfxMasterGain();

  switch (kind) {
    case "tick":
      tone(880, 0.035, "square", 0.035);
      break;
    case "step":
      tone(720, 0.03, "square", 0.03);
      tone(960, 0.025, "triangle", 0.025, 0.02);
      break;
    case "heartbeat":
      tone(55, 0.09, "sine", 0.11);
      tone(45, 0.12, "sine", 0.07, 0.12);
      break;
    case "lock":
      noiseBurst(0.05, 0.055);
      tone(220, 0.12, "triangle", 0.09, 0, 110);
      tone(440, 0.08, "square", 0.045, 0.04);
      break;
    case "whoosh":
      noiseBurst(0.18, 0.06);
      tone(600, 0.2, "sawtooth", 0.028, 0, 120);
      break;
    case "slam":
      noiseBurst(0.08, 0.09);
      tone(90, 0.18, "sine", 0.14, 0, 40);
      tone(180, 0.1, "square", 0.05, 0.02);
      break;
    case "compare":
      tone(330, 0.08, "triangle", 0.06);
      tone(495, 0.1, "triangle", 0.06, 0.08);
      tone(660, 0.14, "triangle", 0.07, 0.16);
      break;
    case "winRound":
      tone(523, 0.1, "square", 0.065);
      tone(659, 0.12, "square", 0.065, 0.08);
      tone(784, 0.18, "square", 0.075, 0.16);
      break;
    case "loseRound":
      tone(220, 0.2, "sawtooth", 0.07, 0, 90);
      noiseBurst(0.12, 0.045, 0.05);
      break;
    case "tie":
      tone(300, 0.1, "triangle", 0.055);
      tone(300, 0.1, "triangle", 0.045, 0.14);
      break;
    case "victory":
      tone(392, 0.12, "square", 0.075);
      tone(523, 0.12, "square", 0.075, 0.1);
      tone(659, 0.12, "square", 0.08, 0.2);
      tone(784, 0.28, "square", 0.09, 0.32);
      noiseBurst(0.2, 0.035, 0.3);
      break;
    case "defeat":
      tone(180, 0.35, "sawtooth", 0.09, 0, 60);
      tone(90, 0.4, "sine", 0.11, 0.1);
      break;
    case "bonus":
      tone(880, 0.08, "sine", 0.055);
      tone(1174, 0.1, "sine", 0.065, 0.07);
      tone(1568, 0.16, "sine", 0.07, 0.14);
      break;
    case "tabSwitch":
      tone(480, 0.05, "triangle", 0.04);
      tone(640, 0.07, "triangle", 0.045, 0.04);
      break;
    case "loginReward":
      tone(523, 0.08, "sine", 0.06);
      tone(659, 0.1, "sine", 0.07, 0.07);
      tone(784, 0.14, "triangle", 0.08, 0.15);
      tone(1046, 0.18, "sine", 0.06, 0.26);
      break;
    case "dividendClaim":
      tone(392, 0.07, "triangle", 0.05);
      tone(523, 0.1, "triangle", 0.06, 0.06);
      tone(659, 0.16, "sine", 0.07, 0.14);
      break;
    case "bestSave":
      tone(440, 0.08, "square", 0.05);
      tone(554, 0.1, "square", 0.055, 0.07);
      tone(659, 0.16, "triangle", 0.065, 0.15);
      noiseBurst(0.08, 0.025, 0.12);
      break;
    case "insuranceToggle":
      tone(360, 0.06, "triangle", 0.045);
      tone(540, 0.08, "triangle", 0.05, 0.05);
      break;
    case "insuranceConsume":
      tone(280, 0.1, "sawtooth", 0.05, 0, 200);
      tone(420, 0.12, "triangle", 0.055, 0.06);
      noiseBurst(0.06, 0.03, 0.02);
      break;
    case "uiSoft":
      tone(520, 0.05, "sine", 0.035);
      break;
  }
}
