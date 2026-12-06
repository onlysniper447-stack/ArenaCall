import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import type { AgentView, Call, RoundView, Winner } from "@/lib/mock";

// Reads arenacall accounts and builds stake / claim transactions by hand, so no IDL is needed.
// Live mode is on when both env vars are set. Otherwise the app keeps using mock data.
const PROGRAM = process.env.NEXT_PUBLIC_PROGRAM_ID;
const MINT = process.env.NEXT_PUBLIC_USDC_MINT;
export const LIVE = Boolean(PROGRAM && MINT);

const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

// Anchor instruction discriminators: sha256("global:<name>")[0..8]
const DISC_STAKE = Uint8Array.from([206, 176, 202, 18, 200, 209, 179, 108]);
const DISC_CLAIM = Uint8Array.from([62, 198, 214, 193, 213, 159, 108, 210]);

const MARKETS = ["BTC/USD", "ETH/USD", "SOL/USD"];
const STYLES = ["Follows momentum", "Fades the last move", "RSI and seeded coin"];

// Config layout after the 8 byte discriminator: 3 pubkeys, 3 feed ids, u16, i64, i64, u64, then next_round_id.
const CONFIG_NEXT_ROUND_ID = 8 + 3 * 32 + 3 * 32 + 2 + 8 + 8 + 8;

function le(n: number | bigint, bytes: number): Uint8Array {
  const out = new Uint8Array(bytes);
  let v = BigInt(n);
  for (let i = 0; i < bytes; i++) {
    out[i] = Number(v & BigInt(255));
    v = v >> BigInt(8);
  }
  return out;
}

function reader(data: Uint8Array) {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    u8: (o: number) => data[o],
    u16: (o: number) => dv.getUint16(o, true),
    u32: (o: number) => dv.getUint32(o, true),
    i32: (o: number) => dv.getInt32(o, true),
    u64: (o: number) => Number(dv.getBigUint64(o, true)),
    i64: (o: number) => Number(dv.getBigInt64(o, true)),
    bytes: (o: number, n: number) => data.slice(o, o + n),
  };
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

function pdas(roundId?: number) {
  const program = new PublicKey(PROGRAM as string);
  const pda = (...seeds: Uint8Array[]) => PublicKey.findProgramAddressSync(seeds, program)[0];
  const enc = new TextEncoder();
  const config = pda(enc.encode("config"));
  const round = roundId === undefined ? undefined : pda(enc.encode("round"), le(roundId, 8));
  return {
    program,
    config,
    round,
    vault: round && pda(enc.encode("vault"), round.toBytes()),
    agent: (id: number) => pda(enc.encode("agent"), le(id, 2)),
    position: (user: PublicKey) => (round ? pda(enc.encode("position"), round.toBytes(), user.toBytes()) : undefined),
  };
}

function ata(owner: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBytes(), TOKEN_PROGRAM.toBytes(), mint.toBytes()],
    ATA_PROGRAM,
  )[0];
}

function decodeAgent(data: Uint8Array, call: number, reasonHash: Uint8Array): AgentView {
  const r = reader(data);
  const name = new TextDecoder().decode(r.bytes(10, 32)).replace(/\0+$/, "");
  const h = hex(reasonHash);
  const c: Call = call === 1 ? "UP" : call === 2 ? "DOWN" : null;
  return {
    id: r.u16(8),
    name,
    style: STYLES[r.u8(42)] ?? "Custom",
    elo: r.u32(87),
    wins: r.u32(75),
    losses: r.u32(79),
    draws: r.u32(83),
    call: c,
    reason: c ? "The written reason is committed on-chain as a sha256 hash." : "Call not posted yet.",
    reasonHash: c ? `${h.slice(0, 4)}…${h.slice(-4)}` : "",
  };
}

