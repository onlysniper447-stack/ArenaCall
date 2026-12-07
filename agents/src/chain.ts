import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import type { Call } from "./agents.js";
import type { Market } from "./candles.js";

// Creates a round and posts both agent calls to the arenacall program in one transaction.
// Instruction data is encoded by hand (Anchor discriminator + borsh), so no IDL is needed.
// Env: ARENACALL_PROGRAM_ID, KEEPER_KEYPAIR (path), optional RPC_URL. The USDC mint is read from the config account.

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const MARKET_INDEX: Record<string, number> = { BTC: 0, ETH: 1, SOL: 2 };
// Config layout after the 8 byte discriminator: authority, usdc_mint, treasury (pubkeys), 3 feed ids,
// max_move_bps (u16), price_window_secs, grace_secs, min_stake (8 bytes each), then next_round_id.
const CONFIG_USDC_MINT = 8 + 32;
const CONFIG_NEXT_ROUND_ID = 8 + 3 * 32 + 3 * 32 + 2 + 8 + 8 + 8;

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

const disc = (ix: string) => createHash("sha256").update(`global:${ix}`).digest().subarray(0, 8);
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
const i64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };

function loadKeeper(): Keypair {
  const path = need("KEEPER_KEYPAIR").replace(/^~/, homedir());
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

export interface SideCall { agentId: number; call: Call; reasonHashHex: string }

export async function postRound(opts: {
  market: Market;
  durationSecs: number;
  lockInSecs: number;
  a: SideCall;
  b: SideCall;
}): Promise<{ roundId: number; signature: string }> {
  const connection = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
  const programId = new PublicKey(need("ARENACALL_PROGRAM_ID"));
  const keeper = loadKeeper();
  const pda = (...seeds: Uint8Array[]) => PublicKey.findProgramAddressSync(seeds, programId)[0];

  const config = pda(Buffer.from("config"));
  const info = await connection.getAccountInfo(config);
  if (!info || !info.owner.equals(programId)) {
    throw new Error("config account not found, run scripts/init-devnet.ts first");
  }
  const mint = new PublicKey(info.data.subarray(CONFIG_USDC_MINT, CONFIG_USDC_MINT + 32));
  const roundId = info.data.readBigUInt64LE(CONFIG_NEXT_ROUND_ID);

  const round = pda(Buffer.from("round"), u64(roundId));
  const vault = pda(Buffer.from("vault"), round.toBytes());
  const agentA = pda(Buffer.from("agent"), u16(opts.a.agentId));
  const agentB = pda(Buffer.from("agent"), u16(opts.b.agentId));
  const market = MARKET_INDEX[opts.market];
  if (market === undefined) throw new Error(`unknown market ${opts.market}`);

  const createRound = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: config, isSigner: false, isWritable: true },
      { pubkey: round, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: agentA, isSigner: false, isWritable: false },
      { pubkey: agentB, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: keeper.publicKey, isSigner: true, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([disc("create_round"), Buffer.from([market]), i64(opts.durationSecs), i64(opts.lockInSecs)]),
  });

  const postCall = (side: 1 | 2, agent: PublicKey, c: SideCall) =>
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: config, isSigner: false, isWritable: false },
        { pubkey: round, isSigner: false, isWritable: true },
        { pubkey: agent, isSigner: false, isWritable: false },
        { pubkey: keeper.publicKey, isSigner: true, isWritable: false },
      ],
      data: Buffer.concat([
        disc("post_call"),
        Buffer.from([side, c.call === "UP" ? 1 : 2]),
        Buffer.from(c.reasonHashHex, "hex"),
      ]),
    });

  const tx = new Transaction().add(createRound, postCall(1, agentA, opts.a), postCall(2, agentB, opts.b));
  const signature = await sendAndConfirmTransaction(connection, tx, [keeper], { commitment: "confirmed" });
  return { roundId: Number(roundId), signature };
}
