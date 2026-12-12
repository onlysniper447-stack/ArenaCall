"use client";
import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { explainError, sendStake } from "@/lib/chain";
import type { Call } from "@/lib/mock";
import { sideBg, sideBorder, sideLabel } from "@/lib/side";

const MIN_USDC = 0.1;
const QUICK = [1, 5, 10, 25];

export interface StakeLive {
  roundId: number;
  nameA: string;
  nameB: string;
  onSent: () => void;
}

export function StakePanel({
  disabled,
  lockedReason = "Staking closes when the round starts.",
  callA,
  callB,
  side: sideProp,
  onSideChange,
  live,
}: {
  disabled: boolean;
  lockedReason?: string;
  /** Each agent's call, so the YES (UP, green) and NO (DOWN, red) buttons match the round. */
  callA: Call;
  callB: Call;
  /** Controlled selection (set by tapping an agent card). Omit to let the panel track its own pick. */
  side?: "A" | "B" | null;
  onSideChange?: (s: "A" | "B") => void;
  /** Present when the app is reading the deployed program. Absent means mock preview. */
  live?: StakeLive;
}) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [localSide, setLocalSide] = useState<"A" | "B" | null>(null);
  const side = sideProp !== undefined ? sideProp : localSide;
  const pickSide = (s: "A" | "B") => {
    setLocalSide(s);
    onSideChange?.(s);
  };
  const [amount, setAmount] = useState("1.00");
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const value = Number(amount);
  const invalid = !Number.isFinite(value) || value < MIN_USDC;
  const canSubmit = !disabled && !busy && side !== null && !invalid;
  const chosenCall = side === "A" ? callA : side === "B" ? callB : null;

  const submit = async () => {
    if (side === null) return;
    if (!live) {
      setNote(
        `Preview only: ${value.toFixed(2)} USDC on Agent ${side}. No transaction sent.`,
      );
      return;
    }
    if (!publicKey) {
      setNote("Connect a wallet first.");
      return;
    }
    setBusy(true);
    setNote("Waiting for your wallet…");
    try {
      const sig = await sendStake(
        connection,
        { publicKey, sendTransaction },
        live.roundId,
        side,
        Math.round(value * 1e6),
      );
      setNote(`Staked ${value.toFixed(2)} USDC on Agent ${side}. Tx ${sig.slice(0, 8)}…`);
      live.onSent();
    } catch (e) {
      setNote(explainError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-sm border border-rule bg-card p-4 sm:p-5">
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
          const call = s === "A" ? callA : callB;
          const name = s === "A" ? (live?.nameA ?? "Trend") : (live?.nameB ?? "Contrarian");
          return (
            <button
              key={s}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => pickSide(s)}
              className={`min-w-0 rounded-sm border px-3 py-4 text-left transition disabled:opacity-40 sm:px-4 ${
                selected
                  ? `${sideBg(call)} ${sideBorder(call)} text-white`
                  : "border-rule hover:border-ink"
              }`}
            >
              <span className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-widest opacity-90">
                <span>Agent {s}</span>
                <span
                  className={`rounded-sm px-1.5 py-0.5 text-[10px] text-white ${
                    selected ? "bg-white/20" : sideBg(call)
                  }`}
                >
                  {sideLabel(call)}
                </span>
              </span>
              <span className="mt-1 block break-words font-display text-xl">{name}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 grid grid-cols-4 gap-2">
        {QUICK.map((q) => (
          <button
            key={q}
            type="button"
            disabled={disabled}
            onClick={() => setAmount(q.toFixed(2))}
            className="rounded-sm border border-rule py-2 font-mono text-xs tabular-nums hover:border-ink disabled:opacity-40"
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
        className={`mt-4 w-full rounded-sm py-3 font-mono text-sm uppercase tracking-widest text-white disabled:opacity-30 ${
          chosenCall ? sideBg(chosenCall) : "bg-ink"
        }`}
      >
        {busy ? "Sending…" : `Stake ${invalid ? "" : `${value.toFixed(2)} USDC`}`}
      </button>

      {disabled && <p className="mt-3 text-sm text-muted">{lockedReason}</p>}
      {note && <p className="mt-3 break-words font-mono text-xs text-muted">{note}</p>}

      <p className="mt-4 border-t border-rule pt-3 text-xs leading-relaxed text-muted">
        One side per round. Unmatched stake is refunded.{" "}
        {live
          ? "Stakes are sent to the deployed program from your connected wallet."
          : "Wallet is not connected in this preview."}
      </p>
    </section>
  );
}
