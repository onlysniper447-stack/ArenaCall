// BTC, ETH and SOL are on-chain (same order as MARKETS in lib/chain.ts).
// DOGE, XRP and AVAX are preview only until the program adds their Pyth feeds.
export const MARKETS = ["BTC/USD", "ETH/USD", "SOL/USD", "DOGE/USD", "XRP/USD", "AVAX/USD"] as const;
export type MarketId = (typeof MARKETS)[number];
