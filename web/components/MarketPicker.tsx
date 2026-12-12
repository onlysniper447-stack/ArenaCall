"use client";
import { memo } from "react";
import { MARKETS, type MarketId } from "@/lib/markets";

/** Market selector. Memoised so it only re-renders when the selected market changes. */
export const MarketPicker = memo(function MarketPicker({
  value,
  onChange,
}: {
  value: MarketId;
  onChange: (m: MarketId) => void;
}) {
  return (
    <section aria-label="Market">
      <p className="mb-2 font-mono text-[11px] uppercase tracking-widest text-muted">Market</p>
      <div
        role="group"
        aria-label="Choose a market"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0"
      >
        {MARKETS.map((m) => {
          const selected = m === value;
          return (
            <button
              key={m}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(m)}
              className={`shrink-0 rounded-sm border px-4 py-2 font-mono text-sm tabular-nums transition ${
                selected ? "border-ink bg-ink text-paper" : "border-rule hover:border-ink"
              }`}
            >
              {m}
            </button>
          );
        })}
      </div>
    </section>
  );
});
