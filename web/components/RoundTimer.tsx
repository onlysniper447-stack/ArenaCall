"use client";
import { useEffect, useState } from "react";
import type { RoundStatus } from "@/lib/mock";
import { mmss } from "@/lib/format";

export function RoundTimer({
  startTs,
  endTs,
  status,
}: {
  startTs: number;
  endTs: number;
  status: RoundStatus;
}) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  let label = "Round closed";
  let value = "00:00";
  if (status === "OPEN") {
    label = "Staking closes in";
    value = mmss(startTs - now);
  } else if (status === "LIVE") {
    label = "Settles in";
    value = mmss(endTs - now);
  } else if (status === "VOID") {
    label = "Refunded";
  }

  return (
    <div className="text-left sm:text-right">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
        {label}
      </p>
      <p className="font-mono text-4xl tabular-nums leading-none sm:text-5xl">
        {status === "SETTLED" ? "Final" : value}
      </p>
    </div>
  );
}
