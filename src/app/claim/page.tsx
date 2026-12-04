"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import type { Address, Chain } from "viem";
import { Connect } from "@/components/Connect";
import { robinhoodMainnet } from "@/core/chains";
import { escrowAbi } from "@/core/pons/abis";
import { appChain } from "@/lib/wagmi";
import { api, eth } from "@/lib/format";

type C = { address: string; escrow: Address; sweepOperator: Address; escrowBalance: string; tokens: { token: string; curve: string | null; poolId: string | null; name: string; symbol: string; username: string; swept: string }[] };

function addChain(c: Chain) {
  const eth = (globalThis as { ethereum?: { request: (a: unknown) => Promise<unknown> } }).ethereum;
  if (!eth) return alert("No wallet (e.g. MetaMask) detected in this browser.");
  eth.request({
    method: "wallet_addEthereumChain",
    params: [{ chainId: `0x${c.id.toString(16)}`, chainName: c.name, nativeCurrency: c.nativeCurrency, rpcUrls: c.rpcUrls.default.http, blockExplorerUrls: c.blockExplorers ? [c.blockExplorers.default.url] : [] }],
  }).catch((e: Error) => alert(e.message));
}

export default function ClaimGuide() {
  const { address, chainId } = useAccount();
  const client = usePublicClient();
  const { writeContractAsync } = useWriteContract();
  const [data, setData] = useState<C | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => address && api<C>(`/api/claimable?address=${address}`).then(setData).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, [address]); // eslint-disable-line react-hooks/exhaustive-deps

  async function claim() {
    if (!address || !data || !client) return;
    setBusy("claim"); setMsg(null);
    try {
      const r = await client.waitForTransactionReceipt({ hash: await writeContractAsync({ address: data.escrow, abi: escrowAbi, functionName: "claim", chainId: appChain.id }) });
      setMsg(r.status === "success" ? "Fees claimed." : "Claim failed.");
      load();
    } catch (e) { setMsg((e as Error).message.split("\n")[0]); } finally { setBusy(null); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-4xl font-extrabold tracking-tight">Claim your fees</h1>
        <p className="text-sm text-ink-soft">
          If your pump.fun or Fomo profile was tokenized on Ownd, creator fees from every trade (in ETH) accumulate in the Pons escrow on Robinhood Chain for
          <b> your account&apos;s EVM wallet address</b> (your self-custodial Privy wallet). Only that address can claim them. Ownd never holds your fees.
        </p>
      </div>

      <div className="rounded-2xl border border-bad/30 bg-bad-soft p-4 text-sm text-bad">
        <b>Security:</b> a private key gives full control over your funds. Never share it with anyone, including Ownd. Ownd will <b>never</b> ask for
        your private key or seed phrase. Only export it inside the official pump.fun / Fomo app, and beware of fake sites and &quot;tools&quot;.
      </div>

      <Step n={1} title="Export your account's EVM private key">
        <p>pump.fun and Fomo use <b>Privy</b> embedded wallets, and both offer a private key export in the account settings. Menus can change, but usually:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Open the official app or website and sign in.</li>
          <li>Go to <i>Profile / Settings → Wallet</i> (or <i>Account → Export</i>).</li>
          <li>Choose <b>Export private key</b> for the <b>EVM</b> wallet (not Solana). This usually requires an email/OTP or biometric confirmation.</li>
          <li>Make sure the EVM address shown is <b>exactly</b> the &quot;Creator fee recipient&quot; on the Ownd token page.</li>
        </ul>
        <p className="text-xs text-ink-mute">The exact steps are defined by pump.fun / Fomo, not Ownd. If in doubt, follow the platform&apos;s official help center.</p>
      </Step>

      <Step n={2} title="Import it into MetaMask">
        <ul className="list-disc space-y-1 pl-5">
          <li>Open MetaMask → account menu → <i>Add account or hardware wallet</i> → <i>Import account</i>.</li>
          <li>Paste the EVM private key → <i>Import</i>.</li>
          <li>Check that the new account&apos;s address equals the fee recipient address.</li>
        </ul>
      </Step>

      <Step n={3} title="Add Robinhood Chain">
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={() => addChain(robinhoodMainnet)}>Add Robinhood Chain (4663)</button>
        </div>
        <div className="mt-2 grid gap-1 text-xs text-ink-mute">
          <div>RPC: <span className="mono">{robinhoodMainnet.rpcUrls.default.http[0]}</span> · Gas: ETH · Explorer: <span className="mono">{robinhoodMainnet.blockExplorers.default.url}</span></div>
          <div>Claiming costs a little gas in ETH on Robinhood Chain, so the address needs a small ETH balance there.</div>
        </div>
      </Step>

      <Step n={4} title="Claim">
        {!address || chainId !== appChain.id ? (
          <div className="space-y-2"><p>Connect the wallet you just imported.</p><Connect /></div>
        ) : !data ? <p>Loading…</p> : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-paper-line p-3">
              <div>Your claimable Pons balance: <b>{eth(data.escrowBalance)} ETH</b></div>
              <button className="btn-primary ml-auto" disabled={!!busy || BigInt(data.escrowBalance) === 0n} onClick={claim}>{busy ? "Claiming…" : "Claim ETH"}</button>
            </div>
            {data.tokens.length === 0 ? (
              <p>No Ownd token routes fees to <span className="mono">{address}</span>.</p>
            ) : data.tokens.map((t) => (
              <div key={t.token} className="flex flex-wrap items-center gap-3 rounded-lg border border-paper-line p-3">
                <div><Link href={`/token/${t.token}`} className="font-semibold underline">{t.name} (${t.symbol})</Link><div className="text-xs text-ink-mute">@{t.username} · credited so far {eth(t.swept)} ETH</div></div>
                <Link href={`/token/${t.token}`} className="btn-ghost ml-auto">Sweep pending fees</Link>
              </div>
            ))}
            <p className="text-xs text-ink-mute">Fees from new trades first sit on the token and are swept into this balance by Pons (or by you from the token page).</p>
          </div>
        )}
        {msg && <p className="mt-2 text-ink-soft">{msg}</p>}
      </Step>

      <p className="text-xs text-ink-mute">Don&apos;t want your profile tokenized? <Link href="/opt-out" className="underline">Request an opt-out</Link>.</p>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-3 p-5 text-sm">
      <h2 className="flex items-center gap-3 font-semibold"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-hot text-xs font-bold text-[#0b0a24]">{n}</span>{title}</h2>
      {children}
    </section>
  );
}
