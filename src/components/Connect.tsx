"use client";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useAccount, useConnect, useDisconnect, useSwitchChain, type Connector } from "wagmi";
import { appChain } from "@/lib/wagmi";
import { short } from "@/lib/format";
import { isMobile, WALLETS, type WalletInfo } from "@/lib/walletCatalog";
import { LogoMark } from "./Logo";

function friendly(e: unknown): string {
  const m = String((e as { shortMessage?: string })?.shortMessage ?? (e as Error)?.message ?? e);
  if (/reject|denied|cancel|closed/i.test(m)) return "Request rejected in your wallet.";
  if (/already pending/i.test(m)) return "A request is already open — check your wallet window.";
  if (/provider not found|no provider|not installed/i.test(m)) return "This wallet isn't available in this browser.";
  return m.split("\n")[0].slice(0, 160);
}

type Row =
  | { kind: "connector"; key: string; name: string; icon?: string; sub: string; connector: Connector; info?: WalletInfo }
  | { kind: "link"; key: string; name: string; sub: string; href: string; info: WalletInfo };

export function Connect() {
  const { address, isConnected, chainId, connector: active } = useAccount();
  const { connectAsync, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChainAsync, isPending: switching } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [triedSwitch, setTriedSwitch] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => setMobile(isMobile()), []);

  // Escape closes; lock page scroll while the sheet is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open]);

  const { detected, more } = useMemo(() => {
    const url = typeof window !== "undefined" ? window.location.href : "https://ownd-sooty.vercel.app";
    const announced = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
    const generic = connectors.find((c) => c.id === "injected");
    const hasWindowWallet = typeof window !== "undefined" && !!(window as { ethereum?: unknown }).ethereum;
    const detected: Row[] = announced.map((c) => {
      const info = WALLETS.find((w) => w.rdns.includes(c.id));
      return { kind: "connector", key: c.uid, name: c.name, icon: c.icon, sub: "Detected", connector: c, info };
    });
    if (!announced.length && hasWindowWallet && generic) {
      detected.push({ kind: "connector", key: generic.uid, name: "Browser wallet", sub: "Detected", connector: generic });
    }
    const coinbaseSdk = connectors.find((c) => c.id === "coinbaseWalletSDK");
    const wc = connectors.find((c) => c.id === "walletConnect");
    const more: Row[] = [];
    if (wc) more.push({ kind: "connector", key: wc.uid, name: "WalletConnect", sub: "Scan a QR code with any mobile wallet", connector: wc });
    for (const w of WALLETS) {
      if (announced.some((c) => w.rdns.includes(c.id))) continue;
      if (w.id === "coinbase" && coinbaseSdk) {
        more.push({ kind: "connector", key: coinbaseSdk.uid, name: w.name, sub: mobile ? "Open the Coinbase Wallet app" : "Scan QR with the Coinbase Wallet app", connector: coinbaseSdk, info: w });
      } else if (mobile && w.open) {
        more.push({ kind: "link", key: w.id, name: w.name, sub: "Open Ownd in the app", href: w.open(url), info: w });
      } else {
        more.push({ kind: "link", key: w.id, name: w.name, sub: mobile ? "Get the app" : "Install the extension", href: w.install, info: w });
      }
    }
    return { detected, more };
  }, [connectors, mobile]);

  async function connectWith(row: Extract<Row, { kind: "connector" }>) {
    setErr(null);
    setBusy(row.key);
    try {
      await connectAsync({ connector: row.connector });
      setOpen(false);
    } catch (e) {
      setErr(friendly(e));
    } finally {
      setBusy(null);
    }
  }

  async function switchNet() {
    setErr(null);
    try {
      await switchChainAsync({ chainId: appChain.id }); // adds the chain via wallet_addEthereumChain if unknown
    } catch (e) {
      setErr(friendly(e));
    }
  }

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
          <span className="h-2 w-2 animate-pulse rounded-full bg-warn" />
          {switching ? "Confirm in wallet…" : `Switch to ${appChain.name}`}
        </button>
        {err && <Toast msg={err} onClose={() => setErr(null)} />}
      </div>
    );

  if (isConnected)
    return (
      <div className="relative">
        <button className="btn-ghost gap-2.5 pl-2" onClick={() => setMenu(!menu)}>
          {active?.icon ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={active.icon} alt="" width={22} height={22} className="rounded-md" />
          ) : (
            <span className="h-2 w-2 rounded-full bg-good shadow-[0_0_10px_#4ade9a]" />
          )}
          <span className="font-mono text-xs">{short(address)}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-ink-mute"><path d="m6 9 6 6 6-6" /></svg>
        </button>
        {menu && (
          <div className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-2xl border border-paper-line bg-paper-card shadow-card">
            <div className="border-b border-paper-line p-3">
              <div className="text-[11px] uppercase tracking-wider text-ink-mute">{active?.name ?? "Wallet"} · {appChain.name}</div>
              <div className="mt-1 break-all font-mono text-xs text-ink-soft">{address}</div>
            </div>
            <button className="w-full px-3 py-2.5 text-left text-sm text-ink-soft hover:bg-white/5" onClick={() => { navigator.clipboard?.writeText(address ?? ""); setMenu(false); }}>Copy address</button>
            <a className="block px-3 py-2.5 text-sm text-ink-soft hover:bg-white/5" href="/claim" onClick={() => setMenu(false)}>Claim fees</a>
            <button className="w-full px-3 py-2.5 text-left text-sm text-bad hover:bg-bad-soft" onClick={() => { disconnect(); setMenu(false); }}>Disconnect</button>
          </div>
        )}
      </div>
    );

  return (
    <>
      <button className="btn-primary" onClick={() => { setErr(null); setOpen(true); }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M16 12.5h2M3 9h13a2 2 0 0 0 2-2V5" /></svg>
        Connect wallet
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-label="Connect a wallet"
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-3xl border border-paper-line bg-paper-card shadow-card sm:max-w-[420px] sm:rounded-3xl"
          >
            <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-accent-hot/20 blur-3xl" />
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/15 sm:hidden" />
            <div className="relative flex items-center gap-3 px-5 pb-3 pt-4">
              <LogoMark size={30} />
              <div className="flex-1">
                <h3 className="font-display text-lg font-bold leading-tight">Connect a wallet</h3>
                <p className="text-xs text-ink-mute">to tokenize, trade and claim on {appChain.name}</p>
              </div>
              <button className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-ink-mute hover:bg-white/10 hover:text-ink" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            </div>

            <div className="relative flex-1 space-y-4 overflow-y-auto px-5 pb-4">
              {detected.length > 0 && (
                <Section title="Detected">
                  {detected.map((r) => <WalletRow key={r.key} row={r} busy={busy === r.key} disabled={!!busy} onConnect={connectWith} highlight />)}
                </Section>
              )}
              {detected.length === 0 && (
                <div className="rounded-2xl border border-paper-line bg-black/20 p-3 text-xs leading-relaxed text-ink-soft">
                  {mobile ? "No wallet found in this browser. Open Ownd inside your wallet app below — or scan a QR code." : "No browser wallet detected. Install one below, or connect a phone wallet by QR."}
                </div>
              )}
              <Section title={detected.length ? "More wallets" : "Wallets"}>
                {more.map((r) => <WalletRow key={r.key} row={r} busy={busy === r.key} disabled={!!busy} onConnect={connectWith} />)}
              </Section>
              {err && <p className="rounded-xl border border-bad/30 bg-bad-soft p-3 text-xs text-bad">{err}</p>}
            </div>

            <div className="relative space-y-2 border-t border-paper-line bg-black/20 px-5 py-3 text-[11px] leading-relaxed text-ink-mute">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-good" /> {appChain.name} · chain {appChain.id}</span>
                <a className="text-ink-soft hover:text-ink" href="https://ethereum.org/en/wallets/" target="_blank" rel="noreferrer">What is a wallet? ↗</a>
              </div>
              <p>Your wallet will be asked to add/switch to {appChain.name}. Ownd never asks for your seed phrase or private key.</p>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="px-1 text-[10px] font-semibold uppercase tracking-[.16em] text-ink-mute">{title}</div>
      <div className="grid gap-1.5">{children}</div>
    </div>
  );
}

