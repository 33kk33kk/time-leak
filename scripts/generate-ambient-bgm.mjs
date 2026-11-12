/**
 * Generate a listenable dark-ambient tension loop (WAV → mp3/ogg via ffmpeg).
 * Soft low pads + slow pulse + subtle muted rhythm. No chirps/sirens/squares.
 */
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const outDir = join(root, "public", "audio");
const wavPath = join(outDir, "time-tension-loop.wav");
const mp3Path = join(outDir, "time-tension-loop.mp3");
const oggPath = join(outDir, "time-tension-loop.ogg");

const SAMPLE_RATE = 44100;
const DURATION_SEC = 24; // seamless loop length
const N = SAMPLE_RATE * DURATION_SEC;

function clamp(x, lo = -1, hi = 1) {
  return Math.max(lo, Math.min(hi, x));
}

function softClip(x) {
  return Math.tanh(x * 1.15);
}

/** Slow ADSR-ish envelope gated by phase in [0,1] of the bar. */
function pulseEnv(phase, attack = 0.08, release = 0.55) {
  if (phase < attack) return phase / attack;
  const t = (phase - attack) / Math.max(1e-6, 1 - attack);
  return Math.exp(-t / release);
}

const left = new Float32Array(N);
const right = new Float32Array(N);

// Musical material: dark fifths / minor feel around A1/E2
const PAD_A = 55; // A1
const PAD_E = 82.41; // E2
const PAD_C = 65.41; // C2
const SUB = 36.71; // D1-ish sub

for (let i = 0; i < N; i++) {
  const t = i / SAMPLE_RATE;
  const loopPhase = t / DURATION_SEC;

  // Very slow pad breath (independent of hard beats)
  const breath =
    0.55 +
    0.45 * Math.sin(2 * Math.PI * (0.035 + 0.01 * Math.sin(2 * Math.PI * 0.011 * t)) * t);

  // Soft sine pads (slight detune for width)
  const pad =
    0.22 * Math.sin(2 * Math.PI * PAD_A * t) * breath +
    0.16 * Math.sin(2 * Math.PI * (PAD_A * 1.003) * t) * breath +
    0.14 * Math.sin(2 * Math.PI * PAD_E * t) * (0.7 + 0.3 * breath) +
    0.1 * Math.sin(2 * Math.PI * PAD_C * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.02 * t)) +
    0.12 * Math.sin(2 * Math.PI * SUB * t) * (0.75 + 0.25 * breath);

  // Subtle triangle-ish soft fifth (no harsh edges — blend of sines)
  const softFifth =
    0.045 *
    (Math.sin(2 * Math.PI * PAD_E * 2 * t) +
      0.35 * Math.sin(2 * Math.PI * PAD_E * 3 * t)) *
    (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.07 * t));

  // Slow heartbeat pulse (~48 BPM feeling → 0.8 Hz)
  const pulseHz = 0.8;
  const pulsePhase = (t * pulseHz) % 1;
  const thump =
    0.18 *
    pulseEnv(pulsePhase, 0.04, 0.35) *
    Math.sin(2 * Math.PI * 48 * t) *
    Math.exp(-pulsePhase * 4.5);

  // Secondary soft tick on off-beat (very quiet filtered noise-ish via random walk sine)
  const offPhase = ((t * pulseHz) + 0.5) % 1;
  const softTick =
    0.035 *
    pulseEnv(offPhase, 0.02, 0.18) *
    Math.sin(2 * Math.PI * 110 * t) *
    Math.exp(-offPhase * 8);

  // Barely-there noise bed (dark air)
  const noise =
    0.012 *
    (Math.random() * 2 - 1) *
    (0.4 + 0.6 * breath) *
    (0.7 + 0.3 * Math.sin(2 * Math.PI * 0.05 * t));

  // Crossfade seam: fade ends so loop joins cleanly
  let seam = 1;
  const fade = 0.35; // seconds
  if (t < fade) seam = t / fade;
  else if (t > DURATION_SEC - fade) seam = (DURATION_SEC - t) / fade;

  // Mild stereo width via tiny delay/phase offsets (baked sample offset)
  const mono = softClip((pad + softFifth + thump + softTick + noise) * seam);
  const width = 0.08 * Math.sin(2 * Math.PI * 0.13 * t) * softFifth * seam;
  left[i] = clamp(mono + width);
  right[i] = clamp(mono - width);
}

// Write 16-bit stereo WAV
const dataSize = N * 2 * 2;
const buf = Buffer.alloc(44 + dataSize);
buf.write("RIFF", 0);
buf.writeUInt32LE(36 + dataSize, 4);
buf.write("WAVE", 8);
buf.write("fmt ", 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20); // PCM
buf.writeUInt16LE(2, 22); // stereo
buf.writeUInt32LE(SAMPLE_RATE, 24);
buf.writeUInt32LE(SAMPLE_RATE * 2 * 2, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36);
buf.writeUInt32LE(dataSize, 40);
let o = 44;
for (let i = 0; i < N; i++) {
  const L = Math.max(-32768, Math.min(32767, Math.round(left[i] * 32000)));
  const R = Math.max(-32768, Math.min(32767, Math.round(right[i] * 32000)));
  buf.writeInt16LE(L, o);
  buf.writeInt16LE(R, o + 2);
  o += 4;
}

mkdirSync(outDir, { recursive: true });
writeFileSync(wavPath, buf);
console.log("wrote", wavPath, buf.length);

const ffmpegCandidates = [
  process.env.FFMPEG,
  "C:\\cursor-work\\tools\\ffmpeg\\ffmpeg-master-latest-win64-gpl-shared\\bin\\ffmpeg.exe",
  "ffmpeg",
].filter(Boolean);

let ffmpeg = null;
for (const c of ffmpegCandidates) {
  if (c === "ffmpeg" || existsSync(c)) {
    ffmpeg = c;
    break;
  }
}
if (!ffmpeg) {
  console.error("ffmpeg not found — wav only");
  process.exit(1);
}

function runFfmpeg(args) {
  const r = spawnSync(ffmpeg, args, { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

runFfmpeg([
  "-y",
  "-i",
  wavPath,
  "-codec:a",
  "libmp3lame",
  "-q:a",
  "4",
  mp3Path,
]);
runFfmpeg([
  "-y",
  "-i",
  wavPath,
  "-codec:a",
  "libvorbis",
  "-q:a",
  "4",
  oggPath,
]);
console.log("encoded", mp3Path, oggPath);
