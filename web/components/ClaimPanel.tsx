"use client";
import { useState } from "react";
import type { RoundView } from "@/lib/mock";
import { payout } from "@/lib/payout";
import { usdc } from "@/lib/format";

export function ClaimPanel({ round }: { round: RoundView }) {
  const [claimed, setClaimed] = useState(false);
  const pos = round.position;
  if (!pos || !round.winner) {
    return (
      <section className="rounded-sm border border-rule bg-card p-5 text-sm text-muted">
        You had no stake in this round.
      </section>
    );
  }
  const out = payout(
    pos.side,
    pos.amount,
    round.poolA,
    round.poolB,
    round.winner,
  );
  const refund = round.winner === "DRAW" || round.winner === "VOID";
  return (
    <section className="rounded-sm border border-rule bg-card p-5">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
        {refund ? "Refund" : out > pos.amount ? "You won" : "Your payout"}
      </p>
      <p className="mt-1 font-display text-4xl tabular-nums">
        {usdc(out)} <span className="text-lg text-muted">USDC</span>
      </p>
      <p className="mt-1 text-sm text-muted">
        Staked {usdc(pos.amount)} on Agent {pos.side}.
      </p>
      <button
        type="button"
        disabled={claimed || out === 0}
        onClick={() => setClaimed(true)}
        className="mt-4 w-full rounded-sm bg-ink py-3 font-mono text-sm uppercase tracking-widest text-paper disabled:opacity-30"
      >
        {claimed ? "Claimed (preview only)" : "Claim"}
      </button>
    </section>
  );
}
