import type { Candle } from "./agents.js";

const SYMBOLS = { BTC: "Crypto.BTC/USD", ETH: "Crypto.ETH/USD", SOL: "Crypto.SOL/USD" } as const;
export type Market = keyof typeof SYMBOLS;

/** 1-minute candles from Pyth Benchmarks, the same publisher the program reads at settlement. */
export async function fetchCandles(market: Market, n = 30): Promise<Candle[]> {
  const to = Math.floor(Date.now() / 1000), from = to - n * 60 - 120;
  const url = `https://benchmarks.pyth.network/v1/shims/tradingview/history?symbol=${encodeURIComponent(SYMBOLS[market])}&resolution=1&from=${from}&to=${to}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`benchmarks ${res.status}`);
  const d = (await res.json()) as { s: string; t: number[]; o: number[]; h: number[]; l: number[]; c: number[] };
  if (d.s !== "ok" || d.t.length < 12) throw new Error("not enough candles");
  return d.t.map((t, i) => ({ t, o: d.o[i], h: d.h[i], l: d.l[i], c: d.c[i] })).slice(-n);
}

/** Offline fixture for demos and tests: a gentle uptrend with noise, seeded so it is repeatable. */
export function fixtureCandles(n = 30, start = 67_000): Candle[] {
  let p = start, s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5;
  return Array.from({ length: n }, (_, i) => {
    const o = p; p += 8 + rnd() * 40; return { t: 1_700_000_000 + i * 60, o, h: Math.max(o, p) + 5, l: Math.min(o, p) - 5, c: p };
  });
}
