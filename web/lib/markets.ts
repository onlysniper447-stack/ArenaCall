// Same order as MARKETS in lib/chain.ts, which is the index the program stores on each round.
export const MARKETS = ["BTC/USD", "ETH/USD", "SOL/USD"] as const;
export type MarketId = (typeof MARKETS)[number];
