"use client";
import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { clientNetwork } from "./chains";

const net = clientNetwork();
export const appChain = net.chain;
export const wagmiConfig = createConfig({
  chains: [net.chain],
  connectors: [injected()],
  transports: { [net.chain.id]: http(net.rpcUrl) },
  ssr: true,
});
