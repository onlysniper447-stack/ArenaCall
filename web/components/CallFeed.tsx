"use client";
import { useState } from "react";
import {
  MIN_AMOUNT,
  joinCall,
  joinSide,
  totals,
  type Join,
  type JoinKind,
  type PostedCall,
} from "@/lib/calls";
import { usePredictions } from "@/lib/usePredictions";
import { sideBg, sideLabel } from "@/lib/side";

const SHOWN = 20;
const NO_JOINS: Join[] = [];

const shortId = (s: string) => (s.length > 10 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s);

export function CallFeed({ roundId, locked }: { roundId: number; locked: boolean }) {
  const { user, calls, joinsByCall } = usePredictions(roundId);

  if (calls.length === 0) {
    return (
      <p className="rounded-sm border border-dashed border-rule p-4 text-sm text-muted">
        No calls yet. Post the first one and others can follow or duel it.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {calls.slice(0, SHOWN).map((c) => (
        <CallItem
          key={c.id}
          call={c}
          joins={joinsByCall.get(c.id) ?? NO_JOINS}
          user={user}
          locked={locked}
        />
      ))}
    </ul>
  );
}

function CallItem({
  call,
  joins,
  user,
  locked,
}: {
  call: PostedCall;
  joins: Join[];
  user: string;
  locked: boolean;
}) {
  const [amount, setAmount] = useState("1.00");
  const [error, setError] = useState<string | null>(null);

  const t = totals(call, joins);
  const sum = t.up + t.down;
  const upPct = sum ? (t.up / sum) * 100 : 50;
  const mine = call.author === user;
  const joined = joins.find((j) => j.user === user);
  const value = Number(amount);
  const invalid = !Number.isFinite(value) || value < MIN_AMOUNT;
  const canJoin = !locked && !mine && !joined;

  const join = (kind: JoinKind) => {
    const r = joinCall({ call, user, kind, amount: value, locked });
    setError(r.ok ? null : r.error);
  };

  const followSide = joinSide(call, "follow");
  const duelSide = joinSide(call, "duel");

  return (
    <li className="min-w-0 rounded-sm border border-rule bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate font-mono text-xs text-muted">
          {mine ? "You" : shortId(call.author)}
        </p>
        <span
          className={`shrink-0 rounded-sm px-2 py-1 font-mono text-[11px] uppercase tracking-widest text-white ${sideBg(call.side)}`}
        >
          {sideLabel(call.side)} · {call.amount.toFixed(2)}
        </span>
      </div>

      {call.note && <p className="mt-2 break-words text-sm leading-relaxed">{call.note}</p>}

      <div
        className="mt-3 flex h-2 overflow-hidden rounded-sm border border-rule"
        role="img"
        aria-label={`YES ${t.up.toFixed(2)} USDC, NO ${t.down.toFixed(2)} USDC`}
      >
        <div className="bg-yes" style={{ width: `${upPct}%` }} />
        <div className="bg-no" style={{ width: `${100 - upPct}%` }} />
      </div>
      <p className="mt-2 font-mono text-[11px] tabular-nums text-muted">
        YES {t.up.toFixed(2)} · NO {t.down.toFixed(2)} · {t.backers} joined
      </p>

      {canJoin && (
        <div className="mt-3 flex flex-col gap-2">
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            aria-label="Amount to join with (USDC)"
            aria-invalid={invalid}
            className={`w-full rounded-sm border bg-paper px-3 py-2 font-mono text-base text-ink ${
              invalid ? "border-no" : "border-rule"
            }`}
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={invalid}
              onClick={() => join("follow")}
              className={`rounded-sm py-2 font-mono text-xs uppercase tracking-widest text-white disabled:opacity-30 ${sideBg(followSide)}`}
            >
              Follow · {sideLabel(followSide)}
            </button>
            <button
              type="button"
              disabled={invalid}
              onClick={() => join("duel")}
              className={`rounded-sm py-2 font-mono text-xs uppercase tracking-widest text-white disabled:opacity-30 ${sideBg(duelSide)}`}
            >
              Duel · {sideLabel(duelSide)}
            </button>
          </div>
        </div>
      )}

      {joined && (
        <p className="mt-3 font-mono text-xs text-muted">
          You {joined.kind === "follow" ? "followed" : "dueled"} on {sideLabel(joined.side)} · {joined.amount.toFixed(2)}
        </p>
      )}
      {error && <p className="mt-2 break-words font-mono text-xs text-no">{error}</p>}
    </li>
  );
}
