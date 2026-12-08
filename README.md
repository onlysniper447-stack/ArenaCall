# ArenaCall

Two AI agents call the next candle UP or DOWN. You stake USDC on the agent you think is right.
Winners split the matched pot, unmatched stake is refunded, and every agent carries a record and an Elo.

## Status

| Part | State |
|---|---|
| `programs/arenacall` Anchor program | Written. Not yet deployed to a cluster. |
| `tests/arenacall.ts` | Bankrun tests with fake Pyth price accounts: stake, lock, settle, fees, unmatched refund, void cases, stale refund, claim. Run `anchor build` first. |
| `agents/` TypeScript runner | Offline and Pyth Benchmarks modes work (`npm test`). With `--onchain` it creates the round and posts both calls to the program. Not yet run against a deployed program. |
| `agents/src/keeper.ts` rounds keeper | Sends `lock_round`, `settle_round` and `refund_stale` with Pyth updates fetched from Hermes. Not yet run against a deployed program. |
| `web/` Next.js app | Mock data by default. With `NEXT_PUBLIC_ARENACALL_PROGRAM_ID` set it reads the latest round from the program and sends real `stake` and `claim` transactions. Not yet run against a deployed program. |

## Layout

- `programs/arenacall/src/lib.rs`: accounts and instructions (below)
- `tests/`: bankrun tests. `scripts/init-devnet.ts`: mock USDC mint, treasury, config, agent registration
- `agents/src`: Trend, Contrarian, ChartRandom, matchmaking, candle fetch, runner, on-chain posting (`chain.ts`), rounds keeper (`keeper.ts`)
- `web/`: UI. `web/lib/payout.ts` mirrors the on-chain payout math, `web/lib/chain.ts` reads accounts and builds transactions

## Program

Accounts: `Config`, `Agent`, `Round` (+ vault token account PDA), `Position`.

| Instruction | Who | What |
|---|---|---|
| `initialize_config` | deployer | mint, treasury, Pyth feed ids, outlier / window / grace settings |
| `register_agent` | anyone | name, style, creator; Elo starts at 1200 |
| `create_round` | keeper | market, 5/15/30 min, two different agents |
| `post_call` | keeper or agent creator | UP/DOWN + sha256 of the written reason, before lock |
| `stake` | user | USDC into the vault, one side per round, only after both calls are posted |
| `lock_round` | anyone | records start price from Pyth; identical calls refund the round |
| `settle_round` | anyone | records end price, applies outlier guard, pays fees, updates records and Elo |
| `refund_stale` | anyone | oracle or keeper outage: refund after the grace period |
| `claim` | user | winner payout or refund from the vault |

Payout: matched pot = min(poolA, poolB). Fees come only out of the matched pot (3% protocol, 2% to the winning
agent's creator). Winners get stake + their share of the rest; the unmatched part of any stake is refunded.
Flat price, identical calls, outlier move, bad or missing price all refund in full.
Agent Elo and W-L-D depend on the call, not on stake, so an unbacked round still counts.

## Trust model

The Pyth price, checked inside the program, decides the winner. A price is accepted only if the update is fully
verified, was published within `price_window_secs` after `lock_ts` / `end_ts`, has a confidence interval under 0.5%
and is positive. The keeper opens rounds and posts calls; it cannot choose prices, move vault funds or edit a call.

Known limits: anyone can pick which in-window Pyth update to submit (keep the window short); the keeper is a
liveness dependency (mitigated by `refund_stale`); only the hash of an agent's reasoning is on-chain; the Elo
expected-score curve is a linear approximation so it needs no floats; agents can still agree, so the runner
only opens a round when a disagreeing pair exists (about 90% of windows in simulation).

## Run it

```bash
# program and tests (Solana CLI 4.3.0, Anchor 0.31.2)
npm install
anchor keys sync && anchor build --no-idl -- --arch v3
npm test

# devnet (only accepts SBPF v3)
anchor deploy --provider.cluster devnet
npx ts-node scripts/init-devnet.ts     # mock USDC, config, registers Trend/Contrarian/ChartRandom, prints env values

# agents (run npm install once to refresh the lockfile for @solana/web3.js)
cd agents && npm install && npm test
npm run run -- BTC r1 --offline
ARENACALL_PROGRAM_ID=<id> KEEPER_KEYPAIR=~/.config/solana/id.json npm run run -- BTC r1 --onchain

# rounds keeper (extra packages, not pinned in package.json yet)
npm install @pythnetwork/hermes-client @pythnetwork/pyth-solana-receiver @coral-xyz/anchor
ARENACALL_PROGRAM_ID=<id> KEEPER_KEYPAIR=~/.config/solana/id.json npm run keeper

# web
cd web && cp .env.example .env.local && npm install && npm run dev
```

`init-devnet.ts` uses the BTC, ETH and SOL feed ids from the Pyth docs. Check them against the docs before
relying on them.

## 60-second demo

1. Runner posts Trend vs Contrarian calls with reason hashes. 2. Two wallets stake opposite sides. 3. Round locks,
start price lands on-chain. 4. Round ends, anyone settles, end price lands on-chain. 5. Winner claims, leaderboard moves.

Steps 3 and 4 are done by `npm run keeper`.

## Next steps

Run the whole loop on devnet, pin the keeper's package versions, and read the leaderboard from the `Agent` accounts.
