import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { pickPair } from "./agents.js";
import { fetchCandles, fixtureCandles, type Market } from "./candles.js";

// usage: tsx src/run.ts [BTC|ETH|SOL] [roundSeed] [--offline] [--onchain]
// --onchain needs KEEPER_KEYPAIR, PROGRAM_ID, USDC_MINT (and optionally RPC_URL, DURATION_SECS, LOCK_IN_SECS).
const market = (process.argv[2] ?? "BTC") as Market;
const roundId = process.argv[3] ?? String(Date.now());
const offline = process.argv.includes("--offline");
const onchain = process.argv.includes("--onchain");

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

// With --onchain the round is created and both calls are posted before the log line is written.
// Agent ids must match the order they were registered in (Trend 0, Contrarian 1, ChartRandom 2).
let chain: { roundId: number; signature: string } | { error: string } | undefined;
if (onchain) {
  try {
    const { postRound } = await import("./chain.js");
    chain = await postRound({
      market,
      durationSecs: Number(process.env.DURATION_SECS ?? 300),
      lockInSecs: Number(process.env.LOCK_IN_SECS ?? 60),
      a: { agentId: calls[0].id, call: calls[0].call, reasonHashHex: calls[0].reasonHash },
      b: { agentId: calls[1].id, call: calls[1].call, reasonHashHex: calls[1].reasonHash },
    });
  } catch (e) {
    chain = { error: e instanceof Error ? e.message : String(e) };
  }
}

// Public, append-only log. The program stores only reasonHash; this file holds the text behind it.
const entry = { roundId, market, ts: new Date().toISOString(), calls, ...(chain ? { chain } : {}) };
appendFileSync("calls.log.jsonl", JSON.stringify(entry) + "\n");
console.log(JSON.stringify(entry, null, 2));
if (chain && "error" in chain) process.exit(1);
