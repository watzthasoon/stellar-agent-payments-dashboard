/**
 * Thin, typed wrapper over stellar-sdk XDR decoding (runtime-proven against
 * Protocol 30 on-chain payloads). Centralizes all XDR access in one module so
 * the decoding logic stays testable and SDK-version churn is contained.
 */
import { xdr, StrKey } from "stellar-sdk";

export interface DecodedEvent {
  eventType: string; // "contract" | "system" | "diagnostic"
  contractId: string;
  topics: ScVal[];
  data: ScVal[];
}

export type ScVal =
  | { type: "string"; value: string }
  | { type: "symbol"; value: string }
  | { type: "address"; value: string }
  | { type: "i128"; value: bigint }
  | { type: "u64"; value: bigint }
  | { type: "vec"; value: ScVal[] }
  | { type: "other" };

/** Decode a base64 ContractEvent (Protocol 30 shape). */
export function decodeContractEvent(base64: string): DecodedEvent | null {
  let ev: import("stellar-sdk").xdr.ContractEvent;
  try {
    ev = xdr.ContractEvent.fromXDR(base64, "base64");
  } catch {
    return null;
  }
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const anyEv = ev as any;
  const eventType = anyEv.type().name as string;
  let contractId = "";
  try {
    const cid = anyEv.contractId?.();
    if (cid) contractId = StrKey.encodeContract(cid);
  } catch {
    /* system events may have no contractId */
  }
  const v0 = anyEv.body()?.value();
  const topics: ScVal[] = (v0?.topics?.() ?? []).map((t: any) => {
    try {
      return decodeScVal(t);
    } catch {
      return { type: "other" } as ScVal;
    }
  });
  // Event data: ScVal (typically scvVec wrapping the payload tuple).
  const dataVal = v0?.data?.() as any;
  const data: ScVal[] = (() => {
    try {
      return dataVal?.switch?.().name === "scvVec"
        ? (dataVal.value() as any[]).map((t: any) => {
            try {
              return decodeScVal(t);
            } catch {
              return { type: "other" } as ScVal;
            }
          })
        : [decodeScVal(dataVal)];
    } catch {
      return [];
    }
  })();
  return { eventType, contractId, topics, data };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function decodeScVal(sc: any): ScVal {
  const name = sc?.switch?.().name as string | undefined;
  switch (name) {
    case "scvString":
    case "scvSymbol": {
      const v = sc.str();
      return { type: name === "scvString" ? "string" : "symbol", value: typeof v === "string" ? v : Buffer.from(v as any).toString("utf8") };
    }
    case "scvAddress": {
      const addr = sc.address();
      if (addr.switch().name === "scAddressTypeAccount") {
        return { type: "address", value: StrKey.encodeEd25519PublicKey(addr.accountId().ed25519()) };
      }
      return { type: "address", value: StrKey.encodeContract(addr.contractId()) };
    }
    case "scvI128": {
      const i = sc.i128();
      const hi = BigInt(i.hi().toString());
      const lo = BigInt(i.lo().toString());
      // amounts are non-negative in practice; hi is the signed high word
      const value = hi < 0n ? -(((-hi - 1n) << 64n) | ~lo & 0xffff_ffff_ffff_ffffn) - 1n : (hi << 64n) | lo;
      return { type: "i128", value };
    }
    case "scvU64":
      return { type: "u64", value: BigInt(sc.u64().toString()) };
    case "scvVec":
      return { type: "vec", value: (sc.value() as any[]).map((t: any) => decodeScVal(t)) };
    default:
      return { type: "other" };
  }
}
