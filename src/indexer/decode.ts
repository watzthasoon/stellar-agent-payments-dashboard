/**
 * Pure decoding logic — turns raw Soroban RPC / Horizon JSON into
 * PaymentRecords. No network or DB access here, so it is fully unit-testable
 * and identical on testnet and mainnet.
 *
 * Detected payment patterns:
 *  1. "x402": Soroban contract events with topic[0] === "x402_payment",
 *     emitted by the demo x402 contract (or any contract with the same shape):
 *       topics:  [ "x402_payment", merchant Address ]
 *       data:    [ payer Address, token Address, I128 amount,
 *                  String service, U64 nonce ]
 *  2. "mpp-memo": the classic convention where an agent pays a merchant with
 *     a USDC/USDT0/EURC payment operation and a text memo `x402:<service>`.
 */
import {
  readContractEvent,
  SCV,
  type ScValParsed,
} from "./xdrReader.js";
import type { PaymentRecord } from "../types.js";

export interface TokenMeta {
  symbol: string;
  decimals: number;
  /** true when priced 1:1 against USD (or EUR treated as USD for simplicity) */
  stable: boolean;
}

export interface RpcTxJson {
  status: string;
  txHash: string;
  ledger: number;
  createdAt: number;
}

export interface DecodedContractPayment {
  payer: string;
  merchant: string;
  tokenAddress: string;
  amountRaw: bigint;
  service: string;
  nonce: number;
}

export function formatAmount(raw: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = (raw % base).toString().padStart(decimals, "0");
  return decimals === 0 ? whole.toString() : `${whole}.${frac}`;
}

function isString(v: ScValParsed | undefined): v is ScValParsed & { value: string } {
  return !!v && (v.type === SCV.STRING || v.type === SCV.SYMBOL);
}
function isAddress(v: ScValParsed | undefined): v is ScValParsed & { value: string } {
  return !!v && v.type === SCV.ADDRESS && typeof v.value === "string";
}
function isU64(v: ScValParsed | undefined): v is ScValParsed & { value: bigint } {
  return !!v && v.type === SCV.U64 && typeof v.value === "bigint";
}

/** Decode a base64 ContractEvent; returns null when it is not an x402 payment. */
export function decodeX402Event(eventXdrBase64: string): DecodedContractPayment | null {
  let ev;
  try {
    ev = readContractEvent(eventXdrBase64);
  } catch {
    return null;
  }
  if (ev.eventType !== 1) return null; // CONTRACT
  const [first, merchantTopic] = ev.topics;
  if (!isString(first) || first.value !== "x402_payment") return null;
  if (!isAddress(merchantTopic)) return null;
  const [payer, token, amount, service, nonce] = ev.data;
  if (!isAddress(payer) || !isAddress(token)) return null;
  if (!amount || amount.type !== SCV.I128) return null;
  if (!isString(service) || !isU64(nonce)) return null;
  if ((amount.value as bigint) < 0n) return null;
  return {
    payer: payer.value,
    merchant: merchantTopic.value,
    tokenAddress: token.value,
    amountRaw: amount.value as bigint,
    service: service.value,
    nonce: Number(nonce.value),
  };
}

// ---------------------------------------------------------------------------
// Memo-convention (Horizon JSON) decoding
// ---------------------------------------------------------------------------

export interface HorizonPaymentOp {
  /** "payment" */
  type: string;
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  from: string;
  to: string;
  amount: string;
}

export interface HorizonTxJson {
  memo_type: string;
  memo: string;
  source_account: string;
}

/**
 * Decode the memo x402 convention from Horizon JSON: text memo starting with
 * `x402:` plus exactly one payment op of a registered stable token.
 */
export function decodeMemoX402(
  tx: HorizonTxJson,
  ops: HorizonPaymentOp[],
  assetRegistry: Record<string, TokenMeta>,
): { payer: string; merchant: string; assetKey: string; amountRaw: string; service: string } | null {
  if (tx.memo_type !== "text") return null;
  if (!tx.memo.startsWith("x402:")) return null;
  const service = tx.memo.slice(5) || "unknown";

  const matches = ops.filter(
    (op) =>
      op.type === "payment" &&
      (op.asset_type === "credit_alphanum4" || op.asset_type === "credit_alphanum12") &&
      !!assetRegistry[`${op.asset_code}:${op.asset_issuer}`],
  );
  if (matches.length !== 1) return null;
  const pay = matches[0]!;
  const meta = assetRegistry[`${pay.asset_code}:${pay.asset_issuer}`]!;
  // Horizon amounts are human-decimal strings; convert to raw integer units.
  const [whole = "0", frac = "0"] = pay.amount.split(".");
  const fracPadded = frac.padEnd(meta.decimals, "0").slice(0, meta.decimals);
  const amountRaw = `${whole}${fracPadded}`.replace(/^0+(?=\d)/, "");
  return {
    payer: pay.from,
    merchant: pay.to,
    assetKey: `${pay.asset_code}:${pay.asset_issuer}`,
    amountRaw,
    service,
  };
}

