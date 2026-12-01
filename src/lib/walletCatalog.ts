/**
 * Popular EVM wallets. `rdns` matches the EIP-6963 announcement of an installed wallet;
 * `install` is the official download page; `open(url)` deep-links into the wallet's in-app
 * browser on mobile (only where the wallet documents such a link).
 */
export interface WalletInfo {
  id: string;
  name: string;
  rdns: string[];
  color: string; // monogram tile background when no icon is available
  fg?: string;
  install: string;
  open?: (url: string) => string;
}

const enc = encodeURIComponent;

export const WALLETS: WalletInfo[] = [
  {
    id: "metamask", name: "MetaMask", rdns: ["io.metamask", "io.metamask.flask"], color: "#f6851b",
    install: "https://metamask.io/download/",
    open: (u) => `https://metamask.app.link/dapp/${u.replace(/^https?:\/\//, "")}`,
  },
  {
    id: "okx", name: "OKX Wallet", rdns: ["com.okex.wallet"], color: "#000000", fg: "#ffffff",
    install: "https://www.okx.com/web3",
    open: (u) => `https://www.okx.com/download?deeplink=${enc(`okx://wallet/dapp/url?dappUrl=${enc(u)}`)}`,
  },
  { id: "rabby", name: "Rabby", rdns: ["io.rabby"], color: "#7084ff", fg: "#ffffff", install: "https://rabby.io/" },
  {
    id: "coinbase", name: "Coinbase Wallet", rdns: ["com.coinbase.wallet"], color: "#0052ff", fg: "#ffffff",
    install: "https://www.coinbase.com/wallet/downloads",
    open: (u) => `https://go.cb-w.com/dapp?cb_url=${enc(u)}`,
  },
  {
    id: "phantom", name: "Phantom", rdns: ["app.phantom"], color: "#ab9ff2", fg: "#1c1a2e",
    install: "https://phantom.com/download",
    open: (u) => `https://phantom.app/ul/browse/${enc(u)}?ref=${enc(new URL(u).origin)}`,
  },
  {
    id: "trust", name: "Trust Wallet", rdns: ["com.trustwallet.app"], color: "#0500ff", fg: "#ffffff",
    install: "https://trustwallet.com/download",
    open: (u) => `https://link.trustwallet.com/open_url?coin_id=60&url=${enc(u)}`,
  },
  { id: "bitget", name: "Bitget Wallet", rdns: ["com.bitget.web3"], color: "#00f0ff", fg: "#0b0a10", install: "https://web3.bitget.com/en/wallet-download" },
  { id: "rainbow", name: "Rainbow", rdns: ["me.rainbow"], color: "#001e59", fg: "#ffffff", install: "https://rainbow.me/download" },
  { id: "zerion", name: "Zerion", rdns: ["io.zerion.wallet"], color: "#2461ed", fg: "#ffffff", install: "https://zerion.io/download" },
];

export function isMobile(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}
