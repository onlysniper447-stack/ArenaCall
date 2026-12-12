"use client";
import { useState } from "react";
import { MAX_NOTE, MIN_AMOUNT, postCall, type CallSide } from "@/lib/calls";
import { usePredictions } from "@/lib/usePredictions";
import { sideBg, sideBorder, sideLabel } from "@/lib/side";

const QUICK = [1, 5, 10, 25];
const SIDES: CallSide[] = ["UP", "DOWN"];

export function CallPanel({ roundId, locked }: { roundId: number; locked: boolean }) {
  const { user } = usePredictions(roundId);
  const [side, setSide] = useState<CallSide>("UP");
  const [amount, setAmount] = useState("1.00");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const value = Number(amount);
  const invalid = !Number.isFinite(value) || value < MIN_AMOUNT;
  const canPost = !locked && !invalid && user !== "";

  const submit = () => {
    const r = postCall({ roundId, author: user, side, amount: value, note, locked });
    if (r.ok) {
      setNote("");
      setMessage("Posted. Others can follow or duel it.");
    } else {
      setMessage(r.error);
    }
  };

  return (
    <section className="rounded-sm border border-rule bg-card p-4 sm:p-5">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Make your call</p>

      <div className="mt-3 grid grid-cols-2 gap-3">
        {SIDES.map((s) => {
          const selected = side === s;
          return (
            <button
              key={s}
              type="button"
              disabled={locked}
              aria-pressed={selected}
              onClick={() => setSide(s)}
              className={`rounded-sm border py-3 font-mono text-sm uppercase tracking-widest transition disabled:opacity-40 ${
                selected ? `${sideBg(s)} ${sideBorder(s)} text-white` : "border-rule hover:border-ink"
              }`}
            >
              {sideLabel(s)}
            </button>
          );
        })}
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {QUICK.map((q) => (
          <button
            key={q}
            type="button"
            disabled={locked}
            onClick={() => setAmount(q.toFixed(2))}
            className="rounded-sm border border-rule py-2 font-mono text-xs tabular-nums hover:border-ink disabled:opacity-40"
          >
            {q}
          </button>
        ))}
      </div>

      <label className="mt-3 block font-mono text-[11px] uppercase tracking-widest text-muted">
        Stake (USDC)
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          disabled={locked}
          inputMode="decimal"
          aria-invalid={invalid}
          className={`mt-1 w-full rounded-sm border bg-paper px-3 py-3 font-mono text-base text-ink disabled:opacity-40 ${
            invalid && amount !== "" ? "border-no" : "border-rule"
          }`}
        />
      </label>

      <label className="mt-3 block font-mono text-[11px] uppercase tracking-widest text-muted">
        Why? (optional)
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={locked}
          maxLength={MAX_NOTE}
          rows={3}
          placeholder="Momentum is building into the close"
          className="mt-1 w-full resize-none rounded-sm border border-rule bg-paper px-3 py-2 text-base text-ink placeholder:text-muted disabled:opacity-40"
        />
        <span className="mt-1 block text-right font-mono text-[11px] tabular-nums text-muted">
          {note.length}/{MAX_NOTE}
        </span>
      </label>

      <button
        type="button"
        onClick={submit}
        disabled={!canPost}
        className={`mt-3 w-full rounded-sm py-3 font-mono text-sm uppercase tracking-widest text-white disabled:opacity-30 ${sideBg(side)}`}
      >
        Post call · {sideLabel(side)}
      </button>

      {locked && <p className="mt-3 text-sm text-muted">The round has started. Calls are closed.</p>}
      {message && <p className="mt-3 break-words font-mono text-xs text-muted">{message}</p>}

      <p className="mt-4 border-t border-rule pt-3 text-xs leading-relaxed text-muted">
        Calls are saved in this browser for now. No USDC moves until the shared backend is connected.
      </p>
    </section>
  );
}
