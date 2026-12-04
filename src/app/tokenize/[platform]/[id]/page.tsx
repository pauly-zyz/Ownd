"use client";
import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { useAccount, usePublicClient, useSendTransaction } from "wagmi";
import { formatEther, parseEther, type Address, type Hex } from "viem";
import { Avatar, CommunityChip, Pill } from "@/components/Badges";
import { Connect } from "@/components/Connect";
import { assertCalldataRoutesTo, sanitizeSymbol } from "@/core/montra/launch";
import type { ResolvedProfile } from "@/core/resolver/types";
import { appChain } from "@/lib/wagmi";
import { api, compact, hype } from "@/lib/format";

interface ResolveRes {
  profile: ResolvedProfile;
  duplicates: { existing: { token: string; source: "ownd" | "onchain" | "imitation" }[]; optedOut: boolean; similar?: { token: string; name: string | null; symbol: string | null }[] };
  canTokenize: boolean;
  indexer: { synced: boolean; lag: number | null; maxLag: number };
  montraStatus: { available: boolean; reason?: string };
  suggested: { name: string; symbol: string };
  tiers: { pct: number; isDefault: boolean; montraPct: number; creatorPct: number }[];
  network: { name: string; chainId: number };
  montra: { factory: string; source: string };
}
interface PrepareRes {
  launchId: number;
  tx: { to: Address; data: Hex; value: string; chainId: number };
  preview: { recipient: Address; tierPct: number; montraPct: number; creatorPct: number; name: string; symbol: string; description: string; initialBuyHype: string; launchFeeHype: string };
}
type Status = { id: number; status: string; token: string | null; txHash: string | null; error: string | null };

const SRC_LABEL = { ownd: "Ownd", onchain: "on-chain (pays fees to this address)", imitation: "imitation token detected" } as const;

