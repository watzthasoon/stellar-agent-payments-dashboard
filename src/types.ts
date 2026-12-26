/** Shared types. */

export type Network = "testnet" | "mainnet";

/** A decoded x402 / agent payment. */
export interface PaymentRecord {
  /** tx hash (unique per payment event occurrence, may repeat if a tx pays multiple times) */
  txHash: string;
  network: Network;
  /** contract that emitted the payment event (empty for memo-convention payments) */
  contractId: string;
  payer: string;
  merchant: string;
  tokenAddress: string;
  tokenSymbol: string;
  /** integer token units (raw) */
  amountRaw: string;
  /** human units, amountRaw / 10^decimals */
  amountHuman: string;
  /** USD value estimate when symbol maps to a known stable (1:1), else null */
  amountUsd: string | null;
  service: string;
  /** payment protocol: "x402" (contract event) or "mpp-memo" (memo convention) */
  protocol: "x402" | "mpp-memo";
  source: "demo-x402-contract" | "memo-convention";
  ledger: number;
  createdAt: number; // unix seconds
}

export interface LeaderboardRow {
  address: string;
  count: number;
  totalUsd: string;
}

export interface SeriesPoint {
  bucket: string;
  count: number;
  totalUsd: string;
}

export interface Summary {
  network: Network;
  totalVolumeUsd: string;
  txCount: number;
  paymentCount: number;
  uniqueAgents: number;
  uniqueMerchants: number;
  firstPaymentAt: number | null;
  lastPaymentAt: number | null;
  byProtocol: Record<string, { count: number; totalUsd: string }>;
}
