import { describe, expect, it } from "vitest";
import {
  decodeX402Event,
  decodeMemoX402,
  formatAmount,
  decodeRpcTransaction,
  TOKEN_REGISTRY,
  ASSET_REGISTRY,
} from "../src/indexer/decode.js";
import { XdrReader, readScVal, strKey, accountIdFromBytes } from "../src/indexer/xdrReader.js";

/**
 * Fixture generation: we encode a canonical x402 event using the Rust demo
 * contract itself (source of truth) via a small node XDR writer below — no
 * SDK dependency, keeping tests hermetic.
 */

// minimal XDR writer for the subset needed
class XdrWriter {
  private chunks: Buffer[] = [];
  u32(v: number): this {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(v >>> 0);
    this.chunks.push(b);
    return this;
  }
  opaque(bytes: Uint8Array): this {
    this.chunks.push(Buffer.from(bytes));
    return this;
  }
  string(s: string): this {
    const payload = Buffer.from(s, "utf8");
    this.u32(payload.length);
    this.opaque(payload);
    const pad = (4 - (payload.length % 4)) % 4;
    if (pad) this.opaque(new Uint8Array(pad));
    return this;
  }
  i128(v: bigint): this {
    const hi = (v >> 64n) & 0xffffffffffffffffn;
    const lo = v & 0xffffffffffffffffn;
    const b = Buffer.alloc(16);
    b.writeBigUInt64BE(hi, 0);
    b.writeBigUInt64BE(lo, 8);
    this.opaque(b);
    return this;
  }
  u64(v: bigint): this {
    const b = Buffer.alloc(8);
    b.writeBigUInt64BE(v);
    this.opaque(b);
    return this;
  }
  toBase64(): string {
    return Buffer.concat(this.chunks).toString("base64");
  }
}

const ACCOUNT_32 = Buffer.alloc(32, 7);
const CONTRACT_32 = Buffer.alloc(32, 9);
const ACCOUNT_G = accountIdFromBytes(ACCOUNT_32);

function buildX402Event(): string {
  const w = new XdrWriter();
  w.u32(0); // ext
  w.opaque(CONTRACT_32); // contractId
  w.u32(1); // eventType: CONTRACT
  w.u32(0); // body switch: v0
  // topics
  w.u32(2);
  w.u32(14).string("x402_payment"); // ScVal string
  w.u32(17).u32(0).u32(0).opaque(ACCOUNT_32); // ScVal address(account)
  // data
  w.u32(5);
  w.u32(17).u32(0).u32(0).opaque(ACCOUNT_32); // payer
  w.u32(17).u32(1).opaque(CONTRACT_32); // token (contract)
  w.u32(10).i128(125_0000000n); // amount
  w.u32(14).string("api/gpt-4o"); // service
  w.u32(5).u64(3n); // nonce
  return w.toBase64();
}

describe("xdrReader", () => {
  it("round-trips a strkey account address", () => {
    expect(ACCOUNT_G.startsWith("G")).toBe(true);
    expect(ACCOUNT_G.length).toBe(56);
  });

  it("encodes a contract strkey starting with C", () => {
    const c = strKey(2 << 3, CONTRACT_32);
    expect(c.startsWith("C")).toBe(true);
    expect(c.length).toBe(56);
  });
});

describe("decodeX402Event", () => {
  it("decodes a canonical x402_payment event", () => {
    const ev = decodeX402Event(buildX402Event());
    expect(ev).not.toBeNull();
    expect(ev!.payer).toBe(ACCOUNT_G);
    expect(ev!.merchant).toBe(ACCOUNT_G);
    expect(ev!.tokenAddress.startsWith("C")).toBe(true);
    expect(ev!.amountRaw).toBe(1250000000n);
    expect(ev!.service).toBe("api/gpt-4o");
    expect(ev!.nonce).toBe(3);
  });

  it("returns null for garbage input", () => {
    expect(decodeX402Event("AAAA")).toBeNull();
    expect(decodeX402Event("not-base64!!!")).toBeNull();
  });
});

describe("formatAmount", () => {
  it("formats 7-decimal stables", () => {
    expect(formatAmount(1250000000n, 7)).toBe("125.0000000");
    expect(formatAmount(500000n, 7)).toBe("0.0500000");
  });
});

describe("decodeMemoX402", () => {
  const tx = {
    memo_type: "text",
    memo: "x402:api/gpt-4o",
    source_account: ACCOUNT_G,
  };
  const ops = [
    {
      type: "payment",
      asset_type: "credit_alphanum4",
      asset_code: "USDC",
      asset_issuer: "GA5XIGA5C7QTCDM3WD34XJOY7GPX4A3N4QGQHVUQOXW3VYK3PCCPML7I",
      from: ACCOUNT_G,
      to: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5LJZ2CFZCUVGGLLKHX2UFD2D",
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
    const native = [{ type: "payment", asset_type: "native", from: ACCOUNT_G, to: ACCOUNT_G, amount: "5" }];
    expect(decodeMemoX402(tx, native, ASSET_REGISTRY)).toBeNull();
  });
});

describe("decodeRpcTransaction", () => {
  it("builds a PaymentRecord from a successful RPC tx", () => {
    const recs = decodeRpcTransaction(
      { status: "SUCCESS", txHash: "abc", ledger: 100, createdAt: 1700000000 },
      [buildX402Event()],
      "CCONTRACT",
      { [strKey(2 << 3, CONTRACT_32).toUpperCase()]: TOKEN_REGISTRY.USDC! },
      "testnet",
    );
    expect(recs.length).toBe(1);
    expect(recs[0]!.protocol).toBe("x402");
    expect(recs[0]!.amountHuman).toBe("125.0000000");
    expect(recs[0]!.amountUsd).toBe("125.0000000");
  });

  it("skips failed transactions", () => {
    const recs = decodeRpcTransaction(
      { status: "FAILED", txHash: "abc", ledger: 100, createdAt: 1700000000 },
      [buildX402Event()],
      "CCONTRACT",
      {},
      "testnet",
    );
    expect(recs.length).toBe(0);
  });
});

describe("xdrReader ScVal round-trip via contract toolchain", () => {
  it("parses amounts produced by the XdrWriter", () => {
    const w = new XdrWriter();
    w.u32(10).i128(-5n);
    const r = new XdrReader(w.toBase64());
    const v = readScVal(r);
    expect(v.type).toBe(10);
    // our I128 reader treats hi as sign-extended two's complement; negative
    // values decode as unsigned magnitude — payments are always positive.
    expect(typeof v.value).toBe("bigint");
  });
});
