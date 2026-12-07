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
import { HermesClient } from "@pythnetwork/hermes-client";
import { PythSolanaReceiver } from "@pythnetwork/pyth-solana-receiver";
import { Wallet } from "@coral-xyz/anchor";

// Rounds keeper. Every few seconds it looks at the newest rounds and, once their time has come:
//   Open round past lock_ts    -> lock_round   (Pyth start price)
//   Locked round past end_ts   -> settle_round (Pyth end price, fees, Elo)
//   round past its grace period -> refund_stale
// Anyone can send these instructions; the keeper only needs a funded wallet for fees and rent.
// Env: ARENACALL_PROGRAM_ID, KEEPER_KEYPAIR (path). Optional: RPC_URL, HERMES_URL, KEEPER_POLL_MS,
// KEEPER_LOOKBACK (how many recent rounds to watch). Use --once for a single pass.

const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const MIN_AGE_SECS = 3; // wait a few seconds past lock_ts / end_ts so Hermes has a newer update

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

const programId = new PublicKey(need("ARENACALL_PROGRAM_ID"));
const connection = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
const keeper = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(readFileSync(need("KEEPER_KEYPAIR").replace(/^~/, homedir()), "utf8"))),
);
const hermes = new HermesClient(process.env.HERMES_URL ?? "https://hermes.pyth.network");
const receiver = new PythSolanaReceiver({ connection, wallet: new Wallet(keeper) });

const disc = (ix: string) => createHash("sha256").update(`global:${ix}`).digest().subarray(0, 8);
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const pda = (...seeds: Uint8Array[]) => PublicKey.findProgramAddressSync(seeds, programId)[0];
const ata = (owner: PublicKey, mint: PublicKey) =>
  PublicKey.findProgramAddressSync([owner.toBytes(), TOKEN_PROGRAM.toBytes(), mint.toBytes()], ATA_PROGRAM)[0];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ ts: new Date().toISOString(), ...o }));

// Account layouts mirror programs/arenacall/src/lib.rs (8 byte discriminator first).
function decodeConfig(d: Buffer) {
  return {
    usdcMint: new PublicKey(d.subarray(40, 72)),
    treasury: new PublicKey(d.subarray(72, 104)),
    feeds: [0, 1, 2].map((i) => "0x" + d.subarray(104 + 32 * i, 136 + 32 * i).toString("hex")),
    windowSecs: Number(d.readBigInt64LE(202)),
    graceSecs: Number(d.readBigInt64LE(210)),
    nextRoundId: Number(d.readBigUInt64LE(226)),
  };
}
function decodeRound(d: Buffer) {
  return {
    id: Number(d.readBigUInt64LE(8)),
    market: d[16],
    agentA: d.readUInt16LE(25),
    agentB: d.readUInt16LE(27),
    lockTs: Number(d.readBigInt64LE(29)),
    endTs: Number(d.readBigInt64LE(37)),
    callA: d[45],
    callB: d[46],
    startPrice: Number(d.readBigInt64LE(111)),
    status: d[155], // 0 Open, 1 Locked, 2 Settled, 3 Void
  };
}
type Cfg = ReturnType<typeof decodeConfig>;
type Round = ReturnType<typeof decodeRound>;

async function chainNow(): Promise<number> {
  const t = await connection.getBlockTime(await connection.getSlot("confirmed"));
  return t ?? Math.floor(Date.now() / 1000);
}

/** A Hermes update for `feed` published inside [target, target + window], as base64 update data. */
async function priceUpdateAt(feed: string, target: number, window: number) {
  for (const offset of [1, 3, 6]) {
    if (offset >= window) break;
    const res = await hermes.getPriceUpdatesAtTimestamp(target + offset, [feed], { encoding: "base64", parsed: true });
    const p = res.parsed?.[0]?.price;
    if (p && p.publish_time >= target && p.publish_time <= target + window) {
      return { data: res.binary.data, price: Number(p.price) };
    }
  }
  throw new Error(`no Hermes update for ${feed} inside the price window after ${target}`);
}

/** Posts the price update, runs the consumer instructions against it in the same bundle, then closes it. */
async function sendWithPrice(
  data: string[],
  feed: string,
  build: (priceAccount: PublicKey) => TransactionInstruction[],
) {
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true });
  await builder.addPostPriceUpdates(data);
  await builder.addPriceConsumerInstructions(async (getPriceUpdateAccount: (priceFeedId: string) => PublicKey) =>
    build(getPriceUpdateAccount(feed)).map((instruction) => ({ instruction, signers: [] })),
  );
  const txs = await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000 });
  await receiver.provider.sendAll(txs, { skipPreflight: true });
}

async function refundStale(config: PublicKey, round: PublicKey) {
  const ix = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: config, isSigner: false, isWritable: false },
      { pubkey: round, isSigner: false, isWritable: true },
    ],
    data: Buffer.from(disc("refund_stale")),
  });
  return sendAndConfirmTransaction(connection, new Transaction().add(ix), [keeper], { commitment: "confirmed" });
}