function WalletIcon({ icon, info, name }: { icon?: string; info?: WalletInfo; name: string }) {
  if (icon)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={icon} alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-xl bg-white/5 object-contain p-0.5" />;
  if (name === "WalletConnect")
    return (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#3b99fc]">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.4" strokeLinecap="round"><path d="M5 9.5c3.9-3.8 10.1-3.8 14 0M7.6 12.2c2.4-2.3 6.4-2.3 8.8 0M12 15.5l.01.01" /></svg>
      </span>
    );
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-display text-sm font-extrabold" style={{ background: info?.color ?? "#2a2836", color: info?.fg ?? "#fff" }}>
      {name.replace(/ wallet/i, "").slice(0, 2)}
    </span>
  );
}

function WalletRow({ row, busy, disabled, onConnect, highlight }: { row: Row; busy: boolean; disabled: boolean; onConnect: (r: Extract<Row, { kind: "connector" }>) => void; highlight?: boolean }) {
  const inner = (
    <>
      <WalletIcon icon={row.kind === "connector" ? row.icon : undefined} info={row.info} name={row.name} />
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-sm font-semibold text-ink">{row.name}</span>
        <span className={`block truncate text-[11px] ${highlight ? "text-good" : "text-ink-mute"}`}>{busy ? "Confirm in your wallet…" : row.sub}</span>
      </span>
      {busy ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      ) : row.kind === "link" ? (
        <span className="text-xs text-ink-mute">↗</span>
      ) : (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-ink-mute"><path d="m9 6 6 6-6 6" /></svg>
      )}
    </>
  );
  const cls = `flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 transition ${highlight ? "border-good/20 bg-good/[0.04] hover:border-good/40" : "border-transparent bg-white/[0.03] hover:border-white/10 hover:bg-white/[0.06]"} disabled:opacity-50`;
  return row.kind === "link" ? (
    <a href={row.href} target={row.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className={cls}>{inner}</a>
  ) : (
    <button className={cls} disabled={disabled} onClick={() => onConnect(row)}>{inner}</button>
  );
}

function Toast({ msg, onClose }: { msg: string; onClose: () => void }) {
  return (
    <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-bad/30 bg-paper-card p-3 text-xs text-bad shadow-card">
      <div className="flex gap-2"><span className="flex-1">{msg}</span><button onClick={onClose} className="text-ink-mute">✕</button></div>
    </div>
  );
}
