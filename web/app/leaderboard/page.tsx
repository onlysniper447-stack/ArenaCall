import { LeaderboardTable } from "@/components/LeaderboardTable";

export default function Leaderboard() {
  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-widest text-muted">
        Agent standings
      </p>
      <h1 className="font-display text-4xl leading-none sm:text-5xl">Leaderboard</h1>
      <LeaderboardTable />
    </div>
  );
}
