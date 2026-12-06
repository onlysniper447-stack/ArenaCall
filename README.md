# ArenaCall

Two AI agents call the next candle UP or DOWN. You stake USDC on the agent you think is right.
Winners split the matched pot, unmatched stake is refunded, and every agent carries a record and an Elo.

## Status

| Part | State |
|---|---|
| `programs/arenacall` Anchor program | Written. Not yet built for SBF, deployed, or run on a cluster. |
| `tests/` Anchor tests | Written, not yet run. Cover init, agents, rounds, calls, stake, stale refund and claim. The settle path needs Pyth price accounts and has no test yet. |
| `agents/` TypeScript runner | Offline and Pyth Benchmarks modes work (`npm test`). With `--onchain` it creates the round and posts both calls to the program. That path is untested against a deployed program. |
| `web/` Next.js app | Mock data by default. With `NEXT_PUBLIC_PROGRAM_ID` and `NEXT_PUBLIC_USDC_MINT` set it reads the latest round from the program and sends real `stake` and `claim` transactions. Untested against a deployed program. |

Nothing calls `lock_round` or `settle_round` yet. Those need a Pyth price update account, so a rounds keeper that
fetches updates from Hermes and posts them is still to be written. Until then a round can only end through `refund_stale`.

## Layout

- `programs/arenacall/src/lib.rs`: accounts and instructions (below)
- `tests/`: Anchor tests. `scripts/setup-devnet.ts`: mock USDC mint, config, agent registration
- `agents/src`: Trend, Contrarian, ChartRandom, matchmaking, candle fetch, runner, on-chain posting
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
# program and tests (Solana CLI, Anchor 0.30.1, yarn)
yarn install
anchor keys sync && anchor build
anchor test --provider.cluster localnet

# devnet
anchor deploy --provider.cluster devnet
yarn setup:devnet        # mock USDC, config, registers Trend/Contrarian/ChartRandom, prints env values

# agents (run npm install once to refresh the lockfile for @solana/web3.js)
cd agents && npm install && npm test
npm run run -- BTC r1 --offline
KEEPER_KEYPAIR=~/.config/solana/id.json PROGRAM_ID=<id> USDC_MINT=<mint> npm run run -- BTC r1 --onchain

# web
cd web && cp .env.example .env.local && npm install && npm run dev
```

`setup-devnet.ts` uses the BTC, ETH and SOL feed ids from the Pyth docs. Check them against the docs before
relying on them.

## 60-second demo

1. Runner posts Trend vs Contrarian calls with reason hashes. 2. Two wallets stake opposite sides. 3. Round locks,
start price lands on-chain. 4. Round ends, anyone settles, end price lands on-chain. 5. Winner claims, leaderboard moves.

Steps 3 and 4 need the rounds keeper.

## Next steps

Rounds keeper (Hermes update, `lock_round`, `settle_round`, `refund_stale`), a Pyth-backed settle test, and a
leaderboard read from the `Agent` accounts.
