"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useState } from "react";
import { useAccount, usePublicClient, useSendTransaction, useWriteContract } from "wagmi";
import { formatEther, getAddress, isAddress, maxUint256, parseEther, type Address, type Hex } from "viem";
import { Avatar, CommunityChip, NotEndorsed, Pill } from "@/components/Badges";
import { Connect } from "@/components/Connect";
import { PriceChart } from "@/components/PriceChart";
import { encodeClaim } from "@/core/montra/claim";
import { applySlippage, buildSwap, erc20Abi, permit2Abi, quoterAbi } from "@/core/montra/swap";
import type { PoolKey } from "@/core/montra/pool";
import { appChain } from "@/lib/wagmi";
import { api, compact, hype, short, timeAgo, tinyPrice } from "@/lib/format";

interface Details {
  token: Address; poolId: Hex; poolKey: PoolKey; universalRouter: Address; permit2: Address; quoter: Address; hook: Address;
  name: string; symbol: string; platform: string; profileId: string; username: string; avatarUrl: string | null;
  recipient: Address; tierPct: number; status: string; creator: string | null; txHash: string | null;
  priceHype: number | null; marketCapHype: number | null; launchedAt: string | null; explorer: string | null;
  fees: { claimed: string; claimable: string; total: string; claimableOk: boolean };
  chart: { t: number; price: number }[]; network: string;
}

export default function TokenPage({ params }: { params: Promise<{ address: string }> }) {
  const { address: tokenAddr } = use(params);
  const [d, setD] = useState<Details | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [updated, setUpdated] = useState<number>(0);
  const load = useCallback(
    () => api<Details>(`/api/token/${tokenAddr}`).then((x) => { setD(x); setUpdated(Date.now()); }).catch((e) => setErr(e.message)),
    [tokenAddr],
  );
  useEffect(() => {
    load();
    const t = setInterval(load, 20_000); // live refresh
    return () => clearInterval(t);
  }, [load]);

  if (err && !d) return <div className="rounded-2xl border border-bad/30 bg-bad-soft p-4 text-sm text-bad">{err}</div>;
  if (!d)
    return (
      <div className="space-y-6">
        <div className="skeleton h-36" />
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]"><div className="skeleton h-96" /><div className="skeleton h-96" /></div>
      </div>
    );

  const platform = d.platform === "pumpfun" ? "pump.fun" : "Fomo";
  const change = d.chart.length >= 2 ? (d.chart[d.chart.length - 1].price / d.chart[0].price - 1) * 100 : null;
  return (
    <div className="space-y-6">
      {/* ---------- header ---------- */}
      <div className="card relative overflow-hidden p-6 sm:p-7">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-accent-hot/20 blur-3xl" />
        <div className="pointer-events-none absolute -left-20 -bottom-28 h-56 w-56 rounded-full bg-accent/10 blur-3xl" />
        <div className="relative flex flex-wrap items-center gap-5">
          <Avatar src={d.avatarUrl} alt={d.username} size={68} ring />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="font-display text-3xl font-extrabold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">{d.name}</h1>
              <span className="font-mono text-base text-ink-mute">${d.symbol}</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <CommunityChip />
              <Pill>{platform} · @{d.username}</Pill>
              <Pill tone="accent">{d.tierPct}% fee</Pill>
              <Pill>Launched {timeAgo(d.launchedAt)}</Pill>
              {d.status === "mismatch" && <Pill tone="bad">WARNING: fee route mismatch</Pill>}
            </div>
            <div className="mt-2"><NotEndorsed username={d.username} /></div>
          </div>
          <div className="w-full text-left sm:w-auto sm:text-right">
            <div className="label">Price</div>
            <div className="font-display text-3xl font-extrabold tabular-nums tracking-tight sm:text-4xl"><PriceText p={d.priceHype} /> <span className="text-sm font-semibold text-ink-mute">HYPE</span></div>
            <div className="mt-1 text-xs text-ink-mute">
              MCap <span className="font-semibold text-ink-soft">{d.marketCapHype != null ? `${compact(d.marketCapHype)} HYPE` : "—"}</span>
              {change != null && Math.abs(change) >= 0.01 && <span className={`ml-2 font-semibold ${change >= 0 ? "text-good" : "text-bad"}`}>{change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(2)}%</span>}
            </div>
          </div>
        </div>
      </div>

      {/* ---------- body: chart | trade | rest (mobile order: chart, trade, rest) ---------- */}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="card p-5 lg:col-start-1">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-good opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-good" /></span>
              Price · HYPE per token
            </div>
            <button className="text-xs text-ink-mute hover:text-ink" onClick={load} title="Refresh">Updated {updated ? new Date(updated).toLocaleTimeString() : "—"} ↻</button>
          </div>
          <PriceChart points={d.chart} />
        </div>

        <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="lg:sticky lg:top-24"><TradeBox d={d} onDone={load} /></div>
        </div>

        <div className="space-y-6 lg:col-start-1">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile k="Market cap" v={d.marketCapHype != null ? `${compact(d.marketCapHype)}` : "—"} unit="HYPE" />
            <Tile k="Fees to owner" v={hype(d.fees.total)} unit="HYPE" hot />
            <Tile k="Claimable now" v={d.fees.claimableOk ? hype(d.fees.claimable) : "—"} unit="HYPE" />
            <Tile k="Claimed" v={hype(d.fees.claimed)} unit="HYPE" />
          </div>

          <div className="card divide-y divide-paper-line">
            <div className="px-5 py-4"><h2 className="font-display text-lg font-bold">On-chain details</h2></div>
            <AddrRow k="Token contract" v={d.token} href={d.explorer ? `${d.explorer}/token/${d.token}` : null} />
            <AddrRow k="Creator fee recipient" sub="account owner — receives 100% of the creator fee" v={d.recipient} href={d.explorer ? `${d.explorer}/address/${d.recipient}` : null} good />
            <AddrRow k="Launched by" sub="receives no creator fees" v={d.creator ?? "—"} href={d.explorer && d.creator ? `${d.explorer}/address/${d.creator}` : null} />
            {d.txHash && <AddrRow k="Launch transaction" v={d.txHash} href={d.explorer ? `${d.explorer}/tx/${d.txHash}` : null} />}
            <AddrRow k="Uniswap v4 pool ID" v={d.poolId} href={null} />
          </div>

          <ClaimBox d={d} onDone={load} />
        </div>
      </div>
    </div>
  );
}

