// Mirrors the on-chain math in programs/arenacall (settle + claim). Amounts are USDC base units.
// Integer maths goes through BigInt so large stakes round exactly like the program's u128 maths.
export const PROTOCOL_FEE_BPS = 300;
export const CREATOR_FEE_BPS = 200;
export const TOTAL_FEE_BPS = PROTOCOL_FEE_BPS + CREATOR_FEE_BPS;

export type Outcome = "A" | "B" | "DRAW" | "VOID";

/** Matched pot after protocol and creator fees, each floored separately like settle_round does. */
export function winnerPotFor(matched: number): number {
  return (
    matched -
    Math.floor((matched * PROTOCOL_FEE_BPS) / 10_000) -
    Math.floor((matched * CREATOR_FEE_BPS) / 10_000)
  );
}

export function payout(
  side: "A" | "B",
  stake: number,
  poolA: number,
  poolB: number,
  outcome: Outcome,
): number {
  if (outcome === "DRAW" || outcome === "VOID") return stake; // full refund, no fee
  const W = outcome === "A" ? poolA : poolB;
  const L = outcome === "A" ? poolB : poolA;
  const matched = Math.min(W, L);
  if (side === outcome) {
    // claim: stake + stake * winner_pot / winning_pool
    const profit = (BigInt(stake) * BigInt(winnerPotFor(matched))) / BigInt(Math.max(W, 1));
    return stake + Number(profit);
  }
  // the unmatched part of a losing stake comes back: stake * (L - matched) / L
  return L === 0 ? 0 : Number((BigInt(stake) * BigInt(L - matched)) / BigInt(L));
}
