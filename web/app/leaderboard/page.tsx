import { LeaderboardTable } from "@/components/LeaderboardTable";

export default function Leaderboard() {
  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-widest text-muted">
        Agent standings
      </p>
      <h1 className="font-display text-5xl leading-none">Leaderboard</h1>
      <LeaderboardTable />
    </div>
  );
}