async function lockRound(cfg: Cfg, r: Round, config: PublicKey, round: PublicKey) {
  const feed = cfg.feeds[r.market];
  const { data } = await priceUpdateAt(feed, r.lockTs, cfg.windowSecs);
  await sendWithPrice(data, feed, (priceUpdate) => [
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: config, isSigner: false, isWritable: false },
        { pubkey: round, isSigner: false, isWritable: true },
        { pubkey: priceUpdate, isSigner: false, isWritable: false },
      ],
      data: Buffer.from(disc("lock_round")),
    }),
  ]);
}

async function settleRound(cfg: Cfg, r: Round, config: PublicKey, round: PublicKey) {
  const feed = cfg.feeds[r.market];
  const { data, price } = await priceUpdateAt(feed, r.endTs, cfg.windowSecs);

  // settle_round pays the winning agent's creator, so the keeper has to name that creator's token account.
  // Mirror the program: higher end price means UP wins, equal is a draw (creator account is not used then).
  const agentA = pda(Buffer.from("agent"), u16(r.agentA));
  const agentB = pda(Buffer.from("agent"), u16(r.agentB));
  const [a, b] = await connection.getMultipleAccountsInfo([agentA, agentB]);
  if (!a || !b) throw new Error("agent accounts not found");
  const winningCall = price > r.startPrice ? 1 : 2;
  const winnerData = price === r.startPrice || r.callA === winningCall ? a.data : b.data;
  const creator = new PublicKey(winnerData.subarray(43, 75));
  const creatorToken = ata(creator, cfg.usdcMint);

  const createAta = new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: keeper.publicKey, isSigner: true, isWritable: true },
      { pubkey: creatorToken, isSigner: false, isWritable: true },
      { pubkey: creator, isSigner: false, isWritable: false },
      { pubkey: cfg.usdcMint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]), // CreateIdempotent
  });
  await sendWithPrice(data, feed, (priceUpdate) => [
    createAta,
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: config, isSigner: false, isWritable: false },
        { pubkey: round, isSigner: false, isWritable: true },
        { pubkey: pda(Buffer.from("vault"), round.toBytes()), isSigner: false, isWritable: true },
        { pubkey: agentA, isSigner: false, isWritable: true },
        { pubkey: agentB, isSigner: false, isWritable: true },
        { pubkey: priceUpdate, isSigner: false, isWritable: false },
        { pubkey: cfg.treasury, isSigner: false, isWritable: true },
        { pubkey: creatorToken, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      ],
      data: Buffer.from(disc("settle_round")),
    }),
  ]);
}

const failures = new Map<number, number>();

async function tick() {
  const config = pda(Buffer.from("config"));
  const cfgInfo = await connection.getAccountInfo(config);
  if (!cfgInfo || !cfgInfo.owner.equals(programId)) throw new Error("config account not found, run scripts/init-devnet.ts first");
  const cfg = decodeConfig(cfgInfo.data);
  const lookback = Number(process.env.KEEPER_LOOKBACK ?? 20);
  const ids: number[] = [];
  for (let id = Math.max(0, cfg.nextRoundId - lookback); id < cfg.nextRoundId; id++) ids.push(id);
  if (ids.length === 0) return;

  const keys = ids.map((id) => pda(Buffer.from("round"), u64(id)));
  const infos = await connection.getMultipleAccountsInfo(keys);
  const now = await chainNow();

  for (let i = 0; i < ids.length; i++) {
    const info = infos[i];
    if (!info) continue;
    const r = decodeRound(info.data);
    if (r.status > 1) continue; // already settled or void
    const deadline = r.status === 0 ? r.lockTs : r.endTs;
    if (now < deadline + MIN_AGE_SECS) continue;
    if ((failures.get(r.id) ?? 0) >= 5 && now <= deadline + cfg.graceSecs) continue; // stop retrying, wait for refund_stale

    try {
      if (now > deadline + cfg.graceSecs) {
        const sig = await refundStale(config, keys[i]);
        log({ round: r.id, action: "refund_stale", sig });
      } else if (r.status === 0) {
        await lockRound(cfg, r, config, keys[i]);
        log({ round: r.id, action: "lock_round" });
      } else {
        await settleRound(cfg, r, config, keys[i]);
        log({ round: r.id, action: "settle_round" });
      }
      failures.delete(r.id);
    } catch (e) {
      failures.set(r.id, (failures.get(r.id) ?? 0) + 1);
      log({ round: r.id, error: e instanceof Error ? e.message : String(e), attempts: failures.get(r.id) });
    }
  }
}

const once = process.argv.includes("--once");
const pollMs = Number(process.env.KEEPER_POLL_MS ?? 5000);
log({ keeper: keeper.publicKey.toBase58(), program: programId.toBase58(), once });
for (;;) {
  try {
    await tick();
  } catch (e) {
    log({ error: e instanceof Error ? e.message : String(e) });
  }
  if (once) break;
  await sleep(pollMs);
}
