/**
 * Minimal, dependency-free XDR reader for the exact subset of Stellar XDR
 * the indexer needs: ScVal, ScAddress, and ContractEvent.
 * Keeps decoding deterministic and unit-testable without heavyweight SDK types.
 */

export class XdrReader {
  private buf: Uint8Array;
  private offset = 0;

  constructor(base64: string) {
    this.buf = Buffer.from(base64, "base64");
  }

  private take(n: number): Uint8Array {
    if (this.offset + n > this.buf.length) throw new Error("unexpected end of XDR");
    const slice = this.buf.subarray(this.offset, this.offset + n);
    this.offset += n;
    return slice;
  }

  u32(): number {
    const b = this.take(4);
    return (b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!;
  }

  i32(): number {
    return this.u32() | 0;
  }

  u64(): bigint {
    const b = this.take(8);
    let v = 0n;
    for (const byte of b) v = (v << 8n) | BigInt(byte);
    return v;
  }

  i128(): bigint {
    // two hyper words: hi (i64) then lo (u64)
    const hiBytes = this.take(8);
    let hi = 0n;
    for (const byte of hiBytes) hi = (hi << 8n) | BigInt(byte);
    const lo = this.u64();
    return (hi << 64n) | lo;
  }

  opaque(n: number): Uint8Array {
    return this.take(n);
  }

  /** XDR variable-length opaque (padded to 4). */
  varOpaque(): Uint8Array {
    const len = this.u32();
    const bytes = this.take(len);
    this.offset = Math.ceil(this.offset / 4) * 4;
    return bytes;
  }

  /** XDR string / symbol payload as UTF-8. */
  string(): string {
    return Buffer.from(this.varOpaque()).toString("utf8");
  }

  get atEnd(): boolean {
    return this.offset >= this.buf.length;
  }
}

export const SCV = {
  BOOL: 0,
  VOID: 1,
  ERROR: 2,
  U32: 3,
  I32: 4,
  U64: 5,
  I64: 6,
  TIMEPOINT: 7,
  DURATION: 8,
  U128: 9,
  I128: 10,
  U256: 11,
  I256: 12,
  BYTES: 13,
  STRING: 14,
  SYMBOL: 15,
  VEC: 16,
  ADDRESS: 17,
  LEDGER_KEY_NONCE: 18,
  LEDGER_KEY_CONTRACT_CODE: 19,
} as const;

export const SC_ADDRESS_ACCOUNT = 0;
export const SC_ADDRESS_CONTRACT = 1;

/** Stellar StrKey encoding (pure JS, standard implementation). */
const KEY_ED25519 = 6 << 3; // 'G' family version byte
const KEY_CONTRACT = 2 << 3; // 'C' family version byte

function base32Encode(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0n;
  let out = "";
  for (const byte of bytes) bits = (bits << 8n) | BigInt(byte);
  const totalBits = bytes.length * 8;
  let n = bits;
  let len = totalBits;
  while (len >= 5) {
    len -= 5;
    out += alphabet[Number((n >> BigInt(len)) & 31n)];
  }
  if (len > 0) out += alphabet[Number((n & ((1n << BigInt(len)) - 1n)) << BigInt(5 - len))];
  return out;
}

/** CRC16-XModem (Stellar StrKey checksum). */
function crc16xmodem(bytes: Uint8Array): number {
  let crc = 0x0000;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc;
}

/** Encode a 32-byte payload into a StrKey ('G...' account or 'C...' contract). */
export function strKey(versionByte: number, payload: Uint8Array): string {
  const toHash = new Uint8Array(1 + payload.length);
  toHash[0] = versionByte;
  toHash.set(payload, 1);
  const crc = crc16xmodem(toHash);
  const full = new Uint8Array(1 + payload.length + 2);
  full[0] = versionByte;
  full.set(payload, 1);
  full[1 + payload.length] = (crc >> 8) & 0xff;
  full[1 + payload.length + 1] = crc & 0xff;
  return base32Encode(full);
}

export function accountIdFromBytes(bytes: Uint8Array): string {
  return strKey(KEY_ED25519, bytes);
}

export function contractIdFromBytes(bytes: Uint8Array): string {
  return strKey(KEY_CONTRACT, bytes);
}

export interface ScValParsed {
  type: number;
  value: unknown;
}

/** Decode one ScVal at the reader's current position. */
export function readScVal(r: XdrReader): ScValParsed {
  const type = r.u32();
  switch (type) {
    case SCV.BOOL:
      return { type, value: r.u32() === 1 };
    case SCV.VOID:
      return { type, value: null };
    case SCV.ERROR:
      return { type, value: r.u32() };
    case SCV.U32:
      return { type, value: r.u32() };
    case SCV.I32:
      return { type, value: r.i32() };
    case SCV.U64:
      return { type, value: r.u64() };
    case SCV.I64:
      return { type, value: r.u64() };
    case SCV.TIMEPOINT:
    case SCV.DURATION:
      return { type, value: r.u64() };
    case SCV.U128:
    case SCV.I128:
      return { type, value: r.i128() };
    case SCV.U256:
    case SCV.I256: {
      let v = 0n;
      for (let i = 0; i < 4; i++) v = (v << 64n) | r.u64();
      return { type, value: v };
    }
    case SCV.BYTES:
      return { type, value: Buffer.from(r.varOpaque()).toString("base64") };
    case SCV.STRING:
    case SCV.SYMBOL:
      return { type, value: r.string() };
    case SCV.VEC: {
      const len = r.u32();
      const out: ScValParsed[] = [];
      for (let i = 0; i < len; i++) out.push(readScVal(r));
      return { type, value: out };
    }
    case SCV.ADDRESS: {
      const kind = r.u32();
      if (kind === SC_ADDRESS_ACCOUNT) {
        r.u32(); // PublicKeyType enum = 0
        return { type, value: accountIdFromBytes(r.opaque(32)) };
      }
      if (kind === SC_ADDRESS_CONTRACT) {
        return { type, value: contractIdFromBytes(r.opaque(32)) };
      }
      throw new Error(`unknown address kind ${kind}`);
    }
    case SCV.LEDGER_KEY_NONCE:
      return { type, value: r.u64() };
    case SCV.LEDGER_KEY_CONTRACT_CODE:
      return { type, value: null };
    default:
      throw new Error(`unknown ScVal type ${type}`);
  }
}

export interface ContractEventParsed {
  contractId: string;
  eventType: number; // 0 system, 1 contract, 2 diagnostic
  topics: ScValParsed[];
  data: ScValParsed[];
}

/** Decode a base64 ContractEvent (Protocol >= 20 shape). */
export function readContractEvent(base64: string): ContractEventParsed {
  const r = new XdrReader(base64);
  r.u32(); // ext
  const contractId = contractIdFromBytes(r.opaque(32));
  const eventType = r.u32();
  const bodySwitch = r.u32(); // 0 = v0
  if (bodySwitch !== 0) throw new Error(`unknown contract event body ${bodySwitch}`);
  const len = r.u32();
  const topics: ScValParsed[] = [];
  for (let i = 0; i < len; i++) topics.push(readScVal(r));
  const dlen = r.u32();
  const data: ScValParsed[] = [];
  for (let i = 0; i < dlen; i++) data.push(readScVal(r));
  return { contractId, eventType, topics, data };
}
