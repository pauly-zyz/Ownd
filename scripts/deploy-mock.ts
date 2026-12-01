/**
 * Deploy the TESTNET-ONLY MockMontra.
 *   npm run mock:deploy -- --network testnet   (needs DEPLOYER_PRIVATE_KEY in .env.local, funded with testnet HYPE)
 *   npm run mock:deploy -- --network fork      (uses the public Hardhat dev key; local only)
 * Refuses Elysium mainnet unconditionally. Prints the env overrides to use.
 */
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { elysiumFork, elysiumTestnet } from "../src/core/chains";

export async function deployMock(network: "fork" | "testnet", key?: Hex) {
  const chain = network === "fork" ? { ...elysiumFork, rpcUrls: { default: { http: [process.env.LOCAL_FORK_RPC_URL ?? "http://127.0.0.1:8545"] } } } : elysiumTestnet;
  const pk = network === "fork" ? ("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex) : key;
  if (!pk) throw new Error("DEPLOYER_PRIVATE_KEY is not set (put it in .env.local, never commit it)");
  const pub = createPublicClient({ chain, transport: http() });
  const id = await pub.getChainId();
  if (id === 99901) throw new Error("Refusing to deploy a mock to Elysium MAINNET");
  if (id !== chain.id) throw new Error(`RPC chainId ${id} != expected ${chain.id}`);
  const art = JSON.parse(readFileSync(new URL("../contracts/out/MockMontra.json", import.meta.url), "utf8"));
  const wallet = createWalletClient({ chain, transport: http(), account: privateKeyToAccount(pk) });
  const hash = await wallet.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [] });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (!r.contractAddress) throw new Error("deploy failed");
  return r.contractAddress;
}

if (process.argv[1]?.endsWith("deploy-mock.ts")) {
  const network = (process.argv[process.argv.indexOf("--network") + 1] ?? "testnet") as "fork" | "testnet";
  if (network !== "fork" && network !== "testnet") throw new Error("--network must be fork or testnet");
  deployMock(network, process.env.DEPLOYER_PRIVATE_KEY as Hex | undefined).then((a) => {
    console.log(`MockMontra deployed on ${network}: ${a}\nSet in .env.local:\n  NEXT_PUBLIC_NETWORK=${network}\n  MONTRA_FACTORY_OVERRIDE=${a}\n  MONTRA_HOOK_OVERRIDE=${a}`);
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