export default function TokenizePage({ params }: { params: Promise<{ platform: string; id: string }> }) {
  const { platform, id } = use(params);
  const [data, setData] = useState<ResolveRes | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tier, setTier] = useState(1);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [buy, setBuy] = useState("0");
  const [ack, setAck] = useState(false);
  const [prep, setPrep] = useState<PrepareRes | null>(null);
  const [gas, setGas] = useState<bigint | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const { address, chainId } = useAccount();
  const client = usePublicClient();
  const { sendTransactionAsync } = useSendTransaction();

  useEffect(() => {
    api<ResolveRes>(`/api/resolve?platform=${platform}&id=${encodeURIComponent(id)}`)
      .then((d) => { setData(d); setName(d.suggested.name); setSymbol(d.suggested.symbol); })
      .catch((e) => setErr(e.message));
  }, [platform, id]);

  // Invalidate the preview whenever an input changes.
  useEffect(() => { setPrep(null); setGas(null); }, [tier, name, symbol, buy]);

  const buyWei = useMemo(() => { try { return parseEther(buy || "0"); } catch { return null; } }, [buy]);

  async function preview() {
    if (!data?.profile.evmAddress || buyWei == null) return;
    setBusy(true); setErr(null);
    try {
      const p = await api<PrepareRes>("/api/launch/prepare", { method: "POST", body: JSON.stringify({ platform, id, tierPct: tier, name, symbol, recipient: data.profile.evmAddress, initialBuyHype: buyWei.toString() }) });
      // Client-side defence: decode the calldata ourselves and check the route.
      assertCalldataRoutesTo(p.tx.data, data.profile.evmAddress, BigInt(p.tx.value));
      setPrep(p);
      if (client && address) {
        client.estimateGas({ account: address, to: p.tx.to, data: p.tx.data, value: BigInt(p.tx.value) }).then(setGas).catch(() => setGas(null));
      }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  async function sign() {
    if (!prep || !data?.profile.evmAddress) return;
    setBusy(true); setErr(null);
    try {
      assertCalldataRoutesTo(prep.tx.data, data.profile.evmAddress, BigInt(prep.tx.value));
      if (prep.tx.chainId !== appChain.id) throw new Error("Network mismatch");
      const hash = await sendTransactionAsync({ to: prep.tx.to, data: prep.tx.data, value: BigInt(prep.tx.value), chainId: appChain.id });
      const s = await api<Status>("/api/launch/submit", { method: "POST", body: JSON.stringify({ launchId: prep.launchId, txHash: hash }) });
      setStatus(s);
      for (let i = 0; i < 60 && s.status === "pending"; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const n = await api<Status>(`/api/launch/${prep.launchId}`);
        setStatus(n);
        if (n.status !== "pending") break;
      }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  if (err && !data) return <div className="rounded-2xl border border-bad/30 bg-bad-soft p-4 text-sm text-bad">{err}</div>;
  if (!data) return <div className="skeleton h-64" />;
  const p = data.profile;
  const t = data.tiers.find((x) => x.pct === tier)!;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        <div className="card flex items-center gap-4 p-5">
          <Avatar src={p.avatarUrl} alt={p.username} size={56} />
          <div className="min-w-0">
            <div className="font-display text-2xl font-extrabold">@{p.username}</div>
            <div className="text-sm text-ink-mute">{p.platform === "pumpfun" ? <>pump.fun · {compact(p.followers)} followers</> : "Fomo · owner-registered"}</div>
          </div>
          <div className="ml-auto"><CommunityChip /></div>
        </div>

        <section className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold">1. Creator fee recipient</h2>
          {p.level === "verified" ? (
            <div className="rounded-xl border border-good/30 bg-good-soft p-4">
              <div className="text-xs font-medium text-good">VERIFIED</div>
              <div className="mono mt-1 text-ink">{p.evmAddress}</div>
            </div>
          ) : (
            <div className="rounded-xl border border-bad/30 bg-bad-soft p-4 text-sm text-bad">
              <b>Not verified — tokenization refused.</b>
              <ul className="mt-1 list-disc pl-5">{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              {p.platform === "fomo" && <p className="mt-2">Are you @{p.username}? <Link className="underline" href={`/fomo/register?handle=${p.username}`}>Register your Fomo profile</Link>.</p>}
            </div>
          )}
          {p.sources.some((s) => /NOT matched/.test(s.label)) && (
            <div className="rounded-xl border border-warn/30 bg-warn-soft p-3 text-xs text-warn">
              This wallet comes from Fomo&apos;s data provider and has <b>not</b> been matched to the trader&apos;s on-chain positions. If it is wrong, creator fees go to the wrong address <b>permanently</b>. The owner can register at /fomo/register to prove it.
            </div>
          )}
          <div>
            <div className="label">Verification sources</div>
            <ul className="space-y-1.5 text-sm">
              {p.sources.map((s) => (
                <li key={s.kind} className="flex gap-2">
                  <span className={s.ok ? "text-good" : "text-bad"}>{s.ok ? "✓" : "✗"}</span>
                  <span>{s.label}{s.detail ? <span className="text-ink-mute"> — {s.detail}</span> : null}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {!data.montraStatus.available && (
          <section className="rounded-2xl border border-warn/30 bg-warn-soft p-5 text-sm text-warn"><b>Tokenization is not active on this network.</b> {data.montraStatus.reason}</section>
        )}
        {data.montraStatus.available && !data.indexer.synced && (
          <section className="rounded-2xl border border-warn/30 bg-warn-soft p-5 text-sm text-warn">
            <b>Indexer not in sync</b> ({data.indexer.lag ?? "?"} blocks behind). Tokenization is paused until every on-chain Montra launch is indexed, so the one-profile-one-token rule can be enforced.
          </section>
        )}
        {data.duplicates.existing.length === 0 && (data.duplicates.similar?.length ?? 0) > 0 && (
          <section className="rounded-2xl border border-paper-line bg-white/[0.02] p-4 text-xs text-ink-soft">
            <b className="text-ink">Heads-up:</b> other Montra tokens use a similar name, but they do <b>not</b> route fees to this profile:{" "}
            {data.duplicates.similar!.slice(0, 3).map((x) => (x.name ?? "?") + " (" + (x.symbol ?? "?") + ")").join(", ")}
            {data.duplicates.similar!.length > 3 ? " +" + (data.duplicates.similar!.length - 3) + " more" : ""}.
          </section>
        )}
        {(data.duplicates.existing.length > 0 || data.duplicates.optedOut) && (
          <section className="rounded-2xl border border-warn/30 bg-warn-soft p-5 text-sm text-warn">
            {data.duplicates.optedOut && <p><b>The account owner opted out.</b> This profile cannot be tokenized.</p>}
            {data.duplicates.existing.length > 0 && (
              <>
                <p><b>One profile = one token.</b> This profile already has a token:</p>
                <ul className="mt-1 list-disc pl-5">
                  {data.duplicates.existing.map((e) => (
                    <li key={e.token}><span className="mono">{e.token}</span> ({SRC_LABEL[e.source]}){e.source === "ownd" && e.token.startsWith("0x") && e.token.length === 42 ? <> — <Link className="underline" href={`/token/${e.token}`}>view</Link></> : null}</li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        <section className={`card space-y-4 p-5 ${data.canTokenize ? "" : "pointer-events-none opacity-50"}`}>
          <h2 className="font-display text-lg font-bold">2. Fee tier & token identity</h2>
          <div className="flex flex-wrap gap-2">
            {data.tiers.map((x) => (
              <button key={x.pct} onClick={() => setTier(x.pct)} className={`rounded-lg border px-4 py-2 text-sm ${tier === x.pct ? "border-accent bg-accent-soft font-semibold text-accent" : "border-paper-line bg-white/[0.03] text-ink-soft hover:border-white/20"}`}>
                {x.pct}%{x.isDefault ? " (default)" : ""}
              </button>
            ))}
          </div>
          <p className="text-xs text-ink-mute">Per trade: Montra takes {t.montraPct}%, the account owner ±{t.creatorPct}% (before Montra's LP slice activates). The fee route <b>cannot be changed</b> after launch.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label">Token name</label><input className="input" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><label className="label">Ticker</label><input className="input" maxLength={10} value={symbol} onChange={(e) => setSymbol(sanitizeSymbol(e.target.value))} /></div>
          </div>
          <div className="max-w-xs"><label className="label">Initial buy (HYPE, optional)</label><input className="input" inputMode="decimal" value={buy} onChange={(e) => setBuy(e.target.value)} />{buyWei == null && <p className="mt-1 text-xs text-bad">Invalid amount</p>}</div>
          <p className="text-xs text-ink-mute">Name/ticker must not use the pump.fun or Fomo name or brand. The on-chain description notes that the token is a community token, not created or endorsed by the account owner.</p>
        </section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        <div className="card space-y-4 p-5">
          <h2 className="font-display text-lg font-bold">3. Preview & sign</h2>
          {!address ? (
            <div className="space-y-2 text-sm"><p>Connect a wallet to continue.</p><Connect /></div>
          ) : chainId !== appChain.id ? (
            <div className="space-y-2 text-sm"><p>Switch network to {appChain.name}.</p><Connect /></div>
          ) : !prep ? (
            <button className="btn-primary w-full" disabled={!data.canTokenize || busy || !name || !symbol || buyWei == null} onClick={preview}>{busy ? "Preparing…" : "Create preview"}</button>
          ) : (
            <>
              <dl className="space-y-2 text-sm">
                <Row k="Fee recipient"><span className="mono">{prep.preview.recipient}</span></Row>
                <Row k="Token">{prep.preview.name} (${prep.preview.symbol})</Row>
                <Row k="Fee tier">{prep.preview.tierPct}% · Montra {prep.preview.montraPct}% · owner ±{prep.preview.creatorPct}%</Row>
                <Row k="Launch fee">{prep.preview.launchFeeHype} HYPE</Row>
                <Row k="Initial buy">{hype(prep.preview.initialBuyHype)} HYPE</Row>
                <Row k="Estimated gas">{gas ? `${gas.toLocaleString()} units` : "—"}</Row>
                <Row k="Network">{appChain.name} ({appChain.id})</Row>
                <Row k="Total sent">{formatEther(BigInt(prep.tx.value))} HYPE + gas</Row>
              </dl>
              <label className="flex gap-2 text-xs text-ink-soft">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                I understand this is a community token, not created or endorsed by the account owner or the platform, and that creator fees flow to the address above permanently.
              </label>
              <button className="btn-primary w-full" disabled={!ack || busy || !!status} onClick={sign}>{busy ? "Processing…" : "Sign & launch"}</button>
              <button className="btn-ghost w-full" disabled={busy} onClick={() => setPrep(null)}>Edit</button>
            </>
          )}
          {status && (
            <div className="rounded-lg border border-paper-line p-3 text-sm">
              Status: <Pill tone={status.status === "confirmed" ? "good" : status.status === "pending" ? "warn" : "bad"}>{status.status}</Pill>
              {status.token && <div className="mt-2"><Link className="btn-primary w-full" href={`/token/${status.token}`}>Open token page</Link></div>}
              {status.error && <div className="mt-1 text-bad">{status.error}</div>}
            </div>
          )}
          {err && <div className="rounded-lg bg-bad-soft p-3 text-sm text-bad">{err}</div>}
        </div>
        <p className="px-1 text-xs text-ink-mute">Montra factory: <span className="mono">{data.montra.factory}</span> ({data.montra.source})</p>
      </aside>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (<div><dt className="text-xs text-ink-mute">{k}</dt><dd>{children}</dd></div>);
}
