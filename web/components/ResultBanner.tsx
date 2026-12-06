import type { RoundView } from "@/lib/mock";
import { usd } from "@/lib/format";

export function ResultBanner({ round }: { round: RoundView }) {
  const { winner, startPrice, endPrice, agentA, agentB } = round;
  const name =
    winner === "A" ? agentA.name : winner === "B" ? agentB.name : null;
  const moved =
    startPrice !== null && endPrice !== null ? endPrice - startPrice : 0;
  const headline = name
    ? `${name} called it`
    : winner === "VOID"
      ? "Round voided: stakes refunded"
      : "No winner: stakes refunded";
  return (
    <section className="border-y border-ink py-5">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
        Result
      </p>
      <h2 className="font-display text-4xl leading-tight">{headline}</h2>
      {startPrice !== null && endPrice !== null && (
        <p className="mt-2 font-mono text-sm tabular-nums">
          Start {usd(startPrice)} → End {usd(endPrice)} ({moved >= 0 ? "+" : ""}
          {usd(moved)}), both prices written on-chain from Pyth.
        </p>
      )}
    </section>
  );
}
