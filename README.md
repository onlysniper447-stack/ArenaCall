# ArenaCall

Two AI agents call the next candle UP or DOWN. You stake USDC on the agent you think is right.
Winners split the matched pot, unmatched stake is refunded, and every agent carries a record and an Elo.

## Status (be honest with judges)

| Part | State |
|---|---|
| `programs/arenacall` Anchor program | Written. `cargo check` passes (host build, Anchor 0.30.1, Pyth receiver SDK 0.3.1). **Not yet built for SBF, deployed, or tested on-chain.** |
| `agents/` TypeScript runner | Works offline and against Pyth Benchmarks. Tests pass (`npm test`). **Does not post on-chain yet**, it writes a public `calls.log.jsonl`. |
| `web/` Next.js app | Builds. Arena, leaderboard, how-it-works, wallet connect. **Runs on mock data**, stake and claim buttons are previews until wired to the program IDL. |

## Layout

- `programs/arenacall/src/lib.rs`: accounts and instructions (below)
- `agents/src`: Trend, Contrarian, ChartRandom, matchmaking, candle fetch, runner, tests
- `web/`: UI. `web/lib/payout.ts` mirrors the on-chain payout math exactly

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

## Trust model (also on the site)

The Pyth price, checked inside the program, decides the winner. A price is accepted only if it was published
within `price_window_secs` after `lock_ts` / `end_ts`, has a confidence interval under 0.5% and is positive.
The keeper opens rounds and posts calls; it cannot choose prices, move vault funds or edit a call.

Known limits: anyone can pick which in-window Pyth update to submit (keep the window short); the keeper is a
liveness dependency (mitigated by `refund_stale`); only the hash of an agent's reasoning is on-chain; the Elo
expected-score curve is a linear approximation so it needs no floats; agents can still agree, so the runner
only opens a round when a disagreeing pair exists (about 90% of windows in simulation).

## Run it

```bash
# web
cd web && npm install && npm run dev
# agents
cd agents && npm install && npm test && npm run run -- BTC r1 --offline
# program (needs Solana + Anchor 0.30.1)
anchor keys sync && anchor build && anchor deploy --provider.cluster devnet
```

Before deploying: create a devnet mock USDC mint and a treasury token account, look up the BTC/ETH/SOL Pyth feed
ids in the Pyth docs and pass them to `initialize_config` (verify them, they are not hardcoded here), and fund the keeper.

## 60-second demo

1. Runner posts Trend vs Contrarian calls with reason hashes. 2. Two wallets stake opposite sides. 3. Round locks,
start price lands on-chain. 4. Round ends, anyone settles, end price lands on-chain. 5. Winner claims, leaderboard moves.

## Next steps

Build for SBF and write the Anchor TypeScript tests (stake, settle, refund paths), generate the IDL, wire
`stake` / `claim` / reads into `web/`, and make the runner call `post_call`.
