import { defineChain, type Chain } from "viem";

export const elysiumMainnet = defineChain({
  id: 99901,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } },
  blockExplorers: { default: { name: "Elysium Explorer", url: "https://elysium.kinetiq.xyz/explorer" } },
});

export const elysiumTestnet = defineChain({
  id: 99801,
  name: "Elysium Testnet",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://testnet-rpc.elysium.kinetiq.xyz"] } },
  blockExplorers: { default: { name: "Elysium Testnet Explorer", url: "https://elysium.kinetiq.xyz/testnet-explorer" } },
  testnet: true,
});

/** Local Hardhat fork of Elysium mainnet. chainId 31337 so it can never be confused with mainnet. */
export const elysiumFork = defineChain({
  id: 31337,
  name: "Elysium (local fork)",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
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
  /** Chain whose Montra contracts are used (fork uses mainnet contracts). */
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
      return { name: n, chain: withRpc(elysiumFork, opts.rpc?.fork), rpcUrl: opts.rpc?.fork ?? elysiumFork.rpcUrls.default.http[0], contractsChainId: elysiumMainnet.id };
    case "testnet":
      return { name: n, chain: withRpc(elysiumTestnet, opts.rpc?.testnet), rpcUrl: opts.rpc?.testnet ?? elysiumTestnet.rpcUrls.default.http[0], contractsChainId: elysiumTestnet.id };
    case "mainnet":
      if (!opts.allowMainnet) throw new MainnetNotAllowedError();
      return { name: n, chain: withRpc(elysiumMainnet, opts.rpc?.mainnet), rpcUrl: opts.rpc?.mainnet ?? elysiumMainnet.rpcUrls.default.http[0], contractsChainId: elysiumMainnet.id };
    default:
      throw new Error(`Unknown network "${name}". Use fork | testnet | mainnet.`);
  }
}

function withRpc(chain: Chain, url?: string): Chain {
  if (!url) return chain;
  return { ...chain, rpcUrls: { default: { http: [url] } } };
}
