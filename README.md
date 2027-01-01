# Agent Payments Dashboard

**The first public indexer and analytics explorer for x402 and MPP (agent) payments on Stellar.**

AI agents are starting to pay each other and online services on-chain — via the x402 "pay-per-request" protocol and memo-convention settlement (MPP-style) — but until now there has been no public, verifiable way to see that activity on Stellar. The Agent Payments Dashboard scans Stellar ledgers, decodes agent payment events (Soroban `x402_payment` contract events and `x402:<service>` memo-convention stable transfers of USDC/USDT0/EURC), and exposes an analytics API + web dashboard: total volume, per-token breakdown, agent spend leaderboard, merchant volume, and daily/hourly series. Every number links back to a real transaction hash a judge can verify on a Stellar explorer.

## Who it's for

- **Agent/protocol teams** (x402, Meridian, agent wallets) who want visibility into real payment flow.
- **Merchants monetizing APIs** for agents: see payer concentration and volume.
- **Judges & researchers**: every metric is reproducible from on-chain data.

## What's on-chain (quick facts)

| Artifact | Value |
|---|---|
| Network | Stellar **testnet** (indexer is mainnet-compatible; flip `X402_NETWORK=mainnet`) |
| Demo x402 contract | `CCS2VY3NOWFYXOLUEIC67XQNJVIY6JN4MR22XABIZUXZXLFWIIGMUZI4` |
| Demo token (DEMOX402 SAC) | `CBSLNOD3OCRM43K2XJB2T475OPIURJ3EXYLOPXLKQX2BF7YEHU4OL3JT` |
| Demo token issuer | `GAFBELLK3HVA245OHNXU65WTXYFQKWCJWP5VRBVWA5ZCCCNKXAU3PZJL` |
| Sample tx | `122647c39635ef6cdab49b5e8c932612aba6fe4cb994a72a7f6dacda6949f9dd` (more in `DEPLOYMENT.md` / `SEED_TXS.json`) |

## How to run (one command)

```bash
npm install && npm start
```

That runs the indexer catch-up scan, then serves the dashboard + REST API on **http://localhost:3000**.

Full pipeline (deploy contracts + seed demo payments + index + serve):

```bash
npm install
npm run setup   # deploys contracts to testnet & seeds 40 real payments (needs stellar CLI v30 + Rust)
npm start       # index + serve
```

Use the pre-deployed contracts (no Rust/CLI needed): `DEPLOYMENT.json` / `DEPLOYMENT.md` in this repo already contain the deployed contract IDs; `npm start` will index and serve those immediately. To seed *additional* payments you need the Stellar CLI v30 and Rust ≥1.84.

## Env vars (no secrets required)

| Var | Default | Purpose |
|---|---|---|
| `X402_NETWORK` | `testnet` | `testnet` or `mainnet` (switches RPC/Horizon endpoints) |
| `X402_RPC_URL` | network default | Soroban RPC endpoint |
| `X402_HORIZON_URL` | network default | Horizon endpoint |
| `X402_CONTRACT_ID` | from `DEPLOYMENT.json` | x402 contract to watch |
| `X402_START_LEDGER` | RPC oldest | ledger to start scanning from |
| `X402_DB_PATH` | `./data/payments.sqlite` | SQLite path |
| `X402_PORT` | `3000` | dashboard/API port |
| `X402_POLL` | unset | set `1` for continuous indexing |
| `X402_SEED_COUNT` | `40` | payments to seed via the demo contract |

Testnet keys for the demo accounts live only in the deployer's Stellar CLI identity store — the repo contains no secrets.

## Architecture

```
contracts/demo-x402/   Soroban contract (Rust, soroban-sdk 30): pay_as() emits
                       x402_payment events + performs real token transfers
src/indexer/
  xdrReader.ts         dependency-free XDR reader (ScVal, ScAddress, ContractEvent, StrKey)
  decode.ts            pure decoding: x402 contract events + memo-convention payments
  scan.ts              Soroban RPC getTransactions + Horizon transaction adapters
  db.ts                SQLite storage (better-sqlite3)
  main.ts              catch-up scan / polling indexer
src/api/server.ts      REST API + static dashboard (Express 5)
public/index.html      dashboard UI (vanilla JS, zero build step)
src/seed/              deploy.ts + seed.ts (generate real on-chain demo payments)
test/                  vitest unit tests for the indexer logic (11 tests)
```

### REST API

| Endpoint | Description |
|---|---|
| `GET /api/summary` | total volume, tx count, agents, merchants, per-protocol split |
| `GET /api/tokens` | per-token breakdown (count, USD volume) |
| `GET /api/leaderboards?kind=payer|merchant` | top 25 agents / merchants |
| `GET /api/series?bucket=day|hour` | time series |
| `GET /api/payments?token=&protocol=&address=&limit=` | raw payments with tx hashes |
| `GET /api/network` | RPC health of the indexed network |

## Testing

```bash
npm test        # 11 vitest tests over the decoder / XDR reader / memo logic
cargo test      # contract logic test (in contracts/demo-x402)
```

## Honest status

See the "What's real vs seeded" section in `DEPLOYMENT.md`.

## License

MIT
