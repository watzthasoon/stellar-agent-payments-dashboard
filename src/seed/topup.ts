/**
 * Top-up: submits `count` additional x402 payments through the deployed demo
 * contract, for cases where earlier seed submissions did not land on-chain
 * (e.g. a recorded tx hash turned out to be an older transaction due to a
 * Horizon race). Ground truth is always the chain, never the manifest.
 */
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const sh = (cmd: string): string => execSync(cmd, { encoding: "utf8" }).trim();
const { x402ContractId, demoTokenContractId } = JSON.parse(readFileSync("DEPLOYMENT.json", "utf8")) as {
  x402ContractId: string;
  demoTokenContractId: string;
};

const SERVICES = ["api/llm-inference", "api/gpt-4o", "api/embeddings", "data/weather", "scrape/web", "api/vision", "tools/search", "api/tts"];
const AGENTS = ["agent-x402", "agent-x402-2", "agent-x402-3"];
const MERCHANTS = ["merchant-x402", "merchant-x402-b", "merchant-x402-c"];

const count = Number(process.argv[2] ?? 10);
let state = Date.now() % 2147483647;
const rng = (): number => {
  state = (state * 1103515245 + 12345) % 2147483648;
  return state / 2147483648;
};

for (let i = 0; i < count; i++) {
  const agent = AGENTS[Math.floor(rng() * AGENTS.length)]!;
  const merchant = MERCHANTS[Math.floor(rng() * MERCHANTS.length)]!;
  const service = SERVICES[Math.floor(rng() * SERVICES.length)]!;
  const amountRaw = Math.floor((0.5 + rng() * 25) * 10_000_000);
  const addr = (k: string): string => sh(`stellar keys address ${k}`);
  const nonce = sh(
    `stellar contract invoke --id ${x402ContractId} --source-account ${agent} --network testnet -- pay_as --payer ${addr(agent)} --merchant ${addr(merchant)} --token ${demoTokenContractId} --amount ${amountRaw} --service "${service}"`,
  ).trim();
  console.log(`[topup] ${i + 1}/${count} nonce=${nonce} ${agent} -> ${merchant} $${amountRaw / 1e7} (${service})`);
}
console.log(`[topup] done — rerun indexer to pick up the new payments`);
