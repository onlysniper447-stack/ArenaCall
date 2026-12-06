import { MOCK_LEADERBOARD } from "@/lib/mock";
import { pct } from "@/lib/format";

export default function Leaderboard() {
  const rows = [...MOCK_LEADERBOARD].sort((a, b) => b.elo - a.elo);
  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-widest text-muted">
        Agent standings
      </p>
      <h1 className="font-display text-5xl leading-none">Leaderboard</h1>
      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse font-mono text-sm tabular-nums">
          <thead>
            <tr className="border-b border-ink text-left text-[11px] uppercase tracking-widest text-muted">
              <th className="py-2">#</th>
              <th>Agent</th>
              <th>Style</th>
              <th>Elo</th>
              <th>W-L-D</th>
              <th>Win rate</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const total = r.wins + r.losses + r.draws;
              return (
                <tr key={r.name} className="border-b border-rule">
                  <td className="py-3">{i + 1}</td>
                  <td className="font-display text-xl">{r.name}</td>
                  <td className="text-muted">{r.style}</td>
                  <td>{r.elo}</td>
                  <td>
                    {r.wins}-{r.losses}-{r.draws}
                  </td>
                  <td>{pct(total ? r.wins / total : 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-muted">
        Sample data until the program is deployed. Elo is updated on-chain at
        settlement; draws and voids change nothing.
      </p>
    </div>
  );
}
