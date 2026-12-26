import { describe, expect, it } from "vitest";
import {
  decodeX402Event,
  decodeMemoX402,
  formatAmount,
  decodeRpcTransaction,
  TOKEN_REGISTRY,
  ASSET_REGISTRY,
  TESTNET_USDC_ISSUER,
} from "../src/indexer/decode.js";

/**
 * Fixture: a REAL on-chain x402_payment event from the deployed demo contract
 * on Stellar testnet (tx 122647c39635ef6cdab49b5e8c932612aba6fe4cb994a72a7f6d
 * acda6949f9dd, ledger 6446383). Verifies the decoder against production XDR.
 */
const REAL_EVENT =
  "AAAAAAAAAAGlquNtdYuLuXQiBe/eDU1RjyW8ZHWrgCjNL5ustkIMygAAAAEAAAAAAAAAAgAAAA4AAAAMeDQwMl9wYXltZW50AAAAEgAAAAAAAAAAvtZVKdpiNAdpyCadZiax1V5f1sWF3Zs2F8DFq4YmwzgAAAAQAAAAAQAAAAUAAAASAAAAAAAAAAA11bNsiUaTb21W5kdbj6rOhIbbWKWm9JnKUs4/mEs8CwAAABIAAAABZLa4e3Cizm1aukOp8/1z0UinZL4W591qhfQS/wQ9OOUAAAAKAAAAAAAAAAAAAAAACrWuqwAAAA4AAAAHYXBpL3R0cwAAAAAFAAAAAAAAAAE=";

const PAYER = "GA25LM3MRFDJG33NK3TEOW4PVLHIJBW3LCS2N5EZZJJM4P4YJM6AWZGW";
const MERCHANT = "GC7NMVJJ3JRDIB3JZATJ2ZRGWHKV4X6WYWC53GZWC7AMLK4GE3BTQQ2W";
const TOKEN = "CBSLNOD3OCRM43K2XJB2T475OPIURJ3EXYLOPXLKQX2BF7YEHU4OL3JT";

describe("decodeX402Event", () => {
  it("decodes a real on-chain x402_payment event", () => {
    const ev = decodeX402Event(REAL_EVENT);
    expect(ev).not.toBeNull();
    expect(ev!.payer).toBe(PAYER);
    expect(ev!.merchant).toBe(MERCHANT);
    expect(ev!.tokenAddress).toBe(TOKEN);
    expect(ev!.amountRaw).toBe(179678891n);
    expect(ev!.service).toBe("api/tts");
    expect(ev!.nonce).toBe(1);
  });

  it("returns null for garbage input", () => {
    expect(decodeX402Event("AAAA")).toBeNull();
    expect(decodeX402Event("not-base64!!!")).toBeNull();
  });
});

describe("formatAmount", () => {
  it("formats 7-decimal stables", () => {
    expect(formatAmount(179678891n, 7)).toBe("17.9678891");
    expect(formatAmount(500000n, 7)).toBe("0.0500000");
  });
});

describe("decodeMemoX402", () => {
  const tx = {
    memo_type: "text",
    memo: "x402:api/gpt-4o",
    source_account: PAYER,
  };
  const ops = [
    {
      type: "payment",
      asset_type: "credit_alphanum4",
      asset_code: "USDC",
      asset_issuer: TESTNET_USDC_ISSUER,
      from: PAYER,
      to: MERCHANT,
      amount: "12.5000000",
    },
  ];
  it("decodes a memo-convention payment", () => {
    const d = decodeMemoX402(tx, ops, ASSET_REGISTRY);
    expect(d).not.toBeNull();
    expect(d!.service).toBe("api/gpt-4o");
    expect(d!.amountRaw).toBe("125000000");
  });

  it("ignores non-x402 memos", () => {
    expect(decodeMemoX402({ ...tx, memo: "hello" }, ops, ASSET_REGISTRY)).toBeNull();
  });

  it("ignores x402 memos without a registered stable op", () => {
    const native = [{ type: "payment", asset_type: "native", from: PAYER, to: MERCHANT, amount: "5" }];
    expect(decodeMemoX402(tx, native, ASSET_REGISTRY)).toBeNull();
  });
});

describe("decodeRpcTransaction", () => {
  it("builds a PaymentRecord from a successful RPC tx with the real event", () => {
    const recs = decodeRpcTransaction(
      { status: "SUCCESS", txHash: "122647c39635ef6cdab49b5e8c932612aba6fe4cb994a72a7f6dacda6949f9dd", ledger: 6446383, createdAt: 1798255455 },
      [REAL_EVENT],
      "CCS2VY3NOWFYXOLUEIC67XQNJVIY6JN4MR22XABIZUXZXLFWIIGMUZI4",
      { [TOKEN]: TOKEN_REGISTRY.DEMOX402! },
      "testnet",
    );
    expect(recs.length).toBe(1);
    expect(recs[0]!.protocol).toBe("x402");
    expect(recs[0]!.tokenSymbol).toBe("DEMOX402");
    expect(recs[0]!.amountHuman).toBe("17.9678891");
    expect(recs[0]!.amountUsd).toBe("17.9678891");
    expect(recs[0]!.txHash).toBe("122647c39635ef6cdab49b5e8c932612aba6fe4cb994a72a7f6dacda6949f9dd");
  });

  it("skips failed transactions", () => {
    const recs = decodeRpcTransaction(
      { status: "FAILED", txHash: "abc", ledger: 100, createdAt: 1700000000 },
      [REAL_EVENT],
      "CCS2VY3NOWFYXOLUEIC67XQNJVIY6JN4MR22XABIZUXZXLFWIIGMUZI4",
      {},
      "testnet",
    );
    expect(recs.length).toBe(0);
  });
});
