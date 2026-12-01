"use client";
import { createConfig, http, type CreateConnectorFn } from "wagmi";
import { coinbaseWallet, injected, walletConnect } from "wagmi/connectors";
import { clientNetwork } from "./chains";

const net = clientNetwork();
export const appChain = net.chain;

const wcProjectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
export const walletConnectEnabled = !!wcProjectId;

const connectors: CreateConnectorFn[] = [
  injected(),
  // Works without an extension: QR code for the Coinbase Wallet app (EOA mode supports custom chains).
  coinbaseWallet({ appName: "Ownd", preference: "eoaOnly" }),
];
if (wcProjectId) {
  connectors.push(
    walletConnect({
      projectId: wcProjectId,
      showQrModal: true,
      metadata: { name: "Ownd", description: "Tokenize the traders you believe in", url: "https://ownd-sooty.vercel.app", icons: ["https://ownd-sooty.vercel.app/icon.png"] },
    }),
  );
}

export const wagmiConfig = createConfig({
  chains: [net.chain],
  connectors,
  // EIP-6963: every installed wallet (MetaMask, OKX, Rabby, Phantom, …) announces itself.
  multiInjectedProviderDiscovery: true,
  transports: { [net.chain.id]: http(net.rpcUrl) },
  ssr: true,
});
