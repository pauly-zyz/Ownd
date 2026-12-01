"use client";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain, type Connector } from "wagmi";
import { appChain } from "@/lib/wagmi";
import { short } from "@/lib/format";

function friendly(e: unknown): string {
  const m = String((e as { shortMessage?: string })?.shortMessage ?? (e as Error)?.message ?? e);
  if (/reject|denied|cancel/i.test(m)) return "Request rejected in your wallet.";
  if (/already pending/i.test(m)) return "A request is already open in your wallet — check the wallet window.";
  if (/provider not found|no provider/i.test(m)) return "No wallet found in this browser.";
  return m.split("\n")[0].slice(0, 140);
}

/** Deep links that open Ownd inside a mobile wallet's built-in browser. */
function mobileLinks() {
  if (typeof window === "undefined") return [];
  const url = window.location.href;
  const hostPath = url.replace(/^https?:\/\//, "");
  return [
    { name: "MetaMask", href: `https://metamask.app.link/dapp/${hostPath}` },
    { name: "Coinbase Wallet", href: `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}` },
    { name: "Trust Wallet", href: `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(url)}` },
  ];
}

export function Connect() {
  const { address, isConnected, chainId, connector: active } = useAccount();
  const { connectAsync, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChainAsync, isPending: switching } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [triedSwitch, setTriedSwitch] = useState(false);

  // EIP-6963 discovered wallets (MetaMask, Rabby, Phantom, …). Hide the generic "Injected"
  // entry when specific wallets were discovered.
  const wallets = useMemo(() => {
    const specific = connectors.filter((c) => c.id !== "injected");
    const hasWindowWallet = typeof window !== "undefined" && !!(window as { ethereum?: unknown }).ethereum;
    if (specific.length) return specific;
    return hasWindowWallet ? connectors : [];
  }, [connectors]);

  async function connectWith(c: Connector) {
    setErr(null);
    try {
      await connectAsync({ connector: c });
      setOpen(false);
    } catch (e) {
      setErr(friendly(e));
    }
  }

  async function switchNet() {
    setErr(null);
    try {
      await switchChainAsync({ chainId: appChain.id }); // wagmi adds the chain (wallet_addEthereumChain) if unknown
    } catch (e) {
      setErr(friendly(e));
    }
  }

  // Offer the network switch automatically once after connecting on the wrong chain.
  useEffect(() => {
    if (isConnected && chainId !== appChain.id && !triedSwitch) {
      setTriedSwitch(true);
      switchNet();
    }
    if (!isConnected) setTriedSwitch(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, chainId]);

  if (isConnected && chainId !== appChain.id)
    return (
      <div className="relative">
        <button className="btn border border-warn/40 bg-warn-soft text-warn hover:bg-warn/20" disabled={switching} onClick={switchNet}>
          {switching ? "Check your wallet…" : `Switch to ${appChain.name}`}
        </button>
        {err && <Toast msg={err} onClose={() => setErr(null)} />}
      </div>
    );

  if (isConnected)
    return (
      <button className="btn-ghost" onClick={() => disconnect()} title={`Disconnect ${active?.name ?? ""}`}>
        <span className="h-2 w-2 rounded-full bg-good shadow-[0_0_10px_#4ade9a]" /> <span className="font-mono text-xs">{short(address)}</span>
      </button>
    );

  return (
    <>
      <button className="btn-primary" onClick={() => { setErr(null); setOpen(true); }}>Connect wallet</button>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center" onClick={() => setOpen(false)}>
          <div className="card w-full max-w-sm space-y-4 p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Connect a wallet">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Connect a wallet</h3>
              <button className="text-ink-mute hover:text-ink" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            </div>
            {wallets.length > 0 ? (
              <div className="grid gap-2">
                {wallets.map((c) => (
                  <button key={c.uid} className="btn-ghost justify-start gap-3 py-3" disabled={isPending} onClick={() => connectWith(c)}>
                    {c.icon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.icon} alt="" width={24} height={24} className="rounded-md" />
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white/10 text-xs">◎</span>
                    )}
                    <span className="flex-1 text-left">{c.id === "injected" ? "Browser wallet" : c.name}</span>
                    {isPending && <span className="text-xs text-ink-mute">check wallet…</span>}
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <p className="text-ink-soft">No wallet was found in this browser. On a phone, open Ownd inside your wallet app&apos;s browser:</p>
                <div className="grid gap-2">
                  {mobileLinks().map((l) => (
                    <a key={l.name} href={l.href} className="btn-ghost justify-between py-3">
                      Open in {l.name} <span className="text-ink-mute">↗</span>
                    </a>
                  ))}
                </div>
                <p className="text-xs text-ink-mute">On desktop, install a browser wallet such as MetaMask or Rabby, then reload this page.</p>
              </div>
            )}
            {err && <p className="rounded-xl border border-bad/30 bg-bad-soft p-3 text-xs text-bad">{err}</p>}
            <p className="text-[11px] leading-relaxed text-ink-mute">
              Network: {appChain.name} (chain {appChain.id}). After connecting, your wallet will ask to add/switch to it. Ownd never asks for your seed phrase or private key.
            </p>
          </div>
        </div>
      )}
    </>
  );
}

function Toast({ msg, onClose }: { msg: string; onClose: () => void }) {
  return (
    <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-bad/30 bg-paper-card p-3 text-xs text-bad shadow-card">
      <div className="flex gap-2"><span className="flex-1">{msg}</span><button onClick={onClose} className="text-ink-mute">✕</button></div>
    </div>
  );
}
