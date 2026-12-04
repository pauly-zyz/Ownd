"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useState } from "react";
import { useAccount, usePublicClient, useSendTransaction, useWriteContract } from "wagmi";
import { formatEther, maxUint256, parseEther, type Address, type Hex } from "viem";
import { Avatar, CommunityChip, NotEndorsed, Pill } from "@/components/Badges";
import { Connect } from "@/components/Connect";
import { PriceChart } from "@/components/PriceChart";
import { curveAbi, escrowAbi, sweepOperatorAbi, tokenAbi } from "@/core/pons/abis";
import { applySlippage, buildV4Swap, permit2Abi, quoteCurveBuy, quoteCurveSell, quoterAbi, type PoolKey } from "@/core/pons/market";
import { appChain } from "@/lib/wagmi";
import { api, compact, eth, short, timeAgo, tinyPrice } from "@/lib/format";

interface Details {
  token: Address; curve: Address; poolId: Hex; poolKey: PoolKey; phase: number;
  addresses: { universalRouter: Address; permit2: Address; quoter: Address; escrow: Address; sweepOperator: Address; factory: Address };
  name: string; symbol: string; platform: string; profileId: string; username: string; avatarUrl: string | null;
  recipient: Address; verifiedRecipient: Address; recipientChanged: boolean;
  pendingRecipientChange: { recipient: Address; effectiveAt: number; expiresAt: number } | null;
  tierPct: number; tradeFeePct: number; ownerPct: number; status: string; launcher: string | null; txHash: string | null;
  priceEth: number | null; marketCapEth: number | null; launchedAt: string | null; explorer: string | null;
  curveState: { quoteReserve: string; tokenReserve: string; sellable: string; feeBps: number; creatorTaxBps: number; raised: string; threshold: string; progress: number } | null;
  fees: { swept: string; pending: string; earned: string; escrowBalance: string | null };
  volumeWei: string; trades: number;
  chart: { t: number; price: number }[]; network: string;
}

