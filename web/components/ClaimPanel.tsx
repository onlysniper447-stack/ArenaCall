"use client";
import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import type { RoundView } from "@/lib/mock";
import { payout } from "@/lib/payout";
import { usdc } from "@/lib/format";
import { explainError, sendClaim } from "@/lib/chain";

export function ClaimPanel({
  round,
  live,
}: {
  round: RoundView;
  /** Present when the app is reading the deployed program. Absent means mock preview. */
  live?: { roundId: number; onSent: () => void };
}) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [claimedNow, setClaimedNow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const pos = round.position;
  if (!pos || !round.winner) {
    return (
      <section className="rounded-sm border border-rule bg-card p-5 text-sm text-muted">
        You had no stake in this round.
      </section>
    );
  }
  const claimed = claimedNow || pos.claimed;
  const out = payout(
    pos.side,
    pos.amount,
    round.poolA,
    round.poolB,
    round.winner,
  );
  const refund = round.winner === "DRAW" || round.winner === "VOID";

  const onClaim = async () => {
    if (!live) {
      setClaimedNow(true);
      return;
    }
    if (!publicKey) {
      setNote("Connect a wallet first.");
      return;
    }
    setBusy(true);
    setNote("Waiting for your wallet…");
    try {
      const sig = await sendClaim(
        connection,
        { publicKey, sendTransaction },
        live.roundId,
      );
      setClaimedNow(true);
      setNote(`Claimed. Tx ${sig.slice(0, 8)}…`);
      live.onSent();
    } catch (e) {
      setNote(explainError(e));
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
        onClick={onClaim}
        className="mt-4 w-full rounded-sm bg-ink py-3 font-mono text-sm uppercase tracking-widest text-paper disabled:opacity-30"
      >
        {busy
          ? "Sending…"
          : claimed
            ? live
              ? "Claimed"
              : "Claimed (preview only)"
            : "Claim"}
      </button>
      {note && <p className="mt-3 font-mono text-xs text-muted">{note}</p>}
    </section>
  );
}
