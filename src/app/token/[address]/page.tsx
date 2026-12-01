"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useState } from "react";
import { useAccount, usePublicClient, useSendTransaction, useWriteContract } from "wagmi";
import { formatEther, maxUint256, parseEther, type Address, type Hex } from "viem";
import { Avatar, Pill, Unofficial } from "@/components/Badges";
import { Connect } from "@/components/Connect";
import { PriceChart } from "@/components/PriceChart";
import { encodeClaim } from "@/core/montra/claim";
import { applySlippage, buildSwap, erc20Abi, permit2Abi, quoterAbi } from "@/core/montra/swap";
import type { PoolKey } from "@/core/montra/pool";
import { appChain } from "@/lib/wagmi";
import { api, hype, price, short } from "@/lib/format";

interface Details {
  token: Address; poolId: Hex; poolKey: PoolKey; universalRouter: Address; permit2: Address; quoter: Address; hook: Address;
  name: string; symbol: string; platform: string; profileId: string; username: string; avatarUrl: string | null;
  recipient: Address; tierPct: number; status: string; creator: string | null; txHash: string | null;
  priceHype: number | null; fees: { claimed: string; claimable: string; total: string; claimableOk: boolean };
  chart: { t: number; price: number }[]; network: string;
}

export default function TokenPage({ params }: { params: Promise<{ address: string }> }) {
  const { address: tokenAddr } = use(params);
  const [d, setD] = useState<Details | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<Details>(`/api/token/${tokenAddr}`).then(setD).catch((e) => setErr(e.message)), [tokenAddr]);
  useEffect(() => { load(); }, [load]);

  if (err) return <div className="card border-bad/40 bg-bad-soft p-4 text-sm text-bad">{err}</div>;
  if (!d) return <div className="card h-64 animate-pulse" />;
  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center gap-4 p-5">
        <Avatar src={d.avatarUrl} alt={d.username} size={56} />
        <div>
          <div className="text-2xl font-bold">{d.name} <span className="text-ink-mute">${d.symbol}</span></div>
          <div className="text-sm text-ink-soft">Token komunitas untuk @{d.username} ({d.platform === "pumpfun" ? "pump.fun" : "Fomo"}) · tier fee {d.tierPct}%</div>
        </div>
        <div className="ml-auto flex flex-col items-end gap-1"><Unofficial />{d.status === "mismatch" && <Pill tone="bad">PERINGATAN: rute fee tidak cocok</Pill>}</div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <div className="card p-5">
            <div className="flex items-baseline justify-between">
              <div><div className="label">Harga</div><div className="text-2xl font-semibold tabular-nums">{price(d.priceHype)} <span className="text-sm text-ink-mute">HYPE / token</span></div></div>
              <button className="btn-ghost" onClick={load}>Muat ulang</button>
            </div>
            <div className="mt-4"><PriceChart points={d.chart} /></div>
          </div>
          <div className="card grid gap-4 p-5 sm:grid-cols-3">
            <Stat k="Total fee untuk pemilik" v={`${hype(d.fees.total)} HYPE`} />
            <Stat k="Sudah diklaim" v={`${hype(d.fees.claimed)} HYPE`} />
            <Stat k="Siap diklaim" v={d.fees.claimableOk ? `${hype(d.fees.claimable)} HYPE` : "—"} />
          </div>
          <div className="card space-y-2 p-5 text-sm">
            <Info k="Token"><span className="mono">{d.token}</span></Info>
            <Info k="Penerima creator fee (pemilik akun)"><span className="mono">{d.recipient}</span></Info>
            <Info k="Pool ID (Uniswap v4)"><span className="mono">{d.poolId}</span></Info>
            <Info k="Diluncurkan oleh"><span className="mono">{d.creator ?? "—"}</span> <span className="text-ink-mute">(tidak menerima creator fee)</span></Info>
          </div>
          <ClaimBox d={d} onDone={load} />
        </div>
        <TradeBox d={d} onDone={load} />
      </div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) { return <div><div className="label">{k}</div><div className="text-lg font-semibold tabular-nums">{v}</div></div>; }
