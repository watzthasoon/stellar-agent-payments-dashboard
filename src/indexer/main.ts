/** Indexer CLI entry: catch-up scan + optional polling. */
import { config } from "../config.js";
import { PaymentsDb } from "./db.js";
import { scanRpc, scanHorizon } from "./scan.js";

const INTERVAL_MS = 15_000;

function rpcGet<T>(method: string, params: unknown): Promise<T> {
  return fetch(config.rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }).then((r) => r.json() as Promise<{ result: T }>).then((r) => r.result);
}

async function main(): Promise<void> {
  if (!config.x402ContractId) {
    console.error("X402_CONTRACT_ID is not set. Deploy the demo contract first (npm run deploy:all) or export it.");
    process.exit(1);
  }
  const db = new PaymentsDb(config.dbPath);
  // Resolve a sensible scan window: explicit X402_START_LEDGER, else the last
  // ~2 hours of testnet ledgers (a full oldest-to-head scan is also possible
  // by setting X402_START_LEDGER to the oldest ledger).
  let startLedger = config.startLedger;
  if (!startLedger) {
    const health = await rpcGet<{ oldestLedger: number }>("getHealth", {});
    const latest = await rpcGet<{ sequence: number }>("getLatestLedger", {});
    startLedger = Math.max(health.oldestLedger, latest.sequence - 5_000);
    console.log(`[indexer] scan window start=${startLedger} latest=${latest.sequence}`);
  }

  console.log(`[indexer] network=${config.network} rpc=${config.rpcUrl}`);
  console.log(`[indexer] watching contract ${config.x402ContractId}`);

  async function catchUp(): Promise<void> {
    let lastCursor = startLedger ?? 0;
    let inserted = 0;
    const cur = await scanRpc(lastCursor, async (records) => {
      inserted += db.insertMany(records);
      return "continue";
    });
    if (cur) lastCursor = cur.cursor;
    const horizonPages = await scanHorizon(async (records) => {
      inserted += db.insertMany(records);
      return "stop"; // memo scan is best-effort on recent pages
    });
    console.log(`[indexer] inserted=${inserted} total=${db.count()} rpcCursor=${lastCursor} horizonPages=${horizonPages}`);
  }

  // eslint-disable-next-line no-constant-condition
  if (process.env.X402_POLL === "1") {
    while (true) {
      await catchUp();
      await new Promise((r) => setTimeout(r, INTERVAL_MS));
    }
  } else {
    await catchUp();
    console.log("[indexer] catch-up done (set X402_POLL=1 for continuous indexing)");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
