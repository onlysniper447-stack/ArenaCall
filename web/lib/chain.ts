// Hand-rolled client for the ArenaCall program, so the web app needs no IDL file or new packages.
// Account layouts and instruction discriminators mirror programs/arenacall/src/lib.rs.
// Set NEXT_PUBLIC_ARENACALL_PROGRAM_ID to switch the app from mock preview to the deployed program.
import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import type { AgentView, Call, RoundView, RoundStatus, Winner } from "@/lib/mock";

function parseId(s: string): PublicKey | null {
  try {
    return s ? new PublicKey(s) : null;
  } catch {
    return null;
  }
}
const PID = parseId(process.env.NEXT_PUBLIC_ARENACALL_PROGRAM_ID ?? "");
export const CHAIN_ENABLED = PID !== null;
export const PROGRAM_ID = PID ?? PublicKey.default;

const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

// sha256("global:<name>")[..8] and sha256("account:<Name>")[..8]
const IX_STAKE = [206, 176, 202, 18, 200, 209, 179, 108];
const IX_CLAIM = [62, 198, 214, 193, 213, 159, 108, 210];
const ACC_CONFIG = [155, 12, 170, 224, 30, 250, 204, 130];
const ACC_AGENT = [47, 166, 112, 147, 155, 197, 86, 7];
const ACC_ROUND = [87, 127, 165, 51, 73, 78, 116, 174];
const ACC_POSITION = [170, 188, 143, 228, 122, 64, 247, 208];

const enc = new TextEncoder();
function u16le(n: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, true);
  return b;
}
function u64le(n: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
  return b;
}

export const configPda = () => PublicKey.findProgramAddressSync([enc.encode("config")], PROGRAM_ID)[0];
export const agentPda = (id: number) =>
  PublicKey.findProgramAddressSync([enc.encode("agent"), u16le(id)], PROGRAM_ID)[0];
export const roundPda = (id: number) =>
  PublicKey.findProgramAddressSync([enc.encode("round"), u64le(id)], PROGRAM_ID)[0];
export const vaultPda = (round: PublicKey) =>
  PublicKey.findProgramAddressSync([enc.encode("vault"), round.toBytes()], PROGRAM_ID)[0];
export const positionPda = (round: PublicKey, user: PublicKey) =>
  PublicKey.findProgramAddressSync(
    [enc.encode("position"), round.toBytes(), user.toBytes()],
    PROGRAM_ID,
  )[0];
export const ataAddress = (owner: PublicKey, mint: PublicKey) =>
  PublicKey.findProgramAddressSync(
    [owner.toBytes(), TOKEN_PROGRAM.toBytes(), mint.toBytes()],
    ATA_PROGRAM,
  )[0];

