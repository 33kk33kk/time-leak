/**
 * Offline self-play trainer for Time Snatch silent bot.
 * Rules mirror src/lib/timeSnatchRules.ts — no peek at sealed commits.
 *
 * Usage: node scripts/train-snatch-bot.mjs
 * Writes: src/lib/snatchBotPolicy.json
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BANK_START = 100;
const ROUNDS_TO_WIN = 3;
const BANK_BUCKET = 5;
const EPISODES = 80_000;
const ALPHA = 0.18;
const GAMMA = 0.97;
const EPS_START = 0.35;
const EPS_END = 0.04;

const ACTION_LADDER = [
  1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 25, 30, 35, 40, 50, 60, 75, 100,
];

function clampCommit(commit, bank) {
  const c = Math.floor(Number(commit));
  if (!Number.isFinite(c) || bank < 1) return 0;
  return Math.min(Math.max(c, 1), bank);
}

function decideOutcome(winsA, winsB, bankA, bankB) {
  if (winsA >= ROUNDS_TO_WIN) return "a";
  if (winsB >= ROUNDS_TO_WIN) return "b";
  if (bankA < 1 && bankB < 1) {
    if (winsA > winsB) return "a";
    if (winsB > winsA) return "b";
    return "draw";
  }
  return null;
}

function resolve(bankA, bankB, winsA, winsB, rawA, rawB) {
  const commitA = clampCommit(rawA, bankA);
  const commitB = clampCommit(rawB, bankB);
  const nextBankA = Math.max(0, bankA - commitA);
  const nextBankB = Math.max(0, bankB - commitB);
  let nextWinsA = winsA;
  let nextWinsB = winsB;
  let result = "tie";
  if (commitA > commitB) {
    result = "a_wins";
    nextWinsA += 1;
  } else if (commitB > commitA) {
    result = "b_wins";
    nextWinsB += 1;
  }
  const outcome = decideOutcome(nextWinsA, nextWinsB, nextBankA, nextBankB);
  return {
    result,
    commitA,
    commitB,
    bankA: nextBankA,
    bankB: nextBankB,
    winsA: nextWinsA,
    winsB: nextWinsB,
    matchOver: outcome != null,
    outcome,
  };
}

function bankBucket(bank) {
  return Math.min(20, Math.floor(Math.max(0, bank) / BANK_BUCKET));
}

function lastBucket(lastOpp) {
  if (lastOpp == null || lastOpp <= 0) return 0;
  return Math.min(20, Math.ceil(lastOpp / BANK_BUCKET));
}

function stateKey(myWins, oppWins, myBank, oppBank, lastOpp) {
  return `${myWins}${oppWins}|${bankBucket(myBank)}|${bankBucket(oppBank)}|${lastBucket(lastOpp)}`;
}

function legalActions(bank, opening) {
  const raw = ACTION_LADDER.filter((a) => a <= bank);
  const set = new Set(raw);
  if (bank >= 1) set.add(1);
  if (bank >= 1) set.add(bank);
  let acts = [...set].sort((a, b) => a - b);
  // Opening: exclude suicidal all-in / near-all-in from the action set so
  // even exploration stays coherent.
  if (opening && bank > 8) {
    const cap = Math.max(3, Math.floor(bank * 0.32));
    acts = acts.filter((a) => a <= cap);
    if (acts.length === 0) acts = [Math.min(bank, Math.max(1, Math.floor(bank * 0.15)))];
  }
  return acts;
}

function getQ(table, key, action) {
  const row = table[key];
  if (!row) return 0;
  return row[String(action)] ?? 0;
}

function setQ(table, key, action, value) {
  if (!table[key]) table[key] = {};
  table[key][String(action)] = value;
}

function pickAction(table, key, acts, eps) {
  if (acts.length === 0) return 1;
  if (Math.random() < eps) {
    return acts[Math.floor(Math.random() * acts.length)];
  }
  let best = acts[0];
  let bestQ = -Infinity;
  for (const a of acts) {
    const q = getQ(table, key, a);
    if (q > bestQ) {
      bestQ = q;
      best = a;
    }
  }
  return best;
}

function maxQ(table, key, acts) {
  let best = -Infinity;
  for (const a of acts) {
    best = Math.max(best, getQ(table, key, a));
  }
  return best === -Infinity ? 0 : best;
}

function terminalReward(outcome, seat) {
  if (outcome === "draw") return 0;
  if (outcome === seat) return 1;
  return -1;
}

function playEpisode(table, eps) {
  let bankA = BANK_START;
  let bankB = BANK_START;
  let winsA = 0;
  let winsB = 0;
  let lastA = null;
  let lastB = null;
  let opening = true;

  // Trace for both seats: { key, action, seat }
  const trace = [];

  while (true) {
    if (bankA < 1 && bankB < 1) break;
    if (winsA >= ROUNDS_TO_WIN || winsB >= ROUNDS_TO_WIN) break;

    const keyA = stateKey(winsA, winsB, bankA, bankB, lastB);
    const keyB = stateKey(winsB, winsA, bankB, bankA, lastA);
    const actsA = legalActions(bankA, opening);
    const actsB = legalActions(bankB, opening);

    // Simultaneous sealed commits — each chooses without the other's action.
    const commitA =
      bankA < 1 ? 0 : pickAction(table, keyA, actsA, eps);
    const commitB =
      bankB < 1 ? 0 : pickAction(table, keyB, actsB, eps);

    if (bankA >= 1) trace.push({ key: keyA, action: commitA, seat: "a", acts: actsA });
    if (bankB >= 1) trace.push({ key: keyB, action: commitB, seat: "b", acts: actsB });

    const res = resolve(bankA, bankB, winsA, winsB, commitA || 1, commitB || 1);
    bankA = res.bankA;
    bankB = res.bankB;
    winsA = res.winsA;
    winsB = res.winsB;
    lastA = res.commitA;
    lastB = res.commitB;
    opening = false;

    // Light shaping: round win / lose (still no peek).
    const shapeA =
      res.result === "a_wins" ? 0.08 : res.result === "b_wins" ? -0.08 : -0.01;
    const shapeB = -shapeA;
    // Apply shaping via immediate TD toward shaped targets on last actions.
    if (trace.length >= 1) {
      // Defer shaping into final batch update using stored meta — simpler: accumulate.
    }
    void shapeA;
    void shapeB;

    if (res.matchOver) {
      return { outcome: res.outcome ?? "draw", trace };
    }
  }

  const outcome = decideOutcome(winsA, winsB, bankA, bankB) ?? "draw";
  return { outcome, trace };
}

function train() {
  const table = Object.create(null);
  for (let ep = 0; ep < EPISODES; ep++) {
    const t = ep / Math.max(1, EPISODES - 1);
    const eps = EPS_START + (EPS_END - EPS_START) * t;
    const { outcome, trace } = playEpisode(table, eps);

    // Monte-Carlo style update from terminal reward (seat-relative).
    for (let i = trace.length - 1; i >= 0; i--) {
      const step = trace[i];
      const R = terminalReward(outcome, step.seat);
      // Discount by how early the decision was.
      const depthFromEnd = trace.length - 1 - i;
      const G = R * Math.pow(GAMMA, depthFromEnd);
      const old = getQ(table, step.key, step.action);
      setQ(table, step.key, step.action, old + ALPHA * (G - old));
    }
  }

  // Compact: keep only top actions per state for runtime softmax.
  const policy = {};
  for (const [key, row] of Object.entries(table)) {
    const entries = Object.entries(row)
      .map(([a, q]) => [Number(a), q])
      .sort((x, y) => y[1] - x[1]);
    const top = entries.slice(0, 8);
    if (top.length === 0) continue;
    policy[key] = Object.fromEntries(top.map(([a, q]) => [String(a), Number(q.toFixed(5))]));
  }

  return {
    version: 1,
    bankStart: BANK_START,
    roundsToWin: ROUNDS_TO_WIN,
    bankBucket: BANK_BUCKET,
    episodes: EPISODES,
    actionLadder: ACTION_LADDER,
    states: Object.keys(policy).length,
    q: policy,
  };
}

const out = train();
const __dirname = dirname(fileURLToPath(import.meta.url));
const dest = join(__dirname, "../src/lib/snatchBotPolicy.json");
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify(out));
console.log(
  `Wrote ${dest} — states=${out.states} episodes=${out.episodes}`
);
