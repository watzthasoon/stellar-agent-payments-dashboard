/**
 * Network scanners. Two independent adapters:
 *  - Soroban RPC getTransactions: contract events (x402_payment) — the
 *    primary source; identical API on testnet and mainnet.
 *  - Horizon transactions/payments: memo-convention payments (text memo
 *    `x402:<service>` settling a registered stable) — the classic path that
 *    works today on mainnet for arbitrary merchants.
 */
import { config } from "../config.js";
import { decodeRpcTransaction, decodeHorizonTransaction, TOKEN_REGISTRY, ASSET_REGISTRY, type RpcTxJson, type HorizonTxJson, type HorizonPaymentOp, type TokenMeta } from "./decode.js";
import type { PaymentRecord } from "../types.js";

const PAGE_LIMIT = 200;

function rpcCall<T>(method: string, params: unknown): Promise<T> {
  return fetch(config.rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }).then((r) => r.json() as Promise<{ result: T }>).then((r) => r.result);
}

interface RpcTx extends RpcTxJson {
  events?: { contractEventsXdr?: string[][] };
}

export interface ScanCursor {
  latestLedger: number;
  cursor: number;
}

/** Scan Soroban RPC transactions from `startLedger`; calls `onBatch` per page. */
export async function scanRpc(
  startLedger: number,
  onBatch: (records: PaymentRecord[], cursor: number) => Promise<"stop" | "continue">,
): Promise<ScanCursor | null> {
  let cursor = startLedger;
  const seen = new Set<string>();
  for (let i = 0; i < 10000; i++) {
    const res = await rpcCall<{
      transactions: RpcTx[];
      latestLedger: number;
      cursor: string;
    }>("getTransactions", { startLedger: cursor, limit: PAGE_LIMIT, format: "json" }).catch(() => null);
    if (!res || !res.transactions) return null;

    const records: PaymentRecord[] = [];
    // Token contract ids -> metadata (demo token + known stables).
    const tokenMetaById: Record<string, TokenMeta> = {
      ...(config.tokens.USDC ? { [config.tokens.USDC.toUpperCase()]: TOKEN_REGISTRY.USDC! } : {}),
      ...(config.tokens.USDT0 ? { [config.tokens.USDT0.toUpperCase()]: TOKEN_REGISTRY.USDT0! } : {}),
      ...(config.tokens.EURC ? { [config.tokens.EURC.toUpperCase()]: TOKEN_REGISTRY.EURC! } : {}),
      ...(config.demoTokenContractId
        ? { [config.demoTokenContractId.toUpperCase()]: TOKEN_REGISTRY.DEMOX402! }
        : {}),
    };
    for (const tx of res.transactions) {
      const flat: string[] = (tx.events?.contractEventsXdr ?? []).flat();
      records.push(
        ...decodeRpcTransaction(tx, flat, config.x402ContractId, tokenMetaById, config.network),
      );
    }
    const action = await onBatch(records, res.latestLedger);
    if (action === "stop") return { latestLedger: res.latestLedger, cursor };
    // getTransactions pages by startLedger (cursor token is not accepted back);
    // advance to the ledger after the last transaction in this page. When the
    // page hit the limit, re-scan the same ledger to catch the remainder —
    // dedupe by txHash prevents re-insertion, and a fully-seen page advances.
    const txs = res.transactions;
    if (txs.length === 0) return { latestLedger: res.latestLedger, cursor: res.latestLedger };
    const lastLedger = txs[txs.length - 1]!.ledger;
    const allSeen = txs.every((t) => seen.has(t.txHash));
    for (const t of txs) seen.add(t.txHash);
    const nextStart = lastLedger + (allSeen || txs.length < PAGE_LIMIT ? 1 : 0);
    if (nextStart > res.latestLedger) {
      return { latestLedger: res.latestLedger, cursor: nextStart }; // caught up
    }
    cursor = nextStart;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

/** Scan Horizon pages for memo-convention x402 payments. */
export async function scanHorizon(
  onBatch: (records: PaymentRecord[]) => Promise<"stop" | "continue">,
): Promise<number> {
  let url = `${config.horizonUrl}/transactions?limit=200&order=desc`;
  let pages = 0;
  while (url && pages < 50) {
    const res = await fetch(url, { headers: { Accept: "application/json" } }).then((r) => r.json() as Promise<{ _links?: { next?: { href: string } }; _embedded: { records: HorizonTxJson[] } }>);
    const records: PaymentRecord[] = [];
    for (const tx of res._embedded.records) {
      if (tx.memo_type !== "text" || !tx.memo.startsWith("x402:")) continue;
      const opsRes = await fetch(`${config.horizonUrl}/transactions/${(tx as unknown as { id: string }).id}/payments?limit=50`).then((r) => r.json() as Promise<{ _embedded: { records: HorizonPaymentOp[] } }>);
      records.push(...decodeHorizonTransaction(tx as HorizonTxJson & { id: string; ledger: number; created_at: string }, opsRes._embedded.records, ASSET_REGISTRY, config.network));
    }
    const action = await onBatch(records);
    if (action === "stop") break;
    url = res._links?.next?.href ?? "";
    pages++;
  }
  return pages;
}
