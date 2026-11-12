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
  | "chronosMerge"
  | "chronosSuck"
  | "chronosChime"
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
  // Default mid — short cues should stay under the BGM bed.
  if (typeof window === "undefined") return 1;
  try {
    const raw = window.localStorage.getItem(SFX_VOLUME_KEY);
    if (raw == null) return 1;
    return clampLevel(raw);
  } catch {
    return 1;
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

/** @deprecated Unlock no longer plays a blast — kept as no-op for callers. */
export function playUnlockBlast(): { ok: boolean; reason?: string } {
  unlockGameAudio();
  return { ok: true };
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

  // Quiet + short: prefer sine/triangle; avoid square/saw spam.
  switch (kind) {
    case "tick":
      tone(660, 0.028, "sine", 0.018);
      break;
    case "step":
      tone(520, 0.025, "triangle", 0.016);
      tone(700, 0.02, "sine", 0.012, 0.018);
      break;
    case "heartbeat":
      tone(55, 0.08, "sine", 0.06);
      tone(45, 0.1, "sine", 0.04, 0.11);
      break;
    case "lock":
      noiseBurst(0.035, 0.028);
      tone(200, 0.09, "triangle", 0.045, 0, 120);
      break;
    case "whoosh":
      noiseBurst(0.12, 0.03);
      tone(420, 0.14, "triangle", 0.016, 0, 140);
      break;
    case "slam":
      noiseBurst(0.05, 0.04);
      tone(80, 0.14, "sine", 0.07, 0, 42);
      break;
    case "compare":
      tone(330, 0.06, "sine", 0.03);
      tone(495, 0.07, "triangle", 0.028, 0.06);
      tone(660, 0.09, "sine", 0.032, 0.12);
      break;
    case "winRound":
      tone(523, 0.07, "triangle", 0.032);
      tone(659, 0.08, "sine", 0.03, 0.06);
      tone(784, 0.11, "triangle", 0.034, 0.12);
      break;
    case "loseRound":
      tone(200, 0.14, "triangle", 0.035, 0, 100);
      noiseBurst(0.08, 0.022, 0.04);
      break;
    case "tie":
      tone(300, 0.07, "sine", 0.028);
      tone(300, 0.07, "sine", 0.022, 0.12);
      break;
    case "victory":
      tone(392, 0.08, "triangle", 0.036);
      tone(523, 0.08, "sine", 0.034, 0.08);
      tone(659, 0.1, "triangle", 0.036, 0.16);
      tone(784, 0.16, "sine", 0.04, 0.26);
      break;
    case "defeat":
      tone(160, 0.22, "triangle", 0.04, 0, 70);
      tone(90, 0.28, "sine", 0.05, 0.08);
      break;
    case "bonus":
      tone(660, 0.06, "sine", 0.028);
      tone(880, 0.08, "sine", 0.03, 0.05);
      tone(1174, 0.1, "triangle", 0.032, 0.11);
      break;
    case "tabSwitch":
      tone(440, 0.035, "sine", 0.02);
      tone(560, 0.04, "triangle", 0.018, 0.03);
      break;
    case "loginReward":
      tone(523, 0.06, "sine", 0.03);
      tone(659, 0.07, "sine", 0.032, 0.05);
      tone(784, 0.1, "triangle", 0.034, 0.11);
      break;
    case "dividendClaim":
      tone(392, 0.05, "sine", 0.024);
      tone(523, 0.07, "triangle", 0.028, 0.05);
      tone(659, 0.1, "sine", 0.03, 0.11);
      break;
    case "bestSave":
      tone(440, 0.06, "sine", 0.026);
      tone(554, 0.07, "triangle", 0.028, 0.05);
      tone(659, 0.1, "sine", 0.03, 0.11);
      break;
    case "chronosMerge":
      // Stub merge / collide — two tones slam into a low thump.
      tone(660, 0.05, "sine", 0.028);
      tone(880, 0.06, "triangle", 0.03, 0.04);
      tone(180, 0.12, "sine", 0.04, 0.08, 120);
      break;
    case "chronosSuck":
      // Stub suck / fly toward life chip — descending whoosh.
      tone(720, 0.14, "sine", 0.03, 0, 420);
      tone(480, 0.12, "triangle", 0.022, 0.05, 280);
      break;
    case "chronosChime":
      // Stub land chime at 残り chip.
      tone(784, 0.07, "sine", 0.032);
      tone(1046, 0.1, "triangle", 0.034, 0.06);
      tone(1318, 0.12, "sine", 0.028, 0.12);
      break;
    case "insuranceToggle":
      tone(360, 0.045, "sine", 0.022);
      tone(500, 0.055, "triangle", 0.024, 0.04);
      break;
    case "insuranceConsume":
      tone(260, 0.08, "triangle", 0.028, 0, 180);
      tone(400, 0.09, "sine", 0.026, 0.05);
      break;
    case "uiSoft":
      tone(480, 0.04, "sine", 0.018);
      break;
  }
}