const PHASE_LABEL: Record<number, string> = { 0: "Bonding curve", 1: "Graduating…", 2: "Uniswap v4", 3: "Rescued" };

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
              <Pill tone="accent">{d.tradeFeePct}% fee · owner {d.ownerPct}%</Pill>
              <Pill>{PHASE_LABEL[d.phase] ?? "—"}</Pill>
              <Pill>Launched {timeAgo(d.launchedAt)}</Pill>
              {d.status === "mismatch" && <Pill tone="bad">WARNING: fee route mismatch</Pill>}
              {d.recipientChanged && <Pill tone="warn">Fee recipient changed after launch</Pill>}
            </div>
            <div className="mt-2"><NotEndorsed username={d.username} /></div>
          </div>
          <div className="w-full text-left sm:w-auto sm:text-right">
            <div className="label">Price</div>
            <div className="font-display text-3xl font-extrabold tabular-nums tracking-tight sm:text-4xl"><PriceText p={d.priceEth} /> <span className="text-sm font-semibold text-ink-mute">ETH</span></div>
            <div className="mt-1 text-xs text-ink-mute">
              MCap <span className="font-semibold text-ink-soft">{d.marketCapEth != null ? `${compact(d.marketCapEth)} ETH` : "—"}</span>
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
              Price · ETH per token
            </div>
            <button className="text-xs text-ink-mute hover:text-ink" onClick={load} title="Refresh">Updated {updated ? new Date(updated).toLocaleTimeString() : "—"} ↻</button>
          </div>
          <PriceChart points={d.chart} />
          {d.curveState && (
            <div className="mt-4 space-y-1.5">
              <div className="flex justify-between text-xs text-ink-mute"><span>Bonding curve progress</span><span className="tabular-nums">{eth(d.curveState.raised, 3)} / {eth(d.curveState.threshold, 2)} ETH · {(d.curveState.progress * 100).toFixed(1)}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-white/5"><div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-hot" style={{ width: `${Math.max(1, d.curveState.progress * 100)}%` }} /></div>
              <div className="text-[11px] text-ink-mute">When the curve sells out the token graduates to a Uniswap v4 pool with permanently locked liquidity.</div>
            </div>
          )}
        </div>

        <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="lg:sticky lg:top-24"><TradeBox d={d} onDone={load} /></div>
        </div>

        <div className="space-y-6 lg:col-start-1">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile k="Market cap" v={d.marketCapEth != null ? `${compact(d.marketCapEth)}` : "—"} unit="ETH" />
            <Tile k="Fees to owner" v={eth(d.fees.earned)} unit="ETH" hot />
            <Tile k="Volume" v={eth(d.volumeWei, 3)} unit="ETH" />
            <Tile k="Trades" v={String(d.trades)} unit="" />
          </div>

          <div className="card divide-y divide-paper-line">
            <div className="px-5 py-4"><h2 className="font-display text-lg font-bold">On-chain details</h2></div>
            <AddrRow k="Token contract" v={d.token} href={d.explorer ? `${d.explorer}/token/${d.token}` : null} />
            <AddrRow k="Creator fee recipient" sub={d.recipientChanged ? `changed after launch (verified owner wallet was ${short(d.verifiedRecipient, 6)})` : "account owner — receives the whole creator share"} v={d.recipient} href={d.explorer ? `${d.explorer}/address/${d.recipient}` : null} good={!d.recipientChanged} />
            <AddrRow k="Launched by" sub="receives no creator fees" v={d.launcher ?? "—"} href={d.explorer && d.launcher ? `${d.explorer}/address/${d.launcher}` : null} />
            {d.txHash && <AddrRow k="Launch transaction" v={d.txHash} href={d.explorer ? `${d.explorer}/tx/${d.txHash}` : null} />}
            <AddrRow k="Bonding curve" v={d.curve} href={d.explorer ? `${d.explorer}/address/${d.curve}` : null} />
            <AddrRow k="Uniswap v4 pool ID" sub={d.phase === 2 ? "live" : "created at graduation"} v={d.poolId} href={null} />
          </div>
          {d.pendingRecipientChange && (
            <div className="rounded-2xl border border-warn/30 bg-warn-soft p-4 text-sm text-warn">
              <b>Pending fee-recipient change:</b> Pons proposed moving this token&apos;s creator fees to <span className="mono">{short(d.pendingRecipientChange.recipient, 6)}</span>, executable from {new Date(d.pendingRecipientChange.effectiveAt * 1000).toLocaleString()} (3-day public timelock).
            </div>
          )}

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
  const onCurve = d.phase === 0;
  const tradable = d.phase === 0 || d.phase === 2;

  useEffect(() => {
    if (!client || !address) return;
    (side === "buy" ? client.getBalance({ address }) : client.readContract({ address: d.token, abi: tokenAbi, functionName: "balanceOf", args: [address] })).then(setBal).catch(() => setBal(null));
  }, [client, address, side, d.token, busy]);

  // Quote: exact curve maths before graduation (fresh reads), the v4 Quoter after (includes the Pons hook fee).
  useEffect(() => {
    setQuote(null);
    if (!client || amountIn === 0n || !tradable) return;
    const t = setTimeout(async () => {
      try {
        if (onCurve) {
          const c = (functionName: "getReserves" | "sellableTokens" | "feeBps" | "creatorTaxBps") => client.readContract({ address: d.curve, abi: curveAbi, functionName });
          const [[qr, tr], sellable, feeBps, taxBps, snipe] = await Promise.all([
            c("getReserves") as Promise<readonly [bigint, bigint]>, c("sellableTokens") as Promise<bigint>, c("feeBps") as Promise<bigint>, c("creatorTaxBps") as Promise<bigint>,
            address ? client.readContract({ address: d.curve, abi: curveAbi, functionName: "currentSnipeTaxBps", args: [address] }).catch(() => 0n) : Promise.resolve(0n),
          ]);
          const st = { quoteReserve: qr, tokenReserve: tr, sellable, feeBps, creatorTaxBps: taxBps, snipeBps: snipe };
          setQuote(side === "buy" ? quoteCurveBuy(st, amountIn).tokensOut : quoteCurveSell(st, amountIn));
        } else {
          const r = await client.simulateContract({ address: d.addresses.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: d.poolKey, zeroForOne: side === "buy", exactAmount: amountIn, hookData: "0x" as Hex }] as never });
          setQuote((r.result as readonly [bigint, bigint])[0]);
        }
      } catch { setQuote(null); }
    }, 300);
    return () => clearTimeout(t);
  }, [client, address, amountIn, side, onCurve, tradable, d.curve, d.poolKey, d.addresses.quoter]);

  async function approveIfNeeded(spender: Address) {
    if (!client || !address) return;
    const a = await client.readContract({ address: d.token, abi: tokenAbi, functionName: "allowance", args: [address, spender] });
    if (a < amountIn) await client.waitForTransactionReceipt({ hash: await writeContractAsync({ address: d.token, abi: tokenAbi, functionName: "approve", args: [spender, maxUint256], chainId: appChain.id }) });
  }

  async function trade() {
    if (!client || !address || !quote) return;
    setBusy(true); setMsg(null);
    try {
      const minOut = applySlippage(quote, slip);
      let hash: Hex;
      if (onCurve) {
        if (side === "sell") await approveIfNeeded(d.curve);
        hash = side === "buy"
          ? await writeContractAsync({ address: d.curve, abi: curveAbi, functionName: "buy", args: [amountIn, minOut, address], value: amountIn, chainId: appChain.id })
          : await writeContractAsync({ address: d.curve, abi: curveAbi, functionName: "sell", args: [amountIn, minOut, address], chainId: appChain.id });
      } else {
        if (side === "sell") {
          await approveIfNeeded(d.addresses.permit2);
          const [p2amt, exp] = await client.readContract({ address: d.addresses.permit2, abi: permit2Abi, functionName: "allowance", args: [address, d.token, d.addresses.universalRouter] });
          if (p2amt < amountIn || exp < Math.floor(Date.now() / 1000) + 600)
            await client.waitForTransactionReceipt({ hash: await writeContractAsync({ address: d.addresses.permit2, abi: permit2Abi, functionName: "approve", args: [d.token, d.addresses.universalRouter, (1n << 160n) - 1n, Math.floor(Date.now() / 1000) + 30 * 86400], chainId: appChain.id }) });
        }
        const tx = buildV4Swap({ router: d.addresses.universalRouter, key: d.poolKey, side, amountIn, minAmountOut: minOut, deadline: BigInt(Math.floor(Date.now() / 1000) + 1200) });
        hash = await sendTransactionAsync({ ...tx, chainId: appChain.id });
      }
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
        <label className="label">{side === "buy" ? "Pay (ETH)" : `Sell (${d.symbol})`}</label>
        <input className="input" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="0.0" />
        <div className="mt-1 flex justify-between text-xs text-ink-mute">
          <span>Balance: {bal == null ? "—" : eth(bal)}</span>
          {bal != null && bal > 0n && <button className="underline" onClick={() => setAmt(formatEther(side === "buy" ? (bal * 95n) / 100n : bal))}>max</button>}
        </div>
      </div>
      <div className="text-sm">Estimated output: <b className="tabular-nums">{quote == null ? "—" : `${eth(quote)} ${side === "buy" ? d.symbol : "ETH"}`}</b></div>
      <div className="flex items-center gap-2 text-xs text-ink-mute">Slippage
        {[50, 100, 300].map((b) => <button key={b} onClick={() => setSlip(b)} className={`rounded border px-2 py-0.5 ${slip === b ? "border-accent text-accent" : "border-paper-line"}`}>{b / 100}%</button>)}
      </div>
      {!tradable ? (
        <div className="rounded-lg border border-warn/30 bg-warn-soft p-3 text-sm text-warn">The curve sold out and the Uniswap pool is being created. Trading resumes in a few blocks.</div>
      ) : !address || chainId !== appChain.id ? <Connect /> : (
        <button className="btn-primary w-full" disabled={busy || !quote || amountIn === 0n || (bal != null && amountIn > bal)} onClick={trade}>{busy ? "Processing…" : side === "buy" ? "Buy" : "Sell"}</button>
      )}
      {msg && <div className="text-sm text-ink-soft">{msg}</div>}
      <p className="text-xs text-ink-mute">
        {onCurve ? "Trades go straight to this token's Pons bonding curve." : "Trades go straight to the Uniswap v4 pool via the canonical UniversalRouter."} {d.tradeFeePct}% fee per trade; {d.ownerPct}% goes to the account owner.
      </p>
    </div>
  );
}

