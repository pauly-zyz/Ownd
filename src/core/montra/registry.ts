import { getAddress, hexToString, type Address, type PublicClient } from "viem";
import { MONTRA_MAINNET_DEFAULTS, MONTRA_REGISTRY, REGISTRY_SET_TOPIC } from "./constants";

export interface MontraAddresses {
  factory: Address;
  hook: Address;
  poolManager: Address;
  universalRouter: Address;
  permit2: Address;
  quoter: Address;
  /** Where the values came from. */
  source: "registry" | "defaults" | "override";
}

/**
 * Read the Montra address book from registry events (key => latest address). The registry
 * has very few logs, so a chunked scan is cheap; callers should cache the result.
 * NOTE: the Elysium RPC was observed to ignore topic filters on some ranges, so we filter
 * client-side.
 */
export async function readRegistry(
  client: Pick<PublicClient, "getLogs" | "getBlockNumber">,
  opts: { fromBlock?: bigint; chunk?: bigint } = {},
): Promise<Record<string, Address>> {
  const head = await client.getBlockNumber();
  const chunk = opts.chunk ?? 500_000n;
  const out: Record<string, Address> = {};
  for (let from = opts.fromBlock ?? 580_000n; from <= head; from += chunk) {
    const to = from + chunk - 1n > head ? head : from + chunk - 1n;
    const logs = await client.getLogs({ address: MONTRA_REGISTRY, fromBlock: from, toBlock: to });
    for (const l of logs) {
      const t = l.topics as readonly `0x${string}`[];
      if (t[0]?.toLowerCase() !== REGISTRY_SET_TOPIC || t.length < 4) continue;
      const key = hexToString(t[1]!).replace(/\0/g, "");
      out[key] = getAddress(`0x${t[3]!.slice(26)}`);
    }
  }
  return out;
}

export async function resolveMontraAddresses(
  client: Pick<PublicClient, "getLogs" | "getBlockNumber"> | null,
  overrides: { factory?: string; hook?: string } = {},
): Promise<MontraAddresses> {
  if (overrides.factory && overrides.hook) {
    return {
      ...MONTRA_MAINNET_DEFAULTS,
      factory: getAddress(overrides.factory),
      hook: getAddress(overrides.hook),
      source: "override",
    };
  }
  if (client) {
    try {
      const r = await readRegistry(client);
      if (r.factory && r.poolManager) {
        return {
          factory: r.factory,
          poolManager: r.poolManager,
          universalRouter: r.universalRouter ?? MONTRA_MAINNET_DEFAULTS.universalRouter,
          permit2: r.permit2 ?? MONTRA_MAINNET_DEFAULTS.permit2,
          quoter: r.quoter ?? MONTRA_MAINNET_DEFAULTS.quoter,
          hook: MONTRA_MAINNET_DEFAULTS.hook, // hook is not a named registry entry; verified per launch
          source: "registry",
        };
      }
    } catch {
      // fall through to defaults
    }
  }
  return { ...MONTRA_MAINNET_DEFAULTS, source: "defaults" };
}
