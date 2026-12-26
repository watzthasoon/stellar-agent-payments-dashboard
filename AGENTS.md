# Agent / judge quickstart

One command (first run seeds demo payments, indexes them, serves dashboard):

    npm run setup && npm run start

- `npm run deploy:all` — deploy the demo x402 contract + demo token to Stellar testnet (needs network; ~1 min)
- `npm run seed` — generate real on-chain payments through the deployed contract
- `npm run index` — index payments into SQLite (catch-up scan; `X402_POLL=1` for continuous)
- `npm run serve` — API + dashboard on http://localhost:3000
- `npm test` — vitest suite (decoder against a real on-chain event fixture)

Env: see `.env.example` (all optional; defaults to testnet).
Deployment artifacts + verification: see DEPLOYMENT.md.
