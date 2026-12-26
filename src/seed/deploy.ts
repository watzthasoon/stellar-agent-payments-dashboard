/**
 * Deployment: creates funded testnet accounts, deploys a demo token (SAC) and
 * the demo x402 contract, then writes the artifacts to DEPLOYMENT.json.
 * Requires the Stellar CLI (v30+) and Rust toolchain to build the wasm
 * (`stellar contract build` in contracts/demo-x402).
 */
import { execSync } from "node:child_process";
import { writeFileSync, existsSync } from "node:fs";

const sh = (cmd: string): string => execSync(cmd, { encoding: "utf8" }).trim();

export function deploy(): {
  x402ContractId: string;
  demoTokenContractId: string;
  demoTokenAsset: string;
} {
  console.log("[deploy] ensuring keys...");
  for (const key of ["agent-x402", "merchant-x402"]) {
    if (!existsSync(`${process.env.HOME}/.config/stellar/identity/${key}.toml`)) {
      sh(`stellar keys generate ${key}`);
      sh(`stellar keys fund ${key} --network testnet`);
    }
  }

  console.log("[deploy] building wasm...");
  sh(`sh -c 'cd contracts/demo-x402 && stellar contract build'`);

  console.log("[deploy] deploying demo token (SAC DEMOX402)...");
  const issuer = sh(`stellar keys address merchant-x402`);
  const demoTokenContractId = sh(
    `stellar contract asset deploy --asset DEMOX402:${issuer} --source-account merchant-x402 --network testnet`,
  );
  console.log(`[deploy] token contract: ${demoTokenContractId}`);

  console.log("[deploy] deploying demo x402 contract...");
  const x402ContractId = sh(
    `stellar contract deploy --wasm contracts/demo-x402/target/wasm32v1-none/release/demo_x402.wasm --source-account agent-x402 --network testnet`,
  );
  console.log(`[deploy] x402 contract: ${x402ContractId}`);

  writeFileSync(
    "DEPLOYMENT.json",
    JSON.stringify(
      {
        network: "testnet",
        deployedAt: new Date().toISOString(),
        x402ContractId,
        demoTokenContractId,
        demoTokenAsset: `DEMOX402:${issuer}`,
        issuerAddress: issuer,
        agentAccounts: ["agent-x402", "agent-x402-2", "agent-x402-3"],
        merchantAccounts: ["merchant-x402", "merchant-x402-b", "merchant-x402-c"],
      },
      null,
      2,
    ),
  );
  console.log("[deploy] wrote DEPLOYMENT.json");
  return { x402ContractId, demoTokenContractId, demoTokenAsset: `DEMOX402:${issuer}` };
}

if (process.argv[1]?.endsWith("deploy.ts")) deploy();
