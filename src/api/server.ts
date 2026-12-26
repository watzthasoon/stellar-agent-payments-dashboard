/** REST analytics API + static dashboard (Express 5). */
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { config } from "../config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface AggRow {
  address: string;
  n: number;
  total_usd: string | null;
  usd: number;
}

function fmtNum(v: number): string {
  return v.toFixed(2);
}

function openDb(): Database.Database {
  return new Database(config.dbPath, { readonly: true, fileMustExist: false });
}

export function buildApp(): express.Express {
  const db = openDb();
  const app = express();
  app.use(express.static(path.join(__dirname, "../../public")));

  app.get("/api/summary", (_req, res) => {
    const totals = db
      .prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(CAST(amount_usd AS REAL)),0) AS usd,
                COUNT(DISTINCT payer) AS agents, COUNT(DISTINCT merchant) AS merchants,
                MIN(created_at) AS first, MAX(created_at) AS last FROM payments`)
      .get() as { n: number; usd: number; agents: number; merchants: number; first: number | null; last: number | null };
    const protocols = db
      .prepare(`SELECT protocol, COUNT(*) AS n, COALESCE(SUM(CAST(amount_usd AS REAL)),0) AS usd
                FROM payments GROUP BY protocol`)
      .all() as { protocol: string; n: number; usd: number }[];
    const byProtocol: Record<string, { count: number; totalUsd: string }> = {};
    for (const p of protocols) byProtocol[p.protocol] = { count: p.n, totalUsd: fmtNum(p.usd) };
    res.json({
      network: config.network,
      totalVolumeUsd: fmtNum(totals.usd),
      txCount: totals.n,
      paymentCount: totals.n,
      uniqueAgents: totals.agents,
      uniqueMerchants: totals.merchants,
      firstPaymentAt: totals.first,
      lastPaymentAt: totals.last,
      byProtocol,
    });
  });

  app.get("/api/tokens", (_req, res) => {
    const rows = db
      .prepare(`SELECT token_symbol AS symbol, COUNT(*) AS n,
                COALESCE(SUM(CAST(amount_usd AS REAL)),0) AS usd
                FROM payments GROUP BY token_symbol ORDER BY usd DESC`)
      .all() as { symbol: string; n: number; usd: number }[];
    res.json(rows.map((r) => ({ symbol: r.symbol, count: r.n, totalUsd: fmtNum(r.usd) })));
  });

  app.get("/api/leaderboards", (req, res) => {
    const kind = req.query.kind === "merchant" ? "merchant" : "payer";
    const col = kind === "merchant" ? "merchant" : "payer";
    const rows = db
      .prepare(`SELECT ${col} AS address, COUNT(*) AS n,
                COALESCE(SUM(CAST(amount_usd AS REAL)),0) AS usd
                FROM payments GROUP BY ${col} ORDER BY usd DESC LIMIT 25`)
      .all() as AggRow[] & { address: string }[];
    res.json(rows.map((r) => ({ address: r.address, count: r.n, totalUsd: fmtNum(r.usd) })));
  });

  app.get("/api/series", (req, res) => {
    const bucket = req.query.bucket === "hour" ? "hour" : "day";
    const mask = bucket === "hour" ? "%Y-%m-%dT%H:00:00Z" : "%Y-%m-%dT00:00:00Z";
    const rows = db
      .prepare(`SELECT strftime('${mask}', created_at, 'unixepoch') AS bucket, COUNT(*) AS n,
                COALESCE(SUM(CAST(amount_usd AS REAL)),0) AS usd
                FROM payments GROUP BY bucket ORDER BY bucket`)
      .all() as { bucket: string; n: number; usd: number }[];
    res.json(rows.map((r) => ({ bucket: r.bucket, count: r.n, totalUsd: fmtNum(r.usd) })));
  });

  app.get("/api/payments", (req, res) => {
    const where: string[] = [];
    const params: Record<string, string | number> = {};
    if (req.query.token) {
      where.push("token_symbol = @token");
      params.token = String(req.query.token);
    }
    if (req.query.protocol) {
      where.push("protocol = @protocol");
      params.protocol = String(req.query.protocol);
    }
    if (req.query.address) {
      where.push("(payer = @address OR merchant = @address)");
      params.address = String(req.query.address);
    }
    const limit = Math.min(Number(req.query.limit ?? 100) || 100, 500);
    const q = `SELECT * FROM payments ${where.length ? "WHERE " + where.join(" AND ") : ""}
               ORDER BY created_at DESC LIMIT ${limit}`;
    res.json(db.prepare(q).all(params));
  });

  app.get("/api/network", async (_req, res) => {
    try {
      const r = await fetch(config.rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth", params: {} }),
      }).then((x) => (x.json() as Promise<{ result?: unknown }>));
      res.json({ rpc: config.rpcUrl, network: config.network, health: (r as { result?: unknown }).result ?? r });
    } catch (e) {
      res.status(502).json({ error: String(e) });
    }
  });

  return app;
}

export function main(): void {
  const app = buildApp();
  app.listen(config.port, () => {
    console.log(`[api] dashboard on http://localhost:${config.port} (network=${config.network})`);
  });
}

if (process.argv[1]?.endsWith("server.ts")) main();
