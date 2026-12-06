import assert from "node:assert/strict";
import { AGENTS, Trend, Contrarian, pickPair } from "./agents.js";
import { fixtureCandles } from "./candles.js";
import { payout, winnerPotFor, type Outcome } from "../../web/lib/payout.js";

const c = fixtureCandles();
// Trend and Contrarian do NOT always disagree, so rounds are only opened for a disagreeing pair.
const walk = (seed: number) => {
  let p = 60_000, s = seed + 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5;
  return Array.from({ length: 30 }, (_, i) => { const o = p; p += rnd() * 120; return { t: i, o, h: Math.max(o, p), l: Math.min(o, p), c: p }; });
};
let same = 0, skipped = 0;
for (let s = 0; s < 500; s++) {
  const cs = walk(s);
  if (Trend.decide(cs, "x").call === Contrarian.decide(cs, "x").call) same++;
  const pair = pickPair(cs, `r${s}`);
  if (!pair) { skipped++; continue; }
  assert.notEqual(pair.da.call, pair.db.call, "pair must disagree");
}
console.log(`info: Trend and Contrarian agreed on ${same}/500 random walks; ${skipped}/500 windows skipped (all three agree)`);
assert.equal(AGENTS[2].decide(c, "r1:ChartRandom").call, AGENTS[2].decide(c, "r1:ChartRandom").call); // deterministic

// Payout conservation: total paid out == total staked - fees, for random pools and stakes.
for (let n = 0; n < 2000; n++) {
  const mk = () => Array.from({ length: 1 + (n % 5) }, () => 100_000 + Math.floor(Math.random() * 90_000_000));
  const as = mk(), bs = mk();
  const poolA = as.reduce((x, y) => x + y, 0), poolB = bs.reduce((x, y) => x + y, 0);
  for (const outcome of ["A", "B", "DRAW", "VOID"] as Outcome[]) {
    const paid = as.reduce((s, x) => s + payout("A", x, poolA, poolB, outcome), 0) + bs.reduce((s, x) => s + payout("B", x, poolA, poolB, outcome), 0);
    const matched = Math.min(poolA, poolB);
    const fees = outcome === "A" || outcome === "B" ? matched - winnerPotFor(matched) : 0;
    const expected = poolA + poolB - fees;
    assert.ok(paid <= expected, `overpaid ${outcome}`);               // never pays out more than the vault holds
    assert.ok(expected - paid <= as.length + bs.length, `dust too large ${outcome}`); // only rounding dust remains
  }
}
console.log("ok: agents disagree, coin deterministic, payouts conserve funds");
