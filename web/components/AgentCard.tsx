import { memo } from "react";
import type { AgentView, Winner } from "@/lib/mock";
import { pct } from "@/lib/format";
import { sideBg, sideBorder, sideLabel, sideText } from "@/lib/side";

// Plain-language meaning of each call, so the card reads without knowing the YES/NO convention.
const MEANING = {
  UP: "Expects the price to rise",
  DOWN: "Expects the price to fall",
} as const;

export const AgentCard = memo(function AgentCard({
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
  const callText = agent.call ? MEANING[agent.call] : "Waiting for the call";

  return (
    <article
      className={`flex min-w-0 flex-col rounded-sm border bg-card transition-colors ${
        selected ? sideBorder(agent.call) : "border-rule"
      }`}
    >
      <div className={`h-1 ${sideBg(agent.call)}`} />

      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
              Agent {side} · {agent.style}
            </p>
            <h2 className="break-words font-display text-3xl leading-none">{agent.name}</h2>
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

        <div className="rounded-sm bg-paper p-3">
          <div className="flex items-center gap-3">
            <span className={`font-display text-4xl leading-none sm:text-5xl ${sideText(agent.call)}`}>
              {agent.call ? sideLabel(agent.call) : "—"}
            </span>
            {agent.call && (
              <span className="font-mono text-xs uppercase tracking-widest text-muted">
                {agent.call === "UP" ? "Up" : "Down"}
              </span>
            )}
          </div>
          <p className="mt-2 text-sm leading-relaxed">{callText}</p>
        </div>

        <details className="group rounded-sm border border-rule">
          <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 font-mono text-[11px] uppercase tracking-widest text-muted [&::-webkit-details-marker]:hidden">
            Why this call
            <span aria-hidden="true" className="transition-transform group-open:rotate-180">
              ⌄
            </span>
          </summary>
          <div className="border-t border-rule px-3 py-3">
            <p className="break-words text-sm leading-relaxed">{agent.reason}</p>
            <p className="mt-2 break-all font-mono text-[11px] text-muted">
              Committed on-chain · {agent.reasonHash}
            </p>
          </div>
        </details>

        <dl className="grid grid-cols-3 gap-2 font-mono text-sm">
          <Stat label="Elo" value={agent.elo} />
          <Stat label="W-L-D" value={`${agent.wins}-${agent.losses}-${agent.draws}`} />
          <Stat label="Win rate" value={pct(winRate)} />
        </dl>

        {onSelect && (
          <button
            type="button"
            aria-pressed={selected}
            disabled={disabled}
            onClick={onSelect}
            className={`mt-auto rounded-sm py-3 font-mono text-xs uppercase tracking-widest transition disabled:opacity-40 ${
              selected ? `${sideBg(agent.call)} text-white` : "border border-rule hover:border-ink"
            }`}
          >
            {disabled ? "Closed" : selected ? `Backing ${agent.name}` : `Back ${agent.name}`}
          </button>
        )}
      </div>
    </article>
  );
});

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-sm bg-paper px-2 py-2 text-center">
      <dt className="text-[10px] uppercase tracking-widest text-muted">{label}</dt>
      <dd className="mt-0.5 tabular-nums">{value}</dd>
    </div>
  );
}
