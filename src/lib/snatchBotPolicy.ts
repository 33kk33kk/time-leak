/**
 * Runtime sampler for the offline self-play Q policy
 * (see scripts/train-snatch-bot.mjs + internal note).
 *
 * Never peeks at the opponent's sealed commit for the current round.
 * Stake maps to skill → temperature / greediness of the learned policy.
 */

import policyJson from "@/lib/snatchBotPolicy.json";

/** Keep local — importing timeSnatchRules would cycle (rules → policy). */
const ROUNDS_TO_WIN = 3;

/**
 * Strip suicidal commits: never all-in when you still need 2+ round wins,
 * and avoid MAX when a single win is needed but opp can match for a tie.
 */
export function filterSuicidalCommits(
  acts: number[],
  bank: number,
  myWins: number,
  oppBank: number
): number[] {
  if (bank < 1) return [];
  const need = Math.max(1, ROUNDS_TO_WIN - Math.max(0, Math.floor(myWins)));
  let next = acts.filter((a) => a >= 1 && a <= bank);
  if (next.length === 0) next = [Math.min(bank, 1)];

  if (bank <= 1) return [1];

  if (need >= 2) {
    next = next.filter((a) => a < bank);
  }
  if (need === 1 && oppBank >= bank) {
    next = next.filter((a) => a < bank);
  }

  if (next.length === 0) {
    const safe = Math.max(1, Math.min(bank - 1, Math.floor(bank / (need + 1))));
    next = [safe];
  }
  return [...new Set(next)].sort((a, b) => a - b);
}

type PolicyFile = {
  version: number;
  bankBucket: number;
  actionLadder: number[];
  q: Record<string, Record<string, number>>;
};

const policy = policyJson as PolicyFile;
const BANK_BUCKET = policy.bankBucket || 5;
const LADDER = policy.actionLadder?.length
  ? policy.actionLadder
  : [1, 2, 3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 75, 100];

function clampCommit(commit: number, bank: number): number {
  const c = Math.floor(Number(commit));
  if (!Number.isFinite(c) || bank < 1) return 0;
  return Math.min(Math.max(c, 1), bank);
}

function bankBucket(bank: number): number {
  return Math.min(20, Math.floor(Math.max(0, bank) / BANK_BUCKET));
}

function lastBucket(lastOpp: number | null | undefined): number {
  if (lastOpp == null || lastOpp <= 0) return 0;
  return Math.min(20, Math.ceil(lastOpp / BANK_BUCKET));
}

export function snatchPolicyStateKey(
  myWins: number,
  oppWins: number,
  myBank: number,
  oppBank: number,
  lastOppCommit: number | null | undefined
): string {
  return `${myWins}${oppWins}|${bankBucket(myBank)}|${bankBucket(oppBank)}|${lastBucket(lastOppCommit)}`;
}

function legalActions(
  bank: number,
  opening: boolean,
  myWins: number,
  oppBank: number
): number[] {
  const set = new Set<number>();
  for (const a of LADDER) {
    if (a <= bank) set.add(a);
  }
  if (bank >= 1) {
    set.add(1);
    set.add(bank);
  }
  let acts = [...set].sort((a, b) => a - b);
  if (opening && bank > 8) {
    const cap = Math.max(3, Math.floor(bank * 0.32));
    acts = acts.filter((a) => a <= cap);
    if (acts.length === 0) {
      acts = [Math.min(bank, Math.max(1, Math.floor(bank * 0.15)))];
    }
  }
  return filterSuicidalCommits(acts, bank, myWins, oppBank);
}

function softmaxSample(
  acts: number[],
  scores: number[],
  temperature: number
): number {
  if (acts.length === 0) return 1;
  if (acts.length === 1) return acts[0]!;
  const t = Math.max(0.05, temperature);
  const max = Math.max(...scores);
  const weights = scores.map((s) => Math.exp((s - max) / t));
  const sum = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * sum;
  for (let i = 0; i < acts.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return acts[i]!;
  }
  return acts[acts.length - 1]!;
}

/**
 * Sample a commit from the learned Q table.
 * @param skill 0..1 from stake — higher → colder (greedier) softmax.
 */
export function sampleLearnedCommit(
  bank: number,
  myWins: number,
  oppWins: number,
  oppBank: number,
  lastOppCommit: number | null | undefined,
  skill: number
): number {
  if (bank < 1) return 0;
  if (bank === 1) return 1;

  const opening =
    myWins === 0 &&
    oppWins === 0 &&
    !(lastOppCommit != null && lastOppCommit > 0);
  const acts = legalActions(bank, opening, myWins, oppBank);
  const key = snatchPolicyStateKey(
    myWins,
    oppWins,
    bank,
    oppBank,
    lastOppCommit
  );
  const row = policy.q[key];

  // Temperature: weak ~1.1 (exploratory among learned), strong ~0.25 (near-greedy).
  const temperature = 1.15 - skill * 0.9;

  if (!row) {
    const need = Math.max(1, ROUNDS_TO_WIN - myWins);
    const base = Math.max(1, Math.floor(bank / (need + 1)));
    const jitter = Math.floor(
      Math.random() * Math.max(1, Math.floor(base * 0.35))
    );
    const raw = Math.min(acts[acts.length - 1] ?? base, base + jitter);
    return clampCommit(
      filterSuicidalCommits([raw], bank, myWins, oppBank)[0] ?? raw,
      bank
    );
  }

  const scores = acts.map((a) => row[String(a)] ?? -0.15);
  const pick = softmaxSample(acts, scores, temperature);
  return clampCommit(pick, bank);
}

export function snatchPolicyMeta(): {
  version: number;
  states: number;
} {
  return {
    version: policy.version,
    states: Object.keys(policy.q).length,
  };
}

/**
 * Turn-timer expiry: pick the safest legal non-suicidal commit.
 * Prefer a modest spend near bank/(winsStillNeeded+1); never peek opp hand.
 * Bank empty → 0 (forfeit hand per rules).
 */
export function safestTimeoutCommit(
  bank: number,
  myWins: number,
  oppWins: number,
  oppBank: number,
  lastOppCommit?: number | null
): number {
  if (bank < 1) return 0;
  if (bank === 1) return 1;

  const opening =
    myWins === 0 &&
    oppWins === 0 &&
    !(lastOppCommit != null && lastOppCommit > 0);
  const acts = legalActions(bank, opening, myWins, oppBank);
  if (acts.length === 0) return 1;

  const need = Math.max(1, ROUNDS_TO_WIN - Math.max(0, Math.floor(myWins)));
  const ideal = Math.max(1, Math.floor(bank / (need + 1)));

  let best = acts[0]!;
  let bestDist = Math.abs(best - ideal);
  for (const a of acts) {
    const d = Math.abs(a - ideal);
    // Prefer lower on ties — conserves hand bank.
    if (d < bestDist || (d === bestDist && a < best)) {
      best = a;
      bestDist = d;
    }
  }
  return clampCommit(best, bank);
}
