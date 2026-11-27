/**
 * Two-cookie shared-world smoke against a running next dev server.
 * Usage: node scripts/smoke-shared-world.mjs [baseUrl]
 */

const BASE = process.argv[2] || "http://127.0.0.1:3000";

function cookieJar() {
  /** @type {string[]} */
  const cookies = [];
  return {
    header() {
      return cookies.join("; ");
    },
    plant(name, value) {
      const idx = cookies.findIndex((c) => c.startsWith(`${name}=`));
      const pair = `${name}=${value}`;
      if (idx >= 0) cookies[idx] = pair;
      else cookies.push(pair);
    },
    absorb(res) {
      const raw = res.headers.getSetCookie?.() ?? [];
      for (const line of raw) {
        const pair = line.split(";")[0];
        if (!pair) continue;
        const name = pair.split("=")[0];
        const idx = cookies.findIndex((c) => c.startsWith(`${name}=`));
        const deleted =
          /(?:^|;)\s*max-age=0(?:;|$)/i.test(line) ||
          pair === `${name}=` ||
          pair === `${name}=""`;
        if (idx >= 0) cookies.splice(idx, 1);
        if (!deleted) cookies.push(pair);
      }
    },
  };
}

async function req(jar, path, init = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: {
      ...(init.headers || {}),
      cookie: jar.header(),
    },
  });
  jar.absorb(res);
  const json = await res.json().catch(() => null);
  return { res, json };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const a = cookieJar();
const b = cookieJar();

const sessA = await req(a, "/api/world/session", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ displayName: "圭佑A" }),
});
assert(sessA.res.ok, `session A ${sessA.res.status}`);
assert(sessA.json.mode === "live", "A not live");
assert(sessA.json.playerId, "A missing playerId");

const sessB = await req(b, "/api/world/session", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ displayName: "圭佑B" }),
});
assert(sessB.res.ok, `session B ${sessB.res.status}`);
assert(sessA.json.playerId !== sessB.json.playerId, "same player id");

const lifeA = await req(a, "/api/life/sync", { method: "POST" });
assert(lifeA.json.mode === "live", "life A not live");
assert(lifeA.json.remainingTimeT > 0, "life A empty");

const seedJar = cookieJar();
const seedCheat = await req(seedJar, "/api/life/sync", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ seedRemainingTimeT: 9_999_999 }),
});
assert(seedCheat.res.ok, `seed ${seedCheat.res.status}`);
assert(
  seedCheat.json.remainingTimeT <= 86_400 + 2,
  `seed cheat applied (${seedCheat.json.remainingTimeT})`
);

const mkt = await req(a, "/api/market");
assert(mkt.json.mode === "live", "market not live");
assert(Array.isArray(mkt.json.prices) && mkt.json.prices.length > 0, "no prices");
assert(mkt.json.playerId === sessA.json.playerId, "market session drifted");
assert(
  (mkt.json.snatchRankings || []).some((r) => r.userId === sessA.json.playerId),
  "A missing from snatch rankings"
);

const trade = await req(a, "/api/trade", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ side: "buy", assetId: "STOCKS", amount: 1 }),
});
assert(trade.res.ok, `trade ${trade.res.status} ${JSON.stringify(trade.json)}`);
assert(trade.json.mode === "live", "trade not live");
assert(trade.json.deltaT < 0, "buy did not spend life");
const lifeAfterBuy = trade.json.remainingTimeT;
assert(lifeAfterBuy < 86_400, "buy did not reduce life");

const cheatDelta = await req(a, "/api/life/sync", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ deltaT: 9_999_999, reviveSeconds: 9_999_999 }),
});
assert(cheatDelta.res.ok, `life ignore delta ${cheatDelta.res.status}`);
assert(
  Math.abs(cheatDelta.json.remainingTimeT - lifeAfterBuy) < 5,
  `deltaT cheat applied (${cheatDelta.json.remainingTimeT} vs ${lifeAfterBuy})`
);

const cheatReset = await req(a, "/api/life/sync", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ reset: true }),
});
assert(cheatReset.res.status === 409, `alive reset ${cheatReset.res.status}`);

