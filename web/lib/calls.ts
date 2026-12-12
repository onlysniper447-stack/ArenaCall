// Social calls layer. A user posts a call (YES = UP, NO = DOWN) on a round. Others follow it (same side)
// or duel it (opposite side). Stored in this browser until a shared backend is connected.
import type { Call } from "@/lib/mock";

export type CallSide = Extract<Call, "UP" | "DOWN">;
export type JoinKind = "follow" | "duel";

export interface PostedCall {
  id: string;
  roundId: number;
  author: string;
  side: CallSide;
  amount: number; // USDC, rounded to cents
  note: string;
  createdAt: number;
}

export interface Join {
  id: string;
  callId: string;
  user: string;
  kind: JoinKind;
  side: CallSide;
  amount: number;
  createdAt: number;
}

export interface CallState {
  calls: PostedCall[];
  joins: Join[];
}

export type Result = { ok: true } | { ok: false; error: string };

export const MIN_AMOUNT = 1;
export const MAX_NOTE = 140;

const KEY = "arenacall.calls.v1";
const EMPTY: CallState = { calls: [], joins: [] };

export const opposite = (s: CallSide): CallSide => (s === "UP" ? "DOWN" : "UP");
export const joinSide = (call: PostedCall, kind: JoinKind): CallSide =>
  kind === "follow" ? call.side : opposite(call.side);

const cents = (n: number) => Math.round(n * 100) / 100;
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const fail = (error: string): Result => ({ ok: false, error });

let cache: CallState | null = null;
const listeners = new Set<() => void>();

function load(): CallState {
  if (cache) return cache;
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as CallState) : EMPTY;
  } catch {
    cache = EMPTY;
  }
  return cache;
}

function save(next: CallState) {
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the call still shows for this page view.
  }
  listeners.forEach((l) => l());
}

/** Subscribes to changes here and in other tabs. Works with useSyncExternalStore. */
export function subscribe(listener: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      listener();
    }
  };
  listeners.add(listener);
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

export const getSnapshot = (): CallState => load();
export const getServerSnapshot = (): CallState => EMPTY;

export function postCall(input: {
  roundId: number;
  author: string;
  side: CallSide;
  amount: number;
  note: string;
  locked: boolean;
}): Result {
  if (input.locked) return fail("This round has started. Calls are closed.");
  if (!(input.amount >= MIN_AMOUNT)) return fail(`Minimum is ${MIN_AMOUNT.toFixed(2)} USDC.`);
  const note = input.note.trim();
  if (note.length > MAX_NOTE) return fail(`Keep the note under ${MAX_NOTE} characters.`);
  const state = load();
  const call: PostedCall = {
    id: newId(),
    roundId: input.roundId,
    author: input.author,
    side: input.side,
    amount: cents(input.amount),
    note,
    createdAt: Date.now(),
  };
  save({ ...state, calls: [call, ...state.calls] });
  return { ok: true };
}

export function joinCall(input: {
  call: PostedCall;
  user: string;
  kind: JoinKind;
  amount: number;
  locked: boolean;
}): Result {
  const { call, user, kind, amount, locked } = input;
  if (locked) return fail("This round has started. Calls are closed.");
  if (call.author === user) return fail("You can't join your own call.");
  if (!(amount >= MIN_AMOUNT)) return fail(`Minimum is ${MIN_AMOUNT.toFixed(2)} USDC.`);
  const state = load();
  if (state.joins.some((j) => j.callId === call.id && j.user === user)) {
    return fail("You've already joined this call.");
  }
  const join: Join = {
    id: newId(),
    callId: call.id,
    user,
    kind,
    side: joinSide(call, kind),
    amount: cents(amount),
    createdAt: Date.now(),
  };
  save({ ...state, joins: [...state.joins, join] });
  return { ok: true };
}

/** Pool on each side of a call: the author's stake plus everyone who followed or dueled. */
export function totals(call: PostedCall, joins: Join[]) {
  let up = call.side === "UP" ? call.amount : 0;
  let down = call.side === "DOWN" ? call.amount : 0;
  for (const j of joins) {
    if (j.side === "UP") up += j.amount;
    else down += j.amount;
  }
  return { up: cents(up), down: cents(down), backers: joins.length };
}
