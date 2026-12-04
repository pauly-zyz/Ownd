import { createPublicClient, getAddress, http, type Address, type PublicClient } from "viem";
import { resolveNetwork, type NetworkConfig } from "../core/chains";
import { PONS_FACTORIES, PONS_START_BLOCK, PONS_V2, type PonsAddresses } from "../core/pons/constants";
import { PumpfunResolver } from "../core/resolver/pumpfun";
import { FomoApiClient } from "../core/resolver/fomoapi";

export function network(): NetworkConfig {
  return resolveNetwork(process.env.NEXT_PUBLIC_NETWORK || process.env.NEXT_PUBLIC_DEFAULT_NETWORK, {
    allowMainnet: process.env.ALLOW_MAINNET === "true",
    rpc: {
      fork: process.env.LOCAL_FORK_RPC_URL,
      testnet: process.env.ROBINHOOD_TESTNET_RPC_URL,
      mainnet: process.env.ROBINHOOD_MAINNET_RPC_URL,
    },
  });
}

let pc: PublicClient | null = null;
export function publicClient(): PublicClient {
  if (!pc) {
    const n = network();
    pc = createPublicClient({ chain: n.chain, transport: http(n.rpcUrl, { batch: { batchSize: 25, wait: 16 }, retryCount: 5, retryDelay: 400 }) }) as PublicClient;
  }
  return pc;
}

/** Pons v2 contract addresses (mainnet; the local fork uses the same). */
export function pons(): PonsAddresses {
  return { ...PONS_V2 };
}

/** Factories counted for rule 2. */
export function ponsFactories(): Address[] {
  return PONS_FACTORIES.map((f) => getAddress(f.factory));
}

/** Pons is deployed on Robinhood mainnet (and therefore the mainnet fork), not on the testnet. */
export function ponsAvailability(): { available: boolean; reason?: string } {
  if (network().name === "testnet") return { available: false, reason: "Pons v2 is not deployed on Robinhood Chain testnet. Use the mainnet fork (NEXT_PUBLIC_NETWORK=fork) or mainnet." };
  return { available: true };
}

/** One place that builds the indexer with the right settings for this deployment. */
export async function makeIndexer(opts: { deadline?: number; maxChunks?: number; log?: (m: string) => void } = {}) {
  const { Indexer } = await import("../indexer/indexer");
  const n = network();
  return new Indexer({
    client: publicClient(),
    addresses: pons(),
    factories: ponsFactories(),
    network: n.name,
    startBlock: BigInt(process.env.PONS_INDEXER_START_BLOCK || PONS_START_BLOCK.toString()),
    chunk: BigInt(process.env.PONS_INDEXER_CHUNK || "2000000"),
    decodeMetadata: process.env.INDEXER_DECODE_METADATA !== "false",
    deadline: opts.deadline,
    maxChunks: opts.maxChunks,
    log: opts.log ?? (() => {}),
  });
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
