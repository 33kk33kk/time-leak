/**
 * Lightweight Snatch life-combat rule checks (no test runner).
 * Run: node scripts/test-snatch-rules.mjs
 */

const BANK_START = 100;
const ROUNDS_TO_WIN = 3;
const VICTORY_BASE_MULT = 1.5;

function clampCommit(commit, bank) {
  const c = Math.floor(Number(commit));
  if (!Number.isFinite(c) || bank < 1) return 0;
  return Math.min(Math.max(c, 1), bank);
}

function matchLifeRemaining(oppWins) {
  return Math.max(0, ROUNDS_TO_WIN - Math.max(0, Math.floor(oppWins)));
}

function decideCommitMatchOutcome(
  winsA,
  winsB,
  bankA,
  bankB,
  damageDealtA = 0,
  damageDealtB = 0
) {
  const aKo = winsA >= ROUNDS_TO_WIN;
  const bKo = winsB >= ROUNDS_TO_WIN;
  if (aKo && bKo) {
    if (damageDealtA > damageDealtB) return "a";
    if (damageDealtB > damageDealtA) return "b";
    if (winsA !== winsB) return winsA > winsB ? "a" : "b";
    return "draw";
  }
  if (aKo) return "a";
  if (bKo) return "b";
  const aStuck = bankA < 1;
  const bStuck = bankB < 1;
  if (aStuck && bStuck) {
    if (winsA > winsB) return "a";
    if (winsB > winsA) return "b";
    if (damageDealtA > damageDealtB) return "a";
    if (damageDealtB > damageDealtA) return "b";
    return "draw";
  }
  if (aStuck) return "b";
  if (bStuck) return "a";
  return null;
}

function resolveCommits(
  bankA,
  bankB,
  winsA,
  winsB,
  rawCommitA,
  rawCommitB,
  damageDealtA = 0,
  damageDealtB = 0
) {
  const commitA = bankA < 1 ? 0 : clampCommit(rawCommitA, bankA);
  const commitB = bankB < 1 ? 0 : clampCommit(rawCommitB, bankB);
  const nextBankA = Math.max(0, bankA - commitA);
  const nextBankB = Math.max(0, bankB - commitB);
  let result = "tie";
  let nextWinsA = winsA;
  let nextWinsB = winsB;
  let nextDmgA = damageDealtA;
  let nextDmgB = damageDealtB;
  if (commitA === 0 && commitB === 0) {
    result = "tie";
  } else if (commitA === 0) {
    result = "b_wins";
    nextWinsB += 1;
    nextDmgB += commitB;
  } else if (commitB === 0) {
    result = "a_wins";
    nextWinsA += 1;
    nextDmgA += commitA;
  } else if (commitA > commitB) {
    result = "a_wins";
    nextWinsA += 1;
    nextDmgA += commitA;
  } else if (commitB > commitA) {
    result = "b_wins";
    nextWinsB += 1;
    nextDmgB += commitB;
  }
  const outcome = decideCommitMatchOutcome(
    nextWinsA,
    nextWinsB,
    nextBankA,
    nextBankB,
    nextDmgA,
    nextDmgB
  );
  return {
    result,
    commitA,
    commitB,
    bankA: nextBankA,
    bankB: nextBankB,
    winsA: nextWinsA,
    winsB: nextWinsB,
    damageDealtA: nextDmgA,
    damageDealtB: nextDmgB,
    matchOver: outcome != null,
    outcome,
  };
}

function lifePayoutT(outcome, stakeT, bankA, bankB, winsA = 3, winsB = 0) {
  const stake = Math.max(0, Math.floor(stakeT));
  if (outcome === "draw") {
    return { baseVictory: stake, bankBonus: 0, toA: stake, toB: stake };
  }
  const winnerBank = outcome === "a" ? bankA : bankB;
  const winnerWins = outcome === "a" ? winsA : winsB;
  const bankKept = Math.max(0, Math.min(BANK_START, Math.floor(winnerBank)));
  const oppLife = matchLifeRemaining(winnerWins);
  const margin = Math.max(0, bankKept - oppLife);
  const baseVictory = Math.floor(stake * VICTORY_BASE_MULT);
  const bankBonus = Math.floor(stake * (margin / BANK_START));
  const total = baseVictory + bankBonus;
  return {
    baseVictory,
    bankBonus,
    toA: outcome === "a" ? total : 0,
    toB: outcome === "b" ? total : 0,
  };
}

function filterSuicidalCommits(acts, bank, myWins, oppBank) {
  if (bank < 1) return [];
  const need = Math.max(1, ROUNDS_TO_WIN - Math.max(0, Math.floor(myWins)));
  let next = acts.filter((a) => a >= 1 && a <= bank);
  if (next.length === 0) next = [Math.min(bank, 1)];
  if (bank <= 1) return [1];
  if (need >= 2) next = next.filter((a) => a < bank);
  if (need === 1 && oppBank >= bank) next = next.filter((a) => a < bank);
  if (next.length === 0) {
    const safe = Math.max(1, Math.min(bank - 1, Math.floor(bank / (need + 1))));
    next = [safe];
  }
  return [...new Set(next)].sort((a, b) => a - b);
}

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error("FAIL:", msg);
  } else {
    console.log("ok:", msg);
  }
}

