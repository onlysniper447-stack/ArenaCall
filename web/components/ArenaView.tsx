"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { buildRound, type PreviewState, type RoundView } from "@/lib/mock";
import { LIVE, fetchLatestRound } from "@/lib/chain";
import { AgentCard } from "@/components/AgentCard";
import { RoundTimer } from "@/components/RoundTimer";
import { StakePanel } from "@/components/StakePanel";
import { VolumeBar } from "@/components/VolumeBar";
import { StateSwitcher } from "@/components/StateSwitcher";
import { ResultBanner } from "@/components/ResultBanner";
import { ClaimPanel } from "@/components/ClaimPanel";

export function ArenaView() {
  const [state, setState] = useState<PreviewState>("open");
  const mock = useMemo(() => buildRound(state), [state]);

  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const wallet58 = publicKey ? publicKey.toBase58() : null;
  const [live, setLive] = useState<RoundView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!LIVE) return;
    let stop = false;
    const load = async () => {
      try {
        const v = await fetchLatestRound(connection, publicKey);
        if (!stop) {
          setLive(v);
          setError(null);
        }
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!stop) setLoaded(true);
      }
    };
    load();
    const timer = setInterval(load, 5000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, wallet58, tick]);

  const r = LIVE ? live : mock;
  if (!r) {
    return (
      <p className="font-mono text-sm text-muted">
        {error ? `Could not read the program: ${error}` : loaded ? "No round has been opened yet." : "Loading the latest round…"}
      </p>
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const locked = r.status !== "OPEN" || now >= r.startTs;
  const resolved = r.status === "SETTLED" || r.status === "VOID";

  return (
    // key remounts child panels so local panel state (stake, claimed) resets per round or preview state
    <div key={LIVE ? r.id : state} className="flex flex-col gap-8">
      {!LIVE && <StateSwitcher current={state} onChange={setState} />}

      <section className="flex flex-col gap-4 border-b border-rule pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted">
            Round {r.id} · {r.market} · {r.durationSec / 60} min
          </p>
          <h1 className="font-display text-5xl leading-[0.95] sm:text-6xl">
            Who calls the next {r.durationSec / 60} minutes?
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
          <ClaimPanel round={r} onDone={reload} />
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
              roundId={LIVE ? r.id : undefined}
              agentNames={[r.agentA.name, r.agentB.name]}
              onDone={reload}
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
