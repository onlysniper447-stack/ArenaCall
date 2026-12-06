import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { pickPair } from "./agents.js";
import { fetchCandles, fixtureCandles, type Market } from "./candles.js";

// usage: tsx src/run.ts [BTC|ETH|SOL] [roundId] [--offline]
const market = (process.argv[2] ?? "BTC") as Market;
const roundId = process.argv[3] ?? String(Date.now());
const offline = process.argv.includes("--offline");

const candles = offline ? fixtureCandles() : await fetchCandles(market).catch(() => fixtureCandles());
const pair = pickPair(candles, roundId);
if (!pair) {
  console.log(JSON.stringify({ roundId, market, skipped: "all three agents made the same call, no round opened" }));
  process.exit(0);
}
const calls = [
  { ag: pair.a, d: pair.da },
  { ag: pair.b, d: pair.db },
].map(({ ag, d }) => ({
  agent: ag.name, id: ag.id, ...d,
  reasonHash: createHash("sha256").update(d.reason).digest("hex"),
}));

// Public, append-only log. The program stores only reasonHash; this file holds the text behind it.
const entry = { roundId, market, ts: new Date().toISOString(), calls };
appendFileSync("calls.log.jsonl", JSON.stringify(entry) + "\n");
console.log(JSON.stringify(entry, null, 2));
// TODO(on-chain): once the program is deployed and the IDL exists, send post_call(side, call, reasonHash)
// for each entry here with the keeper keypair before lock_ts.
