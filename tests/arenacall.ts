import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram } from "@solana/web3.js";
import { createAccount, createMint, getAccount, mintTo, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { assert } from "chai";

// Needs `anchor build` first (reads target/idl/arenacall.json).
// Run with: anchor test --provider.cluster localnet
// Covers config, agents, rounds, calls, stake, stale refund and claim. The lock and settle
// paths read a Pyth price update account and are not covered here.

const provider = anchor.AnchorProvider.env();
anchor.setProvider(provider);
const program: any = new Program(JSON.parse(readFileSync("target/idl/arenacall.json", "utf8")), provider);
const payer = (provider.wallet as anchor.Wallet).payer;
const conn = provider.connection;

const USDC = 1_000_000;
const MIN_STAKE = 100_000;
const GRACE = 5;
const LOCK_IN = 45;

const enc = (s: string) => Buffer.from(s);
const u64 = (n: number) => new BN(n).toArrayLike(Buffer, "le", 8);
const u16 = (n: number) => new BN(n).toArrayLike(Buffer, "le", 2);
const pda = (...seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, program.programId)[0];
const name32 = (s: string) => { const b = Buffer.alloc(32); b.write(s); return Array.from(b); };
const hash = (s: string) => Array.from(createHash("sha256").update(s).digest());
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function airdrop(to: PublicKey, sol: number) {
  const sig = await conn.requestAirdrop(to, sol * LAMPORTS_PER_SOL);
  const bh = await conn.getLatestBlockhash();
  await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
}

async function expectErr(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e: any) {
    const got = `${e?.error?.errorCode?.code ?? ""} ${e?.message ?? ""} ${(e?.logs ?? []).join(" ")}`;
    assert.include(got, code, `expected ${code}, got: ${got}`);
    return;
  }
  assert.fail(`expected ${code} but the call succeeded`);
}

