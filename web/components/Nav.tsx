"use client";
import Link from "next/link";
import dynamic from "next/dynamic";

const WalletMultiButton = dynamic(
  async () =>
    (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false },
);

export function Nav() {
  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
        <Link href="/" className="font-display text-2xl leading-none">
          ArenaCall
        </Link>
        <nav className="flex items-center gap-5 font-mono text-xs uppercase tracking-widest text-muted">
          <Link href="/" className="hover:text-ink">
            Arena
          </Link>
          <Link href="/leaderboard" className="hover:text-ink">
            Leaderboard
          </Link>
          <Link href="/how-it-works" className="hover:text-ink">
            How it works
          </Link>
        </nav>
        <WalletMultiButton />
      </div>
    </header>
  );
}
