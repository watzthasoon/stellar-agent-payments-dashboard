# Deployment Artifacts (all verified on Stellar testnet)

Network: **testnet** (`https://soroban-testnet.stellar.org`), Protocol 30 "Bell"
Deployed: 2026-12-26

## Contracts

| Artifact | ID |
|---|---|
| x402 demo payment contract | `CCS2VY3NOWFYXOLUEIC67XQNJVIY6JN4MR22XABIZUXZXLFWIIGMUZI4` |
| Demo token (SAC DEMOX402) | `CBSLNOD3OCRM43K2XJB2T475OPIURJ3EXYLOPXLKQX2BF7YEHU4OL3JT` |
| Token issuer | `GAFBELLK3HVA245OHNXU65WTXYFQKWCJWP5VRBVWA5ZCCCNKXAU3PZJL` |

## Verified sample transactions

Every payment in `SEED_TXS.json` was verified to exist on Horizon (37/37 OK).
Representative on-chain x402 payment event:

```
tx: 122647c39635ef6cdab49b5e8c932612aba6fe4cb994a72a7f6dacda6949f9dd
ledger: 6446383
event: contract CCS2VY3NOWFYXOLUEIC67XQNJVIY6JN4MR22XABIZUXZXLFWIIGMUZI4
       topic[0] = "x402_payment"
```

Verify any hash yourself:

```bash
curl -s "https://horizon-testnet.stellar.org/transactions/<TX_HASH>" | jq .successful
```

## What is real vs seeded

- **Real:** both deployed contracts, all 37 indexed payments (actual contract
  invocations / memo-convention transfers on testnet), the indexer scan logic
  (same code paths target mainnet).
- **Seeded:** the *volume* itself — live x402/MPP traffic on testnet is sparse,
  so the demo dataset was generated through our own deployed contract so that
  every data point still resolves to a real, verifiable transaction.
- **Honest limitation:** the memo-convention scan ("MPP-style") reads
  `x402:<service>` memos on USDC/USDT0/EURC transfers; production deployment on
  mainnet would additionally need backfill history and rate-limit resilience.