describe("arenacall", () => {
  const userA = Keypair.generate();
  const userB = Keypair.generate();
  const stranger = Keypair.generate();
  const treasuryOwner = Keypair.generate();
  const config = pda(enc("config"));
  const agentA = pda(enc("agent"), u16(0));
  const agentB = pda(enc("agent"), u16(1));
  const round = pda(enc("round"), u64(0));
  const vault = pda(enc("vault"), round.toBuffer());
  const positionOf = (u: Keypair) => pda(enc("position"), round.toBuffer(), u.publicKey.toBuffer());

  let mint: PublicKey;
  let treasury: PublicKey;
  let tokenA: PublicKey;
  let tokenB: PublicKey;

  const stake = (u: Keypair, token: PublicKey, side: number, amount: number) =>
    program.methods
      .stake(side, new BN(amount))
      .accountsPartial({
        config, round, vault, position: positionOf(u), userToken: token, usdcMint: mint,
        user: u.publicKey, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
      })
      .signers([u])
      .rpc();

  const postCall = (side: number, call: number, agent: PublicKey, signer: Keypair | null = null) => {
    const m = program.methods
      .postCall(side, call, hash(`reason ${side}`))
      .accountsPartial({ config, round, agent, signer: signer ? signer.publicKey : payer.publicKey });
    return (signer ? m.signers([signer]) : m).rpc();
  };

  const claim = (u: Keypair, token: PublicKey) =>
    program.methods
      .claim()
      .accountsPartial({ round, vault, position: positionOf(u), userToken: token, user: u.publicKey, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([u])
      .rpc();

  before(async () => {
    await Promise.all([userA, userB, stranger].map((u) => airdrop(u.publicKey, 1)));
    mint = await createMint(conn, payer, payer.publicKey, null, 6);
    treasury = await createAccount(conn, payer, mint, treasuryOwner.publicKey);
    tokenA = await createAccount(conn, payer, mint, userA.publicKey);
    tokenB = await createAccount(conn, payer, mint, userB.publicKey);
    await mintTo(conn, payer, mint, tokenA, payer, 50 * USDC);
    await mintTo(conn, payer, mint, tokenB, payer, 50 * USDC);
  });

  it("initializes the config", async () => {
    const feeds = [1, 2, 3].map((n) => Array(32).fill(n));
    await program.methods
      .initializeConfig(feeds, 500, new BN(60), new BN(GRACE), new BN(MIN_STAKE))
      .accountsPartial({ config, authority: payer.publicKey, usdcMint: mint, treasury, systemProgram: SystemProgram.programId })
      .rpc();
    const c = await program.account.config.fetch(config);
    assert.equal(c.nextRoundId.toNumber(), 0);
    assert.equal(c.minStake.toNumber(), MIN_STAKE);
  });

  it("registers two agents with Elo 1200", async () => {
    for (const [i, agent] of [agentA, agentB].entries()) {
      await program.methods
        .registerAgent(name32(i === 0 ? "Trend" : "Contrarian"), i)
        .accountsPartial({ config, agent, creator: payer.publicKey, systemProgram: SystemProgram.programId })
        .rpc();
    }
    const a = await program.account.agent.fetch(agentA);
    assert.equal(a.id, 0);
    assert.equal(a.elo, 1200);
  });

  it("rejects a round with the same agent twice", async () => {
    await expectErr(
      program.methods
        .createRound(0, new BN(300), new BN(LOCK_IN))
        .accountsPartial({
          config, round, vault, agentA, agentB: agentA, usdcMint: mint, authority: payer.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "SameAgent",
    );
  });

  it("creates a round", async () => {
    await program.methods
      .createRound(0, new BN(300), new BN(LOCK_IN))
      .accountsPartial({
        config, round, vault, agentA, agentB, usdcMint: mint, authority: payer.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
      })
      .rpc();
    const r = await program.account.round.fetch(round);
    assert.equal(r.id.toNumber(), 0);
    assert.property(r.status, "open");
  });

  it("rejects staking before both calls are posted", async () => {
    await expectErr(stake(userA, tokenA, 1, 10 * USDC), "CallsNotPosted");
  });

  it("rejects a call from someone who is not the keeper or the agent creator", async () => {
    await expectErr(postCall(1, 1, agentA, stranger), "Unauthorized");
  });

  it("posts both calls", async () => {
    await postCall(1, 1, agentA); // A calls UP
    await postCall(2, 2, agentB); // B calls DOWN
    const r = await program.account.round.fetch(round);
    assert.equal(r.callA, 1);
    assert.equal(r.callB, 2);
  });

  it("rejects a repeated call and the wrong agent for a side", async () => {
    await expectErr(postCall(2, 2, agentB), "AlreadyCalled");
    await expectErr(postCall(1, 1, agentB), "WrongAgent");
  });

  it("rejects a stake below the minimum", async () => {
    await expectErr(stake(userA, tokenA, 1, MIN_STAKE - 1), "StakeTooSmall");
  });

  it("takes stakes on both sides into the vault", async () => {
    await stake(userA, tokenA, 1, 10 * USDC);
    await stake(userB, tokenB, 2, 4 * USDC);
    const r = await program.account.round.fetch(round);
    assert.equal(r.poolA.toNumber(), 10 * USDC);
    assert.equal(r.poolB.toNumber(), 4 * USDC);
    assert.equal(Number((await getAccount(conn, vault)).amount), 14 * USDC);
  });

  it("rejects staking on the other side in the same round", async () => {
    await expectErr(stake(userA, tokenA, 2, USDC), "OneSidePerRound");
  });

  it("rejects a stale refund before the grace period ends", async () => {
    await expectErr(
      program.methods.refundStale().accountsPartial({ config, round }).rpc(),
      "TooEarly",
    );
  });

  it("refunds a round nobody locked, and both users claim their stake back", async function () {
    const r = await program.account.round.fetch(round);
    const deadline = r.lockTs.toNumber() + GRACE;
    for (;;) {
      const t = await conn.getBlockTime(await conn.getSlot());
      if (t !== null && t > deadline) break;
      await sleep(1000);
    }
    await program.methods.refundStale().accountsPartial({ config, round }).rpc();
    assert.property((await program.account.round.fetch(round)).status, "void");

    await claim(userA, tokenA);
    await claim(userB, tokenB);
    assert.equal(Number((await getAccount(conn, tokenA)).amount), 50 * USDC);
    assert.equal(Number((await getAccount(conn, tokenB)).amount), 50 * USDC);
    assert.equal(Number((await getAccount(conn, vault)).amount), 0);
  });

  it("rejects a second claim", async () => {
    await expectErr(claim(userA, tokenA), "AlreadyClaimed");
  });

  // Needs PriceUpdateV2 accounts from the Pyth receiver (Hermes update posted on a cluster).
  it("locks and settles a round, pays the winner and the fees");
});
