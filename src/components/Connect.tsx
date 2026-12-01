"use client";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { appChain } from "@/lib/wagmi";
import { short } from "@/lib/format";

export function Connect() {
  const { address, isConnected, chainId } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  if (!isConnected)
    return (
      <button className="btn-primary" disabled={isPending || !connectors[0]} onClick={() => connect({ connector: connectors[0], chainId: appChain.id })}>
        Connect wallet
      </button>
    );
  if (chainId !== appChain.id)
    return (
      <button className="btn btn-ghost border-warn text-warn" onClick={() => switchChain({ chainId: appChain.id })}>
        Switch to {appChain.name}
      </button>
    );
  return (
    <button className="btn-ghost" onClick={() => disconnect()} title="Disconnect">
      <span className="h-2 w-2 rounded-full bg-good shadow-[0_0_10px_#4ade9a]" /> <span className="font-mono text-xs">{short(address)}</span>
    </button>
  );
}
