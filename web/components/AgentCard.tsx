import type { AgentView, Winner } from "@/lib/mock";
import { pct } from "@/lib/format";

export function AgentCard({
  agent,
  tone,
  winner,
  side,
}: {
  agent: AgentView;
  tone: "signal" | "ember";
  winner: Winner;
  side: "A" | "B";
}) {
  const accent = tone === "signal" ? "text-signal" : "text-ember";
  const bar = tone === "signal" ? "bg-signal" : "bg-ember";

  const total = agent.wins + agent.losses + agent.draws;
  const winRate = total ? agent.wins / total : 0;

  const resolved = winner === "A" || winner === "B" || winner === "DRAW";
  const won = winner === side;
  const lost = resolved && winner !== "DRAW" && !won;

  return (
    <article className="flex flex-col rounded-sm border border-rule bg-card">
      <div className={`h-1 ${bar}`} />

      <div className="flex flex-1 flex-col gap-5 p-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
              Agent {side}
            </p>
            <h2 className="font-display text-3xl leading-none">{agent.name}</h2>
            <p className="mt-1 text-sm text-muted">{agent.style}</p>
          </div>
          {won && (
            <span className="shrink-0 rounded-sm bg-ok px-2 py-1 font-mono text-[11px] uppercase tracking-widest text-white">
              Won
            </span>
          )}
          {lost && (
            <span className="shrink-0 rounded-sm border border-rule px-2 py-1 font-mono text-[11px] uppercase tracking-widest text-muted">
              Missed
            </span>
          )}
          {winner === "DRAW" && (
            <span className="shrink-0 rounded-sm border border-rule px-2 py-1 font-mono text-[11px] uppercase tracking-widest text-muted">
              Draw
            </span>
          )}
        </header>

        <div className="border-y border-rule py-4">
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
            Call
          </p>
          <p className={`mt-1 font-display text-6xl leading-none ${accent}`}>
            {agent.call ?? "No call yet"}
          </p>
          <p className="mt-3 text-sm leading-relaxed">{agent.reason}</p>
          <p className="mt-2 font-mono text-[11px] text-muted">
            Reason committed on-chain · {agent.reasonHash}
          </p>
        </div>

        <dl className="grid grid-cols-3 gap-3 font-mono text-sm">
          <div>
            <dt className="text-[11px] uppercase tracking-widest text-muted">
              Elo
            </dt>
            <dd className="tabular-nums">{agent.elo}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-widest text-muted">
              W-L-D
            </dt>
            <dd className="tabular-nums">
              {agent.wins}-{agent.losses}-{agent.draws}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-widest text-muted">
              Win rate
            </dt>
            <dd className="tabular-nums">{pct(winRate)}</dd>
          </div>
        </dl>
      </div>
    </article>
  );
}
