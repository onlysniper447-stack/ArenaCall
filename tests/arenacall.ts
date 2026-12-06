// On-chain tests for stake, settle, refund and claim.
// They run in-process with solana-bankrun, so no validator and no network are needed.
// Pyth price accounts are faked (PriceUpdateV2 layout, owned by the Pyth receiver program) so the
// program's real price checks run against prices and publish times the test controls.
// Needs: `anchor build` first (target/deploy/arenacall.so and target/idl/arenacall.json).
import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { BankrunProvider } from "anchor-bankrun";
import { start, Clock, ProgramTestContext } from "solana-bankrun";
import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { AccountLayout, MintLayout, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { assert } from "chai";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

const U = 1_000_000; // 1 USDC in base units
const idl = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../target/idl/arenacall.json"), "utf8"));
const programId = new PublicKey(idl.address);

const PYTH_RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
const PU_DISC = createHash("sha256").update("account:PriceUpdateV2").digest().subarray(0, 8);
const FEEDS = [1, 2, 3].map((n) => Buffer.alloc(32, n)); // BTC, ETH, SOL stand-ins
const PRICE_ACCT = Keypair.generate().publicKey;

// Prices use exponent -8.
const START = 6_700_000_000_000; // 67,000.00
const UP_1PCT = 6_767_000_000_000;
const DOWN_1PCT = 6_633_000_000_000;
const UP_10PCT = 7_370_000_000_000; // beyond max_move_bps (5%)

const CALL_UP = 1;
const CALL_DOWN = 2;

function priceUpdateData(feed: Buffer, price: bigint, conf: bigint, expo: number, publishTime: bigint): Buffer {
  const d = Buffer.alloc(134);
  PU_DISC.copy(d, 0);
  // 8..40 write_authority (zeros), 40 verification level
  d.writeUInt8(1, 40); // VerificationLevel::Full
  let o = 41;
  feed.copy(d, o); o += 32;
  d.writeBigInt64LE(price, o); o += 8;
  d.writeBigUInt64LE(conf, o); o += 8;
  d.writeInt32LE(expo, o); o += 4;
  d.writeBigInt64LE(publishTime, o); o += 8;
  d.writeBigInt64LE(publishTime - BigInt(1), o); o += 8; // prev_publish_time
  d.writeBigInt64LE(price, o); o += 8; // ema_price
  d.writeBigUInt64LE(conf, o); o += 8; // ema_conf
  d.writeBigUInt64LE(BigInt(1), o); // posted_slot
  return d;
}

async function fails(p: Promise<unknown>, needle: string) {
  try {
    await p;
  } catch (e: any) {
    const text = [String(e?.message ?? e), ...(e?.logs ?? []), ...(e?.transactionLogs ?? [])].join("\n");
    assert.include(text, needle);
    return;
  }
  assert.fail(`expected a failure containing: ${needle}`);
}

describe("arenacall", () => {
  let context: ProgramTestContext;
  let provider: BankrunProvider;
  let program: Program<any>;
  let payer: Keypair;

  const mint = Keypair.generate().publicKey;
  const treasury = Keypair.generate().publicKey;
  const c1 = Keypair.generate(); // creator of agent 0
  const c2 = Keypair.generate(); // creator of agent 1
  const c1Token = Keypair.generate().publicKey;
  const c2Token = Keypair.generate().publicKey;
  const u1 = Keypair.generate();
  const u2 = Keypair.generate();
  const u1Token = Keypair.generate().publicKey;
  const u2Token = Keypair.generate().publicKey;

  const pda = (seeds: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(seeds, programId)[0];
  const le16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const le64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const configPda = () => pda([Buffer.from("config")]);
  const agentPda = (id: number) => pda([Buffer.from("agent"), le16(id)]);
  const roundPda = (id: number) => pda([Buffer.from("round"), le64(id)]);
  const vaultPda = (round: PublicKey) => pda([Buffer.from("vault"), round.toBuffer()]);
  const positionPda = (round: PublicKey, user: PublicKey) =>
    pda([Buffer.from("position"), round.toBuffer(), user.toBuffer()]);

  let uniqueCounter = 0;
  const uniq = () => ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 + ++uniqueCounter });

  function putSol(addr: PublicKey, sol: number) {
    context.setAccount(addr, {
      lamports: sol * 1_000_000_000,
      data: new Uint8Array(),
      owner: SystemProgram.programId,
      executable: false,
    });
  }
  function putMint() {
    const data = Buffer.alloc(MintLayout.span);
    MintLayout.encode(
      {
        mintAuthorityOption: 1,
        mintAuthority: payer.publicKey,
        supply: BigInt(0),
        decimals: 6,
        isInitialized: true,
        freezeAuthorityOption: 0,
        freezeAuthority: PublicKey.default,
      },
      data,
    );
    context.setAccount(mint, { lamports: 10_000_000, data, owner: TOKEN_PROGRAM_ID, executable: false });
  }
  function putToken(addr: PublicKey, owner: PublicKey, amount: number) {
    const data = Buffer.alloc(AccountLayout.span);
    AccountLayout.encode(
      {
        mint,
        owner,
        amount: BigInt(amount),
        delegateOption: 0,
        delegate: PublicKey.default,
        state: 1,
        isNativeOption: 0,
        isNative: BigInt(0),
        delegatedAmount: BigInt(0),
        closeAuthorityOption: 0,
        closeAuthority: PublicKey.default,
      },
      data,
    );
    context.setAccount(addr, { lamports: 10_000_000, data, owner: TOKEN_PROGRAM_ID, executable: false });
  }
  async function bal(addr: PublicKey): Promise<number> {
    const acc = await context.banksClient.getAccount(addr);
    return Number(AccountLayout.decode(Buffer.from(acc!.data)).amount);
  }
  async function warpTo(ts: number) {
    const c = await context.banksClient.getClock();
    context.setClock(new Clock(c.slot, c.epochStartTimestamp, c.epoch, c.leaderScheduleEpoch, BigInt(ts)));
  }
  function setPrice(price: number, publishTime: number) {
    context.setAccount(PRICE_ACCT, {
      lamports: 10_000_000,
      data: priceUpdateData(FEEDS[0], BigInt(price), BigInt(1_000_000), -8, BigInt(publishTime)),
      owner: PYTH_RECEIVER,
      executable: false,
    });
  }
  const statusOf = (r: any) => Object.keys(r.status)[0];
  const outcomeOf = (r: any) => Object.keys(r.outcome)[0];

  type R = { id: number; round: PublicKey; vault: PublicKey };

  async function newRound(callA: number | null, callB: number | null): Promise<R> {
    const cfg = await program.account.config.fetch(configPda());
    const id = (cfg.nextRoundId as BN).toNumber();
    const round = roundPda(id);
    const vault = vaultPda(round);
    await program.methods
      .createRound(0, new BN(300), new BN(120))
      .accountsPartial({
        config: configPda(),
        round,
        vault,
        agentA: agentPda(0),
        agentB: agentPda(1),
        usdcMint: mint,
        authority: payer.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    const hash = (s: string) => Array.from(createHash("sha256").update(s).digest());
    if (callA) await postCall(round, 1, 0, callA, hash(`reason a ${id}`));
    if (callB) await postCall(round, 2, 1, callB, hash(`reason b ${id}`));
    return { id, round, vault };
  }
  async function postCall(round: PublicKey, side: number, agentId: number, call: number, hash: number[]) {
    await program.methods
      .postCall(side, call, hash)
      .accountsPartial({ config: configPda(), round, agent: agentPda(agentId), signer: payer.publicKey })
      .rpc();
  }
  function stake(user: Keypair, userToken: PublicKey, r: R, side: number, amount: number) {
    return program.methods
      .stake(side, new BN(amount))
      .accountsPartial({
        config: configPda(),
        round: r.round,
        vault: r.vault,
        position: positionPda(r.round, user.publicKey),
        userToken,
        usdcMint: mint,
        user: user.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([user])
      .rpc();
  }
  async function lockAt(r: R, price: number) {
    const rd = await program.account.round.fetch(r.round);
    const lockTs = (rd.lockTs as BN).toNumber();
    await warpTo(lockTs + 10);
    setPrice(price, lockTs + 5);
    await program.methods
      .lockRound()
      .accountsPartial({ config: configPda(), round: r.round, priceUpdate: PRICE_ACCT })
      .rpc();
  }
  function settleCall(r: R, creatorToken: PublicKey) {
    return program.methods
      .settleRound()
      .accountsPartial({
        config: configPda(),
        round: r.round,
        vault: r.vault,
        agentA: agentPda(0),
        agentB: agentPda(1),
        priceUpdate: PRICE_ACCT,
        treasury,
        creatorToken,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }
  async function settleAt(r: R, price: number, creatorToken: PublicKey) {
    const rd = await program.account.round.fetch(r.round);
    const endTs = (rd.endTs as BN).toNumber();
    await warpTo(endTs + 10);
    setPrice(price, endTs + 5);
    await settleCall(r, creatorToken);
  }
  function claim(user: Keypair, userToken: PublicKey, r: R, extra: boolean = false) {
    let b = program.methods.claim().accountsPartial({
      round: r.round,
      vault: r.vault,
      position: positionPda(r.round, user.publicKey),
      userToken,
      user: user.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
    });
    // identical transactions are rejected as already processed, so repeats get a unique instruction
    if (extra) b = b.preInstructions([uniq()]);
    return b.signers([user]).rpc();
  }

  before(async () => {
    process.env.SBF_OUT_DIR = path.resolve(__dirname, "../target/deploy");
    process.env.BPF_OUT_DIR = process.env.SBF_OUT_DIR;
    context = await start([{ name: "arenacall", programId }], []);
    provider = new BankrunProvider(context);
    anchor.setProvider(provider);
    program = new Program(idl, provider);
    payer = context.payer;

    putMint();
    putToken(treasury, payer.publicKey, 0);
    putToken(c1Token, c1.publicKey, 0);
    putToken(c2Token, c2.publicKey, 0);
    putToken(u1Token, u1.publicKey, 1000 * U);
    putToken(u2Token, u2.publicKey, 1000 * U);
    for (const k of [c1, c2, u1, u2]) putSol(k.publicKey, 10);

    await program.methods
      .initializeConfig(
        FEEDS.map((f) => Array.from(f)),
        500, // max_move_bps
        new BN(60), // price_window_secs
        new BN(300), // grace_secs
        new BN(100_000), // min_stake (0.1 USDC)
      )
      .accountsPartial({
        config: configPda(),
        authority: payer.publicKey,
        usdcMint: mint,
        treasury,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const name = (s: string) => Array.from(Buffer.from(s.padEnd(32, "\0")));
    for (const [i, creator, nm] of [[0, c1, "Trend"], [1, c2, "Contrarian"]] as const) {
      await program.methods
        .registerAgent(name(nm), i)
        .accountsPartial({
          config: configPda(),
          agent: agentPda(i),
          creator: creator.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .signers([creator])
        .rpc();
    }
  });

  it("registers agents at Elo 1200", async () => {
    const a = await program.account.agent.fetch(agentPda(0));
    assert.equal(a.elo, 1200);
    assert.equal(a.creator.toBase58(), c1.publicKey.toBase58());
  });

  it("refuses stakes until both calls are posted", async () => {
    const r = await newRound(null, null);
    await fails(stake(u1, u1Token, r, 1, 1 * U), "Both calls must be posted");
  });

  it("stake, lock, settle, claim: winner takes the matched pot, fees only on the matched part", async () => {
    const r = await newRound(CALL_UP, CALL_DOWN); // A calls UP, B calls DOWN
    const u1Before = await bal(u1Token);
    const u2Before = await bal(u2Token);
    await stake(u1, u1Token, r, 1, 30 * U);
    await stake(u2, u2Token, r, 2, 20 * U);
    await fails(stake(u1, u1Token, r, 2, 1 * U), "One side per round");
    await fails(stake(u2, u2Token, r, 2, 1_000), "Stake below minimum");

    let rd = await program.account.round.fetch(r.round);
    assert.equal((rd.poolA as BN).toNumber(), 30 * U);
    assert.equal((rd.poolB as BN).toNumber(), 20 * U);
    assert.equal(await bal(r.vault), 50 * U);

    await lockAt(r, START);
    rd = await program.account.round.fetch(r.round);
    assert.equal(statusOf(rd), "locked");
    assert.equal((rd.startPrice as BN).toNumber(), START);
    await fails(stake(u1, u1Token, r, 1, 1 * U), "wrong status");
    await fails(settleCall(r, c1Token), "Too early");

    const treasuryBefore = await bal(treasury);
    await settleAt(r, UP_1PCT, c1Token); // price rose, Agent A (UP) wins
    rd = await program.account.round.fetch(r.round);
    assert.equal(statusOf(rd), "settled");
    assert.equal(outcomeOf(rd), "a");
    // matched pot = 20 USDC: 3% protocol = 0.6, 2% creator = 0.4, winner pot = 19
    assert.equal((rd.winnerPot as BN).toNumber(), 19 * U);
    assert.equal((await bal(treasury)) - treasuryBefore, 600_000);
    assert.equal(await bal(c1Token), 400_000);

    const a = await program.account.agent.fetch(agentPda(0));
    const b = await program.account.agent.fetch(agentPda(1));
    assert.equal(a.wins, 1);
    assert.equal(a.elo, 1216);
    assert.equal(b.losses, 1);
    assert.equal(b.elo, 1184);

    await claim(u1, u1Token, r); // 30 stake + 30 * 19 / 30 = 49
    await claim(u2, u2Token, r); // loser, matched in full: nothing back
    assert.equal((await bal(u1Token)) - u1Before, 19 * U);
    assert.equal(u2Before - (await bal(u2Token)), 20 * U);
    assert.equal(await bal(r.vault), 0);
  });

  it("unmatched stake on the losing side comes back (B wins, A over-staked)", async () => {
    const r = await newRound(CALL_UP, CALL_DOWN);
    const u1Before = await bal(u1Token);
    const u2Before = await bal(u2Token);
    await stake(u1, u1Token, r, 1, 50 * U); // A
    await stake(u2, u2Token, r, 2, 20 * U); // B
    await lockAt(r, START);
    await settleAt(r, DOWN_1PCT, c2Token); // price fell, Agent B (DOWN) wins; creator is c2
    const rd = await program.account.round.fetch(r.round);
    assert.equal(outcomeOf(rd), "b");
    assert.equal(await bal(c2Token), 400_000);

    await claim(u2, u2Token, r); // 20 + 20 * 19 / 20 = 39
    await claim(u1, u1Token, r); // loser gets back the unmatched 30 of 50
    assert.equal((await bal(u2Token)) - u2Before, 19 * U);
    assert.equal(u1Before - (await bal(u1Token)), 20 * U);
    assert.equal(await bal(r.vault), 0);

    const a = await program.account.agent.fetch(agentPda(0));
    const b = await program.account.agent.fetch(agentPda(1));
    assert.equal(b.elo, 1201);
    assert.equal(a.elo, 1199);
  });

  it("identical calls void the round and refund everything, and a second claim fails", async () => {
    const r = await newRound(CALL_UP, CALL_UP);
    const u1Before = await bal(u1Token);
    const u2Before = await bal(u2Token);
    await stake(u1, u1Token, r, 1, 10 * U);
    await stake(u2, u2Token, r, 2, 10 * U);
    await lockAt(r, START);
    const rd = await program.account.round.fetch(r.round);
    assert.equal(statusOf(rd), "void");
    await claim(u1, u1Token, r);
    await claim(u2, u2Token, r);
    assert.equal(await bal(u1Token), u1Before);
    assert.equal(await bal(u2Token), u2Before);
    await fails(claim(u1, u1Token, r, true), "Already claimed");
  });

  it("outlier price move voids the round and refunds", async () => {
    const r = await newRound(CALL_UP, CALL_DOWN);
    const u1Before = await bal(u1Token);
    const u2Before = await bal(u2Token);
    await stake(u1, u1Token, r, 1, 10 * U);
    await stake(u2, u2Token, r, 2, 10 * U);
    await lockAt(r, START);
    await settleAt(r, UP_10PCT, c1Token);
    const rd = await program.account.round.fetch(r.round);
    assert.equal(statusOf(rd), "void");
    await claim(u1, u1Token, r);
    await claim(u2, u2Token, r);
    assert.equal(await bal(u1Token), u1Before);
    assert.equal(await bal(u2Token), u2Before);
  });

  it("nobody locks in time: refund_stale returns the stake", async () => {
    const r = await newRound(CALL_UP, CALL_DOWN);
    const u1Before = await bal(u1Token);
    await stake(u1, u1Token, r, 1, 5 * U);
    const rd = await program.account.round.fetch(r.round);
    const lockTs = (rd.lockTs as BN).toNumber();
    const refund = () =>
      program.methods.refundStale().accountsPartial({ config: configPda(), round: r.round }).rpc();

    await warpTo(lockTs + 10);
    await fails(refund(), "Too early"); // still inside the grace period
    await warpTo(lockTs + 300 + 10);
    setPrice(START, lockTs + 5);
    await fails(
      program.methods
        .lockRound()
        .accountsPartial({ config: configPda(), round: r.round, priceUpdate: PRICE_ACCT })
        .rpc(),
      "Too late",
    );
    await refund();
    const after = await program.account.round.fetch(r.round);
    assert.equal(statusOf(after), "void");
    await claim(u1, u1Token, r);
    assert.equal(await bal(u1Token), u1Before);
  });
});
