/** SQLite storage for decoded payments (better-sqlite3). */
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { PaymentRecord } from "../types.js";

export class PaymentsDb {
  private db: Database.Database;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tx_hash TEXT NOT NULL,
        network TEXT NOT NULL,
        contract_id TEXT NOT NULL,
        payer TEXT NOT NULL,
        merchant TEXT NOT NULL,
        token_address TEXT NOT NULL,
        token_symbol TEXT NOT NULL,
        amount_raw TEXT NOT NULL,
        amount_human TEXT NOT NULL,
        amount_usd TEXT,
        service TEXT NOT NULL,
        protocol TEXT NOT NULL,
        source TEXT NOT NULL,
        ledger INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(tx_hash, payer, merchant, amount_raw, service)
      );
      CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);
      CREATE INDEX IF NOT EXISTS idx_payments_payer ON payments(payer);
      CREATE INDEX IF NOT EXISTS idx_payments_merchant ON payments(merchant);
      CREATE INDEX IF NOT EXISTS idx_payments_symbol ON payments(token_symbol);
    `);
  }

  insertMany(records: PaymentRecord[]): number {
    if (records.length === 0) return 0;
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO payments
        (tx_hash, network, contract_id, payer, merchant, token_address,
         token_symbol, amount_raw, amount_human, amount_usd, service,
         protocol, source, ledger, created_at)
      VALUES
        (@txHash, @network, @contractId, @payer, @merchant, @tokenAddress,
         @tokenSymbol, @amountRaw, @amountHuman, @amountUsd, @service,
         @protocol, @source, @ledger, @createdAt)
    `);
    let inserted = 0;
    const run = this.db.transaction((recs: PaymentRecord[]) => {
      for (const r of recs) inserted += stmt.run(r).changes;
    });
    run(records);
    return inserted;
  }

  count(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM payments").get() as { n: number }).n;
  }
}