/** Latest round on the program, with both agents and the connected wallet's position. */
export async function fetchLatestRound(
  connection: Connection,
  user: PublicKey | null,
): Promise<RoundView | null> {
  const p = pdas();
  const cfg = await connection.getAccountInfo(p.config);
  if (!cfg) return null;
  const next = reader(cfg.data).u64(CONFIG_NEXT_ROUND_ID);
  if (next === 0) return null;
  const id = next - 1;

  const q = pdas(id);
  const roundInfo = await connection.getAccountInfo(q.round as PublicKey);
  if (!roundInfo) return null;
  const r = reader(roundInfo.data);
  const agentA = r.u16(25);
  const agentB = r.u16(27);
  const keys = [q.agent(agentA), q.agent(agentB)];
  if (user) keys.push(q.position(user) as PublicKey);
  const infos = await connection.getMultipleAccountsInfo(keys);
  if (!infos[0] || !infos[1]) return null;

  const status = r.u8(155); // Open, Locked, Settled, Void
  const outcome = r.u8(156); // None, A, B, Draw
  const expo = r.i32(127);
  const scale = Math.pow(10, expo);
  const startRaw = r.i64(111);
  const endRaw = r.i64(119);

  let winner: Winner = null;
  if (status === 3) winner = "VOID";
  else if (status === 2) winner = outcome === 1 ? "A" : outcome === 2 ? "B" : "DRAW";

  let position: RoundView["position"] = null;
  const posInfo = user ? infos[2] : null;
  if (posInfo) {
    const pr = reader(posInfo.data);
    position = { side: pr.u8(72) === 1 ? "A" : "B", amount: pr.u64(73), claimed: pr.u8(81) === 1 };
  }

  return {
    id,
    market: MARKETS[r.u8(16)] ?? "BTC/USD",
    durationSec: r.i64(17),
    startTs: r.i64(29),
    endTs: r.i64(37),
    status: (["OPEN", "LIVE", "SETTLED", "VOID"] as const)[status] ?? "OPEN",
    winner,
    startPrice: startRaw ? startRaw * scale : null,
    endPrice: endRaw ? endRaw * scale : null,
    poolA: r.u64(131),
    poolB: r.u64(139),
    agentA: decodeAgent(infos[0].data, r.u8(45), r.bytes(47, 32)),
    agentB: decodeAgent(infos[1].data, r.u8(46), r.bytes(79, 32)),
    position,
  };
}

async function send(connection: Connection, wallet: WalletContextState, ix: TransactionInstruction) {
  if (!wallet.publicKey) throw new Error("Connect a wallet first.");
  const bh = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: wallet.publicKey, ...bh }).add(ix);
  const signature = await wallet.sendTransaction(tx, connection);
  await connection.confirmTransaction({ signature, ...bh }, "confirmed");
  return signature;
}

export async function sendStake(
  connection: Connection,
  wallet: WalletContextState,
  roundId: number,
  side: "A" | "B",
  amountBaseUnits: number,
): Promise<string> {
  const user = wallet.publicKey;
  if (!user) throw new Error("Connect a wallet first.");
  const mint = new PublicKey(MINT as string);
  const p = pdas(roundId);
  const userToken = ata(user, mint);
  if (!(await connection.getAccountInfo(userToken))) throw new Error("This wallet has no USDC token account.");

  const ix = new TransactionInstruction({
    programId: p.program,
    keys: [
      { pubkey: p.config, isSigner: false, isWritable: false },
      { pubkey: p.round as PublicKey, isSigner: false, isWritable: true },
      { pubkey: p.vault as PublicKey, isSigner: false, isWritable: true },
      { pubkey: p.position(user) as PublicKey, isSigner: false, isWritable: true },
      { pubkey: userToken, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: user, isSigner: true, isWritable: true },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([DISC_STAKE, Uint8Array.from([side === "A" ? 1 : 2]), le(amountBaseUnits, 8)]),
  });
  return send(connection, wallet, ix);
}

export async function sendClaim(
  connection: Connection,
  wallet: WalletContextState,
  roundId: number,
): Promise<string> {
  const user = wallet.publicKey;
  if (!user) throw new Error("Connect a wallet first.");
  const p = pdas(roundId);
  const ix = new TransactionInstruction({
    programId: p.program,
    keys: [
      { pubkey: p.round as PublicKey, isSigner: false, isWritable: false },
      { pubkey: p.vault as PublicKey, isSigner: false, isWritable: true },
      { pubkey: p.position(user) as PublicKey, isSigner: false, isWritable: true },
      { pubkey: ata(user, new PublicKey(MINT as string)), isSigner: false, isWritable: true },
      { pubkey: user, isSigner: true, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(DISC_CLAIM),
  });
  return send(connection, wallet, ix);
}

export function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