class Reader {
  o = 8; // skip the 8-byte account discriminator
  private dv: DataView;
  constructor(private data: Uint8Array, disc: number[]) {
    for (let i = 0; i < 8; i++) {
      if (data[i] !== disc[i]) throw new Error("Unexpected account type");
    }
    this.dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  u8() { return this.dv.getUint8(this.o++); }
  u16() { const v = this.dv.getUint16(this.o, true); this.o += 2; return v; }
  u32() { const v = this.dv.getUint32(this.o, true); this.o += 4; return v; }
  i32() { const v = this.dv.getInt32(this.o, true); this.o += 4; return v; }
  u64() { const v = Number(this.dv.getBigUint64(this.o, true)); this.o += 8; return v; }
  i64() { const v = Number(this.dv.getBigInt64(this.o, true)); this.o += 8; return v; }
  bytes(n: number) { const v = this.data.slice(this.o, this.o + n); this.o += n; return v; }
  pubkey() { return new PublicKey(this.bytes(32)); }
}

export interface ConfigAcct { usdcMint: PublicKey; minStake: number; nextRoundId: number }
function decodeConfig(d: Uint8Array): ConfigAcct {
  const r = new Reader(d, ACC_CONFIG);
  r.pubkey(); // authority
  const usdcMint = r.pubkey();
  r.pubkey(); // treasury
  r.bytes(96); // feeds
  r.u16(); // max_move_bps
  r.i64(); // price_window_secs
  r.i64(); // grace_secs
  const minStake = r.u64();
  const nextRoundId = r.u64();
  return { usdcMint, minStake, nextRoundId };
}

interface AgentAcct { id: number; name: string; style: number; wins: number; losses: number; draws: number; elo: number }
function decodeAgent(d: Uint8Array): AgentAcct {
  const r = new Reader(d, ACC_AGENT);
  const id = r.u16();
  const nameBytes = r.bytes(32);
  const style = r.u8();
  r.pubkey(); // creator
  const wins = r.u32();
  const losses = r.u32();
  const draws = r.u32();
  const elo = r.u32();
  const end = nameBytes.indexOf(0);
  const name = new TextDecoder().decode(end >= 0 ? nameBytes.slice(0, end) : nameBytes);
  return { id, name, style, wins, losses, draws, elo };
}

interface RoundAcct {
  id: number; market: number; durationSecs: number; agentA: number; agentB: number;
  lockTs: number; endTs: number; callA: number; callB: number; hashA: Uint8Array; hashB: Uint8Array;
  startPrice: number; endPrice: number; expo: number; poolA: number; poolB: number;
  status: number; outcome: number;
}
function decodeRound(d: Uint8Array): RoundAcct {
  const r = new Reader(d, ACC_ROUND);
  const id = r.u64();
  const market = r.u8();
  const durationSecs = r.i64();
  const agentA = r.u16();
  const agentB = r.u16();
  const lockTs = r.i64();
  const endTs = r.i64();
  const callA = r.u8();
  const callB = r.u8();
  const hashA = r.bytes(32);
  const hashB = r.bytes(32);
  const startPrice = r.i64();
  const endPrice = r.i64();
  const expo = r.i32();
  const poolA = r.u64();
  const poolB = r.u64();
  r.u64(); // winner_pot
  const status = r.u8(); // 0 Open, 1 Locked, 2 Settled, 3 Void
  const outcome = r.u8(); // 0 None, 1 A, 2 B, 3 Draw
  return { id, market, durationSecs, agentA, agentB, lockTs, endTs, callA, callB, hashA, hashB, startPrice, endPrice, expo, poolA, poolB, status, outcome };
}

interface PositionAcct { side: number; amount: number; claimed: boolean }
function decodePosition(d: Uint8Array): PositionAcct {
  const r = new Reader(d, ACC_POSITION);
  r.pubkey(); // round
  r.pubkey(); // user
  const side = r.u8();
  const amount = r.u64();
  const claimed = r.u8() === 1;
  return { side, amount, claimed };
}

async function readConfig(connection: Connection): Promise<ConfigAcct> {
  const info = await connection.getAccountInfo(configPda());
  if (!info) throw new Error("The program is not initialised on this cluster (no config account).");
  return decodeConfig(info.data);
}

const MARKETS = ["BTC/USD", "ETH/USD", "SOL/USD"];
const STYLES = ["Follows momentum", "Fades the last move", "RSI and seeded coin"];
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const shortHash = (b: Uint8Array) => {
  const h = hex(b);
  return `${h.slice(0, 4)}…${h.slice(-4)}`;
};
const toCall = (c: number): Call => (c === 1 ? "UP" : c === 2 ? "DOWN" : null);

function agentView(a: AgentAcct, call: number, hash: Uint8Array): AgentView {
  return {
    id: a.id,
    name: a.name || `Agent ${a.id}`,
    style: STYLES[a.style] ?? "Custom",
    elo: a.elo,
    wins: a.wins,
    losses: a.losses,
    draws: a.draws,
    call: toCall(call),
    reason: "The written reason is in the public calls log. Only its hash is stored on-chain.",
    reasonHash: shortHash(hash),
  };
}

export interface LiveRound { roundId: number; view: RoundView }

/** Reads the newest round, both agents, and (if a wallet is connected) the user's position. */
export async function fetchLatestRound(
  connection: Connection,
  user: PublicKey | null,
): Promise<LiveRound | null> {
  const cfg = await readConfig(connection);
  if (cfg.nextRoundId === 0) return null;
  const roundId = cfg.nextRoundId - 1;
  const roundKey = roundPda(roundId);
  const rInfo = await connection.getAccountInfo(roundKey);
  if (!rInfo) throw new Error(`Round ${roundId} not found.`);
  const r = decodeRound(rInfo.data);

  const keys = [agentPda(r.agentA), agentPda(r.agentB)];
  if (user) keys.push(positionPda(roundKey, user));
  const infos = await connection.getMultipleAccountsInfo(keys);
  if (!infos[0] || !infos[1]) throw new Error("Agent accounts not found.");
  const a = decodeAgent(infos[0].data);
  const b = decodeAgent(infos[1].data);
  const posInfo = user ? infos[2] : null;
  const pos = posInfo ? decodePosition(posInfo.data) : null;

  const now = Math.floor(Date.now() / 1000);
  let status: RoundStatus;
  let winner: Winner = null;
  if (r.status === 0) status = now < r.lockTs ? "OPEN" : "LIVE";
  else if (r.status === 1) status = "LIVE";
  else if (r.status === 2) {
    status = "SETTLED";
    winner = r.outcome === 1 ? "A" : r.outcome === 2 ? "B" : "DRAW";
  } else {
    status = "VOID";
    winner = "VOID";
  }
  const scale = Math.pow(10, r.expo);
  const view: RoundView = {
    id: r.id,
    market: MARKETS[r.market] ?? "BTC/USD",
    durationSec: r.durationSecs,
    startTs: r.lockTs,
    endTs: r.endTs,
    status,
    winner,
    startPrice: r.status >= 1 && r.startPrice > 0 ? r.startPrice * scale : null,
    endPrice: r.status === 2 && r.endPrice > 0 ? r.endPrice * scale : null,
    poolA: r.poolA,
    poolB: r.poolB,
    agentA: agentView(a, r.callA, r.hashA),
    agentB: agentView(b, r.callB, r.hashB),
    position: pos && pos.side > 0 ? { side: pos.side === 1 ? "A" : "B", amount: pos.amount, claimed: pos.claimed } : null,
  };
  return { roundId, view };
}

export interface Sender {
  publicKey: PublicKey;
  sendTransaction: (tx: Transaction, connection: Connection) => Promise<string>;
}

async function submit(connection: Connection, w: Sender, ix: TransactionInstruction): Promise<string> {
  const tx = new Transaction().add(ix);
  tx.feePayer = w.publicKey;
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  const signature = await w.sendTransaction(tx, connection);
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  return signature;
}

/** stake(side, amount): USDC from the wallet's associated token account into the round vault. */
export async function sendStake(
  connection: Connection,
  w: Sender,
  roundId: number,
  side: "A" | "B",
  amountBase: number,
): Promise<string> {
  const cfg = await readConfig(connection);
  if (amountBase < cfg.minStake) {
    throw new Error(`Minimum stake is ${(cfg.minStake / 1e6).toFixed(2)} USDC.`);
  }
  const userToken = ataAddress(w.publicKey, cfg.usdcMint);
  if (!(await connection.getAccountInfo(userToken))) {
    throw new Error("This wallet has no token account for the round's USDC mint. Get test USDC first.");
  }
  const round = roundPda(roundId);
  const data = new Uint8Array(8 + 1 + 8);
  data.set(IX_STAKE, 0);
  data[8] = side === "A" ? 1 : 2;
  data.set(u64le(amountBase), 9);
  const ix = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: configPda(), isSigner: false, isWritable: false },
      { pubkey: round, isSigner: false, isWritable: true },
      { pubkey: vaultPda(round), isSigner: false, isWritable: true },
      { pubkey: positionPda(round, w.publicKey), isSigner: false, isWritable: true },
      { pubkey: userToken, isSigner: false, isWritable: true },
      { pubkey: cfg.usdcMint, isSigner: false, isWritable: false },
      { pubkey: w.publicKey, isSigner: true, isWritable: true },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(data),
  });
  return submit(connection, w, ix);
}

/** claim(): winner payout or refund from the vault into the wallet's token account. */
export async function sendClaim(connection: Connection, w: Sender, roundId: number): Promise<string> {
  const cfg = await readConfig(connection);
  const userToken = ataAddress(w.publicKey, cfg.usdcMint);
  if (!(await connection.getAccountInfo(userToken))) {
    throw new Error("This wallet has no token account for the round's USDC mint.");
  }
  const round = roundPda(roundId);
  const ix = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: round, isSigner: false, isWritable: false },
      { pubkey: vaultPda(round), isSigner: false, isWritable: true },
      { pubkey: positionPda(round, w.publicKey), isSigner: false, isWritable: true },
      { pubkey: userToken, isSigner: false, isWritable: true },
      { pubkey: w.publicKey, isSigner: true, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(Uint8Array.from(IX_CLAIM)),
  });
  return submit(connection, w, ix);
}

export function explainError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/reject|denied|cancel/i.test(msg)) return "Transaction cancelled in the wallet.";
  return msg.length > 160 ? `${msg.slice(0, 160)}…` : msg;
}
