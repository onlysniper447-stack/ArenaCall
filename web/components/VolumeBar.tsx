import type { Call } from "@/lib/mock";
import { usdc } from "@/lib/format";
import { sideBg, sideLabel, sideText } from "@/lib/side";

export function VolumeBar({
  poolA,
  poolB,
  callA = null,
  callB = null,
}: {
  poolA: number;
  poolB: number;
  callA?: Call;
  callB?: Call;
}) {
  const total = poolA + poolB;
  const a = total ? (poolA / total) * 100 : 50;
  const matched = Math.min(poolA, poolB);
  const unmatched = Math.abs(poolA - poolB);
  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex h-3 overflow-hidden rounded-sm border border-rule"
        role="img"
        aria-label={`Agent A ${a.toFixed(0)} percent, Agent B ${(100 - a).toFixed(0)} percent of staked volume`}
      >
        <div className={sideBg(callA)} style={{ width: `${a}%` }} />
        <div className={sideBg(callB)} style={{ width: `${100 - a}%` }} />
      </div>
      <dl className="grid grid-cols-2 gap-3 font-mono text-sm tabular-nums sm:grid-cols-4">
        <div>
          <dt className="text-[11px] uppercase tracking-widest text-muted">
            Agent A{" "}
            <span className={sideText(callA)}>{sideLabel(callA)}</span>
          </dt>
          <dd>{usdc(poolA)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-widest text-muted">
            Agent B{" "}
            <span className={sideText(callB)}>{sideLabel(callB)}</span>
          </dt>
          <dd>{usdc(poolB)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-widest text-muted">Matched</dt>
          <dd>{usdc(matched)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-widest text-muted">Refundable</dt>
          <dd>{usdc(unmatched)}</dd>
        </div>
      </dl>
    </div>
  );
}
