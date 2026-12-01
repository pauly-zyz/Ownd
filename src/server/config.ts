import { createPublicClient, http, type PublicClient } from "viem";
import { resolveNetwork, type NetworkConfig } from "../core/chains";
import { resolveMontraAddresses, type MontraAddresses } from "../core/montra/registry";
import { PumpfunResolver } from "../core/resolver/pumpfun";
import { FomoApiClient } from "../core/resolver/fomoapi";

export function network(): NetworkConfig {
  return resolveNetwork(process.env.NEXT_PUBLIC_NETWORK || process.env.NEXT_PUBLIC_DEFAULT_NETWORK, {
    allowMainnet: process.env.ALLOW_MAINNET === "true",
    rpc: {
      fork: process.env.LOCAL_FORK_RPC_URL,
      testnet: process.env.ELYSIUM_TESTNET_RPC_URL,
      mainnet: process.env.ELYSIUM_MAINNET_RPC_URL,
    },
  });
}

let pc: PublicClient | null = null;
export function publicClient(): PublicClient {
  if (!pc) {
    const n = network();
    pc = createPublicClient({ chain: n.chain, transport: http(n.rpcUrl, { batch: { batchSize: 25, wait: 16 }, retryCount: 3 }) }) as PublicClient;
  }
  return pc;
}

let addrs: Promise<MontraAddresses> | null = null;
export function montra(): Promise<MontraAddresses> {
  if (!addrs) {
    addrs = resolveMontraAddresses(publicClient(), {
      factory: process.env.MONTRA_FACTORY_OVERRIDE || undefined,
      hook: process.env.MONTRA_HOOK_OVERRIDE || undefined,
    }).catch((e) => {
      addrs = null;
      throw e;
    });
  }
  return addrs;
}

/**
 * Montra is only deployed on mainnet (and therefore the mainnet fork). On testnet it is usable
 * only with a MockMontra deployment configured via MONTRA_FACTORY_OVERRIDE/MONTRA_HOOK_OVERRIDE.
 */
export function montraAvailability(): { available: boolean; reason?: string } {
  const n = network();
  const hasOverride = !!(process.env.MONTRA_FACTORY_OVERRIDE && process.env.MONTRA_HOOK_OVERRIDE);
  if (n.name === "testnet" && !hasOverride) {
    return { available: false, reason: "Montra is not deployed on Elysium testnet. Deploy MockMontra and set MONTRA_FACTORY_OVERRIDE and MONTRA_HOOK_OVERRIDE to enable tokenization." };
  }
  return { available: true };
}

export function pumpfun(): PumpfunResolver {
  const client = publicClient();
  return new PumpfunResolver({
    apiBase: process.env.PUMPFUN_API_BASE,
    userAgent: process.env.HTTP_USER_AGENT || "ownd-resolver/0.1",
    chain: { getCode: (address) => client.getCode({ address }) },
  });
}

/** fomoapi.io client (display + cross-check only). null when FOMOAPI_KEY is not configured. */
export function fomoApi(): FomoApiClient | null {
  const key = process.env.FOMOAPI_KEY;
  if (!key) return null;
  return new FomoApiClient({ apiKey: key, base: process.env.FOMOAPI_BASE, userAgent: process.env.HTTP_USER_AGENT || "ownd/0.1" });
}
