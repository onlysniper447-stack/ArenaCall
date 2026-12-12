"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useWallet } from "@solana/wallet-adapter-react";

const WalletMultiButton = dynamic(
  async () =>
    (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false },
);

// Before connecting, the button always reads "Connect wallet". Once connected, the library shows the address.
function WalletButton() {
  const { connected } = useWallet();
  return <WalletMultiButton>{connected ? undefined : "Connect wallet"}</WalletMultiButton>;
}

// Icon mark: a green UP triangle and a red DOWN triangle on ink, matching the YES and NO colours.
function LogoMark() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      role="img"
      aria-label="ArenaCall"
    >
      <rect width="32" height="32" rx="2" fill="#14130f" />
      <polygon points="4,22 13,10 13,22" fill="#1f7a3a" />
      <polygon points="28,10 19,22 19,10" fill="#c62828" />
    </svg>
  );
}

// Phones: logo and wallet share the first row, the links wrap to a full-width second row.
// Desktop (sm and up): one row.
export function Nav() {
  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3">
        <Link href="/" className="flex items-center">
          <LogoMark />
        </Link>
        <nav className="order-last flex w-full items-center gap-5 font-mono text-[11px] uppercase tracking-widest text-muted sm:order-none sm:w-auto sm:text-xs">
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
        <WalletButton />
      </div>
    </header>
  );
}
