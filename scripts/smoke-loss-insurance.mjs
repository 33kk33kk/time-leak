/**
 * Quick smoke: 敗北30%保証 refund math + settle helper.
 * Usage: node scripts/smoke-loss-insurance.mjs
 */

const RATIO = 0.3;

function lossInsuranceRefundT(stakeT) {
  return Math.floor(Math.max(0, Math.floor(stakeT)) * RATIO);
}

function settleLossInsuranceRefundT({ lost, insuranceArmed, stakeT }) {
  if (!lost || !insuranceArmed) return 0;
  return lossInsuranceRefundT(stakeT);
}

const cases = [
  { lost: true, insuranceArmed: true, stakeT: 1800, expect: 540 },
  { lost: true, insuranceArmed: true, stakeT: 600, expect: 180 },
  { lost: true, insuranceArmed: false, stakeT: 1800, expect: 0 },
  { lost: false, insuranceArmed: true, stakeT: 1800, expect: 0 },
  { lost: true, insuranceArmed: true, stakeT: 61, expect: 18 },
];

let failed = 0;
for (const c of cases) {
  const got = settleLossInsuranceRefundT(c);
  const ok = got === c.expect;
  console.log(
    `${ok ? "OK" : "FAIL"} lost=${c.lost} armed=${c.insuranceArmed} stake=${c.stakeT} → ${got} (want ${c.expect})`
  );
  if (!ok) failed += 1;
}

if (failed) {
  console.error(`smoke-loss-insurance: ${failed} failed`);
  process.exit(1);
}
console.log("smoke-loss-insurance: all passed");
