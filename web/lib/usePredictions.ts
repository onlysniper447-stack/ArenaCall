"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  getServerSnapshot,
  getSnapshot,
  subscribe,
  type Join,
  type PostedCall,
} from "@/lib/calls";

const GUEST_KEY = "arenacall.guest.v1";

/** Calls for one round, joins grouped by call, and the current user's id (wallet address, or a guest id). */
export function usePredictions(roundId: number) {
  const { publicKey } = useWallet();
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [guest, setGuest] = useState("");

  useEffect(() => {
    let id = window.localStorage.getItem(GUEST_KEY);
    if (!id) {
      id = `guest-${Math.random().toString(36).slice(2, 7)}`;
      window.localStorage.setItem(GUEST_KEY, id);
    }
    setGuest(id);
  }, []);

  const user = publicKey ? publicKey.toBase58() : guest;

  const calls = useMemo<PostedCall[]>(
    () => state.calls.filter((c) => c.roundId === roundId),
    [state.calls, roundId],
  );

  const joinsByCall = useMemo(() => {
    const map = new Map<string, Join[]>();
    for (const j of state.joins) {
      const list = map.get(j.callId);
      if (list) list.push(j);
      else map.set(j.callId, [j]);
    }
    return map;
  }, [state.joins]);

  return { user, calls, joinsByCall };
}
