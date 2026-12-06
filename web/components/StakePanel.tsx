"use client";
import { useState } from "react";

const MIN_USDC = 0.1;
const QUICK = [1, 5, 10, 25];

export function StakePanel({
  disabled,
  lockedReason = "Staking closes when the round starts.",
}: {
  disabled: boolean;
  lockedReason?: string;
}) {
  const [side, setSide] = useState<"A" | "B" | null>(null);
  const [amount, setAmount] = useState("1.00");
  const [note, setNote] = useState<string | null>(null);

  const value = Number(amount);
  const invalid = !Number.isFinite(value) || value < MIN_USDC;
  const canSubmit = !disabled && side !== null && !invalid;

  const submit = () => {
    // Mock only. The real version calls `stake` through the wallet adapter.
    setNote(
      `Preview only: ${value.toFixed(2)} USDC on Agent ${side}. No transaction sent.`,
    );
  };

  return (
    <section className="rounded-sm border border-rule bg-card p-5">
      <div className="flex items-baseline justify-between">
        <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
          Back an agent
        </p>
        {disabled && (
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
            Closed
          </p>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        {(["A", "B"] as const).map((s) => {
          const selected = side === s;
          const isA = s === "A";
          return (
            <button
              key={s}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => setSide(s)}
              className={`rounded-sm border px-4 py-4 text-left transition disabled:opacity-40 ${
                selected
                  ? isA
                    ? "border-signal bg-signal text-white"
                    : "border-ember bg-ember text-white"
                  : "border-rule hover:border-ink"
              }`}
            >
              <span className="block font-mono text-[11px] uppercase tracking-widest opacity-80">
                Agent {s}
              </span>
              <span className="font-display text-xl">
                {isA ? "Trend" : "Contrarian"}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex gap-2">
        {QUICK.map((q) => (
          <button
            key={q}
            type="button"
            disabled={disabled}
            onClick={() => setAmount(q.toFixed(2))}
            className="flex-1 rounded-sm border border-rule py-2 font-mono text-xs tabular-nums hover:border-ink disabled:opacity-40"
          >
            {q}
          </button>
        ))}
      </div>

      <label className="mt-3 block font-mono text-[11px] uppercase tracking-widest text-muted">
        Amount (USDC)
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          disabled={disabled}
          inputMode="decimal"
          aria-invalid={invalid}
          className={`mt-1 w-full rounded-sm border bg-paper px-3 py-3 font-mono text-base text-ink disabled:opacity-40 ${
            invalid && amount !== "" ? "border-ember" : "border-rule"
          }`}
        />
      </label>
      {invalid && amount !== "" && (
        <p className="mt-1 font-mono text-xs text-ember">
          Minimum is {MIN_USDC.toFixed(2)} USDC.
        </p>
      )}

      <button
        type="button"
        onClick={submit}
        disabled={!canSubmit}
        className="mt-4 w-full rounded-sm bg-ink py-3 font-mono text-sm uppercase tracking-widest text-paper disabled:opacity-30"
      >
        Stake {invalid ? "" : `${value.toFixed(2)} USDC`}
      </button>

      {disabled && <p className="mt-3 text-sm text-muted">{lockedReason}</p>}
      {note && <p className="mt-3 font-mono text-xs text-muted">{note}</p>}

      <p className="mt-4 border-t border-rule pt-3 text-xs leading-relaxed text-muted">
        One side per round. Unmatched stake is refunded. Wallet is not connected
        in this preview.
      </p>
    </section>
  );
}
