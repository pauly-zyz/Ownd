"use client";
import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { useAccount, usePublicClient, useSendTransaction } from "wagmi";
import { formatEther, parseEther, type Address, type Hex } from "viem";
import { Avatar, Pill, Unofficial } from "@/components/Badges";
import { Connect } from "@/components/Connect";
import { assertCalldataRoutesTo, sanitizeSymbol } from "@/core/montra/launch";
import type { ResolvedProfile } from "@/core/resolver/types";
import { appChain } from "@/lib/wagmi";
import { api, compact, hype } from "@/lib/format";

interface ResolveRes {
  profile: ResolvedProfile;
  duplicates: { existing: { token: string; source: "ownd" | "onchain" | "imitation" }[]; optedOut: boolean };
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

const SRC_LABEL = { ownd: "Ownd", onchain: "on-chain (fee ke alamat ini)", imitation: "token tiruan terdeteksi" } as const;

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
      if (prep.tx.chainId !== appChain.id) throw new Error("Jaringan tidak cocok");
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

  if (err && !data) return <div className="card border-bad/40 bg-bad-soft p-4 text-sm text-bad">{err}</div>;
  if (!data) return <div className="card h-64 animate-pulse" />;
  const p = data.profile;
  const t = data.tiers.find((x) => x.pct === tier)!;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        <div className="card flex items-center gap-4 p-5">
          <Avatar src={p.avatarUrl} alt={p.username} size={56} />
          <div className="min-w-0">
            <div className="text-xl font-bold">@{p.username}</div>
            <div className="text-sm text-ink-mute">{p.platform === "pumpfun" ? "pump.fun" : "Fomo"} · {compact(p.followers)} followers</div>
          </div>
          <div className="ml-auto"><Unofficial /></div>
        </div>

        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">1. Penerima creator fee</h2>
          {p.level === "verified" ? (
            <div className="rounded-lg border border-good/30 bg-good-soft p-3">
              <div className="text-xs font-medium text-good">TERVERIFIKASI</div>
              <div className="mono mt-1 text-ink">{p.evmAddress}</div>
            </div>
          ) : (
            <div className="rounded-lg border border-bad/30 bg-bad-soft p-3 text-sm text-bad">
              <b>Tidak terverifikasi — tokenisasi ditolak.</b>
              <ul className="mt-1 list-disc pl-5">{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          )}
          <div>
            <div className="label">Sumber verifikasi</div>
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
          <section className="card border-warn/40 bg-warn-soft p-5 text-sm text-warn"><b>Tokenisasi belum aktif di jaringan ini.</b> {data.montraStatus.reason}</section>
        )}
        {data.montraStatus.available && !data.indexer.synced && (
          <section className="card border-warn/40 bg-warn-soft p-5 text-sm text-warn">
            <b>Indexer belum sinkron</b> (tertinggal {data.indexer.lag ?? "?"} blok). Tokenisasi ditunda sampai semua launch Montra on-chain tercatat, supaya aturan satu profil = satu token bisa dicek.
          </section>
        )}
        {(data.duplicates.existing.length > 0 || data.duplicates.optedOut) && (
          <section className="card border-warn/40 bg-warn-soft p-5 text-sm text-warn">
            {data.duplicates.optedOut && <p><b>Pemilik akun memilih opt-out.</b> Profil ini tidak bisa di-tokenize.</p>}
            {data.duplicates.existing.length > 0 && (
              <>
                <p><b>Satu profil = satu token.</b> Profil ini sudah punya token:</p>
                <ul className="mt-1 list-disc pl-5">
                  {data.duplicates.existing.map((e) => (
                    <li key={e.token}><span className="mono">{e.token}</span> ({SRC_LABEL[e.source]}){e.source === "ownd" && e.token.startsWith("0x") && e.token.length === 42 ? <> — <Link className="underline" href={`/token/${e.token}`}>lihat</Link></> : null}</li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        <section className={`card space-y-4 p-5 ${data.canTokenize ? "" : "pointer-events-none opacity-50"}`}>
          <h2 className="font-semibold">2. Tier fee & identitas token</h2>
          <div className="flex flex-wrap gap-2">
            {data.tiers.map((x) => (
              <button key={x.pct} onClick={() => setTier(x.pct)} className={`rounded-lg border px-4 py-2 text-sm ${tier === x.pct ? "border-accent bg-accent-soft font-semibold text-accent" : "border-paper-line bg-white"}`}>
                {x.pct}%{x.isDefault ? " (default)" : ""}
              </button>
            ))}
          </div>
          <p className="text-xs text-ink-mute">Per transaksi: Montra mengambil {t.montraPct}%, pemilik akun ±{t.creatorPct}% (sebelum LP slice Montra aktif). Rute fee <b>tidak bisa diubah</b> setelah launch.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label">Nama token</label><input className="input" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><label className="label">Ticker</label><input className="input" maxLength={10} value={symbol} onChange={(e) => setSymbol(sanitizeSymbol(e.target.value))} /></div>
          </div>
          <div className="max-w-xs"><label className="label">Initial buy (HYPE, opsional)</label><input className="input" inputMode="decimal" value={buy} onChange={(e) => setBuy(e.target.value)} />{buyWei == null && <p className="mt-1 text-xs text-bad">Jumlah tidak valid</p>}</div>
          <p className="text-xs text-ink-mute">Nama/ticker tidak boleh memakai nama atau merek pump.fun/Fomo. Deskripsi token otomatis diawali label &quot;Unofficial — dibuat komunitas&quot;.</p>
        </section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        <div className="card space-y-4 p-5">
          <h2 className="font-semibold">3. Preview & tanda tangan</h2>
          {!address ? (
            <div className="space-y-2 text-sm"><p>Hubungkan wallet untuk melanjutkan.</p><Connect /></div>
          ) : chainId !== appChain.id ? (
            <div className="space-y-2 text-sm"><p>Ganti jaringan ke {appChain.name}.</p><Connect /></div>
          ) : !prep ? (
            <button className="btn-primary w-full" disabled={!data.canTokenize || busy || !name || !symbol || buyWei == null} onClick={preview}>{busy ? "Menyiapkan…" : "Buat preview"}</button>
          ) : (
            <>
              <dl className="space-y-2 text-sm">
                <Row k="Penerima fee"><span className="mono">{prep.preview.recipient}</span></Row>
                <Row k="Token">{prep.preview.name} (${prep.preview.symbol})</Row>
                <Row k="Tier fee">{prep.preview.tierPct}% · Montra {prep.preview.montraPct}% · pemilik ±{prep.preview.creatorPct}%</Row>
                <Row k="Biaya launch">{prep.preview.launchFeeHype} HYPE</Row>
                <Row k="Initial buy">{hype(prep.preview.initialBuyHype)} HYPE</Row>
                <Row k="Estimasi gas">{gas ? `${gas.toLocaleString()} unit` : "—"}</Row>
                <Row k="Jaringan">{appChain.name} ({appChain.id})</Row>
                <Row k="Total dikirim">{formatEther(BigInt(prep.tx.value))} HYPE + gas</Row>
              </dl>
              <label className="flex gap-2 text-xs text-ink-soft">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                Saya paham token ini tidak resmi, tidak berafiliasi dengan pemilik akun maupun platformnya, dan creator fee mengalir ke alamat di atas secara permanen.
              </label>
              <button className="btn-primary w-full" disabled={!ack || busy || !!status} onClick={sign}>{busy ? "Memproses…" : "Tanda tangan & launch"}</button>
              <button className="btn-ghost w-full" disabled={busy} onClick={() => setPrep(null)}>Ubah</button>
            </>
          )}
          {status && (
            <div className="rounded-lg border border-paper-line p-3 text-sm">
              Status: <Pill tone={status.status === "confirmed" ? "good" : status.status === "pending" ? "warn" : "bad"}>{status.status}</Pill>
              {status.token && <div className="mt-2"><Link className="btn-primary w-full" href={`/token/${status.token}`}>Buka halaman token</Link></div>}
              {status.error && <div className="mt-1 text-bad">{status.error}</div>}
            </div>
          )}
          {err && <div className="rounded-lg bg-bad-soft p-3 text-sm text-bad">{err}</div>}
        </div>
        <p className="px-1 text-xs text-ink-mute">Factory Montra: <span className="mono">{data.montra.factory}</span> ({data.montra.source})</p>
      </aside>
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (<div><dt className="text-xs text-ink-mute">{k}</dt><dd>{children}</dd></div>);
}
