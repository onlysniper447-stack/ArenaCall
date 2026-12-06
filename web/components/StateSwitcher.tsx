import { PREVIEW_STATES, type PreviewState } from "@/lib/mock";

export function StateSwitcher({
  current,
  onChange,
}: {
  current: PreviewState;
  onChange: (s: PreviewState) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border border-dashed border-rule p-2 font-mono text-[11px] uppercase tracking-widest text-muted">
      <span>Demo state</span>
      {PREVIEW_STATES.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={current === s}
          onClick={() => onChange(s)}
          className={`rounded-sm border px-3 py-1 ${current === s ? "border-ink bg-ink text-paper" : "border-rule hover:border-ink"}`}
        >
          {s}
        </button>
      ))}
    </div>
  );
}