// Hand 0 loses immediately
{
  const r = resolveCommits(100, 100, 0, 0, 0, 12);
  assert(r.result === "b_wins", "hand 0 (A) loses to positive B");
  assert(r.winsB === 1 && r.damageDealtB === 12, "B damage from winning hand");
}
{
  const r = resolveCommits(0, 40, 1, 1, 99, 8);
  assert(r.commitA === 0 && r.result === "b_wins", "empty bank A → forfeit");
  assert(r.matchOver && r.outcome === "b", "empty bank A → match ends for B");
}
{
  const o = decideCommitMatchOutcome(1, 0, 0, 55);
  assert(o === "b", "A hand 0 mid-match → B wins immediately");
}
{
  const o = decideCommitMatchOutcome(0, 2, 40, 0);
  assert(o === "a", "B hand 0 mid-match → A wins immediately");
}
{
  const r = resolveCommits(5, 40, 1, 1, 5, 8);
  assert(r.bankA === 0 && r.matchOver && r.outcome === "b", "spend-to-0 ends match");
}

// Normal compare still works
{
  const r = resolveCommits(100, 100, 0, 0, 20, 15);
  assert(r.result === "a_wins" && r.damageDealtA === 20, "higher hand wins + damage");
}

// Both lives 0 → more damage wins
{
  const o = decideCommitMatchOutcome(3, 3, 10, 10, 55, 40);
  assert(o === "a", "both KO → higher damage wins");
}
{
  const o = decideCommitMatchOutcome(3, 3, 0, 0, 20, 20);
  assert(o === "draw", "both KO equal damage → draw");
}

// Both banks empty → damage tiebreak
{
  const o = decideCommitMatchOutcome(1, 1, 0, 0, 30, 10);
  assert(o === "a", "both stuck equal wins → damage decides");
}

// Payout: stake×1.5 + (hands − oppLife)
{
  const p = lifePayoutT("a", 1000, 40, 0, 3, 1);
  assert(p.baseVictory === 1500, "baseVictory = stake×1.5");
  // oppLife after 3 wins = 0 → margin = 40
  assert(p.bankBonus === 400, "bonus = stake * (40-0)/100");
}

// CPU anti-suicide
{
  const acts = filterSuicidalCommits([1, 5, 10, 50], 50, 1, 40);
  assert(!acts.includes(50), "need 2 wins → no MAX");
}
{
  const acts = filterSuicidalCommits([1, 10, 40], 40, 2, 40);
  assert(!acts.includes(40), "need 1 vs matching opp → no MAX (tie suicide)");
}
{
  const acts = filterSuicidalCommits([1, 10, 40], 40, 2, 10);
  assert(acts.includes(40), "need 1 vs smaller opp bank → MAX allowed");
}

/** Mirrors snatchBotPolicy.safestTimeoutCommit core (ladder + ideal pick). */
function safestTimeoutCommit(bank, myWins, oppWins, oppBank, lastOppCommit) {
  if (bank < 1) return 0;
  if (bank === 1) return 1;
  const opening =
    myWins === 0 &&
    oppWins === 0 &&
    !(lastOppCommit != null && lastOppCommit > 0);
  const ladder = [1, 2, 3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 75, 100];
  const set = new Set();
  for (const a of ladder) if (a <= bank) set.add(a);
  set.add(1);
  set.add(bank);
  let acts = [...set].sort((a, b) => a - b);
  if (opening && bank > 8) {
    const cap = Math.max(3, Math.floor(bank * 0.32));
    acts = acts.filter((a) => a <= cap);
  }
  acts = filterSuicidalCommits(acts, bank, myWins, oppBank);
  if (acts.length === 0) return 1;
  const need = Math.max(1, ROUNDS_TO_WIN - Math.max(0, Math.floor(myWins)));
  const ideal = Math.max(1, Math.floor(bank / (need + 1)));
  let best = acts[0];
  let bestDist = Math.abs(best - ideal);
  for (const a of acts) {
    const d = Math.abs(a - ideal);
    if (d < bestDist || (d === bestDist && a < best)) {
      best = a;
      bestDist = d;
    }
  }
  return clampCommit(best, bank);
}

// Turn-timeout safest auto-commit
{
  assert(safestTimeoutCommit(0, 0, 0, 100) === 0, "empty bank → 0 forfeit");
  assert(safestTimeoutCommit(1, 0, 0, 100) === 1, "bank 1 → 1");
  const mid = safestTimeoutCommit(100, 0, 0, 100, null);
  assert(mid >= 1 && mid < 100, "opening timeout never all-in");
  assert(mid <= 32, "opening timeout respects opening cap");
  const late = safestTimeoutCommit(40, 1, 1, 40, 10);
  assert(late < 40, "need 2 wins → timeout never MAX");
}

if (failed > 0) {
  console.error(`\n${failed} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll snatch rule checks passed.");