function PriceText({ p }: { p: number | null }) {
  const t = tinyPrice(p);
  if (!t) return <>—</>;
  if ("text" in t) return <>{t.text}</>;
  return <>{t.lead}<sub className="text-[0.55em] font-bold text-ink-mute">{t.zeros}</sub>{t.digits}</>;
}

function Tile({ k, v, unit, hot }: { k: string; v: string; unit: string; hot?: boolean }) {
  return (
    <div className="card p-4">
      <div className="label">{k}</div>
      <div className={`font-display text-2xl font-extrabold tabular-nums tracking-tight ${hot ? "gradient-text" : ""}`}>{v} <span className="text-xs font-semibold text-ink-mute">{unit}</span></div>
    </div>
  );
}

function AddrRow({ k, sub, v, href, good }: { k: string; sub?: string; v: string; href: string | null; good?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5">
      <div className="min-w-[180px] flex-1">
        <div className="text-sm font-medium">{k}</div>
        {sub && <div className="text-[11px] text-ink-mute">{sub}</div>}
      </div>
      <div className="flex items-center gap-1.5">
        <span className={`font-mono text-xs ${good ? "text-good" : "text-ink-soft"}`} title={v}>{v.length > 20 ? short(v, 6) : v}</span>
        {v.startsWith("0x") && (
          <button className="rounded-md px-1.5 py-1 text-xs text-ink-mute hover:bg-white/5 hover:text-ink" title="Copy" onClick={() => { navigator.clipboard?.writeText(v); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
            {copied ? "✓" : "⧉"}
          </button>
        )}
        {href && <a className="rounded-md px-1.5 py-1 text-xs text-ink-mute hover:bg-white/5 hover:text-ink" href={href} target="_blank" rel="noreferrer" title="View on explorer">↗</a>}
      </div>
    </div>
  );
}

function TradeBox({ d, onDone }: { d: Details; onDone: () => void }) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amt, setAmt] = useState("");
  const [slip, setSlip] = useState(100); // bps
  const [quote, setQuote] = useState<bigint | null>(null);
  const [bal, setBal] = useState<bigint | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const { address, chainId } = useAccount();
  const client = usePublicClient();
  const { sendTransactionAsync } = useSendTransaction();
  const { writeContractAsync } = useWriteContract();
  const amountIn = useMemo(() => { try { return amt ? parseEther(amt) : 0n; } catch { return 0n; } }, [amt]);

  useEffect(() => {
    if (!client || !address) return;
    (side === "buy" ? client.getBalance({ address }) : client.readContract({ address: d.token, abi: erc20Abi, functionName: "balanceOf", args: [address] })).then(setBal).catch(() => setBal(null));
  }, [client, address, side, d.token, busy]);

  useEffect(() => {
    setQuote(null);
    if (!client || amountIn === 0n) return;
    const t = setTimeout(() => {
      client.simulateContract({ address: d.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: d.poolKey, zeroForOne: side === "buy", exactAmount: amountIn, hookData: "0x" as Hex }] as never })
        .then((r) => setQuote((r.result as readonly [bigint, bigint])[0])).catch(() => setQuote(null));
    }, 300);
    return () => clearTimeout(t);
  }, [client, amountIn, side, d.poolKey, d.quoter]);

  async function trade() {
    if (!client || !address || !quote) return;
    setBusy(true); setMsg(null);
    try {
      if (side === "sell") {
        const a = await client.readContract({ address: d.token, abi: erc20Abi, functionName: "allowance", args: [address, d.permit2] });
        if (a < amountIn) await client.waitForTransactionReceipt({ hash: await writeContractAsync({ address: d.token, abi: erc20Abi, functionName: "approve", args: [d.permit2, maxUint256] }) });
        const [p2amt, exp] = await client.readContract({ address: d.permit2, abi: permit2Abi, functionName: "allowance", args: [address, d.token, d.universalRouter] });
        if (p2amt < amountIn || exp < Math.floor(Date.now() / 1000) + 600)
          await client.waitForTransactionReceipt({ hash: await writeContractAsync({ address: d.permit2, abi: permit2Abi, functionName: "approve", args: [d.token, d.universalRouter, (1n << 160n) - 1n, Math.floor(Date.now() / 1000) + 30 * 86400] }) });
      }
      const tx = buildSwap({ router: d.universalRouter, key: d.poolKey, side, amountIn, minAmountOut: applySlippage(quote, slip), deadline: BigInt(Math.floor(Date.now() / 1000) + 1200) });
      const hash = await sendTransactionAsync({ ...tx, chainId: appChain.id });
      const r = await client.waitForTransactionReceipt({ hash });
      setMsg(r.status === "success" ? "Transaction succeeded." : "Transaction failed.");
      setAmt("");
      onDone();
    } catch (e) { setMsg((e as Error).message.split("\n")[0]); } finally { setBusy(false); }
  }

  return (
    <div className="card space-y-4 p-5">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-paper-line bg-black/30 p-1 text-sm">
        {(["buy", "sell"] as const).map((s) => <button key={s} onClick={() => { setSide(s); setAmt(""); }} className={`rounded-md py-1.5 ${side === s ? "bg-white/10 font-semibold text-ink" : "text-ink-mute"}`}>{s === "buy" ? "Buy" : "Sell"}</button>)}
      </div>
      <div>
        <label className="label">{side === "buy" ? "Pay (HYPE)" : `Sell (${d.symbol})`}</label>
        <input className="input" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="0.0" />
        <div className="mt-1 flex justify-between text-xs text-ink-mute">
          <span>Balance: {bal == null ? "—" : hype(bal)}</span>
          {bal != null && bal > 0n && <button className="underline" onClick={() => setAmt(formatEther(side === "buy" ? (bal * 95n) / 100n : bal))}>max</button>}
        </div>
      </div>
      <div className="text-sm">Estimated output: <b className="tabular-nums">{quote == null ? "—" : `${hype(quote)} ${side === "buy" ? d.symbol : "HYPE"}`}</b></div>
      <div className="flex items-center gap-2 text-xs text-ink-mute">Slippage
        {[50, 100, 300].map((b) => <button key={b} onClick={() => setSlip(b)} className={`rounded border px-2 py-0.5 ${slip === b ? "border-accent text-accent" : "border-paper-line"}`}>{b / 100}%</button>)}
      </div>
      {!address || chainId !== appChain.id ? <Connect /> : (
        <button className="btn-primary w-full" disabled={busy || !quote || amountIn === 0n || (bal != null && amountIn > bal)} onClick={trade}>{busy ? "Processing…" : side === "buy" ? "Buy" : "Sell"}</button>
      )}
      {msg && <div className="text-sm text-ink-soft">{msg}</div>}
      <p className="text-xs text-ink-mute">Trades go straight to the Uniswap v4 pool via the canonical UniversalRouter. {d.tierPct}% fee per trade; most of it goes to the account owner.</p>
    </div>
  );
}

