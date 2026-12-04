import { defineChain, type Chain } from "viem";

/** Robinhood Chain (Arbitrum Orbit L2). Gas token: ETH. Pons v2 is deployed here. */
export const robinhoodMainnet = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

export const robinhoodTestnet = defineChain({
  id: 46630,
  name: "Robinhood Chain Testnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.testnet.chain.robinhood.com"] } },
  testnet: true,
});

/** Local Hardhat fork of Robinhood mainnet. chainId 31337 so it can never be confused with mainnet. */
export const robinhoodFork = defineChain({
  id: 31337,
  name: "Robinhood (local fork)",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
  testnet: true,
});

export type NetworkName = "fork" | "testnet" | "mainnet";

export class MainnetNotAllowedError extends Error {
  constructor() {
    super("Mainnet is disabled. Set ALLOW_MAINNET=true only with explicit approval.");
    this.name = "MainnetNotAllowedError";
  }
}

export interface NetworkConfig {
  name: NetworkName;
  chain: Chain;
  rpcUrl: string;
  /** Chain whose Pons contracts are used (the fork uses mainnet contracts). */
  contractsChainId: number;
}

/**
 * Resolve network config. Throws unless mainnet is explicitly allowed. This is the single gate
 * every server/client path goes through (rule 5: testnet/fork first).
 */
export function resolveNetwork(
  name: string | undefined,
  opts: { allowMainnet?: boolean; rpc?: Partial<Record<NetworkName, string>> } = {},
): NetworkConfig {
  const n = (name ?? "fork") as NetworkName;
  switch (n) {
    case "fork":
      return { name: n, chain: withRpc(robinhoodFork, opts.rpc?.fork), rpcUrl: opts.rpc?.fork ?? robinhoodFork.rpcUrls.default.http[0], contractsChainId: robinhoodMainnet.id };
    case "testnet":
      return { name: n, chain: withRpc(robinhoodTestnet, opts.rpc?.testnet), rpcUrl: opts.rpc?.testnet ?? robinhoodTestnet.rpcUrls.default.http[0], contractsChainId: robinhoodTestnet.id };
    case "mainnet":
      if (!opts.allowMainnet) throw new MainnetNotAllowedError();
      return { name: n, chain: withRpc(robinhoodMainnet, opts.rpc?.mainnet), rpcUrl: opts.rpc?.mainnet ?? robinhoodMainnet.rpcUrls.default.http[0], contractsChainId: robinhoodMainnet.id };
    default:
      throw new Error(`Unknown network "${name}". Use fork | testnet | mainnet.`);
  }
}

function withRpc(chain: Chain, url?: string): Chain {
  if (!url) return chain;
  return { ...chain, rpcUrls: { default: { http: [url] } } };
}
