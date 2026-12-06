"use client";
import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import type { RoundView } from "@/lib/mock";
import { payout } from "@/lib/payout";
import { usdc } from "@/lib/format";
import { LIVE, errMessage, sendClaim } from "@/lib/chain";

export function ClaimPanel({ round, onDone }: { round: RoundView; onDone?: () => void }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const pos = round.position;
  const [claimed, setClaimed] = useState(pos?.claimed ?? false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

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

  const claim = async () => {
    if (!LIVE) {
      setClaimed(true);
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const sig = await sendClaim(connection, wallet, round.id);
      setClaimed(true);
      setNote(`Claimed. Tx ${sig.slice(0, 8)}…`);
      onDone?.();
    } catch (e) {
      setNote(`Claim failed: ${errMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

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
        disabled={claimed || busy || out === 0}
        onClick={claim}
        className="mt-4 w-full rounded-sm bg-ink py-3 font-mono text-sm uppercase tracking-widest text-paper disabled:opacity-30"
      >
        {claimed ? (LIVE ? "Claimed" : "Claimed (preview only)") : busy ? "Sending…" : "Claim"}
      </button>
      {note && <p className="mt-3 break-words font-mono text-xs text-muted">{note}</p>}
    </section>
  );
}
