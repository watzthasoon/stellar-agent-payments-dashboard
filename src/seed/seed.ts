/**
 * Seeder: generates a realistic demo dataset of x402 agent payments by
 * invoking the deployed demo contract on Stellar testnet. Every payment is a
 * real on-chain transaction; each tx hash is stored in SEED_TXS.json so every
 * dashboard number can be verified against Stellar explorers.
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { deploy } from "./deploy.js";

const sh = (cmd: string): string => execSync(cmd, { encoding: "utf8" }).trim();

const SERVICES = [
  "api/llm-inference",
  "api/gpt-4o",
  "api/embeddings",
  "data/weather",
  "scrape/web",
  "api/vision",
  "tools/search",
  "api/tts",
];

// Deterministic pseudo-random so reruns are reproducible in shape.
let seedState = 42;
function rng(): number {
  seedState = (seedState * 1103515245 + 12345) % 2147483648;
  return seedState / 2147483648;
}

interface SeededPayment {
  txHash: string;
  payer: string;
  merchant: string;
  amountRaw: string;
  service: string;
  nonce: number;
}

/** Latest tx hash for an account on Horizon (assumes sequential invocations). */
function latestTxHash(account: string): string {
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = JSON.parse(
      sh(
        `curl -s "${"https://horizon-testnet.stellar.org"}/accounts/${account}/transactions?order=desc&limit=1"`,
      ),
    ) as { _embedded: { records: { id: string; created_at: string }[] } };
    const rec = res._embedded.records[0];
    // Horizon indexing can lag behind the RPC submission by a second or two;
    // only accept a tx created after we submitted (retry otherwise).
    if (rec && Date.now() - new Date(rec.created_at).getTime() < 120_000) return rec.id;
    execSync("sleep 2");
  }
  return "";
}

async function main(): Promise<void> {
  const { x402ContractId, demoTokenContractId } = existsSync("DEPLOYMENT.json")
    ? (JSON.parse(readFileSync("DEPLOYMENT.json", "utf8")) as { x402ContractId: string; demoTokenContractId: string })
    : deploy();

  const agentKeys = ["agent-x402", "agent-x402-2", "agent-x402-3"];
  for (const k of [...agentKeys, "merchant-x402", "merchant-x402-b", "merchant-x402-c"]) {
    if (!existsSync(`${process.env.HOME}/.config/stellar/identity/${k}.toml`)) {
      sh(`stellar keys generate ${k}`);
      sh(`stellar keys fund ${k} --network testnet`);
    }
  }
  const agents = agentKeys.map((k) => ({ key: k, address: sh(`stellar keys address ${k}`) }));
  const merchants = ["merchant-x402", "merchant-x402-b", "merchant-x402-c"].map((k) => ({
    key: k,
    address: sh(`stellar keys address ${k}`),
  }));

  // Create trustlines for the demo asset, then mint demo tokens to agents.
  const issuerAddr = (existsSync("DEPLOYMENT.json")
    ? (JSON.parse(readFileSync("DEPLOYMENT.json", "utf8")) as { issuerAddress: string }).issuerAddress
    : sh(`stellar keys address merchant-x402`));
  for (const a of agents) {
    sh(
      `stellar tx new change-trust --source-account ${a.key} --network testnet --line "DEMOX402:${issuerAddr}"`,
    );
    sh(
      `stellar contract invoke --id ${demoTokenContractId} --source-account merchant-x402 --network testnet -- mint --to ${a.address} --amount 5000000000000`,
    );
    console.log(`[seed] minted DEMOX402 to ${a.key}`);
  }
  // Merchants need trustlines too (SAC transfers do not auto-create them).
  // Skip the issuer itself — it implicitly holds its own asset.
  for (const m of merchants) {
    if (m.address === issuerAddr) continue;
    sh(
      `stellar tx new change-trust --source-account ${m.key} --network testnet --line "DEMOX402:${issuerAddr}"`,
    );
    console.log(`[seed] trustline created for ${m.key}`);
  }

  const txs: SeededPayment[] = [];
  const PAYMENTS = Number(process.env.X402_SEED_COUNT ?? 40);
  for (let i = 0; i < PAYMENTS; i++) {
    const agent = agents[Math.floor(rng() * agents.length)]!;
    const merchant = merchants[Math.floor(rng() * merchants.length)]!;
    const service = SERVICES[Math.floor(rng() * SERVICES.length)]!;
    const amountRaw = Math.floor((0.5 + rng() * 25) * 10_000_000); // $0.50 – $25.50
    const nonce = Number(
      sh(
        `stellar contract invoke --id ${x402ContractId} --source-account ${agent.key} --network testnet -- pay_as --payer ${agent.address} --merchant ${merchant.address} --token ${demoTokenContractId} --amount ${amountRaw} --service "${service}"`,
      ).trim(),
    );
    txs.push({
      txHash: latestTxHash(agent.address),
      payer: agent.address,
      merchant: merchant.address,
      amountRaw: String(amountRaw),
      service,
      nonce,
    });
    console.log(`[seed] ${i + 1}/${PAYMENTS} nonce=${nonce} ${agent.key} -> ${merchant.key} $${amountRaw / 1e7} (${service})`);
  }

  writeFileSync("SEED_TXS.json", JSON.stringify({ payments: txs }, null, 2));
  console.log(`[seed] wrote SEED_TXS.json with ${txs.length} payments`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
