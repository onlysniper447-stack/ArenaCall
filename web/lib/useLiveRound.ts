"use client";
import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { fetchLatestRound, type LiveRound } from "@/lib/chain";

/** Polls the newest on-chain round (and the connected wallet's position in it). */
export function useLiveRound() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [data, setData] = useState<LiveRound | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setData(await fetchLatestRound(connection, publicKey));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [connection, publicKey]);

  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  return { data, error, loading, refresh: load };
}
