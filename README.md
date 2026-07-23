# LivePoll — on-chain voting on Stellar

A one-account-one-vote poll that lives entirely on the **Stellar testnet**. Votes
are cast by calling a **Soroban smart contract**; results and a live activity feed
are driven by **on-chain contract events**. The frontend connects **any Stellar
wallet** (Freighter, xBull, Albedo, Lobstr, …) through
[StellarWalletsKit](https://github.com/Creit-Tech/Stellar-Wallets-Kit).

Built as the **Yellow Belt (Level 2)** submission for the
[Rise In — Stellar Journey to Mastery](https://www.risein.com/programs/stellar-journey-to-mastery-monthly-builder-challenges)
builder challenge.

> **🔗 Live demo:** https://ertanyeni.github.io/stellar-live-poll/
> ⚠️ Testnet only — no real funds are involved.

## On-chain references

| | |
| --- | --- |
| **Deployed contract** | [`CDV32URMYYBF7UPCXOXGZMXLLVE75Z3UBZRMAIKJ3CDTIAIM45BHBMIX`](https://stellar.expert/explorer/testnet/contract/CDV32URMYYBF7UPCXOXGZMXLLVE75Z3UBZRMAIKJ3CDTIAIM45BHBMIX) |
| **Deploy tx** | [`36d4d0c6…f08ffe9f`](https://stellar.expert/explorer/testnet/tx/36d4d0c6a4d558062e45a9ce86bf96cffc0d1554681871f8da5aaee3f08ffe9f) |
| **Contract-call tx** (a `vote`) | [`5f20357c…eaf44d20`](https://stellar.expert/explorer/testnet/tx/5f20357cf317cabbef493964e842056cf8a48a88883f30a2afc2f1f4eaf44d20) |
| **Network** | Testnet · `Test SDF Network ; September 2015` |

## Screenshots

| Live poll — results + on-chain event feed | Wallet options |
| --- | --- |
| ![LivePoll results and live activity feed](screenshots/01-live-poll.png) | ![Multiple Stellar wallets available](screenshots/02-wallet-options.png) |

## Features

- **Multi-wallet** connection via StellarWalletsKit — Freighter, xBull, Albedo, Lobstr, Rabet, Hana, Klever…
- **Deployed Soroban contract** — `vote`, `results`, `question`, `options`, `has_voted` (Rust, soroban-sdk 26)
- **Contract calls from the frontend** — read (simulated) + a signed `vote` write
- **Real-time event integration** — polls Soroban RPC `getEvents`, streaming each `vote` event into a live activity feed and refreshing tallies
- **Transaction status** — pending → success / failure, with a link to the transaction on the explorer
- **Robust error handling** — the three required cases surface with clear messages:
  - *wallet not found* (extension missing / disabled)
  - *request rejected* (user declines in the wallet)
  - *insufficient balance* (account not funded on testnet)
- **One account, one vote** — enforced on-chain (`AlreadyVoted` error) and reflected in the UI

## Tech stack

- **Contract:** Rust · [`soroban-sdk`](https://crates.io/crates/soroban-sdk) 26 · deployed with the `stellar` CLI
- **Frontend:** React 19 · TypeScript · Vite
- [`@stellar/stellar-sdk`](https://www.npmjs.com/package/@stellar/stellar-sdk) — Soroban RPC, transaction assembly, `getEvents`
- [`@creit.tech/stellar-wallets-kit`](https://www.npmjs.com/package/@creit.tech/stellar-wallets-kit) — multi-wallet connection & signing

## How it works

```
Wallet (holds keys)                     Soroban contract (LivePoll)
      │  signTransaction                        ▲
      ▼                                          │ vote(voter, option)  ── emits ──▶ ("vote", voter) → (option, count)
  frontend ── build + simulate + assemble ──────┘                                            │
      │                                                                                       │
      ├── simulate: question() / options() / results()  ◀── live tallies                      │
      └── getEvents(contractId) ─────────────────── live activity feed  ◀─────────────────────┘
```

- `contracts/live-poll/src/lib.rs` — the contract: tallies, one-vote-per-account guard, TTL bumps, and the `vote` event.
- `web/src/lib/contract.ts` — Soroban RPC interaction: simulated reads, `vote` build→simulate→assemble→submit, and `getEvents` polling.
- `web/src/lib/wallet.ts` — StellarWalletsKit wrapper + normalised wallet errors.
- `web/src/App.tsx` — UI, live polling loop, and transaction status.

## Run it locally

### 1. Contract (optional — already deployed)

**Prerequisites:** Rust + the [`stellar` CLI](https://developers.stellar.org/docs/tools/developer-tools/cli/stellar-cli).

```bash
stellar contract build
cargo test                       # 5 unit tests
# deploy + initialise on testnet
stellar keys generate deployer --network testnet --fund
CID=$(stellar contract deploy --wasm target/wasm32v1-none/release/live_poll.wasm \
  --source deployer --network testnet)
stellar contract invoke --id "$CID" --source deployer --network testnet -- \
  init --admin "$(stellar keys address deployer)" \
  --question "Best network to build global payments on?" \
  --options '["Stellar","Ethereum L2","Solana","Bitcoin L2"]'
```

Point the frontend at your contract by editing `CONTRACT_ID` in `web/src/lib/constants.ts`.

### 2. Frontend

**Prerequisites:** Node 20+ and a Stellar wallet extension (e.g. Freighter) set to **Testnet**.

```bash
cd web
npm install
npm run dev        # http://localhost:5173
```

Connect a wallet, fund it with Friendbot if needed, and vote. Watch the tallies
and the live activity feed update from on-chain events.

## Requirements mapping (Yellow Belt · Level 2)

| Requirement | Where |
| --- | --- |
| Multi-wallet integration | `web/src/lib/wallet.ts` (StellarWalletsKit, `allowAllModules`) |
| Smart contract deployed on testnet | `contracts/live-poll` → `CDV32U…BHBMIX` |
| Contract called from the frontend | `prepareVoteXdr` / `submitSignedVote` / simulated reads in `contract.ts` |
| Real-time events + state sync | `fetchVoteEvents` (RPC `getEvents`) → live feed + tally refresh loop in `App.tsx` |
| Transaction status visible | `tx-result` panel (pending / success / error + hash) |
| 3 error types handled | `mapWalletError` + `NotFundedError` (wallet not found / rejected / insufficient balance) |

## License

[MIT](LICENSE)
