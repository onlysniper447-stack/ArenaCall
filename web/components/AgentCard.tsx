import type { AgentView, Winner } from "@/lib/mock";
import { pct } from "@/lib/format";
import { sideBg, sideLabel, sideText } from "@/lib/side";

export function AgentCard({
  agent,
  winner,
  side,
  selected = false,
  disabled = false,
  onSelect,
}: {
  agent: AgentView;
  winner: Winner;
  side: "A" | "B";
  selected?: boolean;
  disabled?: boolean;
  /** When set, the card shows a button that picks this agent in the stake panel. */
  onSelect?: () => void;
}) {
  const total = agent.wins + agent.losses + agent.draws;
  const winRate = total ? agent.wins / total : 0;

  const resolved = winner === "A" || winner === "B" || winner === "DRAW";
  const won = winner === side;
  const lost = resolved && winner !== "DRAW" && !won;

  return (
    <article
      className={`flex min-w-0 flex-col rounded-sm border bg-card ${
        selected ? "border-ink" : "border-rule"
      }`}
    >
      <div className={`h-1 ${sideBg(agent.call)}`} />

      <div className="flex flex-1 flex-col gap-5 p-4 sm:p-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
              Agent {side}
            </p>
            <h2 className="break-words font-display text-3xl leading-none">{agent.name}</h2>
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
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <p className={`font-display text-5xl leading-none sm:text-6xl ${sideText(agent.call)}`}>
              {agent.call ?? "No call yet"}
            </p>
            {agent.call && (
              <span
                className={`rounded-sm px-2 py-1 font-mono text-xs uppercase tracking-widest text-white ${sideBg(agent.call)}`}
              >
                {sideLabel(agent.call)}
              </span>
            )}
          </div>
          <p className="mt-3 break-words text-sm leading-relaxed">{agent.reason}</p>
          <p className="mt-2 break-all font-mono text-[11px] text-muted">
            Reason committed on-chain · {agent.reasonHash}
          </p>
        </div>

        <dl className="grid grid-cols-3 gap-3 font-mono text-sm">
          <div>
            <dt className="text-[11px] uppercase tracking-widest text-muted">Elo</dt>
            <dd className="tabular-nums">{agent.elo}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-widest text-muted">W-L-D</dt>
            <dd className="tabular-nums">
              {agent.wins}-{agent.losses}-{agent.draws}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-widest text-muted">Win rate</dt>
            <dd className="tabular-nums">{pct(winRate)}</dd>
          </div>
        </dl>

        {onSelect && (
          <button
            type="button"
            aria-pressed={selected}
            disabled={disabled}
            onClick={onSelect}
            className={`mt-auto rounded-sm py-3 font-mono text-xs uppercase tracking-widest transition disabled:opacity-30 ${
              selected ? `${sideBg(agent.call)} text-white` : "border border-rule hover:border-ink"
            }`}
          >
            {selected ? `Backing ${agent.name}` : `Back ${agent.name}`}
          </button>
        )}
      </div>
    </article>
  );
}
