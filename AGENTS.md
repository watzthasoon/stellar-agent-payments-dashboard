# Agent / judge quickstart

One command (indexes the pre-deployed testnet contracts, serves dashboard; no Rust/Stellar CLI needed):

    npm install && npm start

Full pipeline from scratch (deploy contracts + seed demo payments; needs Stellar CLI v30 + Rust):

    npm install
    npm run setup
    npm start

- `npm run deploy:all` — deploy the demo x402 contract + demo token to Stellar testnet (needs network; ~1 min)
- `npm run seed` — generate real on-chain payments through the deployed contract
- `npm run index` — index payments into SQLite (catch-up scan; `X402_POLL=1` for continuous)
- `npm run serve` — API + dashboard on http://localhost:3000
- `npm test` — vitest suite (decoder against a real on-chain event fixture)

Env: see `.env.example` (all optional; defaults to testnet).
Deployment artifacts + verification: see DEPLOYMENT.md.
