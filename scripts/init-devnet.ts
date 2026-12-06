// One-time devnet setup after `anchor deploy`: mock USDC mint, treasury, config, three agents.
// Usage:
//   export ANCHOR_PROVIDER_URL=https://api.devnet.solana.com
//   export ANCHOR_WALLET=~/.config/solana/id.json
//   npx ts-node scripts/init-devnet.ts
//   npx ts-node scripts/init-devnet.ts --mint-to <wallet> <usdc>   # give a test wallet mock USDC
// Writes deployment.devnet.json (program id, mint, treasury) and re-uses it on later runs.
import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import * as fs from "node:fs";

// Pyth feed ids (hex, no 0x). VERIFY these against the Pyth price feed docs before relying on them,
// a wrong id makes every lock/settle fail with BadPrice. Override with PYTH_BTC / PYTH_ETH / PYTH_SOL.
const FEED_HEX = [
  process.env.PYTH_BTC ?? "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  process.env.PYTH_ETH ?? "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
  process.env.PYTH_SOL ?? "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
];

const AGENTS = ["Trend", "Contrarian", "ChartRandom"]; // ids 0, 1, 2 match agents/src/agents.ts
const FILE = "deployment.devnet.json";

async function main() {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const idl = JSON.parse(fs.readFileSync("target/idl/arenacall.json", "utf8"));
  const program = new Program(idl, provider);
  const payer = (provider.wallet as anchor.Wallet).payer;
  const conn = provider.connection;
  const programId = program.programId;
  const pda = (seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, programId)[0];
  const config = pda([Buffer.from("config")]);

  let dep: any = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : null;

  if (!dep) {
    console.log("Creating mock USDC mint and treasury...");
    const mint = await createMint(conn, payer, payer.publicKey, null, 6);
    const treasury = await getOrCreateAssociatedTokenAccount(conn, payer, mint, payer.publicKey);

    console.log("initialize_config...");
    await program.methods
      .initializeConfig(
        FEED_HEX.map((h) => Array.from(Buffer.from(h, "hex"))),
        500, // max_move_bps: 5%
        new BN(60), // price_window_secs
        new BN(600), // grace_secs
        new BN(100_000), // min_stake: 0.1 USDC, matches the UI
      )
      .accountsPartial({
        config,
        authority: payer.publicKey,
        usdcMint: mint,
        treasury: treasury.address,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    for (let i = 0; i < AGENTS.length; i++) {
      console.log(`register_agent ${i} ${AGENTS[i]}...`);
      const id = Buffer.alloc(2);
      id.writeUInt16LE(i);
      await program.methods
        .registerAgent(Array.from(Buffer.from(AGENTS[i].padEnd(32, "\0"))), i)
        .accountsPartial({
          config,
          agent: pda([Buffer.from("agent"), id]),
          creator: payer.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
    }

    dep = {
      programId: programId.toBase58(),
      rpc: conn.rpcEndpoint,
      usdcMint: mint.toBase58(),
      treasury: treasury.address.toBase58(),
      config: config.toBase58(),
      keeper: payer.publicKey.toBase58(),
    };
    fs.writeFileSync(FILE, JSON.stringify(dep, null, 2) + "\n");
    console.log(`Wrote ${FILE}`);
  } else {
    console.log(`Re-using ${FILE}`);
  }

  const i = process.argv.indexOf("--mint-to");
  if (i > 0) {
    const to = new PublicKey(process.argv[i + 1]);
    const usdc = Number(process.argv[i + 2] ?? "100");
    const mint = new PublicKey(dep.usdcMint);
    const ata = await getOrCreateAssociatedTokenAccount(conn, payer, mint, to);
    await mintTo(conn, payer, mint, ata.address, payer, BigInt(Math.round(usdc * 1e6)));
    console.log(`Minted ${usdc} mock USDC to ${to.toBase58()}`);
  }

  console.log("\nFrontend env:");
  console.log(`  NEXT_PUBLIC_ARENACALL_PROGRAM_ID=${dep.programId}`);
  console.log("Runner env:");
  console.log(`  ARENACALL_PROGRAM_ID=${dep.programId} KEEPER_KEYPAIR=<path to this wallet>`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
