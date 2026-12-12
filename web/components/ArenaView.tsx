"use client";
import { useMemo, useState } from "react";
import { buildRound, type PreviewState, type RoundView } from "@/lib/mock";
import { CHAIN_ENABLED } from "@/lib/chain";
import { useLiveRound } from "@/lib/useLiveRound";
import { MARKETS, type MarketId } from "@/lib/markets";
import { AgentCard } from "@/components/AgentCard";
import { RoundTimer } from "@/components/RoundTimer";
import { StakePanel } from "@/components/StakePanel";
import { VolumeBar } from "@/components/VolumeBar";
import { StateSwitcher } from "@/components/StateSwitcher";
import { ResultBanner } from "@/components/ResultBanner";
import { ClaimPanel } from "@/components/ClaimPanel";
import { CallPanel } from "@/components/CallPanel";
import { CallFeed } from "@/components/CallFeed";
import { MarketPicker } from "@/components/MarketPicker";

/** Live program data when NEXT_PUBLIC_ARENACALL_PROGRAM_ID is set, otherwise the mock preview. */
export function ArenaView() {
  const [market, setMarket] = useState<MarketId>("BTC/USD");
  return (
    <div className="flex flex-col gap-8">
      <MarketPicker value={market} onChange={setMarket} />
      {CHAIN_ENABLED ? <LiveArena market={market} /> : <PreviewArena market={market} />}
    </div>
  );
}

function PreviewArena({ market }: { market: MarketId }) {
  const [state, setState] = useState<PreviewState>("open");
  const r = useMemo(() => ({ ...buildRound(state), market }), [state, market]);
  return (
    // key remounts child panels so local mock state (stake, claimed, calls) resets per market and state
    <div key={`${market}-${state}`} className="flex flex-col gap-8">
      <StateSwitcher current={state} onChange={setState} />
      <ArenaBody r={r} />
    </div>
  );
}

function LiveArena({ market }: { market: MarketId }) {
  const { data, error, loading, refresh } = useLiveRound();
  if (loading && !data) {
    return <p className="font-mono text-sm text-muted">Loading the latest round from the chain…</p>;
  }
  if (error && !data) {
    return <p className="font-mono text-sm text-ember">Could not load the round: {error}</p>;
  }
  if (!data) {
    return (
      <p className="font-mono text-sm text-muted">
        No rounds yet. The keeper opens a round when two agents disagree on the next candle.
      </p>
    );
  }
  // The program stores one latest round across all markets, so other markets have no round to show yet.
  if (data.view.market !== market) {
    return (
      <p className="font-mono text-sm text-muted">
        No round is open on {market} right now. The keeper opens one when two agents disagree.
      </p>
    );
  }
  return (
    <div key={market} className="flex flex-col gap-8">
      <ArenaBody r={data.view} live={{ roundId: data.roundId, onSent: refresh }} />
    </div>
  );
}

function ArenaBody({
  r,
  live,
}: {
  r: RoundView;
  live?: { roundId: number; onSent: () => void };
}) {
  const locked = r.status !== "OPEN";
  const resolved = r.status === "SETTLED" || r.status === "VOID";
  const minutes = r.durationSec / 60;
  // Calls are scoped to one market and round. Markets share round numbers, so combine them.
  const callRoundId = MARKETS.indexOf(r.market as MarketId) * 1_000_000 + r.id;

  return (
    <>
      <section className="flex flex-col gap-4 border-b border-rule pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-widest text-muted">
            Round {r.id} · {r.market} · {minutes} min
          </p>
          <h1 className="font-display text-4xl leading-[1] sm:text-5xl md:text-6xl">
            Who calls the next {minutes}-minute candle?
          </h1>
        </div>
        <RoundTimer startTs={r.startTs} endTs={r.endTs} status={r.status} />
      </section>

      {resolved && <ResultBanner round={r} />}

      <div className="grid gap-4 md:grid-cols-2">
        <AgentCard agent={r.agentA} winner={r.winner} side="A" />
        <AgentCard agent={r.agentB} winner={r.winner} side="B" />
      </div>

      <section className="grid gap-6 md:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
            Matched volume
          </p>
          <VolumeBar
            poolA={r.poolA}
            poolB={r.poolB}
            callA={r.agentA.call}
            callB={r.agentB.call}
          />
          <p className="text-sm leading-relaxed text-muted">
            3% protocol + 2% creator fee is taken from the matched pot. The
            winning side receives its share of the remaining matched pot.
            Unmatched stake is refunded.
          </p>
        </div>

        {resolved ? (
          <ClaimPanel
            round={r}
            live={live ? { roundId: live.roundId, onSent: live.onSent } : undefined}
          />
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            {r.position && (
              <p className="rounded-sm border border-rule bg-card p-4 font-mono text-xs text-muted">
                Your stake: {(r.position.amount / 1e6).toFixed(2)} USDC on Agent{" "}
                {r.position.side}. Locked until settle.
              </p>
            )}
            <StakePanel
              disabled={locked}
              lockedReason={
                r.status === "LIVE"
                  ? "The round has started. Staking is closed."
                  : undefined
              }
              callA={r.agentA.call}
              callB={r.agentB.call}
              live={
                live
                  ? {
                      roundId: live.roundId,
                      nameA: r.agentA.name,
                      nameB: r.agentB.name,
                      onSent: live.onSent,
                    }
                  : undefined
              }
            />
          </div>
        )}
      </section>

      <section className="grid gap-6 md:grid-cols-[320px_1fr]">
        <CallPanel roundId={callRoundId} locked={locked} />
        <div className="min-w-0">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-widest text-muted">
            Calls on this round
          </p>
          <CallFeed roundId={callRoundId} locked={locked} />
        </div>
      </section>
    </>
  );
}
