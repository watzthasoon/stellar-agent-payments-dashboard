/** Indexer CLI entry: catch-up scan + optional polling. */
import { config } from "../config.js";
import { PaymentsDb } from "./db.js";
import { scanRpc, scanHorizon } from "./scan.js";

const INTERVAL_MS = 15_000;

async function main(): Promise<void> {
  if (!config.x402ContractId) {
    console.error("X402_CONTRACT_ID is not set. Deploy the demo contract first (npm run deploy:all) or export it.");
    process.exit(1);
  }
  const db = new PaymentsDb(config.dbPath);
  const startLedger = config.startLedger ?? null;

  console.log(`[indexer] network=${config.network} rpc=${config.rpcUrl}`);
  console.log(`[indexer] watching contract ${config.x402ContractId}`);

  async function catchUp(once: boolean): Promise<void> {
    let lastCursor = startLedger ?? 0;
    let inserted = 0;
    const cur = await scanRpc(lastCursor, async (records) => {
      inserted += db.insertMany(records);
      return once && records.length === 0 ? "stop" : "continue";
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
      await catchUp(false);
      await new Promise((r) => setTimeout(r, INTERVAL_MS));
    }
  } else {
    await catchUp(true);
    console.log("[indexer] catch-up done (set X402_POLL=1 for continuous indexing)");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
