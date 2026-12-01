"use client";
import { resolveNetwork } from "@/core/chains";

/** Client-side network (same gate as the server). */
export function clientNetwork() {
  return resolveNetwork(process.env.NEXT_PUBLIC_NETWORK || process.env.NEXT_PUBLIC_DEFAULT_NETWORK, {
    allowMainnet: process.env.NEXT_PUBLIC_ALLOW_MAINNET === "true",
    rpc: { fork: process.env.NEXT_PUBLIC_LOCAL_FORK_RPC_URL || "http://127.0.0.1:8545" },
  });
}