const cheatRevive = await req(a, "/api/life/sync", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ revive: "pack" }),
});
assert(cheatRevive.res.ok, `revive ignored ${cheatRevive.res.status}`);
assert(
  Math.abs(cheatRevive.json.remainingTimeT - lifeAfterBuy) < 5,
  `revive applied (${cheatRevive.json.remainingTimeT})`
);

const lifeAfterCheat = await req(a, "/api/life/sync", { method: "POST" });
assert(
  Math.abs(lifeAfterCheat.json.remainingTimeT - lifeAfterBuy) < 5,
  "life restored after rejected reset/revive"
);

const terrA = await req(a, "/api/territory", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    type: "createFaction",
    name: "共有時計",
    joinMode: "open",
  }),
});
assert(terrA.res.ok, `faction create ${terrA.res.status} ${JSON.stringify(terrA.json)}`);
const created = terrA.json.result;
assert(created?.ok, `create not ok ${JSON.stringify(created)}`);

const terrB = await req(b, "/api/territory", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    type: "join",
    factionId: created.factionId,
    displayName: "圭佑B",
  }),
});
assert(terrB.res.ok, `faction join ${terrB.res.status}`);
assert(terrB.json.result?.ok, `join not ok ${JSON.stringify(terrB.json.result)}`);
assert(terrB.json.result.status === "joined", "B did not join");

const seasonBefore = terrB.json.state?.season?.index;
const forceMap = await req(a, "/api/territory", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ type: "forceReset" }),
});
assert(forceMap.res.status === 403, `forceReset ${forceMap.res.status}`);
const advanceMap = await req(a, "/api/territory", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ type: "advanceSeason" }),
});
assert(advanceMap.res.status === 403, `advanceSeason ${advanceMap.res.status}`);
const terrAfter = await req(a, "/api/territory");
assert(
  terrAfter.json.state?.season?.index === seasonBefore,
  "season changed after forbidden reset"
);

const qA = await req(a, "/api/snatch/queue", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ stakeT: 1800 }),
});
assert(qA.res.ok, `queue A ${qA.res.status} ${JSON.stringify(qA.json)}`);
assert(qA.json.match?.status === "waiting", "A should wait for human");

const qB = await req(b, "/api/snatch/queue", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ stakeT: 1800 }),
});
assert(qB.res.ok, `queue B ${qB.res.status} ${JSON.stringify(qB.json)}`);
assert(qB.json.match?.id === qA.json.match.id, "B did not join A's room");
assert(qB.json.match.status === "active", "stakes not locked");

const c = cookieJar();
await req(c, "/api/world/session", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ displayName: "侵入者" }),
});
const steal = await req(c, "/api/snatch/settle", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ matchId: qB.json.match.id }),
});
assert(steal.res.status === 403, `third-party settle ${steal.res.status}`);

const fakeDeath = await req(a, "/api/snatch/settle", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    matchId: qB.json.match.id,
    lifeDeathUserId: sessB.json.playerId,
  }),
});
assert(
  fakeDeath.res.status === 409,
  `forged life-death ${fakeDeath.res.status} ${JSON.stringify(fakeDeath.json)}`
);
assert(
  fakeDeath.json?.endReason !== "life_death",
  "forged opponent death paid out"
);

const thief = cookieJar();
thief.plant("time_leak_pid", sessA.json.playerId);
const stolen = await req(thief, "/api/life/sync", { method: "POST" });
assert(stolen.res.ok, `thief life ${stolen.res.status}`);
assert(
  stolen.json.playerId !== sessA.json.playerId,
  "copied player id took over account"
);
assert(
  Math.abs(stolen.json.remainingTimeT - 86_400) < 5,
  "thief inherited victim life"
);

const rater = cookieJar();
const raterSess = await req(rater, "/api/world/session", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ displayName: "レート" }),
});
await req(rater, "/api/snatch/queue", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ stakeT: 1800, rating: 9999 }),
});
const mktRate = await req(rater, "/api/market");
const rateRow = (mktRate.json.snatchRankings || []).find(
  (r) => r.userId === raterSess.json.playerId
);
assert(rateRow, "rater missing from snatch board");
assert(rateRow.snatchRating !== 9999, "client snatch rating persisted");

console.log("ok: two players, shared life/market/faction/snatch");
console.log(`  A=${sessA.json.playerId} B=${sessB.json.playerId}`);
console.log(`  match=${qB.json.match.id} faction=${created.factionId}`);
