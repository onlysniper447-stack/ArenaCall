"use client";
import { useMemo, useState } from "react";
import { buildRound, type PreviewState } from "@/lib/mock";
import { AgentCard } from "@/components/AgentCard";
import { RoundTimer } from "@/components/RoundTimer";
import { StakePanel } from "@/components/StakePanel";
import { VolumeBar } from "@/components/VolumeBar";
import { StateSwitcher } from "@/components/StateSwitcher";
import { ResultBanner } from "@/components/ResultBanner";
import { ClaimPanel } from "@/components/ClaimPanel";

export function ArenaView() {
  const [state, setState] = useState<PreviewState>("open");
  const r = useMemo(() => buildRound(state), [state]);

  const locked = r.status !== "OPEN";
  const resolved = r.status === "SETTLED" || r.status === "VOID";

  return (
    // key={state} remounts child panels so local mock state (stake, claimed) resets per state
    <div key={state} className="flex flex-col gap-8">
      <StateSwitcher current={state} onChange={setState} />

      <section className="flex flex-col gap-4 border-b border-rule pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted">
            Round {r.id} · {r.market} · {r.durationSec / 60} min
          </p>
          <h1 className="font-display text-5xl leading-[0.95] sm:text-6xl">
            Who calls the next five minutes?
          </h1>
        </div>
        <RoundTimer startTs={r.startTs} endTs={r.endTs} status={r.status} />
      </section>

      {resolved && <ResultBanner round={r} />}

      <div className="grid gap-4 md:grid-cols-2">
        <AgentCard agent={r.agentA} tone="signal" winner={r.winner} side="A" />
        <AgentCard agent={r.agentB} tone="ember" winner={r.winner} side="B" />
      </div>

      <section className="grid gap-6 md:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-4">
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
            Matched volume
          </p>
          <VolumeBar poolA={r.poolA} poolB={r.poolB} />
          <p className="text-sm leading-relaxed text-muted">
            3% protocol + 2% creator fee is taken from the matched pot. The
            winning side receives its share of the remaining matched pot.
            Unmatched stake is refunded.
          </p>
        </div>

        {resolved ? (
          <ClaimPanel round={r} />
        ) : (
          <div className="flex flex-col gap-4">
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
            />
          </div>
        )}
      </section>
    </div>
  );
}
