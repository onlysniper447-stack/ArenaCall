// Mirrors the on-chain math in programs/arenacall (settle + claim). Amounts are USDC base units.
export const PROTOCOL_FEE_BPS = 300;
export const CREATOR_FEE_BPS = 200;
export const TOTAL_FEE_BPS = PROTOCOL_FEE_BPS + CREATOR_FEE_BPS;

export type Outcome = "A" | "B" | "DRAW" | "VOID";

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
    const profit = Math.floor(
      (stake * matched * (10_000 - TOTAL_FEE_BPS)) / (W * 10_000),
    );
    return stake + profit;
  }
  return L === 0 ? 0 : Math.floor((stake * (L - matched)) / L); // unmatched part of a losing stake comes back
}

/** Matched pot after protocol and creator fees, each floored like the program does. */
export function winnerPotFor(matched: number): number {
  return matched - Math.floor((matched * PROTOCOL_FEE_BPS) / 10_000) - Math.floor((matched * CREATOR_FEE_BPS) / 10_000);
}