function ClaimBox({ d, onDone }: { d: Details; onDone: () => void }) {
  const { address, chainId } = useAccount();
  const client = usePublicClient();
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const isOwner = address && address.toLowerCase() === d.recipient.toLowerCase();
  const balance = d.fees.escrowBalance ? BigInt(d.fees.escrowBalance) : 0n;
  const pending = BigInt(d.fees.pending);

  async function run(kind: "sweep" | "claim") {
    if (!client) return;
    setBusy(kind); setMsg(null);
    try {
      const hash = kind === "claim"
        ? await writeContractAsync({ address: d.addresses.escrow, abi: escrowAbi, functionName: "claim", chainId: appChain.id })
        : d.phase === 0
          ? await writeContractAsync({ address: d.curve, abi: curveAbi, functionName: "sweepFees", args: [0n], chainId: appChain.id }) // the fee recipient may sweep its curve directly
          : await writeContractAsync({ address: d.addresses.sweepOperator, abi: sweepOperatorAbi, functionName: "sweepPool", args: [d.poolId], chainId: appChain.id });
      const r = await client.waitForTransactionReceipt({ hash });
      setMsg(r.status === "success" ? (kind === "claim" ? "Fees claimed to your wallet." : "Fees moved to your claimable balance.") : "Transaction failed.");
      onDone();
    } catch (e) {
      const m = (e as Error).message.split("\n")[0];
      setMsg(kind === "sweep" ? `Sweep not possible right now${d.phase === 2 ? " (Pons' relay allows one pool sweep per hour)" : ""}. ${m}` : m);
    } finally { setBusy(null); }
  }

  return (
    <div className="card space-y-3 p-5 text-sm">
      <div className="font-semibold">Account owner?</div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-paper-line p-3"><div className="label">Waiting for sweep</div><div className="font-display text-xl font-extrabold tabular-nums">≈ {eth(pending)} <span className="text-xs text-ink-mute">ETH</span></div></div>
        <div className="rounded-xl border border-paper-line p-3"><div className="label">Claimable now</div><div className="font-display text-xl font-extrabold tabular-nums">{d.fees.escrowBalance == null ? "—" : eth(balance)} <span className="text-xs text-ink-mute">ETH</span></div></div>
      </div>
      <p className="text-xs text-ink-mute">Fees collect on the token first; a sweep (by Pons&apos; keeper, by anyone through Pons&apos; sweep relay, or by the owner) credits them to the owner&apos;s balance in the Pons escrow. Only the owner wallet can withdraw it. &quot;Claimable now&quot; is that wallet&apos;s whole Pons balance.</p>
      {isOwner && chainId === appChain.id ? (
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" disabled={!!busy || pending === 0n || d.phase === 1} onClick={() => run("sweep")}>{busy === "sweep" ? "Sweeping…" : "Sweep fees"}</button>
          <button className="btn-primary" disabled={!!busy || balance === 0n} onClick={() => run("claim")}>{busy === "claim" ? "Claiming…" : "Claim ETH"}</button>
        </div>
      ) : (
        <p className="text-ink-soft">Only <span className="mono">{short(d.recipient, 6)}</span> can claim the fees. See the <Link href="/claim" className="underline">claim guide</Link> to access this wallet from your pump.fun/Fomo account.</p>
      )}
      {msg && <p className="text-ink-soft">{msg}</p>}
    </div>
  );
}
