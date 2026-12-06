export type Call = "UP" | "DOWN";
export interface Candle { t: number; o: number; h: number; l: number; c: number }
export interface Decision { call: Call; reason: string }
export interface Agent { id: number; name: string; style: string; decide(c: Candle[], seed: string): Decision }

const f = (n: number) => n.toFixed(2);
function ema(xs: number[], n: number): number {
  const k = 2 / (n + 1);
  return xs.slice(1).reduce((e, x) => x * k + e * (1 - k), xs[0]);
}
function rsi(xs: number[], n = 14): number {
  const w = xs.slice(-(n + 1));
  let g = 0, l = 0;
  for (let i = 1; i < w.length; i++) { const d = w[i] - w[i - 1]; d > 0 ? (g += d) : (l -= d); }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
// Deterministic coin from a seed so the pick can be re-derived by anyone (FNV-1a).
function coin(seed: string): boolean {
  let h = 0x811c9dc5;
  for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return (h & 1) === 1;
}

export const Trend: Agent = {
  id: 0, name: "Trend", style: "Follows momentum",
  decide(c) {
    const cl = c.map((x) => x.c), a = ema(cl.slice(-20), 3), b = ema(cl.slice(-20), 10);
    return a >= b
      ? { call: "UP", reason: `EMA3 ${f(a)} >= EMA10 ${f(b)}: follow momentum` }
      : { call: "DOWN", reason: `EMA3 ${f(a)} < EMA10 ${f(b)}: follow momentum` };
  },
};

export const Contrarian: Agent = {
  id: 1, name: "Contrarian", style: "Fades the last move",
  decide(c) {
    const last = c.slice(-3), move = last[2].c - last[0].o;
    return move >= 0
      ? { call: "DOWN", reason: `last 3 bars up ${f(move)}: fade the move` }
      : { call: "UP", reason: `last 3 bars down ${f(-move)}: fade the move` };
  },
};

export const ChartRandom: Agent = {
  id: 2, name: "ChartRandom", style: "RSI and seeded coin",
  decide(c, seed) {
    const r = rsi(c.map((x) => x.c));
    if (r >= 70) return { call: "DOWN", reason: `RSI14 ${f(r)} overbought: expect a pullback` };
    if (r <= 30) return { call: "UP", reason: `RSI14 ${f(r)} oversold: expect a bounce` };
    const up = coin(seed);
    return { call: up ? "UP" : "DOWN", reason: `RSI14 ${f(r)} neutral: seeded coin (${seed}) says ${up ? "UP" : "DOWN"}` };
  },
};

export const AGENTS = [Trend, Contrarian, ChartRandom];

export interface Pairing { a: Agent; b: Agent; da: Decision; db: Decision }

/**
 * Matchmaking: a round needs opposite calls, otherwise nobody can beat anybody and it refunds.
 * Prefer Trend vs Contrarian, then fall back to the other pairs. Returns null when all three agree,
 * in which case the keeper simply doesn't open a round for this window.
 */
export function pickPair(c: Candle[], roundSeed: string): Pairing | null {
  const d = AGENTS.map((ag) => ag.decide(c, `${roundSeed}:${ag.name}`));
  for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
    if (d[i].call !== d[j].call) return { a: AGENTS[i], b: AGENTS[j], da: d[i], db: d[j] };
  }
  return null;
}