function ClaimBox({ d, onDone }: { d: Details; onDone: () => void }) {
  const { address, chainId } = useAccount();
  const client = usePublicClient();
  const { sendTransactionAsync } = useSendTransaction();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [toOther, setToOther] = useState(false);
  const [dest, setDest] = useState("");
  const isOwner = address && address.toLowerCase() === d.recipient.toLowerCase();
  const destOk = !toOther || isAddress(dest, { strict: false });
  async function claim() {
    if (!client || !address || !destOk) return;
    setBusy(true); setMsg(null);
    try {
      const to = (toOther ? getAddress(dest) : address) as Address;
      const hash = await sendTransactionAsync({ to: d.hook, data: encodeClaim(d.poolId, to), chainId: appChain.id });
      const r = await client.waitForTransactionReceipt({ hash });
      setMsg(r.status === "success" ? "Fees claimed." : "Claim failed.");
      onDone();
    } catch (e) { setMsg((e as Error).message.split("\n")[0]); } finally { setBusy(false); }
  }
  return (
    <div className="card space-y-2 p-5 text-sm">
      <div className="font-semibold">Account owner?</div>
      {isOwner && chainId === appChain.id ? (
        <>
          <p>Your wallet is this token's fee recipient. Claimable now: <b>{hype(d.fees.claimable)} HYPE</b>.</p>
          <label className="flex items-center gap-2 text-xs text-ink-soft">
            <input type="checkbox" checked={toOther} onChange={(e) => setToOther(e.target.checked)} />
            Send the HYPE to another address (e.g. if your smart-account wallet rejects direct transfers)
          </label>
          {toOther && <input className="input" placeholder="0x… destination address" value={dest} onChange={(e) => setDest(e.target.value.trim())} />}
          <button className="btn-primary" disabled={busy || BigInt(d.fees.claimable) === 0n || !destOk} onClick={claim}>{busy ? "Claiming…" : "Claim fees"}</button>
          {msg && <p className="text-ink-soft">{msg}</p>}
        </>
      ) : (
        <p className="text-ink-soft">Only <span className="mono">{short(d.recipient, 6)}</span> can claim the fees. See the <Link href="/claim" className="underline">claim guide</Link> to access this wallet from your pump.fun/Fomo account.</p>
      )}
    </div>
  );
}
