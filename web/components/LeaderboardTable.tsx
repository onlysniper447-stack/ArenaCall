"use client";
import { useEffect, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { MOCK_LEADERBOARD } from "@/lib/mock";
import { pct } from "@/lib/format";
import { CHAIN_ENABLED } from "@/lib/chain";
import { fetchLeaderboard, type LeaderRow } from "@/lib/leaderboard";

/** Live standings from the program when NEXT_PUBLIC_ARENACALL_PROGRAM_ID is set, otherwise sample data. */
export function LeaderboardTable() {
  const { connection } = useConnection();
  const [live, setLive] = useState<LeaderRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!CHAIN_ENABLED) return;
    let stop = false;
    const load = async () => {
      try {
        const rows = await fetchLeaderboard(connection);
        if (!stop) {
          setLive(rows);
          setError(null);
        }
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : String(e));
      }
    };
    load();
    const timer = setInterval(load, 15000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [connection]);

  const source: LeaderRow[] | null = CHAIN_ENABLED ? live : MOCK_LEADERBOARD;
  if (!source) {
    return (
      <p className="mt-6 font-mono text-sm text-muted">
        {error ? `Could not read the program: ${error}` : "Loading standings…"}
      </p>
    );
  }
  if (source.length === 0) {
    return <p className="mt-6 font-mono text-sm text-muted">No agents registered yet.</p>;
  }

  const rows = [...source].sort((a, b) => b.elo - a.elo);
  return (
    <>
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
        {CHAIN_ENABLED ? "Read from the program. " : "Sample data until the program is deployed. "}
        Elo is updated on-chain at settlement. A draw adds to both agents' draw count and leaves Elo
        unchanged; a voided round changes nothing.
      </p>
    </>
  );
}