// ---------------------------------------------------------------------------
// Token registry: known stable metadata keyed by SAC contract id / asset key.
// Values are public Stellar network facts (SAC ids derived from asset codes
// and issuers); DEMOX402 is our deployed demo token and is filled in at
// deploy time via DEPLOYMENT.json.
// ---------------------------------------------------------------------------

export const TOKEN_REGISTRY: Record<string, TokenMeta> = {
  USDC: { symbol: "USDC", decimals: 7, stable: true },
  USDT0: { symbol: "USDT0", decimals: 7, stable: true },
  EURC: { symbol: "EURC", decimals: 7, stable: true },
  DEMOX402: { symbol: "DEMOX402", decimals: 7, stable: true },
};

/** Testnet issuers with the widest distribution (verified via Horizon /assets). */
export const TESTNET_USDC_ISSUER = "GDZTUZM5C2J2YG65TV4QIRUGHZ57SOJK4FL6VO6NCQFQSKPHBSYFAZU5";
export const TESTNET_USDT0_ISSUER = "GAHPYWLK6YRN7CVYZOO4H3VDRZ7PVF5UJGLZCSPAEIKJE2XSWF5LAGER";

export const ASSET_REGISTRY: Record<string, TokenMeta> = {
  [`USDC:${TESTNET_USDC_ISSUER}`]: TOKEN_REGISTRY.USDC!,
  [`USDT:${TESTNET_USDT0_ISSUER}`]: TOKEN_REGISTRY.USDT0!,
};

/**
 * Aggregate: convert one Soroban RPC transaction JSON into 0..n PaymentRecords.
 * tokenMetaById maps a token contract id (uppercase) to its metadata.
 */
export function decodeRpcTransaction(
  tx: RpcTxJson,
  contractEventsXdr: string[],
  x402ContractId: string,
  tokenMetaById: Record<string, TokenMeta>,
  network: PaymentRecord["network"],
): PaymentRecord[] {
  if (tx.status !== "SUCCESS") return [];
  const out: PaymentRecord[] = [];
  for (const evXdr of contractEventsXdr) {
    const decoded = decodeX402Event(evXdr);
    if (!decoded) continue;
    const meta = tokenMetaById[decoded.tokenAddress.toUpperCase()] ?? {
      symbol: "UNKNOWN",
      decimals: 7,
      stable: false,
    };
    out.push({
      txHash: tx.txHash,
      network,
      contractId: x402ContractId,
      payer: decoded.payer,
      merchant: decoded.merchant,
      tokenAddress: decoded.tokenAddress,
      tokenSymbol: meta.symbol,
      amountRaw: decoded.amountRaw.toString(),
      amountHuman: formatAmount(decoded.amountRaw, meta.decimals),
      amountUsd: meta.stable ? formatAmount(decoded.amountRaw, meta.decimals) : null,
      service: decoded.service,
      protocol: "x402",
      source: "demo-x402-contract",
      ledger: tx.ledger,
      createdAt: tx.createdAt,
    });
  }
  return out;
}

/** Convert a Horizon tx + payments into 0..1 memo-convention PaymentRecords. */
export function decodeHorizonTransaction(
  tx: HorizonTxJson & { id: string; ledger: number; created_at: string },
  ops: HorizonPaymentOp[],
  assetRegistry: Record<string, TokenMeta>,
  network: PaymentRecord["network"],
): PaymentRecord[] {
  const decoded = decodeMemoX402(tx, ops, assetRegistry);
  if (!decoded) return [];
  const meta = assetRegistry[decoded.assetKey]!;
  return [
    {
      txHash: tx.id,
      network,
      contractId: "",
      payer: decoded.payer,
      merchant: decoded.merchant,
      tokenAddress: decoded.assetKey,
      tokenSymbol: meta.symbol,
      amountRaw: decoded.amountRaw,
      amountHuman: formatAmount(BigInt(decoded.amountRaw), meta.decimals),
      amountUsd: formatAmount(BigInt(decoded.amountRaw), meta.decimals),
      service: decoded.service,
      protocol: "mpp-memo",
      source: "memo-convention",
      ledger: tx.ledger,
      createdAt: Math.floor(new Date(tx.created_at).getTime() / 1000),
    },
  ];
}
