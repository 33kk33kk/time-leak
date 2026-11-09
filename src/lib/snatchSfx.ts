/**
 * Procedural Snatch SFX via Web Audio — no asset downloads.
 * Short, punchy one-shots for commit-duel cinema.
 */

type SfxKind =
  | "tick"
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
  | "bonus";

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      ctx = new AC();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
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
  if (!ac) return;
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
  g.connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

function noiseBurst(duration: number, gain = 0.05, when = 0): void {
  const ac = getCtx();
  if (!ac) return;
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
  g.connect(ac.destination);
  src.start(t0);
}

export function unlockSnatchSfx(): void {
  getCtx();
}

export function playSnatchSfx(kind: SfxKind): void {
  switch (kind) {
    case "tick":
      tone(880, 0.04, "square", 0.04);
      break;
    case "heartbeat":
      tone(55, 0.09, "sine", 0.12);
      tone(45, 0.12, "sine", 0.08, 0.12);
      break;
    case "lock":
      noiseBurst(0.05, 0.06);
      tone(220, 0.12, "triangle", 0.1, 0, 110);
      tone(440, 0.08, "square", 0.05, 0.04);
      break;
    case "whoosh":
      noiseBurst(0.18, 0.07);
      tone(600, 0.2, "sawtooth", 0.03, 0, 120);
      break;
    case "slam":
      noiseBurst(0.08, 0.1);
      tone(90, 0.18, "sine", 0.16, 0, 40);
      tone(180, 0.1, "square", 0.06, 0.02);
      break;
    case "compare":
      tone(330, 0.08, "triangle", 0.07);
      tone(495, 0.1, "triangle", 0.07, 0.08);
      tone(660, 0.14, "triangle", 0.08, 0.16);
      break;
    case "winRound":
      tone(523, 0.1, "square", 0.07);
      tone(659, 0.12, "square", 0.07, 0.08);
      tone(784, 0.18, "square", 0.08, 0.16);
      break;
    case "loseRound":
      tone(220, 0.2, "sawtooth", 0.08, 0, 90);
      noiseBurst(0.12, 0.05, 0.05);
      break;
    case "tie":
      tone(300, 0.1, "triangle", 0.06);
      tone(300, 0.1, "triangle", 0.05, 0.14);
      break;
    case "victory":
      tone(392, 0.12, "square", 0.08);
      tone(523, 0.12, "square", 0.08, 0.1);
      tone(659, 0.12, "square", 0.09, 0.2);
      tone(784, 0.28, "square", 0.1, 0.32);
      noiseBurst(0.2, 0.04, 0.3);
      break;
    case "defeat":
      tone(180, 0.35, "sawtooth", 0.1, 0, 60);
      tone(90, 0.4, "sine", 0.12, 0.1);
      break;
    case "bonus":
      tone(880, 0.08, "sine", 0.06);
      tone(1174, 0.1, "sine", 0.07, 0.07);
      tone(1568, 0.16, "sine", 0.08, 0.14);
      break;
  }
}