function Info({ k, children }: { k: string; children: React.ReactNode }) { return <div><div className="text-xs text-ink-mute">{k}</div><div>{children}</div></div>; }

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
      setMsg(r.status === "success" ? "Transaksi berhasil." : "Transaksi gagal.");
      setAmt("");
      onDone();
    } catch (e) { setMsg((e as Error).message.split("\n")[0]); } finally { setBusy(false); }
  }

  return (
    <div className="card space-y-4 self-start p-5 lg:sticky lg:top-6">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-paper p-1 text-sm">
        {(["buy", "sell"] as const).map((s) => <button key={s} onClick={() => { setSide(s); setAmt(""); }} className={`rounded-md py-1.5 ${side === s ? "bg-white font-semibold shadow-sm" : "text-ink-mute"}`}>{s === "buy" ? "Beli" : "Jual"}</button>)}
      </div>
      <div>
        <label className="label">{side === "buy" ? "Bayar (HYPE)" : `Jual (${d.symbol})`}</label>
        <input className="input" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="0.0" />
        <div className="mt-1 flex justify-between text-xs text-ink-mute">
          <span>Saldo: {bal == null ? "—" : hype(bal)}</span>
          {bal != null && bal > 0n && <button className="underline" onClick={() => setAmt(formatEther(side === "buy" ? (bal * 95n) / 100n : bal))}>max</button>}
        </div>
      </div>
      <div className="text-sm">Perkiraan diterima: <b className="tabular-nums">{quote == null ? "—" : `${hype(quote)} ${side === "buy" ? d.symbol : "HYPE"}`}</b></div>
      <div className="flex items-center gap-2 text-xs text-ink-mute">Slippage
        {[50, 100, 300].map((b) => <button key={b} onClick={() => setSlip(b)} className={`rounded border px-2 py-0.5 ${slip === b ? "border-accent text-accent" : "border-paper-line"}`}>{b / 100}%</button>)}
      </div>
      {!address || chainId !== appChain.id ? <Connect /> : (
        <button className="btn-primary w-full" disabled={busy || !quote || amountIn === 0n || (bal != null && amountIn > bal)} onClick={trade}>{busy ? "Memproses…" : side === "buy" ? "Beli" : "Jual"}</button>
      )}
      {msg && <div className="text-sm text-ink-soft">{msg}</div>}
      <p className="text-xs text-ink-mute">Trade langsung ke pool Uniswap v4 via UniversalRouter kanonik. Fee {d.tierPct}% per transaksi; sebagian besar ke pemilik akun.</p>
    </div>
  );
}

function ClaimBox({ d, onDone }: { d: Details; onDone: () => void }) {
  const { address, chainId } = useAccount();
  const client = usePublicClient();
  const { sendTransactionAsync } = useSendTransaction();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const isOwner = address && address.toLowerCase() === d.recipient.toLowerCase();
  async function claim() {
    if (!client || !address) return;
    setBusy(true); setMsg(null);
    try {
      const hash = await sendTransactionAsync({ to: d.hook, data: encodeClaim(d.poolId, address), chainId: appChain.id });
      const r = await client.waitForTransactionReceipt({ hash });
      setMsg(r.status === "success" ? "Fee berhasil diklaim." : "Klaim gagal.");
      onDone();
    } catch (e) { setMsg((e as Error).message.split("\n")[0]); } finally { setBusy(false); }
  }
  return (
    <div className="card space-y-2 p-5 text-sm">
      <div className="font-semibold">Pemilik akun?</div>
      {isOwner && chainId === appChain.id ? (
        <>
          <p>Wallet kamu adalah penerima fee token ini. Siap diklaim: <b>{hype(d.fees.claimable)} HYPE</b>.</p>
          <button className="btn-primary" disabled={busy || BigInt(d.fees.claimable) === 0n} onClick={claim}>{busy ? "Mengklaim…" : "Klaim fee"}</button>
          {msg && <p className="text-ink-soft">{msg}</p>}
        </>
      ) : (
        <p className="text-ink-soft">Hanya alamat <span className="mono">{short(d.recipient, 6)}</span> yang bisa mengklaim fee. Lihat <Link href="/claim" className="underline">panduan klaim</Link> untuk mengakses wallet ini dari akun pump.fun/Fomo kamu.</p>
      )}
    </div>
  );
}
