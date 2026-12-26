/**
 * Environment configuration (no secrets required).
 * All values have sensible testnet defaults; override via env vars.
 */
import type { Network } from "./types.js";
import { readFileSync } from "node:fs";

const network: Network =
  (process.env.X402_NETWORK as Network | undefined) === "mainnet" ? "mainnet" : "testnet";

const defaults: Record<Network, { rpc: string; horizon: string }> = {
  testnet: {
    rpc: "https://soroban-testnet.stellar.org:443",
    horizon: "https://horizon-testnet.stellar.org",
  },
  mainnet: {
    rpc: "https://soroban-rpc.stellar.org:443",
    horizon: "https://horizon.stellar.org",
  },
};

/** Machine-readable deployment artifacts (written by `npm run deploy:all`). */
function readDeployment(): { x402ContractId?: string; demoTokenContractId?: string } {
  try {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return
    return JSON.parse(readFileSync(new URL("../DEPLOYMENT.json", import.meta.url), "utf8"));
  } catch {
    return {};
  }
}

const deployment = readDeployment();

export const config = {
  network,
  rpcUrl: process.env.X402_RPC_URL ?? defaults[network].rpc,
  horizonUrl: process.env.X402_HORIZON_URL ?? defaults[network].horizon,
  /** Known demo contract; indexer scans it for x402_payment events. */
  x402ContractId: process.env.X402_CONTRACT_ID ?? deployment.x402ContractId ?? "",
  demoTokenContractId: deployment.demoTokenContractId ?? "",
  /** First ledger to scan from (defaults to a recent window on each network). */
  startLedger: process.env.X402_START_LEDGER ? Number(process.env.X402_START_LEDGER) : null,
  dbPath: process.env.X402_DB_PATH ?? "./data/payments.sqlite",
  port: Number(process.env.X402_PORT ?? 3000),
  /** Token contracts (SAC contract IDs) recognised as settlement stables. */
  tokens: {
    USDC: process.env.X402_USDC_CONTRACT ?? "",
    USDT0: process.env.X402_USDT0_CONTRACT ?? "",
    EURC: process.env.X402_EURC_CONTRACT ?? "",
  },
} as const;
