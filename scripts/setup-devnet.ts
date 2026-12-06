import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import { readFileSync } from "node:fs";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";

// One-time devnet setup after `anchor deploy`:
//   ANCHOR_PROVIDER_URL=https://api.devnet.solana.com ANCHOR_WALLET=~/.config/solana/id.json yarn setup:devnet
// Creates a mock USDC mint (or uses USDC_MINT if set), the treasury account and the config,
// registers Trend, Contrarian and ChartRandom in that order (the runner relies on ids 0, 1, 2),
// then prints the values for web/.env.local and the runner.

// Pyth price feed ids (BTC/USD, ETH/USD, SOL/USD). Check them against the Pyth docs before relying on them.
const FEEDS = [
  "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
  "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
].map((h) => Array.from(Buffer.from(h, "hex")));

const AGENTS = ["Trend", "Contrarian", "ChartRandom"];

async function main() {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const conn = provider.connection;
  const payer = (provider.wallet as anchor.Wallet).payer;
  const program: any = new Program(JSON.parse(readFileSync("target/idl/arenacall.json", "utf8")), provider);
  const pda = (...seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, program.programId)[0];
  const config = pda(Buffer.from("config"));

  let mint: PublicKey;
  if (await conn.getAccountInfo(config)) {
    mint = (await program.account.config.fetch(config)).usdcMint;
    console.log("config already exists, reusing its mint");
  } else {
    const created = !process.env.USDC_MINT;
    mint = process.env.USDC_MINT ? new PublicKey(process.env.USDC_MINT) : await createMint(conn, payer, payer.publicKey, null, 6);
    const treasury = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, payer.publicKey)).address;
    await program.methods
      .initializeConfig(FEEDS, 500, new BN(30), new BN(120), new BN(100_000))
      .accountsPartial({ config, authority: payer.publicKey, usdcMint: mint, treasury, systemProgram: SystemProgram.programId })
      .rpc();
    if (created) await mintTo(conn, payer, mint, treasury, payer, 1_000 * 1_000_000);
    console.log("config initialized");
  }

  const registered: number = (await program.account.config.fetch(config)).agentCount;
  for (let i = registered; i < AGENTS.length; i++) {
    const name = Buffer.alloc(32);
    name.write(AGENTS[i]);
    await program.methods
      .registerAgent(Array.from(name), i)
      .accountsPartial({
        config,
        agent: pda(Buffer.from("agent"), new BN(i).toArrayLike(Buffer, "le", 2)),
        creator: payer.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    console.log(`registered ${AGENTS[i]} as agent ${i}`);
  }

  console.log("\nweb/.env.local");
  console.log(`NEXT_PUBLIC_PROGRAM_ID=${program.programId.toBase58()}`);
  console.log(`NEXT_PUBLIC_USDC_MINT=${mint.toBase58()}`);
  console.log("\nrunner");
  console.log(`PROGRAM_ID=${program.programId.toBase58()} USDC_MINT=${mint.toBase58()} KEEPER_KEYPAIR=<path to the wallet above>`);
  console.log(`\nTest USDC went to the wallet's token account for ${mint.toBase58()} (1000 USDC when the mint was created here).`);
  void TOKEN_PROGRAM_ID;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
